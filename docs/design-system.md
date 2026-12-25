# Design System

> **Status:** v5.1, 2026-12-25: the company's logo, and one color set for both apps. v5 2026-12-24: the "account book": light and dark themes, one accent per app, Anek Bangla, ruled blocks instead of cards, charts. v4 2026-12-09 (built in M0, dark only). v3 2026-12-08: one design system, two clients ([ADR-0006](adr/0006-two-standalone-apps.md)).
> Inventory and Engineering use the same tokens and components. Each client holds its own copy in `client/src/ui` (imported as `@ui`); Inventory's copy is the original, and `tools/check-shared-copies` keeps them equal.
> **Look:** a well-kept account book. A near-black sidebar and one plain sheet, where blocks are ruled off by lines, not put in boxes. Figures are large, one button is strong. **Both apps are green** (owner, 2026-12-25; Engineering was blue in v5). The app's name in the sidebar and the browser tab tells them apart.
> Kept small on purpose: few tokens, few components, a few hard rules. If a screen needs something not listed here, add it here first, then use it.

---

## 1. Five rules
1. **Every screen works in light and dark.** The tokens change with the theme; components and pages never ask which one is on, so there are no `dark:` classes.
2. **Use the components.** Pages are built from `@ui` and the page blocks (§5), and page files hold only layout classes (`flex`, `grid`, `gap-*`, `p-*`).
3. **Use token colors only.** Write `bg-card`, `text-muted-foreground`, `text-success`. Never `bg-zinc-800`, `text-green-500` or `#hex`.
4. **No arbitrary values.** No `w-[317px]` or `text-[13px]`. If you need a new size, add a token here.
5. **Color has two jobs.** The accent (`primary`) marks what you can act on or where you are: main button, links, active nav, focus. Green, amber, red and blue mark state: statuses, notices, chart parts, negative amounts. Nothing is colored for decoration.

A small lint script (`pnpm lint:ds`, i.e. `tools/lint-ds.mjs`) checks rules 1, 3 and 4 in `inventory/client` and `engineering/client`. `tokens.css` also clears Tailwind's own palette, text sizes and font weights, so `bg-zinc-800` or `font-bold` don't exist at all.

## 2. Colors and themes

All colors live in one file, `client/src/ui/styles/tokens.css` (the same file in both clients, with the same colors). One attribute on `<html>` picks the values:
- `data-theme` (`light` or `dark`) is the user's choice. **Light is the default.** The switch is in the user menu and is remembered on that device (`localStorage`, key `bec-theme`). `public/theme.js` sets it before the first paint, so the page never flashes the other theme.

| Token | Light | Dark | Use |
|---|---|---|---|
| `background`, `card` | white | `oklch(0.175 0.006 tint)` | The page; the top bar and pinned table cells have the same color |
| `popover` | white | `oklch(0.23 0.008 tint)` | Menus, dialogs, chart tooltips |
| `field` | white | `oklch(0.205 0.007 tint)` | Inside of inputs |
| `muted` | `oklch(0.962 0.004 tint)` | `oklch(0.235 0.008 tint)` | Row hover, picked values, `tally`, the empty part of a bar |
| `border` / `input` | `0.9` / `0.72` | `0.3` / `0.47` | Lines / input borders; `input` is also the quiet grey in charts |
| `foreground` / `muted-foreground` | `0.2` / `0.47` | `0.95` / `0.745` | Main text and the line that opens a block / labels, hints |
| `primary`, `ring` | `#0d6b56` | `#56c9a7` | Main button, links, focus |
| `success` | `#17693f` | `#62d29d` | Paid, approved, present |
| `warning` | `#805300` | `#eec468` | Partial, pending, late, low stock |
| `danger` | `#b3261e` | `#ff9b91` | Due, rejected, absent, delete |
| `info` | `#1d5a9c` | `#8bbcf4` | On leave, invoiced, in use, credit |
| `sidebar`, `sidebar-foreground`, `sidebar-muted`, `sidebar-active` (hover), `sidebar-current` (where you are), `sidebar-strong` | dark in both themes | | Sidebar and the login page's brand side |
| `overlay` | | | Behind a dialog |

`tint`, the hue the greys lean to, is 172. `notice` thins a status color to 10% for its background.

**A new color needs both values** and 4.5:1 contrast for text in both themes.

## 3. Typography
- **Font:** Anek Bangla (variable, self-hosted via `@fontsource-variable/anek-bangla`). One family draws English and Bangla, so a Bangla name sits in a table like any other. Printed PDFs keep their own fonts ([trd.md](trd.md)).
- **Sizes (only these):**

