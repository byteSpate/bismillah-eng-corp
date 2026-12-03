# Technical Requirements (TRD)

> **Status:** v2, 2026-12-03 (replaces v1: the stack changed to Express + MongoDB/Mongoose).
> This file covers the **technical "how"**: the exact stack and why, the directory layout, non-functional requirements, calculation and security rules, and the REST API contract.
> Sibling docs: *what* → [prd.md](prd.md) · boundaries, rendering, state, deployment → [architecture.md](architecture.md) · data → [schema.md](schema.md) · journeys → [app-flow.md](app-flow.md) · UI → [design-system.md](design-system.md)

---

## 1. Tech stack (binding)

Do **not** introduce other languages, frameworks or databases (no Python, PHP, Next.js, NestJS, Prisma or SQL) without a dated decision in [plan.md](plan.md).

| Layer | Choice |
|---|---|
| Language | **TypeScript** (strict) everywhere |
| Monorepo | **Turborepo + pnpm** workspaces |
| Runtime | **Node.js 22 LTS** (cPanel Node.js app) |
| API | **Express 5**, REST + JSON |
| Database | **MongoDB** (Atlas, replica set, so transactions are available) |
| ODM / schema | **Mongoose** (latest major at scaffold time) |
| Validation | **Zod**, with schemas shared by API and web (`packages/shared`) |
| Auth | JWT in httpOnly cookies (`jsonwebtoken`), passwords with **bcryptjs** |
| Frontend | **React 19 + Vite**, **React Router 7** (SPA mode) |
| Server state | **TanStack Query 5** |
| Forms | **React Hook Form** + Zod resolver |
| UI | **Tailwind CSS 4** + **shadcn/ui** (Base UI) + **Remix Icon**, i.e. the HRMS component base |
| Toasts / dates | **sonner** / **date-fns** + `@date-fns/tz` (Asia/Dhaka) |
| PDF / Excel / mail | **pdfkit** / **exceljs** / **nodemailer** (cPanel SMTP) |
| Logging | **pino** |
| Tests | **Vitest** + **Supertest** + **mongodb-memory-server** (replica-set mode); **Playwright** for UI smoke |

## 2. Why this stack

| Decision | Reason |
|---|---|
| **Express, not NestJS** | It's the team's proven stack and already runs on Dhaka Web Host (the existing inventory apps). There's no deployment surprise, and the team can read every line. We get the structure Nest would have given through **fixed module conventions** (§3) and **mandatory middleware** (§6.2). |
| **MongoDB + Mongoose** | The team's existing inventory app (the base for Part A) is MongoDB/Mongoose and is already deployed this way, so its domain logic and patterns carry over. Mongoose gives schema enforcement, validation and indexes in code. Documents with line items (sale, purchase, challan) map naturally to embedded arrays. |
| **MongoDB transactions are required** | Stock, ledgers and payments change several collections at once. We use a **replica set** (Atlas, or local single-node `rs0`) and wrap every multi-collection write in `session.withTransaction()`. |
| **Money and quantity as integers** | JS floats lose cents. Money is stored in **paisa** (integer) and quantity in **milli-units** (integer: 12.5 m → `12500`). The API speaks decimal strings; `@bec/shared/units` converts. |
| **Vite + React SPA, not Next.js** | It's an internal logged-in tool with no SEO. Static files are served by LiteSpeed from `public_html` with zero Node cost; only the API is a Node app. |
| **Turborepo monorepo** | One repo holds web, api and shared Zod schemas, types and permissions, so the API and UI can't drift apart. |
| **pdfkit, not Puppeteer** | Headless Chrome can't run on shared hosting; pdfkit is pure JS. |
| **No Redis, queues or in-process cron** | Shared hosting may stop the Node process when idle. Scheduled work runs as cPanel cron → `node dist/cli.js <job>`. |

## 3. Directory layout

