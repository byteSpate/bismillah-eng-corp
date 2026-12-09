---
status: active
last_reviewed: 2026-12-08
---

# ADR-0006: Two standalone apps (Inventory, Engineering), no monorepo; stock shared through an API

Status: Accepted; partly superseded by [ADR-0007](0007-fully-separate-apps-own-stock.md) (2026-12-09): no integration API and no shared stock count; Engineering keeps its own stock. The two-app shape, separate databases, logins and copied code still stand.
Date: 2026-12-08 · Full design: [specs/2026-12-08-standalone-apps-design.md](../superpowers/specs/2026-12-08-standalone-apps-design.md)
Supersedes: the Turborepo monorepo, single-app and "one login" parts of [ADR-0001](0001-express-and-vite-spa-on-cpanel.md), and the cPanel/Atlas hosting assumptions in ADR-0001, ADR-0002 and ADR-0005 (hosting is now the client's choice).

## Context

The client runs two businesses: a showroom and store, and an engineering firm. The product owner wants each to be its own app on its own subdomain, deployable on its own, and wants room for a third app (e-commerce) on the main domain later. The goods the engineering firm delivers still come from the showroom's store, so "one stock count" (`SC-1`, `SC-2`) must survive the split.

## Options

A. **Keep one app in a Turborepo monorepo** (ADR-0001). Simplest for shared stock, but one app and one deploy, against the owner's goal.

B. **Two apps sharing one database.** Easy stock sharing, but two codebases write the same collections: the single-writer rule (ADR-0004) breaks and neither app is really standalone.

C. **Two apps, two databases; Inventory owns stock and exposes a server-to-server API.** Engineering issues and reverses stock only through that API. Each app owns everything else it uses.

## Decision

We choose **C**:

- **Inventory app** (`inventory.<domain>`) and **Engineering app** (`eng.<domain>`), each with its **own client and own server**, same-origin per app (`/api` on its subdomain). The main domain is reserved for a possible e-commerce app; nothing is built for it.
- **No Turborepo, no workspaces.** One git repo holds `docs/` and four independent projects: `inventory/{shared,server,client}` and `engineering/{shared,server,client}`. Client and server of one app share code through that app's `shared/` folder (alias `@shared/*`). Code both apps need is copied from Inventory and checked by `tools/check-shared-copies` in CI.
- **Databases:** `bec_inventory` and `bec_engineering`. A server holds credentials only for its own.
- **Inventory owns products and stock.** Engineering calls `/api/integration/v1/*` with a service key. Challans use a pending state and an idempotency key, so a network error never issues stock twice or leaves stock issued without a challan.
- **Engineering holds HR and payroll.** Showroom staff and the Manager have a second account there for their own attendance and leave (and team approvals). No SSO in v1.
- **Each app owns its own** customers, suppliers, ledger, payments and expenses.
- **Hosting is the client's choice.** The apps must run on a cPanel Node.js host or a VPS, so the pure-JS and cron-job rules of ADR-0005 stay.

## Consequences

- Names in ADR-0001 to ADR-0005 such as `@bec/shared` and `@bec/ui` now mean each app's `@shared` folder and its `client/src/ui` kit (`@ui`).
- Some code exists twice (money units, error envelope, UI kit, auth). The copy check keeps the copies equal; a fix lands in Inventory first, then is copied.
- Each app has its own login, users, settings, audit log, counters and jobs.
- A challan has more states (`PENDING_STOCK`, `ISSUED`, `STOCK_REJECTED`, `PENDING_REVERSE`, `CANCELLED`, `VOIDED`) and a retry job.
- Inventory reports challan stock-outs as **transfers to Engineering at cost**, not showroom sales or COGS. Engineering uses the returned unit costs as the challan's cost of goods.
- PRD §10 Q4 (materials on a PO issued into stock) may add `POST /stock/receipts` to the v1 API later; this is additive.
- The e-commerce app, if it comes, gets its own service key and permissions on the same versioned API.
