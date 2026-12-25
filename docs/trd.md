# Technical Requirements (TRD)

> **Status:** v4, 2026-12-09: the apps are fully separate, no integration API, Engineering keeps its own stock ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)). v3, 2026-12-08: two standalone apps (Inventory, Engineering), no monorepo, see [ADR-0006](adr/0006-two-standalone-apps.md). v2 (2026-12-03) moved the stack to Express + MongoDB/Mongoose.
> This file covers the **technical "how"**: the exact stack and why, the directory layout, non-functional requirements, calculation and security rules, and the REST API contract.
> Sibling docs: *what* → [prd.md](prd.md) · boundaries, rendering, state, deployment → [architecture.md](architecture.md) · data → [schema.md](schema.md) · journeys → [app-flow.md](app-flow.md) · UI → [design-system.md](design-system.md)

---

## 1. Tech stack (binding)

Do **not** introduce other languages, frameworks or databases (no Python, PHP, Next.js, NestJS, Prisma or SQL) without a dated decision in [plan.md](plan.md).

The system is **two standalone apps**, Inventory and Engineering ([ADR-0006](adr/0006-two-standalone-apps.md), [ADR-0007](adr/0007-fully-separate-apps-own-stock.md)). Both use the stack below; each has its own client, server, database, users and roles, and neither calls the other.

| Layer | Choice |
|---|---|
| Language | **TypeScript** (strict) everywhere |
| Repository | **One git repo, four independent projects**: `inventory/{server,client}` and `engineering/{server,client}`, plus each app's `shared/` source folder. **No Turborepo, no workspaces, no root `package.json`.** **pnpm** in each project, each with its own lockfile. |
| Runtime | **Node.js 22 LTS**. Host is the client's choice: a cPanel Node.js app or a VPS. |
| API | **Express 5**, REST + JSON; one server per app |
| Database | **MongoDB** replica set (transactions), **one database per app**: `bec_inventory`, `bec_engineering` |
| ODM / schema | **Mongoose** (latest major at scaffold time) |
| Validation | **Zod**, with schemas shared by an app's server and client through its `shared/` folder (`@shared/*`) |
| Server build | **tsup** (esbuild) bundles the server and its `@shared` imports into one `dist/` |
| Auth | JWT in httpOnly cookies (`jsonwebtoken`), passwords with **bcryptjs**; per app (own users, roles and credentials), no SSO. |
| Frontend | **React 19 + Vite**, **React Router 7** (SPA mode) |
| Server state | **TanStack Query 5** |
| Forms | **React Hook Form** + Zod resolver |
| UI | **Tailwind CSS 4** + **shadcn/ui** (Base UI) + **Remix Icon**, i.e. the HRMS component base, in each client's `src/ui` (`@ui`) |
| Toasts / dates | **sonner** / **date-fns** + `@date-fns/tz` (Asia/Dhaka) |
| PDF / Excel / mail | **pdfkit** / **exceljs** / **nodemailer** (SMTP) |
| Uploads | **multer** (memory storage; pure JS) |
| Logging | **pino** |
| Tests | **Vitest** + **Supertest** + **mongodb-memory-server** (replica-set mode); **Playwright** for UI smoke |

## 2. Why this stack

| Decision | Reason |
|---|---|
| **Express, not NestJS** | It's the team's proven stack and already runs in production for the existing inventory apps. There's no deployment surprise, and the team can read every line. We get the structure Nest would have given through **fixed module conventions** (§3) and **mandatory middleware** (§6.2). |
| **MongoDB + Mongoose** | The team's existing inventory app (the base for Part A) is MongoDB/Mongoose, so its domain logic and patterns carry over. Mongoose gives schema enforcement, validation and indexes in code. Documents with line items (sale, purchase, challan) map naturally to embedded arrays. |
| **MongoDB transactions are required** | Stock, ledgers and payments change several collections at once. Each app uses a **replica set** (production, or local single-node `rs0`) and wraps every multi-collection write in `session.withTransaction()`. Nothing spans the two apps' databases. |
| **Money and quantity as integers** | JS floats lose cents. Money is stored in **paisa** (integer) and quantity in **milli-units** (integer: 12.5 m → `12500`). The API speaks decimal strings; `@shared/units` converts. |
| **Vite + React SPA, not Next.js** | Internal logged-in tools with no SEO. Static files are served by the web server (LiteSpeed or Nginx) with zero Node cost; only each app's API is a Node process. |
| **Two standalone apps, no monorepo** | The owner wants each business as its own deployable app on its own subdomain, with room for an e-commerce app later ([ADR-0006](adr/0006-two-standalone-apps.md)). The apps have no runtime link: no API between them, no shared database, and each keeps its own stock ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)). |
| **pdfkit, not Puppeteer** | Headless Chrome can't run on shared hosting; pdfkit is pure JS. |
| **No Redis, queues or in-process cron** | A cPanel host may stop the Node process when idle, and the client may pick one. Scheduled work runs as cron → `node dist/cli.js <job>` on either kind of host. |

## 3. Directory layout

```
bismillah-eng-corp/
├─ docs/                                 all docs, for both apps
├─ inventory/                            Inventory app (inventory.<domain>)
│  ├─ shared/                            TS source only, no package.json; imported as @shared/*
│  │                                     zod schemas, enums, PERMISSIONS, units, calc, date helpers, error codes
│  ├─ server/                            Express 5 (own package.json, lockfile, tsconfig, tsup build)
│  │  └─ src/
│  │     ├─ server.ts                    entry (→ dist/server.js)
│  │     ├─ app.ts                       express app: middlewares, /api router, error handler
│  │     ├─ cli.ts                       cron entry: node dist/cli.js <job>
│  │     ├─ config/                      env (zod-validated), constants
│  │     ├─ middlewares/                 authenticate, authorize, validate, idempotency, requestId, errorHandler, notFound
│  │     ├─ lib/                         db (connect, withTx), errors (AppError + codes), pdf/, excel/, mail, storage, sequence, logger, pagination
│  │     ├─ routes.ts                    mounts every module router (one line each)
│  │     ├─ jobs/                        stock-integrity, keep-warm
│  │     └─ modules/
│  │        ├─ auth/ users/ settings/ notifications/ audit/ files/
│  │        ├─ products/ categories/ units/ stock/ opening/ customers/ suppliers/ ledger/
│  │        └─ purchases/ sales/ payments/ exchanges/ refunds/ damages/ supplier-returns/ expenses/ reports/ dashboard/
│  │  └─ test/                           Supertest e2e per module
│  └─ client/                            Vite + React SPA (own package.json)
│     ├─ public/.htaccess                SPA fallback, cache headers (cPanel hosts)
│     └─ src/
│        ├─ main.tsx  app/ (router, providers, AuthProvider, AppShell, guards)
│        ├─ features/<feature>/          api.ts · queries.ts · pages/ · components/
│        ├─ ui/                          @ui: tokens.css, shadcn copies, the 8 custom components (design-system.md)
│        ├─ lib/                         http client, format helpers, can() permission helper
│        └─ styles/app.css               imports @ui styles only
├─ engineering/                          Engineering app (eng.<domain>), same shape:
│  ├─ shared/                            own schemas, enums, PERMISSIONS + copied units, calc, errors
│  ├─ server/src/modules/
│  │     auth/ users/ settings/ notifications/ audit/ files/
│  │     products/ categories/ units/ stock/ opening/ stock-receipts/
│  │     customers/ suppliers/ ledger/ payments/ expenses/ reports/ dashboard/
│  │     customer-orders/ challans/ eng-invoices/ vendor-orders/ bills/ assets/
│  │     employees/ attendance/ leave/ holidays/ payroll/
│  │  jobs/                              stock-integrity, attendance-close-day, leave-year-rollover, keep-warm
│  └─ client/                            same shape as inventory/client
└─ tools/                                check-shared-copies (CI), lint-ds (design-system lint), check-bundle (NFR-8, CI)
```

- **Every feature folder** in a server has the same files: `<name>.model.ts` (Mongoose schema + indexes), `<name>.service.ts` (business logic; the only place that touches models), `<name>.controller.ts` (thin), `<name>.routes.ts` (router + middleware per route), `<name>.pdf.ts` (only if it prints).
- **Copied files.** `tools/check-shared-copies` holds the list of files that must be identical in both apps (`units`, `calc`, `dates`, error envelope, `client/src/ui/**`, tsconfig/eslint/prettier base). Copying is build-time only; it is not a runtime link. Inventory's copy is the original: change it there, then copy.
- **No cross-imports and no cross-calls.** Nothing in `engineering/` imports from `inventory/` or the reverse (only copies), and neither server calls the other.
- **No root `package.json`.** Each of the four projects installs and runs on its own.


## 4. Non-functional requirements

| ID | Requirement | Target |
|---|---|---|
| NFR-1 | Product search (4,000 products) | p95 < 300 ms |
| NFR-2 | List endpoints (≤ 50 rows) | p95 < 400 ms |
| NFR-3 | Create sale (≤ 30 lines), incl. stock + ledger + number | p95 < 1 s |
| NFR-4 | PDF documents | < 1.5 s |
| NFR-5 | Reports/Excel (≤ 20k rows) | < 10 s, streamed |
| NFR-6 | First request after idle (cold start) | < 4 s |
| NFR-7 | API memory | < 300 MB RSS |
| NFR-8 | Initial web bundle | < 250 KB gzip; feature routes lazy-loaded |
| NFR-9 | Concurrency | 2–5 counters at once, **zero oversell** |
| NFR-10 | Browsers / screens | Chrome/Edge desktop at 1366 px; Android Chrome ≥ 360 px |

## 5. Technical rules

### 5.1 Hosting rules
The client chooses the host (a cPanel Node.js host or a VPS). These rules keep both apps runnable on either.

1. **No native add-ons** (`bcrypt`, `sharp`, `canvas`, `argon2`). Pure JS only.
2. **No in-process schedulers/queues/WebSockets.** Notifications poll every 60 s.
3. **No headless browsers.** PDFs come from pdfkit.
4. **Nothing important in memory**, since the process can die between requests. Login attempts and idempotency keys live in MongoDB.
5. Files go to local disk under `APP_DATA_DIR` (outside the web root), never to Cloudinary or S3. Each app has its own `APP_DATA_DIR`. *(2026-12-25)* On the Vercel trial, which has no lasting disk, `FILE_STORE=database` keeps them in the app's own database ([ADR-0008](adr/0008-vercel-for-the-trial.md)).
6. **Each app is deployed on its own:** its client's `dist/` to its subdomain's web root, its server as its own Node app at `/api` on the same subdomain.

### 5.2 Data and consistency
- **Every multi-collection write** runs in `withTx(async (session) => …)` (`session.withTransaction`, majority write concern, one retry on `TransientTransactionError`).
- **Stock out is conditional and atomic:**
  `Product.findOneAndUpdate({ _id, stockQty: { $gte: qty } }, { $inc: { stockQty: -qty } }, { session, new: true })`. If it returns `null`, that's `INSUFFICIENT_STOCK` and the whole transaction aborts.
- **`StockService` is the only writer of stock** (movement + product counters). **`LedgerService` is the only writer of ledger entries.**
- **Document numbers** come from the `counters` collection: `findOneAndUpdate({ _id:'SAL-2026' }, { $inc:{ seq:1 } }, { upsert:true, new:true, session })`.
- **Idempotency:** `POST` sale/payment/exchange/refund/challan/receipt (and purchase, which can carry a payment) require the `Idempotency-Key` header. The stored response is replayed for 48 h (TTL index).
- **Editing documents:** a document with stock or money effect is never edited after save. It is **voided** (with a reason) and re-entered. Voiding writes reversing movements and ledger entries.
- **Per app.** All of the above holds inside each app's own database. Each app has its own `StockService` (the only writer of that app's stock) and its own `LedgerService`.

