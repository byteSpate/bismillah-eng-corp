#!/usr/bin/env node
/**
 * Copied files must stay identical in both apps (ADR-0006, ADR-0007; trd.md §3).
 * Inventory's copy is the original: change it there, then copy it to engineering/.
 *   node tools/check-shared-copies          compare (CI)
 *   node tools/check-shared-copies --list   print the list
 * Line endings are ignored; everything else must match byte for byte.
 * Plain CommonJS with no dependencies, so `node tools/check-shared-copies` runs from the repo root.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ORIGINAL = 'inventory';
const COPY = 'engineering';

/** Paths relative to each app folder. A path ending in "/" means every file under it. */
const COPIED = [
  'tsconfig.base.json',
  '.prettierrc.json',
  // shared: money, quantities, dates, error envelope
  'shared/units.ts',
  'shared/units.test.ts',
  'shared/calc.ts',
  'shared/calc.test.ts',
  'shared/dates.ts',
  'shared/dates.test.ts',
  'shared/errors.ts',
  'shared/schemas/envelope.ts',
  'shared/eslint.config.js',
  // lint configs
  'server/eslint.config.js',
  'client/eslint.config.js',
  // backups, logging and upgrades
  'server/src/lib/backup.ts',
  'server/src/lib/logger.ts',
  // uploaded files, and the entry for a host without a server
  'server/src/lib/file-store.ts',
  'server/src/serverless.ts',
  'server/test/serverless.test.ts',
  'server/test/backup.test.ts',
  'client/src/lib/reload-on-update.ts',
  // the logo and the theme script
  'client/public/',
  // the design system (@ui)
  'client/src/ui/',
];

function filesUnder(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}

function expand(app, relPath) {
  const base = path.join(ROOT, app);
  if (!relPath.endsWith('/')) return [relPath];
  const dir = path.join(base, relPath);
  if (!fs.existsSync(dir)) return [];
  return filesUnder(dir).map((f) => path.relative(base, f).split(path.sep).join('/'));
}

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

if (process.argv.includes('--list')) {
  for (const p of COPIED) for (const f of expand(ORIGINAL, p)) console.log(f);
  process.exit(0);
}

const problems = [];
const originalFiles = new Set();
for (const p of COPIED) {
  const files = expand(ORIGINAL, p);
  if (files.length === 0) problems.push(`${ORIGINAL}/${p} is listed but does not exist (update the list)`);
  for (const f of files) {
    if (!fs.existsSync(path.join(ROOT, ORIGINAL, f))) problems.push(`${ORIGINAL}/${f} is listed but does not exist`);
    else originalFiles.add(f);
  }
}

if (!fs.existsSync(path.join(ROOT, COPY))) {
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(`✔ ${originalFiles.size} copied files listed; ${COPY}/ does not exist yet, nothing to compare.`);
  process.exit(0);
}

for (const f of originalFiles) {
  const copy = path.join(ROOT, COPY, f);
  if (!fs.existsSync(copy)) problems.push(`${COPY}/${f} is missing (copy it from ${ORIGINAL}/)`);
  else if (read(copy) !== read(path.join(ROOT, ORIGINAL, f))) problems.push(`${COPY}/${f} differs from ${ORIGINAL}/${f}`);
}
// Files only in the copy of a listed folder (for example a component added in engineering first).
for (const p of COPIED.filter((x) => x.endsWith('/'))) {
  for (const f of expand(COPY, p)) {
    if (!originalFiles.has(f)) problems.push(`${COPY}/${f} has no original in ${ORIGINAL}/ (add it there first)`);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n✖ ${problems.length} copied file(s) out of step. Inventory holds the originals.`);
  process.exit(1);
}
console.log(`✔ ${originalFiles.size} copied files match.`);
