#!/usr/bin/env node
/**
 * Installs a built release the way docs/deploy.md says and checks it, on Linux with Node 22, Apache and
 * MongoDB in Docker. Nothing of this computer's own is touched. After `node tools/release.mjs <app>`:
 *   node tools/rehearse-release.mjs inventory|engineering [--keep]
 * Covers SC-6 (deploys, starts and restarts on its own), NFR-6 (start < 4 s) and NFR-7 (memory < 300 MB)
 * as far as they can be without the client's host. --keep leaves it running and prints how to use it.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORTS = { inventory: 4100, engineering: 4200 };
const START_LIMIT_MS = 4000;
const MEMORY_LIMIT_MB = 300;
const [app, ...flags] = process.argv.slice(2);
const port = PORTS[app];
if (!port || flags.some((f) => f !== '--keep')) {
  console.error('Usage: node tools/rehearse-release.mjs inventory|engineering [--keep]');
  process.exit(1);
}
const releases = fs.existsSync(path.join(ROOT, 'release')) ? fs.readdirSync(path.join(ROOT, 'release')).filter((d) => d.startsWith(`${app}-`)) : [];
const newest = releases
  .map((d) => path.join(ROOT, 'release', d))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!newest) {
  console.error(`No release found. Run: node tools/release.mjs ${app}`);
  process.exit(1);
}

const NAME = `bec-rehearsal-${app}`;
const [db, node, web] = ['db', 'node', 'web'].map((part) => `${NAME}-${part}`);
const HOME = `/home/node/bec-${app}`;

function docker(args, { input, allowFailure = false } = {}) {
  const done = spawnSync('docker', args, { encoding: 'utf8', input });
  if (done.error) throw done.error;
  if (done.status !== 0 && !allowFailure) throw new Error(`docker ${args.join(' ')}\n${done.stdout}${done.stderr}`);
  return { status: done.status, out: done.stdout.trim(), err: done.stderr.trim() };
}
/** A command as the app's own user, from a folder that isn't the app's, as cron does. */
const asApp = (command, env = {}, options = {}) =>
  docker(['exec', '-i', '-u', 'node', '-w', '/', ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), node, 'sh', '-c', command], options);
const job = (name, env) => asApp(`node ${HOME}/server/job.cjs ${name}`, env);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function check(ok, what) {
  if (!ok) throw new Error(`✘ ${what}`);
  console.log(`✔ ${what}`);
}
const cleanUp = () => {
  docker(['rm', '-f', '-v', db, node, web], { allowFailure: true });
  docker(['network', 'rm', NAME], { allowFailure: true });
};

/** Starts the server and waits for its first answer. Returns the milliseconds that took. */
function start(env = {}, listen = port, prefix = '/api') {
  const script = `
    const { spawn } = require('node:child_process');
    const t = performance.now();
    spawn(process.execPath, ['${HOME}/server/start.cjs'], { detached: true, stdio: 'ignore' }).unref();
    (async () => {
      while (performance.now() - t < 30000) {
        try { if ((await fetch('http://127.0.0.1:${listen}${prefix}/health')).ok) { console.log(Math.round(performance.now() - t)); process.exit(0); } } catch {}
        await new Promise((r) => setTimeout(r, 20));
      }
      process.exit(1);
    })();`;
  return Number(asApp('node -', { ...env, PORT: listen }, { input: script }).out);
}
const pidOf = (listen) =>
  asApp(`for p in /proc/[0-9]*; do if tr '\\0' ' ' < $p/cmdline 2>/dev/null | grep -q start.cjs && tr '\\0' '\\n' < $p/environ | grep -qx PORT=${listen}; then basename $p; fi; done`).out;

