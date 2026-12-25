---
status: draft
last_reviewed: 2026-12-24
---

# Installing and upgrading

How each app gets onto the client's server, stays backed up, and is upgraded. Do the steps once for Inventory and once for Engineering: they share nothing (own subdomain, folder, database, secrets, cron jobs).

> `draft` until it has been followed on the client's host. It is rehearsed on Linux with Node 22, Apache and MongoDB (§9), not on a real cPanel account.

In this guide `<app>` is `inventory` or `engineering`.

## 1. What the host must have

| Need | Why |
|---|---|
| Node.js 22 | The server's runtime |
| A MongoDB **replica set**, version 7 or later (MongoDB Atlas is one) | Every stock and money write is a transaction ([ADR-0002](adr/0002-mongodb-with-transactions.md)) |
| A subdomain with SSL per app, e.g. `inventory.<domain>` and `eng.<domain>` | Login cookies are sent over https only |
| Outgoing connections to the database (port 27017 for Atlas) | Some shared hosts block it: **ask before buying** |
| Cron jobs, and SSH or a terminal in the control panel | Scheduled jobs, first setup |
| 300 MB of memory for each app | NFR-7 |

On Atlas: one user per app, allowed only its own database; and only the server's IP address on the access list.

## 2. Build a release

On a developer's computer, from a clean commit:

```bash
node tools/release.mjs <app>
```

It writes `release/<app>-<date>-<commit>/`:

| File | Goes to |
|---|---|
| `bec-<app>-app.tar.gz` | the account's home folder, **outside** the web root. It unpacks to `bec-<app>/` |
| `bec-<app>-web.tar.gz` | the subdomain's web root |

The app archive already holds its packages, in the exact versions of the lockfile, bundled into a few files so it starts quickly. **Don't run an install on the server.**

```
bec-<app>/
  .env               settings (you create it; §3)
  .env.example
  server/            start.cjs (startup file), job.cjs (jobs), dist/
  node_modules/      only the PDF packages and fonts
  deploy/            crontab, nginx and systemd files
  app-data/          uploads, logs, backups (created by the app; never delete)
```

## 3. First install

1. Unpack the app archive in the home folder (`/srv` on a VPS): `tar -xzf bec-<app>-app.tar.gz`
2. In `bec-<app>/`, copy `.env.example` to `.env`, fill it in, then `chmod 600 .env`. The file explains each setting. Settings set in the host's own panel win over the file, but cron jobs don't see those, so use the file.
3. Create the indexes, default settings and first Admin: `node server/job.cjs seed`. It prints nothing but `Done.`; on an error it says what is missing.
4. Start the server: §4 on cPanel, §5 on a VPS.
5. Unpack the web archive in the subdomain's web root. It includes `.htaccess`, which file managers hide.
6. Open `https://<subdomain>/api/health`. It must answer `"status":"ok"`, `"db":"up"` and the release's version. If not, see §8.
7. Log in as the first Admin and set a new password. Then remove the three `SEED_ADMIN_*` lines from `.env`.
8. Add the cron jobs (§6), and check the first backup the next morning (§7).

## 4. cPanel

In **Setup Node.js App**, create an application:

| Field | Value |
|---|---|
| Node.js version | 22 |
| Application mode | Production |
| Application root | `bec-<app>/server` |
| Application URL | the subdomain, path `api` |
| Application startup file | `start.cjs` |

Don't press "Run NPM Install": the packages are already there (`server/dist` and `node_modules`, one folder up). After changing `.env`, press **Restart**.

cPanel keeps its own `api` folder in the web root. Leave it there when you upload a new version.

## 5. VPS

As root, once per app:

```bash
useradd --system --home-dir /srv/bec-<app> --shell /usr/sbin/nologin bec-<app>
mkdir -p /srv/bec-<app>/app-data /srv/bec-<app>/web
chown -R root:bec-<app> /srv/bec-<app> && chmod 640 /srv/bec-<app>/.env
chown -R bec-<app>: /srv/bec-<app>/app-data
cp /srv/bec-<app>/deploy/bec-<app>.service /etc/systemd/system/
systemctl enable --now bec-<app>
cp /srv/bec-<app>/deploy/nginx-bec-<app>.conf /etc/nginx/conf.d/   # change the domain in it
nginx -t && systemctl reload nginx
certbot --nginx -d <subdomain>
```

The web archive goes in `/srv/bec-<app>/web`. Run jobs as the app's user: `sudo -u bec-<app> node /srv/bec-<app>/server/job.cjs seed`. Close port 4100 / 4200 to the outside; only nginx talks to Node.

## 6. Scheduled jobs

`deploy/crontab` lists this app's jobs ([architecture.md §6](architecture.md#6-background-jobs)). Replace `NODE` and `APP` with full paths. The times are Asia/Dhaka: if the server's clock is on UTC, take 6 hours off (02:30 becomes 20:30, and the 1 January job becomes 31 December 18:10).

A job prints only when it fails, so set cron's mail address to someone who reads it.

## 7. Backup and restore

The `backup` job runs every night. It needs no other program, and saves:
- `app-data/backups/db-<date>-<time>/`: the whole database at one moment. Kept for 30 days.
- `app-data/backups/uploads/`: every uploaded file.

