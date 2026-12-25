# Database Schema (MongoDB + Mongoose)

> **Status:** v4, 2026-12-09: no integration API; Engineering has its own products and stock ([ADR-0007](adr/0007-fully-separate-apps-own-stock.md)). v3, 2026-12-08: split into two databases for two standalone apps ([ADR-0006](adr/0006-two-standalone-apps.md)). v2 (2026-12-03) replaced the MySQL/Prisma draft.
> **Databases:** `bec_inventory` (Inventory app) and `bec_engineering` (Engineering app), each on a MongoDB replica set (single-node `rs0` locally). **ODM:** Mongoose. Each section heading says which database holds it: **[Inventory]**, **[Engineering]** or **[Both]** (each app has its own copy of the collection, with its own data). No collection is read or written by the other app, and the apps never call each other. Each app's database user can reach only its own database.
> Each block below becomes one `<feature>.model.ts`. When the code and this file disagree, fix both in the same PR.

---

## 0. Conventions (apply to every collection)

| Rule | Detail |
|---|---|
| **Notation** | `field: Type!` = required. `?` = optional. `= x` = default. `→ Ref` = ObjectId ref. `[ … ]` = embedded array (subdocuments get their own `_id`). |
| **IDs** | `_id: ObjectId`. Human numbers (`SAL-2026-000318`) are separate unique fields. |
| **`Money`** | Mongoose `Number`, **integer paisa** (৳ 12.50 → `1250`), validated `Number.isInteger`. **Never a float.** |
| **`Qty`** | `Number`, **integer milli-units** (12.5 m → `12500`; 3 pcs → `3000`). A unit with `allowDecimals:false` only accepts multiples of 1000. |
| **`Cost`** | Average and unit cost in **paisa × 100** (`Number` integer, 4-decimal precision for the moving average). |
| **`Rate`** | Percent × 100 (15% → `1500`). |
| **`BizDate`** | `String` `'YYYY-MM-DD'`, the business date in Asia/Dhaka. Sortable and range-queryable. |
| **Instants** | `Date` (UTC). |
| **Timestamps** | `{ timestamps: true }` on every schema (`createdAt`, `updatedAt`). Append-only collections still have them but are never updated. |
| **Actor** | Every document has `createdBy → User!` (omitted below). |
| **Documents vs masters** | **Documents** (sale, purchase, challan, …) are never deleted. They are voided: `status:'VOIDED'`, `void: { reason!, by → User!, at! }`, and voiding writes reversal movements and ledger entries. **Masters** (product, customer, …) have `isActive = true`. A hard delete is allowed only if nothing references the master. |
| **Caches** | Fields marked *(cache)* are written only by the owning service, inside the same transaction as their source. |
| **Lean reads** | Lists use `.lean()` and projections. Every query filtering on a field must have an index listed here. |
| **Conversion** | The API accepts and returns decimal **strings**. `@shared/units` (`toPaisa`, `fromPaisa`, `toMilli`, `fromMilli`) is the only converter. |

Shared enums (in `@shared/enums`):
```
DocStatus      ACTIVE | VOIDED
PaymentStatus  DUE | PARTIAL | PAID
PaymentMethod  CASH | BANK | BKASH | NAGAD | ROCKET | OTHER_MOBILE | CHEQUE | CREDIT_BALANCE
Role           ADMIN | MANAGER | SHOWROOM_STAFF | EMPLOYEE
```

---

## 1. Identity and system [Both]

### users
```
name: String!                               // shown in the UI, on PDFs and in the audit log
phone: String!            unique            // login id
email: String?            unique when set   // partial index: { email: { $type: 'string' } }
passwordHash: String!                       // bcryptjs cost 12
role: Role!
employee: → Employee?     unique, sparse    // Engineering only; Admin may have none
isActive: Boolean = true
mustChangePassword: Boolean = true
tokenVersion: Number = 0                    // bump → all sessions end
failedLoginCount: Number = 0
lockedUntil: Date?
lastLoginAt: Date?
createdBy: → User?
indexes: { role:1, isActive:1 }
```

### refreshTokens
```
user: → User!
tokenHash: String!        unique            // sha256
familyId: String!                           // reuse of a rotated token → revoke family
expiresAt: Date!          TTL index (expireAfterSeconds: 0)
revokedAt: Date?
ip: String?   userAgent: String?
indexes: { user:1 }, { familyId:1 }
```

### settings  (one doc per key; value validated by a zod schema per key)
```
_id: String               // Inventory: 'company' | 'vat' · Engineering: 'company' | 'vat' | 'attendance' | 'payroll'
value: Mixed!
updatedBy: → User?   updatedAt: Date
// company    { name, address, phone, email, binNo, logoFile }   // logoFile: the files _id of the logo, or null; set only by its upload (2026-12-23)
// attendance { officeStart:'09:00', officeEnd:'18:00', graceMinutes:15, weekendDays:[5], requireSelfApproval:true }   // built M5; weekendDays 0=Sunday…6=Saturday
// vat        { defaultRate:1500, allowedRates:[0,500,750,1000,1500] }
// payroll    { absenceDeduction:'PER_DAY_OF_GROSS'|'NONE' }   // built M5; default PER_DAY_OF_GROSS (owner 2026-12-21)
```

### counters  (document numbering)
```
_id: String               // 'SAL-2026', 'PUR-2026', … (document numbers, per year); 'CUS', 'SUP' (party codes, no year)
seq: Number = 0           // $inc inside the same transaction
```
Prefixes, Inventory: `SAL` sale · `MR` money receipt · `PV` payment voucher · `PUR` purchase · `GRN` goods receipt · `EXC` exchange · `RFD` refund · `DMG` damage · `SRN` supplier return · `ADJ` adjustment · `EXP` expense · `CUS`/`SUP` party codes.
Prefixes, Engineering: `JOB` customer order · `CH` challan · `INV` engineering invoice · `PO` PO issued · `BILL` bill · `EMR` money receipt · `EPV` payment voucher · `EEX` expense · `RCV` stock receipt · `EADJ` stock adjustment · `ECUS`/`ESUP`/`EMP` party and employee codes. (Different prefixes, so a printed number always shows which app it came from.)