```
bismillah-eng-corp/
├─ apps/
│  ├─ api/                               Express 5
│  │  └─ src/
│  │     ├─ server.ts                    entry (cPanel startup file → dist/server.js)
│  │     ├─ app.ts                       express app: middlewares, /api router, error handler
│  │     ├─ cli.ts                       cron entry: node dist/cli.js <job>
│  │     ├─ config/                      env (zod-validated), constants
│  │     ├─ middlewares/                 authenticate, authorize, validate, idempotency, requestId, errorHandler, notFound
│  │     ├─ lib/                         db (connect, withTx), errors (AppError + codes), pdf/, excel/, mail, storage, sequence, logger, pagination
│  │     ├─ routes.ts                    mounts every module router (one line each)
│  │     ├─ jobs/                        attendance-close-day, leave-year-rollover, stock-integrity, keep-warm
│  │     └─ modules/
│  │        ├─ auth/  users/  settings/  notifications/  audit/  files/
│  │        ├─ inventory/   products/ categories/ units/ stock/ opening/ customers/ suppliers/ ledger/
│  │        │               purchases/ sales/ payments/ exchanges/ refunds/ damages/ supplier-returns/ expenses/ reports/ dashboard/
│  │        ├─ engineering/ customer-orders/ challans/ eng-invoices/ vendor-orders/ bills/ assets/
│  │        └─ hr/          employees/ attendance/ leave/ holidays/ payroll/
│  │           (every feature folder has the same 5 files:)
│  │             <name>.model.ts        Mongoose schema + model (+ indexes)
│  │             <name>.service.ts      business logic; the only place that touches models
│  │             <name>.controller.ts   req → service → res (thin)
│  │             <name>.routes.ts       router + authenticate/authorize/validate per route
│  │             <name>.pdf.ts          (only if it prints a document)
│  │  └─ test/                           Supertest e2e per module
│  └─ web/                               Vite + React SPA
│     ├─ public/.htaccess                SPA fallback, cache headers
│     └─ src/
│        ├─ main.tsx  app/ (router, providers, AuthProvider, AppShell, guards)
│        ├─ features/<feature>/          api.ts · queries.ts · pages/ · components/
│        ├─ lib/                         http client, format helpers, can() permission helper
│        └─ styles/app.css               imports @bec/ui styles only
├─ packages/
│  ├─ shared/   @bec/shared  zod schemas (requests/responses), enums, PERMISSIONS, money/qty units, date helpers, error codes
│  ├─ ui/       @bec/ui      tokens.css, primitives, a few composites (see design-system.md)
│  └─ config/   @bec/config  tsconfig, eslint, prettier
├─ docs/
├─ turbo.json · pnpm-workspace.yaml · package.json
```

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
1. **No native add-ons** (`bcrypt`, `sharp`, `canvas`, `argon2`). Pure JS only.
2. **No in-process schedulers/queues/WebSockets.** Notifications poll every 60 s.
3. **No headless browsers.** PDFs come from pdfkit.
4. **Nothing important in memory**, since the process can die between requests. Login attempts and idempotency keys live in MongoDB.
5. Files go to local disk under `APP_DATA_DIR` (outside `public_html`), never to Cloudinary or S3.

### 5.2 Data and consistency
- **Every multi-collection write** runs in `withTx(async (session) => …)` (`session.withTransaction`, majority write concern, one retry on `TransientTransactionError`).
- **Stock out is conditional and atomic:**
  `Product.findOneAndUpdate({ _id, stockQty: { $gte: qty } }, { $inc: { stockQty: -qty } }, { session, new: true })`. If it returns `null`, that's `INSUFFICIENT_STOCK` and the whole transaction aborts.
- **`StockService` is the only writer of stock** (movement + product counters). **`LedgerService` is the only writer of ledger entries.**
- **Document numbers** come from the `counters` collection: `findOneAndUpdate({ _id:'SAL-2026' }, { $inc:{ seq:1 } }, { upsert:true, new:true, session })`.
- **Idempotency:** `POST` sale/payment/exchange/challan/receipt require the `Idempotency-Key` header. The stored response is replayed for 48 h (TTL index).
- **Editing documents:** a document with stock or money effect is never edited after save. It is **voided** (with a reason) and re-entered. Voiding writes reversing movements and ledger entries.

