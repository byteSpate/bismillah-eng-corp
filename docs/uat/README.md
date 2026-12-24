---
status: ready
last_reviewed: 2026-12-24
---

# Client trial (UAT)

What the client works through before accepting the software. In Bangla; button and page names stay in English, as in the apps.

| App | Print and send | Edit |
|---|---|---|
| Inventory (31 tasks: Admin, Manager, Showroom staff) | [inventory.pdf](inventory.pdf) | [inventory.html](inventory.html) |
| Engineering (29 tasks: Admin, Manager, Employee) | [engineering.pdf](engineering.pdf) | [engineering.html](engineering.html) |

## Before the trial

1. Install each app with an **empty trial database**, never the live one: the tasks lock the opening stock, and sales and paid months can't be deleted. The live database starts empty after the trial.
2. Give the client's Admin the first login (`SEED_ADMIN_*`, [deploy.md](../deploy.md)). They make the other logins themselves, in the script.
3. Leave settings as seeded. The expected amounts assume 15% default VAT, 09:00 to 18:00 with 15 minutes' grace, Friday off and 10 days of Casual leave.

## Changing a script

- Each task uses the stock and money left by the ones before it. After changing a quantity, price or the order, work out every later amount again, or walk it through on an empty database.
- When a label in an app changes, change it here in the same commit.
- Then print the PDFs again: `node tools/uat-pdf.mjs` (needs Inventory's Playwright Chromium and a Bangla font; Windows has one).
