# Architecture

> **Status:** v4, 2026-12-09: the apps are fully separate, no API between them, see [ADR-0007](adr/0007-fully-separate-apps-own-stock.md). v3, 2026-12-08: two standalone apps, see [ADR-0006](adr/0006-two-standalone-apps.md). Covers structural boundaries, rendering strategy, where code goes (server vs client), state-management rules, background jobs and the deployment target.
> The stack, its reasoning and the directory layout are in [trd.md §1–3](trd.md#1-tech-stack-binding).

---

## 1. System overview

```
     Browser (counter PC / phone)                       Browser (office PC / phone)
            │ https://inventory.<domain>                        │ https://eng.<domain>
            ▼                                                   ▼
┌──────── Inventory app ─────────┐                ┌──────── Engineering app ────────┐
│ /      static SPA (client)     │                │ /      static SPA (client)      │
│ /api   Inventory server        │   no link      │ /api   Engineering server       │
│        Express 5               │  between the   │        Express 5                │
│        own users and roles     │     apps       │        own users and roles      │
│ cron → node dist/cli.js <job>  │                │ cron → node dist/cli.js <job>   │
└───────────────┬────────────────┘                └────────────────┬────────────────┘
                ▼                                                  ▼
        MongoDB  bec_inventory                             MongoDB  bec_engineering
        (replica set, own DB user)                         (replica set, own DB user)

https://<domain>   reserved for a possible e-commerce app (not designed yet)
```

- **Same origin per app.** Each SPA and its API share a subdomain, so there is no CORS for users and cookies are `SameSite=Strict`, host-only. A login in one app is not a login in the other.
- **One server process type per app.** PDF and Excel are generated in-request; the documents are small.
- **Host is the client's choice:** a cPanel Node.js host or a VPS (Nginx + a process manager). The rules in [trd.md §5.1](trd.md#51-hosting-rules) keep both possible.

## 2. Structural boundaries

1. **Two apps, no shared runtime code.** Nothing in `engineering/` imports from `inventory/` or the reverse. Shared pieces are **copied** and kept equal by `tools/check-shared-copies` (Inventory's copy is the original).
2. **No link between the apps** ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)). Each server talks only to its own database, with a database user that can reach only that database. Neither server calls the other, and nothing syncs products, stock, parties or users.
3. **Three layers in each server, one direction:** `routes → controller → service → model`. Controllers never touch models. Models contain schema only (no business logic in hooks, except timestamps).
4. **Features talk through services.** `sales.service` calls `stockService.issue()` and `ledgerService.post()`; it never imports `product.model` to change stock. In Engineering, `challan.service` calls its own `stockService.issue()`.
5. **Single writers:**
   - **Each app's `StockService`** is the only code that changes that app's stock (inserts the `stockMovements` row and updates the product counters).
   - **Each app's `LedgerService`** is the only code that writes that app's `ledgerEntries`.
6. **Every multi-collection write inside an app is one transaction** (`withTx`). A service method that writes takes an optional `session` and passes it down. No write ever spans both apps.
7. **In each app, `client/` never imports from `server/`.** Both import contracts (zod schemas, enums, permissions, calc) from that app's `shared/` (`@shared/*`).
8. **`shared/` is isomorphic:** no Node, DOM or Mongoose imports. Only `zod` and `date-fns`.
9. **`client/src/ui` (`@ui`) is presentation only:** no API calls, routes or business rules.

## 3. Rendering strategy

- **Client-side rendering only (SPA)** in both apps. There is no SSR and no server components. "Server" means an app's `server/`, "client" its `client/`.
- **Route-level code splitting:** each top-level area is a lazy route chunk. Login + shell load first. In Engineering, the Payroll and Assets chunks are never requested by non-Admin users.
- **Caching:** `/static/*` (hashed) is `immutable, max-age=1y`. `index.html` is `no-cache`.
- **Documents are rendered on the server** (pdfkit) and opened in a new tab for print or download. Excel files are streamed from the server.

## 4. Where code goes

Paths are relative to the app folder (`inventory/` or `engineering/`).

| You are writing… | Put it in |
|---|---|
| Request/response zod schema, enum, permission key, money/qty/VAT math | `shared/` |
| Business rule (stock check, price tier, status derivation, approval rules) | `server/src/modules/<feature>/<feature>.service.ts` |
| Mongoose schema + indexes | `<feature>.model.ts` |
| Route + middleware list | `<feature>.routes.ts` (every route: `authenticate, authorize(...), validate(...)`) |
| PDF layout | `<feature>.pdf.ts` using `lib/pdf` |
| Scheduled job | `server/src/jobs/` + register in `cli.ts` |
| HTTP call from UI | `client/src/features/<feature>/api.ts` |
| Query/mutation hook | `features/<feature>/queries.ts` |
| Page | `features/<feature>/pages/`, built from `@ui` page parts |
| Component used by one feature | `features/<feature>/components/` |
| Component used by 2+ features | `client/src/ui` (documented in design-system.md, then copied to the other app) |

**The UI never decides authoritative numbers.** It previews totals with `@shared/calc`; the server recomputes and its numbers win.

## 5. State management rules (both clients)

| State | Tool | Rule |
|---|---|---|
| Server data | **TanStack Query** | The only cache of API data. One query-key factory per feature. Mutations invalidate the narrowest keys. Default `staleTime` is 30 s; reference lists (units, categories) 5 min. |
| Session | `AuthProvider` (context) | Holds `me` from `/auth/me`. No tokens in JS (httpOnly cookies). |
| Filters, search, page, tab | **URL search params** | Lists survive refresh and are shareable. |
| Forms | **React Hook Form** + zod resolver | Same schema as the API. |
| Local UI (dialog open, selection) | `useState` | Stays in the component. |
| Global client store | **None** | No Redux, Zustand or Jotai. The one exception: the Inventory POS cart persists to `sessionStorage` via a small hook. |

