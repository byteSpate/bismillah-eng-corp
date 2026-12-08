# Bismillah Engineering Corporation

One web app, one login, for a hardware showroom and store (**Part A, Inventory**) and a service engineering firm (**Part B**: PO, challan, invoice, bill, assets, attendance, leave, payroll). Both parts share one stock count. Built by Bytespate Limited.

**Status:** docs done, code not started. Next: milestone M0 (foundation).

## Start here

- [docs/getting-started.md](docs/getting-started.md): what to read, what to install, where to start, and which skill to use for what.
- [CLAUDE.md](CLAUDE.md): rules for AI agents working in this repo.

## Run locally

Not yet: the monorepo is scaffolded in M0. The planned commands are in [docs/getting-started.md §3](docs/getting-started.md#3-run-it-after-m0).

## Docs

| Doc | Answers |
|---|---|
| [prd.md](docs/prd.md) | What must the app do? (requirement IDs `FR-*`, `SC-*`) |
| [srs.md](docs/srs.md) | Where is each requirement written, built and tested? |
| [trd.md](docs/trd.md) | Stack, directory layout, NFRs, calculation and security rules, API contract |
| [architecture.md](docs/architecture.md) | Boundaries, where code goes, state, jobs, deployment |
| [adr/](docs/adr/README.md) | Why the big decisions were made, and what was rejected |
| [schema.md](docs/schema.md) | Every collection, field, index and integrity rule |
| [app-flow.md](docs/app-flow.md) | User journeys, role permissions, edge cases |
| [design-system.md](docs/design-system.md) | UI tokens, components, page patterns (dark only) |
| [ai-rules.md](docs/ai-rules.md) | How code is written here |
| [plan.md](docs/plan.md) | Milestones and dated decisions |

## Stack

TypeScript · Turborepo + pnpm · Express 5 · MongoDB + Mongoose · Zod · React 19 + Vite SPA · TanStack Query · Tailwind 4 + shadcn/ui · pdfkit · exceljs. Hosted on cPanel shared hosting with MongoDB Atlas. See [ADR-0001](docs/adr/0001-express-and-vite-spa-on-cpanel.md) and [ADR-0002](docs/adr/0002-mongodb-with-transactions.md).
