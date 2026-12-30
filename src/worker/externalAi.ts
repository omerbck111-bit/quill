import type { Env } from './env'
import type { ChatMessage } from './ai'
import { AiError } from './ai'

export type ExternalProvider = 'ollama' | 'server' | 'openrouter'

export class ExternalAiError extends AiError {
  constructor(code: string, message: string, status = 502, retryable = true) {
    super(code, message, status, retryable)
  }
}

function base(env: Env, provider: ExternalProvider): string {
  if (provider === 'ollama') return (env.OLLAMA_URL || 'http://localhost:11434').replace(/\/$/, '')
  if (provider === 'server') return (env.AI_SERVER_URL || '').replace(/\/$/, '')
  return (env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '')
}

const EXHAUSTION_TTL_MS = 60 * 60 * 1000
const exhaustedKeys = new Map<string, number>()

export function openrouterKeys(env: Env): string[] {
  const raw = env.OPENROUTER_API_KEYS || env.OPENROUTER_API_KEY || ''
  return raw.split(',').map((k) => k.trim()).filter(Boolean)
}

function isKeyExhausted(key: string): boolean {
  const at = exhaustedKeys.get(key)
  if (!at) return false
  if (Date.now() - at > EXHAUSTION_TTL_MS) {
    exhaustedKeys.delete(key)
    return false
  }
  return true
}

function markKeyExhausted(key: string) {
  exhaustedKeys.set(key, Date.now())
}

export function openrouterKeyStatus(env: Env): { total: number; available: number } {
  const keys = openrouterKeys(env)
  const available = keys.filter((k) => !isKeyExhausted(k)).length
  return { total: keys.length, available }
}

export function externalConfigured(env: Env, provider: ExternalProvider): boolean {
  if (provider === 'ollama') return true
  if (provider === 'server') return Boolean(env.AI_SERVER_URL)
  return openrouterKeys(env).length > 0
}

async function* completeOllama(env: Env, input: { model: string; messages: ChatMessage[]; signal?: AbortSignal }): AsyncGenerator<string> {
  const url = base(env, 'ollama')
  const timeout = AbortSignal.timeout(240_000)
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout
  let response: Response
  try {
    response = await fetch(`${url}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: input.model, messages: input.messages.map((m) => ({ role: m.role, content: m.content })), stream: true }),
      signal,
    })
  } catch (e) {
    if (input.signal?.aborted) return
    if (timeout.aborted) throw new ExternalAiError('timeout', 'Ollama took too long.', 504)
    throw new ExternalAiError('network', 'Could not reach Ollama.', 503)
  }
  if (!response.ok) {
    let detail = ''
    try { detail = await response.text() } catch {}
    throw new ExternalAiError('unavailable', detail || 'Ollama request failed.', response.status)
  }
  if (!response.body) throw new ExternalAiError('malformed', 'No reply body.', 502)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buf += value
      let idx: number
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (!line) continue
        try {
          const j = JSON.parse(line) as { message?: { content?: string }; done?: boolean; error?: string }
          if (j.error) throw new ExternalAiError('unavailable', j.error, 502)
          if (j.message?.content) yield j.message.content
          if (j.done) return
        } catch (e) {
          if (e instanceof ExternalAiError) throw e
        }
      }
    }
  } catch (e) {
    if (e instanceof ExternalAiError) throw e
    if (input.signal?.aborted) return
    if (timeout.aborted) throw new ExternalAiError('timeout', 'Ollama took too long.', 504)
    throw new ExternalAiError('interrupted', 'Reply interrupted.', 502)
  } finally {
    reader.releaseLock()
  }
}

async function* completeWithKey(env: Env, provider: 'server' | 'openrouter', key: string | undefined, input: { model: string; messages: ChatMessage[]; signal?: AbortSignal }): AsyncGenerator<string> {
  const url = base(env, provider)
  if (!url) throw new ExternalAiError('not_configured', `${provider} is not configured.`, 503, false)
  const timeout = AbortSignal.timeout(240_000)
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'text/event-stream' }
  if (key) headers.authorization = `Bearer ${key}`
  let response: Response
  try {
    response = await fetch(`${url}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: input.model, messages: input.messages.map((m) => ({ role: m.role, content: m.content })), max_tokens: 2048, stream: true }),
      signal,
    })
  } catch (e) {
    if (input.signal?.aborted) return
    if (timeout.aborted) throw new ExternalAiError('timeout', 'Model took too long.', 504)
    throw new ExternalAiError('network', `Could not reach ${provider}.`, 503)
  }
  if (!response.ok) {
    let detail = ''
    try { const b = await response.json() as { error?: { message?: string } }; detail = b.error?.message ?? '' } catch {}
    if (response.status === 429) {
      const hint = detail || `${provider} is busy.`
      throw new ExternalAiError('busy', hint, 429)
    }
    if (response.status >= 500) throw new ExternalAiError('unavailable', `${provider} is unavailable.`, 503)
    throw new ExternalAiError('unavailable', detail || `${provider} request failed.`, response.status, false)
  }
  if (!response.body) throw new ExternalAiError('malformed', 'No reply body.', 502)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buf += value
      let end: number
      while ((end = buf.indexOf('\n\n')) !== -1) {
        const event = buf.slice(0, end)
        buf = buf.slice(end + 2)
        const data = event.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')
        if (!data || data === '[DONE]') continue
        try {
          const chunk = JSON.parse(data) as { choices?: { delta?: { content?: string | null } }[]; error?: { message?: string } }
          if (chunk.error) throw new ExternalAiError('unavailable', chunk.error.message || 'Model error.', 502)
          const text = chunk.choices?.[0]?.delta?.content
          if (text) yield text
        } catch (e) {
          if (e instanceof ExternalAiError) throw e
        }
      }
    }
  } catch (e) {
    if (e instanceof ExternalAiError) throw e
    if (input.signal?.aborted) return
    if (timeout.aborted) throw new ExternalAiError('timeout', 'Model took too long.', 504)
    throw new ExternalAiError('interrupted', 'Reply interrupted.', 502)
  } finally {
    reader.releaseLock()
  }
}

