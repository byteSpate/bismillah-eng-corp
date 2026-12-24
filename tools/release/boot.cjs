/**
 * Runs before the server and before every job, so both see the same settings: cron on a cPanel host
 * doesn't get the ones typed into its Node.js page. Reads <app folder>/.env (this
 * file is <app folder>/server/boot.cjs). Settings the host already set win.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const file = path.join(root, '.env');
if (fs.existsSync(file)) process.loadEnvFile(file);

process.env.NODE_ENV ??= 'production';
process.env.TZ ??= 'Asia/Dhaka';
process.env.APP_VERSION ??= require('./release.json').version;
// Relative folders are inside the app folder, wherever cron or the host starts Node.
process.env.APP_DATA_DIR = path.resolve(root, process.env.APP_DATA_DIR || 'app-data');
if (process.env.BACKUP_DIR) process.env.BACKUP_DIR = path.resolve(root, process.env.BACKUP_DIR);
else delete process.env.BACKUP_DIR;
