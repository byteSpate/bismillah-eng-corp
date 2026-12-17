/** Engineering app enums (schema.md §0). Each milestone adds the ones its features need. */
export const ROLES = ['ADMIN', 'MANAGER', 'EMPLOYEE'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  EMPLOYEE: 'Employee',
};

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

export const DOC_STATUSES = ['ACTIVE', 'VOIDED'] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];

/** Stock movement types (schema.md §2 stockMovements, Engineering). */
export const STOCK_MOVEMENT_TYPES = ['OPENING', 'OPENING_ADJ', 'RECEIPT_IN', 'CHALLAN_OUT', 'ADJUSTMENT', 'VOID_REVERSAL'] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];
export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, string> = {
  OPENING: 'Opening',
  OPENING_ADJ: 'Opening change',
  RECEIPT_IN: 'Stock received',
  CHALLAN_OUT: 'Challan',
  ADJUSTMENT: 'Adjustment',
  VOID_REVERSAL: 'Void',
};

export const OPENING_STATUSES = ['DRAFT', 'LOCKED'] as const;
export type OpeningStatus = (typeof OPENING_STATUSES)[number];

/** Engineering customer types (schema.md §3 customers): mostly companies (prd.md FR-B7-01). */
export const CUSTOMER_TYPES = ['CORPORATE', 'INDIVIDUAL'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  CORPORATE: 'Corporate',
  INDIVIDUAL: 'Individual',
};

export const PARTY_TYPES = ['CUSTOMER', 'SUPPLIER'] as const;
export type PartyType = (typeof PARTY_TYPES)[number];

/** Ledger entry kinds (schema.md §3 ledgerEntries, Engineering). */
export const LEDGER_KINDS = ['OPENING', 'OPENING_ADJ', 'ENG_INVOICE', 'BILL', 'PAYMENT_IN', 'PAYMENT_OUT', 'VOID_REVERSAL'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];
export const LEDGER_KIND_LABELS: Record<LedgerKind, string> = {
  OPENING: 'Opening balance',
  OPENING_ADJ: 'Opening change',
  ENG_INVOICE: 'Invoice',
  BILL: 'Bill',
  PAYMENT_IN: 'Payment received',
  PAYMENT_OUT: 'Payment made',
  VOID_REVERSAL: 'Void',
};

/** Engineering jobs (schema.md §9 customerOrders, prd.md FR-B1). */
export const ORDER_KINDS = ['PO', 'DIRECT'] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];
export const ORDER_KIND_LABELS: Record<OrderKind, string> = { PO: 'Customer PO', DIRECT: 'Direct job' };

export const ORDER_LINE_TYPES = ['GOODS', 'SERVICE'] as const;
export type OrderLineType = (typeof ORDER_LINE_TYPES)[number];
export const ORDER_LINE_TYPE_LABELS: Record<OrderLineType, string> = { GOODS: 'Goods', SERVICE: 'Service' };

/** Derived from the data, never typed by hand (FR-B1-07). */
export const ORDER_STATES = ['RECEIVED', 'PARTLY_DELIVERED', 'DELIVERED', 'INVOICED', 'PAID'] as const;
export type OrderState = (typeof ORDER_STATES)[number];
export const ORDER_STATE_LABELS: Record<OrderState, string> = {
  RECEIVED: 'Received',
  PARTLY_DELIVERED: 'Partly delivered',
  DELIVERED: 'Delivered',
  INVOICED: 'Invoiced',
  PAID: 'Paid',
};

/** What a stored file belongs to (schema.md §1 files). */
export const FILE_OWNER_TYPES = ['CUSTOMER_ORDER', 'BILL', 'VENDOR_ORDER', 'COMPANY_LOGO', 'IMPORT'] as const;
export type FileOwnerType = (typeof FILE_OWNER_TYPES)[number];

/** Engineering invoices (schema.md §0 PaymentStatus): a cache of what has been paid against the total. */
export const PAYMENT_STATUSES = ['DUE', 'PARTIAL', 'PAID'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** PO issued to a supplier or subcontractor (schema.md §9 vendorOrders). BILLED states are derived from billed quantities. */
export const VENDOR_ORDER_STATES = ['DRAFT', 'ISSUED', 'PARTLY_BILLED', 'BILLED', 'CANCELLED'] as const;
export type VendorOrderState = (typeof VENDOR_ORDER_STATES)[number];
export const VENDOR_ORDER_STATE_LABELS: Record<VendorOrderState, string> = {
  DRAFT: 'Draft',
  ISSUED: 'Issued',
  PARTLY_BILLED: 'Partly billed',
  BILLED: 'Billed',
  CANCELLED: 'Cancelled',
};

/** How money moved (schema.md §6 payments). CREDIT_BALANCE uses a party's advance or credit instead of new money. */
export const PAYMENT_METHODS = ['CASH', 'BANK', 'BKASH', 'NAGAD', 'ROCKET', 'OTHER_MOBILE', 'CHEQUE', 'CREDIT_BALANCE'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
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
export const PAYMENT_DIRECTIONS = ['IN', 'OUT'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];
/** What an Engineering payment is allocated to. OPENING is the party's opening due or payable (docId = the party). */
export const PAYMENT_DOC_TYPES = ['ENG_INVOICE', 'BILL', 'OPENING'] as const;
export type PaymentDocType = (typeof PAYMENT_DOC_TYPES)[number];

/** Employees (schema.md §10). */
export const WORK_UNITS = ['OFFICE', 'SHOWROOM', 'ENGINEERING'] as const;
export type WorkUnit = (typeof WORK_UNITS)[number];
export const WORK_UNIT_LABELS: Record<WorkUnit, string> = { OFFICE: 'Office', SHOWROOM: 'Showroom', ENGINEERING: 'Engineering' };
export const EMPLOYMENT_TYPES = ['PERMANENT', 'PROBATION', 'CONTRACT'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = { PERMANENT: 'Permanent', PROBATION: 'Probation', CONTRACT: 'Contract' };
export const GENDERS = ['MALE', 'FEMALE', 'OTHER'] as const;
export type Gender = (typeof GENDERS)[number];
export const GENDER_LABELS: Record<Gender, string> = { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' };

/** Assets (prd.md FR-B3-02, schema.md §9 assets). */
export const ASSET_TYPES = ['MACHINE', 'TOOL', 'VEHICLE', 'COMPUTER', 'OTHER'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
export const ASSET_TYPE_LABELS: Record<AssetType, string> = { MACHINE: 'Machine', TOOL: 'Tool', VEHICLE: 'Vehicle', COMPUTER: 'Computer', OTHER: 'Other' };
export const ASSET_STATUSES = ['IN_USE', 'IN_STORE', 'IN_REPAIR', 'SOLD', 'LOST'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = { IN_USE: 'In use', IN_STORE: 'In store', IN_REPAIR: 'In repair', SOLD: 'Sold', LOST: 'Lost' };
