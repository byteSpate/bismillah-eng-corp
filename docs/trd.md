# Technical Requirements (TRD)

> **Status:** v3, 2026-12-08: two standalone apps (Inventory, Engineering), no monorepo, see [ADR-0006](adr/0006-two-standalone-apps.md). v2 (2026-12-03) moved the stack to Express + MongoDB/Mongoose.
> This file covers the **technical "how"**: the exact stack and why, the directory layout, non-functional requirements, calculation and security rules, and the REST API contract.
> Sibling docs: *what* → [prd.md](prd.md) · boundaries, rendering, state, deployment → [architecture.md](architecture.md) · data → [schema.md](schema.md) · journeys → [app-flow.md](app-flow.md) · UI → [design-system.md](design-system.md)

---

## 1. Tech stack (binding)

Do **not** introduce other languages, frameworks or databases (no Python, PHP, Next.js, NestJS, Prisma or SQL) without a dated decision in [plan.md](plan.md).

The system is **two standalone apps**, Inventory and Engineering ([ADR-0006](adr/0006-two-standalone-apps.md)). Both use the stack below; each has its own client, server and database.

| Layer | Choice |
|---|---|
| Language | **TypeScript** (strict) everywhere |
| Repository | **One git repo, four independent projects**: `inventory/{server,client}` and `engineering/{server,client}`, plus each app's `shared/` source folder. **No Turborepo, no workspaces.** **pnpm** in each project, each with its own lockfile. |
| Runtime | **Node.js 22 LTS**. Host is the client's choice: a cPanel Node.js app or a VPS. |
| API | **Express 5**, REST + JSON; one server per app |
| Database | **MongoDB** replica set (transactions), **one database per app**: `bec_inventory`, `bec_engineering` |
| ODM / schema | **Mongoose** (latest major at scaffold time) |
| Validation | **Zod**, with schemas shared by an app's server and client through its `shared/` folder (`@shared/*`) |
| Server build | **tsup** (esbuild) bundles the server and its `@shared` imports into one `dist/` |
| Auth | JWT in httpOnly cookies (`jsonwebtoken`), passwords with **bcryptjs**; per app, no SSO. Server-to-server calls use a service key. |
| Frontend | **React 19 + Vite**, **React Router 7** (SPA mode) |
| Server state | **TanStack Query 5** |
| Forms | **React Hook Form** + Zod resolver |
| UI | **Tailwind CSS 4** + **shadcn/ui** (Base UI) + **Remix Icon**, i.e. the HRMS component base, in each client's `src/ui` (`@ui`) |
| Toasts / dates | **sonner** / **date-fns** + `@date-fns/tz` (Asia/Dhaka) |
| PDF / Excel / mail | **pdfkit** / **exceljs** / **nodemailer** (SMTP) |
| Logging | **pino** |
| Tests | **Vitest** + **Supertest** + **mongodb-memory-server** (replica-set mode); **Playwright** for UI smoke |

## 2. Why this stack

| Decision | Reason |
|---|---|
| **Express, not NestJS** | It's the team's proven stack and already runs in production for the existing inventory apps. There's no deployment surprise, and the team can read every line. We get the structure Nest would have given through **fixed module conventions** (§3) and **mandatory middleware** (§6.2). |
| **MongoDB + Mongoose** | The team's existing inventory app (the base for Part A) is MongoDB/Mongoose, so its domain logic and patterns carry over. Mongoose gives schema enforcement, validation and indexes in code. Documents with line items (sale, purchase, challan) map naturally to embedded arrays. |
| **MongoDB transactions are required** | Stock, ledgers and payments change several collections at once. Each app uses a **replica set** (production, or local single-node `rs0`) and wraps every multi-collection write in `session.withTransaction()`. Nothing spans the two apps' databases; see §5.10 for the cross-app challan flow. |
| **Money and quantity as integers** | JS floats lose cents. Money is stored in **paisa** (integer) and quantity in **milli-units** (integer: 12.5 m → `12500`). The API speaks decimal strings; `@shared/units` converts. |
| **Vite + React SPA, not Next.js** | Internal logged-in tools with no SEO. Static files are served by the web server (LiteSpeed or Nginx) with zero Node cost; only each app's API is a Node process. |
| **Two standalone apps, no monorepo** | The owner wants each business as its own deployable app on its own subdomain, with room for an e-commerce app later ([ADR-0006](adr/0006-two-standalone-apps.md)). Inventory owns stock and exposes an integration API (§6.5). |
| **pdfkit, not Puppeteer** | Headless Chrome can't run on shared hosting; pdfkit is pure JS. |
| **No Redis, queues or in-process cron** | A cPanel host may stop the Node process when idle, and the client may pick one. Scheduled work runs as cron → `node dist/cli.js <job>` on either kind of host. |

