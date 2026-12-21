# Bismillah Engineering Corporation: Product Requirements (PRD)

> **Status:** v4, 2026-12-09: the apps are fully separate, Engineering keeps its own stock ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)); v3, 2026-12-08: two standalone apps ([ADR-0006](adr/0006-two-standalone-apps.md)); v2 (2026-12-03) moved the stack to Express + MongoDB. Source of truth for *what* we build.
> Sources: the client plan (*Bismillah System Plan v2*, 2026-11-25) plus the verbal clarifications recorded in §9.
> Where this file and the client PDF disagree, **this file wins**.
> **Requirement IDs** (`FR-A4-03`, `SC-2`) were added on 2026-12-08. They never change and are never reused; the rules and the full index are in [srs.md](srs.md).
>
> Sibling docs: [srs.md](srs.md) · [architecture.md](architecture.md) · [schema.md](schema.md) · [trd.md](trd.md) · [app-flow.md](app-flow.md) · [design-system.md](design-system.md) · [ai-rules.md](ai-rules.md) · [plan.md](plan.md) · [adr/](adr/README.md)

---

## 1. What this is

**Two standalone web apps**, built by Bytespate Limited for **Bismillah Engineering Corporation**. The client sells hardware through a showroom and also runs a service-based engineering firm (building services, electrical work). Each business gets its own app on its own subdomain, with its own backend, database, users and login ([ADR-0006](adr/0006-two-standalone-apps.md), [ADR-0007](adr/0007-fully-separate-apps-own-stock.md)):

| App (Part) | Where | Used for | Covers |
|---|---|---|---|
| **Inventory** (Part A) | `inventory.<domain>` | Showroom and store (~4,000 products) | Products, the showroom's stock, opening stock, purchases, sales (retail and distributor), showroom customers and suppliers, payments and dues, return-as-exchange, damage, supplier returns, expenses, reports |
| **Engineering** (Part B) | `eng.<domain>` | Office, service jobs and **all staff** | Its own products and stock, PO received and PO issued, challan, invoice, supplier bill, engineering customers and suppliers, payments, expenses, reports, assets, attendance, leave, payroll |
| *E-commerce (maybe later)* | `<domain>` | Online shop | Not in scope. The main domain is kept free for it. |

The two apps are **fully separate**: no API calls between them, no shared database and no syncing. Each keeps **its own stock count**. When the firm takes goods from the showroom, people record it in both apps: a sale in Inventory and a stock receipt in Engineering.

## 2. Core objectives

1. **One stock truth in each app.** Every unit in or out of an app's stock is a recorded movement in that app. Nobody types a stock count by hand, except an Admin adjustment after a physical count, which needs a reason.
2. **Money owed is always known.** At any moment each app answers "what does this customer owe us" and "what do we owe this supplier" for its own business, with a full ledger behind the figure.
3. **Paperwork in one place per business.** Sale invoices, money receipts, exchange slips, POs, challans, engineering invoices, supplier bills, pay sheets and pay slips are all generated from the apps as PDFs with the company name and logo.
4. **Simple HR.** Attendance (self check-in first, machine later), leave with manager approval, and payroll that only Admin can see.
5. **Cheap to run.** The apps run on low-cost hosting chosen by the client (a cPanel Node.js host or a small VPS), with no paid cloud services.
6. **Each business stands alone.** Each app can be deployed, restarted and changed without the other; a third app (e-commerce) can join later without reworking these two.

## 3. Target audience and roles

The client is a small Bangladeshi business: one office, one showroom, one store, and roughly 10–40 staff. Users are not technical. Most showroom work happens on a desktop at the counter; staff check in on their phones.

| Role | Who | Inventory app | Engineering app |
|---|---|---|---|
| **Admin** | Office person who runs the system | Everything, incl. users and settings, opening balance, voiding | Everything, incl. the engineering paperwork, assets and payroll |
| **Manager** | Runs the showroom; leads a team | Runs inventory day to day | Own attendance and leave; approves leave and self check-ins for their team |
| **Showroom staff** | Counter staff | Makes sales, takes payments, makes exchanges, reports damage | As **Employee**: own attendance and leave |
| **Employee** | Engineering firm staff | No access | Own attendance and own leave only |

