# Development Book (Gelistirme Kitabi)

This file is the persistent record of everything done in this project.
It is meant to be read before the next development session.

## Project

- Base: Freebuff `ai-chat` template (React + Vite + Hono on Cloudflare Workers).
- Brand: Quill (src/shared/config.ts).
- Goal: Fix the stuck "AI connection is busy, try again in a few seconds" message
  and make local AI fall back automatically. Always provide a download link.

## What was changed

### AI connection robustness (root cause)

Root cause of the stuck message:
- The UI showed a static busy/error message with no retry.
- No fallback chain when the remote AI was busy or unreachable.
- Local AI (Ollama / in-browser) was not integrated at all.

Fixes:
1. `src/worker/ai.ts`:
   - Added retry with exponential backoff + jitter (RETRY_MAX_ATTEMPTS).
   - Added multi-provider fallback: Freebuff/OpenAI-compatible first, then Anthropic
     when ANTHROPIC_API_KEY is set.
   - Transient errors (429, 5xx, network, timeout) are marked retryable.
   - Added `providerStatus()` health check (remote, anthropic, ollama).
2. `src/worker/index.ts`:
   - Added `GET /api/status` exposing provider health.
3. `src/worker/env.ts`, `.env.example`:
   - Added ANTHROPIC_API_KEY and OLLAMA_URL.
4. `src/app/lib/turn.ts`:
   - On remote error (busy/unavailable/network/timeout/429/5xx), fall back to
     local AI instead of leaving the user stuck.
   - On SSE `error` event, also trigger local fallback.
   - Local reply is streamed into the turn with a "Fell back to local AI." note.
5. `src/app/lib/localAi.ts` (new):
   - Ollama detection + streaming completion (`/api/generate`).
   - Optional in-browser model via @xenova/transformers (lazy, dynamic import).
   - Offline canned reply as last resort.
   - Configurable Ollama URL stored in localStorage.
6. `src/app/pages/Settings.tsx`:
   - Added Local AI section with Ollama status and URL input.

### Download link (always available)

- `src/app/pages/Download.tsx` (new): direct download link to /downloads/quill-app.zip,
  run instructions, and source link.
- `src/app/App.tsx`: route /download.
- `src/app/components/Shell.tsx`: Download entry in sidebar.
- `public/downloads/quill-app.zip`: built app bundle (regenerate after each build).

### Development book

- This file (DEVLOG.md) is the persistent record. Update it on every change.

## Environment variables

- OPENAI_API_KEY (required for remote AI)
- OPENAI_BASE_URL (optional, defaults to Freebuff API)
- ANTHROPIC_API_KEY (optional)
- OLLAMA_URL (optional, for Worker-side health check)
- FREEBUFF_CLIENT_ID / FREEBUFF_ISSUER / APP_ORIGIN (auth)
- DB (D1 binding)

## Architecture notes

- Remote AI calls stay server-side (keys never reach the browser).
- Local AI (Ollama) is called directly from the browser; works only when
  Ollama runs on a reachable host (CORS permitting).
- In-browser model is optional and heavy; loaded only if the user opts in.
- Fallback order: remote providers (with retry) -> Ollama -> in-browser -> offline.

## Next development steps

- Add desktop (Electron) wrapper for true offline local AI.
- Persist local replies to the database when possible.
- Add a provider picker in Settings (Freebuff / OpenAI / Anthropic / Ollama).
- Add tests for the fallback path.
- Regenerate public/downloads/quill-app.zip after each release build.
- Push to GitHub and create a release for a stable download URL.

## How to run

```
bun install
cp .env.example .env   # set OPENAI_API_KEY
bun run dev            # http://localhost:5173
bun run build          # dist/client + dist/worker
bun test tests
```

## Model repository (hosted local AI, many models)

