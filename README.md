# Bismillah Engineering Corporation

Two standalone web apps for one company: **Inventory** for a hardware showroom and store, and **Engineering** for a service engineering firm (PO, challan, invoice, bill, assets, attendance, leave, payroll). Each has its own subdomain, client, server, database and logins. They share one stock count: Engineering takes stock through Inventory's integration API ([ADR-0006](docs/adr/0006-two-standalone-apps.md)). Built by Bytespate Limited.

**Status:** docs done, code not started. Next: milestone M0 (Inventory foundation).

## Start here

- [docs/getting-started.md](docs/getting-started.md): what to read, what to install, where to start, and which skill to use for what.
- [CLAUDE.md](CLAUDE.md): rules for AI agents working in this repo.

## Run locally

Not yet: the Inventory projects are scaffolded in M0, Engineering in M3. The planned commands are in [docs/getting-started.md §3](docs/getting-started.md#3-run-it-after-m0).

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

TypeScript · pnpm (one repo, no monorepo tooling) · Express 5 · MongoDB + Mongoose · Zod · React 19 + Vite SPA · TanStack Query · Tailwind 4 + shadcn/ui · pdfkit · exceljs. Hosting is the client's choice; the code keeps to shared-hosting limits so it runs on any Node host with a MongoDB replica set. See [ADR-0006](docs/adr/0006-two-standalone-apps.md), [ADR-0002](docs/adr/0002-mongodb-with-transactions.md) and [ADR-0005](docs/adr/0005-cpanel-runtime-limits.md).
