## Summary

<!-- What changes and why, in 2-4 sentences. Link the spec task ids (spec/05-tasks.md) or issue. -->

## Changes

<!-- Bullet list of the main changes. -->

## Validation criteria

A PR is mergeable only when all of these hold (the CI comment below reports the automated ones):

- [ ] The PR title follows Conventional Commits (`feat: ...`, `fix: ...`, `feat!: ...` for a breaking change): it becomes the squash commit message and drives the next version
- [ ] `pnpm lint` passes with zero warnings
- [ ] All tests pass and every coverage metric is at least 85%
- [ ] `pnpm build` passes
- [ ] `cargo fmt --check` and `cargo clippy -- -D warnings` pass
- [ ] Tests were written before the implementation (TDD) or the reason is explained
- [ ] Specs in `spec/` are updated if behavior or architecture changed
- [ ] Original user files are never modified or overwritten
- [ ] UI rule respected: no colored accent border on rounded elements to mark state
- [ ] Manually verified in the app with `pnpm tauri dev` (UI changes only)

## Validation results

The `CI report` comment is posted automatically on this PR with the coverage table and the status of each check. Add manual results here if needed.

## Screenshots

<!-- Front-end screenshots (light and dark) are posted automatically by CI in the `CI report` comment (Chromium with a mocked Tauri runtime). Add manual before / after screenshots here only for behavior that exists only in the native window: the file dialog, WebView-specific rendering (WKWebView). Write "N/A" otherwise. -->

| Before | After |
|--------|-------|
|        |       |

## Notes for reviewers

<!-- Risks, trade-offs, follow-ups. -->