People who use both apps (Admin, Manager, showroom staff) have **one account in each app**; there is no single sign-on in v1. The full permission matrix is in [app-flow.md §2](app-flow.md#2-role-based-access-control).

## 4. Scope: Part A, Inventory

### A1. Products and catalog
- `FR-A1-01` A product has a **name**, a **code** (unique), a **category**, a **unit** (pcs, m, kg, box, …), a **buy price**, a **shop (retail) price**, a **wholesale (distributor) price**, a **minimum stock** level and an **active** flag.
- `FR-A1-02` Quantities can be fractional, e.g. cable sold by the metre. Each unit has an "allows decimals" flag.
- `FR-A1-03` Searching and filtering ~4,000 products by name, code or category must feel instant (see [trd.md](trd.md) for the targets).
- `FR-A1-04` Products can be imported from and exported to Excel. Import validates every row and reports row-level errors before it commits anything.
- `FR-A1-05` Categories and units are managed lists.

### A2. Opening balance (running business)
- `FR-A2-01` On day one, Admin enters the stock already on the shelf: **quantity and unit cost** per product. This is neither a purchase nor an expense.
- `FR-A2-02` Admin also enters **opening dues**: what each customer owes us and what we owe each supplier.
- `FR-A2-03` The opening balance can be edited while it is a draft. After **Lock**, only Admin can change it, and every change saves a reason.

### A3. Suppliers and purchases
- `FR-A3-01` A supplier has a name, phone, address and opening payable, and a ledger behind them.
- `FR-A3-02` A purchase has many items, each with **quantity, unit cost and discount**. The purchase also carries a **VAT** amount, **other charges** (transport, labour) and the **amount paid now**.
- `FR-A3-03` **Received now vs pending.** Items can be received at once (stock goes up on save) or left **pending** and received later in parts. Each receipt adds stock.
- `FR-A3-04` Payment status is derived from the amounts: **Paid / Part-paid / Due**. Later payments are recorded against the purchase.
- `FR-A3-05` The supplier ledger shows purchases, payments, returns and credits, plus the running balance owed.

### A4. Sales and customers (retail and distributor)
- `FR-A4-01` The business is **both retailer and distributor**. Each customer has a type:
  - **Retail.** Uses the shop price. Walk-in customers are sold to as "Walk-in" without a customer record.
  - **Distributor.** Uses the wholesale price.
- `FR-A4-02` A sale has many items. The system fills in the right price from the customer type. Staff may override a line price; the override is recorded on the line.
- `FR-A4-03` The system **blocks a sale if stock is not enough** for any line.
- `FR-A4-04` A sale can carry a **discount**, **VAT** and **extra charges**.
- `FR-A4-05` Payment can be **full, part, or later (due)**, by **cash, bank or mobile banking** (bKash, Nagad, Rocket and others). A walk-in sale must be paid in full; dues need a named customer with a phone number.
- `FR-A4-06` Later payments are recorded against the sale or the customer. **Every payment produces a money receipt** (PDF).
- `FR-A4-07` The sale invoice can be printed or downloaded as a PDF with the company name and logo.
- `FR-A4-08` Each customer has a **ledger** of sales, payments, exchanges, credits, refunds and the balance owed.

### A5. Return as exchange (and refund)
- `FR-A5-01` A return is always made **against an earlier sale**, and you can't return more than was sold minus what was already returned.
- `FR-A5-02` Good items go back into stock. Faulty items go to **Damage**.
- `FR-A5-03` **Normal path: exchange.** The customer takes other products. The system works out the difference:
  - If the new items cost more, the customer pays the difference (full, part or due).
  - If they cost less, the difference becomes **customer credit**, usable on later sales.
- `FR-A5-04` **Cash refund** is possible but **needs Admin approval**. Staff create a refund request, and Admin approves or rejects it. Cash leaves only after approval.
- `FR-A5-05` An exchange slip can be printed.

### A6. Damage and supplier returns
- `FR-A6-01` Damage is recorded per product with a **type** (broken, defective, expired, lost, other), a **quantity** and a **reason**. It leaves saleable stock.
- `FR-A6-02` Damaged goods can be **returned to the supplier**. The supplier either **replaces** them (stock comes back in) or gives **credit** (which lowers what we owe that supplier).
- `FR-A6-03` A damage report and a supplier return slip can be printed.

### A7. Stock control
- `FR-A7-01` Live stock is shown for every product, with a **low-stock warning** below the minimum.
- `FR-A7-02` Each product has a **stock history** listing every movement: opening, purchase receipt, sale, exchange in/out, damage, supplier return, replacement and adjustment. *(changed 2026-12-09: no challan movements in Inventory)*
- `FR-A7-03` After a physical count, Admin adjusts stock and **must give a reason**.
- `FR-A7-04` ~~*(added 2026-12-08)* Inventory offers a stock API for other apps (today Engineering): search products, issue stock for a challan, and reverse that issue. Each calling app uses its own revocable key. Goods issued this way show in stock history and in a "Transfers to Engineering" report, at cost.~~ **Withdrawn 2026-12-09** ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)): the apps have no API between them.

