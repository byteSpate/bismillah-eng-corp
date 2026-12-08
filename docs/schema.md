# Database Schema (MongoDB + Mongoose)

> **Status:** v3, 2026-12-08: split into two databases for two standalone apps ([ADR-0006](adr/0006-two-standalone-apps.md)). v2 (2026-12-03) replaced the MySQL/Prisma draft.
> **Databases:** `bec_inventory` (Inventory app) and `bec_engineering` (Engineering app), each on a MongoDB replica set (single-node `rs0` locally). **ODM:** Mongoose. Each section heading says which database holds it: **[Inventory]**, **[Engineering]** or **[Both]** (each app has its own copy of the collection, with its own data). No collection is read or written by the other app; Engineering reaches products and stock only through Inventory's integration API.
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
phone: String!            unique            // login id
email: String?            unique, sparse
passwordHash: String!                       // bcryptjs cost 12
role: Role!
employee: → Employee?     unique, sparse    // Engineering only; Admin may have none
isActive: Boolean = true
mustChangePassword: Boolean = true
tokenVersion: Number = 0                    // bump → all sessions end
failedLoginCount: Number = 0
lockedUntil: Date?
lastLoginAt: Date?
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
// company    { name, address, phone, email, binNo, logoFile }
// attendance { officeStart:'09:00', officeEnd:'18:00', graceMinutes:15, weekendDays:[5], requireSelfApproval:true }
// vat        { defaultRate:1500, allowedRates:[0,500,750,1000,1500] }
// payroll    { absenceDeduction:'PER_DAY_OF_GROSS'|'NONE' }
```

### counters  (document numbering)
```
_id: String               // 'SAL-2026', 'PUR-2026', …
seq: Number = 0           // $inc inside the same transaction
```
Prefixes, Inventory: `SAL` sale · `MR` money receipt · `PV` payment voucher · `PUR` purchase · `GRN` goods receipt · `EXC` exchange · `RFD` refund · `DMG` damage · `SRN` supplier return · `ADJ` adjustment · `EXP` expense · `CUS`/`SUP` party codes.
Prefixes, Engineering: `JOB` customer order · `CH` challan · `INV` engineering invoice · `PO` PO issued · `BILL` bill · `EMR` money receipt · `EPV` payment voucher · `EEX` expense · `ECUS`/`ESUP`/`EMP` party and employee codes. (Different prefixes, so a printed number always shows which app it came from.)

### idempotencyKeys
```
_id: String               // Idempotency-Key header
user: → User?   serviceKey: → ServiceKey?     // exactly one is set
route: String!   bodyHash: String!   statusCode: Number!   response: Mixed!
createdAt: Date           TTL 48h
```
Same key + different `bodyHash` → `409 DUPLICATE`. Integration stock issues keep their own permanent record in `stockIssues` (§2), not only this 48 h cache.

### serviceKeys  [Inventory]  (keys other apps use for the integration API)
```
name: String!                    // 'Engineering'
keyHash: String! unique          // sha256 of the key; the key itself is shown once
permissions: [String]!           // integration.products.read | integration.stock.issue
lastUsedAt: Date?   revokedAt: Date?
indexes: { revokedAt:1 }
```

### auditLogs  (append-only)
```
actor: → User?   action: String!   entity: String!   entityId: ObjectId?
before: Mixed?   after: Mixed?   reason: String?   ip: String?
indexes: { entity:1, entityId:1 }, { actor:1, createdAt:-1 }, { createdAt:-1 }
```

### notifications  (in-app only; **no payroll kinds ever**)
```
user: → User!   kind: String!   title: String!   body: String?   link: String?   readAt: Date?
indexes: { user:1, readAt:1, createdAt:-1 }
```

### files
```
ownerType: String!  // CUSTOMER_ORDER | BILL | VENDOR_ORDER | COMPANY_LOGO | IMPORT
ownerId: ObjectId?   originalName: String!   storedName: String! unique   mimeType: String!   size: Number!
indexes: { ownerType:1, ownerId:1 }
```

---

## 2. Catalog and stock [Inventory]

### categories / units
```
categories: { name: String! unique, isActive = true }
units:      { name: String! unique, shortName: String! unique, allowDecimals: Boolean = false, isActive = true }
```

### products
```
code: String!             unique
name: String!
nameLower: String!                          // for case-insensitive search
category: → Category!
unit: → Unit!
buyPrice: Money!          // reference only
shopPrice: Money!         // retail
wholesalePrice: Money!    // distributor
minStock: Qty = 0
stockQty: Qty = 0         (cache) saleable,  min 0
damagedQty: Qty = 0       (cache) held damaged
avgCost: Cost = 0         (cache) moving weighted average
isActive: Boolean = true
indexes: { code:1 } unique, { nameLower:1 }, { category:1, isActive:1 }, { isActive:1, stockQty:1 }
```
Search: `{ $or: [{ code: /^q/i }, { nameLower: /q/ }] }`, with the regex escaped and limited to 20. That's fast enough for about 4,000 products.

### stockMovements  (APPEND-ONLY; written only by StockService)
```
product: → Product!
type: String!     // OPENING | OPENING_ADJ | PURCHASE_IN | SALE_OUT | EXCHANGE_IN | EXCHANGE_OUT |
                  // DAMAGE_OUT | DAMAGE_RESTORE | SUPPLIER_RETURN | REPLACEMENT_IN | CHALLAN_OUT | CHALLAN_REVERSAL |
                  // ADJUSTMENT | VOID_REVERSAL
                  // CHALLAN_OUT / CHALLAN_REVERSAL come only from the integration API (ref.type = 'STOCK_ISSUE')
