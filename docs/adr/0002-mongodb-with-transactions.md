---
status: active
last_reviewed: 2026-12-08
---

# ADR-0002: MongoDB + Mongoose on a replica set, with transactions for every multi-collection write

Status: Accepted; hosting updated by [ADR-0006](0006-two-standalone-apps.md) (2026-12-08): Atlas is no longer assumed, each app has its own database on a replica set the client's host provides.
Date: 2026-12-03 · Recorded from: [plan.md, 2026-12-03 (rev 2)](../plan.md)
Replaces: MySQL 8 / MariaDB + Prisma 7 in plan.md, 2026-12-03 (first entry), decision 2

## Context

The data is ledger-like: one sale changes stock, the product's counters, the customer ledger, a payment and a document counter at once. A half-written sale would break the two core promises, "one stock truth" and "money owed is always known" ([prd.md §2](../prd.md#2-core-objectives)).

The team's existing inventory app, the base for Part A ([prd.md §9](../prd.md#9-clarifications-that-override-the-client-pdf), item 7), already runs on MongoDB + Mongoose on this host, so its domain logic and patterns carry over.

## Options

A. **MySQL/MariaDB on the cPanel account + Prisma.** The first plan. Pros: relational, transactions built in, no external latency. Cons: the reference inventory code would have to be re-modelled; Prisma on shared hosting was unproven for the team.

B. **PostgreSQL.** Pros: the best relational fit. Cons: not offered on the target host, so it would need external hosting.

C. **MongoDB (Atlas) + Mongoose, replica set.** Pros: the team's proven setup; documents with line items (sale, purchase, challan) map to embedded arrays; Mongoose enforces schema and indexes in code. Cons: transactions need a replica set; Atlas adds network latency from the host; relational integrity is our job, not the database's.

## Decision

We choose **C**. Every write that touches more than one collection runs inside `withTx(async (session) => …)` (`session.withTransaction`, majority write concern, one retry on `TransientTransactionError`), and the `session` is passed to every query in it ([trd.md §5.2](../trd.md#52-data-and-consistency)).

## Consequences

- MongoDB must always run as a replica set: Atlas in production, a single-node `rs0` locally, and `mongodb-memory-server` in replica-set mode for tests. A standalone `mongod` will make transactions fail.
- Stock out uses a conditional update (`stockQty: { $gte: qty }`) inside the transaction, which is what makes the race test (`SC-2`, `NFR-9`) pass.
- Referential rules that SQL would enforce are enforced in services and listed in [schema.md §12](../schema.md#12-integrity-rules-enforced-in-services-and-covered-by-tests), each covered by a test.
- Every filtered field needs an index declared in the model and listed in schema.md.
- Production needs an Atlas tier with backups; the tier choice is still open in [plan.md](../plan.md).
