#!/usr/bin/env node
/**
 * Builds one app for upload (architecture.md §7, docs/deploy.md):
 *   node tools/release.mjs inventory|engineering [--allow-dirty]
 * Writes release/<app>-<version>/:
 *   bec-<app>-app.tar.gz   bec-<app>/ with the server, its node_modules and the host's config files
 *   bec-<app>-web.tar.gz   the web root of the app's subdomain
 * The server and its packages are bundled into a few files, in the versions of pnpm's lockfile: it needs
 * no install step, and starts about four times faster than from thousands of package files (NFR-6).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const TEMPLATES = path.join(ROOT, 'tools/release');
const APPS = {
  inventory: {
    title: 'Bismillah Inventory',
    subdomain: 'inventory',
    port: '4100',
    cron: [],
  },
  engineering: {
    title: 'Bismillah Engineering',
    subdomain: 'eng',
    port: '4200',
    cron: [
      ['55 23 * * *', 'attendance:close-day'],
      ['10 0 1 1 *', 'leave:year-rollover'],
    ],
  },
};
// Base UI and the toasts set style attributes, so styles allow inline; scripts never do.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// Stay as packages: they read data files that sit beside their code.
const UNBUNDLED = ['pdfkit', '@fontsource/inter', '@fontsource/noto-sans-bengali'];
// Extras the MongoDB driver looks for and works without.
const OPTIONAL = ['kerberos', '@mongodb-js/zstd', '@aws-sdk/credential-providers', 'gcp-metadata', 'snappy', 'socks', 'mongodb-client-encryption', 'supports-color'];

const [app, ...flags] = process.argv.slice(2);
const config = Object.hasOwn(APPS, app ?? '') ? APPS[app] : undefined;
if (!config || flags.some((f) => f !== '--allow-dirty')) {
  console.error('Usage: node tools/release.mjs inventory|engineering [--allow-dirty]');
  process.exit(1);
}

function run(command, args, cwd, quiet = false) {
  const options = { cwd, encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit' };
  // pnpm is a .cmd on Windows, which needs a shell; the arguments are all ours and have no spaces.
  const done =
    process.platform === 'win32' && command === 'pnpm'
      ? spawnSync([command, ...args].join(' '), { ...options, shell: true })
      : spawnSync(command, args, options);
  if (done.status !== 0) {
    console.error(`✘ ${command} ${args.join(' ')} failed in ${cwd}`, quiet ? `\n${done.stdout}${done.stderr}` : '');
    process.exit(1);
  }
  return done.stdout ?? '';
}
function fill(name) {
  const values = { app, title: config.title, subdomain: config.subdomain, port: config.port, csp: CSP };
  return fs.readFileSync(path.join(TEMPLATES, name), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`${name}: unknown {{${key}}}`);
    return values[key];
  });
}
/** Every file under `dir`, as paths with forward slashes. Links are refused: the host may not keep them. */
function walk(dir, base = '') {
  return fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((e) => {
    const rel = path.posix.join(base, e.name);
    if (e.isSymbolicLink()) throw new Error(`${rel} is a link`);
    return e.isDirectory() ? walk(dir, rel) : [rel];
  });
}

/** Bundles dist/ and its packages. Fails if anything would be missing on the server. */
async function bundle(server) {
  const fromServer = createRequire(path.join(server, 'package.json'));
  const esbuild = createRequire(fromServer.resolve('tsup'))('esbuild');
  const { outputFiles, metafile } = await esbuild.build({
    absWorkingDir: server,
    entryPoints: ['dist/server.js', 'dist/cli.js', 'dist/serverless.js'],
    outdir: 'out',
    bundle: true,
    splitting: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    external: UNBUNDLED,
    legalComments: 'linked',
    logLevel: 'error',
    // CommonJS packages expect these three.
    banner: {
      js: [
        "import { createRequire as __cr } from 'node:module';",
        "import { dirname as __dn } from 'node:path';",
        "import { fileURLToPath as __fu } from 'node:url';",
        'const require = __cr(import.meta.url), __filename = __fu(import.meta.url), __dirname = __dn(__filename);',
      ].join(' '),
    },
  });
  const known = new Set([...builtinModules, ...UNBUNDLED, ...OPTIONAL]);
  const left = Object.values(metafile.outputs).flatMap((o) => o.imports.filter((i) => i.external).map((i) => i.path));
  const unknown = left.filter((name) => !name.startsWith('node:') && !known.has(name));
  if (unknown.length > 0) throw new Error(`not in the bundle, and not known to be optional: ${[...new Set(unknown)].join(', ')}`);
  return outputFiles.map((f) => [path.basename(f.path), Buffer.from(f.contents)]);
}
/** The folders in `modules` that UNBUNDLED needs, itself included. */
function packagesFor(modules) {
  const found = new Set();
  const add = (name, from) => {
    // As Node looks for it: the nearest node_modules first.
    for (let dir = from; ; dir = path.posix.dirname(dir)) {
      const at = path.posix.join(dir, dir === '.' ? '' : 'node_modules', name);
      if (fs.existsSync(path.join(modules, at, 'package.json'))) {
        if (found.has(at)) return;
        found.add(at);
        const pkg = JSON.parse(fs.readFileSync(path.join(modules, at, 'package.json'), 'utf8'));
        for (const dep of Object.keys(pkg.dependencies ?? {})) add(dep, at);
        return;
      }
      if (dir === '.') throw new Error(`${name}, needed by ${from}, is not installed`);
    }
  };
  for (const name of UNBUNDLED) add(name, '.');
  return [...found];
}

