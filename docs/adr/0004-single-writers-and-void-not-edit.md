---
status: active
last_reviewed: 2026-12-08
---

# ADR-0004: Only StockService writes stock, only LedgerService writes ledger entries, and documents are voided, never edited

Status: Accepted; scope updated by [ADR-0007](0007-fully-separate-apps-own-stock.md) (2026-12-09): each app has its own `StockService` and `LedgerService`, the only writers of that app's stock and ledger.
Date: 2026-12-03 · Recorded from: [architecture.md §2](../architecture.md#2-structural-boundaries), [trd.md §5.2](../trd.md#52-data-and-consistency)

## Context

About fifteen flows change stock: opening balance, purchase receipt, sale, exchange in and out, damage, supplier return, replacement, challan, adjustment and every void. Most of them also change a customer or supplier balance. If each feature updated `products.stockQty` or wrote ledger lines its own way, one forgotten step would make the counter disagree with the history, and nobody could say which was right.

The product promises are explicit: stock on screen equals the sum of movements (`SC-1`), stock never goes below zero (`SC-2`), and every balance can be rebuilt from its ledger lines (`SC-3`).

## Options

A. **Each feature service writes stock and ledger directly.** Fast to start; duplication and drift later.

B. **Mongoose middleware (hooks) on the documents.** Central, but hidden: hooks don't run on every query type, and they make transactions hard to follow.

C. **Two single-writer services, plus append-only history.** `StockService.issue()/receive()` inserts a `stockMovements` row and updates the product counters in the same transaction. `LedgerService.post()` is the only code that inserts `ledgerEntries`. Both collections are append-only.

## Decision

We choose **C**, with one more rule: **a document with stock or money effect is never edited or deleted after save.** It is voided (`status: 'VOIDED'`, with a reason, who and when), and voiding writes reversing movements and ledger entries through the same two services. Then it is re-entered.

## Consequences

- Feature services (sales, purchases, challans, …) call `stockService` and `ledgerService`; they never import `product.model` or `ledgerEntry.model` to change them.
- The nightly `stock:integrity` job checks `product.stockQty == Σ movements` and notifies Admin on any drift.
- The edit screens for these documents don't exist. The UI offers **Void** (with `ConfirmDialog` and a reason) instead, and it needs the `records.void` permission.
- Every void and its reason goes to `auditLogs`.
- Masters (products, customers, …) are still editable; they are deactivated, not deleted, once referenced.
