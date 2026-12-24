> **Independent Nimi adaptation** of [activepieces/activepieces](https://github.com/activepieces/activepieces)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Activepieces (Nimi App Adaptation)

Local-first visual workflow automation studio adapted from the MIT-licensed open-source core of [Activepieces](https://github.com/activepieces/activepieces) (`v0.96.0`, upstream baseline commit `a7c64d18`) for Nimi (`managed-web` + `web`).

## License & OSI Compliance

- Preserves the upstream MIT `LICENSE` verbatim (`Copyright (c) 2020-2024 Activepieces Inc.`).
- All Enterprise-licensed directories (`packages/ee/`, `packages/server/api/src/app/ee/`) and the upstream multi-service monorepo (`packages/`) have been completely removed so this repository contains 100% OSI-clean MIT code.

## Nimi Integration Summary

- **App ID**: `io.github.nimiplatform.activepieces` (`public_slug: activepieces`)
- **Carriers**: `managed-web`, `web` (`access_mode: guest-preview`, `surface_tone: auto`, `routing_mode: spa`)
- **Dev Port**: `4474` (`http://127.0.0.1:4474`)
- **AI Slot**: `flow_architect` (`text.generate`, `required: true`), mounted via `<nimi-model-pill slot-id="flow_architect">` exclusively inside the on-demand **AI Flow Architect** drawer
- **Cross-App Integration**: `io.github.nimiplatform.activepieces.flows.v1` (`flows.list`, `flows.get_runs`)

## Development Commands

```bash
pnpm install
pnpm run sync
pnpm run dev:web-renderer   # Vite dev server on http://127.0.0.1:4474
pnpm run typecheck
pnpm run test
pnpm run build              # managed-web -> dist/renderer
pnpm run build:web          # web -> dist-web
pnpm run check
pnpm run pack
```
