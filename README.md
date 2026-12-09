# Forge the Swarm × Ruflo

**Forge the Swarm** is an offline-ready Progressive Web App (PWA) for orchestrating multi-agent workflows in the browser, backed by a single-origin Express streaming inference proxy and Web Push notifications. Visitors open a URL—no local Python, CUDA, Node, or CLI runtime installation is required on their device.

## Architecture & Capabilities

- **Five-Agent Ruflo DAG Orchestrator**: Executes `Planner → (Researcher ‖ Architect) → Reviewer → Synthesizer` using browser-adapted Ruflo `Agent` and `Task` domain entities with capability-based assignment, lifecycle guards, dependency verification, bounded retries (up to 10 total calls per run), and `AbortController` cancellation.
- **Offline-First Progressive Web App**: Powered by `vite-plugin-pwa` (`injectManifest`) and a custom Workbox Service Worker (`src/sw.ts`) with precached application assets, runtime font/capability caching, standalone install prompt (`usePWAInstall`), and an IndexedDB-backed **Offline Mission Queue**.
- **IndexedDB Knowledge Vault & Run History**: Local browser storage (`forge-the-swarm-db`) persists Knowledge Vault notes with automatic keyword-overlap retrieval grounding, full run transcripts, and sanitized workspace exports (JSON and Markdown) that exclude all API keys and server tokens.
- **Web Push Notifications**: End-to-end VAPID Web Push integration (`/api/push/vapid-public-key`, `/api/push/subscribe`, `/api/push/unsubscribe`, `/api/push/notify`) with automatic fallback to local Service Worker notifications when offline.
- **BYOK Streaming Proxy**: Single-origin Express proxy supporting **OpenRouter**, **Groq**, **native Cohere v2**, and server-approved **Custom OpenAI-compatible (`/v1`)** APIs, plus an explicit **Offline Demo (Scripted)** mode that runs the full 5-agent DAG locally with zero network dependency.
- **Provider Settings & Opt-In Key Storage**: Per-provider model presets, live catalog loading (`POST /api/models`), compact bottom status bar displaying active model ID and preset tier label (presets, not measured latency benchmarks), strictly opt-in `localStorage` key persistence, and a one-click **Forget All Saved Keys** action.

**Runtime Boundaries**: Agents generate text only; they do not execute shell commands, modify remote repositories, or browse external websites. Offline Demo mode produces deterministic local output and is not live remote AI inference. This workspace adapts a portable subset of Ruflo entities rather than the full CLI/MCP/AgentDB runtime.

## Local Development & Verification

Requires **Node.js 22+**.

```sh
npm install
npm run dev      # Starts Express + Vite dev middleware on http://localhost:3000
npm test         # Runs orchestrator and proxy security unit tests
npm run lint     # Runs TypeScript type-checking (tsc --noEmit)
npm run build    # Type-checks and builds production client + PWA bundle in dist/
npm start        # Starts the single-origin production server (serves dist/ and /api/*)
```

## API Contract

### `POST /api/chat`

Streams Server-Sent Events (SSE) with backpressure and `X-Accel-Buffering: no`. Enforces a 256 KB request body limit, 4,096 output token cap, 120-second server timeout (125 seconds client), same-origin checks, and a 60 requests/minute per-IP sliding window rate limiter.

| Provider | Upstream Endpoint | Notes |
| --- | --- | --- |
| `openrouter` | `https://openrouter.ai/api/v1/chat/completions` | Sends `HTTP-Referer` (`APP_ORIGIN`) and `X-Title: Forge the Swarm`. |
| `groq` | `https://api.groq.com/openai/v1/chat/completions` | Strips optional `groq/` model prefix automatically. |
| `cohere` | `https://api.cohere.com/v2/chat` | Streams native Cohere v2 SSE events (`content-delta` / `message-end`), normalized in-browser. |
| `custom` | `${baseUrl}/chat/completions` | Include `/v1`. Origin must be listed in `CUSTOM_API_ORIGINS` or match `OLLAMA_BRIDGE_URL`. |

User-supplied `apiKey` always takes precedence. Server-side provider keys are never supplied to anonymous callers and require a matching `serverAccessToken` validated via constant-time comparison against `SERVER_CREDIT_ACCESS_TOKEN`.

### `POST /api/models`

Lists available model IDs for `openrouter` (public catalog works without a key), `groq`, `cohere` (`/v1/models` mapped `name → id`), or an approved `custom` endpoint. Users can always enter any model ID manually.

### `GET /api/providers` & `GET /api/health`

- `GET /api/providers`: Reports Ollama bridge availability and Web Push VAPID public key without exposing any secrets.
- `GET /api/health`: Container liveness check returning `{ "status": "ok", "app": "Forge the Swarm" }`.

### Web Push Endpoints

- `GET /api/push/vapid-public-key`: Returns the active VAPID public key.
- `POST /api/push/subscribe` / `POST /api/push/unsubscribe`: Registers or removes a browser `PushSubscription` (HTTPS non-private endpoints only).
- `POST /api/push/notify`: Dispatches a Web Push notification payload to subscribed clients.

## Server Environment Variables

Configure these variables in your hosting platform (see `.env.example`):

- `PORT`: Listening port (defaults to `3000`).
- `APP_ORIGIN`: Public HTTPS origin used for origin verification and OpenRouter `HTTP-Referer` attribution.
- `CUSTOM_API_ORIGINS`: Comma-separated exact HTTPS origins approved for custom OpenAI-compatible APIs.
- `OLLAMA_BRIDGE_URL`: Exact administrator-approved Ollama bridge base URL including `/v1` (note: from a hosted server, `localhost` refers to the server itself, not a visitor's computer).
- `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `COHERE_API_KEY`, `CUSTOM_API_KEY`: Optional server-side credentials.
- `SERVER_CREDIT_ACCESS_TOKEN`: Shared secret required to authorize server-funded provider access.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: Persistent Web Push VAPID credentials (ephemeral keys are generated automatically in development if unset).

All secrets stay strictly server-side; never prefix credentials with `VITE_`.

## Deployment (Docker / Render / Cloud Run)

A production multi-stage `Dockerfile` (Node 22 slim) is included at the repository root:

```sh
docker build -t forge-the-swarm .
docker run -p 3000:3000 -e APP_ORIGIN=https://your-domain.example forge-the-swarm
```

Deploy directly to **Google Cloud Run**, **Render**, or any Node 22 container host. Static-only hosting (such as GitHub Pages) cannot run `/api/chat` or `/api/push/*`.

## Security & Privacy

- **Zero Server Key Persistence**: User API keys are forwarded over HTTPS to the chosen upstream provider and are never persisted or written to server logs.
- **SSRF Protection**: Custom endpoints require explicit HTTPS origin allowlisting, reject embedded URL credentials, verify DNS answers strictly against public IPv4 ranges (rejecting loopback, RFC 1918, link-local/metadata, and IPv6), and disable HTTP redirects (`redirect: 'error'`).
- **Production Headers**: Production responses emit `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, strict Content-Security-Policy, and `Cache-Control: no-cache` for `sw.js` and `manifest.webmanifest`.
- **Client Data Discipline**: Model output is rendered strictly as text (never raw HTML), `localStorage` key persistence is opt-in and unencrypted, and workspace exports strip all credentials.

## Licenses & Attributions

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