### idempotencyKeys
```
_id: String               // Idempotency-Key header
user: → User!
route: String!   bodyHash: String!   statusCode: Number!   response: Mixed?   // null while the first request is still running
createdAt: Date           TTL 48h
```
Same key + different `bodyHash` → `409 DUPLICATE`. Only 2xx answers are kept; a failed request deletes its key so the client can retry.

### auditLogs  (append-only)
```
actor: → User?   action: String!   entity: String!   entityId: ObjectId?   // actions: @shared/enums AUDIT_ACTIONS (incl. DELETE, IMPORT)
before: Mixed?   after: Mixed?   reason: String?   ip: String?
indexes: { entity:1, entityId:1 }, { actor:1, createdAt:-1 }, { createdAt:-1 }, { action:1, ip:1, createdAt:-1 }   // last one: failed logins per IP (429)
```

### notifications  (in-app only; **no payroll kinds ever**)
```
user: → User!   kind: String!   title: String!   body: String?   link: String?   readAt: Date?
// link: a path in the same app, opened from the bell. readAt: when its user first opened it or marked all read
// Inventory kinds so far: REFUND_REQUESTED (to each active Admin) · REFUND_DECIDED (to the requester) · STOCK_DRIFT (to each active Admin)
// Engineering kinds so far: ATTENDANCE_REJECTED · LEAVE_REQUESTED (to the manager's login, else each active Admin) · LEAVE_DECIDED (to the employee) · STOCK_DRIFT (to each active Admin)
indexes: { user:1, readAt:1, createdAt:-1 }
```

### files
```
ownerType: String!  // CUSTOMER_ORDER | BILL | VENDOR_ORDER | COMPANY_LOGO | IMPORT
ownerId: ObjectId?   originalName: String!   storedName: String! unique   mimeType: String!   size: Number!
indexes: { ownerType:1, ownerId:1 }
```
*(2026-12-17, Engineering)* `storedName` is 32 random hex characters plus the extension, written to `APP_DATA_DIR/uploads`; the file is removed again if the owning record's write fails. *(2026-12-23)* A `COMPANY_LOGO` has no `ownerId`; it is the only kind Inventory keeps. A replaced logo's file stays, since the audit log names it.

### file_contents
```
_id: String!  // the file's storedName   bytes: Buffer!
```
*(2026-12-25)* Used only with `FILE_STORE=database` ([ADR-0008](adr/0008-vercel-for-the-trial.md)); otherwise the bytes are on the disk and this stays empty.

---

## 2. Catalog and stock [Both, separate data]