| Class | Size | Use |
|---|---|---|
| `text-xs` | 13 px | Hints, table headers, chart ticks |
| `text-sm` | 15 px | **Default**: body, tables, inputs, buttons |
| `text-base` | 17 px | Section, panel and dialog titles (semibold) |
| `text-xl` | 24 px | Page title (semibold), one per page |
| `text-3xl` | 28 px | Dashboard figures, the total to pay (semibold) |
| `text-5xl` | 44 px | The one leading figure of a dashboard (semibold) |

- **Weights:** normal (400), medium (500, labels) and semibold (600).
- **Numbers:** always `tabular-nums` and right-aligned in tables.

## 4. Spacing, radius, shadow, motion
- **Spacing:** page `px-8 py-6` (mobile `p-4`), panel `py-4`, `tally` `p-4`, gaps `gap-2` / `gap-4` / `gap-6`, and `gap-10` between dashboard blocks.
- **Radius:** **only what you press, type in or that floats is rounded, and only slightly:** inputs and buttons `rounded-md` (4 px), menus and dialogs `rounded-lg` (6 px), checkboxes and column tops `rounded-sm` (2 px). Blocks, tables, notices, figures and bars are square.
- **Shadow:** none on the page. Menus, dialogs and picker lists use `shadow-lg`.
- **Motion:** 100 to 200 ms with `--ease-out`, on `transform` and `opacity` only. Menus grow from their trigger, buttons press in slightly. Nothing a person does all day (typing, moving through a list) is animated, and `prefers-reduced-motion` is respected.
- **Motion shown once** may be longer: dashboard figures count up (700 ms), columns and bars grow in (600 to 700 ms), the other theme opens from the top right (450 ms), and current runs twice through the wiring plan on the login page (nothing loops: an idle page must cost nothing). These ideas come from React Bits, written here in plain CSS and React: its components need an animation library, and that stays out ([ai-rules.md](ai-rules.md)). They live on the dashboards and the login page only, never on a working page.

## 5. Components (`@ui`)

**From shadcn** (copied from HRMS, same names): `Button`, `Input`, `Textarea`, `Select`, `Checkbox`, `Label`, `Field`, `DatePicker`, `Dialog`, `AlertDialog`, `DropdownMenu`, `Popover`, `Tabs`, `Tooltip`, `Badge`, `Table`, `Skeleton`, `Sidebar`, `Toaster` (sonner).
- `Field` is the one form-field layout: label, control, then the error (or a hint) under it.
- `DatePicker` is a native `<input type="date">` styled like `Input`. Its value is the API's business date string (`YYYY-MM-DD`), so there is no time-zone conversion, and phones get their own picker.
- `PopoverContent` needs a `label`, its name for screen readers. Its `align` is `center` unless set.
- `Select` takes `options` (`{ value, label }`); its list is at least as wide as the trigger.

**Button variants:** `default` (primary, one per area), `outline`, `ghost`, `destructive`. **Sizes:** `sm`, `default`, `lg` (POS and check-in), `icon` (square, for icon-only buttons; give it an `aria-label`).

**Page blocks** (classes in `ui/styles/index.css`, for page files):
| Class | What it is |
|---|---|
| `panel` | A block of facts, fields or rows: a dark line above, a light line below, no box. Never inside another panel |
| `tally` | The one filled block of a form: totals, payment and the main button |
| `section-title` | The heading of a block |
| `picked` | The chosen customer, supplier or product that replaced its search field |
| `picker-list` | The matches under a search field; lies over the page, so its wrapper is `relative` |
| `notice` + `text-warning` / `text-danger` | A message about the page's state |
| `totals` | A `<dl>` of money totals under a document's lines; the last pair is the grand total |

