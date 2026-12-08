# ARD — Architecture

## 1. Context

Tauri v2 shell (Rust) hosting an Angular 22 SPA in a system WebView. All compression happens in the WebView via compressor.js (Canvas based). Rust is kept minimal: it only registers plugins. File access goes through official Tauri plugins.

```
┌────────────────────── Tauri window ──────────────────────┐
│ Angular SPA                                              │
│  UI components ── CompressionStore (signals)             │
│        │                  │                              │
│        │        ┌─────────┴─────────┐                    │
│        │   CompressorService   FileSystemService         │
│        │   (compressorjs)      (plugin-dialog/plugin-fs) │
└────────┼───────────────────────────┼─────────────────────┘
         │                           │ IPC
         └──────────── Rust: tauri + plugin-dialog + plugin-fs
```

## 2. Components (frontend, `src/app/`)

| Unit | Responsibility |
|------|---------------|
| `core/models` | Types: `ImageItem`, `CompressionSettings`, `OutputFormat`, `ItemStatus`, `CompressionResult` |
| `core/compressor.service.ts` | Promise wrapper over `new Compressor(file, options)`; maps settings to options; verifies result MIME; handles `strict` no-gain case |
| `core/file-system.service.ts` | Pick files, pick folder, read bytes, write bytes, unique file name resolution. The only place importing Tauri plugins |
| `core/format.util.ts` | Human readable sizes, percentage saved, extension/MIME mapping, name sanitising |
| `state/compression.store.ts` | Signal based store: queue, selected item, settings, destination, progress, summary. Orchestrates batch |
| `features/dropzone` | Add images button, drag and drop |
| `features/file-list` | Queue list, selection, remove, status |
| `features/preview` | Before/after panes, debounced regeneration, object URL lifecycle |
| `features/settings-panel` | Quality, max size, format, destination, Compress button, summary |
| `app.component` | Layout shell only |

Implementation notes (as built):
- `core/tauri-file-system.service.ts` implements the `FileSystem` interface (injection token `FILE_SYSTEM`); `core/tauri-drag-drop.service.ts` implements `DragDropSource` (token `DRAG_DROP`, uses `getCurrentWebview().onDragDropEvent`).
- `CompressorService` receives compressorjs through `COMPRESSOR_FACTORY` and the canvas through `CANVAS_FACTORY`, so both are fakeable.
- `noGain` is computed by the app (`result === file || result.size >= file.size`); compressorjs `strict` alone is not enough (see ADR-003 verification notes).
- Opening the destination uses opener `revealItemInDir` (no static fs scope needed).
- Preferences (settings and destination) persist in one `localStorage` key, `hxcompress.preferences`.

Rules:
- Components are presentational and talk to the store only.
- Tauri APIs are never imported outside the `tauri-*` services (`tauri-file-system.service.ts`, `tauri-drag-drop.service.ts`), which are testable with fakes.
- compressorjs is never imported outside `CompressorService`.

## 3. Data flow

1. **Add**: `FileSystemService.pickImages()` returns `{path, name, size}`; bytes are read lazily when previewing/compressing and wrapped in a `File` with the right MIME.
2. **Preview**: store selects an item → `CompressorService.compress(file, settings)` → `Blob` → object URL shown next to the original object URL. Debounced on settings change; in-flight preview results are discarded if superseded (token check).
3. **Compress all**: for each item sequentially: read bytes → compress → resolve unique name in destination → `writeFile` → update status and totals.
4. **Done**: summary (total before, total after, saved %), optional "Open folder" via opener plugin.

## 4. compressor.js mapping

| Setting | Option |
|---------|--------|
| Quality | `quality` (0–1) |
| Max width / height | `maxWidth`, `maxHeight` (omit when empty) |
| Output format | `mimeType` (`'auto'` for same as source) |
| Metadata | `checkOrientation: true` so rotated photos stay upright |
| No-gain protection | `strict: true` (default): library returns the original file when the result is bigger |

Important behaviours to respect (verify against installed version, task T-003):
- Quality only affects lossy outputs (JPEG, WebP). PNG output is lossless; only resizing reduces PNG size.
- `convertSize` / `convertTypes` convert large PNG to JPEG automatically. v1 sets `convertSize: Infinity` so the user's chosen format is always respected.
- Result MIME type may differ from the requested one if the WebView cannot encode it; `CompressorService` compares `result.type` with the request and returns a typed `FormatFallback` warning so the UI and file extension stay truthful.
- Works on `File`/`Blob` only: bytes read through the fs plugin are wrapped in a `File`.

## 5. Tauri configuration

- Plugins: `tauri-plugin-dialog`, `tauri-plugin-fs`, keep `tauri-plugin-opener`. Remove the template `greet` command.
- Capabilities (`capabilities/default.json`): `core:default`, `dialog:default`, `fs:allow-read-file`, `fs:allow-write-file`, `fs:allow-exists`, `fs:allow-stat` (file sizes), `opener:default`.
- fs scope: reading and writing is only allowed on paths the user picked at runtime through the dialog plugin (dialog selections are added to the fs scope automatically in Tauri v2). No static wildcard like `$HOME/**`.
- CSP: `default-src 'self'; img-src 'self' blob: data: asset:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src ipc: http://ipc.localhost`.
- Window: 1100×720 default, min 800×600, label `main`.
- Build commands switch from `bun` to `pnpm`.

## 6. Tooling

- pnpm, lockfile committed.
- Unit tests: Angular `@angular/build:unit-test` builder with Vitest (or plain Vitest + `@analogjs/vite-plugin-angular` if the builder is unavailable), Testing Library for components, `@vitest/coverage-v8` with thresholds 85 for lines, branches, functions, statements.
- Lint: `angular-eslint` + `typescript-eslint`, `ng lint`.
- Rust side: `cargo fmt --check`, `cargo clippy -- -D warnings` (tiny surface).

## 7. Error handling

| Failure | Behaviour |
|---------|-----------|
| Unsupported file | Rejected at add time, message listed |
| Decode error from compressor.js | Item status `error` with message; batch continues |
| Write failure (permissions, disk full) | Item `error`; batch continues |
| Destination missing | Compress button disabled, hint shown |
| WebP not encodable | Option flagged as unsupported; fallback warning |

## 8. Performance

- Sequential processing by default (concurrency 1, configurable constant 1–2).
- Object URLs are revoked when replaced or when the item is removed.
- Preview works on the selected file only.
