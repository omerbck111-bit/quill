// The AI client. Supports multiple remote providers (Freebuff/OpenAI-compatible
// and Anthropic) with retry + backoff on transient failures, plus health checks
// that let the client fall back to local AI when every remote is busy.
// Keys are read from env here and nowhere else.

import { FREEBUFF_API_URL, MAX_OUTPUT_TOKENS, MODELS, RETRY_BASE_DELAY, RETRY_MAX_ATTEMPTS, type ModelId } from '../shared/config'
import type { Env } from './env'

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

export class AiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 502,
    readonly retryable = false,
  ) {
    super(message)
  }
}

export const aiConfigured = (env: Env) => Boolean(env.OPENAI_API_KEY || env.ANTHROPIC_API_KEY)

const apiBase = (env: Env) => (env.OPENAI_BASE_URL || FREEBUFF_API_URL).replace(/\/$/, '')

function headers(env: Env): HeadersInit {
  if (!env.OPENAI_API_KEY) throw new AiError('not_configured', 'No API key is configured.', 503)
  return { authorization: `Bearer ${env.OPENAI_API_KEY}`, 'content-type': 'application/json', accept: 'application/json' }
}

export const isModelId = (value: unknown): value is ModelId => MODELS.some((m) => m.id === value)

// ---- model capabilities (Freebuff) ----
type Capabilities = { streaming: boolean }
const MODELS_TTL = 10 * 60_000
let modelCache: { at: number; models: Map<string, Capabilities> } | undefined
let modelInflight: Promise<Map<string, Capabilities> | null> | undefined

