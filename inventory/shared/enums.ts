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
export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = { RETAIL: 'Retail', DISTRIBUTOR: 'Distributor' };
