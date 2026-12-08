// Checks that every place holding the app version agrees with package.json (the source of truth).
// release-please bumps them together in the Release PR; this catches manual edits that drift.
// Usage: node scripts/check-versions.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

/** Version of a TOML table: the first `version = "x"` line after the header. */
function tomlVersion(content, header) {
  const start = content.indexOf(`\n${header}\n`);
  if (start === -1) return undefined;
  const rest = content.slice(start + header.length + 2);
  const nextTable = rest.search(/^\[/m);
  const body = nextTable === -1 ? rest : rest.slice(0, nextTable);
  return /^version\s*=\s*"([^"]+)"/m.exec(body)?.[1];
}

/** Version of the `hxcompress` entry in Cargo.lock. */
function lockVersion(content) {
  const entry = /\[\[package\]\]\nname = "hxcompress"\nversion = "([^"]+)"/.exec(content);
  return entry?.[1];
}

const pkg = JSON.parse(read('package.json'));
const tauriConf = JSON.parse(read('src-tauri/tauri.conf.json'));

const found = [
  ['package.json', pkg.version],
  ['src-tauri/Cargo.toml', tomlVersion(`\n${read('src-tauri/Cargo.toml')}`, '[package]')],
  ['src-tauri/Cargo.lock (hxcompress)', lockVersion(read('src-tauri/Cargo.lock'))],
];

// tauri.conf.json normally points to ../package.json; only a literal version needs comparing.
const confVersion = tauriConf.version;
if (typeof confVersion === 'string' && /^\d/.test(confVersion)) {
  found.push(['src-tauri/tauri.conf.json', confVersion]);
} else if (confVersion !== '../package.json') {
  found.push(['src-tauri/tauri.conf.json', confVersion ?? '(missing)']);
}

const expected = pkg.version;
const bad = found.filter(([, version]) => version !== expected);
for (const [file, version] of found) {
  console.log(`${version === expected ? 'ok      ' : 'MISMATCH'} ${file}: ${version ?? '(not found)'}`);
}
if (bad.length > 0) {
  console.error(
    `\nVersion mismatch: package.json is ${expected}. Keep all versions in sync ` +
      '(release-please does it in the Release PR; do not edit versions by hand).',
  );
  process.exit(1);
}
console.log(`\nAll versions are ${expected}.`);
