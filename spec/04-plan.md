# Implementation plan

## Phases

| Phase | Goal | Tasks | Exit criteria |
|-------|------|-------|---------------|
| P0 Foundations | Clean template, deps, tooling, git | T-001 to T-006 | `pnpm install`, `pnpm lint`, `pnpm test`, `pnpm tauri dev` all run on the empty shell |
| P1 Core services | Models, utils, compressor and fs services | T-010 to T-013 | Services unit tested, no UI yet |
| P2 State | Signal store and batch orchestration | T-020 | Store tested with fake services |
| P3 UI | Dropzone, list, preview, settings, layout | T-030 to T-034 | Manual run: add, preview, compress, files written |
| P4 Hardening | Errors, WebP probe, a11y, CSP check | T-040 to T-042 | All FR/NFR covered |
| P5 Release gate | Lint, coverage ≥ 85%, README, commits/PR | T-050 to T-052 | Gate green |

## Sequencing

P0 → P1 → P2 → P3 → P4 → P5. Within P1, T-010 first, then T-011/T-012/T-013 can run in parallel (separate files). The workflow is TDD: for each phase the IMPL agent first adds contract skeletons, the TEST agent writes failing tests, then the IMPL agent implements until green. Tests are never written in the same pass as the code.

## Milestones

- M1: shell builds and runs with tooling (end P0).
- M2: end-to-end compression of one file through the store, no UI (end P2).
- M3: usable app (end P3).
- M4: gate green and PR ready (end P5).