### A8. Expenses, dashboard and reports
- `FR-A8-01` Shop expenses (rent, utilities, transport, others) are recorded by category. *(changed 2026-12-08)* Payroll lives in the Engineering app, so showroom salaries are not posted here automatically; Admin records them as an expense by hand if they belong in the showroom P&L.
- `FR-A8-02` The dashboard shows today's sales, today's purchases, customer dues, supplier dues, low-stock items and top products. The Showroom staff dashboard shows the daily figures only.
- `FR-A8-03` Reports by date range, exportable to **Excel and PDF**: daily, sales, sales by category, purchases, stock, exchange, damage, customer dues, supplier dues, expenses and **profit and loss**.

## 5. Scope: Part B, Engineering Firm

The firm sells **services** (building services, electrical work and similar) and sometimes delivers goods from **its own stock** (B8).

### B1. PO received → challan → invoice → payment
- `FR-B1-01` **PO received.** A customer (usually a company) sends a PO. Admin **records** it: PO number, date, customer, line items, quantity, rate, amount and delivery date. Admin also attaches the customer's PO file.
- `FR-B1-02` **Direct job.** A job can start without a PO, e.g. a direct job or a spoken order. The same challan and invoice steps follow.
- `FR-B1-03` PO lines can be **goods** (a product from the Engineering app's own stock, *changed 2026-12-09*) or **service** (free text, such as "Electrical wiring, 3rd floor"), so services don't need fake products.
- `FR-B1-04` **Challan.** One PO can have **many challans** (partial delivery). Goods on a challan **leave the Engineering app's own stock** (B8) when the challan is saved, and a challan is blocked if stock is short; voiding it puts the goods back. *(changed 2026-12-09)* The system shows ordered, delivered and remaining quantities per line.
- `FR-B1-05` **Invoice.** An invoice is made from **one or more challans** and/or service lines. **VAT** is added. There is no income tax or AIT handling.
- `FR-B1-06` **Payment.** Full or part, with method and date. The amount owed updates.
- `FR-B1-07` **PO states:** Received → Partly delivered → Delivered → Invoiced → Paid. These are derived from the data, not typed by hand.
- `FR-B1-08` The PO summary, challan and invoice print or download as PDFs with name and logo.
- `FR-B1-09` ~~*(added 2026-12-08)* If the Inventory app can't be reached when a challan is saved, the challan waits as "stock not confirmed" and is retried automatically (and by a Retry button); stock is never taken twice. A challan the store can't fill is marked "stock rejected" with the short lines. Only a challan with confirmed stock can be invoiced. Cancelling or voiding a challan puts its goods back in stock.~~ **Withdrawn 2026-12-09** ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)): challans take Engineering's own stock, see `FR-B1-04` and B8.

