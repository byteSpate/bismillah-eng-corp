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