/** A browser as far as cookies go: keeps them with their path and sends only those that match. */
function browser(base) {
  const jar = new Map();
  return async (method, url, body) => {
    const cookies = [...jar.values()].filter((c) => url.startsWith(c.path)).map((c) => `${c.name}=${c.value}`);
    const res = await fetch(base + url, {
      method,
      redirect: 'manual',
      headers: { cookie: cookies.join('; '), 'X-Requested-With': 'bec', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split('; ');
      const cut = pair.indexOf('=');
      const at = attributes.find((a) => a.startsWith('Path='))?.slice(5) ?? '/';
      jar.set(pair.slice(0, cut), { name: pair.slice(0, cut), value: pair.slice(cut + 1), path: at });
      if (!attributes.includes('Secure') || !attributes.includes('HttpOnly')) throw new Error(`cookie without Secure or HttpOnly: ${pair.slice(0, cut)}`);
    }
    return res;
  };
}

// Port 80 is plain http; 81 is what Apache sees behind https. 82 strips /api before Node, as some hosts do.
const APACHE = `
LoadModule rewrite_module modules/mod_rewrite.so
LoadModule proxy_module modules/mod_proxy.so
LoadModule proxy_http_module modules/mod_proxy_http.so
Listen 81
Listen 82
ServerName localhost
<Directory "/usr/local/apache2/htdocs">
  AllowOverride All
  Options FollowSymLinks
</Directory>
<VirtualHost *:80>
  DocumentRoot /usr/local/apache2/htdocs
</VirtualHost>
<VirtualHost *:81>
  DocumentRoot /usr/local/apache2/htdocs
  RequestHeader set X-Forwarded-Proto https early
  ProxyPass /api http://${node}:${port}/api
</VirtualHost>
<VirtualHost *:82>
  DocumentRoot /usr/local/apache2/htdocs
  RequestHeader set X-Forwarded-Proto https early
  ProxyPass /api http://${node}:${port + 1}
</VirtualHost>
`;

const ADMIN = { login: '01700000001', first: 'First-pass-1', password: 'Rehearsal-pass-1' };

async function rehearse() {
  console.log(`Rehearsing ${path.basename(newest)}`);
  docker(['network', 'create', NAME]);
  docker(['run', '-d', '--name', db, '--network', NAME, 'mongo:8', '--replSet', 'rs0']);
  docker(['run', '-d', '--name', node, '--network', NAME, '-m', '512m', '--init', 'node:22-slim', 'sleep', 'infinity']);
  docker(['run', '-d', '--name', web, '--network', NAME, ...[80, 81, 82].flatMap((p) => ['-p', `127.0.0.1:0:${p}`]), 'httpd:2.4', 'sleep', 'infinity']);
  const init = `try { rs.status().ok } catch { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '${db}:27017' }] }) }; while (!db.hello().isWritablePrimary) sleep(100)`;
  for (let i = 0; docker(['exec', db, 'mongosh', '--quiet', '--eval', init], { allowFailure: true }).status !== 0; i++) {
    if (i > 30) throw new Error('MongoDB did not start');
    await pause(1000);
  }

  // ---------- install ----------
  docker(['cp', path.join(newest, `bec-${app}-app.tar.gz`), `${node}:/tmp/app.tar.gz`]);
  asApp('tar -xzf /tmp/app.tar.gz -C /home/node');
  const uri = (name) => `mongodb://${db}:27017/${name}?replicaSet=rs0&retryWrites=true`;
  const settings = {
    MONGODB_URI: uri(`bec_${app}`),
    JWT_ACCESS_SECRET: randomBytes(48).toString('hex'),
    JWT_REFRESH_SECRET: randomBytes(48).toString('hex'),
    SEED_ADMIN_NAME: 'Rehearsal Admin',
    SEED_ADMIN_PHONE: ADMIN.login,
    SEED_ADMIN_PASSWORD: ADMIN.first,
  };
  let env = asApp(`cat ${HOME}/.env.example`).out;
  for (const [key, value] of Object.entries(settings)) {
    if (!new RegExp(`^${key}=`, 'm').test(env)) throw new Error(`.env.example has no ${key}`);
    env = env.replace(new RegExp(`^${key}=.*$`, 'm'), () => `${key}="${value}"`);
  }
  asApp(`umask 077; cat > ${HOME}/.env`, {}, { input: env });
  docker(['cp', path.join(newest, `bec-${app}-web.tar.gz`), `${web}:/tmp/web.tar.gz`]);
  docker(['exec', '-i', web, 'sh', '-c', 'cat >> /usr/local/apache2/conf/httpd.conf'], { input: APACHE });
  docker(['exec', web, 'sh', '-c', 'rm -f htdocs/index.html && tar -xzf /tmp/web.tar.gz -C htdocs && httpd -k start']);
  const at = Object.fromEntries([80, 81, 82].map((p) => [p, `http://localhost:${docker(['port', web, String(p)]).out.split('\n')[0].split(':').pop()}`]));

  job('seed');
  job('seed');
  check(true, 'seed runs from another folder with only .env, and again without harm');
  const firstStart = start();
  check(firstStart < START_LIMIT_MS, `NFR-6 first start to first answer: ${firstStart} ms (limit ${START_LIMIT_MS})`);

  // ---------- the web root ----------
  const http = (base, url) => fetch(base + url, { redirect: 'manual' });
  const plain = await http(at[80], '/sales?q=1');
  check(plain.status === 301 && plain.headers.get('location')?.startsWith('https://') && plain.headers.get('location')?.endsWith('/sales?q=1'), 'http goes to https');
  // Engineering has pages under /assets, which no folder in the web root may shadow
  for (const url of ['/', '/assets', '/assets/6b2cac426c304b4a838556e3']) {
    const res = await http(at[81], url);
    if (res.status !== 200 || !(await res.text()).includes('<div id="root">')) throw new Error(`✘ ${url} answers ${res.status}, not the app`);
  }
  const page = await http(at[81], '/some/page');
  const html = await page.text();
  check(page.status === 200 && html.includes('<div id="root">') && page.headers.get('cache-control') === 'no-cache', "a page's own address opens the app, never cached");
  check(/script-src 'self';/.test(page.headers.get('content-security-policy') ?? '') && page.headers.get('x-frame-options') === 'DENY', 'security headers are set');
  const script = /src="(\/static\/[^"]+\.js)"/.exec(html)?.[1];
  const asset = await http(at[81], script);
  check(asset.status === 200 && /immutable/.test(asset.headers.get('cache-control') ?? ''), 'scripts are cached for good');
  check((await http(at[81], '/static/gone-123.js')).status === 404, 'a missing script is a 404, not the page');
  check((await http(at[81], '/.htaccess')).status === 403 && (await http(at[81], `${script}.map`)).status === 404, '.htaccess and source maps are not served');

  // ---------- the app ----------
  const release = JSON.parse(asApp(`cat ${HOME}/server/release.json`).out);
  const user = browser(at[81]);
  const health = (await (await user('GET', '/api/health')).json()).data;
  check(health.status === 'ok' && health.version === release.version, `/api/health answers with this version (${health.version})`);
  check((await user('POST', '/api/auth/login', { login: ADMIN.login, password: ADMIN.first })).status === 200, 'the first Admin logs in');
  check((await user('POST', '/api/auth/change-password', { currentPassword: ADMIN.first, newPassword: ADMIN.password })).status === 200, 'and sets a new password');
  check((await user('POST', '/api/auth/refresh')).ok, 'the session refreshes');

  const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const range = `from=${today.slice(0, 8)}01&to=${today}`;
  for (let i = 0; i < 15; i++) {
    const files = await Promise.all(['pdf', 'xlsx'].map((f) => user('GET', `/api/reports/stock/export?format=${f}&${range}`)));
    const [pdf, xlsx] = await Promise.all(files.map(async (r) => Buffer.from(await r.arrayBuffer())));
    if (pdf.subarray(0, 5).toString() !== '%PDF-' || xlsx.subarray(0, 2).toString() !== 'PK') throw new Error(`✘ report files: ${files.map((r) => r.status)}`);
  }
  check(true, 'PDF and Excel files come out right (fonts included), 15 times each');
  const pid = pidOf(port);
  const status = asApp(`cat /proc/${pid}/status`).out;
  const mb = (key) => Math.round(Number(new RegExp(`${key}:\\s+(\\d+)`).exec(status)?.[1]) / 1024);
  check(mb('VmHWM') < MEMORY_LIMIT_MB, `NFR-7 memory: ${mb('VmRSS')} MB now, ${mb('VmHWM')} MB at most (limit ${MEMORY_LIMIT_MB})`);

  // ---------- jobs, backup, restore ----------
  const jobs = asApp(`grep -oE 'job.cjs .+$' ${HOME}/deploy/crontab | cut -d' ' -f2`).out.split('\n');
  for (const name of jobs) job(name, name === 'keep-warm' ? { KEEP_WARM_URL: `http://${web}:81` } : {});
  check(jobs.includes('backup'), `every job in deploy/crontab runs: ${jobs.join(', ')}`);
  const saved = asApp(`ls -d ${HOME}/app-data/backups/db-*`).out.split('\n').pop();
  const copy = { MONGODB_URI: uri(`bec_${app}_restored`) };
  job(`restore ${saved}`, copy);
  const onTop = asApp(`node ${HOME}/server/job.cjs restore ${saved}`, copy, { allowFailure: true });
  check(onTop.status !== 0 && onTop.err.includes('not empty'), 'the backup restores into a new database, and never over data');

  // The restored copy, on a host that strips /api
  start({ ...copy, API_PREFIX: '' }, port + 1, '');
  const other = browser(at[82]);
  check((await other('POST', '/api/auth/login', { login: ADMIN.login, password: ADMIN.password })).status === 200, 'the restored copy takes the same login');
  check((await other('POST', '/api/auth/refresh')).ok && (await other('GET', '/api/auth/me')).ok, 'sessions refresh on a host that strips /api');

  // ---------- restart ----------
  asApp(`kill -TERM ${pid}`);
  for (let i = 0; pidOf(port); i++) {
    if (i > 40) throw new Error('✘ the server did not stop within 10 s');
    await pause(250);
  }
  check((await user('GET', '/api/health')).status === 503, 'it stops when told to');
  const again = start();
  check(again < START_LIMIT_MS, `NFR-6 restart to first answer: ${again} ms`);
  await pause(1000);
  let me = await user('GET', '/api/auth/me');
  // Apache keeps a stopped backend marked down for up to a minute.
  for (let i = 0; me.status === 503 && i < 70; i++) {
    await pause(1000);
    me = await user('GET', '/api/auth/me');
  }
  check(me.ok, 'and people stay logged in across a restart');
  const logs = asApp(`cat ${HOME}/app-data/logs/app-*.log`).out;
  const errors = logs.split('\n').filter((line) => /"level":[56]0/.test(line) && !line.includes('the database is not empty'));
  if (errors.length > 0) console.error(errors.slice(0, 3).join('\n').slice(0, 1500));
  check(logs.includes('server listening') && errors.length === 0, 'the log has no errors but the refused restore');
  check(logs.includes('/api/auth/me') && !/bec_[ar]t|cookie/i.test(logs), 'the log holds no session cookies');
  return at[81];
}

cleanUp();
let failed = false;
try {
  const url = await rehearse();
  if (flags.includes('--keep')) {
    console.log(`\nLeft running. Browser tests against it, in ${app}/client:`);
    console.log(`  E2E_BASE_URL=${url} E2E_LOGIN=${ADMIN.login} E2E_PASSWORD=${ADMIN.password} pnpm test:e2e`);
    console.log(`Remove: docker rm -f -v ${db} ${node} ${web} && docker network rm ${NAME}`);
  }
} catch (err) {
  failed = true;
  console.error(err instanceof Error ? err.message : err);
  console.error(docker(['exec', node, 'sh', '-c', `tail -n 15 ${HOME}/app-data/logs/app-*.log`], { allowFailure: true }).out.slice(-3000));
} finally {
  if (failed || !flags.includes('--keep')) cleanUp();
}
process.exit(failed ? 1 : 0);
