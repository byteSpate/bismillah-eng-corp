import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

describe('settings (Admin only)', () => {
  it('returns defaults before anything is saved', async () => {
    const { agent } = await loginAs('ADMIN');
    const res = await agent.get('/api/settings/vat');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ defaultRate: 1500, allowedRates: [0, 500, 750, 1000, 1500] });
  });

  it('saves a valid company setting and audits it', async () => {
    const { agent } = await loginAs('ADMIN');
    const value = { name: 'Bismillah Engineering Corporation', address: 'Dhaka', binNo: '000123456-0101' };
    const res = await agent.put('/api/settings/company').set(CSRF).send({ value });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ ...value, phone: '', email: '', logoFile: null });
    expect((await agent.get('/api/settings/company')).body.data.address).toBe('Dhaka');
    expect(await AuditLog.countDocuments({ entity: 'Setting', reason: 'company' })).toBe(1);
  });

  it('400 for an invalid value or an unknown key', async () => {
    const { agent } = await loginAs('ADMIN');
    const bad = await agent.put('/api/settings/vat').set(CSRF).send({ value: { defaultRate: 1200, allowedRates: [0, 1500] } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('defaultRate');
    expect((await agent.get('/api/settings/payroll')).status).toBe(400);
  });

  it('403 for Manager and Showroom staff', async () => {
    for (const role of ['MANAGER', 'SHOWROOM_STAFF'] as const) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/settings/company')).status).toBe(403);
      expect((await agent.put('/api/settings/company').set(CSRF).send({ value: { name: 'X' } })).status).toBe(403);
      expect((await agent.get('/api/audit-logs')).status).toBe(403);
    }
  });

  it('Admin reads the audit log, newest first', async () => {
    const { agent } = await loginAs('ADMIN');
    const res = await agent.get('/api/audit-logs?entity=User');
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ action: 'LOGIN', entity: 'User' });
  });
});
