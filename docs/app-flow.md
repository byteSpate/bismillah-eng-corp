# App Flow: User Journeys, Access Control and Edge Cases

> **Status:** v3, 2026-12-09: the apps are fully separate and Engineering keeps its own stock ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)). v2, 2026-12-08: two standalone apps, Inventory (`inventory.<domain>`) and Engineering (`eng.<domain>`), see [ADR-0006](adr/0006-two-standalone-apps.md). v1 draft 2026-12-03.
> This file covers *who goes where and what happens*. The endpoint contracts are in [trd.md §6](trd.md#6-api); screen styling is in [design-system.md](design-system.md).

---

## 1. Authentication

Each app has its **own login, users and session**. Signing in to one doesn't sign in to the other. Admin, the Manager and showroom staff have an account in both apps (created by Admin in each); engineering Employees only in Engineering. Everything in this section applies to each app separately.

### 1.1 Login
1. The user opens the app's address (`https://inventory.<domain>/` or `https://eng.<domain>/`). If there's no valid session, they're redirected to `/login?next=<path>`. The login page names the app ("Inventory" / "Engineering") so people don't type the wrong password into the wrong one.
2. They enter a **phone number or email** and a **password**, then submit. The button shows a spinner and is disabled while the request is in flight.
3. `POST /api/auth/login` sets httpOnly cookies and returns `{ user, mustChangePassword }`.
4. If `mustChangePassword` is set, they go to `/change-password` (the only reachable page) and then to their landing page.
5. Otherwise they go to `next` if it's allowed for their role, or else the **role landing page**:

| Role | Inventory app landing | Engineering app landing |
|---|---|---|
| Admin | `/dashboard` (showroom: today's sales and purchases, customer and supplier dues, low stock, this month's top products, daily sales for 14 days, this month's profit and best categories; each block links to its list; a banner says "Opening balance not locked" until it is. *2026-12-22*) | `/dashboard` (jobs, receivables, payables, today's attendance and approvals waiting; owner 2026-12-21. Each card links to its list. A banner says "Opening balance not locked" until opening is locked) |
| Manager | `/dashboard` (showroom, as Admin) | `/me` + team widgets (pending leave and check-ins) |
| Showroom staff | `/pos` (new sale) | `/me` (check-in/out card, leave balance, my requests) |
| Employee | no account | `/me` |

### 1.2 Failed login and lockout
| Situation | What the user sees | System |
|---|---|---|
| Wrong phone/email or password | "Phone/email or password is incorrect." (same message either way) | `failedLoginCount++`, AuditLog `LOGIN_FAIL` |
| 5th consecutive failure | "Too many attempts. Try again after 3:45 PM, or ask Admin to reset your password." | `lockedUntil = now + 15 min` |
| Login while locked | Same lock message with the time | No password check performed |
| Deactivated user | "This account is disabled. Contact Admin." | — |
| Correct password | — | Counter reset, `lastLoginAt` set |
| Too many failures from one IP (20/15 min) | "Too many attempts from this network. Wait a few minutes." | 429 |
| Network/server down | Toast "Can't reach the server. Check the connection and try again." The form keeps the typed phone number. | — |

**Forgot password:** there is no self-service email reset in v1, because staff may not have email. The login page says "Forgot password? Ask Admin to reset it." Admin uses **Users → Reset password** to get a one-time temporary password, and the user must change it at the next login.

### 1.3 Session lifecycle
- The access token lasts 15 min. On a `401 TOKEN_EXPIRED`, the HTTP client calls `/auth/refresh` **once**, replays the original request, and queues concurrent requests behind that single refresh.
- If the refresh fails (expired after 7 days of inactivity, or revoked), the app clears the query cache and redirects to `/login?next=…` with the toast "Your session ended. Please log in again." **Unsaved form data:** POS cart persists in sessionStorage; other forms warn before navigation ("You have unsaved changes").
- When a password, role or active status changes, the user's sessions end within ≤ 60 s (the `ver` check).
- Logout calls `/auth/logout`, clears the cache, and goes to `/login`.
- With two tabs open: logging out in one makes the next request in the other get a 401, which leads to the login page.

## 2. Role-based access control

Each app has its own `@shared/permissions.ts` table. Navigation, route guards and API guards in that app are all generated from it.

**Inventory app**

| Feature | Admin | Manager | Showroom staff |
|---|---|---|---|
| Users and settings | ✅ | — | — |
| Products, categories, units | ✅ | ✅ | 👁 view (no cost columns) |
| Opening balance | ✅ | — | — |
| Customers (`customers.manage`: edit, deactivate, import/export) | ✅ | ✅ | 👁 view + quick-add (name, phone, type) |
| Purchases and suppliers | ✅ | ✅ | 👁 view |
| Sales and payments in | ✅ | ✅ | ✅ make + view |
| Payments out (suppliers) | ✅ | ✅ | — |
| Return as exchange | ✅ | ✅ | ✅ make |
| Cash refund | ✅ approve | request | request |
| Damage and supplier return | ✅ | ✅ | report damage only |
| Stock adjustment | ✅ | — | — |
| Void / delete any record | ✅ | — | — |
| Expenses | ✅ | ✅ | — |
| Reports and dashboard | all | all | daily only |
| Audit log | ✅ | — | — |

**Engineering app**

| Feature | Admin | Manager | Employee (incl. showroom staff) |
|---|---|---|---|
| Users and settings (incl. attendance rules, leave types, payroll settings) | ✅ | — | — |
| Customers, suppliers, payments, expenses | ✅ | — | — |
| Products and stock (opening, receipts, adjustment) | ✅ | — | — |
| PO received/issued, challan, invoice, bill | ✅ | — | — |
| Assets | ✅ | — | — |
| Reports and dashboard | ✅ | — | — |
| Attendance | all + correct | own + team (approve) | own |
| Leave | all + calendar | own + approve team | own |
| Payroll | ✅ | — | — |
| Void any record | ✅ | — | — |
| Audit log | ✅ | — | — |

Rules:
- **Hidden means absent.** A role never sees a menu item, button or column it can't use. In Engineering, Payroll and Assets routes are in a lazily loaded chunk that is never requested for non-Admins. Payroll doesn't exist in the Inventory app at all.
- **A manager can't approve their own** leave or attendance. Those go to Admin.
- "Team" means employees whose `managerId` is this manager's employee record (Engineering app).
- Direct URL access to a forbidden route shows a **"You don't have access to this page"** screen with a link home. A forbidden API call returns 403 and a toast.

## 3. Navigation map

**Inventory app**
```
Admin       Dashboard · POS · Sales · Customers · Purchases · Suppliers · Products · Stock (Opening, Adjust, Damage, Supplier returns)
            · Expenses · Reports · Settings (Company, Users, VAT) · Audit log
Manager     Dashboard · POS · Sales · Customers · Purchases · Suppliers · Products · Stock (Damage, Supplier returns, Low stock) · Expenses · Reports
Showroom    POS · Today's sales · Exchange · Customers · Products (view) · Damage report · Daily report
```

**Engineering app**
```
Admin       Dashboard · Jobs (PO received, Challans, Invoices) · Purchasing (PO issued, Bills) · Stock (Products, Opening, Receipts, Adjust)
            · Customers · Suppliers · Payments · Expenses
            · Reports · Assets · HR (Employees, Attendance, Leave, Holidays) · Payroll
            · Settings (Company, Users, VAT, Attendance rules, Leave types) · Audit log
Manager     Me (Attendance, Leave) · Team (Attendance, Leave approvals)
Employee    Me (Attendance, Leave)
```
A notification bell (with unread count, polled every 60 s) sits in the top bar for every role in both apps. *(2026-12-23)* It opens a list of the latest 25. Choosing one marks it read, opens its page and refreshes that page's data; **Mark all read** clears the count.


## 4. Journeys: Inventory app (Part A)

### 4.1 First-day setup (Admin)
1. **Settings → Company**: name, address, BIN, logo (shown on every PDF).
2. Settings → VAT default rate.
3. Categories and units (pre-seeded common units), as tabs on **Products**.
4. **Products → Import Excel**: download the template → fill → upload → a dry-run shows row errors (duplicate code in the file, unknown category, negative price) → fix → commit. A code that already exists updates that product's details (owner's choice, 2026-12-09); stock is never changed by an import.
5. Customers and suppliers (import or manual), including opening dues and payables. Only Admin enters opening dues and payables.
6. **Stock → Opening balance**: enter or import qty + cost per product → review totals → **Lock**. A confirm dialog says "After locking, changes need a reason and are logged."
7. Users (role + phone) for the Manager and showroom staff → each user gets a temporary password.