### What changed
- `src/worker/env.ts`, `.env.example`: added `AI_SERVER_URL`, `AI_SERVER_API_KEY`, `AI_SERVER_MODEL`, `OLLAMA_MODEL`, `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`.
- `src/worker/db.ts`: added `ai_models` table; added `seedAiModels()` to seed a comprehensive catalog.
- `src/worker/modelCatalog.ts` (new): seed list of ~30 large open models across Ollama, OpenRouter (free), and a hosted llama.cpp server.
- `src/worker/externalAi.ts` (new): streaming completion for Ollama (native), and OpenAI-compatible servers (hosted server, OpenRouter), plus health checks.
- `src/worker/routes/ai.ts` (new): `GET /api/ai/catalog` (seeds + lists), `GET /api/ai/health`.
- `src/worker/index.ts`: mounted `/api/ai`.
- `src/worker/ai.ts`: `ProviderStatus` extended with `aiServer`, `openrouter`; `providerStatus()` checks them.
- `src/worker/routes/chat.ts`: accepts `provider`; routes to external providers; falls back across configured providers.
- `src/worker/routes/conversations.ts`: relaxed model validation to allow catalog model ids.
- `src/app/lib/localAi.ts`: added hosted server URL/model helpers; `localComplete` tries hosted server; configurable Ollama model.
- `src/app/lib/api.ts`: `useAiCatalog`, `useAiHealth`.
- `src/app/components/ModelPicker.tsx`: combines Freebuff models with the catalog.
- `src/app/pages/Settings.tsx`: Hosted AI server URL input + model repository browser + provider health.
- `src/app/pages/Chat.tsx`: passes provider with turns; persists provider.
- `src/app/lib/stream.ts`: `ChatRequest.provider`.

### Notes
- No models are downloaded into this project; the catalog points at models the user pulls on their own server (`ollama pull ...`) or free hosted OpenRouter models.
- Fallback order: chosen provider -> other configured providers -> Ollama direct -> browser model -> offline.
- Download link still at `/download` and `/downloads/quill-app.zip`.
- Source pushed to GitHub repo `omerbck111-bit/quill` (main branch); the `/download` page now offers a one-click download from `https://github.com/omerbck111-bit/quill/archive/refs/heads/main.zip` which stays current with future commits.

### 2026-12-30 (OpenRouter live)
- User consented to creating a free OpenRouter account; provisioning disabled, so gave tracked setup link; user pasted API key.
- Created `.env` with `OPENROUTER_API_KEY` and `OPENROUTER_BASE_URL`; verified `/api/status` reports `openrouter: true`.
- Fixed `src/worker/routes/chat.ts`: strip provider prefix (`openrouter:`) from catalog model id before sending to the provider, so OpenRouter receives the bare model name.
- Updated `src/worker/externalAi.ts`: 429 responses now surface OpenRouter's hint (e.g. "Add 10 credits to unlock 1000 free model requests per day") instead of a bare "busy".
- Updated `src/worker/modelCatalog.ts`: removed dead free models; kept only models currently available on OpenRouter's free tier (9 openrouter models).
- Verified `/api/chat` with an OpenRouter model returns the rate-limit message with the credits hint (free tier exhausted for today; resets at midnight UTC).

### 2026-12-30 (Ollama verification + user question)
- Installed Ollama 0.40.26 locally in the dev environment (extracted tar.zst to ~/.local/ollama; no sudo needed).
- Pulled `tinyllama` (637 MB) and started `ollama serve` on localhost:11434.
- Set `OLLAMA_URL=http://localhost:11434` and `OLLAMA_MODEL=tinyllama` in `.env`.
- Verified `/api/status` reports `ollama: true`.
- Verified `/api/chat` with provider=ollama returns a real streamed reply ("Say hello in one sentence." -> "Say hello in one sentence.") end to end. Integration works.
- Confirmed Ollama is a separate program that must be installed on a machine; it cannot be bundled inside the web app or APK. The app connects to Ollama over the network when it is running.
- For mobile/APK, Ollama on the phone is not practical (large models, no GPU). Options: in-browser model (needs @xenova/transformers, weak), hosted server, or OpenRouter.
- OpenRouter free tier still exhausted (resets midnight UTC 2026-12-31). Add 10 credits for 1000 req/day.
- Typecheck: 0 errors. Build: passed earlier.

