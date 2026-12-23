/** Inventory app enums (schema.md §0). */
export const ROLES = ['ADMIN', 'MANAGER', 'SHOWROOM_STAFF'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  SHOWROOM_STAFF: 'Showroom staff',
};

export const DOC_STATUSES = ['ACTIVE', 'VOIDED'] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];

export const PAYMENT_STATUSES = ['DUE', 'PARTIAL', 'PAID'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = [
  'CASH',
  'BANK',
  'BKASH',
  'NAGAD',
  'ROCKET',
  'OTHER_MOBILE',
  'CHEQUE',
  'CREDIT_BALANCE',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const AUDIT_ACTIONS = [
  'LOGIN_FAIL',
  'LOGIN',
  'LOGOUT',
  'PASSWORD_CHANGE',
  'PASSWORD_RESET',
  'TOKEN_REUSE',
  'CREATE',
  'UPDATE',
  'VOID',
  'APPROVE',
  'REJECT',
  'CORRECT',
  'LOCK',
  'DELETE',
  'IMPORT',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Which price a product lookup returns (trd.md §6.4: /products/lookup?tier). */
export const PRICE_TIERS = ['SHOP', 'WHOLESALE'] as const;
export type PriceTier = (typeof PRICE_TIERS)[number];

/** Customer type sets the price tier at the POS (prd.md FR-A4-01). */
export const CUSTOMER_TYPES = ['RETAIL', 'DISTRIBUTOR'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  RETAIL: 'Retail',
  DISTRIBUTOR: 'Distributor',
};

/** Stock movement types (schema.md §2 stockMovements, Inventory). */
export const STOCK_MOVEMENT_TYPES = [
  'OPENING',
  'OPENING_ADJ',
  'PURCHASE_IN',
  'SALE_OUT',
  'EXCHANGE_IN',
  'EXCHANGE_OUT',
  'DAMAGE_OUT',
  'DAMAGE_RESTORE',
  'DAMAGE_WRITE_OFF',
  'SUPPLIER_RETURN',
  'REPLACEMENT_IN',
  'ADJUSTMENT',
  'VOID_REVERSAL',
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];
export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, string> = {
  OPENING: 'Opening',
  OPENING_ADJ: 'Opening change',
  PURCHASE_IN: 'Purchase received',
  SALE_OUT: 'Sale',
  EXCHANGE_IN: 'Exchange return',
  EXCHANGE_OUT: 'Exchange out',
  DAMAGE_OUT: 'Damaged',
  DAMAGE_RESTORE: 'Damage restored',
  DAMAGE_WRITE_OFF: 'Damage written off',
  SUPPLIER_RETURN: 'Supplier return',
  REPLACEMENT_IN: 'Replacement',
  ADJUSTMENT: 'Adjustment',
  VOID_REVERSAL: 'Void',
};
/** Damage records (schema.md §7 damages, FR-A6-01). */
export const DAMAGE_TYPES = ['BROKEN', 'DEFECTIVE', 'EXPIRED', 'LOST', 'OTHER'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];
export const DAMAGE_TYPE_LABELS: Record<DamageType, string> = {
  BROKEN: 'Broken',
  DEFECTIVE: 'Defective',
  EXPIRED: 'Expired',
  LOST: 'Lost',
  OTHER: 'Other',
};
export const DAMAGE_STATES = ['HELD', 'RETURNED_TO_SUPPLIER', 'WRITTEN_OFF', 'RESTORED'] as const;
export type DamageState = (typeof DAMAGE_STATES)[number];
export const DAMAGE_SOURCES = ['STOCK', 'EXCHANGE'] as const;
export type DamageSource = (typeof DAMAGE_SOURCES)[number];
/** Supplier returns (schema.md §7 supplierReturns, FR-A6-02): what the supplier does per line. */
export const SUPPLIER_RETURN_RESOLUTIONS = ['REPLACE', 'CREDIT'] as const;
export type SupplierReturnResolution = (typeof SUPPLIER_RETURN_RESOLUTIONS)[number];
export const SUPPLIER_RETURN_RESOLUTION_LABELS: Record<SupplierReturnResolution, string> = {
  REPLACE: 'Replace',
  CREDIT: 'Credit',
};
/** SENT: replacements still to come, none yet · PARTLY_SETTLED: some came or were credited · SETTLED: nothing open. */
export const SUPPLIER_RETURN_STATES = ['SENT', 'PARTLY_SETTLED', 'SETTLED'] as const;
export type SupplierReturnState = (typeof SUPPLIER_RETURN_STATES)[number];
/** SALEABLE feeds `stockQty`, DAMAGED feeds `damagedQty`. */
export const STOCK_BUCKETS = ['SALEABLE', 'DAMAGED'] as const;
export type StockBucket = (typeof STOCK_BUCKETS)[number];

export const PARTY_TYPES = ['CUSTOMER', 'SUPPLIER'] as const;
export type PartyType = (typeof PARTY_TYPES)[number];

/** Ledger entry kinds (schema.md §3 ledgerEntries, Inventory). */
export const LEDGER_KINDS = [
  'OPENING',
  'OPENING_ADJ',
  'SALE',
  'EXCHANGE_DIFF',
  'CREDIT_NOTE',
  'REFUND',
  'PURCHASE',
  'SUPPLIER_CREDIT',
  'PAYMENT_IN',
  'PAYMENT_OUT',
  'CREDIT_APPLIED',
  'VOID_REVERSAL',
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];
export const LEDGER_KIND_LABELS: Record<LedgerKind, string> = {
  OPENING: 'Opening balance',
  OPENING_ADJ: 'Opening change',
  SALE: 'Sale',
  EXCHANGE_DIFF: 'Exchange difference',
  CREDIT_NOTE: 'Credit note',
  REFUND: 'Refund',
  PURCHASE: 'Purchase',
  SUPPLIER_CREDIT: 'Supplier credit',
  PAYMENT_IN: 'Payment received',
  PAYMENT_OUT: 'Payment made',
  CREDIT_APPLIED: 'Credit applied',
  VOID_REVERSAL: 'Void',
};

/** Opening balance (schema.md §2 openingBalance). */
export const OPENING_STATUSES = ['DRAFT', 'LOCKED'] as const;
export type OpeningStatus = (typeof OPENING_STATUSES)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  BANK: 'Bank',
  BKASH: 'bKash',
  NAGAD: 'Nagad',
  ROCKET: 'Rocket',
  OTHER_MOBILE: 'Other mobile wallet',
  CHEQUE: 'Cheque',
  CREDIT_BALANCE: 'Credit balance',
};
/** Money actually handed over; CREDIT_BALANCE (using an advance) is for the payments screens. */
export const CASH_PAYMENT_METHODS = PAYMENT_METHODS.filter(
  (m): m is Exclude<PaymentMethod, 'CREDIT_BALANCE'> => m !== 'CREDIT_BALANCE',
);

/** Purchases (schema.md §4): how much of the ordered goods has come in. */
export const RECEIVE_STATUSES = ['PENDING', 'PARTIAL', 'RECEIVED'] as const;
export type ReceiveStatus = (typeof RECEIVE_STATUSES)[number];

/** Exchanges (schema.md §5): how a returned line comes back. GOOD → saleable stock, FAULTY → a damage record. */
export const RETURN_CONDITIONS = ['GOOD', 'FAULTY'] as const;
export type ReturnCondition = (typeof RETURN_CONDITIONS)[number];
export const RETURN_CONDITION_LABELS: Record<ReturnCondition, string> = { GOOD: 'Good', FAULTY: 'Faulty' };

/** How an exchange's difference is settled. */
export const EXCHANGE_SETTLEMENTS = ['EVEN', 'CUSTOMER_PAYS', 'CUSTOMER_CREDIT', 'REFUND_REQUESTED'] as const;
export type ExchangeSettlement = (typeof EXCHANGE_SETTLEMENTS)[number];
export const EXCHANGE_SETTLEMENT_LABELS: Record<ExchangeSettlement, string> = {
  EVEN: 'Settled even',
  CUSTOMER_PAYS: 'Customer pays',
  CUSTOMER_CREDIT: 'Customer credit',
  REFUND_REQUESTED: 'Refund requested',
};

/** Cash refunds (schema.md §5 refunds): Admin approves or rejects. */
export const REFUND_STATUSES = ['REQUESTED', 'APPROVED', 'REJECTED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

/** What an uploaded file belongs to (schema.md §1 files). Imports are read and not kept. */
export const FILE_OWNER_TYPES = ['COMPANY_LOGO'] as const;
export type FileOwnerType = (typeof FILE_OWNER_TYPES)[number];

export const PAYMENT_DIRECTIONS = ['IN', 'OUT'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];
/**
 * What a payment allocation points at (schema.md §6 payments). OPENING is the party's opening
 * due or payable (docId = the party itself; owner's choice 2026-12-12).
 */
export const PAYMENT_DOC_TYPES = ['SALE', 'EXCHANGE', 'PURCHASE', 'REFUND', 'OPENING'] as const;
export type PaymentDocType = (typeof PAYMENT_DOC_TYPES)[number];
/** What a supplier payment can be allocated to. */
export const SUPPLIER_PAYMENT_DOC_TYPES = [
  'PURCHASE',
  'OPENING',
] as const satisfies readonly PaymentDocType[];
export type SupplierPaymentDocType = (typeof SUPPLIER_PAYMENT_DOC_TYPES)[number];
