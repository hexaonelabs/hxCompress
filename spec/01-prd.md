# PRD — hxCompress

## 1. Summary

hxCompress lets a user pick image files, tune a few compression settings, compare before/after, and write the compressed files to a folder of their choice. It is a thin, minimalist wrapper around compressor.js running inside a Tauri desktop shell.

## 2. Goals

- Reduce image file weight with the fewest possible controls.
- Let the user validate settings visually (before/after preview) before committing.
- Let the user choose the destination folder.
- Never modify or overwrite the original files.

## 3. Non-goals (v1)

- No video, PDF or non-image compression.
- No cloud upload, accounts or telemetry.
- No advanced editing (crop, rotate, filters).
- No per-file settings (settings are global to the batch in v1).
- No auto-update, installer signing or store distribution.

## 4. Users

A non-technical person who needs lighter images (web upload, email, storage) and wants a quick local tool, no command line.

## 5. User stories

| ID | Story | Priority |
|----|-------|----------|
| US-1 | As a user, I pick one or several images (button, and drag-and-drop) so they are queued. | Must |
| US-2 | As a user, I set quality, max width/height and output format. | Must |
| US-3 | As a user, I see a before/after preview of a selected file with sizes and % saved, updated as I change settings. | Must |
| US-4 | As a user, I press "Compress" and every queued file is processed with the current settings. | Must |
| US-5 | As a user, I choose the destination folder. | Must |
| US-6 | As a user, I see per-file status (pending, done, error, skipped) and total saved size. | Must |
| US-7 | As a user, I am warned if a result is larger than the original and keep the original instead. | Should |
| US-8 | As a user, I can remove files from the queue before compressing. | Should |
| US-9 | As a user, I can open the destination folder when finished. | Could |
| US-10 | As a user, my last settings and folder are remembered. | Could |

## 6. Functional requirements

- FR-1 Accepted inputs: JPEG, PNG, WebP (by MIME type and extension). Other files are rejected with a clear message.
- FR-2 Settings:
  - Quality: slider 0–1, step 0.05, default 0.8.
  - Max width and max height: optional positive integers in px, empty = no limit. Aspect ratio is always kept.
  - Output format: `Same as source` (default), JPEG, PNG, WebP.
- FR-3 Preview: two panes (original, compressed) with size in bytes (human readable) and the saved percentage. Compressed preview is regenerated with a debounce (~300 ms) when settings change. Only the selected file is previewed.
- FR-4 Compress action: processes the queue sequentially (or small bounded concurrency), reports progress, never blocks the UI thread for long.
- FR-5 Destination: native folder picker; default is a `compressed/` subfolder next to nothing (user must choose before compressing; last used folder is the default).
- FR-6 Output naming: `<name>.<ext>` with the extension matching the output format; if the file exists in the destination, suffix ` (1)`, ` (2)`... Never overwrite silently.
- FR-7 Original files are read-only: never modified or deleted.
- FR-8 If the compressed result is not smaller than the original, the original bytes are written unchanged and the file is flagged "skipped (no gain)" (compressor.js `strict` behaviour, see ARD).
- FR-9 Errors on one file do not stop the batch; each failure is listed with its reason.

## 7. Non-functional requirements

- NFR-1 Offline, all processing local, no network calls.
- NFR-2 Responsive UI while compressing a 20 MB image.
- NFR-3 Works on macOS first; Windows and Linux supported by Tauri but only macOS is verified in v1.
- NFR-4 Accessibility: keyboard operable, visible focus, labels on every control, sufficient contrast.
- NFR-5 Security: strict CSP, Tauri capabilities limited to dialog and fs scopes needed (see ARD).
- NFR-6 Quality gate: lint clean, tests pass, coverage ≥ 85% (lines, branches, functions, statements).
- NFR-7 UI language: English (i18n out of scope).

## 8. UX outline

Single window, single screen:

1. Left column: drop zone / "Add images" button, then the file list (name, size, status, remove).
2. Center: before/after preview of the selected file.
3. Right column: settings (quality, max width, max height, format), destination folder picker, "Compress" button, summary.

Design constraint (project rule): never mark active/selected state with a colored accent border on rounded elements; use a neutral background plus accent-colored icon/text.

## 9. Risks

| Risk | Impact | Mitigation |
|------|--------|-----------|
| WebP encoding via canvas is unavailable in some WebViews (WKWebView on macOS may fall back to PNG) | Wrong output format | Detect support at startup; disable or warn on the WebP option; verify the real output MIME type of the result (see ADR-003) |
| Quality has no effect on PNG (lossless) | User confusion | Show a hint when PNG is the output; suggest JPEG/WebP or resizing |
| compressor.js needs `File`/`Blob` objects, Tauri gives paths | Integration friction | Read bytes with the fs plugin, wrap in `File` (ADR-002) |
| Large images exhaust memory | Crash | Sequential processing, revoke object URLs, set size warning |
| EXIF/metadata is dropped | Surprise | Document it in the UI help text; out of scope to preserve |

## 10. Success criteria

- A user can go from launch to compressed files in the chosen folder in under 30 seconds.
- Typical photo (4 MB JPEG) at default settings shrinks by at least 50%.
- All Must stories pass their acceptance tests; coverage ≥ 85%.
