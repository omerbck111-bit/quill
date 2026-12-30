import type { FreebuffUser } from '@freebuff/auth'

export interface Env {
  ASSETS: Fetcher
  DB?: D1Database
  OPENAI_API_KEY?: string
  OPENAI_BASE_URL?: string
  ANTHROPIC_API_KEY?: string
  OLLAMA_URL?: string
  AI_SERVER_URL?: string
  AI_SERVER_API_KEY?: string
  AI_SERVER_MODEL?: string
  OLLAMA_MODEL?: string
  OPENROUTER_API_KEY?: string
  OPENROUTER_API_KEYS?: string
  OPENROUTER_BASE_URL?: string
  FREEBUFF_CLIENT_ID?: string
  FREEBUFF_ISSUER?: string
  APP_ORIGIN?: string
}

export type Variables = {
  user: FreebuffUser
  db: D1Database
}

export type AppContext = { Bindings: Env; Variables: Variables }