*Edge cases:* a product appears twice in the opening import → row error. Locking with zero lines → blocked. Opening is not locked yet but someone tries a sale → allowed, with a warning banner on the dashboard: "Opening balance not locked".

### 4.2 Purchase with pending products (Admin/Manager)
1. Purchases → New → choose supplier → add items (search by code/name) with qty and unit cost → header discount, VAT, other charges.
2. Toggle **"Received now"** (default on). If off, the purchase is *pending*.
3. Optionally enter the amount paid now and the method. The status preview shows Paid/Part/Due.
4. Save → purchase number → the PDF is available.
5. Later: **Pending products** list → pick a purchase → enter the quantities received → stock goes up. Receive status moves PARTIAL → RECEIVED.

*Edge cases:* receiving more than ordered → blocked. Paying more than the total → blocked (the extra can be recorded as a supplier advance through Payments). Voiding a purchase whose received stock was already sold → blocked with the message "Stock from this purchase has been sold; adjust instead."

### 4.2a Supplier payment (Admin/Manager)
1. Open **Purchases → Supplier payments → Record payment**, or **Record payment** on a purchase with a due (supplier and that due filled in), or **Pay supplier** on a supplier.
2. Pick the supplier → the screen shows what we owe, the advance already paid, and the rows to pay against: the **opening payable** (after the opening balance is locked) and each purchase with a due, oldest first.
3. Enter date, method, amount and reference. Put amounts against the rows by hand or with **Fill oldest first**. What is left over is shown as **Left as advance**.
4. To use an advance, pick the method **Supplier advance**: no new money moves, and the whole amount must go against rows.
5. Save → voucher `PV-…` → PDF. Purchases move Due → Part-paid → Paid.

