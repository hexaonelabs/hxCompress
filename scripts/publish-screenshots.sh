#!/usr/bin/env bash
# Publishes e2e screenshots to the `ci-screenshots` branch under pr-<number>/<short-sha>/.
# Only the latest sha folder is kept per PR. Other PR folders and other branches are never touched.
# Usage: PR_NUMBER=1 HEAD_SHA=<sha> scripts/publish-screenshots.sh [source-dir]
# Needs a checked-out repository with push credentials (actions/checkout) and contents: write.
set -euo pipefail

SRC="$(cd "${1:-e2e/screenshots}" && pwd)"
: "${PR_NUMBER:?PR_NUMBER is required}"
: "${HEAD_SHA:?HEAD_SHA is required}"
[[ "$PR_NUMBER" =~ ^[0-9]+$ ]] || { echo "Invalid PR number" >&2; exit 1; }
SHORT_SHA="${HEAD_SHA:0:7}"
BRANCH=ci-screenshots

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

WT="$(mktemp -d)/shots"
git worktree add --detach "$WT" HEAD >/dev/null
trap 'git worktree remove --force "$WT" >/dev/null 2>&1 || true' EXIT

for attempt in 1 2 3 4 5; do
  if git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1; then
    git fetch -q --no-tags origin "+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}"
    git -C "$WT" checkout -q -B "shots-work-$$" "origin/${BRANCH}"
  else
    # Branch absent: start an orphan history from an empty tree.
    empty_tree="$(git hash-object -t tree /dev/null)"
    root="$(git commit-tree "$empty_tree" -m "Initialize ci-screenshots")"
    git -C "$WT" checkout -q -B "shots-work-$$" "$root"
  fi

  rm -rf "${WT:?}/pr-${PR_NUMBER}"
  mkdir -p "$WT/pr-${PR_NUMBER}/${SHORT_SHA}"
  cp "$SRC"/*.png "$WT/pr-${PR_NUMBER}/${SHORT_SHA}/"
  git -C "$WT" add -A "pr-${PR_NUMBER}"
  if git -C "$WT" diff --cached --quiet; then
    echo "Screenshots already published."
    exit 0
  fi
  git -C "$WT" commit -q -m "Screenshots for PR #${PR_NUMBER} at ${SHORT_SHA}"
  if git -C "$WT" push origin "HEAD:refs/heads/${BRANCH}"; then
    echo "Published to ${BRANCH}:pr-${PR_NUMBER}/${SHORT_SHA}/"
    exit 0
  fi
  echo "Push failed (attempt ${attempt}), retrying after refetch..." >&2
  sleep $((attempt * 2))
done
echo "Could not publish screenshots after 5 attempts" >&2
exit 1
