# Plan Log

> Every planning decision and next step goes here, **newest first**, with a date (YYYY-MM-DD, Asia/Dhaka).
> Format per entry: **Decided** (what we settled), **Next** (what's planned next), **Open** (waiting on someone).
> Don't rewrite old entries. If a decision changes, add a new entry that says what it replaces.

---

## 2026-12-25: The trial runs on Vercel

**Decided** (by the owner)
1. **Both apps go on Vercel for now,** so the trial doesn't wait for the client's hosting: [ADR-0008](adr/0008-vercel-for-the-trial.md), steps in [deploy.md §12](deploy.md#12-trial-on-vercel). The client's own host is still the plan for real use.
2. **Sample data only** there: Vercel has no backup job.

**Next**
- Both apps are up, each with its own database and first Admin. Next: users and sample data, then the client's trial.

---

## 2026-12-25: Videos and user manuals for the client

**Decided** (by the owner)
1. **Each app has a narrated video and a user manual in Bangla,** in [handover/](../handover/README.md) with the scripts that make them. They are filmed on sample data.
2. **They are committed to this repository although it is public.** The raw recordings are not.
3. **The Inventory sales chart is titled "Sales, last 14 days",** the days it draws. The total beside it says "In the last 7 days".

---

## 2026-12-25: The company's logo, and one color set for both apps

**Decided** (by the owner)
1. **The logo on the shop's signboard is used in both apps,** in place of the "B" mark. In the photo it is only about 70 pixels wide, so it was redrawn as a vector: `logo.svg` (login page) and `logo-mark.svg` (sidebar, browser tab: no small text), both in `client/public`. `docs/brand/bec-logo.png` is the copy to upload under Settings → Company, for printed documents.
2. **Engineering uses Inventory's colors.** This replaces "Engineering is blue" in the entry below. The name in the sidebar and the browser tab tells the apps apart.

**Open**
- The small emblem above "BEC" can't be made out in the photo, so its details are a guess. If the client has the original file (AI, PDF or a large PNG), it replaces the redrawn one.

---

## 2026-12-24: Both apps redesigned, with a light and a dark theme

**Decided** (by the owner, from three directions shown as mock-ups)
1. **The colors of "Showroom daylight":** Inventory is green, Engineering is blue, the sidebar is dark. The font is Anek Bangla, which draws English and Bangla alike.
   The owner turned down its first version the same day: every card, button, field and table had the same rounded corners, and the dashboards looked generated. **Both apps now look like an account book:** a plain sheet, blocks ruled off by lines instead of boxed, and slight rounding only on what you press or type in. Details in [design-system.md](design-system.md) (v5).
2. **A light and a dark theme, light by default,** with a switch in the user menu, remembered per device. This replaces "dark mode only" ([prd.md §9](prd.md), row 6, and §6).
3. **No logo exists yet,** so a "B" mark stands in for it on screen.
4. **Both dashboards are rebuilt around charts.** Inventory: sales per day for 14 days, this month's profit, best categories, who owes most. Engineering: revenue against costs for 6 months, this month's profit, who we owe most. They read the existing reports; the server is unchanged.
5. **Motion in the style of React Bits** (owner's suggestion), written in plain CSS and React, so no animation library joins the stack. Only on the dashboards, the login page and the theme switch.
6. **Otherwise only the look changed.** Routes, permissions, calculations, API calls, labels and messages are the same. On the POS the Note field moved under the cart, and the total and Complete sale stay on screen while a long cart scrolls.

**Open**
- The client's logo (already on the waiting list) replaces the "B" mark.

---

## 2026-12-24: Messages no longer cover buttons

**Decided**
1. **Toasts moved from the top right to the top centre of both apps,** over the empty middle of the top bar ([design-system.md §7](design-system.md#7-small-conventions)). At the top right, two messages in a row spread over the page's main button (such as Add supplier) while the pointer was on them, and stayed open.
2. **On a phone, taps go through a toast,** because it spans the menu button and the bell. It can't be swiped away there; it closes after 4 seconds.
3. **Fixed on the way:** a toast was drawn behind an open dialog and its overlay, so an error in a dialog was dimmed, or hidden on a phone. Toasts now lie above dialogs.
4. **This settles the "Found on the way" point of the trial scripts entry below.** The scripts now say where the message appears and no longer tell testers to wait, and both PDFs are rebuilt.

---

## 2026-12-24: The client's trial scripts

**Decided**
1. **[docs/uat/](uat/README.md) holds one printable script per app,** in Bangla (owner's choice), with English labels as on screen: 31 tasks for Inventory, 29 for Engineering. Each has steps, the expected result, pass/fail and a remark. Problems and the client's result go at the end.
2. **Each script is one continuous story,** so its closing table (stock, dues, profit) checks everything before it. It runs on an empty trial database, not the live one.
3. The amounts come from walking both stories through the real screens in a browser, not from the docs.
4. The Engineering script asks prd.md §10 items 1 and 8 (approval of self check-ins; one Manager or one per team).

**Found on the way, not changed**
- A success message at the top right covers a page's main button (such as Add supplier) for a few seconds, and stays while the pointer is on it. The scripts tell testers to wait.

**Next**
- Install a trial copy of both apps when the host is known, and send the PDFs.

## 2026-12-24: Release preparation

**Decided**
1. **`node tools/release.mjs <app>` builds what is uploaded:** one archive with the server, one with the web root, plus config for cPanel (`.htaccess`), nginx, systemd and cron. [deploy.md](deploy.md) is the install, upgrade and go-live guide.
2. **The server is bundled with its packages in a release.** Loaded as about 10,000 separate files, one rehearsal took 4.8 to 5.1 s to start, over NFR-6's 4 s. Bundled it takes about 1.5 s, and the server needs no install step. pdfkit and the fonts stay as packages, since they read their own data files. Development and tests run unbundled as before.
3. **`backup` and `restore` are jobs of each server,** in plain Node, because shared hosts have no `mongodump`. A backup is the database at one moment plus the uploads, kept for 30 days. A restore only goes into an empty database. The copy off the server is the host's or client's to set up.
4. **Settings are one `.env` file in the app's folder on cPanel too** (outside the web root), because cron jobs don't see what is typed into cPanel's Node page. trd.md §5.5 is updated.
5. **`node tools/rehearse-release.mjs <app>`** installs a release on Linux behind Apache in Docker and checks it.
6. **Fixed on the way:**
   - The production log held the session cookies of every request. It now keeps only named fields, never headers.
   - The server wrote to the log file of the day it started, for as long as it ran, and `logs:prune` would delete that file after 14 days. It now starts a new file each day.
   - On a host that strips `/api`, the refresh cookie got the wrong path and sessions would have ended after 15 minutes. `keep-warm` had the same mistake.
   - The build's script folder was `/assets`, the address of Engineering's Assets page, so opening or reloading that page on a real web server gave a 404. The folder is now `/static` in both apps.
   - A tab left open during an upgrade failed on its next page. It now reloads once.

**Verified (rehearsal on a developer's computer, not the client's host)**
| | Inventory | Engineering |
|---|---|---|
| First start (NFR-6, < 4 s) | 1.4 to 1.6 s | 1.3 to 1.7 s |
| Memory after 30 report files (NFR-7, < 300 MB) | 150 MB | 154 MB |
| Highest memory in a full browser test run | 164 MB | 163 MB |

The browser tests also pass against the installed releases. A backup of the Engineering database they left (37 collections, 821 documents) came back identical. Passwords hash slowly by design (trd.md §5.5): with four browsers logging in at once on a slow computer, a password change took up to 25 s, so check logins on the client's host too.

**Next**
- Merge to `main`, then install on the client's host when it is known.

**Open**
- The client's host, domain names and logo; where the off-server backup copy goes.
- SC-6, NFR-6 and NFR-7 still have to be checked on the client's host.
- The two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-24: M7 of both apps meets on `inventory`

**Decided**
1. **`main` (1546b72, Engineering's M7) is merged into `inventory`.** Only docs conflicted; both sides are kept, and the entries below are in the order the work was merged.
2. **Inventory now runs with the three shared fixes from Engineering's browser tests** (the `Table` wrapper, `query-client.ts` and `useListParams`).
3. **Verified:** Inventory server typecheck, lint and suite (239 of 239, 41 files); client typecheck, lint, design lint and unit tests; all 39 Inventory Playwright tests in one run; first load 239,077 B; shared copies match. Engineering is identical to `main`, where its CI passed.

**Next**
- `inventory` → `main`, then fast-forward `engineering`.

**Open**
- The client's logo file.
- SC-6, NFR-6 and NFR-7 need the client's host; the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-23: Engineering notification bell built

**Decided**
1. **Engineering has the bell that app-flow.md §3 describes**, copied from Inventory's (PR #53) on `feat/m7-eng-notifications` from `engineering` (d8aee0e). Its leave, attendance and stock drift notifications were saved but nobody could read them. Those already saved show up too, as unread.
   - Same four routes, for every role, own only; the same rules: the latest 25, "99+", asked every 60 s, nothing deleted.
   - It loads lazily: the first load is 242,062 B of NFR-8's 250,000 B.
2. **A leave request sent to Admin now opens HR → Leave.** It pointed to the Manager's page (Team → Leave approvals), which is not in Admin's menu. Requests saved before this keep the old link, which Admin can still open.
3. **`@ui`:** `PopoverContent` takes a required `label` and an optional `align`, the same change as on `inventory`, made in both apps here so the copies stay equal.
4. The server sweep covers the four routes.
5. **Verified:** server typecheck, lint and the full suite (270 of 270, 40 files); client typecheck, lint, design lint and unit tests; all 39 Engineering Playwright tests; Inventory client typecheck, lint and unit tests; shared copies match.

**Next**
- PR `feat/m7-eng-notifications` → `engineering`, then both app branches into `main`. Run Inventory's Playwright there: three shared fixes came from Engineering.

**Open**
- The client's logo file.
- Unchanged: SC-6, NFR-6 and NFR-7 need the client's host; the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-23: M7 Engineering server sweep; the company logo built

**Decided**
1. **The Engineering server half of the M7 gate passes** with `engineering/server/test/m7-gate.test.ts`, on `feat/m7-eng-gate` from `engineering` (7a845ba, M7 PR 3 merged):
   - **Role sweep:** every route as Admin, Manager and Employee, without a login (401) and without the CSRF header (403), against a table written by hand from trd.md §6.4 and app-flow.md §2. No route was open to the wrong role. Payroll, salaries and assets answer only an Admin (SC-4).
   - **SC-2:** five jobs delivering 12 pieces at once deliver exactly 12. A challan and the void of the receipt that brought the same last piece: one gets it.
   - **SC-1, SC-3:** 160 mixed steps (orders, challans, invoices, goods received, POs, bills, payments, stock counts, voids) in a repeatable random order. Every 20 steps, stock equals its movements, balances equal their ledgers, and nothing is below zero.
   - **SC-5:** every PDF route, every report and the attendance report are A4 on every page and have the logo.
2. **Engineering had the same gap as Inventory: no document could print a logo.** Built the same way, with the same limits (PNG or JPG, 1 MB, 1000 px a side): `POST /settings/company/logo`, the Logo field on Settings → Company, and the logo on every PDF. `GET /files/:id` now serves the logo to Admins.
3. **Verified:** server typecheck, lint and the full suite (264 of 264, 39 files); client typecheck, lint, design lint and unit tests; all 38 Engineering Playwright tests; first load 240.8 KB of 250 KB; shared copies match.

**Next**
- PR `feat/m7-eng-gate` → `engineering`. Then Engineering's notification bell, and both app branches into `main`.

**Open**
- The client's logo file.
- Unchanged: SC-6, NFR-6 and NFR-7 need the client's host; the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-23: M7 Engineering browser tests in CI

**Decided**
1. **Engineering gets the same browser setup as Inventory** (M7 PR 3 of 4), on `feat/m7-eng-e2e` from `main` (8e88529): `pnpm test:e2e` starts its own API, in-memory database and built client, on ports of its own so both apps can be tested at once. CI runs it in two shards, and `tools/check-bundle.mjs` holds Engineering to the first-load limit (NFR-8).
2. **Page sweep (NFR-10):** every page as Admin, Manager and Employee at 1366 px and 360 px, with records that have long names. It found two problems, both fixed:
   - **The PO edit page scrolled sideways on a phone.** The hidden "Remove" column title widened the page. Fixed in the shared `Table`, in both apps.
   - **New challan and New invoice had no page title** when opened without an order.
3. **The sweep checks the page's real scroll width**, and does not count the inside of a table that scrolls in its own box.
4. **Two timing bugs found by the full runs, fixed in both apps:**
   - **A list could keep showing a record as it was before a save** (an expense just voided still said "Active") when the list was loading for the first time as the save finished. Every query now goes through `client/src/lib/query-client.ts`, which starts such a load again.
   - **Opening a row right after typing in a search** could add the search to the new page's address. `useListParams` now changes the address only of its own page.
5. **Two tests fixed:** the holiday test uses next year instead of a fixed 2027, and the stock receipt test checks the product's history instead of text left from the page before.
6. **Verified:** all 37 Engineering Playwright tests: 36 in one full run on a fresh database, and the receipt test on a rerun after its fix. Both clients: typecheck, lint, design lint and unit tests; first load 240,707 B (Engineering) and 237,824 B (Inventory). Engineering server typecheck and lint; shared copies match. Inventory's own Playwright run comes when this meets the `inventory` branch.

**Next**
- PR `feat/m7-eng-e2e` → `engineering`, then Engineering's server sweep and company logo.

**Open**
- The notification bell in Engineering is not planned into a PR yet.

---

## 2026-12-23: Inventory notification bell built

**Decided**
1. **The bell that app-flow.md §3 describes now exists in Inventory**, on `feat/m7-inv-notifications` from `inventory` (15b693b), with the server sweep (PR #52, 71697d4) merged in. This answers the sweep entry's open item for Inventory: refund requests, refund decisions and stock drift were saved but nobody could read them. Those already saved show up too, as unread.
   - Server: `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`. Any signed-in role, own only; someone else's is a 404, also for Admin.
   - Client: the unread count in the top bar for every role, asked every 60 s while the tab is visible. Choosing a notification marks it read, opens its page and refreshes that page's data.
2. **Where the docs were silent** (my call): the bell lists the latest 25 with no page for older ones, a count over 99 shows as "99+", and nothing deletes old notifications.
3. **The bell loads lazily.** Its popover took the first load from about 238 KB to 247,960 B, close to NFR-8's limit; lazily it is 238,985 B. Engineering starts at 240,636 B, so its bell must be lazy too.
4. **The server sweep covers the four routes** as every role, without a login and without the CSRF header.
5. **`@ui`:** `PopoverContent` takes a required `label` and an optional `align`. Nothing used it before. Copied to Engineering.
6. **Verified:** server typecheck, lint and suite (239 of 239, 41 files); client typecheck, lint, design lint and unit tests; all 39 Playwright tests (four timed out on a busy machine and passed when run again); Engineering client typecheck, lint and unit tests; shared copies match.

**Next**
- PR `feat/m7-inv-notifications` → `inventory`.
- The same bell for Engineering.

**Open**
- **Engineering still has no bell:** its leave, attendance and stock drift notifications are saved, but nobody can read them.
- The client's logo file.
- Unchanged: SC-6, NFR-6 and NFR-7 need the client's host; the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-23: M7 Inventory server sweep; the company logo built

**Decided**
1. **The Inventory server half of the M7 gate passes** with `inventory/server/test/m7-gate.test.ts`, on `feat/m7-inv-gate` from `inventory` (15b693b, M7 PR 1 merged):
   - **Role sweep:** every route as Admin, Manager and Showroom staff, without a login (401) and without the CSRF header (403), against a table written by hand from trd.md §6.4 and app-flow.md §2. No route was open to the wrong role. Showroom staff get no money-out payment and no cost in the pages they sell from.
   - **SC-2:** five counters selling 12 pieces at once sell exactly 12. A sale, a damage report and an exchange for the same last piece: one gets it.
   - **SC-1, SC-3:** 160 mixed steps (sales, purchases, payments, damage, exchanges, stock counts, voids) in a repeatable random order. Every 20 steps, stock equals its movements, balances equal their ledgers, and nothing is below zero.
   - **SC-5:** every PDF route and report is A4 on every page and has the logo.
2. **SC-5 found a gap: no document could print a logo.** The upload was put off to M1 (entry of M0) and never built, while the PDF kit was ready for it. Built now in Inventory: `POST /settings/company/logo`, `GET /files/:id` for the preview, the Logo field on Settings → Company, and the logo on every PDF.
3. **Logo limits** (my call): PNG or JPG, 1 MB, 1000 px a side. It prints about 2 cm wide, and a larger one slows every document. An uploaded logo can be replaced, not removed.
4. **Verified:** server typecheck, lint and suite (233 of 233, 40 files); client typecheck, lint and design lint; all 38 Playwright tests (over several local runs; CI runs them together); shared copies match.

**Next**
- PR `feat/m7-inv-gate` → `inventory`, then the same two pieces for Engineering. Engineering has the same logo gap, on all its PDFs.

**Open**
- **The notification bell is documented but not built in either app** (app-flow.md §3; `/notifications` in trd.md §6.4). Refund requests, leave requests and decisions, and stock drift are saved, but nobody can read them. Waiting for the owner to say whether it goes into M7.
- The client's logo file.
- Unchanged: SC-6, NFR-6 and NFR-7 need the client's host; the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-23: M7 started; Inventory browser tests in CI

**Decided**
1. **M7 goes in four PRs, Inventory first** (my call; the plan gives only the gate): Inventory browser tests, page sweep and bundle limit (this one); Inventory server sweep (every route × role, SC-1 to SC-3, SC-5 PDFs); then the same two for Engineering.
2. **`pnpm test:e2e` is now one command** in Inventory: it starts the API on a new in-memory database and the built client, on ports `pnpm dev` doesn't use. It can't touch a real database.
3. **Playwright runs in CI for Inventory**, in two shards. Traces are kept for 7 days when a test fails.
4. **Page sweep (NFR-10):** every page as Admin, Manager and Showroom staff at 1366 px and 360 px: it opens without an error or sideways scroll, or says "no access". No page needed a fix. It checks Chromium at phone width, not a real phone.
5. **Bundle limit (NFR-8):** `tools/check-bundle.mjs` fails CI at 250,000 B gzip or more of first-load JavaScript. Inventory is at 237,724 B, Engineering at 240,636 B; its CI check comes with its PR.
6. **Two weak tests fixed:** the POS test picks 15% VAT instead of relying on the default the shell test changes, and menu links are matched exactly (the dashboard's "See suppliers" also matched "Suppliers").
7. **Verified:** Playwright 37 of 37 on a fresh database; server and client typecheck and lint; client unit tests. The CI job itself runs first on the PR.

**Next**
- PR `feat/m7-inv-e2e` → `inventory`, then the Inventory server sweep.

**Open**
- SC-6, NFR-6 and NFR-7 need the client's host.
- Unchanged: the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-23: Engineering expense numbers are EEX

**Decided**
1. **New Engineering expenses are numbered `EEX-YYYY-NNNNNN`**, as schema.md §1 lists, so a number shows which app it came from *(owner, 2026-12-22)*. This covers expenses entered by hand and the Salary expense payroll posts. Built on `feat/m6-eng-eex` from `engineering` (10d63e6, M6 on `main`).
2. **Numbers already issued as `EXP-…` stay**, and search still finds them. There is no migration. `EEX` has its own counter, so it starts at 000001. Inventory keeps `EXP`.
3. Docs: schema.md §8 note, trd.md `/expenses` and mark-paid rows.
4. **Verified:** server typecheck, lint and suite (250 of 250, 38 files); client typecheck and lint; the expenses and payroll Playwright specs; shared copies match.

**Next**
- PR `feat/m6-eng-eex` → `engineering`, then `engineering` → `main`.

**Open**
- Unchanged: the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-22: Inventory M6 gate

**Decided**
1. **The Inventory half of the M6 gate passes** ("each app's report totals reconcile with its seeded scenario") with a new gate test, `inventory/server/test/m6-gate.test.ts`, on `feat/m6-inv-gate` from `inventory` (92af536, reports PR #46 merged). It seeds last month through the API:
   - An opening the day before: a customer due, a supplier payable and stock, locked.
   - A purchase on credit; a credit sale with VAT; a cash walk-in sale; another walk-in sale, voided.
   - A receipt against the sale and a payment to the supplier; another receipt, voided.
   - An exchange with a top-up; a broken lamp, written off.
   - Expenses in two categories, one voided.
2. **Each report is checked against something it doesn't compute itself:**
   - **Customer and supplier dues:** each party's closing today is its cached balance, and the totals are the dashboard's. The two halves of the range chain, and their charged and paid add up to the whole.
   - **Stock:** each product's closing today is its stock, and the value is stock × average cost. The halves chain.
   - **Sales and expenses:** the active documents in the range. Purchases, exchanges and damage on hand-worked totals.
   - **Profit and loss:** the owner's rule on hand-worked figures (net sales 2,200; cost of goods 1,240; damage 60; expenses 1,300; net −400). The halves add up to the whole, and sales by category totals the net sales.
   - **Daily:** one day's sales, and an exchange top-up counted as money in; a voided receipt is not.
   - **Excel:** each file's total row is the view's total.
3. **NFR-5, Inventory:** the sales report and its Excel on 20,000 rows each come back in under 10 s. The whole test, inserting the rows included, took 6.5 s locally. NFR-5 is now verified in both apps.
4. **Verified:** server typecheck, lint and suite (219 of 219, 39 files); shared copies match. No client code changed since the reports PR (Playwright 34 of 34 there).

**Next**
- PR `feat/m6-inv-gate` → `inventory`, then PR `inventory` → `main` (M6 Inventory), then fast-forward `engineering`; the Engineering `EEX` PR.

**Open**
- Unchanged: the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-22: Inventory reports built

**Decided**
1. **Inventory profit and loss** *(owner, 2026-12-22)*: active documents dated in the range, without VAT. Net sales = sales + exchange replacements − exchange returns (their VAT share taken off). Cost of goods = cost of goods sold and issued on exchanges − cost of goods returned. Then less damage written off in the range, less expenses by category. Written into trd.md §5.3.
2. **Daily report** *(owner, 2026-12-22)*: the counter day, the same for every role: that day's sales, money received by method (sales, later payments, exchange top-ups), exchanges and cash refunds paid. No costs, purchases or expenses.
3. **Sales by category** *(owner, 2026-12-22)*: net, returns taken off: sale lines (no VAT, before the invoice discount) less what came back on exchanges in the range, plus replacements.
4. **Inventory reports built** on `feat/m6-inv-reports` from `inventory` (9ac173a, dashboard PR #45 merged). Ten range reports plus the Daily report, each on screen and as Excel and PDF, on Engineering's reports page. One column list drives each export's Excel sheet and PDF table.
5. **My calls** (the docs were silent):
   - The Reports picker lists Daily first and opens its page; Admin's and Manager's menus stay as app-flow §3 (no separate Daily link).
   - Stock is saleable stock only; voids show as an out and its reversal in.
   - Customer and supplier dues use Engineering's period movement (opening, charged, paid, closing from the ledger).
   - The stock PDF leaves out average cost (Excel keeps it), as Engineering's.
   - Docs: trd §5.3 and the `/reports` rows, app-flow §4.9, srs FR-A8-03.

**Next**
- The Inventory M6 gate (reports reconcile with a seeded month; NFR-5's Inventory half), then PR `inventory` → `main`; the Engineering `EEX` PR.

---

## 2026-12-22: Inventory dashboard built

**Decided**
1. **Top products** *(owner, 2026-12-22)*: this month, the 1st to today, the top 5 by net sales amount. Net means each sale line's total less the part since returned on an exchange. Goods issued on an exchange are not counted.
2. **Showroom staff and the dashboard** *(owner, 2026-12-22)*: staff have no Dashboard page (app-flow.md §2 menu). `GET /dashboard` gives them only today's sales and purchases, and the Daily report (reports PR) is their daily view. This settles FR-A8-02's "daily figures only".
3. **Inventory dashboard built** on `feat/m6-inv-dashboard` from `inventory` (92851e4, expenses PR #44 merged), on Engineering's card layout. Cards: today's sales and purchases, customer dues, supplier dues, low stock and top products. Each card links to its list. The "Opening balance not locked" banner shows until opening is locked.
4. **My calls** (the docs were silent):
   - Money totals are as on the documents, VAT included.
   - Dues count positive cached balances only, top 5 largest.
   - Low stock is as the Low stock page (active, at or below a minimum above 0), the 5 emptiest first.
   - Docs: trd `/dashboard` row, app-flow §1.1, srs FR-A8-02.

**Next**
- Inventory reports PR (with the Daily report), then the Inventory M6 gate; the Engineering `EEX` PR.

---

## 2026-12-22: Inventory M6 started: expenses built

**Decided**
1. **Inventory's starting expense categories** *(owner, 2026-12-22)*: the seed inserts Rent, Utilities, Transport, Salary and Others (FR-A8-01) once, into an empty collection. All are ordinary: renamed or switched off like any other, so a later seed never undoes a change.
2. **Expense numbers show their app** *(owner, 2026-12-22)*: Inventory keeps `EXP` (schema.md §1). Engineering was built with `EXP` too, though schema.md gives it `EEX`. A small PR into `engineering` will switch Engineering's new expense numbers to `EEX-YYYY-NNNNNN`; the numbers already issued stay.
3. **Inventory expenses built** on `feat/m6-inv-expenses` from `inventory` (main c6f0390), on Engineering's pattern:
   - Admin and Manager (`expenses.manage`); void is Admin only (`records.void`).
   - No system category and no payroll link.
   - Categories are never deleted; expenses are voided with a reason, never edited or deleted.
   - Docs: schema §8, trd (expenses rows), app-flow §4.9a, srs FR-A8-01.

**Next**
- Inventory dashboard PR, then reports, then the Inventory M6 gate (with NFR-5's Inventory half).
- The Engineering `EEX` PR into `engineering`.

**Open**
- Unchanged: the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-21: Engineering M6 gate

**Decided**
1. **The Engineering half of the M6 gate passes** ("each app's report totals reconcile with its seeded scenario") with a new gate test, `engineering/server/test/m6-gate.test.ts`, on `feat/m6-gate` from `engineering` (cc37b81, reports PR #41 merged). It seeds a month through the API:
   - Opening balances and stock.
   - Two jobs with challans and invoices, one invoice voided and invoiced again.
   - Payments in and out, one voided.
   - A PO with stock, site-material and service lines, billed in two parts, and a bill with no PO.
   - Expenses, one voided.
   - The month's payroll, marked paid.
2. **Each report is checked against something it doesn't compute itself:**
   - **Receivables and payables:** each party's closing balance today is its cached balance, and the totals are the dashboard's. The first half of the range closes at the second half's opening, and the halves' charged and paid add up to the whole.
   - **Stock:** each product's closing today is its stock, and the value is stock × average cost. The halves chain.
   - **Expenses:** the expense list for the range, payroll's salary included.
   - **Revenue:** the active invoice list for the range.
   - **Profit and loss:** the owner's rule on hand-worked figures (revenue 1,900; challan goods 750; bill lines not into stock 2,300). The two halves add up to the whole.
   - **Excel:** each file's total row is the view's total.
3. **NFR-5, Engineering:** the expenses report and its Excel on 20,000 rows each come back in under 10 s. The whole test, inserting the rows included, took 3.5 s locally. Inventory's half comes with its own reports.
4. **Verified:** server typecheck and lint, and the gate test (2 of 2).
   - The full server suite was still running at commit time; its result goes in the PR.
   - No client code changed since the reports PR (Playwright 30 of 30 there).

**Next**
- PR `feat/m6-gate` → `engineering`, then PR `engineering` → `main` (M6 Engineering), then fast-forward `inventory`; then Inventory M6 (expenses, dashboard, reports, gate).

**Open**
- Unchanged: the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-21: Engineering reports built

**Decided**
1. **What the Engineering reports show** *(owner, 2026-12-21; the docs named the reports but not their columns)*:
   - **Receivables and payables: period movement.** Per party: the balance before the start date, invoiced (or billed) in the range, paid in it, and the balance at the end. Parties with nothing to show are left out.
   - **Stock: movement plus today's cost.** Per product: opening, in, out and closing quantity for the range from the stock history; value = closing × the product's current average cost (past average costs aren't kept).
   - **P&L bill lines "that didn't go into stock":** every bill line except one billed against a PO goods line with a product. So service lines, free-text lines and goods without a product count, without VAT, by bill date.
2. **The Engineering P&L rule is written in trd.md §5.3.** It replaces the old "− bills" there with the owner's rule from the entry below (revenue without VAT − challan goods at cost − bill lines not into stock − expenses).
3. **My calls where the docs were silent:**
   - Every report needs `from` and `to` (`from ≤ to`); the page opens on profit and loss for this month.
   - Voided documents never count; a void's ledger reversal counts on its own date in the dues reports.
   - Payments are told apart from charges by their ledger reference; an opening entry dated inside the range counts as charged.
   - The expenses report lists every expense and the totals by category; the challan cost report shows whether each challan is invoiced.
   - Excel files are `<report>-<from>-to-<to>.xlsx`, with a total row; the PDF uses the one pdfkit kit with the period in the header.
4. Dashboard PR #40 merged into `engineering` (1cc9f87).

**Next**
- Engineering M6 gate: NFR-5 (a report and its Excel on ≤ 20k rows in < 10 s) is checked there; then PR `engineering` → `main` (M6 Engineering), then Inventory M6.

**Open**
- Unchanged: the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-21: Engineering dashboard built

**Decided**
1. **What the Engineering Admin dashboard shows** *(owner, 2026-12-21; app-flow.md only said "jobs, receivables, today's attendance")*:
   - Jobs: open jobs by state, and challans not yet invoiced (count and value at the order's rates).
   - Receivables: total customer dues, overdue invoices, the top 5 customers by due.
   - Payables: total supplier dues.
   - Today's attendance: present, late, absent, on leave, not checked in, plus check-ins and leave waiting for approval.
   - Each card links to the list behind it.
2. **My calls where the docs were silent:**
   - The "Opening balance not locked" banner (app-flow.md §4.1) shows on this dashboard too, until Engineering's opening is locked.
   - `GET /dashboard` uses `reports.all` (Admin only), like the area already did.
   - Advances (negative balances) are left out of receivables and payables.
3. Expenses PR #39 merged into `engineering` (cf5c7bd).
4. `expenses.spec.ts` now finds the category Name box inside the dialog: on a database reused from an earlier run, a "Rename Fuel …" button matched too.

**Next**
- Engineering reports PR (write the P&L rule in trd.md), then the Engineering M6 gate, then Inventory M6.

**Open**
- Unchanged: the two leave choices (FR-B5-04's month report; leave crossing 31 December is split).

---

## 2026-12-21: M6 started: Engineering expenses built

**Decided**
1. **Engineering goes first in M6, then Inventory.** *(owner, 2026-12-21)*
2. **Each app's M6 is four PRs from its app branch:** expenses, dashboard, reports, then the gate. *(owner, 2026-12-21)*
3. **Engineering profit and loss for a date range** *(owner, 2026-12-21)*:
   - Revenue: invoices without VAT.
   - Minus the stock cost of goods sent on challans.
   - Minus bill lines that didn't go into stock.
   - Minus expenses, salary included.
   - Built in the reports PR; trd.md gets the rule then.
4. **Engineering expenses built** (the docs were silent on these points; my calls, kept small):
   - Admin only (`expenses.manage`); void needs `records.void`.
   - A hand entry can't use the `Salary` category, since payroll posts that one.
   - Payroll's Salary expense links to its month and can't be voided here.
   - Categories are renamed or switched off, never deleted.
   - Expenses are voided with a reason, never edited or deleted.
   - New: category `isActive` and expense `void`; trd, schema and app-flow updated.
5. **prd.md §10 question 3 (payroll deductions) marked answered**, from the payroll entry below.

**Next**
- Engineering dashboard PR, then reports, then the Engineering M6 gate.

**Open**
- The owner still needs to confirm two leave choices: FR-B5-04's month report is the attendance month report, and leave crossing 31 December is split.

---

## 2026-12-21: M5 gate green

**Decided**
1. **The M5 test gate passes** on `engineering` (fb01b3d, PR #36 merged) plus a new gate test on `feat/m5-gate`. The M5 row is "as the old M4 gate":
   - **Late, absent and missing check-out:** `engineering/server/test/m5-gate.test.ts` runs a past month. Admin enters a late day and a day with no check-out. `attendance:close-day` then flags the missing check-out and writes the absence, skips someone not yet employed, and is safe to run twice. Also `attendance.e2e.test.ts`.
   - **Leave charged-days cases (the ported HRMS rules):** `leave.e2e.test.ts` (FR-B5-01…03). In the gate test, back-dated sick leave and unpaid leave approved by the Manager mark the days On leave; unpaid is refused back-dated until Admin allows it.
   - **Payroll totals:** the gate test opens the month from that attendance and leave. Each line has the right late, absent, paid and unpaid days and the absence deduction; the joiner is pro-rated; the run's total is the sum of the lines. Mark paid posts one Salary expense for that total and no ledger entry. Also `payroll.e2e.test.ts` (FR-B6-01…04).
   - **Staff and Employee get 403 on every payroll route and see no payroll UI:** the gate test's sweep, as Manager and Employee, of every payroll route plus the HR-admin writes (employees, attendance entry and correction, holidays, leave types, attendance and payroll settings, assets). An Employee also can't read the team's attendance, balances or calendar. What Manager and Employee can read carries no pay field. The UI half: `client/e2e/payroll.spec.ts` (no Payroll in an Employee's menu; the page is closed to them).
   - **Nobody hears about salary:** the gate test checks that no notification anyone got mentions pay, while the leave notifications still go out.
2. **The standing parts:** each feature's API tests and the Playwright suite over all three roles.
   - The last full Playwright run, recorded in the payroll PR, was 26 of 27. The payroll spec failed there on an ambiguous Month field; it passed on its own after its fix.
   - No client code changed since then.
3. **Verified:**
   - server: typecheck, lint and the full suite (34 files, 236 tests, 2 new);
   - `check-shared-copies`: 35 match.

**Next**
- PR `feat/m5-gate` → `engineering`, then PR `engineering` → `main` (M5), then fast-forward `inventory`.
- M6 (expenses, dashboard, reports).

**Open**
- The owner still needs to confirm two leave choices: FR-B5-04's month report is the attendance month report, and leave crossing 31 December is split.

---

## 2026-12-21: M5 payroll built

**Decided**
1. **The expenses models are built now, minimal** (expense categories with a system `Salary`, expenses `EXP-…`). Mark paid posts the Salary expense in the same transaction. Only payroll writes expenses until M6 adds the page and hand entries. Answers the open question in the leave and attendance entries. *(owner, 2026-12-21)*
2. **Absence is deducted by default** (`payroll.absenceDeduction: PER_DAY_OF_GROSS`); Admin can switch it off under Payroll → Settings. *(owner, 2026-12-21)*
3. **A month can be opened from the current month back.** Days not yet closed count as present; Regenerate refreshes the draft later. *(owner, 2026-12-21)*
4. **A run takes everyone employed that month who has a salary set**, active or not, pro-rated by days employed. The draft lists who was left out for having no salary. *(owner, 2026-12-21)*
5. **Built:**
   - Payroll page (Admin only) with three tabs: Months (open a month), Salaries (set basic, allowances, deductions) and Settings.
   - The month page: lines, ± adjustment with a note, Regenerate, Approve (confirm), Mark paid (date, method). Pay sheet and pay slips as PDF, plus Excel.
   - New `GET /salary-structures`; settings key `payroll`.
6. **Payroll arithmetic lives in Engineering's `payroll-calc.ts`, not `@shared/calc`.** The calc file is copied from Inventory, and payroll is Engineering only.

**Next**
- M5 gate: the HR and payroll 403 sweep, the leave and payroll checks, then `engineering` → `main`.

**Open**
- The owner still needs to confirm two leave choices: FR-B5-04's month report is the attendance month report, and leave crossing 31 December is split.
- The client's own leave policy and employee list.

---

## 2026-12-19: M5 leave built

**Decided**
1. **Leave types are seeded with the Bangladesh Labour Act defaults** until the client sends their policy; Admin edits them in Settings → Leave types. *(owner, 2026-12-19)*
2. **Earned leave builds up at 1 day per 18 days worked** (Present or Late), up to 60 days held. *(owner, 2026-12-19)*
3. **Casual and Sick are pro-rated by month for joiners** (the join month counts). *(owner, 2026-12-19)*
4. **Only Earned leave carries over**, by the `leave:year-rollover` job on 1 January. Casual and Sick reset. *(owner, 2026-12-19)*
5. **An Admin's own leave needs no approval**, as with attendance.
6. **Built:**
   - Me → Leave (balances, apply with a live charged-days preview, cancel while pending) and balance cards on `/me`.
   - Team → Leave approvals (Manager) and HR → Leave (Admin): approve, reject with a reason, Admin cancels approved leave; a month calendar.
   - Settings → Leave types.
   - Approval marks the charged days On leave in attendance; the employee and manager get in-app notes.
   - `GET /leave-requests/preview` (new) and `leave:year-rollover [YYYY]`.
7. **FR-B5-04's month report is the attendance month report**, whose On leave column counts approved leave. No separate leave report.

**Next**
- Payroll PR: structures, month run from attendance and leave, adjust, approve, mark paid, pay sheet and slips.

**Open**
- Payroll: "Mark paid posts a salary expense", but expenses are M6. Ask the owner when the payroll PR starts.
- The client's own leave policy (still listed as needed): the seeded types change to match it.

---

## 2026-12-19: M5 attendance built

**Decided**
1. **Self check-in is open; the IP is recorded** (prd §10 Q2 answered). *(owner, 2026-12-19)*
2. **A rejected self check-in counts as Absent.** The times stay for the record, and the employee gets an in-app note. *(owner, 2026-12-19)*
3. **close-day covers every active employee on the books**, self check-in or not. Admin enters or corrects the days of staff without self check-in. *(owner, 2026-12-19)*
4. **A second Check in or Check out tap returns 200 and changes nothing** (app-flow.md §6.1 wins over trd's "422 if already done"; trd updated). *(owner, 2026-12-19)*
5. **An Admin's own self check-in needs no approval.** *(owner, 2026-12-19)*
6. **Built:**
   - `/me` today card (with the unlinked warning) and Me → Attendance.
   - HR → Attendance (Admin) and Team → Attendance (Manager): daily list with filters, approve, reject with a note, bulk approve, and the month report with Excel (grid) and PDF (totals).
   - Admin enters a day (`POST /attendance`, new) or corrects one, always with a reason.
   - `attendance:close-day [date]`.
   - The machine routes `/api/iclock/*` answer 501 in plain text. They're public, mounted before the CSRF check, since a device has no login or cookies.
7. **The month report PDF shows totals only.** A 31-day grid doesn't fit A4 portrait; the Excel file has the full grid.

**Next**
- Leave PR: leave types seeded from the BD Labour Act, balances, apply/approve/reject/cancel, calendar. An approved leave marks the days On leave.

**Open**
- Payroll: "Mark paid posts a salary expense", but expenses are M6. Ask the owner when the payroll PR starts.

## 2026-12-17: M5 HR setup built

**Decided**
1. **M5 is built in five PRs**, each from `engineering`:
   1. HR setup (this one): the user ↔ employee link, a Manager's read of their team, holidays, and the attendance rules setting.
   2. Attendance: self check-in/out, the `/me` page, approvals (single and bulk), Admin correction with a reason, the `attendance:close-day` CLI job, the month report, and the machine ingestion stub (501).
   3. Leave: leave types seeded from the BD Labour Act with a settings page, balances, apply/approve/reject/cancel, and the calendar.
   4. Payroll.
   5. The M5 gate.
2. **A login's employee can be set on create and changed or cleared later** (PATCH `/users/:id` `employeeId`). One login per employee; the employee must be active. *(owner, 2026-12-17)*
3. **The link stays optional.** An unlinked Manager or Employee sees "Your login isn't linked to an employee yet; ask Admin" on `/me` (built with attendance), and the Users list shows "Not linked". An unlinked Manager reads no team. *(owner, 2026-12-17)*
4. **A Manager reads their team on `/employees`** (`attendance.team`): their reports and themself, never the assets they hold (SC-4). Writes stay Admin only. The M4 gate's 403 sweep now checks a Manager's POST instead of the GET.
5. **Holidays can be deleted** (no stock or money effect), audited. Every role reads them; Admin writes.
6. **Settings → Attendance rules** (`attendance` key): office start and end, grace minutes, weekend days (default Friday) and whether self check-ins need approval.

**Next**
- Attendance PR (item 1.2).

**Open**
- Payroll: "Mark paid posts a salary expense", but expenses are M6. Ask the owner when the payroll PR starts.

## 2026-12-17: M4 gate green

**Decided**
1. **The M4 test gate passes** on `engineering` (276ee54, PR #30 merged) plus a new gate test on `feat/m4-gate`. Against the M4 row of the milestone table, which is the 2026-12-03 M3 gate plus three checks:
   - **PO → two challans → invoice → part and full payment show the right states:** `engineering/server/test/m4-gate.test.ts` walks Received → Partly delivered → Delivered → (a void back to Partly delivered) → Delivered → Invoiced → Paid. Also covered by `challans.e2e.test.ts`, `eng-invoices.e2e.test.ts`, `payments.e2e.test.ts` and `order-state.test.ts`.
   - **Over-delivery blocked:** `challans.e2e.test.ts` (`OVER_DELIVERY`), and again in the gate test.
   - **Showroom and challan share stock:** no longer applies. Since ADR-0007 the two apps keep separate stock, so a challan takes only Engineering's stock.
   - **Non-Admin 403 on all routes:** `route-permissions.test.ts` (every route has `authorize()`), Engineering's role map (Manager and Employee hold only attendance and leave permissions), a 403 test in each feature's `*.e2e.test.ts`, and the gate test's sweep of every business area as Manager and Employee.
   - **Movement sums = product counters in Engineering:** the gate test runs the opening lock, a PO issued received against and billed, a receipt voided, a stock count, three challans (one voided) and two invoices on the same products. Then `findDrift` and the `stock:integrity` job report no drift, and the customer's and supplier's cached balances equal their ledgers.
   - **Two parallel challans for the last unit → one succeeds:** `challans.e2e.test.ts` "SC-2 …".
   - **Voiding a challan restores stock:** `challans.e2e.test.ts`, and again in the gate test (switches back from 18 to 24).
2. **The standing parts:** each feature's API tests and the Playwright suite over all three roles.
   - The last full Playwright run, recorded in the assets entry, was 22 of 23. The invoice spec failed there on a VAT default left by an earlier run; it passed on its own after its fix.
   - No client code changed since then.
3. **Verified:**
   - server: typecheck, lint and the full suite (29 files, 208 tests, 2 new);
   - `check-shared-copies`: 35 match.

**Next**
- PR `feat/m4-gate` → `engineering`, then PR `engineering` → `main` (M4).
- M5 (HR and payroll in Engineering) from `engineering`. It builds on the M4 employees.

---

## 2026-12-17: M4 Engineering assets (and employees) built

**Decided**
1. **Employees came forward from M5 to M4** (owner's choice): assets need someone to give them to. Built minimal and Admin only (`attendance.all`): HR → Employees list, add and edit, activate and deactivate, `EMP-` codes, manager, machine PIN. The Manager's team read, user links, attendance and leave stay in M5. schema.md §10 and trd.md HR updated.
2. **Built** on `feat/m4-assets`, cut from `engineering` at `37ba435` (PR #29 merged): the asset register (FR-B3-01…06), Admin only (`assets.manage`).
   - Add (In store), edit details, give to an active employee from a date (In use), take back into the store or into repair, mark In store / In repair / Sold / Lost by hand while nobody holds it. The full holder history shows on the asset's page.
   - Search by tag, name or serial; filter by type, status and holder; Excel import (preview, then commit; a known tag updates details) and export.
   - Deactivating an employee who holds assets warns and lists them (app-flow.md §5.3); it is not blocked.
3. **Decisions where the docs were silent or disagreed** (schema.md, trd.md updated):
   - The asset field is **`status`**, not schema.md's `state` (owner's choice), matching the API.
   - **Assign only from In store.** "Already held" is `409 DUPLICATE` (the copied `errors.ts` has no closer 409 code); In repair, Sold or Lost is `422`.
   - The assign date can't be before the last return; the return date can't be before it was given; neither in the future.
   - Assign and return are audited as `UPDATE` with `event: ASSIGN | RETURN` (the audit action list is a copied enum).
4. **Also:** `eng-invoice.spec.ts` now picks VAT 15% itself; the shell spec changes the default rate, so a second run on the same database failed.
5. **Verified:**
   - server: typecheck, lint, 28 files / 206 tests;
   - client: typecheck, lint, `lint:ds`, 13 unit tests, build (entry about 238,900 B gzip, under NFR-8);
   - Playwright: full run 22 of 23 (the new asset spec passing; the invoice spec failed on the VAT default the earlier shell run left behind), then the invoice spec passed on its own after the fix;
   - `check-shared-copies`: 35 match.

**Next**
- PR `feat/m4-assets` → `engineering`.
- Then the M4 gate.

---

## 2026-12-17: M4 Engineering payments built

**Decided**
1. **Built** on `feat/m4-payments`, cut from `engineering` at `e7367ef` (PR #28 merged), mirroring Inventory's payments.
   - **Money in** (FR-B1-06): `/payments` IN gives a money receipt `EMR-…` against engineering invoices and the customer's opening due (after lock); the rest is customer credit. Money paid posts `PAYMENT_IN` through LedgerService.
   - **Money out** (FR-B2-03): OUT gives a payment voucher `EPV-…` against bills and the opening payable; the rest is a supplier advance. It posts `PAYMENT_OUT`.
   - `CREDIT_BALANCE` uses credit or advance: fully allocated, no ledger entry. Void (`records.void`) makes documents due again and reverses the entry; blocked once its credit or advance is used.
   - **Paid job** (FR-B1-07): fully invoiced and every active invoice paid. Invoices, challans, payments and their voids re-derive it.
   - The opening payable can't be changed below what is allocated to it (schema.md rule, now in Engineering too).
   - Client: Money → Payments (in/out list, Receive money, Pay supplier, page with Print and Void); "Receive payment" on an invoice, "Pay" on a bill. One form serves both directions.
2. **Decisions where the docs were silent** (trd.md, schema.md updated):
   - **Both directions are Admin only**, through `payments.in` and `payments.out` (both Admin in Engineering's role map), as trd.md §6.4 says.
   - **The list defaults to money in** (Inventory's defaults to out, its supplier screen being first).
   - **A zero-total invoice counts as paid** for the job's Paid state (nothing is owed on it).
   - The customer opening due has no "not below received" check, as in Inventory; only the supplier payable has one (schema.md).
3. **Verified:**
   - server: typecheck, lint, 27 files / 202 tests;
   - client: typecheck, lint, `lint:ds`, 13 unit tests, build (entry about 240,400 B gzip, under NFR-8);
   - Playwright: 22, the new payment spec passing; `parties.spec.ts` failed once on a search-box timing race in the full run and passed twice on its own;
   - `check-shared-copies`: 35 match.

**Next**
- PR `feat/m4-payments` → `engineering`.
- M4 continues: assets; then the M4 gate.

---

## 2026-12-17: M4 Engineering purchasing built

**Decided**
1. **Built** on `feat/m4-purchasing`, cut from `engineering` at `7b0d716` (PR #27 merged).
   - **PO issued** (FR-B2-01, FR-B2-04): `/vendor-orders` with `PO-` numbers. Draft (editable) → Issue (locked, PDF to send) or Cancel. Lines are a stocked product, site material in free text, or a service; VAT is an amount, as the supplier charges it. It can be linked to a job.
   - **Bills** (FR-B2-02, FR-B2-03): `/bills` with `BILL-` numbers, from a PO issued (pre-filled with what is left to bill) or standalone, with the supplier's bill number and file. One `withTx` adds to the PO's billed quantities (Partly billed / Billed) and posts a `BILL` credit to the supplier through LedgerService. Void (`records.void`) reverses it; refused once money is allocated.
   - **Stock receipts** can now name a supplier and a PO issued: "Receive goods" on the PO fills in what is left to receive, and the receipt keeps the PO's received quantities.
   - Client: Purchasing → PO issued (list, new, edit draft, page with Issue, Print, Make bill, Receive goods, Cancel) and Bills (list, new, page with Print, Void and the supplier's file); "Issue PO" and a PO list on the job page; a supplier picker and a job picker.
2. **Decisions where the docs were silent** (trd.md and schema.md updated):
   - **A PO can be changed only as a draft**, through `PATCH /vendor-orders/:id`, which the trd did not list before.
   - **Bills and receipts need an issued PO**: a draft or cancelled PO is refused.
   - **A PO line is billed or received at most up to its quantity** (`400`); lines not on the PO, e.g. transport, are allowed on a bill.
   - **Cancelling a PO** needs nothing billed or received yet.
   - **The state follows billing only** (Issued → Partly billed → Billed); received quantities show per line.
   - **A zero-total bill posts no ledger entry** (same as invoices).
   - `PARTLY_BILLED`, `BILLED` and `CANCELLED` show as neutral badges through `statusOf`'s fallback; the shared `ui/status.ts` (a copied file) is not changed.
3. **Verified:**
   - server: typecheck, lint, 26 files / 197 tests;
   - client: typecheck, lint, `lint:ds`, 13 unit tests, build (entry 237,556 B gzip);
   - Playwright: 21/21, including the new purchasing spec.

**Next**
- PR `feat/m4-purchasing` → `engineering`.
- M4 continues: payments in and out (with `paidAmount`/`paymentStatus` on invoices and bills, the Paid state, and the "opening payable not below paid" check), assets; then the M4 gate.

---

## 2026-12-17: M4 Engineering invoices built

**Decided**
1. **Built** on `feat/m4-invoices`, cut from `engineering` at `9a43223` (PR #26 merged). Last of the three jobs pieces; PO received → challan → invoice now works end to end (payments come later).
   - **Invoices** (FR-B1-05): `/eng-invoices` with `INV-` numbers, from un-invoiced challans of one order (goods at the order's rates) and service lines, then discount and VAT at an allowed rate (`documentTotals`). One `withTx` claims the challans, adds to the order's invoiced quantities (state Invoiced when every line is billed) and posts an `ENG_INVOICE` debit to the customer through LedgerService.
   - **Void** (`records.void`) reverses the ledger entry, frees the challans and the order's quantities; refused once money is allocated.
   - **Invoice PDF** with subtotal, discount, VAT, total, paid and due.
   - `PAYMENT_STATUSES` added to Engineering's enums; `/challans` gains an `invoiced` filter; the order-quantity update is shared by challans and invoices (`moveLineQty`).
   - Client: Jobs → Invoices list (payment filter), New invoice (challans to tick, order services pre-filled with what is left, extra services, discount, VAT, live total), invoice page with Print and Void, and Make invoice plus an Invoices list on the order page.
2. **Decisions where the docs were silent** (trd.md and schema.md updated):
   - **Goods are billed at the order line's rate**; only service lines take a rate on the invoice (the payload has none for challan lines).
   - **An extra service** (no `orderLineId`) may be billed; it doesn't count toward the order's state.
   - **A zero-total invoice posts no ledger entry** (an entry needs an amount).
   - **Two invoices claiming one challan:** the second is refused (`400` when seen up front, `422` if it loses the race inside the transaction).
   - **The `INV-` year** is the invoice date's year.
3. **Verified:**
   - server: typecheck, lint, 25 files / 189 tests;
   - client: typecheck, lint, `lint:ds`, 13 unit tests, build (entry 237,142 B gzip);
   - Playwright: 20/20, including the new invoice spec.

**Next**
- PR `feat/m4-invoices` → `engineering`.
- M4 continues: purchasing (PO issued, bills; link stock receipts to a PO issued), payments in and out (with `paidAmount`/`paymentStatus` and the Paid state; add the "opening payable not below paid" check), assets; then the M4 gate.

---

## 2026-12-17: M4 Engineering challans built

**Decided**
1. **Built** on `feat/m4-challans`, cut from `engineering` at `f4a6084` (PR #25 merged). Second of the three jobs pieces.
   - **Challans** (FR-B1-04): `/challans` with `CH-` numbers, made from an order's GOODS lines. One `withTx` checks the remaining quantity (`409 OVER_DELIVERY`), takes the stock out through StockService (`CHALLAN_OUT` at avgCost; short → `409 INSUFFICIENT_STOCK`, nothing saved), and updates the order's delivered quantities and state.
   - **Void** (`records.void`) puts the goods back (`VOID_REVERSAL`) and takes them off the order; a challan on an invoice can't be voided (`422`).
   - **Challan PDF** is a delivery note without prices, with received-by and signature lines.
   - Client: Jobs → Challans list, New challan (from an order, remaining pre-filled, short-stock and over-delivery messages on the line), challan page with Print and Void, and Make challan plus a Challans list on the order page.
2. **Decisions where the docs were silent** (trd.md and schema.md updated):
   - **No "New challan" without an order**: the list points to the orders, since every challan belongs to one.
   - **Delivery address** is pre-filled from the order's site address.
   - **The challan page shows the cost of the goods** (Admin only, like all Engineering stock values) for the cost-of-challan-goods report; the printed challan shows none.
   - **The `CH-` year** is the challan date's year.
3. **Verified:**
   - server: typecheck, lint, 24 files / 184 tests, including the SC-2 race (two challans for the last stock: one saved, one refused);
   - client: typecheck, lint, `lint:ds`, 13 unit tests, build (entry 236,940 B gzip);
   - Playwright: 19/19, including the new challan spec.

**Next**
- PR `feat/m4-challans` → `engineering`.
- Jobs piece 3: invoices (INV, VAT, ENG_INVOICE ledger post), which set `invoicedQty`, the challans' `invoice`, and the Invoiced state.

---

## 2026-12-17: M4 Engineering PO received and direct jobs built

**Decided**
1. **Built** on `feat/m4-jobs`, cut from `engineering` at `d2465a4` (PR #24 merged). This is the first of three jobs pieces: orders now, then challans, then invoices.
   - **Orders** (FR-B1-01…03): `/customer-orders` with `JOB-` numbers, Customer PO or Direct job, GOODS lines (Engineering product, name and code snapshot) and SERVICE lines (free text), order summary PDF, all `eng.manage`.
   - **Files**: a `files` module (`StoredFile`) and `GET /files/:id`, checked through the owning record. Uploads accept pdf, jpg and png as well as xlsx; the type is decided by extension.
   - **State** (FR-B1-07): derived in `order-state.ts` from delivered and invoiced quantities. Challans and invoices will set those.
   - Client: Jobs → PO received (list with kind and status filters), new and edit form, and an order page with delivered/remaining, PO files and the summary PDF. The customer picker is back for this.
2. **Decisions where the docs were silent** (trd.md and schema.md updated):
   - **The `JOB-` year is the year the order is recorded**, since an order has no date of its own.
   - **Inactive customers and products** can't be used on a new or edited order.
   - **A GOODS line's description defaults to the product name** and its unit to the product's unit; both may be overridden in the description.
   - **Editing after a delivery or invoice** is refused with `422 BUSINESS_RULE`, except the note.
   - **At most 10 PO files per order**; no endpoint removes a file or voids an order, as none is listed. An order with nothing delivered can simply be edited.
   - **A DIRECT job drops** any PO number and date sent with it.
3. **Verified:**
   - server: typecheck, lint, 23 files / 178 tests;
   - client: typecheck, lint, `lint:ds`, 13 unit tests, build (entry 236,861 B gzip, under NFR-8's 250 KB);
   - Playwright: 18/18, including the new order spec.

**Next**
- PR `feat/m4-jobs` → `engineering`.
- Jobs piece 2: challans (CH, CHALLAN_OUT, OVER_DELIVERY, void), which set `deliveredQty` and the order state. Then piece 3: invoices.

**Open**
- Should an order with nothing delivered be voidable (or deletable) rather than only edited? The docs list no endpoint for it.

---

## 2026-12-15: M4 Engineering parties built

**Decided**
1. **Built** on `feat/m4-parties`, cut from `engineering` at `36785f2`. Inventory's customers, suppliers, LedgerService (with statement and PDF) and their tests are copied into `engineering/` and cut down to Engineering (FR-B7-01):
   - **Admin only:** every party route is `parties.manage`; no POS quick-add and no separate opening-due permission check;
   - **customers** are `CORPORATE` or `INDIVIDUAL`, coded `ECUS-`, with no credit limit;
   - **suppliers** carry `isSubcontractor` (form checkbox, list filter, Yes/No import column), coded `ESUP-`;
   - **ledger kinds** are Engineering's: OPENING, OPENING_ADJ, ENG_INVOICE, BILL, PAYMENT_IN, PAYMENT_OUT, VOID_REVERSAL.
   - **Opening dues are back in the opening balance** (FR-B8-02): totals in the view, OPENING ledger entries on lock, and `CUSTOMER` / `SUPPLIER` changes with a reason after lock.
   - Client: Customers and Suppliers lists, customer and supplier pages with their ledgers, and the opening due dialog.
2. **Decisions where the docs were silent** (trd.md and schema.md updated):
   - **An Engineering customer's phone need not be unique.** They are mostly companies; a phone matches in an import only when one customer has it, as for suppliers.
   - **Supplier ledger PDF** is not added; trd.md lists the customer statement PDF only.
   - **Lowering an opening payable** has no "not below what is already paid" check yet: Engineering payments don't exist. It must be added with payments out.
   - **Customer and supplier pickers** are left out until POs need them.
3. **Verified:**
   - server: typecheck, lint, 21 files / 170 tests;
   - client: typecheck, lint, `lint:ds`, 13 unit tests, build (entry 236,150 B gzip, under NFR-8's 250 KB);
   - Playwright: 16/16, including the new parties spec;
   - `check-shared-copies`: 35 files match.

**Next**
- PR `feat/m4-parties` → `engineering`.
- M4 continues: jobs (PO received, challans, invoices), purchasing (PO issued, bills), payments and assets.

---

## 2026-12-15: M4 Engineering products and stock built

**Decided**
1. **Built** on `feat/m4-products-stock`, cut from `engineering` at `0fb4ffd`. Inventory's catalog, StockService, opening, stock adjustment and their tests are copied into `engineering/` and cut down to what Engineering has (FR-B8-01…04):
   - **products** have no buy, shop or wholesale price and no damaged stock; `avgCost` is always shown (Admin only). The lookup has no price tier and returns `avgCost`. Import and export columns are Code, Name, Category, Unit, Min stock;
   - **StockService** has one counter (`stockQty`): Engineering movements have no `bucket`; `stock:integrity` is back in the CLI and the seed syncs the stock indexes and default units;
   - **every stock route is `stock.manage`** (Admin); voiding a receipt is `records.void`;
   - **stock receipts** are new: `RCV-` numbers, lines with qty and unit cost, `RECEIPT_IN` movements, A4 slip, void.
   - Client: Stock → Products (with Categories and Units tabs), Opening, Receipts, Adjust, plus product, receipt and count pages.
2. **Decisions where the docs were silent** (trd.md and schema.md updated):
   - **Opening covers stock only for now.** Engineering has no parties yet, so opening dues and their ledger entries join the opening when Engineering customers and suppliers are built later in M4.
   - **Receipts are standalone for now.** `supplierId` and `vendorOrderId` are accepted once suppliers and PO issued exist (M4).
   - **A receipt void follows Inventory's purchase rule.** The reversal may not take stock below zero; otherwise `409 INSUFFICIENT_STOCK` "Stock from this receipt has already gone out; adjust instead."
   - **Stock adjustments are numbered `EADJ-`**, as schema.md lists.
   - **No separate Low stock page in Engineering.** The nav (app-flow.md §3) has none; the products list has the low-stock filter and badge.
   - **Product paths:** `/stock/products`, `/stock/products/{categories,units}` and `/stock/products/:id`.
3. **Verified:**
   - server: typecheck, lint, 18 files / 154 tests, build;
   - client: typecheck, lint, `lint:ds`, 13 unit tests, build (entry 235,576 B gzip, under NFR-8's 250 KB);
   - Playwright: 13/13, including catalog, opening draft, stock count, and receipt → history → void;
   - `check-shared-copies`: 35 files match.

**Next**
- PR `feat/m4-products-stock` → `engineering`.
- M4 continues: Engineering parties (with opening dues), then jobs (PO received, challans, invoices), purchasing (PO issued, bills, receipts against a PO), payments and assets.

---

## 2026-12-15: M3 Engineering foundation built

**Decided**
1. **Owner answers** (2026-12-15):
   - **Engineering is built by the same developer as Inventory, starting now.** This replaces the "another developer works on Engineering" part of decision 1 in the 2026-12-09 (rev 2) entry; the branch flow there is unchanged.
   - **Engineering users get a `name` now; the employee link comes in M5.** `POST /users` takes `{ name, phone, email?, role }` like Inventory. `users.employee` exists (unique when set) but stays empty until M5 builds employees and adds `employeeId`; `/auth/me` returns `employeeId: null` until then. trd.md §6.4 updated.
   - **Settings in M3 are Company (with logo) and VAT.** Attendance rules and payroll settings come in M5 with the features that use them. trd.md §6.4 updated.
2. **Built** on `feat/m3-engineering-foundation`, cut from `engineering` after `main` (M2) was merged into it. `engineering/{shared,server,client}` is a copy of Inventory's foundation as it stands now (not as of the M0 commit), cut down to auth, users, settings, audit log, health and the shell:
   - **shared:** the copied files of `tools/check-shared-copies` (units, calc, dates, errors, envelope, lint configs, `@ui`), plus Engineering's own `enums.ts` (roles Admin, Manager, Employee) and `permissions.ts` (trd.md §6.3 keys, app-flow.md §2 map: Manager `attendance.self/team`, `leave.self/team`; Employee `attendance.self`, `leave.self`; everything else Admin only);
   - **server:** the M0 middlewares, libs (PDF kit, Excel helper), jobs `seed`, `logs:prune` and `keep-warm` (no `stock:integrity` until Engineering has stock in M4); routes `/health`, `/auth`, `/users`, `/settings`, `/audit-logs`;
   - **client:** the shell with every app-flow.md §3 Engineering area as an empty page that names its milestone (M4 jobs, purchasing, stock, parties, payments, assets; M5 HR, payroll, Me, Team, attendance rules, leave types; M6 dashboard, expenses, reports). Admin lands on `/dashboard`, Manager and Employee on `/me` (app-flow.md §1.1).
3. **Decisions where the docs were silent:**
   - Engineering dev ports are API `:4200` and client `:5174`, so both apps can run at once (getting-started.md updated); the dev database is `bec_engineering`;
   - Engineering area paths: `/jobs/{orders,challans,invoices}`, `/purchasing/{orders,bills}`, `/stock/{products,opening,receipts,adjust}`, `/customers`, `/suppliers`, `/payments`, `/assets`, `/hr/{employees,attendance,leave,holidays}`, `/payroll`, `/me/{attendance,leave}`, `/team/{attendance,leave}`, `/settings/{attendance,leave-types}`; Holidays uses `attendance.all`;
   - not copied yet: notifications (no bell in either app so far), the Excel import helper and `doc-ref` (they come with the first feature that needs them in M4);
   - CI gains `engineering-server` and `engineering-client` jobs, copies of the Inventory ones.
4. **Verified** against the M3 gate (same as M0 for Engineering roles; `check-shared-copies` green):
   - server: typecheck, lint (incl. `../shared`), 10 files / 119 tests (route-permission test; login, lockout, refresh-reuse, CSRF and must-change-password e2e; users and settings 403 for Manager and Employee; the role map), build;
   - client: typecheck, lint, `lint:ds`, 13 unit tests, build (entry 225,493 B at gzip level 9, under NFR-8's 250 KB);
   - Playwright `shell.spec.ts` 5/5 on a fresh dev DB: Admin sees the full Engineering nav; Manager and Employee change the temporary password, land on `/me`, see only Me (and Team) and get "no access" on Users and Payroll; Company and VAT settings save and reload;
   - `check-shared-copies`: 35 files match.

**Next**
- PR `feat/m3-engineering-foundation` → `engineering`, then PR `engineering` → `main` (M3).
- M4 (Engineering products and stock, parties, jobs, purchasing, assets) from `engineering`.

**Open**
- Still open from the low stock entry: should Admin's nav have a Low stock link?

---

## 2026-12-15: M2 gate green

**Decided**
1. **The M2 test gate passes** on `inventory` (e9f03c9) plus a new gate test on `feat/m2-gate`. Against the M2 row of the milestone table:
   - **race test** (two sales of the last unit at once, one succeeds): `sales.test.ts` "NFR-9 / FR-A4-03 …";
   - **exchange math cases:** `shared/calc.test.ts` (saleLineNets, returnValue, exchangeTotals), `exchanges.test.ts`, client `exchange-draft.test.ts`;
   - **walk-in due blocked:** `sales.test.ts`, `sales.e2e.test.ts`, and again in the gate test;
   - **all slips print:** each feature's e2e test and Playwright spec, and the NFR-4 test below.
2. **Movement sums = product counters after a mixed M2 run:** `server/test/m2-gate.test.ts` runs a part-paid sale, a later customer payment, an exchange where the customer pays, a faulty return refunded by Admin, shelf damage, a supplier return (credit, one replacement, one switched to credit) and a voided walk-in sale on the same products, then checks stock per product, `findDrift` and the `stock:integrity` job (no drift), and that the customer's and supplier's cached balances equal their ledgers (schema.md §12 rules 1 and 10).
3. **NFR-3 now has a test:** 20 sales of 30 lines each (stock, ledger, receipt and number) through the API, p95 < 1 s.
4. **NFR-4 now has a test:** the sale invoice, money receipt, refund voucher, exchange slip, damage report, supplier return slip, purchase and customer ledger PDFs, 5 runs each, every run < 1.5 s. Both are in-memory DB numbers; NFR-3 and NFR-4 are measured again on the host at deploy, like NFR-1 and NFR-2.
5. **Verified:** server typecheck, lint and the full suite (35 files, 209 tests, 3 new); `check-shared-copies`. No client code changed since PR #18, so the client checks and the Playwright run recorded in the supplier returns entry stand.

**Next**
- PR `feat/m2-gate` → `inventory`, then PR `inventory` → `main` (M2).
- M3 (Engineering foundation) from `engineering`, after `main` is merged into it.

**Open**
- Still open from the low stock entry: should Admin's nav have a Low stock link?

---

## 2026-12-15: M2 supplier returns built

**Decided**
1. **Owner answers** (2026-12-15, asked because the docs were silent):
   - a CREDIT line is credited at **our cost** (qty × the damage record's unit cost), not an amount typed in;
   - REPLACE qty the supplier never sends can be **switched to credit** at cost from the return page;
   - Admin can **void** a return only **before any replacement has been received**;
   - the slip given to the supplier **shows unit cost, line value and the credit**.
2. **Built** on `feat/m2-supplier-returns` (FR-A6-02, FR-A6-03 slip):
   - **API:** `POST /supplier-returns` (Idempotency-Key), `POST /supplier-returns/:id/replacements` and `/credit` (Idempotency-Key), `GET /supplier-returns`, `/supplier-returns/:id`, `/supplier-returns/:id/pdf`, `POST /supplier-returns/:id/void` (Admin).
   - **UI:** Supplier returns list, New return (supplier + held damage with qty and Replace/Credit per line), and the return page (Print slip, Receive replacement, Switch to credit, Void).
3. **Decisions where the docs were silent:**
   - roles: Admin and Manager through `damage.manage` (trd says A M); the Supplier returns area moves from `purchases.write` to `damage.manage`; void is `records.void`;
   - over-returns and settling more than is open → `409 OVER_RETURN`;
   - replacements come in at the returned goods' cost, so the average cost doesn't move;
   - supplier credit only lowers the supplier's balance; it is not a supplier advance for paying purchases (the advance formula is unchanged);
   - any held damage can go to any active supplier; the damage record's `supplier` field is not set;
   - a void is refused if a returned damage record has since been written off or restored;
   - new schema fields: `lines.creditedQty`, `settlements`, `void`, `createdBy`; new statuses Sent / Partly settled / Settled.
4. **Verified:** server typecheck, lint, full suite 206 tests (new: `supplier-returns.test.ts` 3, `supplier-returns.e2e.test.ts` 1; each checks `findDrift` is empty); client typecheck, lint, `lint:ds`, 19 unit tests, build (entry 239.61 kB gzip, under the 250 kB budget); `check-shared-copies` passes; Playwright 31 on a fresh dev DB, with new `supplier-return.spec.ts` 2. One run had a timeout in `parties.spec.ts` (staff quick-add dialog), which then passed twice on its own; it is an existing intermittent failure, not from this change.

**Next**
- Commit and PR `feat/m2-supplier-returns` → `inventory`.
- Then the M2 gate (incl. NFR-3).

---

## 2026-12-15: M2 exchange and refunds built

**Decided**
1. **Owner answers** (2026-12-13, asked because the docs were silent):
   - a returned line is worth its **net paid share**: its line total, less its share of the invoice discount, plus its share of VAT; extra charges are not refunded;
   - replacements are charged VAT at the **original sale's rate**, with no discount or extra charges;
   - Admin can **void** an exchange (`records.void`), refused once its credit was used or its refund paid;
   - refunds come **from an exchange** or from a named customer's **existing credit** (up to that credit);
   - the Refunds list and requests are open to all three roles (`refunds.request`); only Admin approves or rejects (`refunds.decide`);
   - a walk-in owed money must be **added as a customer** (name + phone), for credit or a refund; a rejected refund stays as their credit;
   - staff find an older sale **by sale number or customer phone** (no costs shown);
   - menus: Admin and Manager get **Exchanges** and **Refunds** links on the Sales page header and a **Return / Exchange** button on each sale; staff get an **Exchange** menu item next to Today's sales, with Refunds reachable from it.
2. **Built** on `feat/m2-exchanges` (FR-A5-01…05):
   - **API:** `GET /exchanges/returnable?q`, `POST /exchanges` (Idempotency-Key), `GET /exchanges`, `/exchanges/:id`, `/exchanges/:id/pdf` (slip), `POST /exchanges/:id/void` (Admin); `GET/POST /refunds`, `GET /refunds/:id`, `POST /refunds/:id/approve` and `/reject` (Admin).
   - **Shared:** `saleLineNets`, `returnValue`, `exchangeTotals` in `@shared/calc`.
   - **UI:** Return / exchange page, Exchanges list and detail, Refunds list, Refund credit and refund detail.
   - **Receipts:** money receipts can pay an exchange's due (`EXCHANGE` allocations, `customer-dues.exchanges`).
3. **Decisions where the docs were silent:**
   - `settlement` is checked against the difference (a mismatch → `422` at `settlement`); `payments` is an array as at the POS, replacing trd's `payment?`;
   - the returnable lookup is `GET /exchanges/returnable?q`, replacing trd's `/sales/:id/returnable`;
   - over-returns → `409 OVER_RETURN`; deciding a refund twice → `409 ALREADY_DECIDED`;
   - a walk-in's phone that already belongs to a customer reuses that customer;
   - a refund always has a customer; `POST /refunds` takes no `exchangeId` (an exchange makes its own refund);
   - a waiting or approved refund holds that much credit;
   - a refund voucher (`PV-…` to a customer, allocated to `REFUND`) can't be voided; its PDF reuses `/payments/:id/pdf` (`payments.out`), and there is no separate refund PDF;
   - staff list and open today's exchanges only;
   - exchanges and refund approvals can't be future-dated;
   - faulty returns go to damaged stock at the sale line's unit cost, with a held `source: EXCHANGE` damage record;
   - a customer's exchange due checks the credit limit as at the POS;
   - notifications `REFUND_REQUESTED` (to Admins) and `REFUND_DECIDED` (to the requester) are saved now; the bell UI comes later;
   - a sale can't be voided while an exchange against it is active.
4. **Verified:** server typecheck, lint, 202 tests (new: `exchanges.test.ts` 4, `exchanges.e2e.test.ts` 1, 3 calc tests); client typecheck, lint, `lint:ds`, 19 unit tests (2 new in `exchange-draft.test.ts`), build (entry 239.39 kB gzip as Vite reports it, under the 250 kB budget); Playwright 29 tests on a fresh dev DB (new `exchange.spec.ts`; `shell.spec.ts` now expects the staff **Exchange** item); `stock:integrity` no drift; `check-shared-copies` passes.

**Next**
- PR `feat/m2-exchanges` → `inventory`.
- M2 next: supplier returns (they raise `returnedQty` on damage records), then the M2 gate (incl. NFR-3).

---

## 2026-12-13: M2 damage built

**Decided**
1. **Owner answers** (asked because the docs were silent): a write-off is its own movement type `DAMAGE_WRITE_OFF`; write-off and restore act on **all still held** of a record, never part; the printed damage report is **one list for a date range** (with type and state filters); write-off and restore are gated by `stock.adjust` (Admin).
2. **Built** on `feat/m2-damage` (FR-A6-01, FR-A6-03 damage report): `POST /damages` (Idempotency-Key; A M S), `GET /damages`, `/damages/:id`, `/damages/report.pdf` (A M), `POST /damages/:id/write-off` and `/restore` (Admin). UI: **Damage report** form (`/stock/damage/report`, Staff's menu and the Damage page's button), **Damage** list with date, type and state filters and Print report (`/stock/damage`), the record page with Write off / Restore to stock (`/stock/damage/:id`). Rules are in trd.md §6.4.
3. **Decisions where the docs were silent:** damage can't be dated in the future; staff see only the report form (the list is `damage.manage`); a record keeps `decision { by, at, note }`; restore puts the goods back at the cost they left at; status colors: Held warning, Restored success, Written off danger, Returned to supplier info.
4. **Verified:** server typecheck, lint, 194 tests (4 new: `damages.test.ts` incl. a write-off/restore race, `damages.e2e.test.ts`); client typecheck, lint, `lint:ds`, 17 unit tests, build (entry 235,464 B at gzip level 9); Playwright 27 tests on a fresh dev DB (new `damage.spec.ts`; `parties.spec` timed out once under load and passed 6/6 when repeated); `stock:integrity` no drift afterwards.

**Next**
- PR `feat/m2-damage` → `inventory`.
- M2 next: exchange and refunds (faulty returns create `source: EXCHANGE` damage), supplier returns (they raise `returnedQty`), then the M2 gate (incl. NFR-3).

## 2026-12-13: M2 customer payments built

**Decided**
1. **Built** on `feat/m2-customer-payments` (FR-A4-06): `POST /payments` takes `direction: IN` from customers (`payments.in`, A M S); `GET /payments?direction=IN`, `/payments/:id`, `/payments/:id/pdf` (money receipt) open to staff for receipts only; the new `GET /payments/customer-dues`. UI: **Receive payment** on the customer page and on a sale with a due (`/customers/receipts/new`), **Money receipts** list (`/customers/receipts`, linked from Customers) and the receipt page (`/customers/receipts/:id`). Rules are in trd.md §6.4.
2. **Decisions where the docs were silent** (mirroring supplier payments, owner's choices 2026-12-10/12):
   - a receipt can pay sales and the customer's opening due (after lock);
   - money left over is customer credit, used later as `CREDIT_BALANCE` (no ledger entry);
   - the form places the amount oldest due first as it is typed, until a row is edited by hand;
   - a walk-in's receipt can't be voided alone (void the sale);
   - voiding a sale is refused while one of its receipts also holds credit (void that receipt first), so credit can't vanish.
   - The receipts list sits under Customers (nav stays as app-flow.md §3 lists it).
3. **Verified:** server typecheck, lint, 190 tests (5 new: `customer-payments.test.ts` incl. the race test, `customer-payments.e2e.test.ts`); client typecheck, lint, `lint:ds`, 17 unit tests, build (entry 235,087 B at gzip level 9); Playwright 25 tests on a fresh dev DB (new `receipts.spec.ts`); `stock:integrity` no drift afterwards.

**Next**
- PR `feat/m2-customer-payments` → `inventory`.
- M2 next: damage, exchange and refunds, supplier returns, then the M2 gate (incl. NFR-3).

## 2026-12-13: M2 POS sale built

**Decided**
1. **Owner answers (prd.md §10):** thermal receipts: A4 PDF only for now (item 5); language: English UI and PDFs, Bangla names are fine (item 6); mobile-banking fees: ignored (item 7); a voided sale voids its money receipts too, walk-in or named customer (the money is handed back).
2. **Built** on `feat/m2-sales`: `POST /sales` (Idempotency-Key), `GET /sales`, `/sales/:id`, `/sales/:id/pdf` (A4 invoice), `/sales/today-summary`, the new `GET /sales/pos-config` (VAT rates for the POS without `settings.manage`) and `POST /sales/:id/void` (Admin). UI: **POS** (`/pos`), **Sales** (`/sales`), **Today's sales** (`/sales/today`) and the sale page (`/sales/:id`). Rules are in trd.md §6.4.
3. **Decisions where the docs were silent:**
   - payments sent with a sale may not pass the total; the POS works out the change from the cash rows and sends only what is kept;
   - each payment line is its own money receipt `MR-…` (`party: null` for a walk-in); only named customers get ledger entries (`SALE` debit, `PAYMENT_IN` credits);
   - Showroom staff can't sell below average cost (field error at the price); Managers and Admins can;
   - credit limit: Staff are refused, Manager/Admin confirm (`confirmOverLimit`);
   - `vatRate` must be one of the allowed rates;
   - Showroom staff see today's sales only (all counters) and no cost;
   - `CREDIT_BALANCE` is not offered at the POS until exchanges/credits are built;
   - the cart lives in sessionStorage (key `pos-cart`) with its Idempotency-Key, so a refresh or a retry can't sell twice;
   - changing the customer moves lines still at the tier price to the new tier's price.
4. **Product picker:** Enter takes the first match (barcode scans), and it takes a price tier. **Customer quick-add** at the POS picks the new customer.
5. **Verified:** server typecheck, lint, 185 tests (6 new: `sales.test.ts` incl. the NFR-9 race test, `sales.e2e.test.ts`); client typecheck, lint, `lint:ds`, 17 unit tests (4 new cart tests), build (entry 234,400 B at gzip level 9); Playwright 24 tests on a fresh dev DB (new `sales.spec.ts`); `stock:integrity` no drift afterwards.

**Next**
- PR `feat/m2-sales` → `inventory`.
- M2 next: customer payments in (FR-A4-06), then damage, exchange and refunds, supplier returns, then the M2 gate (incl. NFR-3).

**Open**
- Still open: should Admin's nav have a Low stock link?

---

## 2026-12-13: M1 gate green

**Decided**
1. **The M1 test gate passes** on `inventory` (042b11c) plus a new gate test on `feat/m1-gate`. Against the M1 row of the milestone table:
   - **movement sums = product counters:** `server/test/m1-gate.test.ts` runs every M1 document on the same products and supplier (opening lock, purchase received now and part-paid, a pending purchase received in two parts, a voided purchase, a later payment split over a purchase, the opening payable and an advance, a shelf count), then `findDrift` and the `stock:integrity` job report no drift. The job also found none on the dev DB after the Playwright run;
   - **purchase → stock and ledger correct:** the same test checks stock per product and that the supplier's and customer's cached balances equal their ledgers (schema.md §12 rules 1 and 10); `purchases.test.ts` and `payments.test.ts` cover the single cases;
   - **opening lock rules:** `opening.test.ts` and `opening.e2e.test.ts`, plus the locked draft refusing edits in the gate test;
   - **4,000-product import < 30 s and search < 300 ms:** `product-import.e2e.test.ts` "NFR-1 / FR-A1-03".
2. **NFR-2 now has a test:** 13 list endpoints, 20 runs each over 4,000 products and 60 purchases, p95 < 400 ms (in-memory DB; NFR-1 and NFR-2 are measured again on the host at deploy).
3. **The standing gate parts:** calculation unit tests (shared calc), API e2e with a 403 per role (each feature's `*.e2e.test.ts` and `route-permissions.test.ts`), and the click-through, done by the Playwright suite of 22 journeys over all three roles.
4. **Verified:** server typecheck, lint, 179 tests (2 new), build; client typecheck, lint, `lint:ds`, unit tests, build (entry 233,897 B at gzip level 9); `check-shared-copies`; Playwright 22 tests on a fresh dev DB.

**Next**
- PR `feat/m1-gate` → `inventory`, then PR `inventory` → `main` (M1).
- M2 (Selling) from `inventory`.

**Open**
- Still open from the low stock entry: should Admin's nav have a Low stock link?

---

## 2026-12-13: M1 low stock built

**Decided**
1. **Built** on `feat/m1-low-stock` (with the lazy auth pages of the entry below): the **Low stock** page at `/stock/low` (FR-A7-01). It lists active products at or below their minimum with their stock, minimum and **Short by** (minimum − stock), with search and a category filter. Stock at or below 0 shows **Out of stock** (`danger`), the rest **Low** (`warning`), as the status table in design-system.md §5 lists them.
2. **No new endpoint:** the page reads `GET /products?lowStock=true&active=true` (trd.md §6.4). "Low" keeps the rule built with the catalog: `minStock > 0` and `stockQty ≤ minStock`. Inactive products are left out.
3. **Who sees it:** the area needs `products.read`, so Admin, Manager and Showroom staff can open it. Only the Manager nav links it, as app-flow.md §3 lists it; Admin also has Products → "Low stock only". **Record purchase** shows for `purchases.write`; product names link to the product page for `products.write`.
4. **Test fix:** `client/e2e/purchases.spec.ts` names its supplier `Buy supplier <run>`, because `parties.spec.ts` creates `Supplier <run>` in the same run and the picker found two.
5. **Verified:** client typecheck, lint, `lint:ds`, unit tests, build (entry 233,897 B at gzip level 9); Playwright 22 tests on a fresh dev DB (new `low-stock.spec.ts`). No server code changed.

**Next**
- PR `feat/m1-low-stock` → `inventory`.
- The M1 gate (plan table: movement sums = product counters; purchase → stock and ledger; opening lock rules; 4k import < 30 s, search < 300 ms), then `inventory` → `main`.

**Open**
- Should Admin's nav have a Low stock link too? app-flow.md §3 lists it only for Manager.

---

## 2026-12-13: Entry bundle room: auth pages load lazily

Answers the **Open** item of the 2026-12-12 entry (how to make room for Low stock).

**Decided**
1. **The login and change-password pages are lazy routes** (`router.tsx`), like the feature pages. They were the only up-front pages with forms, so they kept react-hook-form, its zod resolver and the form components in the entry. The entry goes from 249,951 B to **233,856 B** at gzip level 9, about 16 KB under NFR-8. Each auth page is now a chunk of about 1 KB gzip.
2. **Options measured and not taken:**
   - turning off Vite's module preload saves about 1.2 KB once, but lazy pages would then fetch their shared chunks one after another;
   - merging more pages into shared chunks saves about 50–100 B per page and doesn't scale.
3. **Where the rest of the entry goes** (gzip, from the source map): React DOM about 64 KB, Base UI about 49 KB, React Router about 30 KB, zod about 24 KB. Our own code is about 10 KB. zod is the next thing to move out if M2 needs more room (see the M0 note on NFR-8).
4. **Verified:** client typecheck, lint, `lint:ds`, unit tests, build; Playwright 20 tests on a fresh dev DB (every test signs in through the lazy login page).

**Next**
- The Low stock page, on the same branch (renamed `feat/m1-low-stock`, see the next entry), then the M1 gate.

---

## 2026-12-12: M1 stock adjustment built

**Decided**
1. **Built** on `feat/m1-stock-adjustment`: the `stockAdjustments` model, the adjustment service, `GET/POST /stock-adjustments` and `GET /stock-adjustments/:id` (trd.md §6.4), and three pages under Stock → Adjust: the list, **New count** and one count. Admin only (`stock.adjust`).
2. **How a count posts:** the system qty is the stock on hand when the count is saved, and each difference is one `ADJUSTMENT` movement through StockService, with the reason as its note. Found and missing units both move at the current `avgCost`, so a count never changes the average. Lines that match post nothing but stay on the count. The products of a line that matches are touched in the transaction so that a sale saved at the same moment makes it retry.
3. **Small rules chosen here** (docs were silent):
   - a count is **not edited or voided**: a wrong count is fixed by another count;
   - inactive products can be counted through the API; the page adds active ones;
   - the opening balance doesn't need to be locked first (purchases don't need it either);
   - up to 1000 products in one count, matching the opening import.
4. **Stock history shows who:** movement rows now carry `by` (the user's name), and the product page's history gets a Note column with the note and "by …" (app-flow.md §4.8).
5. **Bundle:** the three pages load as one lazy chunk (`stock-adjustments/pages/index.ts`), because each separate chunk adds a hashed file name to the entry's preload map. Entry is 249,951 B at gzip level 9, **49 B under** NFR-8.
6. **Fixed two races in `payments.spec.ts`** that showed up in this run: the list check now waits for the debounced search to filter, and the "Paid" check targets the status badge.
7. **Verified:**
   - server: typecheck, lint, 177 tests (new: `stock-adjustments.test.ts`, `stock-adjustments.e2e.test.ts`);
   - client: typecheck, lint, `lint:ds`, unit tests, build;
   - Playwright: 20 tests in one run on a fresh dev DB (new `stock-adjustment.spec.ts`).

**Next**
- PR `feat/m1-stock-adjustment` → `inventory`.
- Then the Low stock page and the M1 gate. Low stock is a new area route and will likely push the entry over NFR-8: decide how to make room first.

**Open**
- How to make room in the entry bundle for Low stock (and M2's pages).

---

## 2026-12-12: M1 supplier payments built

**Decided**
1. **Built** on `feat/m1-supplier-payments`: the payments service and `/payments` endpoints for payments **out** to suppliers (trd.md §6.4), a payment voucher PDF, and three pages under Purchases: Supplier payments, Record payment and a payment. Entry points are **Supplier payments** on Purchases, **Record payment** on a purchase with a due (fills in that due), and **Pay supplier** on a supplier. Inventory's nav has no Payments item (app-flow.md §3), so the pages sit under `/purchases/payments` like Pending products. Payments in come with sales (M2); `POST /payments` takes only `direction: 'OUT'` until then.
2. **The opening payable is paid like a purchase** (owner's choice): a new allocation type `OPENING` (`docId` = the supplier), shown as an "Opening payable" row after the opening balance is locked. A locked opening payable can't be changed to less than what is already paid against it.
3. **Advances are used with method "Supplier advance"** (`CREDIT_BALANCE`, owner's choice). The payment is fully allocated and posts no ledger entry, because the balance already counts the money. Advance = money paid − what is allocated to the opening payable and active purchases. So a voided purchase's payments are advance, as decided on 2026-12-10. Using more than there is → `409 OVER_PAYMENT`.
4. **Small rules chosen here:**
   - an allocation can't exceed what is still due (`409 OVER_PAYMENT`);
   - the purchase must be this supplier's, active, and not dated after the payment;
   - inactive suppliers can still be paid;
   - rows at 0 are dropped, and **Fill oldest first** spreads the amount over the opening payable and then the oldest purchases.
5. **Voiding a payment** (Admin, `records.void`) lowers the purchases' paid amounts and reverses its `PAYMENT_OUT`. It is blocked when the advance it left was already used: void the advance payment first. Every payment writes its supplier in the transaction, so two payments using the same advance can't both commit (race test).
6. **Verified:**
   - server: typecheck, lint and the full test suite (new: `payments.test.ts` with the advance race, `payments.e2e.test.ts`);
   - client: typecheck, lint, `lint:ds`, unit tests and build. Entry 249.5 KB gzip at level 9, up 0.3 KB for the three routes, with about 0.5 KB left under NFR-8. `SUPPLIER_METHOD_LABELS` lives in `@shared/schemas/payments`, not enums, so it stays out of the entry;
   - Playwright: 19 tests in one run on a fresh dev DB (new `payments.spec.ts`).

**Next**
- PR `feat/m1-supplier-payments` → `inventory`.
- Rest of M1: stock adjustment, then the Low stock page, then the M1 gate and `inventory` → `main`.
- The entry bundle has little room left. The next pages should avoid new `@ui` components and icons in the entry.

**Open**
- None new.

---

## 2026-12-10: M1 purchases built

**Decided**
1. **Built** on `feat/m1-purchases`: the `purchases`, `goodsReceipts` and `payments` models, the purchases service, the `/purchases` endpoints with a purchase PDF (trd.md §6.4), and four pages: Purchases, Record purchase, a purchase, and Pending products.
   - Save, in one transaction: number `PUR-…`, `PURCHASE` supplier credit, `PURCHASE_IN` stock at the landed cost when received now, and a payment voucher `PV-…` with a `PAYMENT_OUT` debit for any amount paid now.
   - Receive later: a goods receipt `GRN-…` per delivery, never more than ordered (`409 OVER_DELIVERY`).
   - Totals and landed cost come from shared calc (`purchaseTotals`), so the form's live preview and the server agree.
2. **Voiding keeps the money paid as a supplier advance** (owner's choice): the stock and the purchase's ledger credit are reversed, the payments stay, so the supplier's balance goes below zero by what was paid. Blocked when the stock has already gone out ("Stock from this purchase has been sold; adjust instead.").
3. **Small rules chosen here:**
   - a product appears once per purchase;
   - supplier and products must be active;
   - a receipt can't be dated before its purchase;
   - paying now can't use `CREDIT_BALANCE` (using an advance belongs to the payments screens);
   - paying more than the total is refused with "record the extra as a supplier advance from Payments" (app-flow.md §4.2).
4. **`POST /purchases` needs an `Idempotency-Key`** as well as receipts, because a purchase can carry a payment (trd.md §5.2 updated).
5. **Showroom staff view purchases by URL.** The Purchases area now needs `purchases.read` (it was `purchases.write`), matching app-flow.md §2 "view". The staff nav still has no Purchases link, as app-flow.md §3 lists it. Recording, receiving and Pending products need `purchases.write`; voiding needs `records.void` (Admin).
6. **New `SupplierPicker`** in the suppliers feature (design-system.md). The payments model is in place; the supplier payments screens are next.
7. **Verified:**
   - server: typecheck, lint, 166 tests (new: `purchases.test.ts`, `purchases.e2e.test.ts`, calc `purchaseTotals`);
   - client: typecheck, lint, `lint:ds`, unit tests and build. Entry 249.2 KB gzip at level 9, up 1.2 KB for `LineItems` and two icons. The form manages its rows without `useFieldArray`, which alone would have pushed the entry to 250.7 KB, over NFR-8;
   - Playwright: 18 tests in one run on a fresh dev DB.

**Next**
- PR `feat/m1-purchases` → `inventory`.
- Rest of M1: supplier payments (later payments against purchases, advances), stock adjustment and the Low stock page.

**Open**
- None new.

---

## 2026-12-10: M1 opening balance built

**Decided**
1. **Built** on `feat/m1-opening`: the `openingBalance` and `openingStockLines` models, the opening service, `/opening` endpoints with Excel import and export (trd.md §6.4), and Stock → Opening balance (Admin only).
   - Draft: add, edit, remove or import lines; set the opening date; review totals; Lock with a confirm.
   - Lock posts `OPENING` stock movements and ledger entries in one transaction, once.
2. **A cost correction after lock re-values what is still on hand** (owner's choice): `avgCost` moves by (new − old cost) × the line's quantity, spread over the stock on hand. Past sales keep their recorded cost; nothing on hand means no change. Quantity differences post `OPENING_ADJ` in or out. New `StockService.revalue` and calc `revaluedAverageCost`.
3. **Opening dues after lock** change only through `/opening/changes`, from a "Change opening due / payable" button on the customer or supplier page. Party forms hide the field once locked, and forms and imports refuse a new value (`409 OPENING_LOCKED`). Ledger kind `OPENING_ADJ` added (schema.md already described the entry).
4. **A reason is 3–300 characters**, the same as the void reason in `ConfirmDialog`. Every change is audited as `CORRECT` on `OpeningBalance` with before and after.
5. **New `ProductPicker`** in the catalog feature (design-system.md). POS and purchases will reuse it.
6. **The browser test does not lock.** The opening is one record per database and Lock can't be undone, so the Playwright spec runs the draft only (add, edit, read the Lock warning, cancel, remove) and skips itself on a locked database. Lock and changes after lock are covered by the server API test.
7. **Not built yet:** the dashboard banner "Opening balance not locked" (app-flow.md §4.1) comes with the dashboard.
8. **Verified:**
   - server: 159 tests;
   - client: typecheck, lint, `lint:ds`, unit tests and build (entry 248.0 KB gzip at level 9, up 0.8 KB for two icons: the icon package is one module, so every icon used anywhere lands in the entry);
   - Playwright: 16 tests in one run on a fresh dev DB (the opening spec caught a missing "Pick a product" error, fixed).

**Next**
- PR `feat/m1-opening` → `inventory`.
- Rest of M1: purchases (receive now or later, landed cost, part payment), supplier payments, stock adjustment and the Low stock page.

**Open**
- None new.

---

## 2026-12-10: M1 StockService and LedgerService built

**Decided**
1. **Built** on `feat/m1-stock-ledger`:
   - the `stockMovements` and `ledgerEntries` models;
   - `StockService` (`stockIn`, `stockOut`, `reverse`, `history`, `findDrift`) and `LedgerService` (`post`, `reverse`, `statement`);
   - the `stock:integrity` job;
   - product stock history, customer ledger and statement PDF, and supplier ledger (trd.md §6.4).
2. **Nothing posts yet.** Opening balance, purchases and payments are the next M1 pieces and will call these services. Until then the history and ledger pages show empty states.
3. **Small rules chosen here:**
   - movements and ledger entries carry `createdBy`;
   - a document can be reversed once;
   - reversing an IN whose stock has gone out fails with `INSUFFICIENT_STOCK`;
   - the statement's `openingBalance` is everything before `from`;
   - stock history is Admin and Manager (`products.write`) because it shows cost;
   - the supplier ledger is `purchases.write`.
4. **Drift notifications:** `stock:integrity` saves a `STOCK_DRIFT` notification for each active Admin and logs each mismatch. The notifications model exists now; the bell UI comes with its milestone.
5. **Detail pages:** `/products/:id`, `/customers/:id` and `/suppliers/:id`, using the new `@ui` `Facts` and `linkClass` (design-system.md). The list name links to each page, and the area's nav link stays highlighted on it.
6. **Bug fixed:** a list filter changed right after another (e.g. To straight after From) dropped the first, because React Router's updater had a stale query string. `useListParams` now builds each change from the live URL.
7. **Playwright waits longer:** 15 s per check, 60 s per test. Logins and password changes hash with bcrypt (cost 12, about 1 s each here) and queue when four workers log in at once; that was the cause of the earlier "redirect took over 5 s" misses.
8. **Verified:**
   - server: 151 tests, incl. two parallel stock-outs of the last unit (exactly one succeeds), moving average, reversal and drift;
   - client: typecheck, lint, `lint:ds`, unit tests and build (entry 247.4 KB gzip);
   - Playwright: 14 tests in one run on a fresh dev DB.

**Next**
- PR `feat/m1-stock-ledger` → `inventory`.
- Rest of M1: opening balance (stock + dues, lock, changes with reason), purchases (receive now or later, landed cost, part payment), supplier payments, stock adjustment and the Low stock page.

**Open**
- None new.

---

## 2026-12-09 (rev 5): M1 customers and suppliers built

**Decided**
1. **Built** on `feat/m1-parties`: customers and suppliers with search, filters, add/edit/deactivate and Excel import/export. Endpoints and rules are in trd.md §6.4 Parties, fields and indexes in schema.md §3.
2. **New permission `customers.manage`** (owner's choice, 2026-12-09), for Admin and Manager: edit, deactivate, import and export customers. Showroom staff quick-add with `sales.create` (name, phone, type; phone required). app-flow §2 and trd §6.3 updated.
3. **Excel import/export for customers and suppliers now** (owner's choice), as for products: dry run first, nothing saved while any row has an error. A row with a code updates that record, else one whose phone matches a single record updates it, else it adds one.
4. **Opening dues and payables are Admin-only** (owner's choice, FR-A2-02): `opening.manage` in forms and imports. They post to the ledger when the opening balance is locked.
5. **Small rules chosen here:** codes `CUS-000001` / `SUP-000001` from counters; a customer's phone is unique (suppliers may share one); no delete, deactivate instead; the Suppliers area needs `purchases.read`, so Showroom staff can open the list by URL, but the staff nav stays as app-flow §3 lists it.
6. **Shared import pieces:** the import result schema moved to `shared/schemas/common.ts`; the server's `parseSheet` reads any import sheet; the client's `ImportDialog` is now an `@ui` component.
7. **Not yet:** the customer and supplier ledgers (and `balance`) come with LedgerService.
8. **Verified:** server 139 tests; client typecheck, lint, `lint:ds`, unit tests and build (entry 246 KB gzip); Playwright 12 tests: on a fresh dev DB 11 passed in one run, and the one miss (M0 shell: the Manager's redirect after changing the password took over 5 s) passed on a rerun. A second full run within 15 minutes trips the API's network login throttle (`RATE_LIMITED`, the shell spec makes failed logins on purpose), so give the suite a fresh DB or wait out the window.

**Next**
- PR `feat/m1-parties` → `inventory`.
- Rest of M1: StockService + stock movements, LedgerService (customer and supplier ledgers), opening balance, purchases, supplier payments, stock adjustment and the Low stock page.

**Open**
- None new.

---

## 2026-12-09 (rev 4): M1 catalog built (categories, units, products)

**Decided**
1. **Built** on `feat/m1-catalog` (PR into `inventory`): categories, units and products, with search, filters, the POS lookup and Excel import/export (FR-A1-01 … FR-A1-05). Server routes, rules and errors are in trd.md §6.4; fields and indexes in schema.md §2.
2. **Import updates existing codes** (owner's choice, 2026-12-09): a row whose code exists updates that product's name, category, unit, prices and min stock. A code twice in one file is a row error. Import never touches stock, cost or the active flag, and saves nothing while any row has an error.
3. **Small rules the docs didn't fix, chosen here:**
   - product codes are stored upper-case;
   - category and unit names are unique ignoring case;
   - the seed adds 11 common units;
   - a product with stock can't change unit;
   - a unit can't turn off decimals while a product of it holds a fractional quantity;
   - cost fields (`buyPrice`, `avgCost`) go only to roles with `products.write`, so Showroom staff don't see them.
4. **Categories and units are tabs on Products** (`/products/categories`, `/products/units`); the nav in app-flow §3 is unchanged.
5. **Uploads use `multer`** (memory storage, pure JS), checked for type and the 10 MB limit (trd.md §5.5).
6. **Feature routes are lazy** (NFR-8). The entry bundle is 247.9 KB gzip, still just under 250 KB, because it is mostly libraries (React, Base UI, zod, React Router). Lazy pages alone won't keep it under; look at splitting zod out of the shell or trimming Base UI imports before M2 adds the POS.
7. **Verified:** server 128 tests, including a 4,000-product import (< 30 s) and search (< 300 ms) in a single run on the in-memory DB (NFR-1 still needs its p95 measured on the host). Playwright 9 tests (M0 shell + catalog), run twice.

**Next**
- PR `feat/m1-catalog` → `inventory`.
- Rest of M1 from `inventory`: customers and suppliers, then StockService + stock movements, LedgerService, opening balance, purchases, supplier payments, stock adjustment and the Low stock page.

**Open**
- None new.

---

## 2026-12-09 (rev 3): M0 Inventory foundation built

**Decided**
1. **M0 is built** on `feat/m0-inventory-foundation`, ready for a PR into `inventory`. The gate is green locally:
   - server: typecheck, lint (incl. `../shared`), 110 tests (incl. the route-permission test, login / lockout / refresh-reuse / CSRF / must-change-password e2e, users and settings 403 per role, idempotency, counters, PDF and Excel helpers) and build;
   - client: typecheck, lint, `lint:ds`, unit tests and build;
   - Playwright smoke: Admin, Manager and Showroom staff each log in, change the temporary password and see exactly their app-flow §3 nav, and get "no access" on Admin pages; settings save and reload.
   - CI: `.github/workflows/ci.yml` runs all of this per project, plus `check-shared-copies` (34 files listed). Playwright runs locally for now; it joins CI by M7.
2. **Small API changes, recorded in trd.md:** `POST /auth/change-password` returns the updated `me` instead of 204; `/auth/me` carries `mustChangePassword` and (Inventory) no `employeeId`; Inventory users have a `name`; new error code `ACCOUNT_DISABLED` (403); failed logins are rate-limited per IP (429).
3. **Deferred on purpose:** the company logo upload (`POST /settings/company/logo`) comes with the first printed document in M1; `nodemailer` is installed by the first feature that sends mail, so `SMTP_*` is not in `.env.example` yet.
4. **Logs:** one file per day (`app-YYYY-MM-DD.log`), jobs included; the new `logs:prune` job keeps 14 days (ADR-0005 has a dated note).
5. **`@shared/units`** gains `toRate` / `fromRate` / `rateSchema` (percent × 100), so VAT rates convert in one place like money.
6. **Client layout follows ai-rules §5:** `src/features/<feature>/{api.ts, queries.ts, pages/, components/}`, list filters in the URL, `@ui` imports. `DatePicker` is a native date input (design-system v4).
7. **Toolchain seen at M0:** Node 22+ (works on 24), pnpm 12.11, Vite 8, Vitest 5, ESLint 10, mongodb-memory-server 11.5 (12 is beta).

**Next**
- PR `feat/m0-inventory-foundation` → `inventory`; after review, merge `inventory` → `main` (M0 gate), then the Engineering developer merges `main` into `engineering` and starts M3 by copying.
- M1 (Inventory core) from `inventory`: `feat/m1-catalog` first.
- The client bundle is 251 KB gzip at M0, right at NFR-8's 250 KB: M1 adds lazy feature routes.

**Open**
- None new.

---

## 2026-12-09 (rev 2): One long-lived branch per app

**Decided**
1. **Branches:** `main` plus one long-lived branch per app, `inventory` and `engineering`, both cut from `main` on 2026-12-09. The owner works on Inventory; another developer works on Engineering.
2. **Flow:** feature branch (`feat/<milestone>-<feature>`, cut from its app branch) → PR into that app branch → the app branch is merged into `main` when a milestone's test gate is green. `main` stays green and holds what has passed a gate.
3. **Copied files** (`tools/check-shared-copies`): Inventory's copy is the original. Engineering gets changes to them by merging `main` into `engineering` after an Inventory milestone lands; the check runs on `main` and on each app branch.
4. **Docs** change on whichever branch needs them and reach the other app through `main`. A change to a doc the other developer relies on (ai-rules, an ADR, a shared rule) goes to `main` early, not only at the milestone merge.
5. **Toolchain pins** for M0: TypeScript `~6.0` (typescript-eslint doesn't support TypeScript 7 yet) and React Router 7 (as in trd.md §1, though 8 is out).

---

## 2026-12-09: The two apps are fully separate; Engineering keeps its own stock

**Decided** (from the 2026-12-09 client call; replaces decisions 2 and 4 of the 2026-12-08 rev 2 entry and its milestone table; see [ADR-0007](adr/0007-fully-separate-apps-own-stock.md))
1. **Fully separate apps.** Inventory and Engineering each have their own backend, database, users, roles and subdomain, and users log in to each with that app's own credentials. **No API between them**, no shared database, no syncing. Each app's database user can reach only that app's database; whether both databases sit on one MongoDB server is a hosting choice.
2. **Engineering keeps its own stock** (owner's choice): its own products, opening stock, stock receipts (from a supplier, a PO issued, or the showroom), challans out and adjustments, with its own `StockService`. `FR-A7-04` and `FR-B1-09` are withdrawn; `FR-B8-01` … `FR-B8-05` are new.
3. **Goods from the showroom to the firm** are recorded by hand in both apps: a sale in Inventory, a stock receipt in Engineering.
4. **HR for all staff stays in Engineering** (unchanged); showroom staff and the Manager keep a second account there.
5. **Shared code is still copied** with `tools/check-shared-copies` (owner's choice). **No root `package.json`**: four independent pnpm projects.
6. **No Turborepo or monorepo tooling** (unchanged from rev 2), each app deployed on its own subdomain.

### Milestones (build order, no dates; each keeps a test gate)

| # | Milestone | Test gate (done when) |
|---|---|---|
| **M0** | Inventory foundation: repo layout, `inventory/shared` (units, calc, enums, permissions), `@ui`, server skeleton, auth, users, settings, client shell, `check-shared-copies`, CI | Login/lockout/refresh e2e green; route-permission test in CI; every Inventory role sees its empty shell |
| **M1** | Inventory core (scope as the 2026-12-03 M1) | As that M1 gate |
| **M2** | Selling (scope as the 2026-12-03 M2) | As that M2 gate, including the race test |
| **M3** | Engineering foundation (copy of M0: auth, users, settings, shell) | Same gate as M0 for Engineering roles; `check-shared-copies` green |
| **M4** | Engineering: products and stock (opening, receipts, adjustment), parties, PO received → challan → invoice → payment; PO issued → bill; assets | The 2026-12-03 M3 gate, plus: movement sums = product counters in Engineering; two parallel challans for the last unit → one succeeds; voiding a challan restores stock |
| **M5** | HR + payroll in Engineering (scope as the 2026-12-03 M4) | As that M4 gate |
| **M6** | Expenses, dashboards and reports in each app | Each app's report totals reconcile with its seeded scenario |
| **M7** | Stabilize both apps: e2e per app, role sweep, `stock:integrity` in both apps | All gates green; zero open P1 bugs |

M3 no longer depends on anything Inventory serves, so it may start in parallel with M1–M2 if there are people for it. The "cut in this order" list of the 2026-12-03 rev 2 entry still holds.

**Next**
1. Start M0 in the order of [getting-started.md §4](getting-started.md#4-where-to-start-m0-inventory-foundation).
2. Still needed from the client: logo and company details, a sample product Excel (and Engineering's item list), the leave policy, the employee list, and the subdomain names.

**Open**
- Client answers to [prd.md §10](prd.md#10-open-questions-to-confirm-with-the-client).
- The host and MongoDB setup for production (client's choice).

---

## 2026-12-08 (rev 2): Two standalone apps; milestones reordered; hosting left to the client

**Decided** (replaces decision 1 of the 2026-12-03 rev 2 entry on Turborepo, and the milestone content below; see [ADR-0006](adr/0006-two-standalone-apps.md) and the [design](superpowers/specs/2026-12-08-standalone-apps-design.md))
1. **Two standalone apps, no monorepo tooling.** Inventory (`inventory.<domain>`, database `bec_inventory`) and Engineering (`eng.<domain>`, database `bec_engineering`), each with its own client (Vite SPA) and server (Express). One git repo, four independent pnpm projects, no Turborepo and no workspaces. Shared code (`units`, `calc`, `dates`, the UI kit, tokens, configs) is **copied**, Inventory's copy is the original, and `tools/check-shared-copies` keeps them equal. The main `<domain>` is kept free for a possible e-commerce app.
2. **One stock count stays.** Engineering takes stock only through Inventory's integration API (`/api/integration/v1`, service key, idempotency key = challan id, reverse-by-key). Challans move `PENDING_STOCK → ISSUED | STOCK_REJECTED`; only `ISSUED` challans can be invoiced. → [trd.md §5.10, §6.5](trd.md#510-challan-stock-across-two-apps)
3. **Ownership** (product owner's answers): HR and payroll for all staff live in Engineering; each app owns its own customers, suppliers, ledger, payments and expenses. Separate logins per app, no SSO.
4. **Reports per app.** Inventory reports challan stock-outs as transfers to Engineering at cost, not showroom COGS. There is no combined P&L.
5. **Hosting is the client's choice.** We keep MongoDB and the shared-hosting runtime limits of [ADR-0005](adr/0005-cpanel-runtime-limits.md), so the code runs anywhere from shared Node hosting to a VPS. For information only: a Bangladesh VPS with BDIX (for example hostnin.com's Dhaka VPS) can run both apps and a local MongoDB replica set; their Node.js shared plans are abroad and have no MongoDB.

### Milestones (build order, no dates; each keeps a test gate)

| # | Milestone | Test gate (done when) |
|---|---|---|
| **M0** | Inventory foundation: repo layout, `inventory/shared` (units, calc, enums, permissions), `@ui`, server skeleton, auth, users, settings, client shell, `check-shared-copies`, CI | Login/lockout/refresh e2e green; route-permission test in CI; every Inventory role sees its empty shell |
| **M1** | Inventory core (scope as the old M1) | As the old M1 gate |
| **M2** | Selling (scope as the old M2) | As the old M2 gate, including the race test |
| **M3** | Engineering foundation (copy of M0) + Inventory integration API + service keys | Integration contract tests (issue, replay, reverse, reverse-before-issue, short stock); `check-shared-copies` green |
| **M4** | Engineering: parties, PO received → challan (via API) → invoice → payment; PO issued → bill; assets | Old M3 gate, plus: Inventory down → challan stays `PENDING_STOCK` and the retry job issues it later; showroom and challan draw from one stock count |
| **M5** | HR + payroll in Engineering (scope as the old M4) | As the old M4 gate |
| **M6** | Expenses, dashboards and reports in each app, incl. "Transfers to Engineering" | Each app's report totals reconcile with its seeded scenario |
| **M7** | Stabilize both apps: e2e per app, cross-app challan e2e, role sweep, `stock:integrity` | All gates green; zero open P1 bugs |

The "cut in this order" list of the 2026-12-03 rev 2 entry still holds.

**Next**
1. Start M0 in the order of [getting-started.md §4](getting-started.md#4-where-to-start-m0-inventory-foundation).
2. Still needed from the client: logo and company details, a sample product Excel, the leave policy, the employee list, and the subdomain names.

**Open**
- Client answers to [prd.md §10](prd.md#10-open-questions-to-confirm-with-the-client); Q4 (PO issued → stock) may add `POST /stock/receipts` to the integration API.
- The host and MongoDB setup for production (client's choice; replaces the "MongoDB Atlas tier" item below).

---

## 2026-12-08: Requirement IDs, SRS index, ADRs, getting-started; fixed dates dropped

**Decided**
1. **No fixed dates.** Milestones M0–M6 stay as the **build order**, each with its test gate, but without calendar dates. This replaces decision 6 and the *Dates* column of the rev 2 entry below. The "cut in this order" list there is kept as the priority order if scope has to shrink.
2. **SRS as an index, not a second copy.** Every bullet in [prd.md](prd.md) §4–5 has a stable ID (`FR-A1-01` … `FR-B6-04`, 66 in all), §8 has `SC-1` … `SC-6`, and [srs.md](srs.md) maps each ID (and `NFR-1` … `NFR-10`) to its milestone and, once written, its test. No separate IEEE-style SRS.
3. **ADRs.** The five core decisions are recorded in [adr/](adr/README.md): 0001 Express + Vite SPA on cPanel, 0002 MongoDB with transactions, 0003 integer money and quantity, 0004 single writers + void-not-edit, 0005 shared-hosting runtime limits. From now on a decision that changes architecture gets a new ADR; smaller decisions stay in this log.
4. **No named doc owners.** New docs carry a `status` + `last_reviewed` header only.
5. **How we start** is written in [getting-started.md](getting-started.md): reading order, local setup, the M0 build order, the per-feature loop, and which skill to use (`superpowers:brainstorming` for backend design, `impeccable` and `emil-design-eng` for UI, all inside the rules of [design-system.md](design-system.md)).

**Next**
1. Start M0 in the order of [getting-started.md §4](getting-started.md#4-where-to-start-m0-foundation).
2. Still needed from the client for seeds and tests: logo and company details, a sample product Excel, the leave policy, the employee list.

**Open**
- Client answers to [prd.md §10](prd.md#10-open-questions-to-confirm-with-the-client); which milestone each one blocks is in [getting-started.md §7](getting-started.md#7-ask-before-you-start).
- MongoDB Atlas tier for production (unchanged).

---

## 2026-12-03 (rev 2): Stack change and the 2-week development plan

**Decided** (replaces decision 2 of the entry below)
1. **Stack:** Express 5 (not NestJS) · **MongoDB + Mongoose** (not MySQL/Prisma) · React 19 + Vite SPA (not Next.js) · Turborepo + pnpm. Reason: this is the team's proven stack, already running on Dhaka Web Host, so there's no deployment risk. → [trd.md §1–2](trd.md#1-tech-stack-binding)
2. **Dhaka Web Host Node.js support is confirmed** by the team, so the "confirm hosting" step is dropped.
3. **Doc split:** the stack, its reasoning and the directory layout live in **trd.md**. **architecture.md** keeps boundaries, rendering, code placement, state rules, jobs and deployment.
4. **Design system simplified:** 14 color tokens, 5 type sizes, 8 custom components and 3 page patterns, to avoid HRMS-style complexity. → [design-system.md](design-system.md)
5. **Money is integer paisa and quantity is integer milli-units** in MongoDB (no floats). → [schema.md §0](schema.md#0-conventions-apply-to-every-collection)
6. **Development window: 14 days, Sun 2026-12-06 → Sat 2026-12-19**, covering development + testing only. Deployment is planned separately.

### Milestones

Each milestone ends with its own **test gate**: unit tests for calculations, API e2e (happy path + 403 per role), and a manual click-through checklist. A milestone isn't done until its gate passes.

| # | Dates | Milestone | Build | Test gate (done when) |
|---|---|---|---|---|
| **M0** | Sun 06 – Mon 07 Dec | **Foundation** | Turborepo scaffold; `@bec/shared` (enums, permissions, units/calc, zod), `@bec/ui` (tokens, shadcn copies, the 8 components, `lint:ds`); Express app (middlewares, error envelope, `withTx`, counters, logger, pdf kit, excel helper); auth (login, refresh rotation, lockout, change/reset password, tokenVersion); users; settings; AppShell + role nav; seed script | Login/lockout/refresh e2e green; the route-permission test runs in CI; an empty page shell for every role |
| **M1** | Tue 08 – Thu 10 Dec | **Inventory core** | Categories, units, products (+ Excel import/export, lookup search); customers, suppliers; **StockService + stockMovements**; **LedgerService**; opening balance (stock + dues, lock, changes with reason); purchases (receive now / pending + goods receipts, landed cost, part payment); supplier payments; stock adjustment; low stock | Movement sums = product counters; purchase → stock & ledger correct; opening lock rules; 4k-product import < 30 s and search < 300 ms |
| **M2** | Fri 11 – Sun 13 Dec | **Selling** | POS (tier pricing, override, VAT/discount/charges, split payments, walk-in rules, idempotency); sale invoice + money receipt PDFs; customer payments + ledger + statement; exchange (good → stock, faulty → damage, difference → pay / credit / refund request); refund approval; damage; supplier return (replace / credit) + replacement receipt; sale void | **Race test** (2 parallel sales of the last unit → 1 succeeds); exchange math cases; walk-in-due blocked; all slips print |
| **M3** | Mon 14 – Tue 15 Dec | **Engineering firm** | PO received / direct job (goods + service lines, PO file); challan (partial, stock out); engineering invoice from challans + service lines with VAT; payments; derived PO status; PO issued (draft → issued) → bill → payment; assets (assign / return / history, Excel) | PO → 2 challans → invoice → part + full payment shows correct statuses; over-delivery blocked; showroom and challan share stock; non-Admin 403 on all routes |
| **M4** | Wed 16 – Thu 17 Dec | **HR + payroll** | Employees (manager, self check-in permission); self check-in/out + approvals (single/bulk) + Admin correction with reason; `attendance:close-day` job; holidays; leave types (BD Labour Act seed), balances, apply / approve / reject / cancel, calendar; payroll (structures, month run from attendance + leave, adjust, approve, mark paid → salary expense, pay sheet + slips PDF); machine ingestion route stubbed (returns 501) | Late/absent/missing-checkout cases; leave charged-days cases (ported HRMS tests); payroll totals; **Staff/Employee get 403 on every payroll route and see no payroll UI** |
| **M5** | Fri 18 Dec | **Expenses, dashboard, reports** | Expenses; dashboard (role-aware); daily, sales, sales-by-category, purchases, stock, exchange, damage, customer dues, supplier dues, expenses, P&L, with Excel + PDF export; attendance and leave month reports | Report totals reconcile with the seeded scenario (sales − COGS − expenses = P&L) |
| **M6** | Sat 19 Dec | **Stabilize** | Full Playwright smoke (6 journeys); role-matrix sweep; `stock:integrity` run on seeded data; bug fixes; UAT seed data + test accounts per role; doc updates | All gates green; zero open P1 bugs; build ready to hand to deployment |

**Calendar note:** 16 Dec is Victory Day. If the team takes it off, move the leave half of M4 into M5's morning and shrink M5 to the must-have reports (daily, sales, stock, dues, P&L).

**If we fall behind, cut in this order** (each can ship in the week after go-live without touching the data model):
1. Excel export for the secondary reports (keep it for daily, sales, stock and dues)
2. Asset Excel import/export
3. Leave calendar view (the list view stays)
4. Customer statement PDF (the on-screen ledger stays)
5. Supplier-return replacement receipt (credit-only first)

**Working rules for the 14 days**
- Build each feature in this order: `@bec/shared` schema → model → service + tests → routes → UI page → e2e. Nothing is merged without its tests.
- Fix the data model in M0–M1. Later milestones may add fields but don't restructure collections.
- Run the full test suite every evening, and keep `main` green at all times.

**Next**
1. The owner adds the AI rules to [ai-rules.md](ai-rules.md).
2. Before 06 Dec: get the client's logo and company details, a sample product Excel, their leave policy, and the employee list (needed for seeds and tests).
3. Get answers to PRD §10 open questions by M2 (attendance approval rule and absence deduction are needed by M4).

**Open**
- Client answers to PRD §10.
- MongoDB Atlas tier for production (free M0 for UAT; a paid tier for backups in production). This is part of the deployment plan, not the 14 days.

---

## 2026-12-03: Project kickoff and foundation docs

**Context received**
- Client plan: *Bismillah System Plan v2* (Bytespate, 2026-11-25).
- Verbal briefing on the differences from the PDF.
- Reference code: inventory app `NOMAN1802/production` (4 client variants, Express + MongoDB Atlas; `KS-KB-INV` is the most complete) and our HRMS `HR-MNG-V1` (Express 5 + Prisma/Postgres + Next 16).

**Decided**
1. **Scope clarifications** (override the PDF): attendance has both sources, with self check-in/out (permission-based, approved) as primary and the machine later; assets store **no** purchase date/price/supplier; PO goes **both directions** (received from customers, issued to suppliers); showroom sales and engineering billing are **separate flows** sharing stock and parties; payroll is fully Admin-only with no notifications; **dark mode only**. → [prd.md §9](prd.md#9-clarifications-that-override-the-client-pdf)
2. **Stack:** Turborepo + pnpm; NestJS 11 API; Vite + React 19 SPA; Prisma 7; **MySQL 8 / MariaDB 10.6+ on the cPanel account**; Tailwind 4 + shadcn/base-ui (HRMS component base); pdfkit; exceljs. → [architecture.md §1](architecture.md#1-stack-decision-and-why)
   - Why not PostgreSQL: not offered on the target shared host (would need external hosting, as HRMS uses Heroku).
   - Why not MongoDB: the data is relational (ledgers, stock, payroll) and needs transactions; Atlas adds external latency and cost.
   - Why not Next.js: an SSR Node process costs memory on shared hosting for no SEO benefit; a static SPA is served free by LiteSpeed.
   - Why NestJS: enforced module, guard and validation structure, which works as a guardrail against inconsistent AI-written code. It runs under the cPanel Node selector. Background jobs go through cron + CLI, not in-process.
3. **Hosting:** Dhaka Web Host, cPanel shared 5 GB NVMe, BDIX, `.com` domain. SPA in `public_html`, API as a cPanel Node.js app at `/api`, files under `~/app-data`.
4. **Docs created:** prd, architecture, schema, trd (technical rules + API), app-flow, design-system, ai-rules (placeholder), plan.

**Next**
1. Owner provides the AI rules → fill [ai-rules.md](ai-rules.md).
2. Review the docs with the team. Confirm the open questions with the client ([prd.md §10](prd.md#10-open-questions-to-confirm-with-the-client)).
3. **Before buying hosting:** ask Dhaka Web Host to confirm (a) "Setup Node.js App" with Node ≥ 20.19 (22 preferred), (b) MySQL ≥ 8.0 or MariaDB ≥ 10.6, (c) SSH/Terminal, (d) the per-account RAM/process limits, and (e) whether the `/api` path prefix is passed through to the Node app.
4. Spike (½ day, once hosting exists): deploy a hello-world NestJS + Prisma 7 (mariadb adapter) + pdfkit to the account. Measure cold start, RSS and PDF time against [trd.md §1.1](trd.md#11-non-functional-requirements).
5. Scaffold the monorepo (`apps/web`, `apps/api`, `packages/shared|ui|config`), design tokens, `lint:ds`, permission matrix, auth module.
6. Proposed build order (to be dated after review):
   - **M1:** foundation: auth, users, settings, AppShell, design system, audit, sequences
   - **M2:** inventory core: catalog + import, opening balance, purchases + receipts, StockService, parties + ledger
   - **M3:** sales: POS, payments, money receipts, invoices PDF, exchange + refund, damage + supplier return
   - **M4:** expenses, dashboard, reports (Excel/PDF), P&L
   - **M5:** engineering: PO received → challan → invoice; PO issued → bill; assets
   - **M6:** HR: employees, self attendance + approvals, leave, holidays, nightly jobs
   - **M7:** payroll, then hardening (e2e, backups, deploy script), client UAT
   - **Later:** attendance machine (ZKTeco ADMS) integration

**Open**
- Client answers to PRD §10 (approval rule for self check-in, check-in location limits, absence deduction, PO-issued goods into stock, thermal receipts, Bangla, mobile-banking fees, manager structure).
- Host capability confirmation (Next item 3).
- **Security note on the reference inventory repo:** each variant commits `server/.env` (MongoDB Atlas URLs, JWT secrets, Cloudinary keys, SMTP app password, admin credentials) and real customer PDFs under `server/src/invoices/`. If the repo is public, **rotate those secrets** and purge the files from git history.
