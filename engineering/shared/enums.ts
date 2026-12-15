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
