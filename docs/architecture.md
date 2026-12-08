# Architecture

> **Status:** v3, 2026-12-08: two standalone apps, see [ADR-0006](adr/0006-two-standalone-apps.md). Covers structural boundaries, rendering strategy, where code goes (server vs client), state-management rules, background jobs and the deployment target.
> The stack, its reasoning and the directory layout are in [trd.md §1–3](trd.md#1-tech-stack-binding).

---

## 1. System overview

```
     Browser (counter PC / phone)                       Browser (office PC / phone)
            │ https://inventory.<domain>                        │ https://eng.<domain>
            ▼                                                   ▼
┌──────── Inventory app ─────────┐                ┌──────── Engineering app ────────┐
│ /      static SPA (client)     │                │ /      static SPA (client)      │
│ /api   Inventory server        │◀── HTTPS ──────│ /api   Engineering server       │
│        Express 5               │  service key   │        Express 5                │
│ /api/integration/v1 (servers)  │                │        inventory-client module  │
│ cron → node dist/cli.js <job>  │                │ cron → node dist/cli.js <job>   │
└───────────────┬────────────────┘                └────────────────┬────────────────┘
                ▼                                                  ▼
        MongoDB  bec_inventory                             MongoDB  bec_engineering
        (replica set)                                      (replica set; may be the same cluster)

https://<domain>   reserved for a possible e-commerce app (would use the integration API with its own key)
```

- **Same origin per app.** Each SPA and its API share a subdomain, so there is no CORS for users and cookies are `SameSite=Strict`, host-only. A login in one app is not a login in the other.
- **One server process type per app.** PDF and Excel are generated in-request; the documents are small.
- **Host is the client's choice:** a cPanel Node.js host or a VPS (Nginx + a process manager). The rules in [trd.md §5.1](trd.md#51-hosting-rules) keep both possible.

## 2. Structural boundaries

1. **Two apps, no shared runtime code.** Nothing in `engineering/` imports from `inventory/` or the reverse. Shared pieces are **copied** and kept equal by `tools/check-shared-copies` (Inventory's copy is the original).
2. **Each server talks only to its own database.** The only link between the apps is Inventory's integration API (`/api/integration/v1`), called only from Engineering's `inventory-client` module.
3. **Three layers in each server, one direction:** `routes → controller → service → model`. Controllers never touch models. Models contain schema only (no business logic in hooks, except timestamps).
4. **Features talk through services.** `sales.service` calls `stockService.issue()` and `ledgerService.post()`; it never imports `product.model` to change stock. In Engineering, `challan.service` calls `inventoryClient.issueStock()`.
5. **Single writers:**
   - **Inventory's `StockService`** is the only code in the system that changes stock (inserts the `stockMovements` row and updates the product counters). The integration API calls it too.
   - **Each app's `LedgerService`** is the only code that writes that app's `ledgerEntries`.
6. **Every multi-collection write inside an app is one transaction** (`withTx`). A service method that writes takes an optional `session` and passes it down. Writes that span both apps use the pending-state + idempotency-key pattern in [trd.md §5.10](trd.md#510-challan-stock-across-two-apps), never a cross-database transaction.
7. **In each app, `client/` never imports from `server/`.** Both import contracts (zod schemas, enums, permissions, calc) from that app's `shared/` (`@shared/*`).
8. **`shared/` is isomorphic:** no Node, DOM or Mongoose imports. Only `zod` and `date-fns`.
9. **`client/src/ui` (`@ui`) is presentation only:** no API calls, routes or business rules.

## 3. Rendering strategy

- **Client-side rendering only (SPA)** in both apps. There is no SSR and no server components. "Server" means an app's `server/`, "client" its `client/`.
- **Route-level code splitting:** each top-level area is a lazy route chunk. Login + shell load first. In Engineering, the Payroll and Assets chunks are never requested by non-Admin users.
- **Caching:** `/assets/*` (hashed) is `immutable, max-age=1y`. `index.html` is `no-cache`.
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
| Call to the other app (Engineering → Inventory only) | `engineering/server/src/modules/inventory-client/` |
| Integration endpoint (Inventory only) | `inventory/server/src/modules/integration/`, contract in `inventory/shared/integration/` |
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

Cron (cPanel or system) runs `node dist/cli.js <job>` in each app's server folder. Jobs are idempotent and log to that app's `APP_DATA_DIR/logs/jobs.log`.

| App | Job | When (Asia/Dhaka) | Does |
|---|---|---|---|
| Inventory | `stock:integrity` | daily 02:00 | Checks `product.stockQty == Σ movements`; notifies Admin on drift |
| Inventory | `keep-warm` | every 5 min, 08:00–21:00 | Pings `/api/health` so the first sale of the morning isn't a cold start (only needed on hosts that idle the process) |
| Engineering | `attendance:close-day` | daily 23:55 | Absent for workdays with no punch/leave; flags missing check-outs |
| Engineering | `leave:year-rollover` | 1 Jan 00:10 | New-year balances + carry-forward |
| Engineering | `challan:stock-retry` | every 5 min | Retries `PENDING_STOCK` and `PENDING_REVERSE` challans against Inventory |
| Engineering | `keep-warm` | every 5 min, 08:00–21:00 | As above |

## 7. Deployment target

The client chooses the host. Each app is deployed on its own.

| Piece | Inventory | Engineering |
|---|---|---|
| Domain | `inventory.<domain>` (name to confirm), SSL | `eng.<domain>` (name to confirm), SSL |
| Web | that subdomain's web root ← `inventory/client/dist/*` (+ `.htaccess` on cPanel) | ← `engineering/client/dist/*` |
| Server | Node 22 app at `/api`, startup `dist/server.js`, prod deps from its own `package.json` | same, its own folder |
| Database | `bec_inventory` (replica set) | `bec_engineering` (replica set) |
| Env vars | `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SMTP_*`, `APP_DATA_DIR`, `TZ=Asia/Dhaka`, `API_PREFIX` | the same names (own values) + `INVENTORY_API_URL`, `INVENTORY_SERVICE_KEY` |
| Files | own `APP_DATA_DIR/{uploads,logs}` | own |
| Backups | daily `mongodump` of its database (or the host's DB backups) + file backups, with a copy off the server | same |

`<domain>` itself is reserved for a possible e-commerce app; until then it can show a simple holding page.

**Release (per app, local script):** build `client` and `server` → upload the client dist and server dist + `package.json` → install prod deps on the server → restart that app's Node process → smoke test `/api/health` + login. On the first deploy of each app, check whether the web server passes the `/api` prefix to Express; `API_PREFIX` handles both cases.

**Local development:** MongoDB as a single-node replica set (`docker run mongo --replSet rs0` + `rs.initiate()`), since transactions need a replica set. Both databases live in it. Run each app's server and client on their own ports; Engineering's `INVENTORY_API_URL` points at the local Inventory server.

## 8. Security summary
Details are in [trd.md §5.5](trd.md#55-security).
- httpOnly cookies, rotating refresh tokens, and a `tokenVersion` kill switch, per app.
- Every route uses `authenticate` + `authorize` (or `authenticateService` + `authorize` on the integration API), and a test enforces this (default deny).
- Row scope (team/self) is enforced in services.
- Payroll and assets are Admin-only on both the server and the client of the Engineering app, and don't exist in the Inventory app.
- Service keys are hashed, scoped by permission and revocable.
- Uploads are stored outside the web root.
- An audit log records sensitive actions in each app.
