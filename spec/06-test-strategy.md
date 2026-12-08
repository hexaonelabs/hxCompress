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
