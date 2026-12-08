---
status: draft
last_reviewed: 2026-12-08
---

# Getting started

How a developer (or an AI agent) starts work on this repo: what to read, what to install, the order to build the foundation in, the loop for every feature after that, and which skill to use for which kind of work.

> `draft` because the repo has no code yet. Section 3 becomes real commands once M0 lands; update this file in the same PR.

## 1. Read first (about 1 hour)

1. [ai-rules.md](ai-rules.md): how code is written here. Binding.
2. [prd.md](prd.md) §1–6 and §9: what we build, what we don't, and what overrides the client PDF.
3. [adr/](adr/README.md): the five decisions you must not undo.
4. [architecture.md](architecture.md) §2 and §4: boundaries and where each kind of code goes.
5. [plan.md](plan.md): the milestone you are on and its test gate.
6. Then, only for the feature you are building: [schema.md](schema.md), the endpoints in [trd.md §6](trd.md#6-api), the journey in [app-flow.md](app-flow.md), and [design-system.md](design-system.md) for any UI.

Requirement IDs (`FR-A4-03`, `NFR-9`, `SC-2`) are listed in [srs.md](srs.md). Use them in test names and PR descriptions.

## 2. Install

| Tool | Version | Why |
|---|---|---|
| Node.js | 22 LTS | Same as the cPanel Node app ([trd.md §1](trd.md#1-tech-stack-binding)) |
| pnpm | via `corepack enable` | The only package manager. npm and yarn are not used. |
| Docker | any recent | Local MongoDB as a replica set |
| Git | any | |

Local MongoDB must be a **replica set**, because transactions need one ([ADR-0002](adr/0002-mongodb-with-transactions.md)):

```bash
docker run -d --name bec-mongo -p 27017:27017 mongo:8 --replSet rs0
docker exec bec-mongo mongosh --eval "rs.initiate()"
```

Connection string: `mongodb://localhost:27017/bec?replicaSet=rs0&directConnection=true`.

## 3. Run it (after M0)

```bash
pnpm install
cp apps/api/.env.example apps/api/.env   # fill in local values; never commit .env
pnpm --filter api seed                    # roles, admin user, settings, BD leave types
pnpm turbo run dev
pnpm turbo run typecheck lint test
pnpm lint:ds
```

API environment variables ([architecture.md §7](architecture.md#7-deployment-target)): `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SMTP_*`, `APP_DATA_DIR`, `TZ=Asia/Dhaka`, `API_PREFIX`. `.env.example` lists the names only.

*to confirm in M0:* the seed script name and the dev URLs.

## 4. Where to start: M0, Foundation

Build M0 in this order. Each step depends on the one before it, and each ends with its tests passing.

1. **Workspace.** `pnpm-workspace.yaml`, `turbo.json`, root `package.json`, and `packages/config` (`@bec/config`): strict `tsconfig` base (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`), ESLint, Prettier.
2. **`@bec/shared`, money first.** `units` (`toPaisa`, `fromPaisa`, `toMilli`, `fromMilli`) and `calc` with full unit tests, then `enums`, `PERMISSIONS` + role map, error codes. Everything else depends on these ([ADR-0003](adr/0003-integer-money-and-quantity.md)).
3. **`@bec/ui`.** `tokens.css`, the shadcn copies, the eight custom components, and the `lint:ds` script ([design-system.md](design-system.md)).
4. **API skeleton.** zod-validated config, `lib/db` (`connect`, `withTx`), `AppError` + global error handler, `requestId`, logger, `authenticate` / `authorize` / `validate` / `idempotency` middlewares, `counters`, `/api/health`, the PDF kit and Excel helper.
5. **Route-permission test.** The test that walks the router and fails any route without `authorize`. Add it now, while there are three routes, not later.
6. **Auth.** Login, refresh rotation, lockout, change and reset password, `tokenVersion`. Then users and settings. Then the seed script.
7. **Web shell.** Router, providers, `AuthProvider`, `AppShell` with role-based nav, the `can()` helper, and an empty page for every area.
8. **CI.** typecheck, lint, `lint:ds`, tests and the route-permission check on every push.

M0 is done when its test gate in [plan.md](plan.md) passes: login, lockout and refresh e2e green; the route-permission test runs in CI; every role sees its empty shell.

## 5. The loop for every feature

1. **Branch:** `feat/<milestone>-<feature>` (for example `feat/m1-purchases`).
2. **Design first, if needed.** If the feature touches stock, ledger, payments or payroll, or an open question in [prd.md §10](prd.md#10-open-questions-to-confirm-with-the-client), run the brainstorming skill first (see §6). Don't guess open questions; ask.
3. **Build in this order:** `@bec/shared` zod schema → Mongoose model → service + unit tests → routes + API e2e (happy path, 400, 401, 403 per role) → UI page → Playwright smoke where the plan asks for one.
4. **Keep the docs current in the same PR:** new field or index → [schema.md](schema.md); new endpoint or error code → [trd.md](trd.md); new token or component → [design-system.md](design-system.md); new decision → [plan.md](plan.md) entry, or a new ADR if it changes architecture; test that proves a requirement → its row in [srs.md](srs.md).
5. **Done** means the Definition of Done in [ai-rules.md §10](ai-rules.md#10-testing-and-done) holds.

## 6. Which skill for which work

Skills help you think and polish. They don't override the docs. If a skill suggests something a doc forbids (another library, a light theme, Framer Motion, a new color), the doc wins. To change the doc, write an ADR or a plan.md entry first.

| Work | Skill | How to use it here |
|---|---|---|
| Designing a backend feature before coding (service boundaries, transaction scope, edge cases, status derivation) | `superpowers:brainstorming` | Start from the PRD section, schema.md and trd.md for that feature. The output is a short design that fits the existing docs. It is not a new stack choice. |
| Turning that design into steps | `superpowers:writing-plans` | One plan per feature, in the build order of §5. |
| Writing services and calc code | `superpowers:test-driven-development` | Required for `calc`, StockService, LedgerService, leave and payroll. |
| Designing or reviewing a page | `impeccable` | This is an **Operate**-mode app: clarity and consistency over expression. If it asks for `DESIGN.md` or `PRODUCT.md`, point it at [design-system.md](design-system.md) and [prd.md](prd.md). Don't let it create a second design file; two sources will drift. Useful commands: `critique`, `audit`, `polish`, `clarify`, `harden`. |
| Interaction polish (hover and press states, focus, transitions, popover origin) | `emil-design-eng` | CSS transitions only (`transition-*`); no Framer Motion or GSAP. Respect `prefers-reduced-motion`. |
| Keeping docs current after a change | `docs-companion` | Run it on each PR that changes a field, endpoint, permission, token or decision. |

## 7. Ask before you start

These open questions in [prd.md §10](prd.md#10-open-questions-to-confirm-with-the-client) block specific milestones. They need a client answer before that milestone starts:

| Question | Blocks |
|---|---|
| Q5 thermal receipts, Q7 mobile-banking fees | M2 (selling) |
| Q4 PO issued → stock | M3 (engineering) |
| Q1 check-in approval, Q2 check-in restriction, Q3 payroll deductions, Q8 manager ↔ team | M4 (HR + payroll) |
| Q6 Bangla UI or PDFs | Any PDF work (M2 onward) |

The client inputs needed for seeds and tests are listed in [plan.md](plan.md): logo and company details, a sample product Excel, the leave policy and the employee list.