bucket: String = 'SALEABLE'    // SALEABLE | DAMAGED
qty: Qty!                      // signed: + in, − out
unitCost: Cost!
balanceAfter: Qty!
date: BizDate!
ref: { type: String!, id: ObjectId!, no: String! }   // e.g. { type:'SALE', id, no:'SAL-2026-000318' }
note: String?
indexes: { product:1, createdAt:-1 }, { date:1, type:1 }, { 'ref.type':1, 'ref.id':1 }
```

### stockIssues  (stock taken by another app through the integration API; never deleted)
```
idempotencyKey: String! unique   // the caller's key (Engineering: challan _id)
serviceKey: → ServiceKey!
source: String!                  // ENGINEERING_CHALLAN
sourceRef: String!               // e.g. CH-2026-000012
sourceId: String!
date: BizDate!
bodyHash: String!
lines: [{ product: → Product!, qty: Qty!, unitCost: Cost! }]
status: String!                  // ISSUED | REVERSED | BLOCKED (reverse arrived before any issue; a later issue → ALREADY_REVERSED)
reversedAt: Date?   reverseReason: String?
indexes: { sourceRef:1 }, { date:-1 }, { status:1 }
```
Feeds the "Transfers to Engineering" report. Issue and reversal write `CHALLAN_OUT` / `CHALLAN_REVERSAL` movements in the same transaction.

### openingBalance  (single doc, `_id: 'singleton'`)
```
status: String = 'DRAFT'   // DRAFT | LOCKED
asOfDate: BizDate!
lockedAt: Date?   lockedBy: → User?
```
### openingStockLines
```
product: → Product! unique   qty: Qty!   unitCost: Cost!
```
Opening dues live on `customers.openingDue` and `suppliers.openingPayable`, and are posted to the ledger on LOCK. Changes after lock need a reason, write an audit entry, and post an `OPENING_ADJ` movement or ledger entry.

### stockAdjustments
```
adjNo: String! unique   date: BizDate!   reason: String!   status: DocStatus = ACTIVE
lines: [{ product: → Product!, systemQty: Qty!, countedQty: Qty!, diffQty: Qty! }]
indexes: { date:-1 }
```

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
indexes: { nameLower:1 }, { phone:1 }, { type:1, isActive:1 }
```
Walk-in sales have no customer. Walk-in customers can't carry dues or credit. `creditLimit` is Inventory only. A party used by both businesses is entered in each app separately.

