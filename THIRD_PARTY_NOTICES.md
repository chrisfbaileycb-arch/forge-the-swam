# Third-Party Notices

**Forge the Swarm** incorporates open-source components and adaptations under the licenses below.

## FreeToken

- **Source**: https://github.com/chrisfbaileycb-arch/FreeToken
- **Base commit**: `58f4b9ec0e166205c4dfd0c6ec184ea83b5957e6`
- **License**: Apache-2.0

Forge the Swarm builds a browser-based Progressive Web App UI, offline storage, Web Push integration, and hosted multi-provider streaming proxy on top of the web workspace specification. It does not compile or embed the upstream Python/CUDA inference engine.

## Ruflo

- **Source**: https://github.com/chrisfbaileycb-arch/ruflo
- **Commit**: `72df96c297142d5518254650f28956e0844c7daf`
- **License**: MIT — Copyright (c) 2024-2026 ruvnet

Adapted modules:

- `v3/@claude-flow/swarm/src/domain/entities/agent.ts` → `src/vendor/ruflo/agent.ts`
- `v3/@claude-flow/swarm/src/domain/entities/task.ts` → `src/vendor/ruflo/task.ts`
- `v3/@claude-flow/memory/src/json-security.ts` → `src/vendor/ruflo/json-security.ts`

Agent and Task entities replace Node `crypto.randomUUID` imports with browser Web Crypto. Capability-match selection in `src/lib/orchestrator.ts` is adapted from Ruflo's `CoordinationService`. DAG scheduling, provider transport, IndexedDB persistence, PWA offline caching, Web Push notifications, UI, and Express SSE proxy are implemented for Forge the Swarm. This is a portable browser subset, not a claim of full Ruflo runtime parity.

## Runtime & Build Dependencies

React, Vite, `vite-plugin-pwa`, Workbox, Express, `web-push`, Tailwind CSS, TypeScript, and Lucide retain their respective open-source licenses as recorded in `package.json`.
