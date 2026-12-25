#!/usr/bin/env node
/**
 * Asks for the first Admin's name, phone and first password, and stores them in both Vercel trial
 * projects for the one-time setup job (docs/deploy.md §12). Nothing is printed or kept on this computer.
 *   node tools/vercel-admin.mjs           ask and store
 *   node tools/vercel-admin.mjs --remove  take them off again, after the setup job has run
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { Writable } from 'node:stream';

const ROOT = path.resolve(import.meta.dirname, '..');
const APPS = ['inventory', 'engineering'];
const KEYS = ['SEED_ADMIN_NAME', 'SEED_ADMIN_PHONE', 'SEED_ADMIN_PASSWORD'];

function vercel(args, input) {
  // vercel is a .cmd on Windows, which needs a shell. Every argument is ours; the answers go through stdin.
  const options = { cwd: ROOT, encoding: 'utf8', input: input ?? '' };
  return process.platform === 'win32' ? spawnSync(['vercel', ...args].join(' '), { ...options, shell: true }) : spawnSync('vercel', args, options);
}
const removeAll = (app) => KEYS.forEach((k) => vercel(['env', 'rm', k, 'production', '--yes', '--cwd', `release/vercel-${app}`]));

if (process.argv[2] === '--remove') {
  APPS.forEach(removeAll);
  console.log('✔ Removed.');
  process.exit(0);
}

let hidden = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
rl.on('SIGINT', () => process.exit(1));
async function ask(question, valid, problem, secret = false) {
  for (;;) {
    const answered = new Promise((resolve) => rl.question(question, resolve));
    // Only once the question itself is on screen.
    hidden = secret;
    const answer = await answered;
    hidden = false;
    if (secret) process.stdout.write('\n');
    const value = secret ? answer : answer.trim();
    if (valid(value)) return value;
    console.log(`  ${problem}`);
  }
}
const name = await ask('Admin name: ', (v) => v.length > 0, 'Type a name.');
const phone = await ask('Admin phone (01XXXXXXXXX): ', (v) => /^01\d{9}$/.test(v), 'Type an 11-digit mobile number.');
const RULE = '8 characters or more';
const password = await ask(`First password (${RULE}; not shown): `, (v) => v.length >= 8 && v.length <= 128, RULE, true);
await ask('The same password again: ', (v) => v === password, 'Not the same. Try again.', true);
rl.close();

for (const app of APPS) {
  removeAll(app);
  for (const [i, value] of [name, phone, password].entries()) {
    const done = vercel(['env', 'add', KEYS[i], 'production', '--cwd', `release/vercel-${app}`], value);
    if (done.status !== 0) {
      console.error(`✘ ${KEYS[i]} was not stored for ${app}. Is release/vercel-${app} linked?`);
      process.exit(1);
    }
  }
  console.log(`✔ Stored for ${app}.`);
}
