import { describe, expect, it } from 'vitest';
import { ROLES } from './enums';
import { PERMISSIONS, ROLE_PERMISSIONS, can } from './permissions';

describe('Inventory role map (app-flow.md §2)', () => {
  it('Admin has every permission', () => {
    for (const p of PERMISSIONS) expect(can('ADMIN', p)).toBe(true);
  });
  it('only Admin manages users, settings, opening, stock adjustment, voids and audit', () => {
    for (const p of ['users.manage', 'settings.manage', 'opening.manage', 'stock.adjust', 'records.void', 'audit.read', 'refunds.decide'] as const) {
      expect(can('MANAGER', p)).toBe(false);
      expect(can('SHOWROOM_STAFF', p)).toBe(false);
    }
  });
  it('Showroom staff sells but cannot pay suppliers or see full reports', () => {
    expect(can('SHOWROOM_STAFF', 'sales.create')).toBe(true);
    expect(can('SHOWROOM_STAFF', 'payments.out')).toBe(false);
    expect(can('SHOWROOM_STAFF', 'reports.all')).toBe(false);
    expect(can('SHOWROOM_STAFF', 'reports.daily')).toBe(true);
  });
  it('Admin and Manager manage customers; Showroom staff only quick-add through sales.create', () => {
    expect(can('MANAGER', 'customers.manage')).toBe(true);
    expect(can('SHOWROOM_STAFF', 'customers.manage')).toBe(false);
    expect(can('SHOWROOM_STAFF', 'sales.create')).toBe(true);
  });
  it('every role maps only to known permissions', () => {
    for (const r of ROLES) for (const p of ROLE_PERMISSIONS[r]) expect(PERMISSIONS).toContain(p);
  });
});