## 3. Directory layout

```
bismillah-eng-corp/
├─ docs/                                 all docs, for both apps
├─ inventory/                            Inventory app (inventory.<domain>)
│  ├─ shared/                            TS source only, no package.json; imported as @shared/*
│  │                                     zod schemas, enums, PERMISSIONS, units, calc, date helpers, error codes,
│  │                                     integration/ (contract of /api/integration/v1, copied to engineering)
│  ├─ server/                            Express 5 (own package.json, lockfile, tsconfig, tsup build)
│  │  └─ src/
│  │     ├─ server.ts                    entry (→ dist/server.js)
│  │     ├─ app.ts                       express app: middlewares, /api router, error handler
│  │     ├─ cli.ts                       cron entry: node dist/cli.js <job>
│  │     ├─ config/                      env (zod-validated), constants
│  │     ├─ middlewares/                 authenticate, authenticateService, authorize, validate, idempotency, requestId, errorHandler, notFound
│  │     ├─ lib/                         db (connect, withTx), errors (AppError + codes), pdf/, excel/, mail, storage, sequence, logger, pagination
│  │     ├─ routes.ts                    mounts every module router (one line each)
│  │     ├─ jobs/                        stock-integrity, keep-warm
│  │     └─ modules/
│  │        ├─ auth/ users/ settings/ notifications/ audit/ files/ service-keys/
│  │        ├─ products/ categories/ units/ stock/ opening/ customers/ suppliers/ ledger/
│  │        ├─ purchases/ sales/ payments/ exchanges/ refunds/ damages/ supplier-returns/ expenses/ reports/ dashboard/
│  │        └─ integration/              /api/integration/v1: products read, stock issues + reverse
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
│  ├─ shared/                            own schemas, enums, PERMISSIONS + copied units, calc (money), errors, integration/
│  ├─ server/src/modules/
│  │     auth/ users/ settings/ notifications/ audit/ files/
│  │     customers/ suppliers/ ledger/ payments/ expenses/ reports/ dashboard/
│  │     customer-orders/ challans/ eng-invoices/ vendor-orders/ bills/ assets/
│  │     employees/ attendance/ leave/ holidays/ payroll/
│  │     inventory-client/                calls Inventory's integration API (the only code that does)
│  │  jobs/                              attendance-close-day, leave-year-rollover, challan-stock-retry, keep-warm
│  └─ client/                            same shape as inventory/client
└─ tools/                                check-shared-copies (CI), lint-ds (design-system lint)
```

- **Every feature folder** in a server has the same files: `<name>.model.ts` (Mongoose schema + indexes), `<name>.service.ts` (business logic; the only place that touches models), `<name>.controller.ts` (thin), `<name>.routes.ts` (router + middleware per route), `<name>.pdf.ts` (only if it prints).
- **Copied files.** `tools/check-shared-copies` holds the list of files that must be identical in both apps (money `units`, money parts of `calc`, error envelope, `integration/` contract, `client/src/ui/**`, tsconfig/eslint/prettier base). Inventory's copy is the original: change it there, then copy.
- **No cross-imports.** Nothing in `engineering/` imports from `inventory/` or the reverse; only copies.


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
5. Files go to local disk under `APP_DATA_DIR` (outside the web root), never to Cloudinary or S3. Each app has its own `APP_DATA_DIR`.
6. **Each app is deployed on its own:** its client's `dist/` to its subdomain's web root, its server as its own Node app at `/api` on the same subdomain.