### B2. PO issued → supplier bill → payment
- `FR-B2-01` The firm **also sends POs** to its own suppliers and subcontractors for materials or services needed on a job (the PO issued, or outgoing PO).
- `FR-B2-02` A **supplier bill** records what we must pay. It can be linked to a PO issued, or stand alone.
- `FR-B2-03` Bills are paid in full or in part. *(changed 2026-12-08)* They appear in the Engineering app's own supplier ledger; showroom purchases stay in the Inventory app's.
- `FR-B2-04` The PO issued and the bill print as PDFs.

### B3. Assets (simple register, Admin only)
- `FR-B3-01` One list that answers two questions: **what do we own, and who has it now?**
- `FR-B3-02` Stored per asset: **name, type** (machine, tool, vehicle, computer, other), **tag number, serial number, status** (in use, in store, in repair, sold, lost), **current holder and since when**, notes.
- `FR-B3-03` **Not stored, by client request:** purchase date, purchase price, shop or supplier. This overrides the PDF.
- `FR-B3-04` The flow: Admin adds the item, assigns a holder with a date, and taps **Return** when it comes back. The system keeps the **full history of holders**.
- `FR-B3-05` Search, filter, Excel import and export.
- `FR-B3-06` Employees cannot request assets and don't see this part. There are no approval steps.

### B4. Attendance (two sources, self check-in first)
- `FR-B4-01` **Primary, built now: self check-in/out.** Staff check in and out in the app (desktop or phone). Each punch is **permission-based**: an employee can self check-in only if Admin has enabled it for them, and the day lands as *Pending* until their Manager (or Admin) approves it.
- `FR-B4-02` **Secondary, designed now and built later: attendance machine.** The data model and an ingestion endpoint are designed now so a fingerprint or face device (e.g. ZKTeco push protocol) can be plugged in later. Machine punches don't need approval.
- `FR-B4-03` Each day is marked **Present, Late, Absent or On leave** (plus Holiday or Weekend). Late is computed from the office hours, grace minutes and weekend days set in Settings.
- `FR-B4-04` Staff cannot change their own times. A **missing check-out** is flagged so Admin can fix it, and every Admin correction saves a reason.
- `FR-B4-05` The daily list shows **everyone to Admin** and **the team to a Manager**. There is a month report in Excel and PDF.
- `FR-B4-06` *(added 2026-12-08)* Attendance, leave and payroll for **all** staff, showroom included, live in the Engineering app. Showroom staff and the Manager sign in there for check-in, leave and team approvals.

### B5. Leave (same behaviour as our HRMS)
- `FR-B5-01` Admin sets leave types and days per year in Settings, following the **Bangladesh Labour Act** (casual, sick, earned/annual, maternity, and so on). The HRMS leave rules are reused: half days, back-dating for sick leave, statutory flags, carry-forward.
- `FR-B5-02` An employee picks a type and dates and sends the request. Their **Manager** gets an in-app notification and approves or rejects it (with a reason when rejecting).
- `FR-B5-03` On approval, the balance updates and attendance for those days shows **Leave**. The employee is notified.
- `FR-B5-04` Admin sees all leave in a **calendar** and has a month report.

### B6. Payroll (Admin only, invisible to everyone else)
- `FR-B6-01` Only Admin can see or touch salary. **Showroom staff and employees have no salary page, no pay slip download, no history and no salary notification.** Pay slips reach employees only on paper or offline, from Admin.
- `FR-B6-02` Admin sets each person's salary: basic, allowances and deductions.
- `FR-B6-03` **Monthly run:** open the month (attendance and leave are pulled in) → generate the salary list → check → approve → mark **Paid** → print the **pay sheet** and **pay slips**.
- `FR-B6-04` Admin can view past months. Paid salaries post as a **salary expense** in the Engineering app.

### B7. Parties, payments, expenses and reports (Engineering app)
- `FR-B7-01` *(added 2026-12-08)* The Engineering app keeps its own **customers** (mostly companies) and **suppliers/subcontractors**, each with a ledger. A supplier the showroom also uses is entered in both apps.
- `FR-B7-02` *(added 2026-12-08)* Payments in (against engineering invoices) and out (against bills) are recorded in the Engineering app, with money receipts and payment vouchers as PDFs.
- `FR-B7-03` *(added 2026-12-08)* The Engineering app records its own **expenses** by category and has a dashboard and reports with Excel and PDF export: receivables, payables, expenses, cost of challan goods, and profit and loss.

