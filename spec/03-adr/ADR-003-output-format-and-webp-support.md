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
