# hxCompress — Specifications

Desktop app (Tauri v2 + Angular) that wraps [compressor.js](https://github.com/fengyuanchen/compressorjs) in a minimal UI to reduce image file size, with a before/after preview and a user-chosen output folder.

## Index

| File | Purpose |
|------|---------|
| [01-prd.md](01-prd.md) | Product requirements: goals, users, user stories, functional and non-functional requirements |
| [02-ard.md](02-ard.md) | Architecture: components, data flow, Tauri permissions, project layout |
| [03-adr/](03-adr/) | Architecture decision records |
| [04-plan.md](04-plan.md) | Phased implementation plan and milestones |
| [05-tasks.md](05-tasks.md) | Task breakdown with ids, dependencies, acceptance criteria |
| [06-test-strategy.md](06-test-strategy.md) | Test strategy, tooling, 85% coverage gate |
| [07-agent-workflow.md](07-agent-workflow.md) | Subagent roles, models and hand-offs |

## Decisions already made

- Desktop shell: **Tauri v2** (already scaffolded).
- Frontend: **Angular 22**, standalone components, signals (already scaffolded).
- Exposed settings: **quality (0–1)**, **max width / max height**, **output format (JPEG / PNG / WebP)**.
- Tooling: **pnpm**, **Vitest + Testing Library**, **ESLint**, coverage gate **≥ 85%**.

## Known state of the repo at analysis time (2026-12-08, before implementation)

- Only the template was committed. Dependencies never installed. No lockfile.
- Still the stock Tauri + Angular template (`greet` command, logos).
- `compressorjs`, `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs` not installed.
- `tauri.conf.json` calls `bun run ...` while pnpm is the chosen manager: must be aligned (task T-001).
- CSP is `null` (disabled): must be set (task T-002).
- No test runner, no lint config.

## Open caveat

compressor.js documentation could not be re-checked through Context7 in this session (API key error). The behaviour described in the specs comes from prior knowledge of the library (options `quality`, `maxWidth`, `maxHeight`, `mimeType`, `convertSize`, `convertTypes`, `strict`, `checkOrientation`; `success`/`error` callbacks). Task T-003 requires verifying the options against the installed version before relying on them.
