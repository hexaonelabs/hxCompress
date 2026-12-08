# ADR-004 — pnpm, Vitest, ESLint and an 85% coverage gate

- Status: Accepted (2026-12-08)

## Decision
- Package manager: pnpm (replaces the `bun` references in `tauri.conf.json`).
- Tests: Vitest with Testing Library; coverage via v8 with thresholds of 85 for lines, branches, functions and statements, enforced in CI and by the validation agent.
- Lint: angular-eslint + typescript-eslint, zero warnings tolerated (`--max-warnings 0`).
- Coverage excludes generated code, `main.ts`, config files and `*.spec.ts`.

## Consequences
- Tauri API calls must be behind interfaces to be testable without a native runtime.
- The gate is a hard stop before any commit or PR.