// ---------- tar ----------
/** A ustar archive with the same file modes whichever computer builds it. */
function tarGz(files, target, mtime) {
  const blocks = [];
  for (const [name, content] of files) {
    let base = name;
    let prefix = '';
    if (Buffer.byteLength(base) > 100) {
      const cut = [...name.matchAll(/\//g)].map((m) => m.index).find((i) => Buffer.byteLength(name.slice(i + 1)) <= 100);
      if (cut === undefined || Buffer.byteLength(name.slice(0, cut)) > 155) throw new Error(`path too long for tar: ${name}`);
      prefix = name.slice(0, cut);
      base = name.slice(cut + 1);
    }
    const header = Buffer.alloc(512);
    const octal = (n, length) => `${n.toString(8).padStart(length - 1, '0')}\0`;
    header.write(base, 0);
    header.write(octal(0o644, 8), 100);
    header.write(octal(0, 8), 108);
    header.write(octal(0, 8), 116);
    header.write(octal(content.length, 12), 124);
    header.write(octal(mtime, 12), 136);
    header.write('        ', 148);
    header.write('0', 156);
    header.write('ustar\0' + '00', 257);
    header.write(prefix, 345);
    header.write(`${header.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
    blocks.push(header, content, Buffer.alloc((512 - (content.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  fs.writeFileSync(target, gzipSync(Buffer.concat(blocks), { level: 9 }));
}

// ---------- build ----------
const dirty = run('git', ['status', '--porcelain', '--', app, 'tools'], ROOT, true).trim();
if (dirty && !flags.includes('--allow-dirty')) {
  console.error(`✘ Uncommitted changes; a release must be a commit. (--allow-dirty for a rehearsal)\n${dirty}`);
  process.exit(1);
}
const [commit, time] = run('git', ['log', '-1', '--format=%h %ct'], ROOT, true).trim().split(' ');
const mtime = Number(time);
const version = `${new Date((mtime + 6 * 3600) * 1000).toISOString().slice(0, 10)}-${commit}${dirty ? '-dirty' : ''}`;

const server = path.join(ROOT, app, 'server');
const client = path.join(ROOT, app, 'client');
for (const dir of [server, client]) {
  run('pnpm', ['install', '--frozen-lockfile'], dir, true);
  run('pnpm', ['build'], dir, true);
}
run('node', [path.join(ROOT, 'tools/check-bundle.mjs'), path.join(client, 'dist')], ROOT);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bec-release-'));
const appFiles = new Map();
const webFiles = new Map();
try {
  for (const f of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']) fs.copyFileSync(path.join(server, f), path.join(work, f));
  run('pnpm', ['install', '--prod', '--frozen-lockfile', '--ignore-scripts', '--node-linker=hoisted'], work, true);

  const pkg = JSON.parse(fs.readFileSync(path.join(server, 'package.json'), 'utf8'));
  const put = (name, text) => appFiles.set(`bec-${app}/${name}`, Buffer.from(text));
  put('.env.example', fill('env.example'));
  put('server/release.json', JSON.stringify({ app, version, commit }, null, 2));
  // No dependencies listed: a host's "install" button must not fetch others.
  put('server/package.json', JSON.stringify({ name: pkg.name, private: true, version: pkg.version, type: 'module', engines: pkg.engines }, null, 2));
  for (const f of ['boot.cjs', 'start.cjs', 'job.cjs']) put(`server/${f}`, fill(f));
  for (const [f, content] of await bundle(server)) appFiles.set(`bec-${app}/server/dist/${f}`, content);

  const jobs = [
    ['30 2 * * *', 'backup'],
    ['0 2 * * *', 'stock:integrity'],
    ['0 3 * * *', 'logs:prune'],
    ...config.cron,
    ['*/5 8-20 * * *', 'keep-warm'],
  ];
  put(
    'deploy/crontab',
    [
      `# ${config.title}: scheduled jobs. Times are Asia/Dhaka: change them if the host's clock is on another zone.`,
      '# APP is the folder with .env. NODE is the host\'s Node 22 (`which node`, or the path cPanel shows).',
      '# keep-warm is only for hosts that stop an idle Node app.',
      ...jobs.map(([when, job]) => `${when} NODE APP/server/job.cjs ${job}`),
      '',
    ].join('\n'),
  );
  put(`deploy/nginx-bec-${app}.conf`, fill('nginx.conf'));
  put(`deploy/bec-${app}.service`, fill('systemd.service'));

  const modules = path.join(work, 'node_modules');
  for (const f of packagesFor(modules).flatMap((dir) => walk(modules, dir))) {
    if (f.endsWith('.node')) throw new Error(`${f} is native code (trd.md §5.1 rule 1)`);
    if (/\.(map|md|markdown|d\.[cm]?ts)$/i.test(f) && !/licen[cs]e/i.test(f)) continue;
    appFiles.set(`bec-${app}/node_modules/${f}`, fs.readFileSync(path.join(modules, f)));
  }

  for (const f of walk(path.join(client, 'dist'))) {
    // Source maps would publish the source code.
    if (!f.endsWith('.map')) webFiles.set(f, fs.readFileSync(path.join(client, 'dist', f)));
  }
  webFiles.set('.htaccess', Buffer.from(fill('web.htaccess')));
  webFiles.set('static/.htaccess', Buffer.from(fill('static.htaccess')));
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

const out = path.join(ROOT, 'release', `${app}-${version}`);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const [kind, files] of [['app', appFiles], ['web', webFiles]]) {
  const target = path.join(out, `bec-${app}-${kind}.tar.gz`);
  tarGz(files, target, mtime);
  console.log(`✔ ${path.relative(ROOT, target)}  ${files.size} files, ${(fs.statSync(target).size / 1e6).toFixed(1)} MB`);
}