*Edge cases:* paying a row more than its due → blocked. Using more advance than there is → blocked. Voiding a payment (Admin) makes its purchases due again; if its leftover advance was already used, void that advance payment first. Voiding a purchase keeps its payments as an advance (§4.2). Lowering a locked opening payable below what is already paid against it → blocked.

### 4.3 Sale at the counter (POS) (Showroom staff, Manager, Admin)
1. `/pos`: choose **Walk-in** (default) or search for a customer (name/phone). Quick-add customer is available. The customer type sets the **price tier** (Retail → shop price, Distributor → wholesale), and a tier badge is shown.
2. Search a product (code or name; barcode scanners type into the same box) → Enter adds it with qty 1 → edit qty. The available stock shows on each line, and a red line means not enough stock.
3. Optional line price override (shows the "Overridden" chip). For Staff, an override below cost is blocked.
4. Discount, VAT (default from settings, can be changed to 0), extra charges → the total updates live (shared calculator).
5. **Payment panel:** split across methods (cash + bKash, …). Pay later is allowed only with a named customer. The change due is shown for cash.
6. **Complete sale** (sends with an Idempotency-Key) → success screen with **Print invoice** / **New sale**. Money receipts are generated for the payments.

*Edge cases:*
| Case | Behaviour |
|---|---|
| Another counter sold the last unit seconds earlier | 409 → the line turns red with "Only 0.000 left". The cart is kept. |
| Double-click or network retry on Complete | Same Idempotency-Key → same sale returned, no duplicate |
| Walk-in with a due amount | Blocked: "Walk-in sales must be paid in full. Select or add a customer." |
| Distributor over their credit limit (if set) | Warning; Manager/Admin can proceed, Staff cannot |
| Decimal qty on a non-decimal unit (pcs) | Field validation |
| Browser refresh mid-sale | Cart restored from sessionStorage |
| Inactive product | Not shown in search |

### 4.4 Taking a later payment
Customers → customer → **Receive payment** → amount + method → auto-allocate oldest-due first (editable) → save → money receipt PDF. The ledger and dues update.

### 4.5 Return as exchange
1. Sales → a sale → **Return / Exchange**, or Sales → **Exchanges** → **New exchange** (staff: **Exchange** in the menu) → find the sale by its number or the customer's phone. No costs are shown. (Owner's choice 2026-12-13: Admin and Manager reach Exchanges and Refunds from the Sales page header; staff from their menu item.)
2. Pick the returned lines and quantities (≤ returnable). Mark each as **Good** (back to stock) or **Faulty** (to Damage, with a damage type). Each comes back at its net paid share: its price less its share of the invoice discount, plus its share of VAT; extra charges are not refunded.
3. Add the replacement items, at the sale's price tier (current price), plus VAT at the original sale's rate. No discount or extra charges.
4. The difference shows live:
   - **New items cost more** → the customer pays (payment panel as in POS; due only for a named customer).
   - **They cost less** → default **Customer credit**. Option **Request cash refund** (needs Admin; the slip shows "Refund pending approval").
   - **Equal** → settled.
