#!/usr/bin/env node
/**
 * Design-system lint (docs/design-system.md §1, rules 1, 3 and 4). Run from a client:
 *   node ../../tools/lint-ds.mjs src
 * Fails on: `dark:` classes, Tailwind palette colors, hex/rgb colors outside tokens.css,
 * and arbitrary values such as w-[317px] or text-[13px].
 * No dependencies: plain Node, so it runs the same in both clients and in CI.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = process.argv[2] ?? 'src';
const TOKENS_FILE = `ui${sep}styles${sep}tokens.css`;
const EXTENSIONS = ['.ts', '.tsx', '.css'];

const PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white';
const UTILITY =
  'bg|text|border|border-[trblxy]|ring|ring-offset|outline|fill|stroke|from|via|to|divide|placeholder|accent|caret|decoration|shadow';

const RULES = [
  { id: 'no-dark-classes', message: 'No `dark:` classes: the tokens change with the theme', pattern: /(^|[\s"'`])dark:/ },
  {
    id: 'token-colors',
    message: 'Use token colors (bg-card, text-success), not the Tailwind palette',
    pattern: new RegExp('(^|[\\s"\'`:])(' + UTILITY + ')-(' + PALETTE + ')(-\\d{2,3})?\\b'),
  },
  {
    id: 'no-raw-colors',
    message: 'No hex/rgb/hsl colors outside tokens.css',
    pattern: /#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklch)\(/,
  },
  {
    id: 'no-arbitrary-values',
    message: 'No arbitrary values (w-[317px], text-[13px]); add a token instead',
    pattern: /[a-z0-9]-\[[^\]]+\]/,
  },
];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== 'node_modules' && name !== 'dist') yield* walk(path);
    } else if (EXTENSIONS.some((ext) => name.endsWith(ext))) {
      yield path;
    }
  }
}

const problems = [];
for (const file of walk(root)) {
  const rel = relative(root, file);
  if (rel === TOKENS_FILE) continue;
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
    if (line.includes('lint-ds-ignore')) return;
    for (const rule of RULES) {
      const match = rule.pattern.exec(line);
      if (match) problems.push(`${file}:${i + 1}  ${rule.id}  ${rule.message}  → ${match[0].trim()}`);
    }
  });
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(`\n✖ ${problems.length} design-system problem(s)`);
  process.exit(1);
}
console.log('✔ design-system lint passed');