export function availableModels(env: Env): Promise<Map<string, Capabilities> | null> {
  if (!env.OPENAI_API_KEY) return Promise.resolve(null)
  if (modelCache && Date.now() - modelCache.at < MODELS_TTL) return Promise.resolve(modelCache.models)
  modelInflight ??= (async () => {
    try {
      const response = await fetch(`${apiBase(env)}/models`, {
        headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` },
        signal: AbortSignal.timeout(8_000),
      })
      if (!response.ok) return null
      const body = (await response.json()) as { data?: { id: string; capabilities?: { streaming?: boolean } }[] }
      const models = new Map<string, Capabilities>()
      for (const model of body.data ?? []) {
        if (isModelId(model.id)) models.set(model.id, { streaming: Boolean(model.capabilities?.streaming) })
      }
      modelCache = { at: Date.now(), models }
      return models
    } catch {
      return null
    } finally {
      modelInflight = undefined
    }
  })()
  return modelInflight
}

async function failure(response: Response): Promise<AiError> {
  let code = ''
  let detail = ''
  try {
    const body = (await response.json()) as { error?: { code?: string; message?: string } }
    code = body.error?.code ?? ''
    detail = (body.error?.message ?? '').slice(0, 160)
  } catch {
    /* not JSON */
  }
  const status = response.status
  if (status === 401) return new AiError('invalid_key', 'The API key is not valid. Update OPENAI_API_KEY and try again.', 503, false)
  if (status === 402) return new AiError('no_credits', 'This app is out of API credits.', 503, false)
  if (status === 403 && code === 'model_not_allowed') return new AiError('model_not_allowed', 'The API key cannot use this model.', 503, false)
  if (status === 403) return new AiError('key_disabled', 'The API key is paused or disabled.', 503, false)
  if (status === 404) return new AiError('model_unavailable', 'This model is not available right now. Try another.', 503, true)
  if (status === 429) return new AiError('busy', 'The model is busy. Try again in a moment.', 429, true)
  if (status === 400) return new AiError('refused', detail ? `The request was refused: ${detail}` : 'The request was refused.', 400, false)
  if (status >= 500) return new AiError('unavailable', 'The model is unavailable right now. Try again shortly.', 503, true)
  return new AiError('unavailable', 'The model is unavailable right now. Try again shortly.', 503, true)
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function* readSse(response: Response, signals: { client?: AbortSignal; timeout: AbortSignal }): AsyncGenerator<string> {
  if (!response.body) throw new AiError('malformed', 'The model returned no reply.', 502)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      let end: number
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const event = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const data = event
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n')
        if (!data || data === '[DONE]') continue
        let chunk: { choices?: { delta?: { content?: string | null } }[]; error?: { message?: string } }
        try {
          chunk = JSON.parse(data)
        } catch {
          throw new AiError('malformed', 'The reply was interrupted.', 502, true)
        }
        if (chunk.error) throw new AiError('unavailable', 'The model stopped unexpectedly.', 502, true)
        const text = chunk.choices?.[0]?.delta?.content
        if (text) yield text
      }
    }
  } catch (error) {
    if (error instanceof AiError) throw error
    if (signals.client?.aborted) return
    if (signals.timeout.aborted) throw new AiError('timeout', 'The model took too long to answer.', 504, true)
    throw new AiError('interrupted', 'The reply was interrupted.', 502, true)
  } finally {
    reader.releaseLock()
  }
}

// ---- Freebuff / OpenAI-compatible provider ----
async function* completeFreebuff(env: Env, input: { model: ModelId; messages: ChatMessage[]; signal?: AbortSignal }): AsyncGenerator<string> {
  const capabilities = await availableModels(env)
  const stream = capabilities?.get(input.model)?.streaming ?? false
  const timeout = AbortSignal.timeout(240_000)
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout

  let response: Response
  try {
    response = await fetch(`${apiBase(env)}/chat/completions`, {
      method: 'POST',
      headers: headers(env),
      body: JSON.stringify({ model: input.model, messages: input.messages, max_tokens: MAX_OUTPUT_TOKENS, stream }),
      signal,
    })
  } catch (error) {
    if (input.signal?.aborted) return
    if (timeout.aborted) throw new AiError('timeout', 'The model took too long to answer.', 504, true)
    throw new AiError('network', 'Could not reach the Freebuff API.', 503, true)
  }
  if (!response.ok) throw await failure(response)

  if (!stream) {
    const body = (await response.json()) as { choices?: { message?: { content?: string | null } }[] }
    const text = body.choices?.[0]?.message?.content
    if (typeof text !== 'string') throw new AiError('malformed', 'The model returned an empty reply.', 502, true)
    yield text
    return
  }
  yield* readSse(response, { client: input.signal, timeout })
}

// ---- Anthropic provider ----
async function* completeAnthropic(env: Env, input: { messages: ChatMessage[]; signal?: AbortSignal }): AsyncGenerator<string> {
  if (!env.ANTHROPIC_API_KEY) throw new AiError('not_configured', 'Anthropic is not configured.', 503, false)
  const timeout = AbortSignal.timeout(240_000)
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout
  // Separate system message.
  const system = input.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
  const msgs = input.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }))

  let response: Response
  try {
    response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify({ model: 'claude-sonnet-4-20250514', max_tokens: MAX_OUTPUT_TOKENS, system: system || undefined, messages: msgs, stream: true }),
      signal,
    })
  } catch (error) {
    if (input.signal?.aborted) return
    if (timeout.aborted) throw new AiError('timeout', 'The model took too long to answer.', 504, true)
    throw new AiError('network', 'Could not reach Anthropic.', 503, true)
  }
  if (!response.ok) {
    let detail = ''
    try { const b = await response.json() as { error?: { message?: string } }; detail = b.error?.message ?? '' } catch {}
    if (response.status === 429) throw new AiError('busy', 'Anthropic is busy. Try again in a moment.', 429, true)
    if (response.status >= 500) throw new AiError('unavailable', 'Anthropic is unavailable right now.', 503, true)
    throw new AiError('unavailable', detail || 'Anthropic request failed.', response.status, false)
  }
  // Read SSE deltas.
  if (!response.body) throw new AiError('malformed', 'No reply body.', 502, true)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      let end: number
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const event = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const data = event.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')
        if (!data) continue
        try {
          const chunk = JSON.parse(data) as { type?: string; delta?: { type?: string; text?: string }; error?: { message?: string } }
          if (chunk.error) throw new AiError('unavailable', chunk.error.message || 'Anthropic error.', 502, true)
          if (chunk.type === 'content_block_delta' && chunk.delta?.type === 'text_delta' && chunk.delta.text) yield chunk.delta.text
        } catch (e) {
          if (e instanceof AiError) throw e
        }
      }
    }
  } catch (error) {
    if (error instanceof AiError) throw error
    if (input.signal?.aborted) return
    if (timeout.aborted) throw new AiError('timeout', 'The model took too long to answer.', 504, true)
    throw new AiError('interrupted', 'The reply was interrupted.', 502, true)
  } finally {
    reader.releaseLock()
  }
}

// ---- public complete() with retry + fallback ----
export async function* complete(env: Env, input: { model: ModelId; messages: ChatMessage[]; signal?: AbortSignal }): AsyncGenerator<string> {
  const providers: (() => AsyncGenerator<string>)[] = []
  if (env.OPENAI_API_KEY) providers.push(() => completeFreebuff(env, input))
  if (env.ANTHROPIC_API_KEY) providers.push(() => completeAnthropic(env, { messages: input.messages, signal: input.signal }))

  if (providers.length === 0) throw new AiError('not_configured', 'No API key is configured.', 503, false)

  let lastError: AiError | null = null
  for (const make of providers) {
    for (let attempt = 0; attempt < RETRY_MAX_ATTEMPTS; attempt++) {
      if (input.signal?.aborted) return
      try {
        yield* make()
        return
      } catch (error) {
        const ae = error instanceof AiError ? error : new AiError('unavailable', 'Something went wrong.', 502, true)
        lastError = ae
        if (!ae.retryable) throw ae
        if (attempt < RETRY_MAX_ATTEMPTS - 1) {
          const delay = RETRY_BASE_DELAY * Math.pow(2, attempt) + Math.floor(Math.random() * 200)
          await sleep(delay)
          if (input.signal?.aborted) return
        }
      }
    }
  }
  throw lastError ?? new AiError('unavailable', 'All providers are unavailable right now. Try again shortly.', 503, true)
}

// ---- status / health ----
export type ProviderStatus = { remote: boolean; anthropic: boolean; ollama: boolean; aiServer: boolean; openrouter: boolean }


export async function providerStatus(env: Env): Promise<ProviderStatus> {
  const status: ProviderStatus = {
    remote: Boolean(env.OPENAI_API_KEY),
    anthropic: Boolean(env.ANTHROPIC_API_KEY),
    ollama: false,
    aiServer: false,
    openrouter: false,
  }
  const url = (env.OLLAMA_URL || 'http://localhost:11434').replace(/\/$/, '')
  try {
    const r = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(3_000) })
    status.ollama = r.ok
  } catch {
    status.ollama = false
  }
  // Server (OpenAI-compatible)
  if (env.AI_SERVER_URL) {
    try {
      const r = await fetch(`${env.AI_SERVER_URL.replace(/\/$/, '')}/models`, { headers: env.AI_SERVER_API_KEY ? { authorization: `Bearer ${env.AI_SERVER_API_KEY}` } : {}, signal: AbortSignal.timeout(3000) })
      status.aiServer = r.ok
    } catch {
      try {
        const r = await fetch(`${env.AI_SERVER_URL.replace(/\/$/, '').replace(/\/v1$/, '')}/health`, { signal: AbortSignal.timeout(3000) })
        status.aiServer = r.ok
      } catch { status.aiServer = false }
    }
  }
  // OpenRouter
  if (env.OPENROUTER_API_KEY) {
    try {
      const r = await fetch(`${(env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '')}/models`, { headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}` }, signal: AbortSignal.timeout(5000) })
      status.openrouter = r.ok
    } catch { status.openrouter = false }
  }
  return status
}