### suppliers
```
code: String! unique   name: String!   nameLower: String!
phone?  email?  address?
isSubcontractor: Boolean = false
openingPayable: Money = 0
balance: Money = 0     (cache) >0 we owe them
isActive: Boolean = true
indexes: { nameLower:1 }
```

### ledgerEntries  (APPEND-ONLY; written only by LedgerService)
```
partyType: String!     // CUSTOMER | SUPPLIER
party: ObjectId!       // customer or supplier _id
date: BizDate!
kind: String!          // Inventory: OPENING | SALE | EXCHANGE_DIFF | CREDIT_NOTE | REFUND | PURCHASE | SUPPLIER_CREDIT |
                       //            PAYMENT_IN | PAYMENT_OUT | CREDIT_APPLIED | VOID_REVERSAL
                       // Engineering: OPENING | ENG_INVOICE | BILL | PAYMENT_IN | PAYMENT_OUT | VOID_REVERSAL
debit: Money = 0
credit: Money = 0
ref: { type: String!, id: ObjectId!, no: String! }
note: String?
indexes: { partyType:1, party:1, date:1 }, { 'ref.type':1, 'ref.id':1 }
```
Sign convention:
- **Customer** balance = Σdebit − Σcredit. Sale, engineering invoice, refund and a positive exchange difference are **debit**; payment in and credit note are **credit**.
- **Supplier** balance = Σcredit − Σdebit. Purchase and bill are **credit**; payment out and supplier credit are **debit**.

---

## 4. Purchases [Inventory]

### purchases
```
purchaseNo: String! unique
supplier: → Supplier!   supplierInvoiceNo: String?   date: BizDate!
items: [{
  product: → Product!
  orderedQty: Qty!
  receivedQty: Qty = 0          (cache)
  unitCost: Money!   discount: Money = 0   lineTotal: Money!
  landedUnitCost: Cost!         // header discount + other charges allocated; VAT excluded
}]
subtotal: Money!   discount: Money = 0   vatAmount: Money = 0   otherCharges: Money = 0   total: Money!
paidAmount: Money = 0           (cache)
paymentStatus: PaymentStatus    (cache)
receiveStatus: String           (cache) PENDING | PARTIAL | RECEIVED
note: String?   status: DocStatus = ACTIVE   void?: {…}
indexes: { supplier:1, date:-1 }, { date:-1 }, { receiveStatus:1 }, { paymentStatus:1 }
```

### goodsReceipts  (pending products received in parts)
```
receiptNo: String! unique   purchase: → Purchase!   date: BizDate!
lines: [{ itemId: ObjectId!, product: → Product!, qty: Qty! }]
status: DocStatus = ACTIVE
indexes: { purchase:1 }
```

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

### exchanges  (always against an earlier sale)
```
exchangeNo: String! unique   sale: → Sale!   customer: → Customer?   date: BizDate!
returnLines: [{ saleItemId: ObjectId!, product: → Product!, qty: Qty!, unitPrice: Money!,
                condition: String! /* GOOD → back to stock | FAULTY → damage record */ }]
issueLines:  [{ product: → Product!, qty: Qty!, unitPrice: Money!, unitCost: Cost! }]
returnTotal: Money!   issueTotal: Money!   difference: Money!   // issue − return
settlement: String!   // EVEN | CUSTOMER_PAYS | CUSTOMER_CREDIT | REFUND_REQUESTED
paidAmount: Money = 0
reason: String?   status: DocStatus = ACTIVE   void?: {…}
indexes: { sale:1 }, { customer:1, date:-1 }, { date:-1 }
```

