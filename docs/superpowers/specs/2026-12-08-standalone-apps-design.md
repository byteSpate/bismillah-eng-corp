---
status: active
last_reviewed: 2026-12-08
---

# Design: two standalone apps instead of one Turborepo monorepo

Replaces the "one web app, one login, one Turborepo" shape described in [prd.md §1](../../prd.md#1-what-this-is), [trd.md §1–3](../../trd.md#1-tech-stack-binding) and [ADR-0001](../../adr/0001-express-and-vite-spa-on-cpanel.md). Approved 2026-12-08 and recorded as [ADR-0006](../../adr/0006-two-standalone-apps.md); the other docs were updated to match.

> **Partly superseded on 2026-12-09 by [ADR-0007](../../adr/0007-fully-separate-apps-own-stock.md):** the integration API, service keys, pending-stock challans and the shared stock count below were dropped. Engineering keeps its own stock and the apps have no runtime link. Read this file as history for those parts.

## 1. Intent and why

The client's two businesses get **two separate apps, each on its own subdomain**: the **Inventory** app (showroom and store, PRD Part A) and the **Engineering** app (the firm, PRD Part B). A third app, an **e-commerce shop**, may come later on the main domain.

Why (decided by the product owner, 2026-12-08): each business should be its own product that can be deployed, run and later sold or changed on its own, and the e-commerce app must be able to join later without reworking the first two.

## 2. Decided by the product owner

| # | Decision |
|---|---|
| D1 | **No Turborepo monorepo.** Each app has its **own client and its own server**. |
| D2 | **Inventory** on its own subdomain, **Engineering** on its own subdomain, **e-commerce** (future, not certain) on the main domain. Leave room for it, build nothing for it now. |
| D3 | **Database stays MongoDB.** |
| D4 | **Hosting is not our decision.** The client chooses it. We build so the apps run on either a cPanel Node.js host or a VPS. |
| D5 | **Stock: the Inventory server owns products and stock.** The Engineering server reads products and issues/returns stock **only through a server-to-server API** on Inventory. One stock count, one writer, separate databases. |
| D6 | **HR lives in the Engineering app:** employees, attendance, leave, holidays, payroll. Showroom staff and the Manager also use the Engineering app for their own check-in and leave (and the Manager for team approvals). |
| D7 | **Each app owns its own parties.** Engineering keeps its own customers (mostly companies), suppliers/subcontractors, payments and ledger. Inventory keeps showroom customers and suppliers. A supplier used by both is entered in both. |
| D8 | **Each app has its own expenses.** Payroll's salary expense posts inside Engineering. If Admin wants showroom staff salaries in the showroom P&L, they record them by hand as an expense in Inventory. No money moves between the apps. |

## 3. Goals, non-goals, anti-goals

**Goals**
- Inventory and Engineering can each be built, tested, deployed and restarted without the other.
- "One stock truth" still holds: a challan in Engineering lowers the same stock count the showroom sells from (`SC-1`, `SC-2`).
- An e-commerce app can later read products and stock from Inventory through the same kind of API, without changes to Engineering.

**Non-goals (v1)**
- Single sign-on between the apps. Each app has its own users and login.
- A combined profit-and-loss across both businesses.
- Building any part of the e-commerce app, its API, or its customer accounts.

**Anti-goals (a failure even if it works)**
- Engineering writing to Inventory's database directly, or Inventory reading Engineering's. Each server talks only to its own database.
- A challan that lowers stock twice, or a stock issue with no challan behind it, after a network error.
- Payroll data reachable from the Inventory app in any way.

## 4. Shape

```
inventory.<domain>    Inventory client (static SPA) + Inventory server at /api      → MongoDB database "bec_inventory"
eng.<domain>          Engineering client (static SPA) + Engineering server at /api  → MongoDB database "bec_engineering"
<domain>              reserved for the future e-commerce app (today: a simple holding page)

Engineering server ──HTTPS, service key──▶ Inventory server /api/integration/v1/*
```

- **Same origin per app.** Each app's client and its API share one subdomain (`/api` is proxied to that app's server). No CORS for users; cookies stay `SameSite=Strict` and are host-only, so a login in one app is not a login in the other.
- **Two databases**, which can live on one MongoDB replica set or two. Neither server has credentials for the other's database.
- Subdomain names are placeholders; the client chooses them.

## 5. Repository layout