## 6. Background jobs

Cron (cPanel or system) runs `node server/job.cjs <job>` in each app's folder ([deploy.md §6](deploy.md#6-scheduled-jobs)); it loads the app's `.env` and then `dist/cli.js`. Jobs are idempotent and log to that app's daily log in `APP_DATA_DIR/logs` (`app-YYYY-MM-DD.log`).

| App | Job | When (Asia/Dhaka) | Does |
|---|---|---|---|
| Inventory | `seed` | once, at install (safe to rerun) | Indexes, default settings, and the first Admin from `SEED_ADMIN_*` (must change the password at first login) |
| Inventory | `logs:prune` | daily 03:00 | Deletes log files older than 14 days |
| Inventory | `backup` | daily 02:30 | *(2026-12-24)* Saves the whole database at one moment and new uploads to `BACKUP_DIR` (default `APP_DATA_DIR/backups`), in plain Node since shared hosts have no `mongodump`; keeps 30 days |
| Inventory | `restore <folder>` | by hand | *(2026-12-24)* Puts a backup into an **empty** database after checking every file. Never overwrites data, nor takes the other app's backup |
| Inventory | `stock:integrity` | daily 02:00 | Checks `product.stockQty == Σ movements`; notifies Admin on drift |
| Inventory | `keep-warm` | every 5 min, 08:00–21:00 | Pings `/api/health` so the first sale of the morning isn't a cold start (only needed on hosts that idle the process) |
| Engineering | `attendance:close-day` | daily 23:55 | Absent for workdays with no punch/leave; flags missing check-outs. *(2026-12-19)* Every active employee on the books that day, self check-in or not; Weekend/Holiday days get a record too. Takes an optional `YYYY-MM-DD` to close a past day |
| Engineering | `leave:year-rollover` | 1 Jan 00:10 | New-year balances + carry-forward. *(2026-12-19)* Built: `leave:year-rollover [YYYY]` sets `carriedIn` from last year's unused days for types that carry forward (Earned), capped by `maxAccrual`; other balances need no row, since accrual is computed. Safe to rerun |
| Engineering | `stock:integrity` | daily 02:00 | As in Inventory, for Engineering's own stock |
| Engineering | `keep-warm` | every 5 min, 08:00–21:00 | As above |
| Engineering | `seed`, `logs:prune`, `backup`, `restore` | as in Inventory | As above (its seed also adds the leave types) |

*(2026-12-25)* On the Vercel trial there is no cron: Vercel's timer calls `GET /api/jobs/<job>` with `Authorization: Bearer <CRON_SECRET>` ([ADR-0008](adr/0008-vercel-for-the-trial.md)). Only `seed` and `stock-integrity`, and in Engineering `attendance-close-day` (closes the day before) and `leave-year-rollover`, can be started so. Without a `CRON_SECRET` of 32 characters or more, none can.

## 7. Deployment target

The client chooses the host. Each app is deployed on its own.

| Piece | Inventory | Engineering |
|---|---|---|
| Domain | `inventory.<domain>` (name to confirm), SSL | `eng.<domain>` (name to confirm), SSL |
| Web | that subdomain's web root ← `inventory/client/dist/*` (+ `.htaccess` on cPanel) | ← `engineering/client/dist/*` |
| Server | Node 22 app at `/api`, startup `server/start.cjs`, its packages in the release | same, its own folder |
| Database | `bec_inventory` (replica set) | `bec_engineering` (replica set) |
| Env vars | `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `APP_DATA_DIR`, `TZ=Asia/Dhaka`, `API_PREFIX`, `TRUST_PROXY`, `LOG_LEVEL`; `KEEP_WARM_URL` for the keep-warm job; `SEED_ADMIN_*` for the first seed; `BACKUP_DIR` (optional); `MONGODB_DB`, `FILE_STORE`, `LOG_TO` and `CRON_SECRET` on Vercel only; `SMTP_*` once a feature sends mail | the same names (own values) |
| Files | own `APP_DATA_DIR/{uploads,logs,backups}` | own |
| Backups | the daily `backup` job, with a copy off the server ([deploy.md §7](deploy.md#7-backup-and-restore)) | same |

`<domain>` itself is reserved for a possible e-commerce app; until then it can show a simple holding page.

**Release (per app):** `node tools/release.mjs <app>` builds two archives: the app (the server bundled with its packages, pdfkit and the fonts beside it, config files) and the web root. The server needs no install step. `node tools/rehearse-release.mjs <app>` installs them in Docker and checks them. Steps, settings and the go-live list are in [deploy.md](deploy.md). `API_PREFIX` handles web servers that strip `/api`; the refresh cookie's path is always the public `/api/auth`.

**Local development:** MongoDB as a single-node replica set (`docker run mongo --replSet rs0` + `rs.initiate()`), since transactions need a replica set. Both databases live in it. Run each app's server and client on their own ports; Engineering runs without Inventory running.

## 8. Security summary
Details are in [trd.md §5.5](trd.md#55-security).
- httpOnly cookies, rotating refresh tokens, and a `tokenVersion` kill switch, per app.
- Every route uses `authenticate` + `authorize`, and a test enforces this (default deny).
- Row scope (team/self) is enforced in services.
- Payroll and assets are Admin-only on both the server and the client of the Engineering app, and don't exist in the Inventory app.
- Uploads are stored outside the web root.
- An audit log records sensitive actions in each app.