### 5.2 Data and consistency
- **Every multi-collection write** runs in `withTx(async (session) => …)` (`session.withTransaction`, majority write concern, one retry on `TransientTransactionError`).
- **Stock out is conditional and atomic:**
  `Product.findOneAndUpdate({ _id, stockQty: { $gte: qty } }, { $inc: { stockQty: -qty } }, { session, new: true })`. If it returns `null`, that's `INSUFFICIENT_STOCK` and the whole transaction aborts.
- **`StockService` is the only writer of stock** (movement + product counters). **`LedgerService` is the only writer of ledger entries.**
- **Document numbers** come from the `counters` collection: `findOneAndUpdate({ _id:'SAL-2026' }, { $inc:{ seq:1 } }, { upsert:true, new:true, session })`.
- **Idempotency:** `POST` sale/payment/exchange/challan/receipt require the `Idempotency-Key` header. The stored response is replayed for 48 h (TTL index).
- **Editing documents:** a document with stock or money effect is never edited after save. It is **voided** (with a reason) and re-entered. Voiding writes reversing movements and ledger entries.
- **Per app.** All of the above holds inside each app's own database. Inventory's `StockService` is the only writer of stock in the whole system; each app has its own `LedgerService`.

### 5.3 Calculations (one implementation, `@shared/calc`)
- All math is in integers (paisa, milli-units). Percentages are rounded **half-up** to the paisa at line, discount, VAT and total.
- **Sale:** `subtotal = Σ(qty × unitPrice − lineDiscount)`; `taxable = subtotal − discount`; `vat = taxable × vatRate%`; `total = taxable + vat + extraCharges`.
- **Purchase landed cost:** header discount and other charges are split across lines in proportion to line value. VAT is excluded from cost.
- **Stock valuation: moving weighted average.** `avg = (qty×avg + inQty×inCost) / (qty+inQty)` on every IN. OUTs use the current `avgCost`. Good exchange-returns come back at the original sale's unit cost.
- **Profit and loss, Inventory (showroom):** net sales − COGS (Σ sale and exchange out-movements × unitCost) − expenses − damage written off. `CHALLAN_OUT` movements are **transfers to Engineering at cost**: they lower stock value but are not showroom COGS.
- **Profit and loss, Engineering:** invoiced revenue (net of VAT) − cost of challan goods (unit costs returned by Inventory) − bills − expenses (salary expense from payroll included).
- **Exchange difference** = new items − returned items (at the original sold price). If positive, the customer pays. If negative, it becomes customer credit, or a refund request that needs Admin approval.
- **Payment status:** paid 0 → `DUE`; partly paid → `PARTIAL`; paid ≥ total → `PAID`.
- **Attendance:** late if check-in > office start + grace (Asia/Dhaka).
- **Leave charged days:** inclusive days minus weekends/holidays (unless the type counts holidays), with halves as 0.5. Ported from HRMS.
- **Payroll:** `gross = basic + allowances`; `net = gross − deductions − absenceDeduction + adjustment`. `absenceDeduction = gross / daysInMonth × (absent + unpaid leave days)` when enabled in settings.

### 5.4 Time and format
- Server `TZ=Asia/Dhaka`. Instants are stored as UTC `Date`; business dates as a `'YYYY-MM-DD'` string (computed in Asia/Dhaka, so date ranges never shift).
- UI shows money as `৳ 1,23,456.00`, dates as `03 Dec 2026`, times as `9:07 AM`. The UI is in English, with strings kept in one place per feature.