### refunds  (cash back needs Admin approval)
```
refundNo: String! unique   customer: → Customer?   exchange: → Exchange?
amount: Money!   reason: String!
status: String = 'REQUESTED'      // REQUESTED | APPROVED | REJECTED
requestedBy: → User!   decidedBy: → User?   decidedAt: Date?   decisionNote: String?
payment: → Payment?               // PAYMENT_OUT created on approval
indexes: { status:1, createdAt:-1 }
```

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
  docType: String!                // Inventory: SALE | EXCHANGE | PURCHASE | REFUND · Engineering: ENG_INVOICE | BILL
  docId: ObjectId!
  amount: Money!
}]
status: DocStatus = ACTIVE   void?: {…}
indexes: { partyType:1, party:1, date:-1 }, { date:-1, direction:1 }, { 'allocations.docType':1, 'allocations.docId':1 }
```
Rules:
- Σ allocations ≤ amount, and the unallocated remainder becomes an advance or credit on the party.
- Per document, Σ allocations ≤ total.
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
status: DocStatus = ACTIVE   void?: {…}
indexes: { date:-1 }, { product:1 }, { state:1 }
```

### supplierReturns
```
returnNo: String! unique   supplier: → Supplier!   date: BizDate!
lines: [{ damage: → Damage!, product: → Product!, qty: Qty!, unitCost: Cost!,
          resolution: String! /* REPLACE | CREDIT */, creditAmount: Money = 0, replacedQty: Qty = 0 }]
creditAmount: Money = 0          // posted as SUPPLIER_CREDIT
state: String = 'SENT'           // SENT | PARTLY_SETTLED | SETTLED
note: String?   status: DocStatus = ACTIVE
indexes: { supplier:1, date:-1 }
```

---

## 8. Expenses [Both, separate data]
```
expenseCategories: { name: String! unique, isSystem: Boolean = false }   // Engineering: 'Salary' is system (payroll posts to it); Inventory: 'Salary' is an ordinary category for hand entries
expenses: { expenseNo: String! unique, date: BizDate!, category: → ExpenseCategory!, amount: Money!,
            method: PaymentMethod!, note: String?, payrollRun: → PayrollRun? unique sparse,   // payrollRun: Engineering only
            status: DocStatus = ACTIVE }
indexes (expenses): { date:-1, category:1 }
```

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
  productId: ObjectId?               // GOODS: an Inventory product _id (not a ref; other database)
  productCode: String?   productName: String?   allowDecimals: Boolean?   // GOODS: snapshot taken when the line is added
  description: String!   unitLabel: String!
  qty: Qty!   rate: Money!   amount: Money!
  deliveredQty: Qty = 0    (cache, GOODS; counts ISSUED challans only)
  invoicedQty: Qty = 0     (cache)
}]
subtotal: Money!
state: String = 'RECEIVED'  (cache) RECEIVED | PARTLY_DELIVERED | DELIVERED | INVOICED | PAID
attachments: [→ File]
note: String?   status: DocStatus = ACTIVE
indexes: { customer:1, customerPoNo:1 } unique partial (kind = PO), { state:1 }, { customer:1, createdAt:-1 }
```

### challans
```
challanNo: String! unique   order: → CustomerOrder!   customer: → Customer!   date: BizDate!
deliveryAddress?  receivedByName?  vehicleNo?
lines: [{ orderLineId: ObjectId!, productId: ObjectId!, productCode: String!, productName: String!,
          qty: Qty!, unitCost: Cost? }]        // unitCost filled from Inventory's response when ISSUED