### 5.3 Calculations (one implementation, `@bec/shared/calc`)
- All math is in integers (paisa, milli-units). Percentages are rounded **half-up** to the paisa at line, discount, VAT and total.
- **Sale:** `subtotal = Σ(qty × unitPrice − lineDiscount)`; `taxable = subtotal − discount`; `vat = taxable × vatRate%`; `total = taxable + vat + extraCharges`.
- **Purchase landed cost:** header discount and other charges are split across lines in proportion to line value. VAT is excluded from cost.
- **Stock valuation: moving weighted average.** `avg = (qty×avg + inQty×inCost) / (qty+inQty)` on every IN. OUTs use the current `avgCost`. Good exchange-returns come back at the original sale's unit cost.
- **Profit and loss:** net sales − COGS (Σ out-movements × unitCost) − expenses (salary included) − damage written off.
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
- **Secrets** live only in cPanel env vars. `.env` is never committed (the old inventory repo did commit it, see plan.md).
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
- **Unit:** every function in `@bec/shared/calc`, plus stock, ledger, leave and payroll services.
- **API e2e** per module: happy path, 400, 401, and 403 per role. **Race test:** two parallel sales of the last unit → exactly one succeeds.
- **UI smoke** (Playwright): login, sale, exchange, PO → challan → invoice → payment, leave apply/approve, payroll run.
- **CI gate:** typecheck, lint (+ design-system lint), tests, and the route-permission check.

---

## 6. API

### 6.1 Conventions
- Base `/api`. JSON in and out (multipart only for uploads; PDF/xlsx for downloads).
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

