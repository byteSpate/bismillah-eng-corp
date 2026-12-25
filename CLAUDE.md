# CLAUDE.md: Bismillah Engineering Corporation

Two standalone apps in one repo ([ADR-0006](docs/adr/0006-two-standalone-apps.md)): **Inventory** (`inventory/`, showroom + store) and **Engineering** (`engineering/`: PO/challan/invoice/bill, assets, attendance, leave, payroll). Each has its own subdomain, client, server, database, users, roles and logins. They are fully separate ([ADR-0007](docs/adr/0007-fully-separate-apps-own-stock.md)): no API calls between them, no shared database, and each keeps its own stock.

## The docs are the source of truth. Follow them.

Before any task, read the docs that apply. **Do not work from memory or general habit when a doc covers the topic.**

| Read | When |
|---|---|
| [docs/ai-rules.md](docs/ai-rules.md) | **Always, first.** How to write code here (stack limits, module structure, TypeScript, naming, errors, tests, git) |
| [docs/plan.md](docs/plan.md) | Always: the current milestone (build order, no fixed dates). Build only what the current milestone needs. |
| [docs/getting-started.md](docs/getting-started.md) | Starting work: setup, M0 build order, the per-feature loop, which skill to use for what |
| [docs/adr/](docs/adr/README.md) | Before changing anything structural: the decisions that must not be undone without a new ADR. ADR-0006 sets the two-app shape; ADR-0007 makes them fully separate. |
| [docs/prd.md](docs/prd.md) | What a feature must do (requirement IDs `FR-*`, `SC-*`). §9 overrides the client PDF; §10 lists open questions (don't guess these, ask). |
| [docs/srs.md](docs/srs.md) | Requirement ID index: where each requirement is written, which milestone builds it, which test proves it |
| [docs/trd.md](docs/trd.md) | Stack, directory layout, calculation rules, security, and the **API contract** (endpoints, payloads, error codes) |
| [docs/architecture.md](docs/architecture.md) | Boundaries, where code goes, state management, jobs, deployment |
| [docs/deploy.md](docs/deploy.md) | Building a release, installing or upgrading it on a server, backup and restore, go-live checklist |
| [docs/uat/](docs/uat/README.md) | The client's trial scripts (Bangla, printable). A renamed label or a changed calculation must be changed there too |
| [handover/](handover/README.md) | The client's videos and user manuals (Bangla), and how to make them again after a screen changes |
| [docs/schema.md](docs/schema.md) | Every Mongoose model, field, index and integrity rule |
| [docs/app-flow.md](docs/app-flow.md) | User journeys, role permissions, edge cases |
| [docs/design-system.md](docs/design-system.md) | Any UI work: tokens, components, page patterns |

**If two docs disagree, or a doc is silent on something that matters, stop and ask. Don't pick one silently.**

## Non-negotiables (details in the docs)
- **Shape:** two standalone apps, each `shared/` + `server/` + `client/`. An app never imports from or calls the other: no shared code at runtime, no API between them. Copied files stay equal (`tools/check-shared-copies`, Inventory's copy is the original). No root `package.json`.
- **Stack:** pnpm (per project, no workspaces) · Express 5 · MongoDB + Mongoose · Zod · React 19 + Vite SPA · TanStack Query · Tailwind 4 + shadcn/ui. **No Turborepo, NestJS, Next.js, SQL/Prisma, class-validator, Redux or Framer Motion.** npm and yarn are not used.
- **Hosting is the client's choice; code must still run on shared Node hosting:** no native add-ons, no Redis/queues/in-process cron, no WebSockets, no headless Chrome.
- **API layering:** `routes → controller → service → model`. Every route uses `authenticate → authorize('<perm>') → validate(zodSchema)`.
- **Response shape:** `{ success: true, data, meta? }` / `{ success: false, error: { code, message, details?, requestId } }`.
- **Money is integer paisa and quantity is integer milli-units.** Convert only through `@shared/units`.
- **In each app, only its `StockService` changes its stock and only its `LedgerService` writes its ledger entries.** Multi-collection writes run in `withTx`.
- **Documents with stock or money effect are voided, never edited or deleted.**
- **Payroll and assets are Admin-only.** Never notify an employee about salary.
- **UI:** light and dark themes through tokens (no `dark:`), token colors only, no arbitrary Tailwind values, build from the client's `@ui`.
- **TypeScript strict, never `any`.**

## Keep the docs current
When a change adds or alters a field, index, endpoint, error code, permission, token, component or decision, **update the matching doc in the same commit**:

| Change | Doc |
|---|---|
| Field or index | schema.md |
| Endpoint or error code | trd.md |
| Token or component | design-system.md |
| Decision or scope | plan.md (new dated entry, newest first; never rewrite old entries) |
| Architectural decision (stack, boundaries, a rule in ai-rules or architecture) | New ADR in docs/adr/ + a plan.md entry linking it |
| New or dropped requirement | prd.md (next free ID; never renumber or reuse) + a row in srs.md |
| Test that proves a requirement | Its "Verified by" cell in srs.md; put the ID in the test name |

## Commands (once scaffolded, M0)
Run inside each project (`inventory/server`, `inventory/client`, `engineering/server`, `engineering/client`):
```bash
pnpm install
pnpm dev
pnpm build
pnpm typecheck && pnpm lint && pnpm test
pnpm lint:ds          # clients only
```
From the repo root: `node tools/check-shared-copies`, `node tools/release.mjs <app>`, `node tools/rehearse-release.mjs <app>` (needs Docker), `node tools/uat-pdf.mjs` (prints the trial scripts).

## Workflow
- Branches: `main` + long-lived `inventory` and `engineering`. Branch per feature from the app branch (`feat/<milestone>-<feature>`), PR back into it; the app branch merges into `main` at a green milestone gate. Keep all three green.
- Build each feature in this order: shared zod schema → model → service + tests → routes → UI → e2e.
- Don't commit or push unless asked. Never commit `.env` or secrets.