### B8. Engineering stock (added 2026-12-09)
- `FR-B8-01` The Engineering app keeps **its own product list** (code, name, category, unit, minimum stock, active flag; quantities can be fractional) and **its own stock count**, separate from the showroom's.
- `FR-B8-02` On day one, Admin enters Engineering's **opening stock** (quantity and unit cost per product) and opening dues for its customers and suppliers. It can be edited as a draft; after **Lock**, changes need a reason.
- `FR-B8-03` A **stock receipt** adds goods to Engineering stock with quantity and unit cost. It can be linked to a PO issued, or stand alone (for example goods bought from the showroom, which the showroom records as a sale in its own app). Money owed is recorded through the bill, not the receipt.
- `FR-B8-04` Live stock with a **low-stock warning**, a per-product **stock history** (opening, receipt, challan, adjustment, void), and an Admin **stock adjustment** after a physical count, with a required reason.
- `FR-B8-05` A **stock report** (quantity and value per product) with Excel and PDF export.

## 6. Out of scope (v1)
- Income tax, AIT or withholding. **VAT only.**
- Full double-entry accounting, chart of accounts and bank reconciliation.
- Multiple branches or warehouses (one store, one showroom).
- Customer or supplier portals, e-commerce, SMS gateways.
- Employee self-service for payroll or assets (excluded deliberately, see B3 and B6).
- A native mobile app. The web app is responsive, so staff use the phone browser.
- A light theme. **The app is dark mode only** (see [design-system.md](design-system.md)).
- Asset purchase data and depreciation.
- Single sign-on between the Inventory and Engineering apps, and any syncing of users between them.
- Any runtime link between the two apps: API calls, a shared database, or syncing of products, stock or parties *(added 2026-12-09)*.
- A combined profit and loss across both businesses.
- The e-commerce app (the main domain is only kept free for it).

## 7. Tech stack (summary)

