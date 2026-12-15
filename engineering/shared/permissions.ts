/** Engineering permission keys (trd.md §6.3) and the role map (app-flow.md §2). */
import type { Role } from './enums';

export const PERMISSIONS = [
  'users.manage',
  'settings.manage',
  'parties.manage',
  'payments.in',
  'payments.out',
  'expenses.manage',
  'reports.all',
  'records.void',
  'stock.manage',
  'eng.manage',
  'assets.manage',
  'attendance.self',
  'attendance.team',
  'attendance.all',
  'leave.self',
  'leave.team',
  'leave.all',
  'payroll.manage',
  'audit.read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL: readonly Permission[] = PERMISSIONS;

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ADMIN: ALL,
  /** Own attendance and leave, and their team's (approve). Payroll and assets never. */
  MANAGER: ['attendance.self', 'attendance.team', 'leave.self', 'leave.team'],
  /** Showroom staff and other employees: their own attendance and leave only. */
  EMPLOYEE: ['attendance.self', 'leave.self'],
};

export function permissionsFor(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}
export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