### 5.3 Calculations (one implementation, `@shared/calc`)
- All math is in integers (paisa, milli-units). Percentages are rounded **half-up** to the paisa at line, discount, VAT and total.
- **Sale:** `subtotal = Σ(qty × unitPrice − lineDiscount)`; `taxable = subtotal − discount`; `vat = taxable × vatRate%`; `total = taxable + vat + extraCharges`.
- **Purchase landed cost:** header discount and other charges are split across lines in proportion to line value. VAT is excluded from cost.
- **Stock valuation (both apps): moving weighted average.** `avg = (qty×avg + inQty×inCost) / (qty+inQty)` on every IN. OUTs use the current `avgCost`. Exchange returns come back at the original sale line's unit cost (good ones to saleable stock, faulty ones to damaged stock).
- **Profit and loss, Inventory (showroom):** net sales − COGS (Σ sale and exchange out-movements × unitCost) − expenses − damage written off.
  - *(owner, 2026-12-22; built in M6 reports)* For a date range, active documents dated in it (a voided one never counts), without VAT. **Net sales** = sales (`total − vatAmount`) + exchange replacements (`issueSubtotal`) − exchange returns (each return line's amount with its VAT share taken off at the sale's taxable : VAT ratio). **Cost of goods** = sales' `costTotal` + issued lines' `qty × unitCost` − returned lines' `qty × unitCost` (good or faulty). **Gross profit** = net sales − cost of goods; **less damage written off** (the `DAMAGE_WRITE_OFF` movements dated in the range, at their cost); **less expenses** by category; = **net profit**. Amounts may be negative.
- **Profit and loss, Engineering** *(owner, 2026-12-21; built in M6 reports)*, for a date range, counting active documents dated in it (a voided one never counts):
  - **Revenue:** invoices without VAT (`total − vatAmount`).
  - **Less cost of challan goods:** each challan line's `qty × unitCost` (the average cost kept when the challan was saved; the same as its `CHALLAN_OUT` movement).
  - **Less bill lines that didn't go into stock:** every bill line except one billed against a PO goods line with a product (that goods reaches P&L later as challan cost). Line amounts, without VAT.
  - = **gross profit**; **less expenses** by category, salary from payroll included; = **net profit**. Amounts may be negative.
