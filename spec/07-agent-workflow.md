# Agent workflow

| Role | Model | Effort | Responsibilities | Must not |
|------|-------|--------|------------------|----------|
| ANALYSIS | Haiku | medium | Repo exploration, file search/filtering, docs reading, reporting facts | Edit files |
| IMPL | Sonnet 5.5 | medium | Production code (Angular, Tauri config, Rust glue), per task in `05-tasks.md` | Write tests |
| TEST | Sonnet 5.5 | medium | Unit, store and component tests; coverage improvements | Change production code beyond testability hooks agreed with IMPL |
| VALID | Haiku | medium | Run lint, tests, coverage (≥ 85%), build; report; then commits and PRs | Fix code, lower thresholds, skip hooks |

## Hand-offs (TDD: tests before implementation)
1. ANALYSIS reports facts (done: repo state in `README.md`).
2. IMPL sets up tooling and creates contract skeletons only (types, interfaces, injection tokens, stubs that throw `Not implemented`).
3. TEST writes the tests against those contracts and the specs. They must fail for the right reason (`Not implemented`), never for setup errors.
4. IMPL implements until the tests are green, without editing the tests. A test change needs TEST's agreement.
5. Repeat 2 to 4 per phase (services/store, then UI components).
6. VALID runs the gate. On failure it reports exact output to the orchestrator, who routes it to IMPL or TEST.
5. VALID commits only after a green gate, one logical commit per phase, English conventional messages, with the required attribution trailer. PRs are opened only when the user asks.

## Project rules to pass to every agent
- Everything written (code, comments, docs, commits, PRs) is in English.
- UI rule: never use a colored accent border on rounded elements to show active/selected state; use neutral background plus accent colored icon/text.
- Tauri imports only in the `tauri-*` services; compressorjs only in `CompressorService`.
- Do not modify the user's original image files.
