# Design System

> **Status:** v4, 2026-12-09: built in M0 (`Field`, `icon` button size, native `DatePicker`, four more statuses). v3 2026-12-08: one design system, two clients ([ADR-0006](adr/0006-two-standalone-apps.md)). v2 2026-12-03 (simplified).
> Inventory and Engineering use the same tokens and components. Each client holds its own copy in `client/src/ui` (imported as `@ui`); Inventory's copy is the original, and `tools/check-shared-copies` keeps them equal.
> **Look:** same as our HRMS web client (shadcn/ui on Base UI, neutral greys, Inter, Remix Icon), but **dark mode only** and **kept small on purpose**: few tokens, few components, a few hard rules.
> If a screen needs something not listed here, add it here first, then use it.

---

## 1. Five rules
1. **Dark only.** No light theme, no toggle, no `dark:` classes. The tokens below *are* the theme.
2. **Use the components.** Pages are built from `@ui`, and page files hold only layout classes (`flex`, `grid`, `gap-*`, `p-*`).
3. **Use token colors only.** Write `bg-card`, `text-muted-foreground`, `text-success`. Never `bg-zinc-800`, `text-green-500` or `#hex`.
4. **No arbitrary values.** No `w-[317px]` or `text-[13px]`. If you need a new size, add a token here.
5. **Color means state.** Green, amber, red and blue appear only in status badges, alerts and negative amounts.

A small lint script (`pnpm lint:ds`, i.e. `tools/lint-ds.mjs`) checks rules 1, 3 and 4 in `inventory/client` and `engineering/client`. `tokens.css` also clears Tailwind's own palette, text sizes and font weights, so `bg-zinc-800` or `font-medium` don't exist at all.

## 2. Colors

All colors live in one file, `client/src/ui/styles/tokens.css` (the same file in both clients). The values come from the HRMS dark theme. Overlays (dialog backdrop) use `bg-background/80`; no extra token.

| Token | Value | Use |
|---|---|---|
| `background` | `oklch(0.145 0 0)` | Page |
| `card` | `oklch(0.205 0 0)` | Cards, tables, sidebar |
| `popover` | `oklch(0.235 0 0)` | Menus, dialogs |
| `muted` | `oklch(0.269 0 0)` | Hover, table header, input fill |
| `border` | `oklch(1 0 0 / 10%)` | All lines |
| `input` | `oklch(1 0 0 / 15%)` | Input borders |
| `foreground` | `oklch(0.985 0 0)` | Main text |
| `muted-foreground` | `oklch(0.708 0 0)` | Labels, hints |
| `primary` / `primary-foreground` | `oklch(0.922 0 0)` / `oklch(0.205 0 0)` | Main button |
| `ring` | `oklch(0.556 0 0)` | Focus ring |
| `success` | `#4cc38a` | Paid, approved, present |
| `warning` | `#e5b567` | Partial, pending, late, low stock |
| `danger` | `#ff8a80` | Due, rejected, absent, delete |
| `info` | `#7aa7e0` | On leave, invoiced, in use, credit |

Status tints for badges are the same color at 15% opacity (`bg-success/15`).

## 3. Typography
- **Font:** Inter, self-hosted via `@fontsource-variable/inter`, with Noto Sans Bengali as a fallback for Bangla names.
- **Sizes (only these):**

| Class | Size | Use |
|---|---|---|
| `text-xs` | 12 px | Badges, meta |
| `text-sm` | 14 px | **Default**: body, tables, inputs, buttons |
| `text-base` | 16 px | Card and dialog titles (semibold) |
| `text-xl` | 20 px | Page title (semibold), one per page |
| `text-3xl` | 30 px | Dashboard numbers (semibold) |

- **Weights:** normal (400) and semibold (600) only.
- **Numbers:** always `tabular-nums` and right-aligned in tables.

## 4. Spacing, radius, shadow
- **Spacing:** page `p-6` (mobile `p-4`), card `p-4`, gaps `gap-2` / `gap-4` / `gap-6`.
- **Radius:** inputs and buttons `rounded-md`, cards and dialogs `rounded-lg`.
- **Shadow:** none on cards (border only). Menus and dialogs only use `shadow-lg`.

## 5. Components (`@ui`)