- **Exchange difference** = issue total − return total. If positive, the customer pays. If negative, it becomes customer credit, or a refund request that needs Admin approval.
  - **Return value (owner's choice 2026-12-13, "net paid share"):** each sale line's net = its line total, less its share of the invoice discount, plus its share of the VAT (`saleLineNets`: `allocateProportionally` of the discount over line totals, then of the VAT over the taxable amounts). Extra charges are not refunded. A part return is valued on the running total, `returnValue = round(net × (returned + qty) / sold) − round(net × returned / sold)` (half-up), so returning a line in any steps gives back exactly its net.
  - **Replacements** are charged at the given unit price plus VAT at the original sale's rate on their subtotal (`exchangeTotals`). No discount or extra charges on replacements.
- **Payment status:** paid 0 → `DUE`; partly paid → `PARTIAL`; paid ≥ total → `PAID`.
- **Attendance:** late if check-in > office start + grace (Asia/Dhaka).
- **Leave charged days:** inclusive days minus weekends/holidays (unless the type counts holidays), with halves as 0.5. Ported from HRMS.
- **Payroll:** `gross = basic + allowances`; `net = gross − deductions − absenceDeduction + adjustment`. `absenceDeduction = gross / daysInMonth × (absent + unpaid leave days)` when enabled in settings. *(2026-12-21)* On by default (owner). Someone employed part of the month gets basic and each component × days employed ÷ days in month. Rounded to the paisa. It lives in Engineering's `payroll-calc.ts`, since `@shared/calc` is a copied file and payroll is Engineering only.

### 5.4 Time and format
- Server `TZ=Asia/Dhaka`. Instants are stored as UTC `Date`; business dates as a `'YYYY-MM-DD'` string (computed in Asia/Dhaka, so date ranges never shift).
- UI shows money as `৳ 1,23,456.00`, dates as `03 Dec 2026`, times as `9:07 AM`. The UI is in English, with strings kept in one place per feature.

### 5.5 Security
- **Passwords:** bcryptjs cost 12, min 8 chars, forced change at first login and after an Admin reset.
- **Lockout:** 5 failed logins → locked 15 min (stored on the user). The error is a generic `INVALID_CREDENTIALS` (no user enumeration); a locked account answers `ACCOUNT_LOCKED` with the unlock time, a disabled one `ACCOUNT_DISABLED`. A network with 20 failed logins in 15 min (counted from `LOGIN_FAIL` audit entries by IP) gets `429 RATE_LIMITED`.
- **Tokens:** access JWT (15 min) in cookie `bec_at`, and an opaque refresh token (7 days, stored hashed, **rotated on every use**, reuse → revoke all) in `bec_rt`. Both are `HttpOnly; Secure; SameSite=Strict`; `bec_rt` is scoped to `Path=/api/auth`. A refresh token reused within 30 s of its rotation (two tabs refreshing at once) is not treated as theft. A `tokenVersion` on the user, checked on every request, ends sessions after a password, role or active-status change.
- **CSRF:** same origin + SameSite=Strict + required header `X-Requested-With: bec` on non-GET requests.
- **Default deny:** every route must call `authorize('<permission>')`. A test walks the Express router and fails if any route lacks it.
- **Row scope** (Manager → team, Staff/Employee → self) is applied in services and never trusted from the client.
- **Payroll and assets** are Admin-only at the route level, and e2e tests assert 403 for every other role.
- **Mongo injection:** all input passes Zod first, and `express-mongo-sanitize`-style stripping of `$`/`.` keys is applied in the validate middleware. Raw `req.query` is never passed into a query.
- **Uploads:** pdf/jpg/png/xlsx only, ≤ 10 MB, random names, stored outside the web root, downloaded through an authenticated route.
- **Excel:** imports read values, not formulas. Exports escape cells starting with `= + - @`.
- **Secrets** live only in the host's environment settings (cPanel Node app env, or an env file outside the repo on a VPS). `.env` is never committed (the old inventory repo did commit it, see plan.md). Each app has its own secrets; neither holds the other's database credentials. *(2026-12-24)* On cPanel too, use the env file: `.env` in the app's folder, outside the web root, readable by its user only. Cron jobs don't see the settings typed into cPanel's Node page.
- **Audit log** for create, void, approve, reject, correct, lock and failed login.

### 5.6 Logging and errors
- pino JSON logs to `APP_DATA_DIR/logs`, one file per day (`app-YYYY-MM-DD.log`), kept for 14 days by the `logs:prune` job (stdout in development). Every request has a `requestId` (also in the `X-Request-Id` header and in error bodies).
- *(2026-12-24)* A request leaves its ID, method, address, IP, browser, status and time in the log. Never headers or bodies: they hold session cookies and passwords.
- 500 responses never include stack traces.

### 5.7 PDFs and Excel
- One pdfkit kit: A4, a header (logo, company, BIN, document title, number, date), a table that repeats its header on each page, a totals block, the amount in words, and a page x/y footer. Embedded fonts: Inter + Noto Sans Bengali.
- *(2026-12-23)* Documents take the company and logo from `settings.letterhead()`. A logo missing on disk is logged and left out; the document still prints.
- Excel via exceljs streaming, with frozen header rows and numeric money columns.

### 5.8 Attendance machine (later; designed now)
- Reserved routes: `/api/iclock/cdata` and `/api/iclock/getrequest` (ZKTeco ADMS push). The device is matched by serial number, and `PIN → employee.deviceUserId`.
- Punches go to `attendancePunches` (source `MACHINE`), and the same `recomputeDay()` used for self check-in builds the day. Machine days need no approval; machine times win over self punches.
- *(2026-12-19, M5)* Both routes exist and answer `501` in plain text (the device protocol is plain text, not the JSON envelope). They are public (no login), mounted before the CSRF header check, and listed as such in the route-permission test.

### 5.9 Testing
- **Unit:** every function in `@shared/calc`, plus stock, ledger, leave and payroll services.
- **API e2e** per module in each app: happy path, 400, 401, and 403 per role. **Race test:** two parallel sales of the last unit → exactly one succeeds; in Engineering, two parallel challans for the last unit → exactly one succeeds.
- **UI smoke** (Playwright): Inventory: login, sale, exchange. Engineering: PO → challan → invoice → payment, leave apply/approve, payroll run.
- **Role sweep** *(2026-12-23, M7)*: `server/test/m7-gate.test.ts` holds a hand-written table of every route and the roles allowed on it, and calls each one as every role, without a login and without the CSRF header. A route missing from the table fails the test, so a new endpoint adds its row there.
- **Page sweep** *(2026-12-23, M7)*: Playwright opens every page as every role at 1366 px and 360 px. A page the role may open shows no error and no sideways scroll; any other shows "no access".
- **Playwright stack** *(2026-12-23)*: `pnpm test:e2e` starts the API on a new in-memory database (`server/test/e2e-server.ts`) and the built client by itself. Set `E2E_BASE_URL`, `E2E_LOGIN` and `E2E_PASSWORD` to use a running stack instead.
- **CI gate:** per project typecheck, lint, tests and the route-permission check; plus `lint-ds` and `check-shared-copies` for the repo. *(2026-12-23)* Also Playwright, and `check-bundle` holds the first load under NFR-8's limit.

### 5.10 Challan stock (Engineering)
*(Replaced 2026-12-09, [ADR-0007](adr/0007-fully-separate-apps-own-stock.md): the cross-app flow is gone.)* A challan takes stock from **Engineering's own** products, like a sale in Inventory. `POST /challans` (with `Idempotency-Key`) runs in one `withTx`: check `OVER_DELIVERY` against the order, then Engineering's `StockService` does the conditional stock-out per line (products in `_id` order) and writes `CHALLAN_OUT` movements at the current `avgCost`, then updates the order's `deliveredQty`. A short line → `409 INSUFFICIENT_STOCK` and nothing is saved. Voiding a challan writes `VOID_REVERSAL` movements; a challan that is on an active invoice can't be voided until the invoice is voided.

---

## 6. API

### 6.1 Conventions
- Each app has its own API at `/api` on its own subdomain: **Inventory** `https://inventory.<domain>/api`, **Engineering** `https://eng.<domain>/api`. §6.4 marks which app owns each group. JSON in and out (multipart only for uploads; PDF/xlsx for downloads).
- Plural kebab-case resources. Non-CRUD actions are `POST /resource/:id/<verb>` (`/sales/:id/void`).
- `GET` read · `POST` create/action · `PATCH` update · `DELETE` only for unreferenced masters. **Documents are voided, never deleted.**
- **IDs** are Mongo ObjectId strings. **Money and qty are decimal strings** (`"1250.00"`, `"12.500"`). **Business dates** are `YYYY-MM-DD`.
- **Lists:** `?page=1&limit=25` (max 100), `?sort=-date`, `?q=`, plus explicit filters (`?from&to&status&customerId`).
- **Success:** `{ "success": true, "data": … }`, and lists add `"meta": { "page", "limit", "total" }`.
- **Error:** `{ "success": false, "error": { "code", "message", "details"?, "requestId" } }` (see [ai-rules.md §8](ai-rules.md#8-error-handling-and-api-responses))

| HTTP | codes |
|---|---|
| 400 | `VALIDATION_FAILED` (zod issues in `details`) |
| 401 | `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`, `ACCOUNT_LOCKED`, `ACCOUNT_DISABLED`, `PASSWORD_CHANGE_REQUIRED` |
| 404 | `NOT_FOUND` (also for rows outside the caller's scope) |
| 409 | `DUPLICATE`, `INSUFFICIENT_STOCK`, `OVER_RETURN`, `OVER_DELIVERY`, `OVER_PAYMENT`, `ALREADY_DECIDED`, `OPENING_LOCKED` |
| 422 | `BUSINESS_RULE` (e.g. a walk-in sale with dues) |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL` |

### 6.2 Middleware chain (Express)
```
helmet → cookieParser → requestId → pinoHttp → express.json({ limit: '1mb' })
/api router:
  route = router.post('/sales',
            authenticate,                 // reads bec_at; 401 TOKEN_EXPIRED → client refreshes once
            authorize('sales.create'),    // PERMISSIONS[role] includes key? else 403
            idempotency,                  // only on create-money/stock routes
            validate(createSaleSchema),   // zod: body/query/params; strips $-keys
            salesController.create)
  authenticate also blocks everything except /auth/* when mustChangePassword = true
notFound → errorHandler (AppError | ZodError | Mongo duplicate key 11000 → 409 DUPLICATE | other → 500)
```

### 6.3 Permission keys (each app's `@shared/permissions.ts`)
- **Inventory:** `users.manage` `settings.manage` `products.read` `products.write` `opening.manage` `customers.manage` `purchases.read` `purchases.write` `sales.create` `sales.read` `payments.in` `payments.out` `exchanges.create` `refunds.request` `refunds.decide` `damage.report` `damage.manage` `stock.adjust` `expenses.manage` `reports.daily` `reports.all` `records.void` `audit.read`.
- **Engineering:** `users.manage` `settings.manage` `parties.manage` `payments.in` `payments.out` `expenses.manage` `reports.all` `records.void` `stock.manage` `eng.manage` `assets.manage` `attendance.self` `attendance.team` `attendance.all` `leave.self` `leave.team` `leave.all` `payroll.manage` `audit.read`.

The role mapping follows [app-flow.md §2](app-flow.md#2-role-based-access-control).

### 6.4 Endpoints
Roles: **A** Admin · **M** Manager · **S** Showroom staff · **E** Employee. Each heading says which app serves the group: **[Inventory]**, **[Engineering]** or **[Both]** (each app has its own copy, with its own users and data).

#### Auth, me, notifications [Both]
| Method | Path | Roles | Body → Response |
|---|---|---|---|
| POST | `/auth/login` | public | `{ login, password }` → `{ user, mustChangePassword }` + cookies |
| POST | `/auth/refresh` | cookie | → 204 (rotates) |
| POST | `/auth/logout` | any | → 204 |
| POST | `/auth/change-password` | any | `{ currentPassword, newPassword }` → the updated `me` (sessions on other devices end) |
| GET | `/auth/me` | any | `{ id, name, role, permissions[], mustChangePassword }` (+ `employeeId` in Engineering: `null` until M5 links the user to an employee; Admin may have none) |
| GET | `/notifications` | any | *(2026-12-23)* own only, newest first. `?page&limit` → `{ id, kind, title, body, link, readAt, createdAt }[]` + `meta` |
| GET | `/notifications/unread-count` | any | own only → `{ count }` |
| POST | `/notifications/:id/read` | any | 204, also when already read. Someone else's → `404` |
| POST | `/notifications/read-all` | any | 204, own only |

#### Admin: users, settings, audit [Both]
| Method | Path | Notes |
|---|---|---|
| GET | `/users` | `?page&limit&q&role&active` |
| POST | `/users` | Inventory `{ name, phone, email?, role }` · Engineering `{ name, phone, email?, role }` from M3, plus `employeeId?` from M5 when employees exist (owner, 2026-12-15) → `{ user, temporaryPassword }`, the password returned once |
| PATCH | `/users/:id` | `name`, `role`, `isActive` (not your own role or active status: `422 BUSINESS_RULE`). *(2026-12-17, M5, Engineering)* also `employeeId` (an id links or changes it, `null` clears it). On POST and PATCH the employee must exist and be active (`400` on `employeeId`); one login per employee (`409 DUPLICATE` on `employeeId`). The user view carries `employee: { id, code, name } \| null`. Linking is optional: an unlinked Manager or Employee is warned on `/me` (owner, 2026-12-17) |
| POST | `/users/:id/reset-password` | temporary password returned once |
| GET/PUT | `/settings/:key` (PUT body `{ value }`) | Inventory: `company`, `vat` · Engineering: `company`, `vat` (M3), `attendance`, `payroll` (M5, with HR and payroll). *(2026-12-17)* `attendance` built: `{ officeStart, officeEnd, graceMinutes, weekendDays, requireSelfApproval }`; times are `HH:MM`, end after start; grace 0–180; weekend days are 0 (Sunday) to 6 (Saturday), no repeats, at most 6 |
| POST | `/settings/company/logo` | multipart `file` → the company setting. *(2026-12-23, M7)* `.png` or `.jpg`, at most 1 MB and 1000 px a side (a transparent PNG is decoded again for every document: about 70 ms at 1000 px, 260 ms at 2000 px). The server draws it once before saving, so a damaged or renamed file is `400`. `logoFile` changes only here: `PUT /settings/company` keeps the stored one |
| GET | `/audit-logs` | `?entity&entityId&actorId&from&to` |

#### Catalog, opening, stock [Inventory]
| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/products` | A M S | `?page&limit&q&categoryId&lowStock=true&active`. `q` matches the start of the code or any part of the name. Each row carries `category {id,name}`, `unit {id,shortName,allowDecimals}` and `lowStock` (`minStock > 0` and `stockQty ≤ minStock`). `buyPrice` and `avgCost` are `null` for S |
| GET | `/products/:id` | A M S | one row as above |
| GET | `/products/lookup` | A M S | `?q&tier=SHOP\|WHOLESALE` → ≤ 20 active rows for the POS `{ id, code, name, unit, price, stockQty }`: exact code first, then codes starting with `q`, then names containing it |
| POST/PATCH | `/products`, `/products/:id` | A M | `{ code, name, categoryId, unitId, buyPrice, shopPrice, wholesalePrice, minStock }`; PATCH takes any of them plus `isActive`. Codes are stored upper-case. Category and unit must be active. `minStock` must be whole for a unit without decimals. A product with stock can't change unit (`422 BUSINESS_RULE`) |
| GET | `/products/:id/movements` | A M | stock history (`products.write`, it shows cost), newest first: `?page&limit&type&from&to` → rows `{ id, date, type, bucket, qty, unitCost, balanceAfter, ref:{type,id,no}, note, by, createdAt }` (`by`: the user's name or null); `qty` is signed (`"+5.000"`, `"-2.000"`) |
| POST | `/products/import` | A M | multipart, one `.xlsx` in field `file` (≤ 10 MB, ≤ 10,000 rows), columns as the template. Always a dry run unless `?commit=true`; it saves only when no row has an error. A code that exists updates that product; stock, cost and the active flag are never changed by import. → `{ committed, total, toCreate, toUpdate, errors: [{ row, column, message }] }` |
| GET | `/products/export` | A M | xlsx of every product (template columns + Stock, Active); `?template=true` gives the headers only |
| GET | `/categories`, `/units` | A M S | `?q&active`, every row (short lists), each with `productCount` |
| POST/PATCH | `/categories`, `/units` (`/:id`) | A M | category `{ name }`; unit `{ name, shortName, allowDecimals }`; PATCH also `isActive`. Names are unique ignoring case (`409 DUPLICATE`). A unit can't turn off decimals while a product of it holds a fractional quantity (`422`) |
| DELETE | `/categories/:id`, `/units/:id` | A M | only when no product uses it (`422 BUSINESS_RULE`, deactivate instead) → 204 |
| GET | `/opening` | A | `{ status, asOfDate, lockedAt, lockedBy:{id,name}?, stockLines, stockValue, customersWithDue, customerDues, suppliersWithPayable, supplierPayables }`. Created as a DRAFT dated today on first read |
| PUT | `/opening` | A | `{ asOfDate }`, DRAFT only |
| GET | `/opening/stock-lines` | A | `?page&limit&q` (code prefix or name), by product code → `{ id, product:{id,code,name,unit:{shortName,allowDecimals}}, qty, unitCost, value }` |
| PUT | `/opening/stock-lines` | A | `{ lines:[{ productId, qty, unitCost }] }` (1–1000, a product once): each line replaces that product's line, `qty "0"` removes it. DRAFT only |
| POST | `/opening/stock-lines/import` | A | xlsx: Code, Quantity, Unit cost; dry run unless `?commit=true`. A code twice or unknown → row error. DRAFT only |
| GET | `/opening/stock-lines/export` | A | xlsx of the lines; `?template=true` gives the import headers only |
| POST | `/opening/lock` | A | posts an `OPENING` movement per line and an `OPENING` ledger entry per party with a due, on `asOfDate`, in one transaction. No lines → `422`; again → `409 OPENING_LOCKED` |
| POST | `/opening/changes` | A | after lock (before → `422`), with `reason` (3–300 chars): `{ target:'STOCK', productId, qty, unitCost }` (a new cost re-values what is on hand; the quantity difference posts `OPENING_ADJ`; taking out more than is on hand → `409 INSUFFICIENT_STOCK`), `{ target:'CUSTOMER', customerId, amount }` or `{ target:'SUPPLIER', supplierId, amount }` (the difference posts an `OPENING_ADJ` ledger entry). Same value → `422`. Returns the opening view |
| GET | `/stock-adjustments` | A (`stock.adjust`) | `?page&limit&q&from&to` (`q`: start of the `ADJ-` number), newest first → `{ id, adjNo, date, reason, lineCount, changedCount, status, createdBy }` |
| GET | `/stock-adjustments/:id` | A | the list row + `lines:[{ product:{id,code,name,unit:{shortName,allowDecimals}}, systemQty, countedQty, diffQty }]` (`diffQty` signed, `"+2.000"` / `"-1.500"` / `"0.000"`), `createdAt` |
| POST | `/stock-adjustments` | A | with `Idempotency-Key`: `{ date, reason (3–300), lines:[{ productId, countedQty }] }` (1–1000, a product once, `countedQty ≥ 0`; a part count of a whole-unit product → `400`). In one transaction each line's difference from the stock now on hand posts an `ADJUSTMENT` movement at `avgCost`, through StockService; a sale committed meanwhile makes the transaction retry against the new stock. Returns the view, `201` |

#### Engineering stock (Admin) [Engineering]
Same shapes as the Inventory catalog above, without sale prices or damaged stock, and Admin only (`stock.manage`). Product views carry `avgCost` (always, the only role that sees them is Admin). Built in M4 (2026-12-15).

| Method | Path | Notes |
|---|---|---|
| GET/POST/PATCH | `/products`, `/products/:id` | `?q&categoryId&lowStock&active` · `{ code, name, categoryId, unitId, minStock }` |
| GET | `/products/lookup` | `?q` (1–100) → ≤ 20 active `{ id, code, name, unit:{shortName,allowDecimals}, stockQty, avgCost }`, exact code first (pickers; no price tier) |
| GET | `/products/:id/movements` | stock history |
| POST | `/products/import` · GET `/products/export` | xlsx, dry run first; columns Code, Name, Category, Unit, Min stock (export adds Stock, Active) |
| CRUD | `/categories`, `/units` | |
| GET/PUT | `/opening`, `/opening/stock-lines` · POST `/opening/lock`, `/opening/changes` | as in Inventory: the view is `{ status, asOfDate, lockedAt, lockedBy, stockLines, stockValue, customersWithDue, customerDues, suppliersWithPayable, supplierPayables }`; a change is `{ target:'STOCK', productId, qty, unitCost, reason }`, `{ target:'CUSTOMER', customerId, amount, reason }` or `{ target:'SUPPLIER', supplierId, amount, reason }`. Lock posts an `OPENING` ledger entry per party with a due; a due change posts the difference as `OPENING_ADJ`; a supplier's opening payable below what payments have allocated to it → `422` |
| GET/POST | `/stock-receipts` | Idempotency-Key · `{ date, supplierId?, vendorOrderId?, note?, lines:[{ productId, qty, unitCost }] }` → stock in. *(2026-12-17)* `supplierId` names who the goods came from (optional). With `vendorOrderId` the PO must be issued (draft or cancelled → `400`), `supplierId` defaults to its supplier (another one → `400`), each product must be a stocked goods line of it (`400` at `lines.N.productId`) with that much left to receive (`400` "Only X left to receive"); the receipt adds to the PO's `receivedQty` and its void takes it off. Lines 1–200, a product once, `qty > 0`, an active product, a part qty of a whole-unit product → `400`. Number `RCV-YYYY-NNNNNN`; each line posts `RECEIPT_IN` at its `unitCost` (moves `avgCost`). Returns `201` `{ id, receiptNo, date, lineCount, value, status, createdBy, note, supplier, vendorOrder, lines:[{ product, qty, unitCost, value }], void, createdAt }`. GET `?page&limit&q&from&to&status&supplierId&vendorOrderId` (`q`: start of the number), newest first |
| GET | `/stock-receipts/:id` · `/stock-receipts/:id/pdf` | the view; A4 slip |
| POST | `/stock-receipts/:id/void` | `records.void` · `{ reason }` (3–300). Takes the goods back out (`VOID_REVERSAL`); already gone out → `409 INSUFFICIENT_STOCK` "Stock from this receipt has already gone out; adjust instead."; again → `422` |
| GET/POST | `/stock-adjustments`, `/stock-adjustments/:id` | `{ date, reason, lines:[{ productId, countedQty }] }`, as in Inventory; numbers `EADJ-YYYY-NNNNNN` |

#### Parties [Both, separate data]
| Method | Path | Roles |
|---|---|---|
| CRUD | `/customers` (`?q&type`) | Inventory: read A M S · write A M (S: quick-add at the POS). Engineering: A |
| GET | `/customers/:id/ledger` (`?from&to`), `/customers/:id/ledger.pdf` | Inventory: A M S / A M. Engineering: A |
| CRUD | `/suppliers` · GET `/suppliers/:id/ledger` | Inventory: A M (S read list). Engineering: A |

**Inventory, as built (M1).** No delete: a customer or supplier is deactivated (`isActive:false`). Ledger endpoints come with LedgerService.

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/customers`, `/customers/:id` | `sales.read` | `?q&type&active&page&limit`; `q` matches the start of code or phone, or any part of the name |
| POST | `/customers` | `sales.create` | `{ name, type, phone?, email?, address?, binNo?, creditLimit?, openingDue? }` → 201, code `CUS-000001…`. Without `customers.manage` only `{ name, phone, type }` and the phone is required (POS quick-add); other fields → 403 |
| PATCH | `/customers/:id` | `customers.manage` | any field of the create body + `isActive`; `""`/`null` clears an optional field |
| POST | `/customers/import` (`?commit=true`) · GET `/customers/export` (`?template=true`) | `customers.manage` | xlsx; dry run unless `commit`. A row with a code updates that customer, else a row whose phone matches one customer updates it, else it adds one. Result `{ committed, total, toCreate, toUpdate, errors:[{ row, column, message }] }` |
| GET | `/suppliers`, `/suppliers/:id` | `purchases.read` | `?q&active&page&limit` |
| POST / PATCH | `/suppliers`, `/suppliers/:id` | `purchases.write` | `{ name, phone?, email?, address?, openingPayable? }` (+ `isActive` on PATCH), code `SUP-000001…` |
| POST | `/suppliers/import` · GET `/suppliers/export` | `purchases.write` | as customers; a phone matches only when one supplier has it |

| GET | `/customers/:id/ledger` | `sales.read` | `?from&to` (BizDates, `from ≤ to`) → `{ party:{id,type,code,name}, from, to, openingBalance, lines:[{ id, date, kind, debit, credit, balance, ref, note }], totalDebit, totalCredit, closingBalance }`. `openingBalance` is everything before `from`; `balance` runs line by line. Customer: Σdebit − Σcredit |
| GET | `/customers/:id/ledger.pdf` | `customers.manage` | the same range as an A4 statement |
| GET | `/suppliers/:id/ledger` | `purchases.write` | as the customer ledger, in the supplier's sign (Σcredit − Σdebit: what we owe) |

**Engineering, as built (M4).** Every party route is `parties.manage` (Admin); Manager and Employee get 403. No delete (deactivate), as in Inventory. Differences from Inventory:

| Method | Path | Notes |
|---|---|---|
| GET | `/customers`, `/customers/:id` | `?q&type&active&page&limit`; `type` is `CORPORATE` or `INDIVIDUAL` |
| POST / PATCH | `/customers`, `/customers/:id` | `{ name, type, phone?, email?, address?, binNo?, openingDue? }` (+ `isActive` on PATCH), code `ECUS-000001…`. No credit limit and no quick-add. A phone need not be unique (companies share switchboards) |
| POST | `/customers/import` · GET `/customers/export` | columns Code, Name, Type, Phone, Email, Address, BIN, Opening due; a phone matches only when one customer has it |
| GET | `/suppliers`, `/suppliers/:id` | `?q&active&subcontractor&page&limit` (`subcontractor` is `true`/`false`) |
| POST / PATCH | `/suppliers`, `/suppliers/:id` | `{ name, phone?, email?, address?, isSubcontractor?, openingPayable? }`, code `ESUP-000001…` |
| POST | `/suppliers/import` · GET `/suppliers/export` | columns Code, Name, Phone, Email, Address, Subcontractor (Yes/No, blank keeps), Opening payable |
| GET | `/customers/:id/ledger`, `/customers/:id/ledger.pdf`, `/suppliers/:id/ledger` | as Inventory's, `parties.manage` |

Ledger kinds are Engineering's own (schema.md §3). The opening-due rules match Inventory's except that only Admin reaches these routes, so there is no separate `opening.manage` check.

**StockService and LedgerService (M1, no endpoint of their own).** In-process calls that run in the caller's `withTx` session:
- `stockIn(lines, ctx)`: `{ product, qty, unitCost, bucket? }`. A SALEABLE line moves `avgCost` to the moving weighted average.
- `stockOut(lines, ctx)`: the conditional update. A short line → `409 INSUFFICIENT_STOCK` with `details:[{ path, message, productId, available, requested }]` and nothing is saved.
- `reverse(ref)`: `VOID_REVERSAL` movements, once per document (again → `422`). An IN whose stock has already gone out can't be reversed (`409 INSUFFICIENT_STOCK`).
- `ledger.post(postings)`: exactly one of debit or credit per entry, and the party's cached `balance` moves in the same transaction.
- `ledger.reverse(ref)`: swaps debit and credit once.
- Lines run in product `_id` order.

Rules: after the opening balance is locked, a new `openingDue` / `openingPayable` in a form → `409 OPENING_LOCKED` and in an import → a row error; change it with `POST /opening/changes`. `openingDue` / `openingPayable` need `opening.manage` (Admin) → 403 `FORBIDDEN` otherwise, in forms and imports (FR-A2-02). A customer's phone is unique (`DUPLICATE` 409, `details[0].path = "phone"`); suppliers may share one.

#### Purchases [Inventory]
| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/purchases` | A M S (`purchases.read`) | `?q&supplierId&from&to&paymentStatus&receiveStatus&status&page&limit`, newest first; `q` matches the start of the purchase number or the supplier's bill number. Rows: `{ id, purchaseNo, date, supplier{id,code,name}, supplierInvoiceNo, total, paidAmount, due, paymentStatus, receiveStatus, status }` |
| GET | `/purchases/:id`, `/purchases/:id/pdf` | A M S (`purchases.read`) | the row plus `items[{ id, product{…unit}, orderedQty, receivedQty, unitCost, discount, lineTotal, landedUnitCost }]`, `subtotal, discount, vatAmount, otherCharges, note`, `receipts[{ id, receiptNo, date, lines[{itemId, qty}], status }]`, `payments[{ id, paymentNo, date, method, amount, status }]` (amount = the part allocated to this purchase), `void{reason, by, at}?`, `createdBy`, `createdAt` |
| POST | `/purchases` | A M (`purchases.write`) | Idempotency-Key; below → `201` the purchase view |
| GET | `/purchases/pending` | A M (`purchases.write`) | `?q&supplierId&page&limit`: one row per item not fully received, oldest purchase first: `{ purchaseId, purchaseNo, date, supplier, itemId, product, orderedQty, receivedQty, remainingQty }` |
| POST | `/purchases/:id/receipts` | A M (`purchases.write`) | Idempotency-Key; `{ date, lines:[{ itemId, qty }] }` → `201` the purchase view. More than is still to come → `409 OVER_DELIVERY` (`details[].remaining`); a date before the purchase → `400`; a voided purchase → `422` |
| POST | `/purchases/:id/void` | A (`records.void`) | `{ reason }` (3–300). Stock it brought in (now and by receipts) goes back out; already gone out → `409 INSUFFICIENT_STOCK` "Stock from this purchase has been sold; adjust instead." The supplier credit is reversed; **payments stay** as a supplier advance. Again → `422` |

```json
POST /purchases
{ "supplierId":"…", "date":"2026-12-03", "supplierInvoiceNo":"SI-889",
  "items":[{ "productId":"…", "qty":"100", "unitCost":"42.50", "discount":"0.00" }],
  "discount":"50.00", "vatAmount":"0.00", "otherCharges":"300.00", "receiveNow":true,
  "payment":{ "amount":"2000.00", "method":"CASH", "reference":null }, "note":null }
→ 201 { "success":true, "data":{ "id":"…", "purchaseNo":"PUR-2026-000041", "total":"4500.00",
                 "paymentStatus":"PARTIAL", "receiveStatus":"RECEIVED", … } }
```
Rules: `total = Σ(qty × unitCost − line discount) − discount + vatAmount + otherCharges`; landed cost per §5.3. A product once per purchase; active supplier and products; whole-number units take whole quantities (`400`). A discount above its line or the subtotal → `400`. `payment.amount` above the total → `400` (`409 OVER_PAYMENT` if it reaches the service); `0` or no `payment` = on credit; `payment.method` is any method except `CREDIT_BALANCE`. Saving posts a `PURCHASE` ledger credit (ref `PURCHASE`), `PURCHASE_IN` movements at the landed cost when received now (ref `PURCHASE`; receipts use ref `GOODS_RECEIPT`, number `GRN-…`), and for an amount paid now a payment voucher `PV-…` (`payments`, allocated to the purchase) with a `PAYMENT_OUT` ledger debit (ref `PAYMENT`).

#### Sales, payments, exchange, refund [Inventory; `/payments` also in Engineering for its own invoices and bills, Admin only]
| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/sales`, `/sales/:id`, `/sales/:id/pdf` | A M S | `?q&customerId&paymentStatus&status&from&to&page&limit`, newest first; `q` matches the start of the sale number, a walk-in's phone or a customer's phone. Showroom staff get today's sales only (a sale of another day → `404`) and `costTotal: null`. Rows: `{ id, saleNo, date, customer{id,code,name,phone}\|null, walkIn{name,phone}, total, paidAmount, due, paymentStatus, status, createdBy }`; one adds `priceTier, items[{ id, product, qty, listPrice, unitPrice, priceOverridden, discount, lineTotal, returnedQty }], subtotal, discount, vatRate, vatAmount, extraCharges, costTotal, note, payments[{ id, paymentNo, date, method, amount, reference, status }], void?, createdAt`. The PDF is the A4 sale invoice |
| POST | `/sales` | A M S | Idempotency-Key; below |
| GET | `/sales/today-summary` | A M S | `{ date, count, total, cash, bank, mobile, due }`: today's active sales and their money receipts by method (bank = bank + cheque) |
| GET | `/sales/pos-config` | A M S (`sales.create`) | `{ vat:{ defaultRate, allowedRates[] } }` (percent strings), so the POS needs no `settings.manage` |
| POST | `/sales/:id/void` | A | `{ reason }` (3–300); an active exchange against the sale → `422` (void the exchange first). Stock comes back at the cost it left with (`VOID_REVERSAL`), the `SALE` ledger entry is reversed, and the sale's money receipts are voided with their `PAYMENT_IN` entries (owner's choice 2026-12-13: the money is handed back). A receipt that also pays other documents → `422`. Again → `422` |
| POST | `/payments` | IN: A M S · OUT: A M | `{ direction, customerId\|supplierId, date, method, amount, reference?, note?, allocations:[{ docType, docId, amount }] }`, Idempotency-Key. OUT (M1) needs `payments.out` too; IN (M2) takes `customerId`; Showroom staff sending OUT → `403` |
| GET | `/payments`, `/payments/:id`, `/payments/:id/pdf` | A M (S: IN only) | money receipt / payment voucher. `?direction=OUT\|IN` (default `OUT`; staff asking for OUT or opening a voucher → `403`) `&q&supplierId&customerId&method&status&from&to&page&limit`, newest first; `q` matches the start of the voucher number or the reference. Rows: `{ id, paymentNo, date, direction, partyType, party{id,code,name}, method, amount, allocated, unallocated, reference, status }`; one adds `note`, `allocations[{ docType, docId, no, date, amount }]` (`no` is the purchase or sale number, "Opening payable" or "Opening due"; `party` is null for a walk-in's receipt), `void?`, `createdBy`, `createdAt` |
| GET | `/payments/dues?supplierId` | A M (`payments.out`) | what a supplier can be paid against: `{ supplier{id,code,name,isActive}, balance, advance, opening{payable, paid, due}?, purchases[{ id, purchaseNo, date, supplierInvoiceNo, total, paidAmount, due }] }`; `opening` only after lock and while some is unpaid; purchases are active ones with a due, oldest first |
| GET | `/payments/customer-dues?customerId` | A M S (`payments.in`) | what a customer can pay against: `{ customer{id,code,name,phone,isActive}, balance, credit, opening{due, paid, left}?, sales[{ id, saleNo, date, total, paidAmount, due }], exchanges[{ id, exchangeNo, date, total, paidAmount, due }] }`; `opening` only after lock and while some is unpaid; sales are active ones with a due, oldest first; exchanges are active ones where the customer still owes part of a positive difference (`total` = the difference) |
| GET | `/exchanges/returnable?q` | A M S (`exchanges.create`) | `q` (3+ characters) matches the start of a sale number, a walk-in's phone or a customer's phone; up to 10 active sales, newest first: `{ id, saleNo, date, customer?, walkIn, priceTier, vatRate, total, lines[{ saleItemId, product, qty, unitPrice, returnedQty, returnable, net }] }`. No costs. `net` is the line's net paid share (§5.3) |
| POST | `/exchanges` | A M S | Idempotency-Key; below |
| GET | `/exchanges`, `/exchanges/:id`, `/exchanges/:id/pdf` | A M S (`exchanges.create`) | `?q&saleId&customerId&settlement&status&from&to&page&limit`, newest first; `q` matches the start of the exchange number, the sale number or a phone. Showroom staff get today's only (another day → `404`). Rows: `{ id, exchangeNo, date, sale{id,saleNo}, customer?, returnTotal, issueTotal, difference, settlement, paidAmount, due, status, createdBy }`; one adds `walkIn, returnLines[{ saleItemId, product, qty, condition, amount, damage{id,damageNo}? }], issueLines[{ product, qty, unitPrice, amount }], issueSubtotal, vatRate, issueVat, paymentStatus, payments[], refund{id,refundNo,status}?, reason, void?, createdAt`. The PDF is the exchange slip |
| POST | `/exchanges/:id/void` | A (`records.void`) | `{ reason }` (3–300); rules below |
| GET | `/refunds`, `/refunds/:id` | A M S (`refunds.request`) | `?q&status&customerId&page&limit`, newest first; `q` matches the start of the refund number. Rows: `{ id, refundNo, customer{id,code,name,phone}, exchange{id,exchangeNo}?, amount, reason, status, requestedBy, createdAt }`; one adds `decidedBy, decidedAt, decisionNote, payment{id,paymentNo,date,method,reference}?` |
| POST | `/refunds` | A M S | `{ customerId, amount, reason }`, Idempotency-Key: pays out credit the customer already holds → `REQUESTED`. Above the free credit → `409 OVER_PAYMENT` at `amount`. A refund from an exchange is made by the exchange itself (settlement `REFUND_REQUESTED`) |
| POST | `/refunds/:id/approve` | A (`refunds.decide`) | `{ method, reference?, date? }` (any method but `CREDIT_BALANCE`; date today unless given, not in the future). Makes a refund voucher `PV-…` (`direction: OUT`, `partyType: CUSTOMER`, allocated to `REFUND`) and a `REFUND` ledger debit. The voucher PDF is `/payments/:id/pdf` (`payments.out`) |
| POST | `/refunds/:id/reject` | A (`refunds.decide`) | `{ note }` (3–300): no money moves; the amount stays as the customer's credit. Approving or rejecting a refund already decided → `409 ALREADY_DECIDED` |
| POST | `/payments/:id/void` | A (`records.void`) | `{ reason }` (3–300). Purchases or sales it paid become due again; its ledger entry is reversed. Its advance or credit already used by a `CREDIT_BALANCE` payment → `422`. A walk-in's receipt → `422` (void the sale or exchange). A refund voucher → `422` (it can't be voided). Again → `422` |

Supplier payment rules (M1): `direction` is `OUT`; `allocations[].docType` is `PURCHASE` (a purchase of this supplier, active, not dated after the payment) or `OPENING` (`docId` = the supplier; after the opening balance is locked). Rows with amount `0` are dropped. Σ allocations above `amount` → `400`; an allocation above what is still due → `409 OVER_PAYMENT`. `method: CREDIT_BALANCE` uses the supplier's advance: Σ allocations must equal `amount` (`400`), above the advance → `409 OVER_PAYMENT`, and no ledger entry is posted. Any other method posts a `PAYMENT_OUT` ledger debit (ref `PAYMENT`, number `PV-…`); the unallocated rest is an advance. Changing a locked opening payable to less than what is paid against it → `422`.

Damage rules (M2, FR-A6-01/03): `qty` above saleable stock → `409 INSUFFICIENT_STOCK` at `qty`; a part unit of a whole-number unit or a future `date` → `400`. Saving moves the qty from saleable to damaged stock at the average cost (`unitCost`) and returns the record `{ id, damageNo, date, product{id,code,name,unit}, type, qty, heldQty, unitCost, value, reason, source, state, createdBy, returnedQty, decision{by,at,note}?, createdAt }`. `GET /damages` and `/damages/report.pdf` take `?q&productId&type&state&from&to` (`q` matches the start of the damage number or the product code); the list pages newest first, the PDF lists every match oldest first with held, written-off and total values (more than 5,000 rows → `422`). Write-off (reason 3–300) and restore act on all still held, once: a record no longer held → `422`.

Customer payment rules (M2, FR-A4-06): the same with `direction: IN`, `customerId`, `allocations[].docType` `SALE` (a sale to this customer, active, not dated after the payment), `EXCHANGE` (its due, same rules) or `OPENING` (`docId` = the customer; after lock). The receipt is `MR-…`; any method but `CREDIT_BALANCE` posts a `PAYMENT_IN` ledger credit; the unallocated rest is customer credit, used by a `CREDIT_BALANCE` receipt (no ledger entry). Two receipts racing for the same due: one gets `409 OVER_PAYMENT`. Voiding a sale also voids its receipts, but not one that pays other documents or holds credit (`422`: void that receipt first).

Exchange rules (M2, FR-A5-01…05; owner's choices 2026-12-13):
```json
POST /exchanges
{ "saleId":"…", "date":"2026-12-13",
  "returnLines":[{ "saleItemId":"…", "qty":"1", "condition":"FAULTY", "damageType":"DEFECTIVE" }],
  "issueLines":[{ "productId":"…", "qty":"1", "unitPrice":"150.00" }],
  "settlement":"CUSTOMER_PAYS", "payments":[{ "method":"CASH", "amount":"50.00" }],
  "newCustomer":null, "reason":"Flickers", "confirmOverLimit":false }
```
- Against an active sale only (a voided one → `422`), dated on or after the sale and not in the future (`400`). A sale line once per exchange, a product once (`400`). Returning more than sold − already returned → `409 OVER_RETURN` at `returnLines.i.qty`. `FAULTY` lines need a `damageType` (`400`).
- `settlement` must match the difference: `EVEN` at 0, `CUSTOMER_PAYS` above 0, `CUSTOMER_CREDIT` or `REFUND_REQUESTED` below 0; a mismatch (prices changed under the form) → `422` at `settlement`. `payments` (one row per method, any but `CREDIT_BALANCE`) only with `CUSTOMER_PAYS` (`400`); above the difference → `409 OVER_PAYMENT`. The rest is due: a walk-in must pay in full (`422`); a customer's due checks the credit limit as at the POS (staff → `422`, Manager/Admin → `422` at `confirmOverLimit` until confirmed).
- A walk-in owed money (difference below 0) must be added as a customer: `newCustomer { name, phone }` (`400` without it). A phone that already belongs to a customer uses that customer (an inactive one → `400`).
- Issue lines: active products; staff can't go below cost (as at the POS); not enough saleable stock → `409 INSUFFICIENT_STOCK` at `issueLines.i.qty`.
- Saving: good returns go back to saleable stock and faulty ones to damaged stock at the sale line's unit cost (`EXCHANGE_IN`); each faulty line makes a held damage record (source `EXCHANGE`); issue lines go out at the average cost (`EXCHANGE_OUT`). With a customer, an `EXCHANGE_DIFF` ledger entry (debit when they pay, credit when owed); money paid now makes money receipts `MR-…` allocated to `EXCHANGE` (`PAYMENT_IN` credit, none for a walk-in). `REFUND_REQUESTED` opens a refund `RFD-…` for the amount owed and notifies the Admins.
- Void (Admin): refused while its refund is `REQUESTED` or `APPROVED`, while one of its receipts pays other documents or holds credit, or while one of its damage records is no longer held (`422`). Otherwise stock, damage records, ledger entries and receipts are all reversed, the sale lines can come back again, and the customer's credit may not go below 0 (`422`).
- Customer receipts can pay an exchange's due: `allocations[].docType: EXCHANGE`.

Refund rules (M2, FR-A5-04): a refund always has a customer. While `REQUESTED` or `APPROVED` it holds that much of the customer's credit, so the credit can't be used twice; a rejected refund frees it. Customer credit = money received − what it paid against opening dues, sales and exchanges + what exchanges owe the customer − refunds requested or approved.

```json
POST /sales
{ "date":"2026-12-03", "customerId":null, "walkIn":{ "name":"Rahim", "phone":"01711000000" },
  "items":[{ "productId":"…", "qty":"2", "unitPrice":"350.00", "discount":"0.00" },
           { "productId":"…", "qty":"12.5", "unitPrice":"28.00", "discount":"0.00" }],
  "discount":"0.00", "vatRate":"0", "extraCharges":"0.00",
  "payments":[{ "method":"CASH", "amount":"1050.00" }] }
→ 201 { "success":true, "data":{ "id":"…", "saleNo":"SAL-2026-000318", "total":"1050.00", "paymentStatus":"PAID" } }
→ 409 INSUFFICIENT_STOCK  details:[{ "path":"items.1.qty", "available":"3.000" }]
→ 422 BUSINESS_RULE "Walk-in sales must be paid in full"
```
The server recomputes every total and price. Client numbers are only a preview.

Sale rules (M2): `total = Σ(qty × unitPrice − line discount) − discount + VAT(taxable × vatRate, half-up) + extraCharges` (`documentTotals`). `vatRate` must be one of the allowed rates in settings (`400` at `vatRate`). A product once per sale; active customer and products; whole-number units take whole quantities. `listPrice` is the tier price (Retail → shop price, Distributor → wholesale); a different `unitPrice` sets `priceOverridden`; Showroom staff can't charge below the product's average cost (`400` at `items.i.unitPrice`). `payments` (≤ 10, methods except `CREDIT_BALANCE`): Σ above the total → `400`; the POS sends only what is kept and shows the change. Walk-in with a due → `422`. A distributor whose balance + due passes `creditLimit`: Showroom staff → `422`; Manager/Admin → `422` with `details:[{ path:"confirmOverLimit" }]` unless `confirmOverLimit: true`. Stock short on a line → `409 INSUFFICIENT_STOCK` at `items.i.qty` (the conditional stock update, so two counters can't sell the last unit). Saving posts `SALE_OUT` movements at the average cost (snapshotted as `items.unitCost`), a `SALE` ledger debit for a named customer (ref `SALE`, number `SAL-…`), and per payment line a money receipt `MR-…` (`payments`, `direction: IN`, `party: null` for a walk-in, allocated to the sale) with a `PAYMENT_IN` ledger credit for a named customer.

#### Damage, supplier returns, expenses, reports [Inventory; expenses, dashboard and reports also in Engineering]
| Method | Path | Roles |
|---|---|---|
| POST | `/damages` `{ date, productId, qty, type, reason }`, Idempotency-Key | A M S (`damage.report`) |
| GET | `/damages`, `/damages/:id`, `/damages/report.pdf` · POST `/damages/:id/write-off` `{ reason }`, `/damages/:id/restore` `{ note? }` | A M (`damage.manage`) · A (`stock.adjust`) |
| POST | `/supplier-returns` `{ supplierId, date, lines:[{ damageId, qty, resolution }], note? }`, Idempotency-Key | A M (`damage.manage`) |
| POST | `/supplier-returns/:id/replacements` and `/supplier-returns/:id/credit` `{ date, lines:[{ damageId, qty }], note? }`, Idempotency-Key | A M (`damage.manage`) |
| GET | `/supplier-returns` `?q&supplierId&state&status&from&to`, `/supplier-returns/:id`, `/supplier-returns/:id/pdf` (slip) | A M (`damage.manage`) |
| POST | `/supplier-returns/:id/void` `{ reason }` | A (`records.void`) |

Supplier return rules (M2, FR-A6-02/03):
- `resolution` is `REPLACE` or `CREDIT`. Lines come from `HELD` damage records, each once (`400`). More than is still held (`qty − returnedQty`) → `409 OVER_RETURN` at `lines.i.qty`. A record that is no longer held, an inactive supplier, a part unit of a whole-number unit, a future date or a date before the damage → `400`.
- Saving takes each line out of damaged stock (`SUPPLIER_RETURN`) at the damage record's `unitCost` and raises its `returnedQty`; a record returned in full becomes `RETURNED_TO_SUPPLIER`. `CREDIT` lines are credited at once at our cost (qty × unit cost): one `SUPPLIER_CREDIT` ledger debit, which lowers what we owe the supplier.
- `replacements` takes replacement qty into saleable stock (`REPLACEMENT_IN`) at the same cost. `credit` turns open replace qty the supplier won't replace into credit at cost (another `SUPPLIER_CREDIT`; parts add up to the line's cost exactly). Lines of `0` are skipped, at least one must be above 0 (`400`); more than is still open (`qty − replacedQty − creditedQty`) → `409 OVER_RETURN` at `lines.i.qty`; a voided return → `422`.
- `state`: `SETTLED` when nothing is open, `PARTLY_SETTLED` once some replace qty came or was credited, else `SENT`.
- Void (Admin, reason 3–300): refused once any replacement was received, or if a returned damage record has since been written off or restored (`422`). It puts the goods back into damaged stock, lowers the records' `returnedQty` (back to `HELD`) and reverses the credit.
- The view is `{ id, returnNo, date, supplier{id,code,name}, value, creditAmount, openLines, state, status, createdBy, lines[{ damage{id,damageNo,type}, product{id,code,name,unit}, qty, unitCost, value, resolution, replacedQty, creditedQty, openQty, creditAmount }], settlements[{ kind: REPLACEMENT|CREDIT, date, lines[{ damageNo, productCode, qty, amount }], note, by, at }], note, void{reason,by,at}?, createdAt }`. The slip shows unit cost, line value, what we ask for, and the credit.
| CRUD | `/expenses`, `/expense-categories` | A M. *(2026-12-22, M6, Inventory)* As the Engineering rows below, with these differences: `expenses.manage` is Admin and Manager; void is Admin (`records.void`); there is no system category (all five seeded ones can be renamed or switched off, and any active one can be picked) and no `payrollRun` in the view |
| GET/POST · PATCH | `/expense-categories` · `/expense-categories/:id` `{ name?, isActive? }` | *(2026-12-21, M6, Engineering)* A (`expenses.manage`). GET: `[{ id, name, isSystem, isActive }]`, active first, then by name. POST `{ name }` (1–60) → 201. A name already used → `409 DUPLICATE` at `name`. PATCH renames or switches a category off or on; the system `Salary` category → `422`. Categories are never deleted |
| GET/POST | `/expenses` | *(2026-12-21, M6, Engineering)* A (`expenses.manage`). POST `{ date, categoryId, amount, method, note? }` + Idempotency-Key → 201 `EEX-YYYY-NNNNNN`. Amount above 0; method any but `CREDIT_BALANCE`; date not in the future; category active and not `Salary` (payroll posts that one), else `400` at the field. GET `?q&categoryId&method&status&from&to&page&limit`, newest first; `q` matches the start of the number or any part of the note. View: `{ id, expenseNo, date, category{id,name,isSystem}, amount, method, note, payrollRun{id,month}?, status, void{reason,by,at}?, createdBy, createdAt }` |
| GET · POST | `/expenses/:id` · `/expenses/:id/void` `{ reason }` | *(2026-12-21, M6, Engineering)* Void: A (`records.void`), reason 3–300. Already voided → `422`; payroll's Salary expense → `422` (it belongs to its paid month). Voided expenses stay listed and drop out of totals |
| GET | `/dashboard` | A M full · S daily. *(2026-12-22, M6, Inventory)* `reports.daily`. `{ date, today{ sales{count,total}, purchases{count,total} }, full }`: today's active sales and purchases (voided ones never count), `total` as on the documents, VAT included. `full` is `null` for Showroom staff (owner: their daily view is the Daily report) and for Admin and Manager (`reports.all`) is `{ openingLocked, customerDues{ total, customers, top[≤5]{id,code,name,balance} }, supplierDues{ total, suppliers, top[≤5] }, lowStock{ count, items[≤5]{id,code,name,unit,stockQty,minStock} }, topProducts{ from, items[≤5]{id,code,name,unit,qty,amount} } }`. Dues add up the positive cached balances (advances left out), largest first. Low stock is active products at or below a minimum above 0 (as the Low stock page), the emptiest first. Top products (owner): this month, the 1st to today, by net sales amount: each sale line's total less the part since returned on an exchange; goods issued on an exchange are not counted |
| GET | `/dashboard` (Engineering) | *(2026-12-21, M6)* A (`reports.all`). `{ date, openingLocked, jobs{ open, byState{RECEIVED,PARTLY_DELIVERED,DELIVERED,INVOICED}, uninvoicedChallans{count,value} }, receivables{ total, customers, overdue{count,amount}, top[≤5]{id,code,name,balance} }, payables{ total, suppliers }, attendance{ dayKind, holidayName, employees, present, late, absent, onLeave, notCheckedIn, pendingCheckIns, pendingLeave } }`. Open jobs are active orders not yet Paid. A challan not yet on an invoice is valued at its order lines' rates. Receivables and payables add up the positive cached party balances (advances left out); an invoice is overdue when its due date has passed and it isn't paid. Attendance counts today's records for everyone on the books (as the daily list); "not checked in" is those with no record, on a workday only. Pending counts are all check-ins and leave requests waiting for approval |
| GET | `/reports/daily?date=` | A M S (`reports.daily`). *(Inventory, 2026-12-22)* The counter day (owner), the same for every role, no costs: `{ date, sales{ rows[{ id, saleNo, customer{id\|null,code\|null,name}, vat, total, paid }], count, vat, total }, received{ byMethod[{ method, count, amount }], total }, exchanges{ count, difference }, refunds{ count, amount } }`. Active documents dated that day; `received` is the active IN payments (counter, later receipts, exchange top-ups; not customer credit used); `refunds` the refund payouts. `/reports/daily/export?date&format` gives the same as Excel (Sales and Received sheets) or PDF (`daily-<date>.<ext>`) |
| GET | `/reports/{sales,sales-by-category,purchases,stock,exchanges,damages,customer-dues,supplier-dues,expenses,profit-loss}?from&to` | A M (Inventory, `reports.all`). *(2026-12-22, M6)* `from ≤ to` BizDates, another name → `400`; active documents dated in the range. **sales** `rows[{ id, saleNo, date, customer, net, vat, total, paid }], totals{ count, net, vat, total, paid }` (`net = total − vat`). **sales-by-category** (owner) `rows[{ id, name, qty, amount }], total`: sale line totals less what came back on exchanges in the range (its share of the line) plus replacements, no VAT, largest first. **purchases** `rows[{ id, purchaseNo, date, supplier, supplierInvoiceNo, vat, total, paid }], totals`. **stock** as Engineering's, saleable stock only. **exchanges** `rows[{ id, exchangeNo, date, saleNo, customer, returned, issued, difference, settlement }], totals`. **damages** `rows[{ id, damageNo, date, product{id,code,name,unit}, type, source, qty, value, state }], totals{ count, value }` at the cost kept on each. **customer-dues / supplier-dues** as Engineering's receivables / payables. **expenses** as Engineering's. **profit-loss** `{ sales{count,amount}, replacements{count,amount}, returns{count,amount}, netSales, costOfGoods{ sold, issued, returned, amount }, grossProfit, damageWrittenOff, expenses[{id,name,amount}], expensesTotal, netProfit }`, the rule in §5.3 |
| GET | `/reports/{receivables,payables,expenses,profit-loss,challan-cost,stock}?from&to` | A (Engineering, `reports.all`). *(2026-12-21, M6)* `from` and `to` are required BizDates, `from ≤ to`; another name → `400`. Money and quantities are decimal strings. **receivables / payables** (owner: period movement) `{ from, to, rows[{ id, code, name, opening, charged, paid, closing }], totals{ opening, charged, paid, closing } }`: from the party's ledger, `opening` is the balance before `from`, `paid` the payments in the range (net of their voids), `charged` everything else in it (invoices or bills net of voids, and an opening entry dated in the range), `closing = opening + charged − paid`; parties with all four zero are left out; by code. **expenses** `{ from, to, byCategory[{ id, name, count, amount }] (largest first), rows[{ id, expenseNo, date, category, method, note, amount }], total }`, active expenses only. **challan-cost** `{ from, to, rows[{ id, challanNo, date, customer{id,code,name}, order{id,orderNo}, invoiceNo\|null, cost }], total }`, active challans at the cost kept on their lines. **stock** (owner: movement + today's cost) `{ from, to, rows[{ id, code, name, unit, opening, in, out, closing, avgCost, value }], totalValue }` from the stock history (a product with no movement up to `to` is left out); `value = closing × the product's current avgCost`. **profit-loss** `{ from, to, revenue{invoices,amount}, challanCost{challans,amount}, billCost{lines,amount}, grossProfit, expenses[{ id, name, amount }], expensesTotal, netProfit }`, the rule in §5.3 |
| GET | `/reports/:name/export?format=xlsx\|pdf&from&to` | as above. *(Inventory, 2026-12-22: the same files; the stock PDF leaves out average cost, as Engineering's)* *(Engineering, 2026-12-21)* Excel (`<name>-<from>-to-<to>.xlsx`, streamed) has the rows with numeric money and quantity cells and a total row (expenses: a By category sheet and an Expenses sheet; P&L: one line per row). The A4 PDF has the period, the same table and its totals |

#### Engineering (Admin) [Engineering]
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/customer-orders` | `{ kind:"PO"\|"DIRECT", customerPoNo?, poDate?, customerId, title, siteAddress?, deliveryDate?, note?, lines:[{ lineType:"GOODS"\|"SERVICE", productId?, description?, unitLabel?, qty, rate }] }` (1–200 lines). POST needs Idempotency-Key → 201. A PO needs `customerPoNo` and `poDate`; a DIRECT job drops them. GOODS lines need an active `productId` (description defaults to the product name, unit to the product's unit; whole units unless the unit allows decimals); SERVICE lines need `description` and `unitLabel`. The customer must be active. `409 DUPLICATE` (`customerPoNo`) when the customer already has that PO number. GET `?q&customerId&state&kind`, newest first; `q` matches the start of the order or PO number, or any part of the title |
| GET/PATCH | `/customer-orders/:id` | GET adds `lines[].deliveredQty/remainingQty/invoicedQty`, `attachments[]` and `editable`. PATCH takes any create field. Once anything is delivered or invoiced only `note` may change, else `422 BUSINESS_RULE` |
| POST | `/customer-orders/:id/attachments` | multipart `file`: pdf, jpg or png by extension, ≤ 10 MB, at most 10 per order → 201 with the order |
| GET | `/customer-orders/:id/pdf` | PO / direct job summary with delivered/remaining |
| POST | `/challans` | `{ orderId, date, deliveryAddress?, receivedByName?, vehicleNo?, lines:[{ orderLineId, qty }] }` (1–200 lines, each order line once) Idempotency-Key → 201; `409 INSUFFICIENT_STOCK` (details `[{ path: productId, available, requested }]`) or `409 OVER_DELIVERY` (`lines.N.qty`, "Only X left to deliver."), see §5.10. Only GOODS order lines; whole units unless the unit allows decimals (`400`). A voided order → `422` |
| POST | `/challans/:id/void` (`{ reason }`) | `records.void`. Puts the goods back in Engineering stock and takes them off the order's delivered quantity; on an invoice → `422 BUSINESS_RULE` "Void the invoice first"; again → `422` |
| GET | `/challans`, `/challans/:id`, `/challans/:id/pdf` | `?q&orderId&customerId&from&to&status&invoiced` (`invoiced=false`: not yet on an invoice), newest first; `q` matches the start of the challan number. The view has the lines' `unitCost` (avgCost at save) and `costValue`; the PDF is a delivery note without prices, with received-by and signature lines |
| POST | `/eng-invoices` | `{ orderId, date, dueDate?, challanIds[], serviceLines:[{ orderLineId?, description, unitLabel, qty, rate }], discount, vatRate, note? }` Idempotency-Key → 201. At least one challan or service line. Challans must be active, of the order and not yet invoiced (`400` at `challanIds.N`); each challan line becomes a GOODS line at the order line's rate. A service line with `orderLineId` must be a SERVICE line of the order, at most what is left to invoice (`400` "Only X left to invoice"); without it, it is an extra service. `vatRate` must be an allowed rate in settings; discount ≤ subtotal; `dueDate` ≥ `date`. Totals by `documentTotals` (half-up). Saving claims the challans, adds to the order's `invoicedQty` (state Invoiced when every line is billed) and posts an `ENG_INVOICE` ledger debit for the total (none for a zero total). Another invoice claiming the same challan meanwhile → `422` |
| GET | `/eng-invoices`, `/eng-invoices/:id`, `/eng-invoices/:id/pdf` | `?q&orderId&customerId&paymentStatus&status&from&to`, newest first; `q` matches the start of the invoice number. Rows `{ id, invoiceNo, date, dueDate, order, customer, total, paidAmount, due, paymentStatus, status, createdBy }`; one adds `lines[{ id, lineType, orderLineId, challan, description, unitLabel, qty, rate, amount }], challans[], subtotal, discount, vatRate, vatAmount, note, void?, createdAt`. Payments go through `/payments` |
| POST | `/eng-invoices/:id/void` (`{ reason }`) | `records.void`. Reverses the ledger entry (`VOID_REVERSAL`), frees its challans and takes its quantities off the order. With money allocated (`paidAmount > 0`) → `422`; again → `422` |
| POST | `/vendor-orders` (PO issued) | Idempotency-Key · `{ supplierId, orderId?, date, expectedDate?, lines:[{ lineType, productId?, description?, unitLabel?, qty, rate }], vatAmount, terms? }` → 201, a **Draft**, number `PO-YYYY-NNNNNN` (year of `date`). Lines 1–200. GOODS with `productId`: an active Engineering product (whole units where the unit needs it; description and unit default from it), received through stock receipts; GOODS without one is site material (not stock); SERVICE is free text and has no product. Without a product, `description` and `unitLabel` are required. `expectedDate` ≥ `date`; an inactive supplier or a voided job → `400`. `total` = Σ qty × rate + `vatAmount` |
| GET | `/vendor-orders`, `/vendor-orders/:id`, `/vendor-orders/:id/pdf` | `?q&supplierId&orderId&state&from&to`, newest first; `q` matches the start of the PO number. Rows `{ id, poNo, date, expectedDate, supplier, order, total, state, createdBy }`; one adds `lines[{ id, lineType, product, description, unitLabel, qty, rate, amount, billedQty, receivedQty }], subtotal, vatAmount, terms, issuedAt, cancel?, createdAt` |
| PATCH | `/vendor-orders/:id` | any create field; a Draft only (`422` once issued or cancelled) |
| POST | `/vendor-orders/:id/issue` | Draft → Issued (locked). Again, or cancelled → `422` |
| POST | `/vendor-orders/:id/cancel` (`{ reason }`) | Draft or Issued with nothing billed or received → Cancelled; otherwise `422` "Bills or stock receipts are made from this PO. Void them first." |
| POST | `/bills` | Idempotency-Key · `{ supplierId, vendorOrderId?, orderId?, supplierBillNo?, date, dueDate?, lines:[{ vendorOrderLineId?, description, qty, rate }], vatAmount }` → 201, number `BILL-YYYY-NNNNNN`. A PO must be issued (a draft or cancelled PO → `400` at `vendorOrderId`) and be the supplier's (else `400` at `supplierId`); a line with `vendorOrderLineId` (needs `vendorOrderId`) bills at most what is left on that PO line (`400` "Only X left to bill"); a line without one is extra (e.g. transport). `orderId` defaults to the PO's job. Saving adds to the PO's `billedQty` (state Partly billed / Billed) and posts a `BILL` credit to the supplier for the total (none for a zero total). A concurrent bill taking the same quantity is refused |
| GET | `/bills`, `/bills/:id`, `/bills/:id/pdf` | `?q&supplierId&vendorOrderId&orderId&paymentStatus&status&from&to`, newest first; `q` matches the start of our bill number or of the supplier's. Rows `{ id, billNo, supplierBillNo, date, dueDate, supplier, vendorOrder, order, total, paidAmount, due, paymentStatus, status, createdBy }`; one adds `lines[{ id, vendorOrderLineId, description, qty, rate, amount }], subtotal, vatAmount, attachments[], void?, createdAt` |
| POST | `/bills/:id/attachments` | multipart `file` (pdf, jpg, png, ≤ 10 MB), at most 10 per bill; read back through `GET /files/:id` (`eng.manage`) |
| POST | `/bills/:id/void` (`{ reason }`) | `records.void`. Reverses the ledger entry and takes its quantities off the PO. With money allocated (`paidAmount > 0`) → `422`; again → `422` |
| POST | `/payments` | Idempotency-Key · Admin only (`payments.in`; OUT also `payments.out`). IN: `{ direction:'IN', customerId, date, method, amount, reference?, note?, allocations:[{ docType:'ENG_INVOICE'\|'OPENING', docId, amount }] }` → money receipt `EMR-…`; OUT: `{ direction:'OUT', supplierId, …, allocations:[{ docType:'BILL'\|'OPENING', docId, amount }] }` → payment voucher `EPV-…`. Rows at 0 are dropped; the same document twice → `400`. Σ allocations > amount → `400`; `CREDIT_BALANCE` not fully allocated → `400`. More than a document's due, or than the credit/advance → `409 OVER_PAYMENT`; another party's or a voided document, a date before it, or `OPENING` before the lock → `400`. Sets the document's `paidAmount`/`paymentStatus`; an invoice paid makes its job Paid once every active invoice of a fully invoiced job is paid |
| GET | `/payments`, `/payments/:id`, `/payments/:id/pdf` | as in Inventory, but `?direction` defaults to `IN` and `party` is never null. `allocations[].no` is the invoice or bill number, "Opening due" or "Opening payable". The PDF is a money receipt or payment voucher (FR-B7-02) |
| GET | `/payments/customer-dues?customerId` · `/payments/dues?supplierId` | `{ customer{id,code,name,phone,isActive}, balance, credit, opening{due,paid,left}?, invoices[{ id, invoiceNo, date, order{id,orderNo,title}, total, paidAmount, due }] }` · `{ supplier{id,code,name,isActive}, balance, advance, opening{payable,paid,due}?, bills[{ id, billNo, supplierBillNo, date, total, paidAmount, due }] }`; active documents with a due, oldest first; `opening` only after lock and while some is unpaid |
| POST | `/payments/:id/void` (`{ reason }`) | `records.void`. Invoices and bills it paid become due again (a Paid job goes back to Invoiced); its ledger entry is reversed. Its credit or advance already used by a `CREDIT_BALANCE` payment → `422`; again → `422` |

#### Assets (Admin) [Engineering]
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/assets` | `?q&type&status&holderId` · `{ tagNo, name, type, serialNo?, notes? }` |
| GET | `/assets/:id` | `{ id, tagNo, name, type, serialNo, status, holder{id,code,name}?, heldSince, notes, history[{ employee{id,code,name}, from, to, note }] (newest first), createdAt }`; the list rows have no `notes` or `history`. `q` matches the tag or serial (prefix) or the name |
| PATCH | `/assets/:id` | details, or `status` IN_STORE / IN_REPAIR / SOLD / LOST; changing the status while someone holds it → `422` "Return it first"; a tag already used → `409 DUPLICATE` |
| POST | `/assets/:id/assign` | `{ employeeId, date, note? }`: only from In store. Already held → `409 DUPLICATE` "Return it first"; In repair, Sold or Lost → `422`; an inactive employee → `400` on `employeeId`; a future date, or one before the last return → `400` on `date` |
| POST | `/assets/:id/return` | `{ date, toStatus:"IN_STORE"\|"IN_REPAIR", note? }`: only from In use (else `422`); the date from `heldSince` to today (else `400`) |
| POST | `/assets/import` · GET `/assets/export` | xlsx, columns Tag no, Name, Type, Serial no, Notes (the export adds Status, Holder, Since). A row whose tag exists updates its details; status and holders never come from a sheet |

#### HR [Engineering]
Showroom staff use the Engineering app as **E** (Employee) here; the showroom Manager is **M**.

| Method | Path | Roles | Notes |
|---|---|---|---|
| CRUD | `/employees` | A (M: read team) | incl. `managerId`, `selfCheckInAllowed`, `deviceUserId`. *(2026-12-17, M4)* Built Admin only (`attendance.all`): GET `?q&workUnit&active`, GET `/:id`, POST, PATCH (incl. `isActive`); no delete. View: `{ id, code, name, phone, email, designation, workUnit, manager{id,code,name}?, employmentType, gender, joinDate, exitDate, isActive, selfCheckInAllowed, deviceUserId, assets[{id,tagNo,name}], createdAt }` (`assets` = held now). A PIN already used → `409 DUPLICATE` on `deviceUserId`; a bad manager → `400` on `managerId`. *(2026-12-17, M5)* GET `/employees` and `/:id` also on `attendance.team`: a Manager reads the employees whose manager is their linked employee, plus themself (none when unlinked), without `assets` (always `[]`, SC-4); another employee → `404`. Writes stay on `attendance.all` |
| GET | `/attendance/me/today` | linked employee | `{ status, checkInAt, checkOutAt, approval, canCheckIn, canCheckOut }`. *(2026-12-19, M5)* Built on `attendance.self` as `{ linked, date, dayKind, holidayName, selfCheckInAllowed, day: AttendanceView \| null, canCheckIn, canCheckOut }`; an unlinked login gets `linked: false` (200), so `/me` can say "ask Admin" |
| POST | `/attendance/check-in`, `/attendance/check-out` | linked employee | server time; 422 if not allowed or already done. *(2026-12-19, owner)* A second tap is idempotent: 200 with today's card, nothing changed (app-flow.md §6.1). 422 `BUSINESS_RULE` when unlinked, inactive, self check-in off, or checking out before checking in. Both return the today view; each writes an `attendancePunches` row with the IP (prd §10 Q2: open, IP recorded). Late = check-in after office start + grace on a workday; `lateMinutes` counts from office start. Approval `PENDING` when `requireSelfApproval`, except an Admin's own day (`NOT_REQUIRED`, owner 2026-12-19) |
| GET | `/attendance` | A all · M team · S/E self | `?date` or `?from&to&employeeId&status&approval`. *(2026-12-19)* Also `&missingCheckOut=true`, `&page&limit` (range mode only). With `date`: one row per visible active employee on the books that day, `id: null` when nothing is saved yet. View `{ id, employee{id,code,name,designation}, date, dayKind, status, source, approval, approvalNote, checkInAt, checkOutAt, lateMinutes, workedMinutes, missingCheckOut, corrections[{by,at,reason}] }` |
| POST | `/attendance/:id/approve`, `/attendance/:id/reject`, `/attendance/approve-bulk` | A · M (team, not self) | *(2026-12-19)* On `attendance.team`. Reject needs `{ note }` (3+ chars); the day becomes `ABSENT` with the times kept (owner 2026-12-19) and the employee gets an in-app notification. A decided day → `409 ALREADY_DECIDED`; your own day → `422`; outside your team → `404`. Bulk `{ ids }` (≤ 200) → `{ approved, skipped }` (skipped = already decided) |
| PATCH | `/attendance/:id` | A | `{ checkInAt?, checkOutAt?, status?, reason }` (reason required). *(2026-12-19)* `null` clears a time. Without `status` it follows the times. Check-in on the day, check-out after it (≤ 24 h), neither in the future (`400`). Pushes `corrections[]` and audits `CORRECT`; a pending or rejected day becomes `APPROVED` |
| POST | `/attendance` | A | *(2026-12-19, M5)* Enter a day with no record yet: `{ employeeId, date, checkInAt?, checkOutAt?, status?, reason }` → 201, source `ADMIN`. A day already saved → `409 DUPLICATE` on `date`; a future date or one outside the employment → `400` |
| GET | `/attendance/report?month=` (+ `/export`) | A · M team | *(2026-12-19)* `{ month, days[{date,dayKind}], rows[{ employee, cells[status\|null], present, late, absent, onLeave, missingCheckOut, pending }] }` (present counts Late too). `/export?month&format=xlsx\|pdf`: Excel has the full grid (P L A LV H W), the A4 PDF the totals |
| CRUD | `/holidays` | A (others read) | *(2026-12-17, M5)* GET `?year` (required) → `[{ id, date, name }]` by date, on `attendance.self`; POST `{ date, name }`, PATCH `/:id` (either), DELETE `/:id` (no stock or money effect, so deleted, audited) on `attendance.all`. A date already used → `409 DUPLICATE` on `date` |
| GET / PUT | `/leave-types` / `/leave-types/:id` | any / A | *(2026-12-19, M5)* GET on `leave.self` → the five types `{ id, code, name, isPaid, annualQuota, carryForwardPct, maxConsecutive, allowsBackdating, allowsHalfDay, countsHolidays, accrualBasis, minServiceMonths, maxAccrual, genderRestriction, isActive }` in Labour Act order. PUT on `settings.manage`: any field but `code` (days in halves; `null` = no limit / anyone); a name already used → `409 DUPLICATE`. No create or delete: the seed inserts the types once and never overwrites Admin's edits |
| GET | `/leave-balances/me`, `/leave-balances?employeeId=` | self · A M | *(2026-12-19)* `?year` (default this year). `[{ leaveType{id,code,name,isPaid}, year, accrued, carriedIn, used, pending, available }]`; `available = accrued + carriedIn − used − pending`, `null` for unpaid. Types limited to one gender are left out for others. `/me` with no linked employee → `[]`. By employee on `leave.team`: outside the Manager's team → `404` |
| GET | `/leave-requests/preview` | linked employee | *(2026-12-19, M5, new)* The same query as applying, without saving → `{ chargedDays, available, year }`, or the same `400`/`422` applying would give |
| POST | `/leave-requests` | linked employee | `{ leaveTypeId, startDate, endDate, startSession, endSession, reason? }`. *(2026-12-19)* → 201 `PENDING` and an in-app note to the employee's manager's login (Admins when there is none). Sessions default to a full day; both dates in one year (`400`). `422` when: the login has no employee ("ask Admin"), the type is limited to another gender or needs more months of service, the start is in the past and the type doesn't allow back-dating, it overlaps pending or approved leave, it's longer than `maxConsecutive`, every day is a weekend or holiday, or the balance is short ("You have 2.5 days of Casual left."). Half days on a whole-day type → `400`. An Admin's own request is approved at once |
| GET | `/leave-requests` | self · M team · A all | *(2026-12-19)* `?status&employeeId&from&to&mine=true&page&limit`, newest first. View `{ id, employee{id,code,name}, leaveType{id,code,name}, startDate, endDate, startSession, endSession, chargedDays, reason, status, decisionNote, decidedAt, createdAt }` |
| POST | `/leave-requests/:id/approve`, `/leave-requests/:id/reject` (`{ note }`), `/leave-requests/:id/cancel` | M team / A · owner while pending | *(2026-12-19)* Approve re-checks the balance, adds to `used`, marks each charged day `ON_LEAVE` in attendance (a day already checked in stays Present, linked to the request) and notifies the employee. Reject needs a note (3+ chars) and notifies. Your own request → `422` (Admin decides it); outside the team → `404`; decided or cancelled → `409 ALREADY_DECIDED`. Cancel on `leave.self`: the owner while pending; approved leave only by Admin (`422` otherwise), which gives the days back and clears the attendance days |
| GET | `/leave-calendar?month=` | A · M team | *(2026-12-19)* Pending and approved requests overlapping the month, by start date, same view as the list |

#### Payroll (Admin only; every other role gets 403) [Engineering]
| Method | Path | Notes |
|---|---|---|
| GET | `/salary-structures` | *(2026-12-21, M5, new)* Every employee, active first: `[{ employee{id,code,name,designation,isActive}, structure: { basic, effectiveFrom, components[], gross, net, updatedAt } \| null }]` |
| GET/PUT | `/salary-structures/:employeeId` | `{ basic, effectiveFrom, components:[{ kind, name, amount }] }`. *(2026-12-21)* Money as decimal strings; basic above 0; up to 20 components; deductions above basic + allowances → `400`. PUT upserts and audits |
| GET/POST | `/payroll-runs` | `{ month:"2026-12" }` → DRAFT with lines pulled from attendance + leave. *(2026-12-21)* → 201. A month after the current one → `400`; already open → `409 DUPLICATE`. Lines: everyone employed some day of the month (join/exit dates) with a salary structure, pro-rated by days employed. A workday with no record yet counts as present, as do pending check-ins. GET lists `[{ id, month, state, workingDays, daysInMonth, lineCount, totalNet, approvedAt, paidAt, expenseNo }]`, newest month first |
| GET | `/payroll-runs/:id` | *(2026-12-21)* The summary plus `lines[{ employee, employedDays, basic, allowancesTotal, deductionsTotal, presentDays, absentDays, paidLeaveDays, unpaidLeaveDays, lateDays, absenceDeduction, adjustment, adjustmentNote, gross, net, components[] }]`, `pendingApprovals` (the month's pending check-ins), `skipped[]` (employed, no structure; drafts only) and `paid{date,method}` |
| PATCH | `/payroll-runs/:id/lines/:employeeId` | `{ adjustment, adjustmentNote }` (DRAFT only). *(2026-12-21)* Signed amount ("-500"); a non-zero one needs a note (3+ chars); a net below zero → `400`; not a draft → `422` |
| POST | `/payroll-runs/:id/regenerate`, `/payroll-runs/:id/approve`, `/payroll-runs/:id/mark-paid` (`{ date, method }`) | *(2026-12-21)* Regenerate (draft only, else `422`) rebuilds the lines and keeps each adjustment. Approve: draft → APPROVED (again → `409 ALREADY_DECIDED`; no lines or a net below zero → `422`). Mark paid: APPROVED → PAID (a draft → `422`, paid → `409`); `date` not in the future and not before the month (`400`); `method` any but `CREDIT_BALANCE`. It posts one Salary expense `EEX-…` for `totalNet` in the same transaction. No step notifies anyone |
| GET | `/payroll-runs/:id/pay-sheet.pdf`, `/payroll-runs/:id/payslips.pdf`, `/payroll-runs/:id/export.xlsx` | *(2026-12-21)* A4: the sheet is one row per person with the total in words; the slips are one page each. `Cache-Control: no-store`. Settings key `payroll` (`GET/PUT /settings/payroll`) holds the absence rule |

#### Files and health [Both]
| GET | `/files/:id` | permission checked through the owning record (`CUSTOMER_ORDER`, `BILL` → `eng.manage`; *(2026-12-23)* `COMPANY_LOGO` → `settings.manage`; other owners → 403 until built). Sent inline under its uploaded name with `nosniff`; stored as a random name in `APP_DATA_DIR/uploads` |
|---|---|---|
| GET | `/health` | public → `{ status, db, version }` |

### 6.5 Integration API (removed)

Removed on 2026-12-09 ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)). The apps have no API between them.