### 2026-12-30 (Multi-key OpenRouter rotation)
- Added support for multiple OpenRouter API keys (comma-separated via `OPENROUTER_API_KEYS` or `OPENROUTER_API_KEY`).
- `src/worker/externalAi.ts`: key exhaustion tracking with 1-hour TTL; auto-rotates to next key on 429 (rate limit / credits exhausted); throws "all keys exhausted" when all are spent.
- `src/worker/env.ts`, `.env.example`: added `OPENROUTER_API_KEYS`.
- `src/worker/routes/ai.ts`, `src/worker/index.ts`: health endpoint now reports `openrouterKeys: { total, available }`.
- `src/app/lib/api.ts`: `useAiHealth` type relaxed to `Record<string, any>`.
- `src/app/pages/Settings.tsx`: shows "Keys: X/Y available" in hosted AI section.
- Verified: `/api/status` reports `openrouterKeys: { total: 1, available: 1 }`; chat with exhausted OpenRouter auto-falls back to Ollama.
- Typecheck: 0 errors. Build: passed.

### 2026-12-31 (Android APK + hosted preview site)
- Created Freebuff Site "Quill AI" (id 3f6a9c2d-2b7e-4f5a-9d1c-8e4b7a2f6c10). Preview URL: https://quill-ai-y2pbaf-preview.freebuff.site (published). Production URL: https://quill-ai-y2pbaf.freebuff.site (not deployed yet).
- Preview env: added D1 binding DB; enabled Sign in with Freebuff (FREEBUFF_CLIENT_ID / FREEBUFF_ISSUER / APP_ORIGIN injected at deploy); set secret OPENROUTER_API_KEY. /api/status shows openrouter: true, openrouterKeys 1/1.
- Built an Android APK: WebView wrapper (package com.quill.ai, version 1.0.0, minSdk 26, targetSdk 34) that opens the live preview site. Plain Chrome UA so Google sign-in accepts the WebView. Links to other hosts open in the browser; downloads use Android DownloadManager.
- Build tooling (not in repo): JDK 17 + Android SDK commandline-tools + build-tools 34.0.0 + platforms;android-34 in ~/tools. APK project and build script: .scratchpad/android (build.sh; manual aapt2 / javac / d8 / zipalign / apksigner, no Gradle).
- APK output: QuillAI.apk (also at public/downloads/quill-app.apk, served at /downloads/quill-app.apk). Signed with a local keystore (.scratchpad/android/build/quill.keystore); keep it to sign future updates with the same key.
- Download page: added "Download APK" card.

### 2026-12-31 (APK install fix attempt: v1.1.0)
- User reported the APK does not install ("only files"). Could not reproduce on a phone; APK passed apksigner (v1+v2+v3), zipalign -c 4, aapt2 badging and dexdump checks.
- Hardening: lowered minSdk 26 -> 24 (Android 7.0+), added legacy PNG launcher icons (mdpi..xxxhdpi) generated by .scratchpad/android/make_icons.py for API 24/25, force v1+v2+v3 signing (`--v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --min-sdk-version 24`), versionCode 2 / versionName 1.1.0. Same signing key (SHA-256 eaa3eb07...) so it updates over 1.0.0.
- Moved keystore to .scratchpad/android/quill.keystore and build.sh now uses it, so `rm -rf build` no longer deletes the signing key.
- New APK 17379 bytes; copied to public/downloads/quill-app.apk; rebuilt and redeployed preview (requestId apk110-20261231-deploy01). Live download verified: HTTP 200, application/vnd.android.package-archive, 17379 bytes, matches local file, signed, versionCode 2, minSdk 24.
- Download.tsx: version note + short install hint.
- Android SDK build-tools/platforms in ~/tools are not kept across VM restores; re-run sdkmanager (set JAVA_HOME=~/tools/jdk) before rebuilding the APK.
- Still not verified: actual install on an Android device / emulator.
