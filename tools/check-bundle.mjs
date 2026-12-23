#!/usr/bin/env node
/**
 * NFR-8: the JavaScript a first visit downloads stays under 250 KB gzip. Run after `vite build`:
 *   node tools/check-bundle.mjs inventory/client/dist
 * Counts the scripts index.html loads and everything they import statically. Lazy feature routes
 * (`import()`) are not part of it, so a page that stops being lazy shows up here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const LIMIT = 250_000;
const dist = process.argv[2];
if (!dist || !fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('Usage: node tools/check-bundle.mjs <client dist folder> (build the client first)');
  process.exit(1);
}

const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const queue = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const sizes = new Map();
while (queue.length > 0) {
  const file = queue.pop();
  if (sizes.has(file)) continue;
  const code = fs.readFileSync(path.join(dist, file));
  sizes.set(file, gzipSync(code).length);
  // Static imports in built code: `from"./x.js"` and `import"./x.js"`; `import("./x.js")` is lazy.
  for (const m of code.toString('utf8').matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([^"']+\.js)["']/g)) {
    queue.push(path.posix.join(path.posix.dirname(file), m[1]));
  }
}

const total = [...sizes.values()].reduce((a, b) => a + b, 0);
for (const [file, size] of sizes) console.log(`${String(size).padStart(8)} B  ${file}`);
if (sizes.size === 0 || total >= LIMIT) {
  console.error(sizes.size === 0 ? '✘ No script found in index.html.' : `✘ First load is ${total} B gzip; the limit is ${LIMIT} B (NFR-8).`);
  process.exit(1);
}
console.log(`✔ First load is ${total} B gzip, under ${LIMIT} B (NFR-8).`);