The binding stack, its reasoning and the directory layout are in [trd.md §1–3](trd.md#1-tech-stack-binding). In short: **TypeScript · two standalone apps, each with its own client and server (no monorepo) · pnpm · Express 5 · MongoDB + Mongoose · React 19 + Vite SPA · TanStack Query · Tailwind 4 + shadcn/ui · pdfkit · exceljs**. Each app has its own subdomain and database; the host is the client's choice (cPanel Node.js host or VPS).

**Do not suggest or introduce other languages, frameworks or databases** (Python, PHP, Next.js, NestJS, SQL/Prisma and so on) unless a new dated decision is recorded in [plan.md](plan.md).

## 8. Success criteria (acceptance at the product level)
- `SC-1` In each app, stock on screen equals the sum of the product's movements, for every product, always. A nightly integrity check in each app reports 0 drift. *(changed 2026-12-09: per app)*
- `SC-2` No sale (Inventory) or challan (Engineering) can push that app's stock below zero, even with two users taking the same item at the same second. *(changed 2026-12-09: per app)*
- `SC-3` Every customer and supplier balance can be reproduced from their ledger lines.
- `SC-4` A Showroom staff or Employee login cannot reach any payroll or asset data, whether through the UI or by calling the API directly.
- `SC-5` All listed documents print as A4 PDFs with logo. Sale receipts also print on an 80 mm thermal printer (to confirm, see §10). *(2026-12-13: A4 only for now, §10 item 5.)*
- `SC-6` Each app runs within the NFR limits in [trd.md](trd.md) on the host the client chooses, and each can be deployed and restarted without the other.

## 9. Clarifications that override the client PDF

| # | Topic | PDF says | Decided (verbal, 2026-12-03) |
|---|---|---|---|
| 1 | Attendance | Fingerprint machine only | **Both.** Self check-in/out (permission-based, approval) is **primary and built first**. Machine integration is designed now and built later. |
| 2 | Assets | Stores bought date, price, shop or supplier | **Not stored.** Name, type, tag, serial, status, holder and history only. |
| 3 | PO | "You only record it; you don't create it" | **Both directions.** We record POs **received** from customers *and* create POs **issued** to suppliers or subcontractors. |
| 4 | Sales vs engineering billing | One block | **Two separate apps** (changed 2026-12-08, [ADR-0006](adr/0006-two-standalone-apps.md)): showroom sales in the Inventory app (Part A) and engineering PO → challan → invoice in the Engineering app (Part B). Each keeps its own customers, suppliers, ledger and (since 2026-12-09) its own stock; they share nothing at runtime. |
| 5 | Payroll visibility | Admin only | Confirmed. No employee access at all, **no email or notification** of pay slips. |
| 6 | Theme | n/a | Dark mode only. |
| 7 | Inventory base | n/a | Behaviour follows our existing inventory app (`NOMAN1802/production`, `KS-KB-INV` variant), extended for retail + distributor. It is re-implemented on this stack, not copied. |
| 8 | HR base | n/a | Attendance, leave and payroll behaviour follows our HRMS (`HR-MNG-V1`), trimmed as above. HRMS sales and accounting are **not** reused. |
| 9 | App shape | One system | **Two standalone apps on separate subdomains** (Inventory, Engineering), each with its own client, server, database and login; HR for all staff in Engineering; the main domain kept for a possible e-commerce app (decided 2026-12-08). |
| 10 | Link between the apps | n/a | **None** (client call 2026-12-09, [ADR-0007](adr/0007-fully-separate-apps-own-stock.md)): no API, no shared database. Each app has its own users and roles, logged into with its own credentials. Engineering keeps its own stock. |

## 10. Open questions (to confirm with the client)
1. **Self check-in approval.** Should every self check-in need Manager approval, or only late or edited ones? (Current assumption: every one.)
2. **Check-in restriction.** Should check-in be limited to office Wi-Fi/IP or a GPS radius, or is it open? (Current assumption: open, with the IP address recorded.) **Answered 2026-12-19:** open, with the IP recorded on the day; a limit can come later.
3. **Payroll deductions.** Is absent or unpaid-leave pay deducted automatically (per-day = gross ÷ days in month), or does Admin enter deductions by hand? **Answered 2026-12-21:** deducted automatically by default; Admin can switch it off under Payroll → Settings.
4. **PO issued → stock.** When materials bought on a PO issued arrive, should they always be received into Engineering's stock, or are some consumed on site without a stock receipt? (The design allows both: a stock receipt is optional per PO issued.)
5. **Thermal receipts.** Do they need 80 mm receipt printing at the counter, or A4/A5 only? **Answered 2026-12-13:** A4 PDF only for now; 80 mm can come later.
6. **Language.** Is an English UI enough, or are Bangla labels or PDFs needed? (Bangla fonts can be embedded in PDFs if needed.) **Answered 2026-12-13:** English UI and PDFs; names typed in Bangla are fine.
7. **Mobile-banking fees.** Should bKash/Nagad charges be tracked, or ignored? **Answered 2026-12-13:** ignored.
8. **Manager ↔ team.** Is there one Manager for all staff, or one per team? (The model supports one manager per employee.)

## 11. Glossary
- **Challan.** Delivery note proving goods were delivered.
- **PO received.** A customer's purchase order to us; we record it.
- **PO issued.** Our purchase order to a supplier or subcontractor.
- **Bill.** A supplier's bill that we must pay.
- **Invoice (engineering).** Our demand for payment from an engineering customer, built from challans and/or service lines.
- **Sale invoice.** The showroom sale document.
- **Money receipt.** The document produced for every payment received.
- **Exchange.** A return against an earlier sale, settled by giving other goods, credit, or (approved) cash.
- **Customer credit.** Money we owe a customer after an exchange; it can be used against later sales.
- **Stock movement.** One immutable line that changes a product's stock (in one app).
- **Stock receipt.** Engineering's record of goods coming into its own stock.
