import { describe, expect, it } from 'vitest';
import { ROLES } from './enums';
import { PERMISSIONS, ROLE_PERMISSIONS, can } from './permissions';

describe('Engineering role map (app-flow.md §2)', () => {
  it('Admin has every permission', () => {
    for (const p of PERMISSIONS) expect(can('ADMIN', p)).toBe(true);
  });
  it('only Admin manages users, settings, parties, stock, jobs, assets, payroll, voids and audit', () => {
    const adminOnly = PERMISSIONS.filter((p) => !p.startsWith('attendance.') && !p.startsWith('leave.'));
    for (const p of adminOnly) {
      expect(can('MANAGER', p), p).toBe(false);
      expect(can('EMPLOYEE', p), p).toBe(false);
    }
  });
  it('Manager handles own and team attendance and leave, not everyone’s', () => {
    for (const p of ['attendance.self', 'attendance.team', 'leave.self', 'leave.team'] as const) expect(can('MANAGER', p)).toBe(true);
    expect(can('MANAGER', 'attendance.all')).toBe(false);
    expect(can('MANAGER', 'leave.all')).toBe(false);
  });
  it('Employee has only their own attendance and leave; never payroll', () => {
    expect(ROLE_PERMISSIONS.EMPLOYEE).toEqual(['attendance.self', 'leave.self']);
    for (const r of ['MANAGER', 'EMPLOYEE'] as const) {
      expect(can(r, 'payroll.manage')).toBe(false);
      expect(can(r, 'assets.manage')).toBe(false);
    }
  });
  it('every role maps only to known permissions', () => {
    for (const r of ROLES) for (const p of ROLE_PERMISSIONS[r]) expect(PERMISSIONS).toContain(p);
  });
});
