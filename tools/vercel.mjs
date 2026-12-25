#!/usr/bin/env node
/**
 * Packs one app for Vercel, for the trial (ADR-0008, docs/deploy.md §12):
 *   node tools/vercel.mjs inventory|engineering [--allow-dirty]
 * Builds the normal release, then lays its files out as Vercel's Build Output API v3 in
 * release/vercel-<app>/.vercel/output. The project link beside it (.vercel/project.json) is kept.
 * Deploy with: vercel deploy --prebuilt --prod --cwd release/vercel-<app>
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
// The database's region should be the same one. Bombay is the nearest to Dhaka.
const REGION = 'bom1';
// UTC, and only exact to the hour on the free plan: 18:00 UTC is 00:00 to 01:00 in Dhaka.
const CRONS = {
  inventory: [['stock-integrity', '0 20 * * *']],
  engineering: [
    ['stock-integrity', '0 20 * * *'],
    ['attendance-close-day', '0 18 * * *'],
    ['leave-year-rollover', '0 18 31 12 *'],
  ],
};

const [app, ...flags] = process.argv.slice(2);
if (!Object.hasOwn(CRONS, app ?? '') || flags.some((f) => f !== '--allow-dirty')) {
  console.error('Usage: node tools/vercel.mjs inventory|engineering [--allow-dirty]');
  process.exit(1);
}
function run(command, args, cwd = ROOT) {
  const done = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  if (done.status !== 0) {
    console.error(`✘ ${command} ${args.join(' ')} failed\n${done.stdout ?? ''}`);
    process.exit(1);
  }
  return done.stdout;
}

const built = run(process.execPath, ['tools/release.mjs', app, ...flags]);
const release = /release[\\/]([^\\/\s]+)[\\/]bec-/.exec(built)?.[1];
if (!release) throw new Error(`release.mjs did not say where the release is:\n${built}`);
const from = path.join(ROOT, 'release', release);

const project = path.join(ROOT, 'release', `vercel-${app}`);
const out = path.join(project, '.vercel/output');
fs.rmSync(out, { recursive: true, force: true });
const func = path.join(out, 'functions/api.func');
const web = path.join(out, 'static');
for (const dir of [func, web]) fs.mkdirSync(dir, { recursive: true });
// Relative names: GNU tar reads "C:" as another computer.
const unpack = (kind, to, ...more) =>
  run('tar', ['-xzf', path.relative(to, path.join(from, `bec-${app}-${kind}.tar.gz`)).replaceAll('\\', '/'), ...more], to);
unpack('app', func, '--strip-components=1');
unpack('web', web);

// The page's security headers, as the release's own web server file sets them.
const csp = /Content-Security-Policy "([^"]+)"/.exec(fs.readFileSync(path.join(web, '.htaccess'), 'utf8'))?.[1];
if (!csp) throw new Error('no Content-Security-Policy in .htaccess');
for (const f of ['.htaccess', 'static/.htaccess']) fs.rmSync(path.join(web, f));
for (const f of ['deploy', '.env.example', 'server/start.cjs', 'server/job.cjs', 'server/boot.cjs']) fs.rmSync(path.join(func, f), { recursive: true });

const { version } = JSON.parse(fs.readFileSync(path.join(func, 'server/release.json'), 'utf8'));
fs.writeFileSync(
  path.join(func, 'server/vercel.cjs'),
  `'use strict';
// Vercel sets TZ to UTC and doesn't allow another value among its settings.
Object.assign(process.env, {
  NODE_ENV: 'production',
  TZ: 'Asia/Dhaka',
  APP_VERSION: ${JSON.stringify(version)},
  APP_DATA_DIR: '/tmp/app-data',
  MONGODB_DB: 'bec_${app}',
  FILE_STORE: 'database',
  LOG_TO: 'stdout',
});
const entry = import('./dist/serverless.js');
module.exports = async (req, res) => (await entry).default(req, res);
`,
);
const json = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));
json(path.join(func, '.vc-config.json'), {
  runtime: 'nodejs22.x',
  handler: 'server/vercel.cjs',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
  maxDuration: 60,
  regions: [REGION],
});
const always = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Strict-Transport-Security': 'max-age=15552000', 'X-Robots-Tag': 'noindex' };
json(path.join(out, 'config.json'), {
  version: 3,
  routes: [
    { src: '/.*', headers: always, continue: true },
    { src: '/api(?:/.*)?', dest: '/api' },
    { src: '/static/.*', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '/(?!static/).*', headers: { 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': csp }, continue: true },
    { handle: 'filesystem' },
    // A missing script must be a 404, not the page: the app then reloads for the new version.
    { src: '/static/.*', status: 404, headers: { 'Cache-Control': 'no-store' } },
    { src: '/.*', dest: '/index.html' },
  ],
  crons: CRONS[app].map(([job, schedule]) => ({ path: `/api/jobs/${job}`, schedule })),
});
console.log(`✔ ${path.relative(ROOT, project)}  version ${version}`);