### 5.5 Security
- **Passwords:** bcryptjs cost 12, min 8 chars, forced change at first login and after an Admin reset.
- **Lockout:** 5 failed logins → locked 15 min (stored on the user). The error is a generic `INVALID_CREDENTIALS` (no user enumeration).
- **Tokens:** access JWT (15 min) in cookie `bec_at`, and an opaque refresh token (7 days, stored hashed, **rotated on every use**, reuse → revoke all) in `bec_rt`. Both are `HttpOnly; Secure; SameSite=Strict`. A `tokenVersion` on the user ends sessions after a password, role or active-status change.
- **CSRF:** same origin + SameSite=Strict + required header `X-Requested-With: bec` on non-GET requests.
- **Default deny:** every route must call `authorize('<permission>')`. A test walks the Express router and fails if any route lacks it.
- **Row scope** (Manager → team, Staff/Employee → self) is applied in services and never trusted from the client.
- **Payroll and assets** are Admin-only at the route level, and e2e tests assert 403 for every other role.
- **Mongo injection:** all input passes Zod first, and `express-mongo-sanitize`-style stripping of `$`/`.` keys is applied in the validate middleware. Raw `req.query` is never passed into a query.
- **Uploads:** pdf/jpg/png/xlsx only, ≤ 10 MB, random names, stored outside the web root, downloaded through an authenticated route.
- **Excel:** imports read values, not formulas. Exports escape cells starting with `= + - @`.
- **Secrets** live only in the host's environment settings (cPanel Node app env, or an env file outside the repo on a VPS). `.env` is never committed (the old inventory repo did commit it, see plan.md). Each app has its own secrets; neither holds the other's database credentials.
- **Service keys** (server-to-server): random 32-byte keys, shown once, stored hashed (SHA-256) in Inventory's `serviceKeys`, sent as `X-Service-Key` over HTTPS only. Each key has its own permissions and can be revoked. Engineering keeps its key in its env (`INVENTORY_SERVICE_KEY`).
- **Audit log** for create, void, approve, reject, correct, lock and failed login.

### 5.6 Logging and errors
- pino JSON logs to `APP_DATA_DIR/logs`, kept for 14 days. Every request has a `requestId` (also in the `X-Request-Id` header and in error bodies).
- 500 responses never include stack traces.

### 5.7 PDFs and Excel
- One pdfkit kit: A4, a header (logo, company, BIN, document title, number, date), a table that repeats its header on each page, a totals block, the amount in words, and a page x/y footer. Embedded fonts: Inter + Noto Sans Bengali.
- Excel via exceljs streaming, with frozen header rows and numeric money columns.

### 5.8 Attendance machine (later; designed now)
- Reserved routes: `/api/iclock/cdata` and `/api/iclock/getrequest` (ZKTeco ADMS push). The device is matched by serial number, and `PIN → employee.deviceUserId`.
- Punches go to `attendancePunches` (source `MACHINE`), and the same `recomputeDay()` used for self check-in builds the day. Machine days need no approval; machine times win over self punches.

### 5.9 Testing
- **Unit:** every function in `@shared/calc`, plus stock, ledger, leave and payroll services.
- **API e2e** per module in each app: happy path, 400, 401, and 403 per role. **Race test:** two parallel sales of the last unit → exactly one succeeds; also a sale and a challan stock issue racing for the last unit.
- **Integration contract tests:** Inventory tests `/api/integration/v1` (service key, idempotent replay, reverse by key, `ALREADY_REVERSED`). Engineering tests its `inventory-client` against a fake server, including timeouts → `PENDING_STOCK` and retries.
- **Cross-app e2e** (M7): both servers against two test databases, PO → challan → stock lowered in Inventory → void → stock restored.
- **UI smoke** (Playwright): Inventory: login, sale, exchange. Engineering: PO → challan → invoice → payment, leave apply/approve, payroll run.
- **CI gate:** per project typecheck, lint, tests and the route-permission check; plus `lint-ds` and `check-shared-copies` for the repo.

### 5.10 Challan stock across two apps
There is no transaction across the two databases. A challan is saved in Engineering as `PENDING_STOCK`, then Engineering calls `POST /api/integration/v1/stock/issues` with `Idempotency-Key = challan _id`:
- success → store `stockIssueId` and line unit costs, status `ISSUED`;
- `409 INSUFFICIENT_STOCK` → `STOCK_REJECTED`, nothing issued;
- timeout / network error / 5xx → stays `PENDING_STOCK`; the `challan-stock-retry` job (every 5 min) and a "Retry" button repeat the same call, and Inventory replays the stored result.

