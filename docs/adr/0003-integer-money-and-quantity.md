---
status: active
last_reviewed: 2026-12-08
---

# ADR-0003: Money in integer paisa, quantity in integer milli-units

Status: Accepted; names updated by [ADR-0006](0006-two-standalone-apps.md) (2026-12-08): `@bec/shared/calc` and `@bec/shared/units` below now mean each app's `@shared/calc` and `@shared/units` (copied, kept equal).
Date: 2026-12-03 · Recorded from: [plan.md, 2026-12-03 (rev 2)](../plan.md), decision 5

## Context

JavaScript numbers are binary floats: `0.1 + 0.2 !== 0.3`. Money totals, VAT and moving-average cost computed in floats drift by a paisa here and there, and ledgers stop reconciling (`SC-3`). Quantities are fractional too: cable is sold by the metre (`FR-A1-02`).

MongoDB has `Decimal128`, but Mongoose returns it as an object, JSON-serialises it awkwardly, and it can't be shared as-is with the browser.

## Options

A. **Floats (`Number`) with rounding at display.** Simple, but errors accumulate across lines, discounts, VAT and averages.

B. **`Decimal128` in the database, a decimal library in code.** Exact, but adds a dependency on both sides and a conversion at every boundary.

C. **Integers in a fixed minor unit.** Money in paisa (৳ 12.50 → `1250`), quantity in milli-units (12.5 m → `12500`), average/unit cost in paisa × 100, rates as percent × 100. Exact for every operation we do; plain `Number` everywhere.

## Decision

We choose **C**. All arithmetic happens in integers inside `@bec/shared/calc`, with percentages rounded **half-up** to the paisa at line, discount, VAT and total ([trd.md §5.3](../trd.md#53-calculations-one-implementation-sharedcalc)). The API speaks **decimal strings** (`"1250.00"`, `"12.500"`), and `@bec/shared/units` (`toPaisa`, `fromPaisa`, `toMilli`, `fromMilli`) is the only converter.

## Consequences

- Every money/qty field in Mongoose is validated with `Number.isInteger` ([schema.md §0](../schema.md#0-conventions-apply-to-every-collection)).
- No code outside `@bec/shared/units` multiplies or divides by 100 or 1000 to convert. Reviewers should reject it.
- A unit with `allowDecimals: false` accepts only multiples of 1000 milli-units.
- The UI may preview totals with `@bec/shared/calc`, but shows and prints the totals the API returns.
- `@bec/shared/calc` and `units` get full unit-test coverage in M0, before any feature uses them.