**From shadcn** (copied from HRMS, same names): `Button`, `Input`, `Textarea`, `Select`, `Checkbox`, `Label`, `Field`, `DatePicker`, `Dialog`, `AlertDialog`, `DropdownMenu`, `Popover`, `Tabs`, `Tooltip`, `Badge`, `Table`, `Skeleton`, `Sidebar`, `Toaster` (sonner).
- `Field` is the one form-field layout: label, control, then the error (or a hint) under it.
- `DatePicker` is a native `<input type="date">` styled like `Input`. Its value is the API's business date string (`YYYY-MM-DD`), so there is no time-zone conversion, and phones get their own picker.
- `PopoverContent` needs a `label`, its name for screen readers. Its `align` is `center` unless set.
- `Select` takes `options` (`{ value, label }`); its list is at least as wide as the trigger.

**Button variants:** `default` (primary, one per area), `outline`, `ghost`, `destructive`. **Sizes:** `sm`, `default`, `lg` (POS and check-in), `icon` (square, for icon-only buttons; give it an `aria-label`).

**Our own, only these eight:**
| Component | What it does |
|---|---|
| `AppShell` | Sidebar + top bar (title, notification bell, user menu) + content. The bell comes in through `notifications` (`NotificationBell`, notifications feature, not `@ui`). Load it with `lazy()`: its popover is 10 KB gzip of the first load (NFR-8) |
| `PageHeader` | Page title + action buttons on the right |
| `DataTable` | Table with search, pagination, and empty/loading states built in |
| `LineItems` | Editable item rows for sale, purchase, PO, challan, invoice |
| `Facts` | The facts grid of a detail page: label over value, 2 columns, 4 on wide screens |
| `linkClass` | Class for a text link, e.g. a name in a list that opens its detail page |
| `ProductPicker` (catalog feature, not `@ui`) | Type a code or name, pick an active product from the list below the field; **Enter** takes the first match (an exact code comes first), so a barcode scan adds the product. Takes the price `tier` (the POS). Used by opening stock, purchases and the POS |
| `CustomerPicker` (customers feature, not `@ui`) | Type a name, phone or code, pick an active customer. Used by the POS |
| `SupplierPicker` (suppliers feature, not `@ui`) | Type a name, phone or code, pick an active supplier from the list below the field. Used by Record purchase; payments out will reuse it |
| `Money` | Formats `৳ 1,23,456.00`; negative values in `danger` with parentheses |
| `StatusBadge` | Shows any status with its color (table below) |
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
Every page is one of three types, so all screens look alike:
- **List page:** `PageHeader` → filters → `DataTable`.
- **Detail page:** `PageHeader` (document number + `StatusBadge` + Print/Download) → `Facts` → line items → totals. A master's detail page (product, customer, supplier) is `PageHeader` → `Facts` → its history table (stock history, ledger) with date filters; the list links to it from the name.
- **Form:** fields in a single column (two on wide screens) → Cancel / Save at the bottom. Use a `Dialog` for short forms (≤ 6 fields; a master with more short fields, like a product, may use a wider dialog with a grid).
- **Sub-pages of one area** (Products · Categories · Units) sit under one nav link and switch with `Tabs` above the `PageHeader`; each tab is its own URL.

## 7. Small conventions
- **Icons:** Remix Icon only (`@remixicon/react`), 16 px in tables, 18 px in buttons.
- **Text:** sentence case everywhere; buttons start with a verb ("Record purchase", "Approve").
- **Dates:** `03 Dec 2026`, times `9:07 AM`. Document numbers in mono (`SAL-2026-000318`).
- **States:** every list has an empty state, loading uses skeleton rows, and errors show as a toast (with field errors under the field).
- **Toasts:** top centre, 8 px from the top, over the middle of the sticky top bar. That strip never holds page actions, POS totals or dialog buttons. Keep a message to two lines on a phone (about 80 characters); a longer one reaches into the page header. Toasts lie above open dialogs. Below 640 px they span the bar's menu and bell, so taps go through them: don't put a button in a toast.
- **Responsive:** design for a 1366 px counter PC first. `/me` (check-in, leave) and approvals must work at 375 px.
- **Accessibility:** every input has a label, focus rings stay visible, and badges always carry text (color is never the only signal).
