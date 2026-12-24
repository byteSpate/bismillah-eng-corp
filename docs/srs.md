---
status: active
last_reviewed: 2026-12-09
---

# Software Requirements Specification (SRS): index

This file is an **index**, not a second copy of the requirements. The requirements are written once, in the docs listed below. This file gives every requirement a stable ID and shows where it is written, which milestone builds it, and which test proves it.

Read it when you need to answer: *"Which requirement does this code or test cover, and is every requirement covered?"*

## 1. Rules for IDs

- `FR-<section>-<nn>` is a functional requirement in [prd.md](prd.md) §4–5 (for example `FR-A4-03` is the third bullet of A4, Sales).
- `SC-<n>` is a product-level success criterion in [prd.md §8](prd.md#8-success-criteria-acceptance-at-the-product-level).
- `NFR-<n>` is a non-functional requirement in [trd.md §4](trd.md#4-non-functional-requirements).
- **IDs never change.** A new requirement takes the next free number in its section, even if it is written between two others. A dropped requirement keeps its line in the PRD, struck through and marked `withdrawn YYYY-MM-DD`; its ID is never reused.
- Cite IDs in test names (`it('FR-A4-03 blocks a sale when stock is short', …)`), PR descriptions and ADRs, so a search for the ID finds everything about it.
- When a test that proves a requirement lands, put its file path in the **Verified by** column in the same PR.

## 2. Where each SRS chapter lives

A classic SRS (IEEE 830 / ISO 29148) has the chapters on the left. In this project each one already has a home:

| SRS chapter | Written in |
|---|---|
| Purpose, scope, product overview | [prd.md §1–2](prd.md#1-what-this-is) |
| Users and roles | [prd.md §3](prd.md#3-target-audience-and-roles), permission matrix in [app-flow.md §2](app-flow.md#2-role-based-access-control) |
| Functional requirements | [prd.md §4–5](prd.md#4-scope-part-a-inventory) (`FR-*`), journeys and edge cases in [app-flow.md](app-flow.md) |
| Out of scope | [prd.md §6](prd.md#6-out-of-scope-v1) |
| External interfaces (API) | [trd.md §6](trd.md#6-api) |
| User interface | [design-system.md](design-system.md) |
| Data requirements | [schema.md](schema.md), integrity rules in [schema.md §12](schema.md#12-integrity-rules-enforced-in-services-and-covered-by-tests) |
| Non-functional requirements | [trd.md §4](trd.md#4-non-functional-requirements) (`NFR-*`) |
| Constraints (stack, hosting, security) | [trd.md §1–2, §5](trd.md#1-tech-stack-binding), [adr/](adr/README.md), [ai-rules.md](ai-rules.md) |
| Acceptance criteria | [prd.md §8](prd.md#8-success-criteria-acceptance-at-the-product-level) (`SC-*`), milestone test gates in [plan.md](plan.md) |
| Assumptions and open questions | [prd.md §10](prd.md#10-open-questions-to-confirm-with-the-client) |
| Glossary | [prd.md §11](prd.md#11-glossary) |

## 3. Requirement index

### 3.1 Non-functional

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [NFR-1](trd.md#4-non-functional-requirements) | Product search over 4,000 products, p95 < 300 ms | M1 | `server/test/product-import.e2e.test.ts` "NFR-1 / FR-A1-03 …" (single-run check, in-memory DB; measure p95 on the host at deploy) |
| [NFR-2](trd.md#4-non-functional-requirements) | List endpoints (≤ 50 rows), p95 < 400 ms | M1 | `server/test/m1-gate.test.ts` "NFR-2 …" (13 list endpoints × 20 runs over 4,000 products, in-memory DB; measure p95 on the host at deploy) |
| [NFR-3](trd.md#4-non-functional-requirements) | Create sale (≤ 30 lines) incl. stock, ledger and number, p95 < 1 s | M2 | `server/test/m2-gate.test.ts` "NFR-3 sale speed" (20 sales of 30 lines, in-memory DB; measured again on the host at deploy) |
| [NFR-4](trd.md#4-non-functional-requirements) | PDF documents < 1.5 s | M2 | `server/test/m2-gate.test.ts` "NFR-4 PDF speed" (8 documents, 5 runs each; measured again on the host at deploy) |
| [NFR-5](trd.md#4-non-functional-requirements) | Reports and Excel (≤ 20k rows) < 10 s, streamed | M6 | Engineering: `engineering/server/test/m6-gate.test.ts` (NFR-5: the expenses report and its Excel on 20,000 rows); Inventory: `inventory/server/test/m6-gate.test.ts` (NFR-5: the sales report and its Excel on 20,000 rows) |
| [NFR-6](trd.md#4-non-functional-requirements) | Cold start after idle < 4 s | Deploy | Rehearsed only: `tools/rehearse-release.mjs` (both apps, Linux in Docker). Still to check on the client's host |
| [NFR-7](trd.md#4-non-functional-requirements) | API memory < 300 MB RSS | Deploy | Rehearsed only: `tools/rehearse-release.mjs` (both apps). Still to check on the client's host |
| [NFR-8](trd.md#4-non-functional-requirements) | Initial web bundle < 250 KB gzip, feature routes lazy | M7 | Both apps: `tools/check-bundle.mjs` in CI after the client build |
| [NFR-9](trd.md#4-non-functional-requirements) | 2–5 counters at once, zero oversell (race test) | M2 | `server/test/sales.test.ts` "NFR-9 / FR-A4-03 …" (two sales of the last unit at once: exactly one succeeds, no drift); `server/test/m7-gate.test.ts` "SC-2 …" (five counters at once) |
| [NFR-10](trd.md#4-non-functional-requirements) | Chrome/Edge at 1366 px; Android Chrome ≥ 360 px | M7 | Both apps: `client/e2e/screens.spec.ts` (NFR-10, every page as every role, in Chromium at both widths) |

### 3.2 Functional

The milestone column follows the build order in [plan.md](plan.md) (M0–M2 Inventory, M3 Engineering foundation, M4 Engineering stock and paperwork, M5 HR + payroll, M6 reports in both apps, M7 stabilize). Section A is the Inventory app, section B the Engineering app. Where one PRD bullet spans two milestones, it is listed under the milestone that finishes it.

#### A1. Products and catalog

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-A1-01](prd.md#a1-products-and-catalog) | Product master: name, unique code, category, unit, buy / retail / wholesale price, minimum stock, active flag. | M1 | `server/test/catalog.e2e.test.ts` "FR-A1-01 …"; `client/e2e/catalog.spec.ts` |
| [FR-A1-02](prd.md#a1-products-and-catalog) | Quantities can be fractional, e.g. cable sold by the metre. | M1 | `server/test/catalog.e2e.test.ts` "FR-A1-02 …"; `client/e2e/catalog.spec.ts` |
| [FR-A1-03](prd.md#a1-products-and-catalog) | Searching and filtering ~4,000 products by name, code or category must feel instant (see trd.md for the targets). | M1 | `server/test/catalog.e2e.test.ts` "FR-A1-03 …"; `server/test/product-import.e2e.test.ts` "NFR-1 / FR-A1-03 …" |
| [FR-A1-04](prd.md#a1-products-and-catalog) | Products can be imported from and exported to Excel. | M1 | `server/test/product-import.e2e.test.ts` "FR-A1-04 …"; `client/e2e/catalog.spec.ts` |
| [FR-A1-05](prd.md#a1-products-and-catalog) | Categories and units are managed lists. | M1 | `server/test/catalog.e2e.test.ts` "FR-A1-05 …"; `client/e2e/catalog.spec.ts` |

#### A2. Opening balance (running business)

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-A2-01](prd.md#a2-opening-balance-running-business) | On day one, Admin enters the stock already on the shelf: quantity and unit cost per product. | M1 | `server/test/opening.test.ts` "FR-A2-01 …", `server/test/opening.e2e.test.ts` "FR-A2-01…03 …", `client/e2e/opening.spec.ts` "FR-A2-01 …" |
| [FR-A2-02](prd.md#a2-opening-balance-running-business) | Admin also enters opening dues: what each customer owes us and what we owe each supplier. | M1 | `server/test/parties.e2e.test.ts` "FR-A2-02 …" (entry, Admin only); `server/test/opening.test.ts` "FR-A2-02 / FR-A2-03 …" (posted on lock, changed after lock) |
| [FR-A2-03](prd.md#a2-opening-balance-running-business) | The opening balance can be edited while it is a draft. | M1 | `server/test/opening.test.ts` "FR-A2-03 …" (lock once, draft frozen, changes re-value and post `OPENING_ADJ` with a reason); `server/test/opening.e2e.test.ts` "FR-A2-01…03 …" |

#### A3. Suppliers and purchases

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-A3-01](prd.md#a3-suppliers-and-purchases) | A supplier has a name, phone, address and opening payable, and a ledger behind them. | M1 | `server/test/parties.e2e.test.ts` "FR-A3-01 …"; `client/e2e/parties.spec.ts` (ledger: with LedgerService) |
| [FR-A3-02](prd.md#a3-suppliers-and-purchases) | A purchase has many items, each with quantity, unit cost and discount. | M1 | `shared/calc.test.ts` "purchaseTotals (FR-A3-02)"; `server/test/purchases.test.ts` "FR-A3-02 …"; `server/test/purchases.e2e.test.ts` "FR-A3-02…04 …"; `client/e2e/purchases.spec.ts` "FR-A3-02 …" |
| [FR-A3-03](prd.md#a3-suppliers-and-purchases) | Purchase items can be received now or left pending and received later in parts; each receipt adds stock. | M1 | `server/test/purchases.test.ts` "FR-A3-03 …"; `server/test/purchases.e2e.test.ts`; `client/e2e/purchases.spec.ts` |
| [FR-A3-04](prd.md#a3-suppliers-and-purchases) | Payment status is derived from the amounts: Paid / Part-paid / Due. | M1 | `server/test/purchases.test.ts` "… FR-A3-04 …"; `server/test/payments.test.ts` "FR-A3-04 …" (later payments, opening payable, advances, void, race) and `payments.e2e.test.ts`; `client/e2e/purchases.spec.ts`, `client/e2e/payments.spec.ts` |
| [FR-A3-05](prd.md#a3-suppliers-and-purchases) | The supplier ledger shows purchases, payments, returns and credits, plus the running balance owed. | M1 | `server/test/ledger.e2e.test.ts` "FR-A4-08 / FR-A3-05 …"; `server/test/purchases.test.ts` "… FR-A3-05 …" and `purchases.e2e.test.ts` (purchase credit, payment made, void reversal); `server/test/payments.test.ts` "FR-A3-04 / FR-A3-05 …" (later payment, payment void); `server/test/m1-gate.test.ts` "SC-1 / FR-A3-05 …" (balance = ledger after a mixed run) |

#### A4. Sales and customers (retail and distributor)

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-A4-01](prd.md#a4-sales-and-customers-retail-and-distributor) | The business is both retailer and distributor. | M2 | `server/test/parties.e2e.test.ts` "FR-A4-01 …" (customer types); `client/e2e/parties.spec.ts` |
| [FR-A4-02](prd.md#a4-sales-and-customers-retail-and-distributor) | Sale price is filled from the customer type; a line price override is allowed and recorded. | M2 | `server/test/sales.test.ts` "FR-A4-01 / FR-A4-02 / …" (shop and wholesale tiers, override recorded) and the refusals test (Staff below cost) |
| [FR-A4-03](prd.md#a4-sales-and-customers-retail-and-distributor) | The system blocks a sale if stock is not enough for any line. | M2 | `server/test/sales.test.ts` "NFR-9 / FR-A4-03 …" and the refusals test; `sales.e2e.test.ts` (409 at `items.0.qty`); `client/e2e/sales.spec.ts` (a lost race keeps the cart) |
| [FR-A4-04](prd.md#a4-sales-and-customers-retail-and-distributor) | A sale can carry a discount, VAT and extra charges. | M2 | `server/test/sales.test.ts` "FR-A4-01 / … FR-A4-04 …"; `client/src/features/sales/cart.test.ts`; `client/e2e/sales.spec.ts` "… FR-A4-04 …" |
| [FR-A4-05](prd.md#a4-sales-and-customers-retail-and-distributor) | Payment can be full, part, or later (due), by cash, bank or mobile banking (bKash, Nagad, Rocket and others). | M2 | `server/test/sales.test.ts` "… FR-A4-05 …" (part-paid, receipt per method, walk-in must pay in full, credit limit); `sales.e2e.test.ts`; `client/e2e/sales.spec.ts` "… FR-A4-05 …" (change from cash) |
| [FR-A4-06](prd.md#a4-sales-and-customers-retail-and-distributor) | Later payments are recorded against the sale or the customer. | M2 | `customer-payments.test.ts`, `customer-payments.e2e.test.ts`, e2e `receipts.spec.ts` |
| [FR-A4-07](prd.md#a4-sales-and-customers-retail-and-distributor) | The sale invoice can be printed or downloaded as a PDF with the company name and logo. | M2 | `server/test/sales.e2e.test.ts` "FR-A4-01…07 …" (A4 PDF); the logo: `server/test/m7-gate.test.ts` "SC-5 …" |
| [FR-A4-08](prd.md#a4-sales-and-customers-retail-and-distributor) | Each customer has a ledger of sales, payments, exchanges, credits, refunds and the balance owed. | M2 | `server/test/ledger.e2e.test.ts` "FR-A4-08 / FR-A3-05 …", `client/e2e/stock-ledger.spec.ts` (ledger and statement; sales post to it in M2) |

#### A5. Return as exchange (and refund)

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-A5-01](prd.md#a5-return-as-exchange-and-refund) | A return is always made against an earlier sale, and you can't return more than was sold minus what was already returned. | M2 | `exchanges.test.ts` "FR-A5-01 …", `exchanges.e2e.test.ts` "FR-A5-01 …", e2e `exchange.spec.ts` "FR-A5-01 …" |
| [FR-A5-02](prd.md#a5-return-as-exchange-and-refund) | Good returned items go back to stock; faulty items go to Damage. | M2 | `exchanges.test.ts` "FR-A5-01 FR-A5-02 …", e2e `exchange.spec.ts` "FR-A5-04 FR-A5-05 …" (faulty → damage record) |
| [FR-A5-03](prd.md#a5-return-as-exchange-and-refund) | Exchange settles the difference: customer pays more (full/part/due) or gets customer credit. | M2 | `exchanges.test.ts` "FR-A5-01 … FR-A5-03 …" and "FR-A5-03 a walk-in …", `shared/calc.test.ts` "saleLineNets, returnValue and exchangeTotals (FR-A5-03 …)", client `exchange-draft.test.ts`, e2e `exchange.spec.ts` "FR-A5-01 FR-A5-02 FR-A5-03 …" |
| [FR-A5-04](prd.md#a5-return-as-exchange-and-refund) | Cash refund is possible but needs Admin approval. | M2 | `exchanges.test.ts` "… FR-A5-04 …", `exchanges.e2e.test.ts` "FR-A5-01 FR-A5-04 FR-A5-05 …", e2e `exchange.spec.ts` "FR-A5-04 FR-A5-05 …", e2e `notifications.spec.ts` "FR-A5-04 …" (Admin and the requester are told) |
| [FR-A5-05](prd.md#a5-return-as-exchange-and-refund) | Exchange slip prints. | M2 | `exchanges.e2e.test.ts` "… FR-A5-05 …", e2e `exchange.spec.ts` (slip and refund voucher PDFs) |

#### A6. Damage and supplier returns

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-A6-01](prd.md#a6-damage-and-supplier-returns) | Damage is recorded per product with a type (broken, defective, expired, lost, other), a quantity and a reason. | M2 | `damages.test.ts`, `damages.e2e.test.ts`, e2e `damage.spec.ts` |
| [FR-A6-02](prd.md#a6-damage-and-supplier-returns) | Damaged goods can be returned to the supplier. | M2 | `supplier-returns.test.ts`, `supplier-returns.e2e.test.ts`, e2e `supplier-return.spec.ts` |
| [FR-A6-03](prd.md#a6-damage-and-supplier-returns) | A damage report and a supplier return slip can be printed. | M2 | damage report: `damages.e2e.test.ts`, e2e `damage.spec.ts`; supplier return slip: `supplier-returns.e2e.test.ts`, e2e `supplier-return.spec.ts` |

#### A7. Stock control

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-A7-01](prd.md#a7-stock-control) | Live stock is shown for every product, with a low-stock warning below the minimum. | M1 | `server/test/catalog.e2e.test.ts` (`lowStock` filter); `client/e2e/low-stock.spec.ts` "FR-A7-01 …" |
| [FR-A7-02](prd.md#a7-stock-control) | Per-product stock history lists every movement, by type (no challan movements). *(changed 2026-12-09)* | M1 | `server/test/stock-ledger.test.ts` (StockService); `server/test/ledger.e2e.test.ts` "FR-A7-02 …"; `client/e2e/stock-ledger.spec.ts` |
| [FR-A7-03](prd.md#a7-stock-control) | After a physical count, Admin adjusts stock and must give a reason. | M1 | `server/test/stock-adjustments.test.ts`, `server/test/stock-adjustments.e2e.test.ts`, `client/e2e/stock-adjustment.spec.ts` |
| [FR-A7-04](prd.md#a7-stock-control) | ~~Stock API for other apps.~~ **Withdrawn 2026-12-09** (ADR-0007) | — | — |

#### A8. Expenses, dashboard and reports

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-A8-01](prd.md#a8-expenses-dashboard-and-reports) | Shop expenses by category; showroom salaries entered by hand (payroll is in Engineering). *(changed 2026-12-08)* | M6 | `inventory/server/test/expenses.e2e.test.ts` (FR-A8-01), `inventory/client/e2e/expenses.spec.ts` |
| [FR-A8-02](prd.md#a8-expenses-dashboard-and-reports) | The dashboard shows today's sales, today's purchases, customer dues, supplier dues, low-stock items and top products. | M6 | `inventory/server/test/dashboard.e2e.test.ts` (FR-A8-02), `inventory/client/e2e/dashboard.spec.ts` |
| [FR-A8-03](prd.md#a8-expenses-dashboard-and-reports) | Date-range reports (daily, sales, purchases, stock, dues, expenses, P&L and more) export to Excel and PDF. | M6 | `inventory/server/test/reports.e2e.test.ts` (FR-A8-03), `inventory/server/test/m6-gate.test.ts` (FR-A8-03), `inventory/client/e2e/reports.spec.ts` |

#### B1. PO received → challan → invoice → payment

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-B1-01](prd.md#b1-po-received--challan--invoice--payment) | Admin records a PO received (number, date, customer, lines, delivery date) and attaches the customer's PO file. | M4 | `engineering/server/test/customer-orders.e2e.test.ts` (FR-B1-01…03), `engineering/client/e2e/customer-order.spec.ts` (FR-B1-01) |
| [FR-B1-02](prd.md#b1-po-received--challan--invoice--payment) | A direct job without a PO follows the same challan and invoice steps. | M4 | `engineering/server/test/customer-orders.e2e.test.ts` (FR-B1-01…03); challan and invoice steps pending |
| [FR-B1-03](prd.md#b1-po-received--challan--invoice--payment) | PO lines are goods (Engineering's own product) or service (free text). *(changed 2026-12-09)* | M4 | `engineering/server/test/customer-orders.e2e.test.ts` (FR-B1-01…03) |
| [FR-B1-04](prd.md#b1-po-received--challan--invoice--payment) | One PO has many challans; challan goods leave Engineering's own stock (blocked if short; void restores); ordered / delivered / remaining per line. *(changed 2026-12-09)* | M4 | `engineering/server/test/challans.e2e.test.ts` (FR-B1-04), `engineering/client/e2e/challan.spec.ts` (FR-B1-04) |
| [FR-B1-05](prd.md#b1-po-received--challan--invoice--payment) | Invoice built from one or more challans and/or service lines, with VAT (no income tax or AIT). | M4 | `engineering/server/test/eng-invoices.e2e.test.ts` (FR-B1-05), `engineering/client/e2e/eng-invoice.spec.ts` (FR-B1-05) |
| [FR-B1-06](prd.md#b1-po-received--challan--invoice--payment) | Engineering payments are full or part, with method and date; the amount owed updates. | M4 | `engineering/server/test/payments.e2e.test.ts` (FR-B1-06); `engineering/client/e2e/payment.spec.ts` |
| [FR-B1-07](prd.md#b1-po-received--challan--invoice--payment) | PO states: Received → Partly delivered → Delivered → Invoiced → Paid. | M4 | `engineering/server/test/order-state.test.ts` (FR-B1-07); delivery states through challans in `challans.e2e.test.ts` (FR-B1-04); Invoiced in `eng-invoices.e2e.test.ts` (FR-B1-05); Paid in `payments.e2e.test.ts` (FR-B1-06) and `e2e/payment.spec.ts` |
| [FR-B1-08](prd.md#b1-po-received--challan--invoice--payment) | The PO summary, challan and invoice print or download as PDFs with name and logo. | M4 | `customer-orders.e2e.test.ts` (PO summary), `challans.e2e.test.ts` (challan), `eng-invoices.e2e.test.ts` (invoice) |
| [FR-B1-09](prd.md#b1-po-received--challan--invoice--payment) | ~~Challan waits as "stock not confirmed" if Inventory is unreachable.~~ **Withdrawn 2026-12-09** (ADR-0007) | — | — |

#### B2. PO issued → supplier bill → payment

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-B2-01](prd.md#b2-po-issued--supplier-bill--payment) | The firm creates POs issued to its own suppliers and subcontractors. | M4 | `engineering/server/test/purchasing.e2e.test.ts` (FR-B2-01), `engineering/client/e2e/purchasing.spec.ts` (FR-B2-01) |
| [FR-B2-02](prd.md#b2-po-issued--supplier-bill--payment) | A supplier bill records what we must pay. | M4 | `purchasing.e2e.test.ts` (FR-B2-02), `engineering/client/e2e/purchasing.spec.ts` (FR-B2-02) |
| [FR-B2-03](prd.md#b2-po-issued--supplier-bill--payment) | Bills paid in full or part, in the Engineering app's own supplier ledger. *(changed 2026-12-08)* | M4 | `purchasing.e2e.test.ts` (bill on the supplier ledger); paying bills in `payments.e2e.test.ts` (FR-B2-03) and `e2e/payment.spec.ts` |
| [FR-B2-04](prd.md#b2-po-issued--supplier-bill--payment) | The PO issued and the bill print as PDFs. | M4 | `purchasing.e2e.test.ts` (PO and bill PDFs) |

#### B3. Assets (simple register, Admin only)

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-B3-01](prd.md#b3-assets-simple-register-admin-only) | One list that answers two questions: what do we own, and who has it now? | M4 | `engineering/server/test/assets.e2e.test.ts` (FR-B3-01); `engineering/client/e2e/asset.spec.ts` |
| [FR-B3-02](prd.md#b3-assets-simple-register-admin-only) | Asset fields: name, type, tag, serial, status, current holder and since when, notes. | M4 | `engineering/server/test/assets.e2e.test.ts` (FR-B3-02); `engineering/client/e2e/asset.spec.ts` |
| [FR-B3-03](prd.md#b3-assets-simple-register-admin-only) | Not stored, by client request: purchase date, purchase price, shop or supplier. | M4 | `engineering/server/test/assets.e2e.test.ts` (FR-B3-03) |
| [FR-B3-04](prd.md#b3-assets-simple-register-admin-only) | The flow: Admin adds the item, assigns a holder with a date, and taps Return when it comes back. | M4 | `engineering/server/test/assets.e2e.test.ts` (FR-B3-04); `engineering/client/e2e/asset.spec.ts` |
| [FR-B3-05](prd.md#b3-assets-simple-register-admin-only) | Search, filter, Excel import and export. | M4 | `engineering/server/test/assets.e2e.test.ts` (FR-B3-05) |
| [FR-B3-06](prd.md#b3-assets-simple-register-admin-only) | Employees cannot request assets and don't see this part. | M4 | `engineering/server/test/assets.e2e.test.ts` (FR-B3-06) |

#### B4. Attendance (two sources, self check-in first)

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-B4-01](prd.md#b4-attendance-two-sources-self-check-in-first) | Primary, built now: self check-in/out. | M5 | `engineering/server/test/attendance.e2e.test.ts` (FR-B4-01) and `engineering/client/e2e/attendance.spec.ts` |
| [FR-B4-02](prd.md#b4-attendance-two-sources-self-check-in-first) | Secondary, designed now and built later: attendance machine. | M5 | Reserved routes (501): `engineering/server/test/attendance.e2e.test.ts` (FR-B4-02); the integration is later |
| [FR-B4-03](prd.md#b4-attendance-two-sources-self-check-in-first) | Each day is marked Present, Late, Absent or On leave (plus Holiday or Weekend). | M5 | `engineering/server/test/hr-setup.e2e.test.ts` and `engineering/client/e2e/hr-setup.spec.ts` (rules, holidays); `engineering/server/test/attendance.e2e.test.ts` (FR-B4-03: Late, Absent, Weekend, Holiday); On leave comes with leave |
| [FR-B4-04](prd.md#b4-attendance-two-sources-self-check-in-first) | Staff cannot change their own times. | M5 | `engineering/server/test/attendance.e2e.test.ts` (FR-B4-04, and the 403s in FR-B4-01) and `engineering/client/e2e/attendance.spec.ts` |
| [FR-B4-05](prd.md#b4-attendance-two-sources-self-check-in-first) | The daily list shows everyone to Admin and the team to a Manager. | M5 | `engineering/server/test/attendance.e2e.test.ts` (FR-B4-05 daily list, approvals, month report and export) and `engineering/client/e2e/attendance.spec.ts` |
| [FR-B4-06](prd.md#b4-attendance-two-sources-self-check-in-first) | HR for all staff (showroom included) lives in the Engineering app. *(added 2026-12-08)* | M5 | — |

#### B5. Leave (same behaviour as our HRMS)

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-B5-01](prd.md#b5-leave-same-behaviour-as-our-hrms) | Admin sets leave types and yearly days per the Bangladesh Labour Act; HRMS leave rules are reused. | M5 | `engineering/server/test/leave.e2e.test.ts` (FR-B5-01) |
| [FR-B5-02](prd.md#b5-leave-same-behaviour-as-our-hrms) | An employee picks a type and dates and sends the request. | M5 | `engineering/server/test/leave.e2e.test.ts` (FR-B5-02), `engineering/client/e2e/leave.spec.ts`, `engineering/client/e2e/notifications.spec.ts` (Manager is told; Admin when there is no manager) |
| [FR-B5-03](prd.md#b5-leave-same-behaviour-as-our-hrms) | On approval, the balance updates and attendance for those days shows Leave. | M5 | `engineering/server/test/leave.e2e.test.ts` (FR-B5-03), `engineering/client/e2e/leave.spec.ts`, `engineering/client/e2e/notifications.spec.ts` (the employee is told) |
| [FR-B5-04](prd.md#b5-leave-same-behaviour-as-our-hrms) | Admin sees all leave in a calendar and has a month report. | M5 | `engineering/server/test/leave.e2e.test.ts` (FR-B5-04), `engineering/client/e2e/leave.spec.ts`; the month report is the attendance month report's On leave column (`attendance.e2e.test.ts`) |

#### B6. Payroll (Admin only, invisible to everyone else)

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-B6-01](prd.md#b6-payroll-admin-only-invisible-to-everyone-else) | Only Admin can see or touch salary. | M5 | `engineering/server/test/payroll.e2e.test.ts` (FR-B6-01: 403 sweep, no notifications), `engineering/server/test/m5-gate.test.ts` (no notification mentions pay; SC-4 sweep), `engineering/client/e2e/payroll.spec.ts` |
| [FR-B6-02](prd.md#b6-payroll-admin-only-invisible-to-everyone-else) | Admin sets each person's salary: basic, allowances and deductions. | M5 | `engineering/server/test/payroll.e2e.test.ts` (FR-B6-02), `engineering/client/e2e/payroll.spec.ts` |
| [FR-B6-03](prd.md#b6-payroll-admin-only-invisible-to-everyone-else) | Monthly payroll run: open month → generate → check → approve → mark Paid → print pay sheet and slips. | M5 | `engineering/server/test/payroll.e2e.test.ts` (FR-B6-03), `engineering/server/test/m5-gate.test.ts` (a month from attendance and leave; totals add up), `engineering/client/e2e/payroll.spec.ts` |
| [FR-B6-04](prd.md#b6-payroll-admin-only-invisible-to-everyone-else) | Admin views past months; paid salaries post as a salary expense in Engineering. | M5 | `engineering/server/test/payroll.e2e.test.ts` (FR-B6-04), `engineering/client/e2e/payroll.spec.ts` |

#### B7. Parties, payments, expenses and reports (Engineering app)

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-B7-01](prd.md#b7-parties-payments-expenses-and-reports-engineering-app) | The Engineering app keeps its own customers (mostly companies) and suppliers/subcontractors, each with a ledger. *(added 2026-12-08)* | M4 | `engineering/server/test/parties.e2e.test.ts`, `ledger.e2e.test.ts`, `ledger.test.ts` "FR-B7-01 …"; `engineering/client/e2e/parties.spec.ts` |
| [FR-B7-02](prd.md#b7-parties-payments-expenses-and-reports-engineering-app) | Payments in (against engineering invoices) and out (against bills) are recorded in the Engineering app, with money receipts and … *(added 2026-12-08)* | M4 | `engineering/server/test/payments.e2e.test.ts` (FR-B7-02 Admin only, PDFs); `engineering/client/e2e/payment.spec.ts` |
| [FR-B7-03](prd.md#b7-parties-payments-expenses-and-reports-engineering-app) | Engineering expenses, dashboard and reports (receivables, payables, challan cost, P&L) with Excel/PDF. *(added 2026-12-08)* | M6 | Expenses: `engineering/server/test/expenses.e2e.test.ts` (FR-B7-03), `engineering/client/e2e/expenses.spec.ts`; dashboard: `engineering/server/test/dashboard.e2e.test.ts` (FR-B7-03), `engineering/client/e2e/dashboard.spec.ts`; reports: `engineering/server/test/reports.e2e.test.ts` (FR-B7-03), `engineering/client/e2e/reports.spec.ts`; the M6 gate reconciliation `engineering/server/test/m6-gate.test.ts` |

#### B8. Engineering stock

| ID | Requirement (summary) | Milestone | Verified by |
|---|---|---|---|
| [FR-B8-01](prd.md#b8-engineering-stock-added-2026-12-09) | Engineering keeps its own product list and its own stock count. *(added 2026-12-09)* | M4 | `engineering/server/test/catalog.e2e.test.ts`, `product-import.e2e.test.ts` "FR-B8-01 …"; `engineering/client/e2e/catalog.spec.ts` "FR-B8-01 …" |
| [FR-B8-02](prd.md#b8-engineering-stock-added-2026-12-09) | Engineering opening stock and opening dues: draft, lock, changes with reason. *(added 2026-12-09)* | M4 | Stock: `engineering/server/test/opening.test.ts`, `opening.e2e.test.ts` "FR-B8-02 …"; `engineering/client/e2e/opening.spec.ts`. Opening dues: `engineering/server/test/opening.test.ts` "FR-B8-02: lock posts stock and dues …", "… an opening due changes only through a change with a reason" |
| [FR-B8-03](prd.md#b8-engineering-stock-added-2026-12-09) | Stock receipt adds stock (qty, unit cost), linked to a PO issued or standalone. *(added 2026-12-09)* | M4 | Standalone: `engineering/server/test/stock-receipts.e2e.test.ts` "FR-B8-03 …"; `engineering/client/e2e/stock-receipt.spec.ts`. From a PO issued: — (with purchasing) |
| [FR-B8-04](prd.md#b8-engineering-stock-added-2026-12-09) | Live stock, low-stock warning, stock history, Admin adjustment with reason. *(added 2026-12-09)* | M4 | `engineering/server/test/stock.test.ts` "FR-B8-04 …", `stock-adjustments.test.ts`, `stock-adjustments.e2e.test.ts`; `engineering/client/e2e/stock-adjustment.spec.ts` |
| [FR-B8-05](prd.md#b8-engineering-stock-added-2026-12-09) | Stock report (qty and value) with Excel/PDF. *(added 2026-12-09)* | M6 | `engineering/server/test/reports.e2e.test.ts` (FR-B8-05 stock and exports), `engineering/client/e2e/reports.spec.ts`, `engineering/server/test/m6-gate.test.ts` |

### 3.3 Success criteria

| ID | Criterion (summary) | Checked in | Verified by |
|---|---|---|---|
| [SC-1](prd.md#8-success-criteria-acceptance-at-the-product-level) | In each app, stock on screen equals the sum of the product's movements, for every product, always. *(changed 2026-12-09)* | M7 | `server/test/stock-ledger.test.ts` "SC-1 …" (the `stock:integrity` job finds drift and notifies Admin); `server/test/m1-gate.test.ts` "SC-1 / FR-A3-05 …" (no drift after every M1 document); `server/test/m7-gate.test.ts` "SC-1 and SC-3 …" (160 mixed steps, checked every 20); Engineering: `engineering/server/test/m4-gate.test.ts` "SC-1 …" (no drift after every M4 document), `engineering/server/test/m7-gate.test.ts` "SC-1 and SC-3 …" (160 mixed steps, checked every 20) |
| [SC-2](prd.md#8-success-criteria-acceptance-at-the-product-level) | No sale (Inventory) or challan (Engineering) can push that app's stock below zero, even under a same-second race. *(changed 2026-12-09)* | M7 | Engineering challans: `engineering/server/test/challans.e2e.test.ts` (SC-2), `engineering/server/test/m7-gate.test.ts` "SC-2 …" (five jobs delivering at once; a challan against the void of the receipt that brought the last piece); Inventory: `server/test/m7-gate.test.ts` "SC-2 …" (five counters at once; a sale, a damage report and an exchange for the same last piece) |
| [SC-3](prd.md#8-success-criteria-acceptance-at-the-product-level) | Every customer and supplier balance can be reproduced from their ledger lines. | M7 | `server/test/stock-ledger.test.ts` "SC-3 …" (cached balance = Σ ledger); `server/test/m7-gate.test.ts` "SC-1 and SC-3 …" (balances = ledger through 160 mixed steps, and the statements end on them); Engineering: `engineering/server/test/m4-gate.test.ts` (customer and supplier balance = ledger after the mixed run), `engineering/server/test/m7-gate.test.ts` "SC-1 and SC-3 …" (balances = ledger through 160 mixed steps, and the statements end on them) |
| [SC-4](prd.md#8-success-criteria-acceptance-at-the-product-level) | A Showroom staff or Employee login cannot reach any payroll or asset data, whether through the UI or by calling the API directly. | M7 | Assets: `engineering/server/test/assets.e2e.test.ts` (FR-B3-06 SC-4) and `engineering/server/test/m4-gate.test.ts` "SC-4 …" (403 on every Engineering business area); payroll: `engineering/server/test/payroll.e2e.test.ts` (FR-B6-01) and `engineering/server/test/m5-gate.test.ts` "SC-4 …" (403 on every payroll and HR-admin route, no pay in what Manager and Employee read), `engineering/client/e2e/payroll.spec.ts` (no Payroll in an Employee's menu or page); every route as every role: `engineering/server/test/m7-gate.test.ts` "M7 role sweep"; every page as every role: `engineering/client/e2e/screens.spec.ts` |
| [SC-5](prd.md#8-success-criteria-acceptance-at-the-product-level) | All listed documents print as A4 PDFs with logo. | M7 | Inventory: `server/test/m7-gate.test.ts` "SC-5 …" (every PDF route and report: A4 on every page, logo in the file), `server/test/settings.e2e.test.ts` "company logo (SC-5, FR-A4-07)", `client/e2e/shell.spec.ts` "SC-5 …" (upload); Engineering: `engineering/server/test/m7-gate.test.ts` "SC-5 …" (every PDF route and report: A4 on every page, logo in the file), `engineering/server/test/settings.e2e.test.ts` "company logo (SC-5)", `engineering/client/e2e/shell.spec.ts` "SC-5 …" (upload) |
| [SC-6](prd.md#8-success-criteria-acceptance-at-the-product-level) | Each app runs within the NFR limits on the client's host and deploys and restarts on its own. | M7 | — |
