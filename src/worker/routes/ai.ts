import { Hono } from 'hono'

import { externalHealth, openrouterKeyStatus } from '../externalAi'
import { privateJson } from '../auth'
import { ensureSchema, seedAiModels } from '../db'
import type { AppContext } from '../env'

export const ai = new Hono<AppContext>()

ai.get('/catalog', async (c) => {
  const db = c.env.DB
  if (db) {
    await ensureSchema(db)
    await seedAiModels(db)
    const rows = await db.prepare(`SELECT * FROM ai_models WHERE enabled = 1 ORDER BY provider, name`).all()
    return privateJson(c, { items: rows.results })
  }
  const { CATALOG_SEED } = await import('../modelCatalog')
  return privateJson(c, { items: CATALOG_SEED.map((m) => ({ id: m.id, name: m.name, provider: m.provider, model: m.model, size: m.size, description: m.description, free: m.free ? 1 : 0, enabled: 1 })) })
})

ai.get('/health', async (c) => {
  const h = await externalHealth(c.env)
  return c.json({ ok: true, ...h, openrouterKeys: openrouterKeyStatus(c.env) })
})