stockStatus: String = 'PENDING_STOCK'          // PENDING_STOCK | ISSUED | STOCK_REJECTED | PENDING_REVERSE | CANCELLED | VOIDED
stockIssueId: String?                          // Inventory stockIssues _id, set when ISSUED
rejectedLines: [{ productId: ObjectId!, requested: Qty!, available: Qty! }]   // when STOCK_REJECTED
stockAttempts: Number = 0   lastStockError: String?   lastStockAttemptAt: Date?
reverseTarget: String?                         // CANCELLED | VOIDED, while PENDING_REVERSE
invoice: → EngInvoice?     // set once invoiced; only ISSUED challans
void?: { reason!, by → User!, at! }
indexes: { order:1 }, { customer:1, date:-1 }, { invoice:1 }, { stockStatus:1, lastStockAttemptAt:1 }
```
The Idempotency-Key sent to Inventory is the challan `_id`. `stockStatus` replaces `status: DocStatus` for challans. The `challan:stock-retry` job picks `PENDING_STOCK` and `PENDING_REVERSE`.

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

### vendorOrders  ("PO issued" to a supplier or subcontractor)
```
poNo: String! unique   supplier: → Supplier!   order: → CustomerOrder?   // related job
date: BizDate!   expectedDate: BizDate?
lines: [{ lineType: String!, productId: ObjectId?, productCode: String?,   // optional Inventory product snapshot
          description: String!, unitLabel: String!,
          qty: Qty!, rate: Money!, amount: Money!, billedQty: Qty = 0 }]
subtotal: Money!   vatAmount: Money = 0   total: Money!   terms: String?
state: String = 'DRAFT'   // DRAFT | ISSUED | PARTLY_BILLED | BILLED | CANCELLED
indexes: { supplier:1, date:-1 }, { state:1 }
```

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

### assets  (no purchase date, price or supplier, by client decision)
```
tagNo: String! unique   name: String!   nameLower: String!
type: String!            // MACHINE | TOOL | VEHICLE | COMPUTER | OTHER
serialNo: String?
state: String = 'IN_STORE'   // IN_USE | IN_STORE | IN_REPAIR | SOLD | LOST
holder: → Employee?          // non-null ⇔ state = IN_USE
heldSince: BizDate?
history: [{ employee: → Employee!, from: BizDate!, to: BizDate?, note: String? }]   // full holder history
notes: String?
indexes: { type:1, state:1 }, { holder:1 }, { nameLower:1 }
```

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

### holidays
```
date: BizDate! unique   name: String!
```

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

---

## 12. Integrity rules (enforced in services and covered by tests)

1. `products.stockQty == Σ stockMovements.qty` (SALEABLE) and `damagedQty == Σ` (DAMAGED), and both are ≥ 0. The nightly `stock:integrity` job checks this.
2. **Stock out** is the conditional `findOneAndUpdate({ _id, stockQty:{ $gte:qty } }, { $inc:{ stockQty:-qty } })` inside the transaction. If it returns `null`, the transaction aborts with `INSUFFICIENT_STOCK`. Products are processed in `_id` order.
3. Per document, Σ payment allocations ≤ total. `paidAmount` and `paymentStatus` are updated in the same transaction.
4. Exchange return qty ≤ sold qty − `returnedQty`.
5. Challan qty ≤ ordered qty − `deliveredQty`.
6. An asset has at most one open history entry, and `holder` matches it.
7. Attendance has one doc per employee per day. A self punch is accepted only for today (Asia/Dhaka) and uses server time.
8. Leave requests that are not rejected or cancelled cannot overlap.
9. There is one payroll run per month, and its lines are immutable after APPROVED.
10. Every money document and its void post matching `ledgerEntries`, and `party.balance` equals Σ ledger (per app).
11. **[Inventory]** A `stockIssues` key is issued at most once; once `REVERSED` or `BLOCKED`, a new issue with that key returns `ALREADY_REVERSED`. Σ `CHALLAN_OUT` + `CHALLAN_REVERSAL` movements per issue match its `lines` and `status`.
12. **[Engineering]** A challan is `ISSUED` only with a `stockIssueId`; only `ISSUED` challans count toward `deliveredQty` and can be invoiced. Challans left in `PENDING_STOCK` or `PENDING_REVERSE` for more than 1 hour are listed on the Admin dashboard.