Cancel (`PENDING_STOCK`) or void (`ISSUED`) moves the challan to `PENDING_REVERSE` and calls `POST /stock/issues/by-key/:idempotencyKey/reverse`; on success it becomes `CANCELLED` / `VOIDED`, otherwise the same job finishes it. Only `ISSUED` challans can be invoiced.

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
| 403 | `FORBIDDEN`, `ACCOUNT_LOCKED`, `PASSWORD_CHANGE_REQUIRED` |
| 404 | `NOT_FOUND` (also for rows outside the caller's scope) |
| 409 | `DUPLICATE`, `INSUFFICIENT_STOCK`, `OVER_RETURN`, `OVER_DELIVERY`, `OVER_PAYMENT`, `ALREADY_DECIDED`, `OPENING_LOCKED`, `ALREADY_REVERSED` (integration: a stock issue for a key that was already reversed), `STOCK_NOT_CONFIRMED` (Engineering: invoicing a challan that isn't `ISSUED`) |
| 422 | `BUSINESS_RULE` (e.g. a walk-in sale with dues) |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL` |
| 503 | `UPSTREAM_UNAVAILABLE` (Engineering: Inventory's integration API can't be reached for a read; writes go to `PENDING_*` instead) |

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
/api/integration/v1 router (Inventory only):
  authenticateService (X-Service-Key → key record) → authorize('integration.stock.issue') → idempotency → validate → controller
notFound → errorHandler (AppError | ZodError | Mongo duplicate key 11000 → 409 DUPLICATE | other → 500)
```

### 6.3 Permission keys (each app's `@shared/permissions.ts`)
- **Inventory:** `users.manage` `settings.manage` `products.read` `products.write` `opening.manage` `purchases.read` `purchases.write` `sales.create` `sales.read` `payments.in` `payments.out` `exchanges.create` `refunds.request` `refunds.decide` `damage.report` `damage.manage` `stock.adjust` `expenses.manage` `reports.daily` `reports.all` `records.void` `audit.read` `service-keys.manage`; service keys only: `integration.products.read` `integration.stock.issue`.
- **Engineering:** `users.manage` `settings.manage` `parties.manage` `payments.in` `payments.out` `expenses.manage` `reports.all` `records.void` `eng.manage` `assets.manage` `attendance.self` `attendance.team` `attendance.all` `leave.self` `leave.team` `leave.all` `payroll.manage` `audit.read`.

The role mapping follows [app-flow.md §2](app-flow.md#2-role-based-access-control).

### 6.4 Endpoints
Roles: **A** Admin · **M** Manager · **S** Showroom staff · **E** Employee. Each heading says which app serves the group: **[Inventory]**, **[Engineering]** or **[Both]** (each app has its own copy, with its own users and data).

#### Auth, me, notifications [Both]
| Method | Path | Roles | Body → Response |
|---|---|---|---|
| POST | `/auth/login` | public | `{ login, password }` → `{ user, mustChangePassword }` + cookies |
| POST | `/auth/refresh` | cookie | → 204 (rotates) |
| POST | `/auth/logout` | any | → 204 |
| POST | `/auth/change-password` | any | `{ currentPassword, newPassword }` → 204 |
| GET | `/auth/me` | any | `{ id, name, role, employeeId, permissions[] }` |
| GET | `/notifications`, `/notifications/unread-count` | any | own only |
| POST | `/notifications/:id/read`, `/notifications/read-all` | any | 204 |

#### Admin: users, settings, audit [Both]
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/users` | `{ employeeId?, phone, email?, role }` → temporary password returned once (`employeeId` in Engineering only) |
| PATCH | `/users/:id` | role, isActive |
| POST | `/users/:id/reset-password` | temporary password returned once |
| GET/PUT | `/settings/:key` | Inventory: `company`, `vat` · Engineering: `company`, `vat`, `attendance`, `payroll` |
| GET/POST | `/service-keys` · POST `/service-keys/:id/revoke` | **Inventory only.** `{ name, permissions[] }` → key returned once |
| POST | `/settings/company/logo` | multipart |
| GET | `/audit-logs` | `?entity&entityId&actorId&from&to` |

#### Catalog, opening, stock [Inventory]
| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/products` | A M S | `?q&categoryId&lowStock&active` (cost fields hidden from S) |
| GET | `/products/lookup` | A M S | `?q&tier=SHOP\|WHOLESALE` → ≤ 20 rows for the POS |
| POST/PATCH | `/products`, `/products/:id` | A M | `{ code, name, categoryId, unitId, buyPrice, shopPrice, wholesalePrice, minStock }` |
| GET | `/products/:id/movements` | A M | stock history |
| POST | `/products/import` · GET `/products/export` | A M | xlsx; import does a dry run first (`?commit=true` to save) |
| CRUD | `/categories`, `/units` | read A M S · write A M | |
| GET/PUT | `/opening` , `/opening/stock-lines` | A | lines `[{ productId, qty, unitCost }]`, DRAFT only |
| POST | `/opening/lock` | A | posts opening movements + ledger |
| POST | `/opening/changes` | A | after lock, `{ target, newValue, reason }` |
| GET/POST | `/stock-adjustments` | A | `{ date, reason, lines:[{ productId, countedQty }] }` |

#### Parties [Both, separate data]
| Method | Path | Roles |
|---|---|---|
| CRUD | `/customers` (`?q&type`) | Inventory: read A M S · write A M (S: quick-add at the POS). Engineering: A |
| GET | `/customers/:id/ledger` (`?from&to`), `/customers/:id/ledger.pdf` | Inventory: A M S / A M. Engineering: A |
| CRUD | `/suppliers` · GET `/suppliers/:id/ledger` | Inventory: A M (S read list). Engineering: A |

#### Purchases [Inventory]
| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/purchases`, `/purchases/:id`, `/purchases/:id/pdf` | A M S | `?supplierId&from&to&paymentStatus&receiveStatus` |
| POST | `/purchases` | A M | below |
| POST | `/purchases/:id/receipts` | A M | `{ date, lines:[{ itemId, qty }] }` |
| GET | `/purchases/pending` | A M | items not fully received |
| POST | `/purchases/:id/void` | A | `{ reason }` |

```json
POST /purchases
{ "supplierId":"…", "date":"2026-12-03", "supplierInvoiceNo":"SI-889",
  "items":[{ "productId":"…", "qty":"100", "unitCost":"42.50", "discount":"0.00" }],
  "discount":"50.00", "vatAmount":"0.00", "otherCharges":"300.00", "receiveNow":true,
  "payment":{ "amount":"2000.00", "method":"CASH" } }
→ 201 { "success":true, "data":{ "id":"…", "purchaseNo":"PUR-2026-000041", "total":"4500.00",
                 "paymentStatus":"PARTIAL", "receiveStatus":"RECEIVED" } }
```

#### Sales, payments, exchange, refund [Inventory; `/payments` also in Engineering for its own invoices and bills, Admin only]
| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/sales`, `/sales/:id`, `/sales/:id/pdf` | A M S | |
| POST | `/sales` | A M S | Idempotency-Key; below |
| GET | `/sales/today-summary` | A M S | `{ count, total, cash, bank, mobile, due }` |
| POST | `/sales/:id/void` | A | `{ reason }`; blocked if exchanges exist |
| POST | `/payments` | IN: A M S · OUT: A M | `{ direction, customerId\|supplierId, date, method, amount, reference?, allocations:[{ docType, docId, amount }] }` |
| GET | `/payments`, `/payments/:id/pdf` | A M (S: IN only) | money receipt / payment voucher |
| POST | `/payments/:id/void` | A | |
| GET | `/sales/:id/returnable` | A M S | lines with returnable qty |
| POST | `/exchanges` | A M S | `{ saleId, date, returnLines:[{ saleItemId, qty, condition }], issueLines:[{ productId, qty, unitPrice }], settlement, payment?, reason? }` |
| GET | `/exchanges`, `/exchanges/:id/pdf` | A M S | exchange slip |
| POST | `/refunds` | A M S | `{ customerId?, exchangeId?, amount, reason }` → REQUESTED |
| POST | `/refunds/:id/approve` (`{ method }`) · `/refunds/:id/reject` (`{ note }`) | A | |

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

#### Damage, supplier returns, expenses, reports [Inventory; expenses, dashboard and reports also in Engineering]
| Method | Path | Roles |
|---|---|---|
| POST | `/damages` `{ date, productId, qty, type, reason }` | A M S |
| GET | `/damages`, `/damages/report.pdf` · POST `/damages/:id/write-off`, `/damages/:id/restore` | A M · A |
| POST | `/supplier-returns` `{ supplierId, date, lines:[{ damageId, qty, resolution }] }` · `/supplier-returns/:id/replacements` | A M |
| GET | `/supplier-returns/:id/pdf` | A M |
| CRUD | `/expenses`, `/expense-categories` | A M |
| GET | `/dashboard` | A M full · S daily |
| GET | `/reports/daily?date=` | A M S |
| GET | `/reports/{sales,sales-by-category,purchases,stock,exchanges,damages,customer-dues,supplier-dues,expenses,profit-loss,transfers-to-engineering}?from&to` | A M (Inventory) |
| GET | `/reports/{receivables,payables,expenses,profit-loss,challan-cost}?from&to` | A (Engineering) |
| GET | `/reports/:name/export?format=xlsx\|pdf&from&to` | as above |

#### Engineering (Admin) [Engineering]
| Method | Path | Notes |
|---|---|---|
| GET | `/stock-products?q=&ids=` | proxies Inventory's `GET /integration/v1/products` for the line picker; 503 `UPSTREAM_UNAVAILABLE` if Inventory is down |
| GET/POST | `/customer-orders` | `{ kind:"PO"\|"DIRECT", customerPoNo?, poDate?, customerId, title, siteAddress?, deliveryDate?, lines:[{ lineType:"GOODS"\|"SERVICE", productId?, description, unitLabel, qty, rate }] }` |
| GET/PATCH | `/customer-orders/:id` | PATCH only before the first delivery or invoice |
| POST | `/customer-orders/:id/attachments` | PO file |
| GET | `/customer-orders/:id/pdf` | PO summary with delivered/remaining |
| POST | `/challans` | `{ orderId, date, deliveryAddress?, receivedByName?, vehicleNo?, lines:[{ orderLineId, qty }] }` → 201 with `status` `ISSUED`, `STOCK_REJECTED` (+ short lines) or `PENDING_STOCK` (see §5.10) |
| POST | `/challans/:id/retry-stock` | `PENDING_STOCK` only |
| POST | `/challans/:id/cancel` · `/challans/:id/void` (`{ reason }`) | cancel a `PENDING_STOCK` challan · void an `ISSUED` one; both reverse stock through Inventory |
| GET | `/challans`, `/challans/:id/pdf` | `?status` |
| POST | `/eng-invoices` | `{ orderId, date, dueDate?, challanIds[], serviceLines:[{ orderLineId?, description, unitLabel, qty, rate }], discount, vatRate }` |
| GET | `/eng-invoices`, `/eng-invoices/:id/pdf` · POST `/eng-invoices/:id/void` | payments go through `/payments` |
| GET/POST | `/vendor-orders` (PO issued) | `{ supplierId, orderId?, date, expectedDate?, lines[], vatAmount, terms? }` |
| POST | `/vendor-orders/:id/issue`, `/vendor-orders/:id/cancel` · GET `/vendor-orders/:id/pdf` | |
| GET/POST | `/bills` | `{ supplierId, vendorOrderId?, orderId?, supplierBillNo?, date, dueDate?, lines[], vatAmount }` |
| GET | `/bills/:id/pdf` · POST `/bills/:id/void` | |

#### Assets (Admin) [Engineering]
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/assets` | `?q&type&status&holderId` · `{ tagNo, name, type, serialNo?, notes? }` |
| PATCH | `/assets/:id` | details, or status IN_REPAIR / SOLD / LOST |
| POST | `/assets/:id/assign` | `{ employeeId, date, note? }` (409 if already held) |
| POST | `/assets/:id/return` | `{ date, toStatus:"IN_STORE"\|"IN_REPAIR" }` |
| POST | `/assets/import` · GET `/assets/export` | xlsx |

#### HR [Engineering]
Showroom staff use the Engineering app as **E** (Employee) here; the showroom Manager is **M**.

| Method | Path | Roles | Notes |
|---|---|---|---|
| CRUD | `/employees` | A (M: read team) | incl. `managerId`, `selfCheckInAllowed`, `deviceUserId` |
| GET | `/attendance/me/today` | linked employee | `{ status, checkInAt, checkOutAt, approval, canCheckIn, canCheckOut }` |
| POST | `/attendance/check-in`, `/attendance/check-out` | linked employee | server time; 422 if not allowed or already done |
| GET | `/attendance` | A all · M team · S/E self | `?date` or `?from&to&employeeId&status&approval` |
| POST | `/attendance/:id/approve`, `/attendance/:id/reject`, `/attendance/approve-bulk` | A · M (team, not self) | |
| PATCH | `/attendance/:id` | A | `{ checkInAt?, checkOutAt?, status?, reason }` (reason required) |
| GET | `/attendance/report?month=` (+ `/export`) | A · M team | |
| CRUD | `/holidays` | A (others read) | |
| GET / PUT | `/leave-types` / `/leave-types/:id` | any / A | |
| GET | `/leave-balances/me`, `/leave-balances?employeeId=` | self · A M | |
| POST | `/leave-requests` | linked employee | `{ leaveTypeId, startDate, endDate, startSession, endSession, reason? }` |
| GET | `/leave-requests` | self · M team · A all | |
| POST | `/leave-requests/:id/approve`, `/leave-requests/:id/reject` (`{ note }`), `/leave-requests/:id/cancel` | M team / A · owner while pending | |
| GET | `/leave-calendar?month=` | A · M team | |

#### Payroll (Admin only; every other role gets 403) [Engineering]
| Method | Path | Notes |
|---|---|---|
| GET/PUT | `/salary-structures/:employeeId` | `{ basic, effectiveFrom, components:[{ kind, name, amount }] }` |
| GET/POST | `/payroll-runs` | `{ month:"2026-12" }` → DRAFT with lines pulled from attendance + leave |
| GET | `/payroll-runs/:id` | |
| PATCH | `/payroll-runs/:id/lines/:employeeId` | `{ adjustment, adjustmentNote }` (DRAFT only) |
| POST | `/payroll-runs/:id/regenerate`, `/payroll-runs/:id/approve`, `/payroll-runs/:id/mark-paid` (`{ date, method }`) | |
| GET | `/payroll-runs/:id/pay-sheet.pdf`, `/payroll-runs/:id/payslips.pdf`, `/payroll-runs/:id/export.xlsx` | |

#### Files and health [Both]
| GET | `/files/:id` | permission checked through the owning record |
|---|---|---|
| GET | `/health` | public → `{ status, db, version }` |

### 6.5 Integration API [Inventory] (server-to-server)

Base `/api/integration/v1`. Called only by other servers (today: Engineering; later maybe the e-commerce app), never by a browser. Every route uses `authenticateService` + `authorize` with the key's permissions.

| Method | Path | Permission | Body → Response |
|---|---|---|---|
| GET | `/products?q=&ids=` | `integration.products.read` | `[{ id, code, name, unit, allowDecimals, stockQty, isActive }]`, no prices or cost; ≤ 50 rows |
| POST | `/stock/issues` | `integration.stock.issue` | Header `Idempotency-Key` (required). `{ source:"ENGINEERING_CHALLAN", sourceRef, sourceId, date, lines:[{ productId, qty }] }` → `201 { stockIssueId, lines:[{ productId, qty, unitCost }] }` |
| POST | `/stock/issues/by-key/:idempotencyKey/reverse` | `integration.stock.issue` | `{ reason }` → `200 { reversed: true \| false }` (false: no issue existed; the key is now blocked) |

```json
POST /api/integration/v1/stock/issues
Idempotency-Key: 6751a0c2e4b0f1a2b3c4d5e6
{ "source":"ENGINEERING_CHALLAN", "sourceRef":"CH-2026-000012", "sourceId":"6751a0c2e4b0f1a2b3c4d5e6",
  "date":"2026-12-08", "lines":[{ "productId":"…", "qty":"25.000" }] }
→ 201 { "success":true, "data":{ "stockIssueId":"…", "lines":[{ "productId":"…", "qty":"25.000", "unitCost":"41.2500" }] } }
→ 409 INSUFFICIENT_STOCK  details:[{ "path":"lines.0.qty", "available":"10.000" }]
→ 409 ALREADY_REVERSED
```

- The same key with the same body replays the stored response (no new movement). The same key with a different body → `409 DUPLICATE`.
- Issues and reversals are written by `StockService` as movements of type `CHALLAN_OUT` / `CHALLAN_REVERSAL`, carrying `source`, `sourceRef`, `sourceId`.
- New endpoints are added only under `v1` when they are additive (e.g. `POST /stock/receipts` if PRD §10 Q4 says PO-issued materials enter stock). A breaking change means `v2`.
