# ADR-003 — Honest output format: detect WebP support and verify result MIME

- Status: Accepted (2026-12-08)

## Context
compressor.js encodes through `canvas.toBlob`. A WebView that cannot encode the requested MIME type silently returns PNG. WKWebView (macOS) is known to be limited for WebP encoding. Quality also does not apply to PNG.

## Decision
- At startup, probe encoder support for `image/webp` and `image/jpeg` with a 1×1 canvas and record the result in the store.
- Disable or annotate unsupported formats in the UI.
- After every compression, compare `result.type` to the requested type. On mismatch, the file extension follows the real type and a `FormatFallback` warning is shown.
- When output is PNG, show a hint that quality has no effect and resizing is the lever.
- Set `convertSize: Infinity` so no implicit PNG to JPEG conversion happens.

## Consequences
- Slightly more logic in `CompressorService`, but file names and extensions never lie.
- The WebP probe must be mockable in tests.

## Verification notes

Checked against compressorjs 1.4.0 (README, `types/index.d.ts`, `src/index.js`) on 2026-12-08:

- Options `quality`, `maxWidth`, `maxHeight`, `mimeType`, `convertSize`, `convertTypes`, `strict`, `checkOrientation` exist as documented; `mimeType` defaults to `'auto'`. `convertSize: Infinity` disables the PNG-to-JPEG conversion.
- `strict` is narrower than ARD §4 assumes. The original file is returned only when the result is larger AND `mimeType` equals the source type AND no size option actually shrank the image (`maxWidth`/`maxHeight` smaller than the natural size, etc.). A resized or format-converted result can therefore be larger than the original without being replaced.
  Consequence: `CompressorService` must also compute `noGain = result.size >= file.size` itself; relying on `strict` alone is not enough for FR-8.
- When `strict` does return the original, `result === file` (same object), so `size >= file.size` holds.
- Result `File.name` has its extension rewritten when `result.type !== file.type`; the app builds its own output name from the real result MIME type anyway.
- `quality` outside 0..1 is ignored by the library (defaults 0.92 JPEG / 0.80 WebP are used), so the store must clamp it.
- Types: `Compressor.Options` is a global namespace; `import Compressor from 'compressorjs'` type-checks under strict TS.