async function* completeOpenAiCompatible(env: Env, provider: 'server' | 'openrouter', input: { model: string; messages: ChatMessage[]; signal?: AbortSignal }): AsyncGenerator<string> {
  if (provider === 'server') {
    yield* completeWithKey(env, provider, env.AI_SERVER_API_KEY, input)
    return
  }
  const keys = openrouterKeys(env)
  const candidates = keys.filter((k) => !isKeyExhausted(k))
  const toTry = candidates.length > 0 ? candidates : keys
  for (const key of toTry) {
    try {
      yield* completeWithKey(env, provider, key, input)
      return
    } catch (e) {
      if (e instanceof ExternalAiError && e.code === 'busy' && e.status === 429) {
        markKeyExhausted(key)
        continue
      }
      throw e
    }
  }
  const total = keys.length
  throw new ExternalAiError('busy', `All ${total} OpenRouter key(s) exhausted. Add more keys or wait for reset.`, 429)
}

export async function* completeExternal(env: Env, input: { provider: ExternalProvider; model: string; messages: ChatMessage[]; signal?: AbortSignal }): AsyncGenerator<string> {
  if (input.provider === 'ollama') yield* completeOllama(env, input)
  else yield* completeOpenAiCompatible(env, input.provider as 'server' | 'openrouter', input)
}

export async function externalHealth(env: Env): Promise<{ ollama: boolean; server: boolean; openrouter: boolean }> {
  const out = { ollama: false, server: false, openrouter: false }
  try {
    const r = await fetch(`${base(env, 'ollama')}/api/tags`, { signal: AbortSignal.timeout(3000) })
    out.ollama = r.ok
  } catch {}
  if (env.AI_SERVER_URL) {
    try {
      const r = await fetch(`${base(env, 'server')}/models`, { headers: env.AI_SERVER_API_KEY ? { authorization: `Bearer ${env.AI_SERVER_API_KEY}` } : {}, signal: AbortSignal.timeout(3000) })
      out.server = r.ok
    } catch {
      try {
        const r = await fetch(`${base(env, 'server').replace(/\/v1$/, '')}/health`, { signal: AbortSignal.timeout(3000) })
        out.server = r.ok
      } catch {}
    }
  }
  const keys = openrouterKeys(env)
  if (keys.length > 0) {
    try {
      const r = await fetch(`${base(env, 'openrouter')}/models`, { headers: { authorization: `Bearer ${keys[0]}` }, signal: AbortSignal.timeout(5000) })
      out.openrouter = r.ok
    } catch {}
  }
  return out
}
