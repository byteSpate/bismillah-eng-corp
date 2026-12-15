/** Inventory permission keys (trd.md §6.3) and the role map (app-flow.md §2). */
import type { Role } from './enums';

export const PERMISSIONS = [
  'users.manage',
  'settings.manage',
  'products.read',
  'products.write',
  'opening.manage',
  'customers.manage',
  'purchases.read',
  'purchases.write',
  'sales.create',
  'sales.read',
  'payments.in',
  'payments.out',
  'exchanges.create',
  'refunds.request',
  'refunds.decide',
  'damage.report',
  'damage.manage',
  'stock.adjust',
  'expenses.manage',
  'reports.daily',
  'reports.all',
  'records.void',
  'audit.read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL: readonly Permission[] = PERMISSIONS;

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ADMIN: ALL,
  MANAGER: [
    'products.read',
    'products.write',
    'customers.manage',
    'purchases.read',
    'purchases.write',
    'sales.create',
    'sales.read',
    'payments.in',
    'payments.out',
    'exchanges.create',
    'refunds.request',
    'damage.report',
    'damage.manage',
    'expenses.manage',
    'reports.daily',
    'reports.all',
  ],
  SHOWROOM_STAFF: [
    'products.read',
    'purchases.read',
    'sales.create',
    'sales.read',
    'payments.in',
    'exchanges.create',
    'refunds.request',
    'damage.report',
    'reports.daily',
  ],
};

export function permissionsFor(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}
export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