**Our own:**
| Component | What it does |
|---|---|
| `Brand` | The company's mark (`public/logo-mark.svg`) and the app's name: sidebar and login page. The full logo (`public/logo.svg`) needs about 240 px of width to be readable, so it is only on the login page, always on white |
| `AppShell` | Dark sidebar + top bar (where you are, notification bell, user menu with the theme switch) + content. The bell comes in through `notifications` (`NotificationBell`, notifications feature, not `@ui`). Load it with `lazy()`: its popover is 10 KB gzip of the first load (NFR-8) |
| `PageHeader` | Page title + action buttons on the right |
| `DataTable` | Table with search, pagination, and empty/loading states built in |
| `LineItems` | Editable item rows for sale, purchase, PO, challan, invoice |
| `Facts` | The facts grid of a detail page: label over value, 2 columns, 4 on wide screens |
| `linkClass` | Class for a text link, e.g. a name in a list that opens its detail page |
| `ProductPicker` (catalog feature, not `@ui`) | Type a code or name, pick an active product from the list below the field; **Enter** takes the first match (an exact code comes first), so a barcode scan adds the product. Takes the price `tier` (the POS). Used by opening stock, purchases and the POS |
| `CustomerPicker` (customers feature, not `@ui`) | Type a name, phone or code, pick an active customer. Used by the POS |
| `SupplierPicker` (suppliers feature, not `@ui`) | Type a name, phone or code, pick an active supplier from the list below the field. Used by Record purchase; payments out will reuse it |
| `ColumnChart` | Amounts over time as columns: one axis from 0 in K / L / Cr, tooltip on hover, a table for screen readers. At most two series; `quiet` draws a column grey |
| `ShareBar` | A thin bar for a row's part of the largest one, or of a target |
| `CountUp`, `MoneyFigure` | A figure that counts up when it arrives; `MoneyFigure` draws the paisa small |
| `Circuit` | The wiring plan on the login page |
| `Money` | Formats `৳ 1,23,456.00`; negative values in `danger` with parentheses |
| `StatusBadge` | Shows any status as a colored mark and its word (table below). A neutral `Badge` names a kind (Retail, Subcontractor) and has no mark |
| `ConfirmDialog` | Confirm a risky action, with an optional "reason" box |
| `EmptyState` | Message + one action button |

**Status colors** (one map in `@ui/status.ts`):
| Color | Statuses |
|---|---|
| success | Paid, Approved, Present, Received, Delivered, In store, Active, Restored, Settled |
| warning | Partial, Pending, Late, Partly delivered, Requested, In repair, Low stock, Locked, Held, Partly settled |
| danger | Due, Rejected, Absent, Lost, Out of stock, Written off |
| info | On leave, Invoiced, Issued, In use, Returned to supplier, Sent |
| neutral (muted) | Draft, Holiday, Weekend, Sold, Voided, Disabled, Inactive |

An unknown status still renders, as neutral text (`SOME_CODE` → "Some code").

## 6. Page patterns
Every page is one of these types, so all screens look alike:
- **Dashboard:** blocks from most to least urgent, each opening the list behind it. One leading figure with its chart, a profit statement beside it, then ranked lists. The charts read the existing report endpoints under their own query keys (`dashboardKeys.report`), so the Reports page never shows what the dashboard loaded earlier; a report that fails says so in its own block and leaves the rest of the page alone.
- **List page:** `PageHeader` → filters → `DataTable`.
- **Detail page:** `PageHeader` (document number + `StatusBadge` + Print/Download) → `Facts` → line items → totals. A master's detail page (product, customer, supplier) is `PageHeader` → `Facts` → its history table (stock history, ledger) with date filters; the list links to it from the name.
- **Form:** a `panel` of fields in a single column (two or more on wide screens) → Cancel / Save at the bottom. A form that ends in a payment (POS, Record purchase) keeps its totals and main button in a `tally` at the side that stays on screen. Use a `Dialog` for short forms (≤ 6 fields; a master with more short fields, like a product, may use a wider dialog with a grid).
- **Sub-pages of one area** (Products · Categories · Units) sit under one nav link and switch with `Tabs` above the `PageHeader`; each tab is its own URL.

## 7. Small conventions
- **Icons:** Remix Icon only (`@remixicon/react`), 16 px in tables, 18 px in buttons.
- **Text:** sentence case everywhere; buttons start with a verb ("Record purchase", "Approve").
- **Dates:** `03 Dec 2026`, times `9:07 AM`. Document numbers in mono (`SAL-2026-000318`).
- **States:** every list has an empty state, loading uses skeleton rows, and errors show as a toast (with field errors under the field).
- **Toasts:** top centre, 8 px from the top, over the middle of the sticky top bar. That strip never holds page actions, POS totals or dialog buttons. Keep a message to two lines on a phone (about 80 characters); a longer one reaches into the page header. Toasts lie above open dialogs. Below 640 px they span the bar's menu and bell, so taps go through them: don't put a button in a toast.
- **Date filters** have their label beside the field, so they line up with the search box and the selects.
- **Charts** never rely on color or hover alone: bars repeat their figure as text beside them, `ColumnChart` carries a table for screen readers, two series get a legend.
- **Responsive:** design for a 1366 px counter PC first. `/me` (check-in, leave) and approvals must work at 375 px.
- **Accessibility:** every input has a label, focus rings stay visible, and badges always carry text (color is never the only signal).
