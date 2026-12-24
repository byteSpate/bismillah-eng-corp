---
status: draft
last_reviewed: 2026-12-09
---

# Getting started

How a developer (or an AI agent) starts work on this repo: what to read, what to install, the order to build the foundation in, the loop for every feature after that, and which skill to use for which kind of work.

> `draft` because the repo has no code yet. Section 3 becomes real commands once M0 lands; update this file in the same PR.

## 1. Read first (about 1 hour)

1. [ai-rules.md](ai-rules.md): how code is written here. Binding.
2. [prd.md](prd.md) §1–6 and §9: what we build, what we don't, and what overrides the client PDF.
3. [adr/](adr/README.md): the decisions you must not undo. Start with [ADR-0006](adr/0006-two-standalone-apps.md): this repo holds **two standalone apps**, Inventory and Engineering, each with its own client, server and database.
4. [architecture.md](architecture.md) §2 and §4: boundaries and where each kind of code goes.
5. [plan.md](plan.md): the milestone you are on and its test gate.
6. Then, only for the feature you are building: [schema.md](schema.md), the endpoints in [trd.md §6](trd.md#6-api), the journey in [app-flow.md](app-flow.md), and [design-system.md](design-system.md) for any UI.

Requirement IDs (`FR-A4-03`, `NFR-9`, `SC-2`) are listed in [srs.md](srs.md). Use them in test names and PR descriptions.

## 2. Install

| Tool | Version | Why |
|---|---|---|
| Node.js | 22 LTS | The production runtime ([trd.md §1](trd.md#1-tech-stack-binding)) |
| pnpm | via `corepack enable` | The only package manager. npm and yarn are not used. |
| Docker | any recent | Local MongoDB as a replica set |
| Git | any | |

Local MongoDB must be a **replica set**, because transactions need one ([ADR-0002](adr/0002-mongodb-with-transactions.md)):

```bash
docker run -d --name bec-mongo -p 27017:27017 mongo:8 --replSet rs0
docker exec bec-mongo mongosh --eval "rs.initiate()"
```

Connection strings: `mongodb://localhost:27017/bec_inventory?replicaSet=rs0&directConnection=true` for Inventory and `…/bec_engineering?…` for Engineering. Both databases live in the one local replica set.

To put an app on a server, see [deploy.md](deploy.md).

## 3. Run it (after M0)

There is no root workspace and no root `package.json`. Each `server/` and `client/` is its own pnpm project ([ai-rules.md §3](ai-rules.md#3-repository-rules)). For Inventory:

```bash
cd inventory/server
pnpm install
cp .env.example .env    # fill in local values (secrets ≥ 32 chars); never commit .env
pnpm seed               # indexes, default settings, first Admin from SEED_ADMIN_* (safe to rerun)
pnpm dev                # API on http://localhost:4100/api (pnpm dev and pnpm seed load .env if present)

cd ../client
pnpm install
pnpm dev                # http://localhost:5173, proxies /api to :4100 (VITE_API_TARGET to change it)
```

Log in with `SEED_ADMIN_PHONE` and `SEED_ADMIN_PASSWORD`; the app then asks for a new password.

Engineering works the same way from `engineering/server` and `engineering/client`, on its own ports so both apps can run at once: API on `:4200`, client on `:5174` (from M5 its seed also adds the Bangladesh leave types). It doesn't need the Inventory server running; the apps never call each other.

Checks, inside each project: `pnpm typecheck`, `pnpm lint`, `pnpm test`; in each client also `pnpm lint:ds`. From the repo root: `node tools/check-shared-copies`. The server's `pnpm lint` and `pnpm test` also cover `../shared`.

UI smoke (Playwright). It starts its own server, client and in-memory database, so nothing needs to be running. The same in `engineering/client`:

```bash
cd inventory/client
pnpm exec playwright install chromium     # once
pnpm test:e2e
```

In Engineering (until its M7 PR) start both dev servers first, and pass an Admin whose password is already changed: `E2E_LOGIN=… E2E_PASSWORD=… pnpm test:e2e`.

Server environment variables ([architecture.md §7](architecture.md#7-deployment-target)): `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `APP_DATA_DIR`, `TZ=Asia/Dhaka`, `API_PREFIX`, `TRUST_PROXY`, `LOG_LEVEL`, `KEEP_WARM_URL` (keep-warm job) and `SEED_ADMIN_*` (first seed), the same names in both apps with their own values. `.env.example` lists the names only.

## 4. Where to start: M0, Inventory foundation

M0 builds Inventory's foundation only. Engineering's foundation (M3) repeats these steps by copying what M0 produced; it doesn't depend on Inventory, so it can start as soon as M0 is done. Build M0 in this order. Each step depends on the one before it, and each ends with its tests passing.

1. **Repo skeleton.** `inventory/{shared,server,client}`, `tools/`, a root `.gitignore` and `.editorconfig`. In `server/` and `client/`: `package.json`, strict `tsconfig` extending the app's `tsconfig.base.json` (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`) with the `@shared/*` path alias, ESLint, Prettier. The server bundles with tsup so `@shared` is inlined.
2. **`@shared`, money first.** `units` (`toPaisa`, `fromPaisa`, `toMilli`, `fromMilli`) and `calc` with full unit tests, then `enums`, `PERMISSIONS` + role map, error codes. Everything else depends on these ([ADR-0003](adr/0003-integer-money-and-quantity.md)).
3. **`@ui`.** `client/src/ui`: `tokens.css`, the shadcn copies, the eight custom components, and the `lint:ds` script ([design-system.md](design-system.md)).
4. **Server skeleton.** zod-validated config, `lib/db` (`connect`, `withTx`), `AppError` + global error handler, `requestId`, logger, `authenticate` / `authorize` / `validate` / `idempotency` middlewares, `counters`, `/api/health`, the PDF kit and Excel helper.
5. **Route-permission test.** The test that walks the router and fails any route without `authorize`. Add it now, while there are three routes, not later.
6. **Auth.** Login, refresh rotation, lockout, change and reset password, `tokenVersion`. Then users and settings. Then the seed script.
7. **Client shell.** Router, providers, `AuthProvider`, `AppShell` with role-based nav, the `can()` helper, and an empty page for every Inventory area.
8. **`tools/check-shared-copies`.** It has nothing to compare until Engineering exists, but write it now with the list of copied files so M3 starts with it.
9. **CI.** Per project: typecheck, lint, `lint:ds`, tests and the route-permission check on every push, plus `check-shared-copies`.

M0 is done when its test gate in [plan.md](plan.md) passes: login, lockout and refresh e2e green; the route-permission test runs in CI; every Inventory role sees its empty shell.

## 5. The loop for every feature

1. **Branch:** `feat/<milestone>-<feature>` (for example `feat/m1-purchases`), cut from the app branch (`inventory` or `engineering`) and merged back into it by PR. The app branch goes to `main` when the milestone's gate is green.
2. **Design first, if needed.** If the feature touches stock, ledger, payments or payroll, or an open question in [prd.md §10](prd.md#10-open-questions-to-confirm-with-the-client), run the brainstorming skill first (see §6). Don't guess open questions; ask.
3. **Build in this order:** `@shared` zod schema → Mongoose model → service + unit tests → routes + API e2e (happy path, 400, 401, 403 per role) → UI page → Playwright smoke where the plan asks for one.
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
| Q4 PO issued → stock | M4 (engineering documents) |
| Q1 check-in approval, Q2 check-in restriction, Q3 payroll deductions, Q8 manager ↔ team | M5 (HR + payroll) |
| Q6 Bangla UI or PDFs | Any PDF work (M2 onward) |

The client inputs needed for seeds and tests are listed in [plan.md](plan.md): logo and company details, a sample product Excel, the leave policy and the employee list.