One git repository (this one) holds the docs and four **independent** projects. There are no workspace links, no Turborepo and no shared `node_modules`: each project has its own `package.json`, lockfile, build and deploy.

```
bismillah-eng-corp/
├─ docs/                       all docs, shared by both apps
├─ inventory/
│  ├─ shared/                  zod schemas, enums, permissions, units, calc, error codes (TS source, no package.json)
│  ├─ server/                  Express 5 API (own package.json)
│  └─ client/                  Vite + React SPA (own package.json)
├─ engineering/
│  ├─ shared/
│  ├─ server/
│  └─ client/
└─ tools/                      small scripts: shared-copy check, design-system lint
```

- **Client and server of one app share code through that app's `shared/` folder**, imported with a path alias (`@shared/*`). Vite bundles it into the client; the server is built with a bundler (tsup/esbuild) so the alias is resolved at build time and the deployed server is one `dist/` with no reference to `../shared`.
- **Code both apps need** (money/quantity `units`, the money parts of `calc`, the error envelope, the UI kit and design tokens) is **copied**, with Inventory's copy as the original. `tools/check-shared-copies` fails CI if the engineering copy of a listed file differs from the inventory one. This is the price of D1; it is kept to a short, named list of files.
- **The integration contract** (zod schemas for `/api/integration/v1/*`) lives in `inventory/shared/integration/` and is copied to `engineering/shared/integration/` under the same check.

## 6. What goes where

| Area | Inventory app | Engineering app |
|---|---|---|
| Products, categories, units, stock, stock movements, opening stock, adjustments | ✅ owner | reads through API |
| Showroom customers, suppliers, ledger, payments | ✅ | — |
| Purchases, goods receipts, sales, exchanges, refunds, damage, supplier returns | ✅ | — |
| Expenses, dashboard, reports, P&L | ✅ showroom's own | ✅ engineering's own, incl. salary expense from payroll |
| Engineering customers, suppliers/subcontractors, their ledger and payments | — | ✅ |
| PO received, challan, engineering invoice, PO issued, bill | — | ✅ (challan issues stock through the API) |
| Assets | — | ✅ |
| Employees, attendance, leave, holidays, payroll | — | ✅ |
| Users, settings, audit log, notifications, files, counters | ✅ own copy | ✅ own copy |

