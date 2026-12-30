// Local AI fallback that runs in the browser / on the user's machine, so a
// busy remote connection never leaves the user stuck. Order: Ollama (if
// running on localhost or a configured URL) -> in-browser model (optional,
// lazy-loaded) -> offline canned reply.

export type LocalStatus = 'idle' | 'checking' | 'ollama' | 'browser' | 'offline' | 'error'

const OLLAMA_DEFAULT = 'http://localhost:11434'
const SERVER_DEFAULT = ''

export function ollamaUrl(): string {
  try {
    return localStorage.getItem('ollamaUrl') || OLLAMA_DEFAULT
  } catch {
    return OLLAMA_DEFAULT
  }
}

export function setOllamaUrl(url: string) {
  try { localStorage.setItem('ollamaUrl', url) } catch {}
}

export function serverUrl(): string {
  try { return localStorage.getItem('aiServerUrl') || SERVER_DEFAULT } catch { return SERVER_DEFAULT }
}

export function setServerUrl(url: string) {
  try { localStorage.setItem('aiServerUrl', url) } catch {}
}

export function ollamaModel(): string {
  try { return localStorage.getItem('ollamaModel') || 'llama3.2' } catch { return 'llama3.2' }
}

export function setOllamaModel(m: string) {
  try { localStorage.setItem('ollamaModel', m) } catch {}
}

export async function checkOllama(url = ollamaUrl()): Promise<boolean> {
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/api/tags`, { signal: AbortSignal.timeout(2500) })
    return r.ok
  } catch {
    return false
  }
}

// In-browser model is optional and heavy. We only attempt it if the user
// opted in; the module is imported dynamically so it never bloats the bundle.
let browserPipe: ((text: string) => Promise<string>) | null = null
let browserLoading = false

export async function checkBrowserModel(): Promise<boolean> {
  return Boolean((window as any).__localModelReady)
}

export async function loadBrowserModel(onStatus?: (s: string) => void): Promise<boolean> {
  if (browserPipe) return true
  if (browserLoading) return false
  browserLoading = true
  try {
    onStatus?.('Loading in-browser model (first time may take a while)…')
    // Dynamic import keeps this out of the main bundle.
    const dynamicImport = new Function('m', 'return import(m)') as (m: string) => Promise<any>
    const mod: any = await dynamicImport('@xenova/transformers').catch(() => null)
    if (!mod) { browserLoading = false; return false }
    const { pipeline } = mod
    const p = await pipeline('text-generation', 'Xenova/distilgpt2', { progress_callback: (x: any) => onStatus?.(x?.status ?? 'loading') })
    browserPipe = async (prompt: string) => {
      const out = await p(prompt, { max_new_tokens: 200, temperature: 0.7 })
      const text = Array.isArray(out) ? out[0]?.generated_text : out?.generated_text
      return typeof text === 'string' ? text.slice(prompt.length).trim() : ''
    }
    ;(window as any).__localModelReady = true
    browserLoading = false
    return true
  } catch (e) {
    browserLoading = false
    return false
  }
}

export type LocalCompleteOpts = {
  onStatus?: (status: string) => void
  signal?: AbortSignal
  model?: string
}

export async function* localComplete(messages: { role: string; content: string }[], opts: LocalCompleteOpts = {}): AsyncGenerator<string> {
  const { onStatus, signal } = opts
  // 1. Ollama
  onStatus?.('Checking local Ollama…')
  const oUrl = ollamaUrl()
  if (await checkOllama(oUrl)) {
    onStatus?.('Using local Ollama')
    try {
      const model = opts.model || ollamaModel()
      const prompt = messages.map((m) => `${m.role}: ${m.content}`).join('\n') + '\nassistant:'
      const r = await fetch(`${oUrl.replace(/\/$/, '')}/api/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, prompt, stream: true }),
        signal,
      })
      if (r.ok && r.body) {
        const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
        let buf = ''
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buf += value
          // Ollama streams JSON lines
          let idx: number
          while ((idx = buf.indexOf('\n')) !== -1) {
            const line = buf.slice(0, idx).trim()
            buf = buf.slice(idx + 1)
            if (!line) continue
            try {
              const j = JSON.parse(line) as { response?: string; done?: boolean }
              if (j.response) yield j.response
              if (j.done) return
            } catch {}
          }
        }
        return
      }
    } catch {}
  }

  // 2. In-browser model
  onStatus?.('Trying in-browser model…')
  const browserReady = await checkBrowserModel()
  if (browserReady && browserPipe) {
    onStatus?.('Using in-browser model')
    const prompt = messages.map((m) => `${m.role}: ${m.content}`).join('\n') + '\nassistant:'
    const out = await browserPipe(prompt)
    if (out) { yield out; return }
  }

  // 2b. Hosted local AI server (OpenAI-compatible)
  const sUrl = serverUrl()
  if (sUrl) {
    onStatus?.('Trying hosted AI server…')
    try {
      const model = opts.model || 'omer-local'
      const r = await fetch(`${sUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify({ model, messages, stream: true, max_tokens: 2048 }),
        signal,
      })
      if (r.ok && r.body) {
        onStatus?.('Using hosted AI server')
        const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
        let buf = ''
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buf += value
          let end: number
          while ((end = buf.indexOf('\n\n')) !== -1) {
            const ev = buf.slice(0, end)
            buf = buf.slice(end + 2)
            const data = ev.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')
            if (!data || data === '[DONE]') continue
            try {
              const j = JSON.parse(data) as { choices?: { delta?: { content?: string } }[] }
              const t = j.choices?.[0]?.delta?.content
              if (t) yield t
            } catch {}
          }
        }
        return
      }
    } catch {}
  }

  // 3. Offline fallback
  onStatus?.('Offline mode')
  yield 'I could not reach any AI service right now. This is an offline fallback reply. Please check your connection, start Ollama locally (`ollama serve`), or configure a hosted AI server in Settings.'
}