### 6.3 Permission keys (`@bec/shared/permissions.ts`)
`users.manage` `settings.manage` `products.read` `products.write` `opening.manage` `purchases.read` `purchases.write` `sales.create` `sales.read` `payments.in` `payments.out` `exchanges.create` `refunds.request` `refunds.decide` `damage.report` `damage.manage` `stock.adjust` `expenses.manage` `reports.daily` `reports.all` `records.void` `eng.manage` `assets.manage` `attendance.self` `attendance.team` `attendance.all` `leave.self` `leave.team` `leave.all` `payroll.manage` `audit.read`. The role mapping follows [app-flow.md §2](app-flow.md#2-role-based-access-control).

### 6.4 Endpoints
Roles: **A** Admin · **M** Manager · **S** Showroom staff · **E** Employee.

#### Auth, me, notifications
| Method | Path | Roles | Body → Response |
|---|---|---|---|
| POST | `/auth/login` | public | `{ login, password }` → `{ user, mustChangePassword }` + cookies |
| POST | `/auth/refresh` | cookie | → 204 (rotates) |
| POST | `/auth/logout` | any | → 204 |
| POST | `/auth/change-password` | any | `{ currentPassword, newPassword }` → 204 |
| GET | `/auth/me` | any | `{ id, name, role, employeeId, permissions[] }` |
| GET | `/notifications`, `/notifications/unread-count` | any | own only |
| POST | `/notifications/:id/read`, `/notifications/read-all` | any | 204 |

#### Admin: users, settings, audit
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/users` | `{ employeeId?, phone, email?, role }` → temporary password returned once |
| PATCH | `/users/:id` | role, isActive |
| POST | `/users/:id/reset-password` | temporary password returned once |
| GET/PUT | `/settings/:key` | `company`, `attendance`, `vat`, `payroll` |
| POST | `/settings/company/logo` | multipart |
| GET | `/audit-logs` | `?entity&entityId&actorId&from&to` |

#### Catalog, opening, stock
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

#### Parties
| Method | Path | Roles |
|---|---|---|
| CRUD | `/customers` (`?q&type`) | read A M S · write A M (S: quick-add at the POS) |
| GET | `/customers/:id/ledger` (`?from&to`), `/customers/:id/ledger.pdf` | A M S / A M |
| CRUD | `/suppliers` · GET `/suppliers/:id/ledger` | A M (S read list) |

#### Purchases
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

#### Sales, payments, exchange, refund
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

#### Damage, supplier returns, expenses, reports
| Method | Path | Roles |
|---|---|---|
| POST | `/damages` `{ date, productId, qty, type, reason }` | A M S |
| GET | `/damages`, `/damages/report.pdf` · POST `/damages/:id/write-off`, `/damages/:id/restore` | A M · A |
| POST | `/supplier-returns` `{ supplierId, date, lines:[{ damageId, qty, resolution }] }` · `/supplier-returns/:id/replacements` | A M |
| GET | `/supplier-returns/:id/pdf` | A M |
| CRUD | `/expenses`, `/expense-categories` | A M |
| GET | `/dashboard` | A M full · S daily |
| GET | `/reports/daily?date=` | A M S |
| GET | `/reports/{sales,sales-by-category,purchases,stock,exchanges,damages,customer-dues,supplier-dues,expenses,profit-loss}?from&to` | A M |
| GET | `/reports/:name/export?format=xlsx\|pdf&from&to` | as above |

#### Engineering (Admin)
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/customer-orders` | `{ kind:"PO"\|"DIRECT", customerPoNo?, poDate?, customerId, title, siteAddress?, deliveryDate?, lines:[{ lineType:"GOODS"\|"SERVICE", productId?, description, unitLabel, qty, rate }] }` |
| GET/PATCH | `/customer-orders/:id` | PATCH only before the first delivery or invoice |
| POST | `/customer-orders/:id/attachments` | PO file |
| GET | `/customer-orders/:id/pdf` | PO summary with delivered/remaining |
| POST | `/challans` | `{ orderId, date, deliveryAddress?, receivedByName?, vehicleNo?, lines:[{ orderLineId, qty }] }` → stock out |
| GET | `/challans`, `/challans/:id/pdf` · POST `/challans/:id/void` | |
| POST | `/eng-invoices` | `{ orderId, date, dueDate?, challanIds[], serviceLines:[{ orderLineId?, description, unitLabel, qty, rate }], discount, vatRate }` |
| GET | `/eng-invoices`, `/eng-invoices/:id/pdf` · POST `/eng-invoices/:id/void` | payments go through `/payments` |
| GET/POST | `/vendor-orders` (PO issued) | `{ supplierId, orderId?, date, expectedDate?, lines[], vatAmount, terms? }` |
| POST | `/vendor-orders/:id/issue`, `/vendor-orders/:id/cancel` · GET `/vendor-orders/:id/pdf` | |
| GET/POST | `/bills` | `{ supplierId, vendorOrderId?, orderId?, supplierBillNo?, date, dueDate?, lines[], vatAmount }` |
| GET | `/bills/:id/pdf` · POST `/bills/:id/void` | |

#### Assets (Admin)
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/assets` | `?q&type&status&holderId` · `{ tagNo, name, type, serialNo?, notes? }` |
| PATCH | `/assets/:id` | details, or status IN_REPAIR / SOLD / LOST |
| POST | `/assets/:id/assign` | `{ employeeId, date, note? }` (409 if already held) |
| POST | `/assets/:id/return` | `{ date, toStatus:"IN_STORE"\|"IN_REPAIR" }` |
| POST | `/assets/import` · GET `/assets/export` | xlsx |

#### HR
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

#### Payroll (Admin only; every other role gets 403)
| Method | Path | Notes |
|---|---|---|
| GET/PUT | `/salary-structures/:employeeId` | `{ basic, effectiveFrom, components:[{ kind, name, amount }] }` |
| GET/POST | `/payroll-runs` | `{ month:"2026-12" }` → DRAFT with lines pulled from attendance + leave |
| GET | `/payroll-runs/:id` | |
| PATCH | `/payroll-runs/:id/lines/:employeeId` | `{ adjustment, adjustmentNote }` (DRAFT only) |
| POST | `/payroll-runs/:id/regenerate`, `/payroll-runs/:id/approve`, `/payroll-runs/:id/mark-paid` (`{ date, method }`) | |
| GET | `/payroll-runs/:id/pay-sheet.pdf`, `/payroll-runs/:id/payslips.pdf`, `/payroll-runs/:id/export.xlsx` | |

#### Files and health
| GET | `/files/:id` | permission checked through the owning record |
|---|---|---|
| GET | `/health` | public → `{ status, db, version }` |
