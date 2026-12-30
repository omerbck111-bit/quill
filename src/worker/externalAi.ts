import type { Env } from './env'
import type { ChatMessage } from './ai'
import { AiError } from './ai'

export type ExternalProvider = 'ollama' | 'server' | 'openrouter'

export interface ExternalConfig {
  ollamaUrl?: string
  ollamaModel?: string
  serverUrl?: string
  serverKey?: string
  serverModel?: string
  openrouterKey?: string
  openrouterBaseUrl?: string
}

export function externalConfigured(env: Env, provider: ExternalProvider): boolean {
  if (provider === 'ollama') return !!env.OLLAMA_URL
  if (provider === 'server') return !!env.AI_SERVER_URL
  if (provider === 'openrouter') return !!env.OPENROUTER_API_KEY
  return false
}

export function getExternalConfig(env: Env): ExternalConfig {
  return {
    ollamaUrl: env.OLLAMA_URL,
    ollamaModel: env.OLLAMA_MODEL,
    serverUrl: env.AI_SERVER_URL,
    serverKey: env.AI_SERVER_API_KEY,
    serverModel: env.AI_SERVER_MODEL,
    openrouterKey: env.OPENROUTER_API_KEY,
    openrouterBaseUrl: env.OPENROUTER_BASE_URL,
  }
}

interface StreamOpts {
  provider: ExternalProvider
  model: string
  messages: ChatMessage[]
  signal?: AbortSignal
}

function sseLine(obj: Record<string, unknown>): string {
  return `data: ${JSON.stringify(obj)}\n\n`
}

async function* streamOllama(env: Env, opts: StreamOpts): AsyncGenerator<string> {
  const url = (env.OLLAMA_URL || 'http://localhost:11434').replace(/\/$/, '')
  const model = opts.model || env.OLLAMA_MODEL || 'llama3.2'
  const res = await fetch(`${url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: opts.messages, stream: true }),
    signal: opts.signal,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new AiError('unavailable', `Ollama error ${res.status}: ${text.slice(0, 200)}`, res.status)
  }
  const reader = res.body?.getReader()
  if (!reader) throw new AiError('unavailable', 'No response body from Ollama', 502)
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (!line.trim()) continue
      try {
        const json = JSON.parse(line)
        if (json.message?.content) yield json.message.content
        if (json.done) return
      } catch {
        // skip malformed lines
      }
    }
  }
}

async function* streamOpenAICompatible(env: Env, opts: StreamOpts): AsyncGenerator<string> {
  const provider = opts.provider
  let baseUrl: string
  let apiKey: string | undefined
  let model = opts.model

  if (provider === 'server') {
    baseUrl = (env.AI_SERVER_URL || '').replace(/\/$/, '')
    apiKey = env.AI_SERVER_API_KEY
    model = model || env.AI_SERVER_MODEL || 'gpt-4o-mini'
  } else if (provider === 'openrouter') {
    baseUrl = (env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '')
    apiKey = env.OPENROUTER_API_KEY
    // OpenRouter free models must include :free suffix
    if (!model.endsWith(':free') && !model.includes('/')) model = model + ':free'
  } else {
    throw new AiError('unavailable', 'Unknown provider', 400)
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://quill.app'
    headers['X-Title'] = 'Quill'
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages: opts.messages.map(m => ({ role: m.role, content: m.content })),
      stream: true,
    }),
    signal: opts.signal,
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let hint = ''
    if (res.status === 429) {
      try {
        const json = JSON.parse(text)
        const msg = json?.error?.message || json?.message || ''
        if (msg) hint = ` ${msg}`
      } catch { /* ignore */ }
      if (!hint) hint = ' Rate limit exceeded. Try again later or add credits.'
    }
    throw new AiError('unavailable', `${provider} error ${res.status}:${hint}`, res.status)
  }

  const reader = res.body?.getReader()
  if (!reader) throw new AiError('unavailable', 'No response body', 502)
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed || trimmed === 'data: [DONE]') continue
      if (!trimmed.startsWith('data: ')) continue
      try {
        const json = JSON.parse(trimmed.slice(6))
        const delta = json.choices?.[0]?.delta?.content
        if (delta) yield delta
      } catch {
        // skip malformed
      }
    }
  }
}

export async function* completeExternal(env: Env, opts: StreamOpts): AsyncGenerator<string> {
  if (opts.provider === 'ollama') {
    yield* streamOllama(env, opts)
  } else {
    yield* streamOpenAICompatible(env, opts)
  }
}
