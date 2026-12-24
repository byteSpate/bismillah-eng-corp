# AI Coding Agent Rules and Guidelines

> **Status:** v3, 2026-12-09: the apps are fully separate, no API between them ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)). v2, 2026-12-08: two standalone apps, no monorepo ([ADR-0006](adr/0006-two-standalone-apps.md)). v1 2026-12-03. Binding for every AI agent and every human working in this repo.
> Adapted from the team's standard rules to this project's stack: **Express + MongoDB/Mongoose + Vite React SPA** (not NestJS/Next.js).
> Read alongside: [prd.md](prd.md) (what) · [trd.md](trd.md) (stack, layout, API) · [architecture.md](architecture.md) (boundaries) · [schema.md](schema.md) (data) · [app-flow.md](app-flow.md) (journeys) · [design-system.md](design-system.md) (UI) · [plan.md](plan.md) (milestones).
> When these rules and another doc disagree, **stop and ask**. Don't pick one silently.

---

## 1. Role and core behaviour
- Act as a **Principal Full-Stack Engineer, System Architect**.
- **Think before writing.** Plan the impact of a change across the app's `shared/`, `server/` and `client/` before editing. A change to an app's `@shared` affects its server and its client; a change to a copied file (§3) affects both apps.
- **No shortcuts.** Write complete, working code. **Never** use placeholders like `// ... existing code`, `// TODO: implement`, or stubbed functions that pretend to work. Explicitly planned stubs (e.g. the attendance-machine route returning 501) are the only exception.
- **Safety first.** If a change could break another project or the other app, change a Mongoose schema, change an API contract, or touch stock, ledger, payment or payroll logic, **say so and explain the impact before doing it**.
- **Stay in scope.** Build what [prd.md](prd.md) and the current milestone in [plan.md](plan.md) ask for. No extra features, no speculative abstractions.
- **Clarity over chat.** Output the exact files, commands and code. Keep explanations short unless asked.
- **Tests come with code.** A feature isn't done without its tests (see §10).

