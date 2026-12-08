// Builds the markdown body of the "CI report" pull request comment.
// Usage: node scripts/coverage-comment.mjs <coverage-summary.json> <thresholdPct>
// Job results are read from the JOB_* environment variables (success, failure, cancelled, skipped).
// Screenshots: PR_NUMBER, REPO (owner/name), SHORT_SHA and SCREENSHOTS_PUBLISHED ("true" when the
// PNGs were pushed to the ci-screenshots branch by the e2e job). Example for a local run:
//   JOB_LINT=success JOB_E2E=success PR_NUMBER=1 REPO=owner/hxCompress SHORT_SHA=abc1234 \
//   SCREENSHOTS_PUBLISHED=true node scripts/coverage-comment.mjs
import { readFileSync, existsSync } from 'node:fs';

const [summaryPath = 'coverage/hxcompress/coverage-summary.json', thresholdArg = '85'] =
  process.argv.slice(2);
const threshold = Number(thresholdArg);

const icon = (result) =>
  ({ success: '✅ Pass', failure: '❌ Fail', cancelled: '⚪ Cancelled', skipped: '⚪ Skipped' })[
    result
  ] ?? '⚪ Unknown';

const jobs = [
  ['Lint', process.env.JOB_LINT],
  ['Tests and coverage', process.env.JOB_TEST],
  ['Build', process.env.JOB_BUILD],
  ['Rust (fmt, clippy)', process.env.JOB_RUST],
  ['E2E screenshots', process.env.JOB_E2E],
  ['Package (Linux)', process.env.JOB_PACKAGE],
];

const lines = ['<!-- hxcompress-ci-report -->', '## CI report', ''];

lines.push('### Checks', '', '| Check | Result |', '|-------|--------|');
for (const [name, result] of jobs) {
  lines.push(`| ${name} | ${icon(result)} |`);
}
lines.push('');

lines.push(`### Coverage (threshold ${threshold}%)`, '');
if (existsSync(summaryPath)) {
  const { total } = JSON.parse(readFileSync(summaryPath, 'utf8'));
  lines.push('| Metric | Covered | Total | Result |', '|--------|---------|-------|--------|');
  for (const key of ['statements', 'branches', 'functions', 'lines']) {
    const { pct, covered, total: count } = total[key];
    const status = pct >= threshold ? '✅' : '❌';
    lines.push(`| ${key[0].toUpperCase()}${key.slice(1)} | ${covered} | ${count} | ${status} ${pct}% |`);
  }
} else {
  lines.push('_No coverage summary was produced (the test job likely failed before reporting)._');
}

const SHOTS = [
  ['01-empty', 'Empty state'],
  ['02-files-added', 'Files added'],
  ['03-preview-high-quality', 'Preview, high quality'],
  ['04-preview-low-quality-resized', 'Preview, low quality and resized'],
  ['05-after-compress-summary', 'After compression'],
];
const { PR_NUMBER, REPO, SCREENSHOTS_PUBLISHED } = process.env;
const SHORT_SHA = (process.env.SHORT_SHA ?? '').slice(0, 7);

/** Markdown table (two images per row) for one color scheme. */
function shotsTable(scheme) {
  const base = `https://raw.githubusercontent.com/${REPO}/ci-screenshots/pr-${PR_NUMBER}/${SHORT_SHA}`;
  const cell = ([name, label]) =>
    `<img src="${base}/${name}.${scheme}.png" alt="${label} (${scheme})" width="420"><br>${label}`;
  const rows = ['| | |', '|---|---|'];
  for (let i = 0; i < SHOTS.length; i += 2) {
    const pair = SHOTS.slice(i, i + 2).map(cell);
    rows.push(`| ${pair[0]} | ${pair[1] ?? ''} |`);
  }
  return rows.join('\n');
}

lines.push('', '### Screenshots', '');
if (SCREENSHOTS_PUBLISHED === 'true' && PR_NUMBER && REPO && SHORT_SHA) {
  lines.push(
    '_Chromium with a mocked Tauri runtime, not the real native window._',
    '',
    '**Light**',
    '',
    shotsTable('light'),
    '',
    '<details><summary>Dark theme</summary>',
    '',
    shotsTable('dark'),
    '',
    '</details>',
  );
} else {
  lines.push(
    '_Screenshots are not available (pull request from a fork, or the E2E job failed before publishing them)._',
  );
}

lines.push('', `Commit: \`${SHORT_SHA || (process.env.GITHUB_SHA ?? '').slice(0, 7)}\``);
console.log(lines.join('\n'));
