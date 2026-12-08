# ADR-002 — File access through official Tauri plugins, user-selected scope only

- Status: Accepted (2026-12-08)

## Context
Tauri provides file paths, while compressor.js needs `File`/`Blob`. The app must read user images and write to a user-chosen folder, with the smallest possible permission surface.

## Decision
- Use `@tauri-apps/plugin-dialog` for file and folder pickers and `@tauri-apps/plugin-fs` (`readFile`, `writeFile`, `exists`) for I/O.
- Wrap bytes into a `File` with the right MIME before calling compressor.js.
- Do not grant static broad fs scopes; rely on the runtime scope extension from dialog selections.
- Isolate all Tauri imports in the `tauri-*` services (`TauriFileSystemService` behind the `FILE_SYSTEM` token, `TauriDragDropService` behind `DRAG_DROP`) so tests use fakes.

## Alternatives rejected
- Custom Rust commands for read/write: more code and tests for no gain.
- `<input type="file">` only: no stable output folder selection and no native paths.

## Consequences
- Drag and drop of files from the OS must use Tauri's drag-drop event (paths), not HTML5 `File` objects, to keep path based writes consistent.
