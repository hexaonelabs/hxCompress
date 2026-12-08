# Tasks

Legend: owner = implementation agent (IMPL), test agent (TEST), validation agent (VALID). Each task lists acceptance criteria (AC).

**TDD order:** within a phase, TEST tasks (T-013, T-021, T-035, T-042) run BEFORE the matching IMPL tasks. IMPL first provides contract skeletons (stubs throwing `Not implemented`), TEST writes failing tests, then IMPL makes them pass without editing the tests.

## P0 Foundations

- **T-001** (IMPL) Align package manager. Replace `bun run` with `pnpm` in `src-tauri/tauri.conf.json` (`beforeDevCommand`, `beforeBuildCommand`), run `pnpm install`, commit `pnpm-lock.yaml`. AC: `pnpm start` and `pnpm build` succeed.
- **T-002** (IMPL) Tauri hardening and plugins. Add `tauri-plugin-dialog` and `tauri-plugin-fs` (Rust + JS), remove `greet`, set CSP, window size/min size, capabilities per ARD §5. AC: `cargo clippy -D warnings` clean, app launches.
- **T-003** (IMPL) Add `compressorjs` and verify its options against the installed version's README/types (quality, maxWidth, maxHeight, mimeType, convertSize, convertTypes, strict, checkOrientation). Record findings in `spec/03-adr/ADR-003` if behaviour differs. AC: types import cleanly.
- **T-004** (IMPL) ESLint setup (`ng add angular-eslint`), `lint` script with `--max-warnings 0`. AC: `pnpm lint` passes.
- **T-005** (IMPL) Test setup per ADR-004 with coverage thresholds 85, scripts `test` and `test:coverage`. AC: a trivial spec runs and coverage report is produced.
- **T-006** (VALID) `git init`, `.gitignore` check, first commit on a feature branch. AC: clean tree after commit.

## P1 Core services

- **T-010** (IMPL) Models and `format.util.ts` (sizes, percent, MIME/extension map, name sanitising, unique name suffixing). AC: pure functions, no I/O.
- **T-011** (IMPL) `CompressorService`: settings → options, promise wrapper, result MIME verification (`FormatFallback`), encoder probe. AC: FR-2, FR-8, ADR-003.
- **T-012** (IMPL) `FileSystemService` interface + Tauri implementation: `pickImages`, `pickFolder`, `readFile`, `writeFile`, `exists`, `openFolder`. AC: only file importing Tauri plugins.
- **T-013** (TEST) Unit tests for T-010 to T-012 (fake canvas/Compressor, fake plugins). AC: services ≥ 90% coverage.

## P2 State

- **T-020** (IMPL) `CompressionStore`: queue, selection, settings with persistence (optional), destination, debounced preview, sequential batch, progress, summary, per-file error isolation. AC: FR-3, FR-4, FR-6, FR-9.
- **T-021** (TEST) Store tests with fake services and fake timers (debounce, supersede, error isolation, no overwrite).

## P3 UI

- **T-030** (IMPL) App layout shell (3 areas, responsive to min 800×600).
- **T-031** (IMPL) Dropzone + Tauri drag-drop event + "Add images".
- **T-032** (IMPL) File list with selection, remove, status. Neutral selected background, no colored accent border.
- **T-033** (IMPL) Preview component: before/after, sizes, percent saved, object URL lifecycle.
- **T-034** (IMPL) Settings panel: quality slider, max W/H, format select with support state, destination picker, Compress button, summary, PNG hint.
- **T-035** (TEST) Component tests with Testing Library (labels, keyboard, disabled states, events).

## P4 Hardening

- **T-040** (IMPL) Error and edge states (unsupported file, empty queue, no destination, write failure).
- **T-041** (IMPL) Accessibility pass: labels, focus order, live region for progress.
- **T-042** (TEST) Edge case tests (T-040) and a11y smoke assertions.

## P5 Release gate

- **T-050** (VALID) Run `pnpm lint`, `pnpm test:coverage` (≥ 85% everywhere), `cargo fmt --check`, `cargo clippy -D warnings`, `pnpm build`. Report failures to the owner agent; do not fix code.
- **T-051** (IMPL) Replace template README with project README (usage, dev, build).
- **T-052** (VALID) Commits (conventional, English, with attribution), push and PR only after T-050 is green and only if the user asks for a PR.

## P6 E2E screenshots

- **T-060** (IMPL) Playwright setup and Tauri mocks: `@playwright/test`, `playwright.config.ts`, `e2e/tauri-mock.init.js` (IPC, events, virtual fs, canvas fixtures), scripts `e2e` and `e2e:install`. AC: `pnpm e2e` runs against the mocked app, production code unchanged.
- **T-061** (IMPL) Screenshot specs `e2e/screenshots.spec.ts`: 01-empty, 02-files-added, 03-preview-high-quality, 04-preview-low-quality-resized, 05-after-compress-summary, light and dark, with smoke assertions. AC: 10 PNGs produced.
- **T-062** (IMPL) CI publishing and PR comment: `e2e` job, `scripts/publish-screenshots.sh` (`ci-screenshots` branch, latest sha per PR), `### Screenshots` section in the CI report, `.github/workflows/cleanup-screenshots.yml` on PR close, PR template update. AC: same-repo PR comment embeds the images, fork PRs get a fallback note.

## P7 Releases

- **T-070** (IMPL) release-please setup: `release-please-config.json`, `.release-please-manifest.json` (0.1.0), `src-tauri/tauri.conf.json` reads the version from `../package.json`, `Cargo.toml` and `Cargo.lock` synced via `extra-files`. AC: config parses, jsonpaths update exactly one line each.
- **T-071** (IMPL) `.github/workflows/release.yml`: `release-please` job (outputs `release_created`, `tag_name`, optional `RELEASE_PLEASE_TOKEN`) and `build` matrix job (macOS Apple Silicon, macOS Intel, Windows, Linux) uploading installers to the existing release with `tauri-action`. AC: no duplicate release, build only when a release was created.
- **T-072** (IMPL) `.github/workflows/pr-title.yml` enforcing Conventional Commit PR titles, and the PR template line about it. AC: `chore(main): release X.Y.Z` passes.
- **T-073** (IMPL) `scripts/check-versions.mjs` (package.json, Cargo.toml, Cargo.lock, tauri.conf.json) in the CI `lint` job, plus the `package` job (`pnpm tauri build --bundles deb`) and its row in the CI report. AC: a drifting version fails CI.
- **T-074** (IMPL) Documentation: README "Download and install" and "Releasing" sections, ADR-005. AC: unsigned-app workarounds and the semver rules are documented; repository settings to enable are listed.
