// POST /api/chat: one user turn in, one streamed reply out. The reply is a
// server-sent event stream of ChatEvent JSON (shared/types.ts). The browser
// never talks to the Freebuff API; this route does, with the Worker's key.

import { Hono } from 'hono'
import { streamSSE, type SSEStreamingApi } from 'hono/streaming'

import { DAILY_MESSAGE_LIMIT, DEFAULT_MODEL, MAX_CONTEXT_MESSAGES, MAX_MESSAGE_CHARS, SYSTEM_PROMPT } from '../../shared/config'
import type { ChatEvent, Message } from '../../shared/types'
import { AiError, aiConfigured, complete, isModelId, type ChatMessage } from '../ai'
import { completeExternal, externalConfigured, type ExternalProvider } from '../externalAi'
import { id, mapConversation, mapMessage, now, repliesToday, titleFrom, utcDay } from '../db'
import type { AppContext } from '../env'

export const chat = new Hono<AppContext>()

type Input = { conversationId?: unknown; content?: unknown; model?: unknown; provider?: unknown; regenerate?: unknown }

// Replies in flight per user in this isolate (start times, so a slot that was
// never released still expires). A cheap brake on a tab that fires requests
// in parallel; the daily limit and the key's own spend limits are the real
// ceilings.
const inflight = new Map<string, number[]>()
const MAX_INFLIGHT = 2
const INFLIGHT_TTL = 5 * 60_000
const inflightCount = (owner: string) => {
  const live = (inflight.get(owner) ?? []).filter((at) => Date.now() - at < INFLIGHT_TTL)
  if (live.length) inflight.set(owner, live)
  else inflight.delete(owner)
  return live.length
}

// A write that does not complete in this long means the reader is gone:
// runtimes do not all report a closed connection, and a blocked write would
// otherwise hold the upstream request (and the credits it spends) open.
const WRITE_TIMEOUT = 10_000

