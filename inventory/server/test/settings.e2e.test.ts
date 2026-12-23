import { rm } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { StoredFile } from '../src/modules/files/file.model';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import * as settings from '../src/modules/settings/settings.service';
import { CSRF, loginAs, useTestDb } from './helpers';
import { png } from './png';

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

describe('company logo (SC-5, FR-A4-07)', () => {
  type Agent = Awaited<ReturnType<typeof loginAs>>['agent'];
  const send = (agent: Agent, bytes: Buffer, name = 'logo.png') =>
    agent.post('/api/settings/company/logo').set(CSRF).attach('file', bytes, name);

  it('is stored, audited and read back by an Admin only', async () => {
    const { agent } = await loginAs('ADMIN');
    const res = await send(agent, png(40, 20));
    expect(res.status).toBe(200);
    const id = String(res.body.data.logoFile);
    expect(res.body.data.name).toBe('Bismillah Engineering Corporation');
    expect(await StoredFile.findById(id).lean()).toMatchObject({ ownerType: 'COMPANY_LOGO', originalName: 'logo.png', mimeType: 'image/png' });
    expect(await AuditLog.countDocuments({ entity: 'Setting', reason: 'company logo' })).toBe(1);

    const file = await agent.get(`/api/files/${id}`);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.body).toEqual(png(40, 20));
    for (const role of ['MANAGER', 'SHOWROOM_STAFF'] as const) {
      const other = await loginAs(role);
      expect((await other.agent.get(`/api/files/${id}`)).status).toBe(403);
      expect((await send(other.agent, png(40, 20))).status).toBe(403);
    }
  });

  it('saving the company form can neither change nor drop it', async () => {
    const { agent } = await loginAs('ADMIN');
    const logoFile = String((await send(agent, png(40, 20))).body.data.logoFile);
    for (const tried of [{}, { logoFile: null }, { logoFile: '../../.env' }]) {
      const saved = await agent.put('/api/settings/company').set(CSRF).send({ value: { name: 'Bismillah', ...tried } });
      expect(saved.body.data).toMatchObject({ name: 'Bismillah', logoFile });
    }
  });

  it('refuses what could not be printed, and leaves nothing behind', async () => {
    const { agent } = await loginAs('ADMIN');
    const good = png(40, 20);
    const damaged = Buffer.concat([good.subarray(0, 50), Buffer.alloc(20, 7), good.subarray(70)]);
    const cases: [Buffer, string][] = [
      [Buffer.from('%PDF-1.4'), 'logo.pdf'],
      [Buffer.from('hello'), 'logo.png'],
      [good, 'logo.jpg'],
      [Buffer.from([0xff, 0xd8, 0xff]), 'logo.jpg'],
      [good.subarray(0, 60), 'logo.png'],
      [damaged, 'logo.png'],
      [png(1001, 10), 'logo.png'],
      [Buffer.concat([good, Buffer.alloc(1024 * 1024)]), 'logo.png'],
    ];
    for (const [i, [bytes, name]] of cases.entries()) {
      const res = await send(agent, bytes, name);
      expect(res.status, `case ${String(i)}`).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    expect(await StoredFile.countDocuments()).toBe(0);
    expect((await agent.get('/api/settings/company')).body.data.logoFile).toBeNull();
  });

  it('documents still print when the file is gone from the disk', async () => {
    const { agent } = await loginAs('ADMIN');
    const id = String((await send(agent, png(40, 20))).body.data.logoFile);
    expect((await settings.letterhead()).logo).toEqual(png(40, 20));
    const file = await StoredFile.findById(id).orFail().lean();
    await rm(path.join(env().APP_DATA_DIR, 'uploads', file.storedName));
    expect((await settings.letterhead()).logo).toBeNull();
    expect((await agent.get(`/api/files/${id}`)).status).toBe(404);
  });
});