Roles per app:
- **Inventory:** Admin, Manager, Showroom staff (the PRD's matrix for Part A, unchanged).
- **Engineering:** Admin, Manager (team attendance/leave approvals), Employee. Showroom staff are Employees here. Payroll and assets stay Admin-only.

The single-writer rule ([ADR-0004](../../adr/0004-single-writers-and-void-not-edit.md)) holds **per app**: Inventory's `StockService` is the only writer of stock anywhere; each app has its own `LedgerService` for its own ledger.

## 7. The stock integration API (Inventory side)

Base: `https://inventory.<domain>/api/integration/v1`. Called only by other servers, never by a browser.

| Endpoint | Does |
|---|---|
| `GET /products?q=&ids=` | Search products / fetch by id: id, code, name, unit, `allowDecimals`, `stockQty`, active. No prices or cost. |
| `POST /stock/issues` | Issue stock for an external document. Body: `source` (`ENGINEERING_CHALLAN`), `sourceRef` (challan number), `sourceId`, `lines[{ productId, qty }]`. Header `Idempotency-Key` (required). All lines in one transaction through `StockService`; any short line → `409 INSUFFICIENT_STOCK` with the failing lines, nothing issued. Returns a stock issue id and, per line, the unit cost used. |
| `POST /stock/issues/by-key/:idempotencyKey/reverse` | Reverse a whole issue (challan voided or cancelled), found by the key Engineering sent, so it works even if Engineering never received the issue id. Idempotent; if no issue exists for the key, it records the key as reversed so a late `POST /stock/issues` with that key is refused (`409 ALREADY_REVERSED`). |

- **Auth:** header `X-Service-Key`, one key per calling app, stored hashed in Inventory, sent over HTTPS only. Keys map to permissions (`integration.products.read`, `integration.stock.issue`). The route-permission test covers these routes like any other.
- **Movements** written by these calls use movement types `CHALLAN_OUT` (and `CHALLAN_REVERSAL` on reverse) with `source`, `sourceRef`, `sourceId` and appear in the product's stock history in Inventory.
- **Versioned path** (`v1`) so the e-commerce app can be added later as a second key with its own permissions.

## 8. Challan flow across two databases

There is no transaction that spans both apps. The challan uses a pending state and an idempotent call:

1. Engineering validates the challan (ordered vs delivered, `OVER_DELIVERY`) and saves it as `PENDING_STOCK` in its own database.
2. It calls `POST /stock/issues` with `Idempotency-Key = challan _id`.
3. On success it saves the stock issue id and line costs on the challan and sets it `ISSUED`. On `409 INSUFFICIENT_STOCK` it marks the challan `STOCK_REJECTED` and shows the short lines; nothing was issued.
4. On a timeout or network error the challan stays `PENDING_STOCK`. The user sees "stock not confirmed yet". A retry (button, and a scheduled job) repeats the call with the same key; Inventory replays the stored result, so stock is never issued twice.
5. **Cancel or void.** A `PENDING_STOCK` challan can be cancelled, and an `ISSUED` one voided (with a reason). Either way the challan first moves to `PENDING_REVERSE` and Engineering calls `/stock/issues/by-key/<challan _id>/reverse`. On success the challan becomes `CANCELLED` or `VOIDED`. If Inventory is unreachable, it stays `PENDING_REVERSE` and the same retry job finishes it. A user never waits on Inventory being up.

A challan that isn't `ISSUED` can't be invoiced. Challan states: `PENDING_STOCK → ISSUED | STOCK_REJECTED`, `PENDING_STOCK | ISSUED → PENDING_REVERSE → CANCELLED | VOIDED`.

## 8a. Reporting across the split

- **In Inventory**, a `CHALLAN_OUT` movement is a **transfer out to Engineering at cost**. It lowers stock and stock value, but it is not showroom sales or showroom COGS. The stock report and stock history show it, and a "Transfers to Engineering" report lists it. Showroom P&L stays sales − COGS − expenses − damage.
- **In Engineering**, the unit costs returned by `/stock/issues` are the cost of goods on that challan. Engineering P&L = invoiced revenue − cost of challan goods − bills − its own expenses (salaries included).

## 8b. People in two apps

Accounts are entered by hand in each app; nothing syncs (no SSO in v1). A showroom staff member has a user in Inventory and an employee + user in Engineering. When someone leaves, Admin deactivates them in both. The Engineering employee form shows a reminder to do so.

## 8c. Open client question that can grow the API

PRD §10 Q4 (do materials on a PO issued enter store stock?) is still open. If the answer is **yes**, add `POST /stock/receipts` (+ reverse-by-key) to the `v1` API in M4, with the bill staying in Engineering's supplier ledger; this is additive and changes nothing above. If **no**, nothing is needed.

## 9. Constraints that still hold

Everything in [ai-rules.md](../../ai-rules.md) and ADR-0002 to ADR-0005 that isn't about the monorepo or a single app still applies: Express 5, MongoDB with transactions inside each app, integer money and quantity, single writers, void-not-edit, pure-JS dependencies and cron-driven jobs (so either kind of host works, D4), dark-only design system.

## 10. Left to the builder

- Exact bundler for the servers (tsup or plain esbuild).
- How `tools/check-shared-copies` lists its files.
- Service-key rotation mechanics.
- Retry schedule for `PENDING_STOCK` challans (a cron job every few minutes is enough).

## 11. Build order (replaces M0–M6 content, still without dates)

| # | Milestone |
|---|---|
| M0 | Inventory foundation: repo layout, `inventory/shared`, server skeleton, auth, users, settings, client shell, CI, shared-copy check |
| M1 | Inventory core (unchanged scope) |
| M2 | Selling (unchanged scope) |
| M3 | Engineering foundation (copy of the M0 pieces) + Inventory integration API + service keys |
| M4 | Engineering: parties, PO received → challan (via API) → invoice → payment; PO issued → bill; assets |
| M5 | HR + payroll in Engineering |
| M6 | Expenses, dashboards and reports in each app (incl. "Transfers to Engineering" in Inventory) |
| M7 | Stabilize both apps: e2e per app, cross-app challan e2e, role sweep |

**Docs first.** This design was approved on 2026-12-08: the docs that describe the old shape (prd, srs, trd, architecture, schema, app-flow, ai-rules, getting-started, README, CLAUDE.md, ADR-0001) were updated and ADR-0006 was written, before M0 starts.
