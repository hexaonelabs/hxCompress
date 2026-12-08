# ADR-005 — Automated semver releases with release-please

- Status: Accepted (2026-12-08)

## Context
Users need installers to download. The repository is public, squash-merges every pull request and already uses Conventional Commit messages, so the commit history carries enough information to compute versions and changelogs automatically.

## Decision
- Versioning follows semver, computed from Conventional Commits by [release-please](https://github.com/googleapis/release-please) (`googleapis/release-please-action@v5`, manifest mode, release type `node`).
- On every push to `main` the action opens or updates a single "Release PR" that bumps the version and writes `CHANGELOG.md`. Merging it creates the `vX.Y.Z` tag and the GitHub Release.
- Rules: `fix` is a patch, `feat` is a minor, `feat!` or a `BREAKING CHANGE:` footer is a major. While the version is below 1.0.0, breaking changes bump the minor (`bump-minor-pre-major`).
- `package.json` is the source of truth. `src-tauri/Cargo.toml` and the `hxcompress` entry of `src-tauri/Cargo.lock` are updated by release-please `extra-files` (toml jsonpath). `src-tauri/tauri.conf.json` reads the version from `../package.json`. `scripts/check-versions.mjs` runs in the CI lint job and fails on any drift.
- Installers are built in the same workflow (`.github/workflows/release.yml`), in a job that runs only when a release was created. A matrix builds macOS Apple Silicon, macOS Intel, Windows and Linux with `tauri-apps/tauri-action@v1`, which uploads to the existing release (by `releaseId`) instead of creating another one.
- Because the repository squash-merges, the pull request title becomes the commit message. `.github/workflows/pr-title.yml` enforces Conventional Commit titles (`amannn/action-semantic-pull-request@v6`).
- A `package` job in CI runs `pnpm tauri build --bundles deb` on pull requests so packaging problems surface before merge.
- Installers are unsigned for now (no Apple Developer ID, no Windows certificate). The README documents the Gatekeeper and SmartScreen workarounds. Signing and notarization can be added later with repository secrets and the matching `tauri-action` environment variables, without changing this flow.

## Alternatives rejected
- **semantic-release**: publishes straight from CI on every releasable commit, with no reviewable step and no easy way to batch changes. It is built around npm publishing, and its handling of Cargo files needs extra plugins.
- **Manual releases** (bump, tag and upload by hand): error-prone, easy to forget a file in the version sync, no automatic changelog.
- **A release per merge to main**: too many versions for a small app, and users would get a new download for every docs or CI change. The Release PR lets maintainers choose when to ship.

## Consequences
- Events created with the default `GITHUB_TOKEN` (tags, releases, pull requests) do not trigger other workflows. This is why the build job lives in the release workflow instead of a separate `on: release` workflow.
- For the same reason, CI and the PR title check do not run on the Release PR when it is opened with `GITHUB_TOKEN`. The workflow accepts an optional `RELEASE_PLEASE_TOKEN` secret (a personal access token or GitHub App token) as a fallback that makes those checks run. It becomes necessary if those checks are made required by branch protection.
- The repository setting "Allow GitHub Actions to create and approve pull requests" and read and write workflow permissions must be enabled.
- The first Release PR includes the whole history, because no release tag exists yet.
- Unsigned apps show OS warnings on first launch. This is accepted until certificates are available.
- The Intel macOS runner (`macos-15-intel`) is GitHub's last Intel image and will be retired; the Intel build must then move to cross-compiling from an Apple Silicon runner.