**Copy `app-data/backups` off the server every day** (the host's backup service, or `rsync`/`rclone` from another computer). A backup on the same disk doesn't survive losing the server. It holds customer and salary data: store the copy where only the owner can open it. `BACKUP_DIR` in `.env` puts the backups elsewhere.

**To restore,** always into a new, empty database; the job refuses one with data in it:
1. In `.env`, change the database name in `MONGODB_URI`, e.g. to `bec_<app>_2`.
2. `node server/job.cjs restore app-data/backups/db-<date>-<time>` (from `bec-<app>/`)
3. `node server/job.cjs seed` (indexes), then restart the app.
4. Log in and check the latest invoice and the stock. The old database is still there until you delete it.

If it stops half-way, delete that new database and start again. Practise a restore before go-live, and every few months.

## 8. When something is wrong

| What you see | Cause |
|---|---|
| `/api/health` shows the app's page or a web server 404 | `/api` doesn't reach Node: check the Application URL (cPanel) or the nginx file |
| `/api/health` answers `"code":"NOT_FOUND"` in JSON | The web server removes `/api` before Node. Set `API_PREFIX=` (empty) in `.env` and restart |
| `"db":"down"`, or the app doesn't start | Database address, password, or the server's IP isn't on the access list |
| Log in works, then the login page comes back | The page was opened over http, or SSL isn't active |
| Too many failed logins block everyone | `TRUST_PROXY` is too low: with Cloudflare in front it is 2 |
| Anything else | `app-data/logs/app-<date>.log`; search for the error's request ID |

## 9. Rehearse a release

With Docker running, after building a release:

```bash
node tools/rehearse-release.mjs <app>
```

It installs the two archives on Linux behind Apache as in §3 and checks: first setup, login, sessions, PDF and Excel files, web addresses and headers, every scheduled job, backup and restore, start time (NFR-6), memory (NFR-7) and restart. `--keep` leaves it running and prints how to run the browser tests against it.

It can't show the client host's own speed, memory limits or control panel. Check those there (§11).

## 10. Upgrade

1. Build and rehearse the new release (§2, §9).
2. `node server/job.cjs backup`
3. Unpack the new app archive in an empty folder beside the old one. Move the old `server` and `node_modules` to `old/`, and the new ones into their place. Leave `.env` and `app-data` alone.
4. `node server/job.cjs seed` (new indexes and defaults), then restart the app.
5. Unpack the new web archive over the web root. Open tabs load the new version by themselves.
6. Check `/api/health` shows the new version, and log in.

To go back: put `old/` and the previous web archive back, and restart. If the new version changed data, restore the backup too (§7).

## 11. Go-live checklist (each app)

- [ ] The client finished the [trial script](uat/README.md) on a trial database, and no blocking problem is open
- [ ] The live database is new and empty, not the trial one
- [ ] `/api/health` is ok over https, and http goes to https
- [ ] First request after 30 idle minutes takes under 4 s (NFR-6)
- [ ] Memory stays under 300 MB after a day's use (NFR-7)
- [ ] Logging in takes no more than 2 to 3 s, also when several people do it at once
- [ ] Restarting this app leaves the other one running (SC-6)
- [ ] First Admin's password changed, `SEED_ADMIN_*` removed, `.env` is readable by the app's user only
- [ ] Settings: company name, address, BIN, logo (`docs/brand/bec-logo.png`), VAT rates
- [ ] Users created with the right roles
- [ ] Opening stock and balances entered and checked against the client's books
- [ ] A printed invoice looks right on the client's printer
- [ ] Cron jobs run: this morning's backup exists, and the log has no errors
- [ ] Backups are copied off the server, and a restore was practised
- [ ] The client knows who to call

## 12. Trial on Vercel

For the trial only, with sample data ([ADR-0008](adr/0008-vercel-for-the-trial.md)). Needs the Vercel CLI, logged in.

| App | Vercel project | Address |
|---|---|---|
| Inventory | `bec-inventory` | https://bismillah-inventory.vercel.app |
| Engineering | `bec-engineering` | https://bismillah-engineering.vercel.app |

`bec-engineering.vercel.app` belongs to someone else. Never give it out.

Once per app:
1. `vercel project add bec-<app>`, then `node tools/vercel.mjs <app>` and `vercel link --project bec-<app> --cwd release/vercel-<app>`
2. Store `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and `CRON_SECRET` with `vercel env add <name> production --cwd release/vercel-<app>`, each made as in `.env.example`.
3. A free database of its own: `vercel integration add mongodbatlas --cwd release/vercel-<app>`, region Mumbai. It sets `MONGODB_URI`.
4. `node tools/vercel-admin.mjs` asks for the first Admin and stores it for both apps.
5. Deploy (below), then run the setup job once: `GET /api/jobs/seed` with the header `Authorization: Bearer <CRON_SECRET>`. Then `/api/health` must answer `"db":"up"`.
6. `node tools/vercel-admin.mjs --remove`, then deploy again.

To deploy a new version, from a clean commit: `node tools/vercel.mjs <app>`, then `vercel deploy --prebuilt --prod --cwd release/vercel-<app>`.

The log is in Vercel under the project's Logs. There are no backups.