Each app has its own catalog and its own stock (Engineering's since 2026-12-09, [ADR-0007](adr/0007-fully-separate-apps-own-stock.md)). Differences are marked per field.

### categories / units
```
categories: { name: String! unique, isActive = true }
units:      { name: String! unique, shortName: String! unique, allowDecimals: Boolean = false, isActive = true }
```
Unique names ignore case (index collation `{ locale: 'en', strength: 2 }`). The seed adds common units (pcs, box, set, pair, roll, coil, pkt whole; m, ft, kg, L with decimals). A category or unit is deleted only when no product uses it.

### products
```
code: String!             unique            // stored upper-case
name: String!
nameLower: String!                          // for case-insensitive search
category: → Category!
unit: → Unit!
buyPrice: Money!          // reference only                 (Inventory only)
shopPrice: Money!         // retail                         (Inventory only)
wholesalePrice: Money!    // distributor                    (Inventory only)
minStock: Qty = 0
stockQty: Qty = 0         (cache) saleable,  min 0
damagedQty: Qty = 0       (cache) held damaged              (Inventory only)
avgCost: Cost = 0         (cache) moving weighted average
isActive: Boolean = true
indexes: { code:1 } unique, { nameLower:1 }, { category:1, isActive:1 }, { isActive:1, stockQty:1 }
```
Search: `{ $or: [{ code: /^q/i }, { nameLower: /q/ }] }`, with the regex escaped and limited to 20. That's fast enough for about 4,000 products.

### stockMovements  (APPEND-ONLY; written only by StockService)
```
product: → Product!
type: String!     // Inventory:   OPENING | OPENING_ADJ | PURCHASE_IN | SALE_OUT | EXCHANGE_IN | EXCHANGE_OUT |
                  //              DAMAGE_OUT | DAMAGE_RESTORE | DAMAGE_WRITE_OFF | SUPPLIER_RETURN | REPLACEMENT_IN | ADJUSTMENT | VOID_REVERSAL
                  // Engineering: OPENING | OPENING_ADJ | RECEIPT_IN | CHALLAN_OUT | ADJUSTMENT | VOID_REVERSAL
bucket: String = 'SALEABLE'    // SALEABLE | DAMAGED (Inventory only: Engineering's movements have no bucket field)
qty: Qty!                      // signed: + in, − out
unitCost: Cost!
balanceAfter: Qty!
date: BizDate!
ref: { type: String!, id: ObjectId!, no: String! }   // e.g. { type:'SALE', id, no:'SAL-2026-000318' }
note: String?
createdBy: → User?   createdAt: Date (no updatedAt: rows never change)
indexes: { product:1, createdAt:-1 }, { date:1, type:1 }, { 'ref.type':1, 'ref.id':1 }
```

### stockReceipts  [Engineering]  (goods into Engineering stock)
```
receiptNo: String! unique        // RCV-2026-000001
date: BizDate!
supplier: → Supplier?            // e.g. a supplier, or the showroom entered as a supplier
vendorOrder: → VendorOrder?      // when received against a PO issued
lines: [{ product: → Product!, qty: Qty!, unitCost: Cost!, vendorOrderLineId: ObjectId? }]
note: String?   status: DocStatus = ACTIVE   void?: { reason, by: → User, at }
createdBy: → User?   createdAt, updatedAt
indexes: { receiptNo:1 } unique, { date:-1 }, { supplier:1, date:-1 }, { vendorOrder:1 }
```
`supplier`, `vendorOrder` and `vendorOrderLineId` stay null until suppliers and PO issued are built (M4); a receipt is standalone until then. Saving writes `RECEIPT_IN` movements. Money owed goes through `bills`, not the receipt. A void is blocked if the received stock has already gone out.

### openingBalance  (single doc, `_id: 'singleton'`)
```
status: String = 'DRAFT'   // DRAFT | LOCKED
asOfDate: BizDate!
lockedAt: Date?   lockedBy: → User?
createdAt, updatedAt
```
Created as a DRAFT dated today the first time it is read.
### openingStockLines
```
product: → Product! unique   qty: Qty! (> 0)   unitCost: Cost!
createdAt, updatedAt
```
Opening balance and adjustments exist in both apps. Opening dues live on `customers.openingDue` and `suppliers.openingPayable`, and are posted to the ledger on LOCK. Changes after lock need a reason, write an audit entry (`CORRECT`, entity `OpeningBalance`), and post an `OPENING_ADJ` movement or ledger entry dated the day of the change, with `ref: { type:'OPENING_CHANGE', no:'OPENING' }`; lock posts with `ref: { type:'OPENING', no:'OPENING' }` on `asOfDate`.
- After lock `openingDue` / `openingPayable` change only through `/opening/changes`: party forms and imports refuse a new value (`409 OPENING_LOCKED`).
- A stock line's new unit cost re-values the stock on hand: `avgCost` moves by (new − old cost) × the line's quantity, spread over `stockQty` (calc `revaluedAverageCost`; nothing on hand → unchanged). Quantity differences post `OPENING_ADJ` in or out.

### stockAdjustments
```
adjNo: String! unique   date: BizDate!   reason: String!   status: DocStatus = ACTIVE
lines: [{ product: → Product!, systemQty: Qty!, countedQty: Qty!, diffQty: Qty! }]   // diffQty = counted − system, signed
createdBy: → User?   createdAt, updatedAt
indexes: { adjNo:1 } unique, { date:-1 }
```
`systemQty` is the stock on hand when the count is saved. Each non-zero `diffQty` posts one `ADJUSTMENT` movement (in or out) at the product's current `avgCost`, with the reason as its `note` and `ref: { type:'STOCK_ADJUSTMENT', no: adjNo }`; matching lines post nothing. A count is never edited or voided: a wrong count is corrected by another count.

---

## 3. Parties and ledger [Both, separate data]

### customers
```
code: String! unique   name: String!   nameLower: String!
type: String!          // Inventory: RETAIL | DISTRIBUTOR · Engineering: CORPORATE | INDIVIDUAL
phone: String?   email: String?   address: String?   binNo: String?
openingDue: Money = 0
creditLimit: Money?
balance: Money = 0     (cache) Σ ledger; >0 they owe us, <0 customer credit
isActive: Boolean = true
indexes: { code:1 } unique, { nameLower:1 }, { phone:1 } unique where phone is a string (Inventory) / { phone:1 } (Engineering), { type:1, isActive:1 }
```
Codes come from the `CUS` counter (Engineering: `ECUS`). In Inventory a phone identifies one customer (POS search, dues, imports); customers without a phone are allowed. Engineering customers are mostly companies and may share a phone. Walk-in sales have no customer. Walk-in customers can't carry dues or credit. `creditLimit` is Inventory only. A party used by both businesses is entered in each app separately.

### suppliers
```
code: String! unique   name: String!   nameLower: String!
phone?  email?  address?
isSubcontractor: Boolean = false   // Engineering only
openingPayable: Money = 0
balance: Money = 0     (cache) >0 we owe them
isActive: Boolean = true
indexes: { code:1 } unique, { nameLower:1 }, { phone:1 }
```
Codes come from the `SUP` counter (Engineering: `ESUP`). Suppliers may share a phone.

### ledgerEntries  (APPEND-ONLY; written only by LedgerService)
```
partyType: String!     // CUSTOMER | SUPPLIER
party: ObjectId!       // customer or supplier _id
date: BizDate!
kind: String!          // Inventory: OPENING | OPENING_ADJ | SALE | EXCHANGE_DIFF | CREDIT_NOTE | REFUND | PURCHASE | SUPPLIER_CREDIT |
                       //            PAYMENT_IN | PAYMENT_OUT | CREDIT_APPLIED | VOID_REVERSAL
                       // Engineering: OPENING | OPENING_ADJ | ENG_INVOICE | BILL | PAYMENT_IN | PAYMENT_OUT | VOID_REVERSAL
debit: Money = 0
credit: Money = 0
ref: { type: String!, id: ObjectId!, no: String! }
note: String?
createdBy: → User?   createdAt: Date (no updatedAt: rows never change)
indexes: { partyType:1, party:1, date:1 }, { 'ref.type':1, 'ref.id':1 }
```
Sign convention:
- **Customer** balance = Σdebit − Σcredit. Sale, engineering invoice, refund and a positive exchange difference are **debit**; payment in, credit note and a negative exchange difference are **credit**.
- **Supplier** balance = Σcredit − Σdebit. Purchase and bill are **credit**; payment out and supplier credit are **debit**.

---

## 4. Purchases [Inventory]

### purchases
```
purchaseNo: String! unique      // PUR-2026-000001
supplier: → Supplier!   supplierInvoiceNo: String?   date: BizDate!
items: [{
  _id: ObjectId                 // itemId in receipts
  product: → Product!           // once per purchase
  orderedQty: Qty! (> 0)
  receivedQty: Qty = 0          (cache) ≤ orderedQty
  unitCost: Money!   discount: Money = 0   lineTotal: Money!
  landedUnitCost: Cost!         // header discount + other charges allocated; VAT excluded
}]
subtotal: Money!   discount: Money = 0   vatAmount: Money = 0   otherCharges: Money = 0   total: Money!
paidAmount: Money = 0           (cache)
paymentStatus: PaymentStatus    (cache)
receiveStatus: String           (cache) PENDING | PARTIAL | RECEIVED
note: String?   status: DocStatus = ACTIVE   void?: { reason!, by → User!, at! }
createdBy: → User?   createdAt, updatedAt
indexes: { purchaseNo:1 } unique, { supplier:1, date:-1 }, { date:-1 }, { receiveStatus:1 }, { paymentStatus:1 }
```
Saving posts a `PURCHASE` ledger credit for the total and, when received now, `PURCHASE_IN` movements at `landedUnitCost`, both with `ref: { type:'PURCHASE' }`. An amount paid now is a `payments` row (`PV-…`, direction OUT, allocated to the purchase) with a `PAYMENT_OUT` ledger debit, `ref: { type:'PAYMENT' }`. Voiding reverses the stock (purchase and its receipts) and the `PURCHASE` credit; payments are not voided, so what was paid becomes a supplier advance (owner's choice, 2026-12-10). Blocked when stock it brought in has already gone out.

### goodsReceipts  (pending products received in parts)
```
receiptNo: String! unique   purchase: → Purchase!   date: BizDate!   // GRN-2026-000001; date ≥ the purchase's
lines: [{ itemId: ObjectId!, product: → Product!, qty: Qty! }]
status: DocStatus = ACTIVE      // VOIDED with its purchase
createdBy: → User?   createdAt, updatedAt
indexes: { receiptNo:1 } unique, { purchase:1 }
```
Each receipt adds `PURCHASE_IN` movements at the item's `landedUnitCost`, `ref: { type:'GOODS_RECEIPT' }`, and moves the items' `receivedQty` with a conditional update (never past `orderedQty`).

---

## 5. Sales, exchange, refund [Inventory]

### sales
```
saleNo: String! unique
date: BizDate!
customer: → Customer?            // null = walk-in
walkIn: { name?: String, phone?: String }
priceTier: String!               // SHOP | WHOLESALE
items: [{
  product: → Product!   qty: Qty!
  listPrice: Money!              // tier price at time of sale
  unitPrice: Money!              // charged
  priceOverridden: Boolean = false
  discount: Money = 0   lineTotal: Money!
  unitCost: Cost!                // avgCost snapshot (COGS)
  returnedQty: Qty = 0           (cache)
}]
subtotal: Money!   discount: Money = 0   vatRate: Rate = 0   vatAmount: Money = 0
extraCharges: Money = 0   total: Money!   costTotal: Money!
paidAmount: Money = 0            (cache)
paymentStatus: PaymentStatus     (cache)
note: String?   status: DocStatus = ACTIVE   void?: {…}
indexes: { date:-1, status:1 }, { customer:1, date:-1 }, { paymentStatus:1 }, { createdBy:1, date:-1 }, { 'items.product':1 }
```
A sale writes `SALE_OUT` movements (`ref: { type:'SALE' }`) at the product's `avgCost`, which is also kept as `items.unitCost`; `costTotal = Σ qty × unitCost`. Each payment taken with it is a `payments` doc (`direction: IN`, `MR-…`, allocated to the sale; `party` null for a walk-in). Voiding reverses the movements and ledger entries and voids those payments.

### exchanges  (always against an earlier sale)
```
exchangeNo: String! unique   sale: → Sale!   customer: → Customer?   date: BizDate!
walkIn: { name?: String, phone?: String }      // copied from the sale when it had no customer
returnLines: [{ saleItemId: ObjectId!, product: → Product!, qty: Qty!,
                amount: Money!                 // the returned qty's net paid share (trd.md §5.3)
                unitCost: Cost!                // the sale line's unitCost: what it comes back in at
                condition: String!             // GOOD → saleable stock | FAULTY → damaged stock + damage record
                damageType: String?            // FAULTY only (damages.type)
                damage: → Damage? }]           // the held damage record made for a FAULTY line
issueLines:  [{ product: → Product!, qty: Qty!, unitPrice: Money!, amount: Money!, unitCost: Cost! }]
returnTotal: Money!   issueSubtotal: Money!   vatRate: Rate!   // the original sale's rate
issueVat: Money!   issueTotal: Money!
difference: Money!    // signed: issueTotal − returnTotal (above 0 the customer pays, below 0 it is owed to them)
settlement: String!   // EVEN | CUSTOMER_PAYS | CUSTOMER_CREDIT | REFUND_REQUESTED (must match the sign of difference)
paidAmount: Money = 0            (cache; of a positive difference)
paymentStatus: PaymentStatus     (cache; PAID unless a positive difference is still owed)
reason: String?   status: DocStatus = ACTIVE   void?: {…}   createdBy: → User?
indexes: { exchangeNo:1 } unique, { sale:1 }, { customer:1, date:-1 }, { date:-1 }
```
Saving increments the sale lines' `returnedQty` (conditionally, so two exchanges can't over-return), writes `EXCHANGE_IN` movements for returns and `EXCHANGE_OUT` movements for issues (`ref: { type:'EXCHANGE' }`), an `EXCHANGE_DIFF` ledger entry when there is a customer, `MR-…` payments allocated to `EXCHANGE` for money paid now, and a refund for `REFUND_REQUESTED`. A walk-in owed money becomes a customer first (a known phone reuses that customer). Voiding reverses all of it.

### refunds  (cash back needs Admin approval)
```
refundNo: String! unique   customer: → Customer!   exchange: → Exchange?   // null: refunding credit already held
amount: Money! (> 0)   reason: String!
status: String = 'REQUESTED'      // REQUESTED | APPROVED | REJECTED
requestedBy: → User!   decidedBy: → User?   decidedAt: Date?   decisionNote: String?
payment: → Payment?               // the refund voucher (PV-…, direction OUT, partyType CUSTOMER, allocated to REFUND) made on approval
indexes: { refundNo:1 } unique, { status:1, createdAt:-1 }, { customer:1, status:1 }, { exchange:1 }
```
Also `createdAt, updatedAt`. A `REQUESTED` or `APPROVED` refund holds that much of the customer's credit; a rejected one frees it. Approval posts a `REFUND` ledger debit (ref `REFUND`). The refund voucher is never voided.

---

## 6. Payments [Both, separate data]

### payments
```
paymentNo: String! unique         // Inventory MR-… / PV-… · Engineering EMR-… / EPV-…
direction: String!                // IN | OUT
partyType: String!                // CUSTOMER | SUPPLIER
party: ObjectId?                  // null only for walk-in sale payments
date: BizDate!   method: PaymentMethod!   amount: Money!   reference: String?   note: String?
allocations: [{
  docType: String!                // Inventory: SALE | EXCHANGE | PURCHASE | REFUND | OPENING · Engineering: ENG_INVOICE | BILL | OPENING
  docId: ObjectId!                // OPENING: the party itself (its opening due / payable)
  amount: Money!
}]
status: DocStatus = ACTIVE   void?: {…}
indexes: { partyType:1, party:1, date:-1 }, { date:-1, direction:1 }, { 'allocations.docType':1, 'allocations.docId':1 }
```
Also `createdBy: → User?`, `createdAt, updatedAt`; indexes add `{ paymentNo:1 } unique`. Purchases create `PV-…` rows for the amount paid now; supplier payments (M1) create the rest. Sales create `MR-…` rows for what is paid at the till; customer payments (M2) create the rest, and the unallocated remainder is customer credit. Exchanges create `MR-…` rows allocated to `EXCHANGE` for money paid now; an approved refund creates a `PV-…` row with `partyType: CUSTOMER` allocated to `REFUND`. **Engineering** (M4): `EMR-…` from customers allocated to `ENG_INVOICE`/`OPENING`, `EPV-…` to suppliers allocated to `BILL`/`OPENING`; `party` is always set; the same advance and credit rules apply, with bills and engineering invoices in place of purchases and sales (customer credit = Σ money received − Σ allocated to `OPENING` − Σ `paidAmount` of active engineering invoices). A job is Paid when it is fully invoiced and every active invoice of it has `paidAmount = total`; a payment or its void re-derives that.
Rules:
- Σ allocations ≤ amount, and the unallocated remainder becomes an advance or credit on the party.
- Per document, Σ allocations ≤ total. For `OPENING`, Σ allocations ≤ the party's opening due/payable, and only after the opening balance is locked (owner's choice, 2026-12-12). A locked opening payable can't be changed to less than what is allocated to it.
- **Money paid** (any method but `CREDIT_BALANCE`) posts a `PAYMENT_OUT` (supplier) ledger debit, `ref: { type:'PAYMENT' }`.
- **`CREDIT_BALANCE` uses an advance**: the payment is fully allocated and posts **no** ledger entry, because the balance already counts the money (owner's choice, 2026-12-12). Supplier advance = Σ money paid (active, not `CREDIT_BALANCE`) − Σ allocated to `OPENING` − Σ `paidAmount` of active purchases; it never goes below 0. Payments allocated to a voided purchase stay, so they count as advance.
- **Voiding** a payment lowers each allocated document's `paidAmount` and reverses its ledger entry. Blocked when the advance it left has already been used by a `CREDIT_BALANCE` payment.
- A walk-in payment must fully settle its sale.

---

## 7. Damage and supplier returns [Inventory]

### damages
```
damageNo: String! unique   date: BizDate!   product: → Product!   qty: Qty!
type: String!          // BROKEN | DEFECTIVE | EXPIRED | LOST | OTHER
reason: String!
source: String!        // STOCK | EXCHANGE
exchange: → Exchange?   supplier: → Supplier?   unitCost: Cost!
returnedQty: Qty = 0   (cache)
state: String = 'HELD' // HELD | RETURNED_TO_SUPPLIER | WRITTEN_OFF | RESTORED
decision: { by: → User!, at: Date!, note: String? }?   // the Admin write-off or restore
status: DocStatus = ACTIVE   void?: {…}
indexes: { date:-1 }, { product:1 }, { state:1 }
```
Also `createdBy: → User?`, `createdAt, updatedAt`; indexes add `{ damageNo:1 } unique`. Reporting writes two `DAMAGE_OUT` movements (SALEABLE −qty, DAMAGED +qty) at the average cost, kept as `unitCost`. Write-off (`DAMAGE_WRITE_OFF`, DAMAGED −held) and restore (`DAMAGE_RESTORE`, DAMAGED −held, SALEABLE +held at `unitCost`) act on all still held (`qty − returnedQty`) once (owner's choice 2026-12-13). Movement refs are `{ type:'DAMAGE', no: damageNo }`.

### supplierReturns
```
returnNo: String! unique   supplier: → Supplier!   date: BizDate!
lines: [{ damage: → Damage!, product: → Product!, qty: Qty!, unitCost: Cost!,
          resolution: String! /* REPLACE | CREDIT */, creditAmount: Money = 0, replacedQty: Qty = 0,
          creditedQty: Qty = 0 /* REPLACE qty switched to credit */ }]
creditAmount: Money = 0          // posted as SUPPLIER_CREDIT
state: String = 'SENT'           // SENT | PARTLY_SETTLED | SETTLED
settlements: [{ kind: String! /* REPLACEMENT | CREDIT */, date: BizDate!, lines: [{ damage: → Damage!, qty: Qty!, amount: Money = 0 }],
                note: String?, by: → User?, at: Date! }]
note: String?   status: DocStatus = ACTIVE   void?: {…}
indexes: { supplier:1, date:-1 }, { date:-1 }
```
Also `createdBy: → User?`, `createdAt, updatedAt`; indexes add `{ returnNo:1 } unique`. Saving writes a `SUPPLIER_RETURN` movement (DAMAGED −qty at the damage record's `unitCost`) per line and raises the record's `returnedQty` (returned in full → `RETURNED_TO_SUPPLIER`). CREDIT lines are credited at once at qty × `unitCost`; a REPLACE line's open qty (`qty − replacedQty − creditedQty`) is settled by `REPLACEMENT_IN` (SALEABLE +qty at `unitCost`) or switched to credit (owner's choice 2026-12-15). Credit posts `SUPPLIER_CREDIT` ledger debits. Movement and ledger refs are `{ type:'SUPPLIER_RETURN', no: returnNo }`. Admin voids only before any replacement arrives: the movements and ledger entries are reversed and `returnedQty` lowered (records back to `HELD`).

---

## 8. Expenses [Both, separate data]
```
expenseCategories: { name: String! unique, isSystem: Boolean = false }   // Engineering: 'Salary' is system (payroll posts to it); Inventory: 'Salary' is an ordinary category for hand entries
expenses: { expenseNo: String! unique, date: BizDate!, category: → ExpenseCategory!, amount: Money!,
            method: PaymentMethod!, note: String?, payrollRun: → PayrollRun? unique sparse,   // payrollRun: Engineering only
            status: DocStatus = ACTIVE }
indexes (expenses): { date:-1, category:1 }
```
*(2026-12-21)* Engineering's two collections were built early, in M5, so payroll can post its Salary expense (owner). Only payroll writes them for now; the page and hand entries come in M6. `expenses` also has `createdBy → User?` and timestamps, with `{ expenseNo:1 } unique` and `{ payrollRun:1 }` unique when set. Numbers are `EEX-YYYY-NNNNNN` *(2026-12-23; the ones issued before then as `EXP-…` stay)*. The seed inserts the system `Salary` category once.

*(2026-12-21, M6)* Engineering: `expenseCategories` also has `isActive: Boolean = true` (switched off, never deleted; the seed fills it in on older rows). `expenses` also has `void: { reason, by → User, at }?`, set when voided.

*(2026-12-22, M6)* Inventory: the same two collections, without `payrollRun`: `expenseCategories { name unique, isSystem = false, isActive = true }` and `expenses { expenseNo unique, date, category, amount, method, note, status, void?, createdBy }` with timestamps and `{ date:-1, category:1 }`. Numbers are `EXP-YYYY-NNNNNN`. No category is a system one. The seed inserts **Rent, Utilities, Transport, Salary, Others** once, only into an empty collection, so a rename or switch-off is never undone (owner).

---

## 9. Engineering firm [Engineering]

### customerOrders  ("PO received", or a direct job)
```
orderNo: String! unique              // JOB-2026-000001
kind: String!                        // PO | DIRECT
customerPoNo: String?                // required when kind = PO
poDate: BizDate?
customer: → Customer!
title: String!   siteAddress: String?   deliveryDate: BizDate?
lines: [{
  lineType: String!                  // GOODS | SERVICE
  product: → Product?                // GOODS: Engineering's own product
  productCode: String?   productName: String?   // GOODS: snapshot taken when the line is added
  description: String!   unitLabel: String!
  qty: Qty!   rate: Money!   amount: Money!
  deliveredQty: Qty = 0    (cache, GOODS; counts non-voided challans)
  invoicedQty: Qty = 0     (cache)
}]
subtotal: Money!
state: String = 'RECEIVED'  (cache) RECEIVED | PARTLY_DELIVERED | DELIVERED | INVOICED | PAID
attachments: [→ File]
note: String?   status: DocStatus = ACTIVE
indexes: { customer:1, customerPoNo:1 } unique partial (kind = PO), { state:1 }, { customer:1, createdAt:-1 }
```
*(2026-12-17)* The `JOB-` year is the year the order is recorded (an order has no date of its own). `state` is derived from the lines (`order-state.ts`): every line fully invoiced → INVOICED (PAID once settled); every GOODS line delivered → DELIVERED; any delivered → PARTLY_DELIVERED. An order can be edited only while no line has anything delivered or invoiced; after that only `note`. At most 10 attachments.

### challans
```
challanNo: String! unique   order: → CustomerOrder!   customer: → Customer!   date: BizDate!
deliveryAddress?  receivedByName?  vehicleNo?
lines: [{ orderLineId: ObjectId!, product: → Product!, productCode: String!, productName: String!,
          qty: Qty!, unitCost: Cost! }]        // unitCost = product avgCost at save
invoice: → EngInvoice?     // set once invoiced
status: DocStatus = ACTIVE   void?: { reason!, by → User!, at! }
indexes: { order:1 }, { customer:1, date:-1 }, { invoice:1 }
```
Saving writes `CHALLAN_OUT` movements in the same transaction (Engineering's `StockService`); voiding writes `VOID_REVERSAL`. *(2026-12-17)* The same transaction reads and writes the order's `lines.deliveredQty` and `state`, so two challans on one order can't both pass the remaining-quantity check. A line's description and unit are read from its order line (they can't change once delivered). *(2026-12-09: the pending-stock states and retry fields were removed with the integration API.)*

### engInvoices
```
invoiceNo: String! unique   order: → CustomerOrder!   customer: → Customer!
date: BizDate!   dueDate: BizDate?
challans: [→ Challan]
lines: [{ lineType: String!, orderLineId: ObjectId?, challanId: ObjectId?,
          description: String!, unitLabel: String!, qty: Qty!, rate: Money!, amount: Money! }]
subtotal: Money!   discount: Money = 0   vatRate: Rate!   vatAmount: Money!   total: Money!
paidAmount: Money = 0   paymentStatus: PaymentStatus   (cache)
status: DocStatus = ACTIVE
indexes: { customer:1, date:-1 }, { order:1 }, { paymentStatus:1 }
```
*(2026-12-17)* Also `invoiceNo` unique, `note: String?`, `void?: { reason!, by → User!, at! }`. A GOODS line is one challan line (`orderLineId` and `challanId` set) at the order line's `rate`; a SERVICE line has `orderLineId` when it bills an order service line, else it is an extra service. Line `amount` = qty × rate; `subtotal` = Σ amount; VAT on `subtotal − discount`. Saving sets each challan's `invoice`; voiding clears it.

### vendorOrders  ("PO issued" to a supplier or subcontractor)
```
poNo: String! unique   supplier: → Supplier!   order: → CustomerOrder?   // related job
date: BizDate!   expectedDate: BizDate?
lines: [{ lineType: String!, product: → Product?,   // optional: an Engineering product, received through stockReceipts
          description: String!, unitLabel: String!,
          qty: Qty!, rate: Money!, amount: Money!, billedQty: Qty = 0, receivedQty: Qty = 0 /* (cache) */ }]
subtotal: Money!   vatAmount: Money = 0   total: Money!   terms: String?
state: String = 'DRAFT'   // DRAFT | ISSUED | PARTLY_BILLED | BILLED | CANCELLED
indexes: { supplier:1, date:-1 }, { state:1 }
```
*(2026-12-17)* Also `issuedAt: Date?`, `cancel?: { reason!, by → User!, at! }`, `createdBy → User?`; indexes `poNo` unique, `{ order:1 }`. Editable only as a DRAFT. The ISSUED / PARTLY_BILLED / BILLED state follows the lines' `billedQty` (bills keep it); `receivedQty` (stock receipts keep it) does not move the state. Cancelling needs nothing billed or received. A GOODS line without a product is site material that never enters stock.

### bills  (supplier bills we must pay)
```
billNo: String! unique   supplierBillNo: String?   supplier: → Supplier!
vendorOrder: → VendorOrder?   order: → CustomerOrder?
date: BizDate!   dueDate: BizDate?
lines: [{ vendorOrderLineId: ObjectId?, description: String!, qty: Qty!, rate: Money!, amount: Money! }]
subtotal: Money!   vatAmount: Money = 0   total: Money!
paidAmount: Money = 0   paymentStatus: PaymentStatus   (cache)
attachments: [→ File]   status: DocStatus = ACTIVE
indexes: { supplier:1, date:-1 }, { paymentStatus:1 }
```
*(2026-12-17)* Also `billNo` unique, `void?: { reason!, by → User!, at! }`, `createdBy → User?`; indexes `{ vendorOrder:1 }`, `{ order:1 }`. A line with `vendorOrderLineId` counts toward that PO line's `billedQty` (never above its qty); `total` = subtotal + `vatAmount`, posted as a `BILL` credit to the supplier. Voiding reverses both.

### assets  (no purchase date, price or supplier, by client decision)
```
tagNo: String! unique   name: String!   nameLower: String!
type: String!            // MACHINE | TOOL | VEHICLE | COMPUTER | OTHER
serialNo: String?
status: String = 'IN_STORE'  // IN_USE | IN_STORE | IN_REPAIR | SOLD | LOST
holder: → Employee?          // non-null ⇔ status = IN_USE
heldSince: BizDate?
history: [{ employee: → Employee!, from: BizDate!, to: BizDate?, note: String? }]   // full holder history
notes: String?
createdBy: → User?
indexes: { type:1, status:1 }, { holder:1 }, { nameLower:1 }
```
*(2026-12-17)* The field is `status` (was written `state` here), matching the API's `?status` and `toStatus`. `tagNo` is stored upper-case. Assign works only from IN_STORE (IN_USE → 409 `DUPLICATE` "Return it first"; IN_REPAIR / SOLD / LOST → 422) and only to an active employee; its date is ≤ today and not before the last return. Return works only from IN_USE, dated from `heldSince` to today, and closes the open `history` entry. Status is set by hand (IN_STORE / IN_REPAIR / SOLD / LOST) only while nobody holds it. Assign and return are conditional updates, so two Admins can't both win.

---

## 10. HR [Engineering]

### employees
```
code: String! unique   name: String!   phone: String!   email: String?
designation: String!
workUnit: String!        // OFFICE | SHOWROOM | ENGINEERING
manager: → Employee?     // team = employees whose manager is me
employmentType: String!  // PERMANENT | PROBATION | CONTRACT
gender: String!          // MALE | FEMALE | OTHER
joinDate: BizDate!   exitDate: BizDate?
isActive: Boolean = true
selfCheckInAllowed: Boolean = true    // permission-based self attendance
deviceUserId: String?    unique sparse   // machine PIN (later)
indexes: { manager:1, isActive:1 }, { workUnit:1, isActive:1 }
```
*(2026-12-17)* Built in M4 so assets can be given to someone (plan.md). Also `nameLower: String!` (index `{ nameLower:1 }`) and `createdBy → User?`. `code` is `EMP-000001` from the counters. `deviceUserId` uniqueness is a partial index on string values (so many employees can have none). A manager must be active, not the employee, and not someone who reports to them (no loops).

### holidays
```
date: BizDate! unique   name: String!
```
*(2026-12-17)* Built in M5 with `createdBy → User?` and timestamps. A holiday has no stock or money effect, so Admin may delete one (audited).

### attendance  (one doc per employee per day)
```
employee: → Employee!   date: BizDate!
checkInAt: Date?   checkOutAt: Date?
status: String!     // PRESENT | LATE | ABSENT | ON_LEAVE | HOLIDAY | WEEKEND
source: String!     // SELF | MACHINE | ADMIN | SYSTEM
approval: String = 'NOT_REQUIRED'   // PENDING | APPROVED | REJECTED | NOT_REQUIRED
approvedBy: → User?   approvedAt: Date?   approvalNote: String?
lateMinutes: Number = 0   workedMinutes: Number?
missingCheckOut: Boolean = false
leaveRequest: → LeaveRequest?
checkInIp: String?   checkOutIp: String?
corrections: [{ by: → User!, at: Date!, before: Mixed!, after: Mixed!, reason: String! }]
indexes: { employee:1, date:1 } unique, { date:1, status:1 }, { approval:1, date:1 }
```

*(2026-12-19)* Built in M5. Self check-in and check-out set the day directly (one IN and one OUT punch per day are also saved). A rejected self check-in keeps its times with `status: ABSENT`. `attendance:close-day` upserts Absent / Weekend / Holiday (`source: SYSTEM`) for every active employee on the books that day and sets `missingCheckOut`. `corrections[].before/after` hold `{ checkInAt, checkOutAt, status }`.

### attendancePunches  (raw punches; the day doc is derived from these)
```
employee: → Employee!   at: Date!   kind: String  // IN | OUT | UNKNOWN
source: String!   device: → AttendanceDevice?   ip: String?   raw: Mixed?
indexes: { employee:1, at:1, source:1 } unique, { at:1 }
```

### attendanceDevices  (later)
```
serialNo: String! unique   name: String!   isActive: Boolean = true   lastSeenAt: Date?
```

*(2026-12-19)* Leave built in M5. Seeded once (insert only, Admin's edits kept): Casual 10 pro-rated · Sick 14 pro-rated, back-dating · Earned 1 day per 18 days worked (Present or Late), whole days, holidays count, 12 months' service, carries 100% up to 60 · Maternity 112 upfront, women, 6 months' service, holidays count, whole days · Unpaid, no limit. `PRO_RATED` = quota × months employed in the year (join month counts) ÷ 12, down to the half day. `leaveBalances.accrued` is computed on read; `used` and `carriedIn` are stored. `leaveRequests` also has `createdBy → User?` and timestamps.

### leaveTypes  (seeded per the Bangladesh Labour Act; rules ported from HRMS)
```
code: String! unique     // CASUAL | SICK | EARNED | MATERNITY | UNPAID
name: String! unique
isPaid: Boolean = true
annualQuota: Number!     // casual 10, sick 14, maternity 112
carryForwardPct: Number = 0
maxConsecutive: Number?
allowsBackdating: Boolean = false     // sick: true
allowsHalfDay: Boolean = true
countsHolidays: Boolean = false       // earned: true
accrualBasis: String = 'PRO_RATED'    // UPFRONT | PRO_RATED | EARNED_BY_DAYS_WORKED
minServiceMonths: Number = 0
maxAccrual: Number?
genderRestriction: String?            // maternity: FEMALE
isActive: Boolean = true
```

### leaveBalances
```
employee: → Employee!   leaveType: → LeaveType!   year: Number!
accrued: Number = 0   carriedIn: Number = 0   used: Number = 0      // days, step 0.5
indexes: { employee:1, leaveType:1, year:1 } unique
```

### leaveRequests
```
employee: → Employee!   leaveType: → LeaveType!
startDate: BizDate!   endDate: BizDate!
startSession: String = 'FIRST_HALF'   endSession: String = 'SECOND_HALF'
chargedDays: Number!
reason: String?
status: String = 'PENDING'   // PENDING | APPROVED | REJECTED | CANCELLED
decidedBy: → User?   decidedAt: Date?   decisionNote: String?   // required on REJECT
indexes: { employee:1, startDate:1 }, { status:1, startDate:1 }
```

---

## 11. Payroll (Admin only) [Engineering]

### salaryStructures
```
employee: → Employee! unique   basic: Money!   effectiveFrom: BizDate!
components: [{ kind: String! /* ALLOWANCE | DEDUCTION */, name: String!, amount: Money! }]
```

### payrollRuns
```
month: String! unique        // '2026-12'
state: String = 'DRAFT'      // DRAFT | APPROVED | PAID
workingDays: Number!
lines: [{
  employee: → Employee!
  basic: Money!   allowancesTotal: Money!   deductionsTotal: Money!
  presentDays: Number!   absentDays: Number!   paidLeaveDays: Number!   unpaidLeaveDays: Number!   lateDays: Number!
  absenceDeduction: Money = 0
  adjustment: Money = 0   adjustmentNote: String?
  gross: Money!   net: Money!
  components: [{ kind, name, amount }]       // snapshot at run time
}]
totalNet: Money!
approvedBy: → User?   approvedAt: Date?   paidBy: → User?   paidAt: Date?
expense: → Expense?
```
Lines are editable only while the run is DRAFT. Marking a run PAID creates one Salary expense.

*(2026-12-21)* Built in M5. `salaryStructures` also has `updatedBy → User?` and timestamps. `payrollRuns` also has `daysInMonth: Number!`, `createdBy → User?`, `paidDate: BizDate?`, `paidMethod: PaymentMethod?` (not `CREDIT_BALANCE`) and timestamps; each line also has `employedDays: Number!`. Amounts on lines are already pro-rated.

---

## 12. Integrity rules (enforced in services and covered by tests)

1. In each app, `products.stockQty == Σ stockMovements.qty` (SALEABLE) and, in Inventory, `damagedQty == Σ` (DAMAGED); all are ≥ 0. Each app's nightly `stock:integrity` job checks this.
2. **Stock out** is the conditional `findOneAndUpdate({ _id, stockQty:{ $gte:qty } }, { $inc:{ stockQty:-qty } })` inside the transaction. If it returns `null`, the transaction aborts with `INSUFFICIENT_STOCK`. Products are processed in `_id` order.
3. Per document, Σ payment allocations ≤ total. `paidAmount` and `paymentStatus` are updated in the same transaction.
4. Exchange return qty ≤ sold qty − `returnedQty`.
5. Challan qty ≤ ordered qty − `deliveredQty`.
6. An asset has at most one open history entry, and `holder` matches it.
7. Attendance has one doc per employee per day. A self punch is accepted only for today (Asia/Dhaka) and uses server time.
8. Leave requests that are not rejected or cancelled cannot overlap.
9. There is one payroll run per month, and its lines are immutable after APPROVED.
10. Every money document and its void post matching `ledgerEntries`, and `party.balance` equals Σ ledger (per app).
11. *(withdrawn 2026-12-09: `stockIssues` was removed with the integration API)*
12. **[Engineering]** A challan's `CHALLAN_OUT` movements match its lines; a voided challan has matching `VOID_REVERSAL` movements and is not on an active invoice. A stock receipt's `RECEIPT_IN` movements match its lines.
