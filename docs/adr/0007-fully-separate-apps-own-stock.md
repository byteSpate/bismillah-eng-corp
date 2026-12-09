---
status: active
last_reviewed: 2026-12-09
---

# ADR-0007: The two apps are fully separate; no integration API, Engineering keeps its own stock

Status: Accepted
Date: 2026-12-09
Supersedes: the "Inventory owns stock and exposes a server-to-server API" parts of [ADR-0006](0006-two-standalone-apps.md): the integration API, service keys, the pending-stock challan states and retry job, the "Transfers to Engineering" report, and the single stock count shared by both apps. Also narrows [ADR-0004](0004-single-writers-and-void-not-edit.md): the single-writer rule now holds inside each app.

## Context

After the 2026-12-09 call with the client, the product owner confirmed that Inventory and Engineering are **two completely separate applications**: each has its own backend, its own database, its own users and roles, and its own subdomain. Users log in to each app with that app's own credentials. The owner also said Engineering **does not need any API connection to Inventory**.

ADR-0006 kept one stock count across both apps by having Engineering issue challan stock through Inventory's integration API. Without that API, challan goods need another home. It affects `FR-A7-04`, `FR-B1-03`, `FR-B1-04`, `FR-B1-09`, `SC-1` and `SC-2`.

## Options

A. **Keep the integration API** (ADR-0006). One stock count, but the apps depend on each other at runtime, against the owner's decision.

B. **Engineering keeps no stock; challans are paperwork only.** Least to build, but nobody can say what goods the firm holds, and challan cost of goods has no source.

C. **Engineering keeps its own products and stock count.** Goods come in on a stock receipt (from a supplier, from a PO issued, or bought from the showroom) and go out on a challan. Two independent stock counts; Engineering's stock module is a smaller copy of Inventory's.

## Decision

We choose **C** (the owner's choice):

- **No runtime link between the apps.** No API calls, no shared database, no sync of products, stock, parties or users. Each server holds credentials only for its own database.
- **Engineering owns its stock.** Its own `products`, `stockMovements`, opening stock, stock receipts, adjustments and its own `StockService`, the only writer of Engineering stock. A challan takes stock out inside the same transaction as the challan, like a showroom sale.
- **Goods moving between the businesses** are recorded by people in both apps: the showroom records a normal sale to Engineering (as a customer), and Engineering records a stock receipt (with the showroom as supplier). Nothing does this automatically.
- **Users and roles** stay per app, as in ADR-0006: Inventory has Admin, Manager and Showroom staff; Engineering has Admin, Manager and Employee. HR for all staff stays in Engineering, so showroom staff and the Manager also have an Engineering account.
- **Shared code is still copied** (units, calc, error envelope, UI kit, configs), and `tools/check-shared-copies` keeps the copies equal. Copying is build-time only, not a runtime link.
- **No root `package.json`.** The repo holds four independent pnpm projects and nothing at the root that installs or runs them.

## Consequences

- Removed: `/api/integration/v1`, `serviceKeys`, `stockIssues`, `CHALLAN_OUT`/`CHALLAN_REVERSAL` in Inventory, Engineering's `inventory-client` module, the `challan:stock-retry` job, the challan states `PENDING_STOCK`/`STOCK_REJECTED`/`PENDING_REVERSE`, the error codes `ALREADY_REVERSED`, `STOCK_NOT_CONFIRMED`, `UPSTREAM_UNAVAILABLE`, and the env vars `INVENTORY_API_URL`, `INVENTORY_SERVICE_KEY`.
- `FR-A7-04` and `FR-B1-09` are withdrawn. New `FR-B8-*` cover Engineering stock. `SC-1` and `SC-2` hold in each app separately.
- Engineering can be built and tested without a running Inventory server; there is no cross-app e2e test.
- There are two stock counts. If goods move from the showroom to the firm and someone records only one side, the counts differ; that is a business process, not something the software checks.
- The e-commerce app, if it comes, needs its own decision on how it gets stock; nothing is built for it now.
