---
status: active
last_reviewed: 2026-12-08
---

# Architecture Decision Records

One file per decision that shapes the code and would be costly to reverse. Each one says what was decided, which options were rejected, and why, so nobody re-argues it from memory.

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-express-and-vite-spa-on-cpanel.md) | Express 5 API + Vite React SPA on cPanel shared hosting | Partly superseded by 0006 |
| [0002](0002-mongodb-with-transactions.md) | MongoDB + Mongoose on a replica set; transactions for multi-collection writes | Accepted (Atlas no longer assumed, see 0006) |
| [0003](0003-integer-money-and-quantity.md) | Money in integer paisa, quantity in integer milli-units | Accepted (`@bec/shared` now means each app's `@shared`, see 0006) |
| [0004](0004-single-writers-and-void-not-edit.md) | Single writers for stock and ledger; void, never edit | Accepted (single writers per app, see 0007) |
| [0005](0005-cpanel-runtime-limits.md) | Cron + CLI jobs, pure-JS dependencies, nothing important in memory | Accepted (hosting now the client's choice, see 0006) |
| [0006](0006-two-standalone-apps.md) | Two standalone apps, no monorepo; Inventory owns stock and exposes an API | Partly superseded by 0007 |
| [0007](0007-fully-separate-apps-own-stock.md) | The apps are fully separate: no integration API, Engineering keeps its own stock | Accepted |
| [0008](0008-vercel-for-the-trial.md) | Vercel hosts the trial: a second entry point, uploads in the database, jobs over HTTP | Accepted, for the trial only |

## When to write one

Write an ADR when a change would replace part of the stack, change a rule in [ai-rules.md](../ai-rules.md) or [architecture.md](../architecture.md), or pick between two real options that the docs don't settle. Smaller decisions go in a dated [plan.md](../plan.md) entry.

## Rules

- File name: `NNNN-short-slug.md`, next free number.
- Never delete or rewrite an accepted ADR. When a decision changes, write a new ADR and set the old one's status to `Superseded by ADR-NNNN`.
- Add a dated entry to [plan.md](../plan.md) that links the new ADR, and add a row to the table above.

## Template

```markdown
---
status: active
last_reviewed: YYYY-MM-DD
---

# ADR-NNNN: <decision in one line>

Status: Proposed | Accepted | Superseded by ADR-NNNN
Date: YYYY-MM-DD

## Context
What forces a decision now? Link the requirement IDs (FR-, NFR-, SC-) it serves.

## Options
A. <option> (pros / cons)
B. <option> (pros / cons)

## Decision
We choose <option> because <reason>.

## Consequences
What gets easier, what gets harder, what we must now do.
```