chat.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const anyExternal = externalConfigured(c.env, 'ollama') || externalConfigured(c.env, 'server') || externalConfigured(c.env, 'openrouter')
  if (!aiConfigured(c.env) && !anyExternal) return c.json({ error: 'not_configured', message: 'No AI provider is configured yet.' }, 503)

  const input = await c.req.json<Input>().catch(() => ({}) as Input)
  const regenerate = input.regenerate === true
  const content = typeof input.content === 'string' ? input.content.replace(/\r\n?/g, '\n').trim() : ''
  if (!regenerate && !content) return c.json({ error: 'empty', message: 'Write a message first.' }, 400)
  if (content.length > MAX_MESSAGE_CHARS) return c.json({ error: 'too_long', message: `Messages can be up to ${MAX_MESSAGE_CHARS.toLocaleString()} characters.` }, 400)
  if (input.model !== undefined && (typeof input.model !== 'string' || input.model.length === 0 || input.model.length > 128)) return c.json({ error: 'model', message: 'Unknown model.' }, 400)
  const providerRaw = input.provider
  const provider: ExternalProvider | 'freebuff' | undefined =
    providerRaw === 'ollama' || providerRaw === 'server' || providerRaw === 'openrouter' || providerRaw === 'freebuff' ? providerRaw : undefined
  if (providerRaw !== undefined && provider === undefined) return c.json({ error: 'provider', message: 'Unknown provider.' }, 400)
  if (input.conversationId !== undefined && typeof input.conversationId !== 'string') return c.json({ error: 'conversation', message: 'Invalid conversation.' }, 400)

  if (inflightCount(owner) >= MAX_INFLIGHT) return c.json({ error: 'busy', message: 'Wait for the current reply to finish.' }, 429)
  const used = await repliesToday(db, owner)
  if (used >= DAILY_MESSAGE_LIMIT) {
    return c.json({ error: 'limit', message: `You have reached today's limit of ${DAILY_MESSAGE_LIMIT} replies.`, resetsAt: utcDay().end }, 429)
  }

  // The conversation: existing, or created from this first message.
  const t = now()
  let conversationRow = input.conversationId
    ? await db.prepare(`SELECT * FROM conversations WHERE owner_sub = ? AND id = ?`).bind(owner, input.conversationId).first<Record<string, unknown>>()
    : null
  if (input.conversationId && !conversationRow) return c.json({ error: 'not_found', message: 'This chat no longer exists.' }, 404)
  if (regenerate && !conversationRow) return c.json({ error: 'conversation', message: 'Nothing to regenerate.' }, 400)
  const existingModel = conversationRow?.model
  const requestedModel = typeof input.model === 'string' ? input.model : ''
  const model = requestedModel || (typeof existingModel === 'string' && existingModel ? existingModel : DEFAULT_MODEL)
  const requestedProvider = provider
  const resolvedProvider: ExternalProvider | 'freebuff' =
    requestedProvider ??
    (isModelId(model) ? 'freebuff' : model.includes('/') ? 'openrouter' : externalConfigured(c.env, 'server') ? 'server' : 'ollama')
  const statements: D1PreparedStatement[] = []
  if (!conversationRow) {
    conversationRow = { id: id(), owner_sub: owner, title: titleFrom(content), model, created_at: t, updated_at: t }
    statements.push(
      db.prepare(`INSERT INTO conversations (id, owner_sub, title, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`).bind(conversationRow.id, owner, conversationRow.title, model, t, t),
    )
  } else {
    conversationRow.model = model
    conversationRow.updated_at = t
    statements.push(db.prepare(`UPDATE conversations SET model = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`).bind(model, t, owner, input.conversationId))
  }
  const conversation = mapConversation(conversationRow)

  // History the model sees, oldest first, bounded.
  const history = (
    await db
      .prepare(`SELECT * FROM messages WHERE owner_sub = ? AND conversation_id = ? ORDER BY created_at DESC LIMIT ?`)
      .bind(owner, conversation.id, MAX_CONTEXT_MESSAGES)
      .all()
  ).results.map((r) => mapMessage(r as Record<string, unknown>)).reverse()

  let userMessage: Message
  if (regenerate) {
    // Drop everything after the last user message and answer it again.
    const lastUser = [...history].reverse().find((m) => m.role === 'user')
    if (!lastUser) return c.json({ error: 'conversation', message: 'Nothing to regenerate.' }, 400)
    userMessage = lastUser
    statements.push(db.prepare(`DELETE FROM messages WHERE owner_sub = ? AND conversation_id = ? AND created_at > ?`).bind(owner, conversation.id, lastUser.createdAt))
    history.splice(history.indexOf(lastUser) + 1)
  } else {
    userMessage = { id: id(), conversationId: conversation.id, role: 'user', content, model: null, interrupted: false, createdAt: t }
    statements.push(
      db.prepare(`INSERT INTO messages (id, owner_sub, conversation_id, role, content, model, created_at) VALUES (?, ?, ?, 'user', ?, NULL, ?)`).bind(userMessage.id, owner, conversation.id, content, t),
    )
    history.push(userMessage)
  }
  // The reply's row exists from the start (empty), so it counts toward today's
  // limit while streaming and the app knows its id before the first token.
  const assistantMessageId = id()
  const replyAt = t + 1
  statements.push(
    db.prepare(`INSERT INTO messages (id, owner_sub, conversation_id, role, content, model, created_at) VALUES (?, ?, ?, 'assistant', '', ?, ?)`).bind(assistantMessageId, owner, conversation.id, model, replyAt),
  )
  await db.batch(statements)

  const prompt: ChatMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }, ...history.slice(-MAX_CONTEXT_MESSAGES).map((m) => ({ role: m.role, content: m.content }))]

  const startedAt = Date.now()
  inflight.set(owner, [...(inflight.get(owner) ?? []), startedAt])
  const release = () => {
    const rest = (inflight.get(owner) ?? []).filter((at) => at !== startedAt)
    if (rest.length) inflight.set(owner, rest)
    else inflight.delete(owner)
  }

  c.header('Cache-Control', 'private, no-store')
  return streamSSE(c, async (stream) => {
    // The whole reply runs under waitUntil: when the reader goes away the
    // runtime drops the request's other work, and this is what stops the
    // upstream request and records what arrived. It is registered before
    // the first byte is sent.
    const work = generate(stream)
    c.executionCtx.waitUntil(work)
    await work
  })

  async function generate(stream: SSEStreamingApi) {
    const controller = new AbortController()
    let text = ''
    let gone = false
    // Resolves false once the reader has stopped taking data: the runtime
    // cancelled the stream, or a write sat unanswered for WRITE_TIMEOUT.
    const send = (event: ChatEvent) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      return Promise.race([
        stream.writeSSE({ data: JSON.stringify(event) }).then(() => !stream.aborted),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), WRITE_TIMEOUT)
        }),
      ]).finally(() => clearTimeout(timer))
    }
    const save = (interrupted: boolean) =>
      db.prepare(`UPDATE messages SET content = ?, interrupted = ? WHERE owner_sub = ? AND id = ?`).bind(text, interrupted ? 1 : 0, owner, assistantMessageId).run()
    const discard = () => db.prepare(`DELETE FROM messages WHERE owner_sub = ? AND id = ?`).bind(owner, assistantMessageId).run()
    // The user stopped or left: stop upstream, keep what arrived (or nothing).
    const abandon = async () => {
      if (gone) return
      gone = true
      controller.abort()
      await (text ? save(true) : discard())
    }
    stream.onAbort(() => void abandon())

    try {
      if (!(await send({ type: 'start', conversation, userMessage, assistantMessageId }))) return await abandon()
      const useFreebuff = resolvedProvider === 'freebuff' && isModelId(model) && aiConfigured(c.env)
      // Catalog ids carry a provider prefix (e.g. "openrouter:google/..."),
      // but providers expect the bare model name, so strip it here.
      const providerModel = (m: string, p: string) => (m.startsWith(`${p}:`) ? m.slice(p.length + 1) : m)
      const externalModel = providerModel(model, resolvedProvider === 'freebuff' ? 'server' : resolvedProvider)
      const stream = useFreebuff
        ? complete(c.env, { model: model as any, messages: prompt, signal: controller.signal })
        : completeExternal(c.env, { provider: (resolvedProvider === 'freebuff' ? 'server' : resolvedProvider) as ExternalProvider, model: externalModel, messages: prompt, signal: controller.signal })
      for await (const piece of stream) {
        if (gone) return
        text += piece
        if (!(await send({ type: 'delta', text: piece }))) return await abandon()
      }
      if (gone) return
      await save(false)
      const message: Message = { id: assistantMessageId, conversationId: conversation.id, role: 'assistant', content: text, model, interrupted: false, createdAt: replyAt }
      await send({ type: 'done', message, usage: { used: used + 1, limit: DAILY_MESSAGE_LIMIT, resetsAt: utcDay().end } })
    } catch (error) {
      if (gone) return
      const failure = error instanceof AiError ? error : new AiError('unavailable', 'Something went wrong. Try again.', 502)
      if (!(error instanceof AiError)) console.error(error)
      // If the chosen provider failed (busy/network/unavailable), try the other
      // configured providers (remote <-> local/hosted) before giving up.
      const tried = new Set<string>([resolvedProvider])
      const order: (ExternalProvider | 'freebuff')[] = []
      if (isModelId(model) && aiConfigured(c.env)) order.push('freebuff')
      if (externalConfigured(c.env, 'server')) order.push('server')
      if (externalConfigured(c.env, 'ollama')) order.push('ollama')
      if (externalConfigured(c.env, 'openrouter')) order.push('openrouter')
      let recovered = false
      for (const next of order) {
        if (tried.has(next)) continue
        tried.add(next)
        try {
          const nextModel = next === 'freebuff' ? DEFAULT_MODEL : next === 'server' ? (c.env.AI_SERVER_MODEL || 'omer-local') : next === 'ollama' ? (c.env.OLLAMA_MODEL || 'llama3.2') : 'google/gemma-4-31b-it:free'
          const stream = next === 'freebuff'
            ? complete(c.env, { model: nextModel as any, messages: prompt, signal: controller.signal })
            : completeExternal(c.env, { provider: next as ExternalProvider, model: nextModel, messages: prompt, signal: controller.signal })
          let first = true
          for await (const piece of stream) {
            if (gone) return
            if (first) {
              text += `\n\n_Fell back to ${next} AI._\n\n`
              first = false
              if (!(await send({ type: 'delta', text: `\n\n_Fell back to ${next} AI._\n\n` }))) return await abandon()
            }
            text += piece
            if (!(await send({ type: 'delta', text: piece }))) return await abandon()
          }
          if (gone) return
          await save(false)
          const message: Message = { id: assistantMessageId, conversationId: conversation.id, role: 'assistant', content: text, model: nextModel, interrupted: false, createdAt: replyAt }
          await send({ type: 'done', message, usage: { used: used + 1, limit: DAILY_MESSAGE_LIMIT, resetsAt: utcDay().end } })
          recovered = true
          break
        } catch {
          // try next provider
        }
      }
      if (recovered) return
      await (text ? save(true) : discard())
      await send({ type: 'error', code: failure.code, message: failure.message })
    } finally {
      release()
    }
  }
})