5. Save → the exchange page with the **Exchange slip** PDF. Admin can **Void** it (refused while its refund waits or was paid, or its damage was decided).

*Edge cases:* returning more than was sold minus already returned → blocked. Returning against a voided sale → blocked. A walk-in sale with a credit outcome → the system asks for name and phone to create the customer (credit needs an owner), or offers a refund request. Return with no replacement → that's a pure return: settlement is credit or a refund request.

### 4.6 Cash refund approval (Admin)
Notification "Refund requested: ৳ 450, EXC-2026-000012" (in Admin's bell, linked to the request) → Sales → **Refunds** (all three roles see the list; staff reach it from Exchanges) → approve (choose method → creates the payment out and refund voucher PDF) or reject (note required → the customer keeps the amount as credit). The requester is notified. Anyone can also ask to refund credit a customer already holds (**Refund credit**, up to that credit); a waiting request holds the amount so it can't be spent twice. A refund voucher can't be voided.

### 4.7 Damage and supplier return
1. **Report damage** (Staff/Manager/Admin): product, qty (≤ saleable stock), type, reason → stock moves to the damaged bucket.
2. **Supplier return** (Manager/Admin): pick a supplier → select held damage records → qty + **Replace** or **Credit** per line → save → slip PDF. A credit lowers the supplier payable at once.
3. When the replacement arrives: open the return → **Receive replacement** qty → saleable stock goes up. If the supplier won't replace some of it: **Switch to credit** → that qty is credited at our cost. Admin can **void** a return before any replacement arrives (the goods go back to held damage and the credit is reversed).
4. Admin can **write off** (it becomes a loss in P&L) or **restore** (found OK) held damage.

### 4.8 Stock count adjustment (Admin)
Stock → Adjust → pick products (or filter by category) → the system qty is shown → enter the counted qty → **reason (required)** → save. Each difference becomes an ADJUSTMENT movement, and the movement history shows who adjusted it and why.

*Details (2026-12-12):* the products are added one by one or a whole active category at once (**Add all**). The count shows each product's stock when it was added, the counted qty and the difference; the server takes the stock at the moment of saving. Lines that match post nothing. Counted and found units go in and out at the average cost, so the average doesn't change. A saved count can't be edited or voided; if it was wrong, count again. Pages: Stock → Adjust (`/stock/adjust`), New count, and one count's page.

### 4.9 Reports
Reports → pick a report → date range (presets: Today, Yesterday, This month, Last month, Custom) → view on screen → **Export Excel / PDF**. Showroom staff see only **Daily report** (today, or a picked day).

*Inventory (2026-12-22, M6):* Admin and Manager open **Reports** (`/reports`): Profit and loss for this month first; the others are Sales, Sales by category, Purchases, Stock, Exchanges, Damage, Customer dues, Supplier dues and Expenses. The report and range live in the URL, and document numbers and parties link to their pages. Picking **Daily** opens the Daily report page (`/reports/daily`), which staff reach from their menu: one day (Today, Yesterday or a picked date) at the counter, the same for every role (owner): sales, money received by method, exchanges and refunds paid, with no costs or profit. It exports to Excel and PDF too.

### 4.9a Expenses (Admin, Manager)
*(2026-12-22, M6)* **Expenses → New expense** (date, category, amount, method, note) for shop costs: rent, utilities, transport, salaries and the rest. Payroll is in the Engineering app, so showroom salaries are added here by hand. Expenses has two tabs: the list (search number or note; category, method and date filters) and Categories (add, rename, switch off). It starts with Rent, Utilities, Transport, Salary and Others, all ordinary. Only Admin voids an expense, with a reason; it stays listed and drops out of totals. Showroom staff have no Expenses.

### 4.10 Goods taken by the engineering firm
The two apps don't talk to each other. When the firm takes goods from the showroom's store, record it here as a **normal sale** to a customer record for the firm. The firm then records a **stock receipt** in the Engineering app (§5.2). If only one side is recorded, the two apps' stock counts differ; nothing checks this automatically.

## 5. Journeys: Engineering app (Part B, Admin)

### 5.0 First-day setup (Admin)
1. **Settings → Company**, VAT default rate, **Attendance rules** (office hours, grace, weekend days), **Leave types** (pre-seeded per BD Labour Act, editable), payroll settings.
2. Customers and suppliers/subcontractors (import or manual), including opening dues and payables.
3. **Employees** (all staff, showroom included): manager, `selfCheckInAllowed` → **Users** (role + phone) → temporary passwords.
4. **Stock → Products** (import or manual) → **Opening stock**: qty + cost per product → **Lock**. After locking, changes need a reason.

### 5.1 PO received → challan → invoice → payment
1. **PO received → New**: kind **PO** (customer PO number + date required, attach the PO file) or **Direct job** (no PO number). Choose the customer (Corporate) → title/site → lines: **Goods** (pick a product from the Engineering app's own product list; rate as on the PO) or **Service** (description, unit, qty, rate).
2. Save → status **Received**.
3. **Make challan** from the order: the remaining goods quantities are pre-filled → edit the delivered qty → delivery details → save → the goods leave Engineering's stock in the same step → challan PDF to print and get signed. Status becomes **Partly delivered** or **Delivered**.
   - **Not enough stock** → nothing is saved, and the short lines show the quantity available ("Only 10.000 m in stock"). Make a challan with less, or receive stock first.
4. **Make invoice**: pick one or more un-invoiced challans + service lines (fully or partly) → discount → VAT rate → save → invoice PDF. Status becomes **Invoiced** when everything is invoiced.
5. **Record payment** (full or part) → money receipt. Status becomes **Paid** when every invoice is settled.

*Edge cases:* challan qty more than remaining → blocked (`OVER_DELIVERY`), so amend the PO first. A challan can be **voided** with a reason, which puts the goods back in Engineering's stock. Voiding a challan that is already invoiced → void the invoice first. Duplicate customer PO number for the same customer → blocked. Editing an order after delivery → only header notes can change.

### 5.2 PO issued → bill → payment
1. **PO issued → New**: supplier/subcontractor → optional link to a customer job → lines → VAT → terms → save as **Draft** → **Issue** (locks it, PDF to send).
2. When the supplier's bill arrives: **Bills → New** (from the PO issued, which pre-fills the lines, or standalone) → supplier bill no. + attachment → save. The supplier payable in the Engineering app's ledger increases.
3. Pay via Payments (out) → payment voucher.
4. When goods arrive: **Stock → Receipts → New** (from the PO issued, which pre-fills its goods lines, or standalone, e.g. goods bought from the showroom) → qty + unit cost → save → Engineering stock goes up. Goods consumed on site can skip the receipt.

### 5.2a Expenses and reports
**Expenses → New** (category, amount, method) for office and job costs. Payroll's salary expense is posted here automatically when a month is marked paid. *(2026-12-21, M6)* Expenses has two tabs: the list (search, category, method and date filters; void with a reason) and Categories (add, rename, switch off). `Salary` belongs to payroll: it can't be picked for a hand entry, renamed or switched off, and its expense links to its month and can't be voided here. **Reports**: receivables, payables, expenses, cost of challan goods, stock and profit and loss, each with Excel/PDF export. *(2026-12-21, M6)* Reports (Admin) → pick a report (profit and loss first) → a date range (Today, Yesterday, This month, the default, Last month, or From/To) → the table on screen → **Excel / PDF**. The report and the range stay in the address, so a link reopens it. Party names, challans and products link to their pages.

### 5.3 Assets
Assets → Add (tag, name, type, serial) → status **In store**. **Assign** → pick an employee + date → **In use**. **Return** → date → **In store** or **In repair**. Mark **Sold/Lost** from the menu. The detail page shows the full holder history. Excel import/export is available from the list.

*Edge cases:* assigning an asset that is already held → blocked ("Return it first"). Deactivating an employee who still holds assets → warning listing those assets.

## 6. Journeys: HR (Engineering app, all staff)

Showroom staff and the Manager do this in the **Engineering app**, with their Engineering account.

### 6.1 Self check-in/out (primary)
1. `/me` shows today's card: *Not checked in* → **Check in** button (big, thumb-friendly on a phone).
2. Tap → server time recorded → the card shows "Checked in 9:07 AM · Late 7 min · Pending approval".
3. Evening → **Check out** → worked hours shown.
4. The manager sees *Team → Attendance → Pending* → approves (one by one or in bulk) or rejects with a note. The employee is notified on rejection.

*Edge cases:*
| Case | Behaviour |
|---|---|
| `selfCheckInAllowed = false` | No button. The card says "Your attendance is recorded by the office machine/Admin." |
| Double tap | Idempotent (unique per day). The second tap shows the existing time. |
| Check-out without check-in | Not offered |
| Forgot to check out | At 23:55 the day is flagged **Missing check-out**. Admin fixes it with a reason. |
| No punch on a workday, no leave | Marked **Absent** by the nightly job |
| Weekend/holiday | Shown as Weekend/Holiday. Check-in is still possible (recorded as present). |
| Phone clock wrong | Irrelevant, because the server time is used |
| Day already on approved leave | Check-in allowed; the leave stays and the attendance shows Present (Admin decides on a refund of leave) |
| Rejected check-in *(owner, 2026-12-19)* | The day counts as Absent; the times stay for the record, and the employee sees the note |
| Admin's own check-in *(owner, 2026-12-19)* | No approval needed (nobody approves their own day) |
| Login not linked to an employee | `/me` says "Your login isn't linked to an employee yet; ask Admin" and shows no button |

### 6.2 Attendance via machine (later)
The device pushes punches → the system matches the PIN to an employee → the day is built automatically, with no approval needed. Unknown PINs are listed for Admin to map.

### 6.3 Admin daily list, corrections and reports
HR → Attendance → date picker → everyone's status, with filters (Late, Absent, Missing check-out, Pending). **Edit** a row → change times/status → **reason required** → saved with the correction history. **Month report** → grid of employees × days → Excel/PDF.

### 6.4 Leave
1. `/me/leave` → **Apply** → type → dates (+ half-day sessions if allowed) → the **charged days** preview and remaining balance appear → reason → submit.
2. The manager is notified → *Team → Leave* (Admin, when there is no manager: *HR → Leave*) → approve, or reject (reason required).
3. On approval: the balance is deducted and attendance days are marked **On leave**. The employee is notified.
4. The employee can **cancel** while the request is pending. After approval, only Admin can cancel (the balance is restored).
5. Admin: the leave **calendar** (month view, everyone) and the month report.

*Edge cases:* overlapping request → blocked. Insufficient balance → blocked ("You have 2.5 days of Casual left"). Back-dated casual leave → blocked; back-dated sick leave is allowed. Maternity for an ineligible gender or service length → blocked. A manager with no manager of their own → their requests go to Admin.

*(2026-12-19)* Also: a pending request holds its days, so the balance shown is what's left after it. An Admin's own leave is recorded as approved. A request that crosses 31 December is split into two. When an approved leave is cancelled, past days go back to what close-day would give them and future days are cleared.

### 6.5 Payroll (Admin only)
1. Payroll → salary structures (once per employee; edit when pay changes).
2. Payroll → **Open month** (e.g. Dec 2026) → the system pulls attendance + leave → a draft list with each line: basic, allowances, deductions, present/absent/leave days, absence deduction, net.
3. Review → per-line **adjustment** (± with note) → **Regenerate** if attendance was fixed afterwards.
4. **Approve** → the lines are locked.
5. **Mark paid** (date, method) → a salary expense is posted in the Engineering app → print the **pay sheet** and **pay slips** (bulk PDF). If Admin wants showroom salaries in the showroom P&L, they add them as an expense in the Inventory app by hand.
6. Past months: read-only list.

*Edge cases:* opening a month twice → blocked. Unapproved attendance for that month → warning list ("12 pending check-ins"). The Admin can still proceed (pending days count as present). An employee who joined or left mid-month → pro-rated by days employed. **No notification, email or employee-visible artefact is produced at any step.**

*(2026-12-21)* Also: a month can be opened from the current month back, never ahead. A workday not yet closed counts as present, so the current month can be run early and regenerated later. Anyone employed that month but with no salary set is listed as left out. Payroll → Settings holds the absence rule (deduct by default).

## 7. Cross-cutting UI behaviour and edge cases
- **Empty states:** every list has one, with the primary action ("No purchases yet. Record a purchase").
- **Loading:** skeleton rows for lists and a button spinner for actions. Never a blank screen.
- **Errors:** field errors appear inline under the field (from zod `details`). Business errors (409/422) show as a toast with the server message. 500 shows "Something went wrong (ref XYZ)" using the requestId.
- **Confirmations:** void, lock, approve-payroll, mark-paid and write-off need a confirm dialog. Void, write-off and opening changes require a reason.
- **Offline/slow network:** actions stay disabled while pending. The browser retries nothing automatically except one token refresh.
- **People who leave:** Admin deactivates them in **both** apps. The Engineering employee form shows a reminder when an employee is deactivated.
- **Printing:** every document has **Print** (opens the PDF in a new tab) and **Download**.
- **Numbers:** money is right-aligned with tabular figures; negative values in parentheses with danger color.
