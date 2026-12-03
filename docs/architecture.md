# Architecture

> **Status:** v2, 2026-12-03 (Express + MongoDB). Covers structural boundaries, rendering strategy, where code goes (API vs UI), state-management rules, background jobs and the deployment target.
> The stack, its reasoning and the directory layout are in [trd.md §1–3](trd.md#1-tech-stack-binding).

---

## 1. System overview

```
           Browser (counter PC / phone)
                     │ HTTPS, same origin https://<domain>
                     ▼
┌──────────── Dhaka Web Host cPanel (LiteSpeed) ───────────────┐
│  /        → public_html/   static SPA (index.html + assets)  │
│             .htaccess: unknown paths → index.html (not /api) │
│  /api/*   → cPanel Node.js app: Express 5 (dist/server.js)   │
│  ~/app-data/{uploads,logs}   private files                   │
│  cron → node dist/cli.js <job>                               │
└───────────────────────────────┬──────────────────────────────┘
                                │ TLS
                                ▼
                    MongoDB Atlas (replica set; Mumbai/Singapore)
```

- **Same origin** for the SPA and API: no CORS, and cookies are `SameSite=Strict`.
- **One API process type.** PDF and Excel are generated in-request; the documents are small.

## 2. Structural boundaries

1. **Three layers in the API, one direction:** `routes → controller → service → model`. Controllers never touch models. Models contain schema only (no business logic in hooks, except timestamps).
2. **Features talk through services.** `sales.service` calls `stockService.issue()` and `ledgerService.post()`; it never imports `product.model` to change stock.
3. **Two single writers:**
   - **`StockService`** is the only code that changes stock (inserts the `stockMovements` row and updates the product counters).
   - **`LedgerService`** is the only code that writes `ledgerEntries`.
4. **Every multi-collection write is one transaction** (`withTx`). A service method that writes takes an optional `session` and passes it down.
5. **`apps/web` never imports from `apps/api`.** Both import contracts (zod schemas, enums, permissions, calc) from `@bec/shared`.
6. **`@bec/shared` is isomorphic:** no Node, DOM or Mongoose imports. Only `zod` and `date-fns`.
7. **`@bec/ui` is presentation only:** no API calls, routes or business rules.
8. **Part A and Part B share only:** products and stock (via `StockService`), customers, suppliers, payments and the ledger. Engineering code doesn't import sales code, and the reverse holds too.

## 3. Rendering strategy

- **Client-side rendering only (SPA).** There is no SSR and no server components. In this project, "server" means `apps/api` and "client" means `apps/web`.
- **Route-level code splitting:** each top-level area (Inventory, Engineering, HR, Payroll, Settings) is a lazy route chunk. Login + shell load first. The Payroll and Assets chunks are never requested by non-Admin users.
- **Caching:** `/assets/*` (hashed) is `immutable, max-age=1y`. `index.html` is `no-cache`.
- **Documents are rendered on the API** (pdfkit) and opened in a new tab for print or download. Excel files are streamed from the API.

## 4. Where code goes

| You are writing… | Put it in |
|---|---|
| Request/response zod schema, enum, permission key, money/qty/VAT math | `packages/shared` |
| Business rule (stock check, price tier, status derivation, approval rules) | `apps/api/src/modules/<feature>/<feature>.service.ts` |
| Mongoose schema + indexes | `<feature>.model.ts` |
| Route + middleware list | `<feature>.routes.ts` (every route: `authenticate, authorize(...), validate(...)`) |
| PDF layout | `<feature>.pdf.ts` using `lib/pdf` |
| Scheduled job | `apps/api/src/jobs/` + register in `cli.ts` |
| HTTP call from UI | `apps/web/src/features/<feature>/api.ts` |
| Query/mutation hook | `features/<feature>/queries.ts` |
| Page | `features/<feature>/pages/`, built from `@bec/ui` page parts |
| Component used by one feature | `features/<feature>/components/` |
| Component used by 2+ features | `packages/ui` (and documented in design-system.md) |

**The UI never decides authoritative numbers.** It previews totals with `@bec/shared/calc`; the API recomputes and its numbers win.

## 5. State management rules (web)

| State | Tool | Rule |
|---|---|---|
| Server data | **TanStack Query** | The only cache of API data. One query-key factory per feature. Mutations invalidate the narrowest keys. Default `staleTime` is 30 s; reference lists (units, categories) 5 min. |
| Session | `AuthProvider` (context) | Holds `me` from `/auth/me`. No tokens in JS (httpOnly cookies). |
| Filters, search, page, tab | **URL search params** | Lists survive refresh and are shareable. |
| Forms | **React Hook Form** + zod resolver | Same schema as the API. |
| Local UI (dialog open, selection) | `useState` | Stays in the component. |
| Global client store | **None** | No Redux, Zustand or Jotai. The one exception: the POS cart persists to `sessionStorage` via a small hook. |

## 6. Background jobs

cPanel cron runs `node dist/cli.js <job>`. Jobs are idempotent and log to `~/app-data/logs/jobs.log`.

| Job | When (Asia/Dhaka) | Does |
|---|---|---|
| `attendance:close-day` | daily 23:55 | Absent for workdays with no punch/leave; flags missing check-outs |
| `leave:year-rollover` | 1 Jan 00:10 | New-year balances + carry-forward |
| `stock:integrity` | daily 02:00 | Checks `product.stockQty == Σ movements`; notifies Admin on drift |
| `keep-warm` | every 5 min, 08:00–21:00 | Pings `/api/health` so the first sale of the morning isn't a cold start |

## 7. Deployment target

| Piece | Where |
|---|---|
| Domain | `<client>.com`, SSL via cPanel AutoSSL |
| Web | `~/public_html/` ← `apps/web/dist/*` + `.htaccess` |
| API | `~/apps/bec-api/` (outside public_html). cPanel **Setup Node.js App**: Node 22, URL `/api`, startup file `dist/server.js`. Dependencies installed from a pruned `package.json` (pure-JS deps only). |
| Database | MongoDB Atlas cluster (replica set), with the host's IP in the Atlas access list |
| Env vars | cPanel Node app env: `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SMTP_*`, `APP_DATA_DIR`, `TZ=Asia/Dhaka`, `API_PREFIX` |
| Files | `~/app-data/uploads`, `~/app-data/logs` |
| Backups | Atlas backups (or a daily `mongodump` job if the tier has none) + cPanel backups for files |

**Release (local script):** `pnpm turbo build` → upload the web dist and api dist + `package.json` → install prod deps on the server → restart the Node app → smoke test `/api/health` + login.
On the first deploy, check whether LiteSpeed passes the `/api` prefix to Express; `API_PREFIX` handles both cases.

**Local development:** MongoDB as a single-node replica set (`docker run mongo --replSet rs0` + `rs.initiate()`), since transactions need a replica set.

## 8. Security summary
Details are in [trd.md §5.5](trd.md#55-security).
- httpOnly cookies, rotating refresh tokens, and a `tokenVersion` kill switch.
- Every route uses `authenticate` + `authorize`, and a test enforces this (default deny).
- Row scope (team/self) is enforced in services.
- Payroll and assets are Admin-only on both the server and the client.
- Uploads are stored outside the web root.
- An audit log records sensitive actions.