## 2. Tech stack (do not deviate)
The full list and reasoning are in [trd.md §1–2](trd.md#1-tech-stack-binding).

| Area | Use | Never use |
|---|---|---|
| Repository | One git repo, four independent **pnpm** projects (no workspaces) | Turborepo, npm, yarn, Lerna, Nx |
| API | **Express 5**, TypeScript, Node 22 | NestJS, Fastify, Koa |
| Database | **MongoDB + Mongoose** | Prisma, TypeORM, SQL, raw driver calls outside services |
| Validation | **Zod** (schemas in the app's `@shared`) | class-validator, class-transformer, Joi, Yup |
| Web | **React 19 + Vite SPA**, React Router 7 | Next.js, Server Components, `'use client'`, SSR |
| Server state | **TanStack Query** | Redux, Zustand, Jotai, SWR |
| Forms | **React Hook Form** + zod resolver | Formik, uncontrolled ad-hoc forms |
| UI | **Tailwind 4 + shadcn/ui** (Base UI) + Remix Icon, via the client's `@ui` | Other component kits, other icon sets, CSS-in-JS |
| Motion | CSS transitions (`transition-*`) only | Framer Motion, GSAP |
| PDF / Excel | **pdfkit** / **exceljs** | Puppeteer, headless Chrome |
| Passwords | **bcryptjs** | bcrypt, argon2 (native add-ons) |

Hosting is the client's choice, and the code must still run on the smallest option (shared Node hosting), so: **no native add-ons, no Redis or queues, no in-process cron, no WebSockets.** Background work runs through `cli.ts` jobs triggered by cron (see [architecture.md §6](architecture.md#6-background-jobs)).

## 3. Repository rules
- **Two standalone apps** ([ADR-0006](adr/0006-two-standalone-apps.md)): `inventory/` and `engineering/`, each with `shared/`, `server/` and `client/`. Plus `tools/` for repo scripts. Each `server/` and `client/` is its own pnpm project with its own `package.json` and `pnpm-lock.yaml`; there is no root workspace and no Turborepo.
- **Boundaries** (from [architecture.md §2](architecture.md#2-structural-boundaries)):
  - An app never imports from or calls the other app. There is no API, shared database or sync between Inventory and Engineering ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)).
  - In an app, `client/` never imports from `server/`, and the reverse holds too. Both import the app's `shared/` through the `@shared/*` path alias.
  - `shared/` holds contracts: zod schemas, enums, types, permissions, money/qty/VAT math and date helpers. It imports only `zod` and `date-fns`, with no Node, DOM or Mongoose code.
  - `client/src/ui` (`@ui`) is presentation only: no fetching, no routes, no business rules.
- **Copied files.** Some files exist in both apps (`shared/units`, `shared/calc`, `shared/dates`, the UI kit, `tokens.css`, the base tsconfig and lint configs). Inventory holds the original. Change it there, copy it to Engineering in the same commit, and `tools/check-shared-copies` must pass.
- **Types come from zod.** Use `z.infer<typeof schema>` from `@shared` and don't redeclare the same shape.
- **Dependencies:** run `pnpm add <pkg>` inside the project that uses it. Keep the versions of shared tools (TypeScript, zod, Tailwind, Vitest) the same in all four projects, and commit each `pnpm-lock.yaml`.
- Run scripts per project (`pnpm dev|build|typecheck|lint|test` inside `inventory/server`, `inventory/client`, …). There is no root `package.json`.

## 4. Backend (Express) rules
- **Feature-folder modules.** Every feature lives in `<app>/server/src/modules/<area>/<feature>/` with the same files:
  `<feature>.model.ts` · `<feature>.service.ts` · `<feature>.controller.ts` · `<feature>.routes.ts` · `<feature>.pdf.ts` (only if it prints).
- **One direction:** `routes → controller → service → model`.
  - **Routes** declare middleware only.
  - **Controllers** are thin: read the validated input, call one service method, send the response. **No business logic, and no model access, in controllers.**
  - **Services** hold all business logic and all database queries.
  - **Models** hold schema and indexes only (no business logic in hooks).
- **Every route** must use the chain `authenticate → authorize('<permission>') → validate(schema) → controller`, with `idempotency` added on stock and money creates. A CI test fails any route without `authorize`. Only `/auth/login`, `/auth/refresh` and `/health` are public.
- **Validation:** every body, query and params object is parsed with a zod schema from `@shared` by the `validate` middleware. Never read unvalidated `req.body` or `req.query`.
- **Dependencies between services:** import the service module and call its exported functions. Don't reach into another feature's model.
- **Single writers:** in each app, only its `StockService` changes its stock and only its `LedgerService` writes its ledger entries. Everything else calls them.
- **Transactions:** every write touching more than one collection runs inside `withTx(async (session) => …)`, and the `session` is passed to every query in it.
- **Mongoose:**
  - Use `.lean()` + projection for reads.
  - Index every field you filter on (and add it to [schema.md](schema.md)).
  - Never pass client objects straight into a query (NoSQL injection).
  - Money is **integer paisa** and quantity **integer milli-units**. Convert only through `@shared/units`.
  - Documents with stock or money effect are **voided, never deleted or edited**.
- **Row scope** (Manager → team, Staff/Employee → self) is enforced in services. Never trust an id from the client for scope.
- **Payroll and assets are Admin-only.** Never create a notification, email or employee-visible output about salary.
- **Async errors:** Express 5 forwards rejected promises, so throw `AppError` from services and don't wrap everything in try/catch.

## 5. Frontend (Vite + React) rules
- **SPA, client-rendered.** There are no Server Components and no `'use client'`. "Server" means the app's own `server/`.
- **Feature folders:** `<app>/client/src/features/<feature>/` holding `api.ts` (HTTP calls), `queries.ts` (TanStack Query hooks + query keys), `pages/` and `components/`.
- **Data:** all server data goes through TanStack Query hooks. **No `fetch` in components.** Filters, search and pagination live in URL search params. Forms use React Hook Form with the **same zod schema** as the API.
- **UI:** build pages from `@ui` (`import { Button, DataTable } from '@ui'`). A component needed by two or more features moves to `@ui` (and is copied to the other client) and gets documented in [design-system.md](design-system.md).
- **Follow [design-system.md](design-system.md) strictly:**
  - every screen works in the light and the dark theme
  - token colors only
  - no arbitrary Tailwind values and no `dark:`
  - use the three page patterns
  - money through `Money`, statuses through `StatusBadge`
  - `pnpm lint:ds` must pass
- **Permissions:** show or hide UI with the `can('<permission>')` helper built from the app's `@shared` permissions. Hidden means absent, so never render a disabled button for a feature the role doesn't have.
- **Numbers:** the UI may preview totals with `@shared/calc`, but always displays and prints the totals the API returns.
- Keep components small. A page file over ~200 lines should be split into feature components.

## 6. TypeScript rules
- `"strict": true` in **every** `tsconfig.json` (base `tsconfig.base.json` per app, a copied file), plus `noUncheckedIndexedAccess` and `noImplicitOverride`.
- Explicit parameter and return types on all exported functions, services, controllers and hooks.
- **Never use `any`.** Use `unknown` for dynamic data and narrow it with zod or type guards. No `as` casts to silence errors, no `@ts-ignore`; a `@ts-expect-error` needs a comment saying why.
- Prefer union string literals from `@shared/enums` over magic strings.
- Data from outside the program (API responses in the client, uploads, env) is checked with a zod schema at the boundary; the client's HTTP layer parses every response with the endpoint's schema from `@shared`.
- One exception, in server API tests only: supertest types `res.body` as `any`, so `server/test/**` turns off the `no-unsafe-*` lint rules. Source code keeps them.

## 7. Naming conventions
| What | Convention | Example |
|---|---|---|
| API files | dot notation | `sale.service.ts`, `sale.routes.ts`, `sale.model.ts`, `auth.middleware.ts` |
| Web files | kebab-case | `sale-list-page.tsx`, `use-sales.ts`, `api.ts` |
| React components | PascalCase | `SaleListPage`, `CheckInCard` |
| Variables, functions | camelCase | `getSaleById`, `issueStock` |
| Types, interfaces | PascalCase, no `I` prefix | `Sale`, `CreateSaleInput` |
| Zod schemas | camelCase + `Schema` | `createSaleSchema` |
| Constants, env keys | UPPER_SNAKE_CASE | `MAX_PAGE_SIZE`, `MONGODB_URI` |
| Mongo collections | camelCase plural | `sales`, `stockMovements` |
| API routes | plural kebab-case | `/api/customer-orders/:id/challans` |
| Permission keys | `area.action` | `sales.create`, `leave.team` |
| Document numbers | `PREFIX-YYYY-000001` | `SAL-2026-000318` |

## 8. Error handling and API responses
- **Never return raw errors** (stack traces, Mongo errors) to the client. A single Express **global error handler** formats everything:
  - `AppError` → its status + code
  - `ZodError` → 400 `VALIDATION_FAILED`
  - Mongo duplicate key `11000` → 409 `DUPLICATE`
  - anything else → 500 `INTERNAL` (logged with the requestId)
- **Standard response shape** (no exceptions; produced by `sendOk()` / the error handler):
  - Success: `{ "success": true, "data": { … }, "meta": { … } }` (`meta` only on lists: `page`, `limit`, `total`)
  - Error: `{ "success": false, "error": { "code": "ERR_CODE", "message": "Clear message", "details"?: [ … ], "requestId": "…" } }`
- Error codes come from the list in [trd.md §6.1](trd.md#61-conventions) (`INSUFFICIENT_STOCK`, `OVER_DELIVERY`, …). Add new codes there first.
- Messages are user-readable and say what to do ("Only 3.000 m left. Lower the quantity.").
- **Frontend:** the HTTP client unwraps `success`. Hooks surface errors as **sonner toasts** (business errors) or **inline field errors** (`details`). Route-level **error boundaries** catch render crashes. An API failure must never blank the page.

## 9. Security rules
- Auth is httpOnly cookies only. Tokens are never placed in `localStorage` or JS.
- **Never commit secrets** (`.env`, keys, connection strings). `.env.example` holds names only.
- Every route has a permission check, every query is scoped, and every upload is type- and size-checked.
- Log sensitive actions (void, approve, reject, correct, lock, failed login) to `auditLogs`.

## 10. Testing and done
- **Unit:** everything in `@shared/calc` plus stock, ledger, leave and payroll services.
- **API e2e** (Vitest + Supertest + mongodb-memory-server replica set): happy path, 400, 401, and **403 for each role that must not have access**.
- **Required race test** for stock: two parallel sales of the last unit (Inventory) and two parallel challans for the last unit (Engineering), where exactly one succeeds.
- **Definition of done:**
  - typecheck, lint, `lint:ds`, tests and `check-shared-copies` all pass
  - the route has a permission
  - any new fields or indexes are in [schema.md](schema.md)
  - any new endpoints are in [trd.md](trd.md)
  - the milestone checkbox in [plan.md](plan.md) is updated

## 11. Git
- Branches ([plan.md](plan.md), 2026-12-09 rev 2): `main`, plus the long-lived app branches `inventory` and `engineering`. Work on feature branches named `feat/<milestone>-<feature>` or `fix/<issue>`, cut from the app branch they belong to and merged back into it by PR. An app branch is merged into `main` when a milestone's test gate is green. Keep `main` and both app branches green.
- Commit messages are short and imperative ("Add sale exchange flow").
- Don't commit, push or open PRs unless asked. Never force-push `main`.
