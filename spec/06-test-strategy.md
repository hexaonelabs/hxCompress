# Test strategy

## Tooling
Vitest, Testing Library (Angular), `@vitest/coverage-v8`, jsdom (or happy-dom). Tauri plugins and compressorjs are always faked at the service boundary.

## Gate
Lines, branches, functions, statements each ≥ 85% globally. Excluded: `main.ts`, config files, `*.spec.ts`, generated code. Gate enforced in `vitest` config thresholds and by the validation agent.

## Levels
| Level | Scope | Examples |
|-------|-------|----------|
| Unit | pure utils, services | size formatting, unique naming, option mapping, MIME fallback detection |
| Store | `CompressionStore` with fake services | debounce and superseded previews, sequential batch, per-file error isolation, no-gain handling |
| Component | each feature component | labelled controls, keyboard operation, disabled Compress button without destination, status rendering |
| Manual smoke | real Tauri app on macOS | add 3 images, preview, choose folder, compress, verify output sizes and names, WebP behaviour |

## Key cases
- Quality 1.0 vs 0.5 produces different `quality` option; empty max W/H omitted from options.
- Requested WebP but result is PNG: file saved with `.png` and warning shown.
- Result larger than original: original bytes written, status "skipped (no gain)".
- Existing destination file: `name (1).jpg`, never overwritten.
- One corrupt file in a batch of three: two succeed, one error listed.
- Rapid setting changes: only the latest preview is shown.
- Object URLs revoked on replace and on remove.

## Test data
Generated in memory (tiny canvas blobs / byte arrays). No binary fixtures committed except if strictly needed and under 50 KB.

## E2E screenshots
Playwright (`@playwright/test`, Chromium only) runs the Angular dev server (`pnpm start`, port 1420) in a plain browser with the Tauri runtime mocked. Run locally with `pnpm e2e:install` once, then `pnpm e2e`.

- `e2e/tauri-mock.init.js` is injected with `page.addInitScript`; it installs `window.__TAURI_INTERNALS__` and keeps an in-memory virtual file system. Mocked IPC commands: `plugin:dialog|open`, `plugin:fs|read_file`, `plugin:fs|write_file`, `plugin:fs|exists`, `plugin:fs|stat`, `plugin:path|join`, `plugin:opener|reveal_item_in_dir`, `plugin:event|listen` and `plugin:event|unlisten` (drag and drop). Production code is not modified.
- Fixtures are generated at runtime with canvas (JPEG, PNG, WebP). No binary files are committed.
- `e2e/screenshots.spec.ts` drives add files, preview at high quality, preview at low quality and resized, choose folder, compress, in light and dark. It asserts the file list, both preview panes, the saved percentage, Compress disabled until a destination exists, the summary count and the virtual file system output names. PNGs go to `e2e/screenshots/<nn-name>.<light|dark>.png` (gitignored).
- CI job `e2e` uploads the PNGs as the `screenshots` artifact. For pull requests from the same repository it also pushes them to the `ci-screenshots` branch under `pr-<number>/<short-sha>/` (only the latest sha folder per PR is kept), and the `CI report` comment embeds them through raw.githubusercontent.com (light inline, dark in a collapsed block). Fork PRs get a "not available" note.
- Cleanup: `.github/workflows/cleanup-screenshots.yml` runs when a pull request is closed or merged and deletes `pr-<number>/` from `ci-screenshots`, never touching other PR folders or other branches.
- Limitation: screenshots come from Chromium with a mocked Tauri runtime, not from the real WKWebView window. The native file dialog and WebView-specific rendering still need manual verification (see Manual smoke).
- E2E files are outside `src/`, so they are not picked up by `ng test`, ESLint (scope `src/`) or `ng build`.
