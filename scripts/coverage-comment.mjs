// Builds the markdown body of the "CI report" pull request comment.
// Usage: node scripts/coverage-comment.mjs <coverage-summary.json> <thresholdPct>
// Job results are read from the JOB_* environment variables (success, failure, cancelled, skipped).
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

lines.push('', `Commit: \`${(process.env.GITHUB_SHA ?? '').slice(0, 7)}\``);
console.log(lines.join('\n'));
