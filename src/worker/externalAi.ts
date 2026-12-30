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

function apiKey(env: Env, provider: ExternalProvider): string | undefined {
  if (provider === 'server') return env.AI_SERVER_API_KEY
  if (provider === 'openrouter') return env.OPENROUTER_API_KEY
  return undefined
}

export function externalConfigured(env: Env, provider: ExternalProvider): boolean {
  if (provider === 'ollama') return true // checked at runtime
  if (provider === 'server') return Boolean(env.AI_SERVER_URL)
  return Boolean(env.OPENROUTER_API_KEY)
}

// ---- Ollama native (NDJSON stream) ----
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

// ---- OpenAI-compatible (server / openrouter) ----
async function* completeOpenAiCompatible(env: Env, provider: 'server' | 'openrouter', input: { model: string; messages: ChatMessage[]; signal?: AbortSignal }): AsyncGenerator<string> {
  const url = base(env, provider)
  if (!url) throw new ExternalAiError('not_configured', `${provider} is not configured.`, 503, false)
  const key = apiKey(env, provider)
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
    if (response.status === 429) throw new ExternalAiError('busy', `${provider} is busy.`, 429)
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

export async function* completeExternal(env: Env, input: { provider: ExternalProvider; model: string; messages: ChatMessage[]; signal?: AbortSignal }): AsyncGenerator<string> {
  if (input.provider === 'ollama') yield* completeOllama(env, input)
  else yield* completeOpenAiCompatible(env, input.provider, input)
}

export async function externalHealth(env: Env): Promise<{ ollama: boolean; server: boolean; openrouter: boolean }> {
  const out = { ollama: false, server: false, openrouter: false }
  // Ollama
  try {
    const r = await fetch(`${base(env, 'ollama')}/api/tags`, { signal: AbortSignal.timeout(3000) })
    out.ollama = r.ok
  } catch {}
  // Server
  if (env.AI_SERVER_URL) {
    try {
      const r = await fetch(`${base(env, 'server')}/models`, { headers: env.AI_SERVER_API_KEY ? { authorization: `Bearer ${env.AI_SERVER_API_KEY}` } : {}, signal: AbortSignal.timeout(3000) })
      out.server = r.ok
    } catch {
      // try /health
      try {
        const r = await fetch(`${base(env, 'server').replace(/\/v1$/, '')}/health`, { signal: AbortSignal.timeout(3000) })
        out.server = r.ok
      } catch {}
    }
  }
  // OpenRouter
  if (env.OPENROUTER_API_KEY) {
    try {
      const r = await fetch(`${base(env, 'openrouter')}/models`, { headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}` }, signal: AbortSignal.timeout(5000) })
      out.openrouter = r.ok
    } catch {}
  }
  return out
}
