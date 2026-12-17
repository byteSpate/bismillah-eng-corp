import ExcelJS from 'exceljs';
import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { ASSET_COLUMNS } from '@shared/schemas/assets';
import { Asset } from '../src/modules/assets/asset.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const employee = (agent: TestAgent, name: string, phone: string, extra: object = {}) =>
  agent
    .post('/api/employees')
    .set(CSRF)
    .send({ name, phone, designation: 'Technician', workUnit: 'ENGINEERING', employmentType: 'PERMANENT', gender: 'MALE', joinDate: '2026-01-01', ...extra });
const newAsset = (agent: TestAgent, body: object) => agent.post('/api/assets').set(CSRF).send(body);

describe('Employees (built for assets, schema.md §10)', () => {
  it('Admin adds, edits and deactivates employees with EMP- codes; a manager loop or a shared machine PIN is refused', async () => {
    const { agent } = await loginAs('ADMIN');
    const boss = await employee(agent, 'Karim Uddin', '01711000001', { designation: 'Site manager', deviceUserId: '101' });
    expect(boss.status).toBe(201);
    expect(boss.body.data).toMatchObject({ code: 'EMP-000001', isActive: true, selfCheckInAllowed: true, manager: null, assets: [] });
    const bossId = String(boss.body.data.id);
    const tech = await employee(agent, 'Rafiq Hasan', '01711000002', { managerId: bossId });
    expect(tech.body.data).toMatchObject({ code: 'EMP-000002', manager: { name: 'Karim Uddin' } });
    const techId = String(tech.body.data.id);

    expect((await employee(agent, 'Other', '01711000003', { deviceUserId: '101' })).body.error).toMatchObject({ code: 'DUPLICATE', details: [{ path: 'deviceUserId' }] });
    // Two employees without a PIN are fine
    expect((await employee(agent, 'Third', '01711000004')).status).toBe(201);
    expect((await agent.patch(`/api/employees/${bossId}`).set(CSRF).send({ managerId: techId })).body.error.details[0].path).toBe('managerId');
    expect((await agent.patch(`/api/employees/${techId}`).set(CSRF).send({ exitDate: '2025-12-31' })).status).toBe(400);

    const off = await agent.patch(`/api/employees/${techId}`).set(CSRF).send({ isActive: false, exitDate: '2026-12-15' });
    expect(off.body.data).toMatchObject({ isActive: false, exitDate: '2026-12-15' });
    expect((await agent.get('/api/employees?active=true')).body.data.map((e: { name: string }) => e.name)).toEqual(['Karim Uddin', 'Third']);
    expect((await agent.get('/api/employees?q=rafiq')).body.data).toHaveLength(1);
  });
});

describe('FR-B3 assets register', () => {
  it('FR-B3-01 FR-B3-02 FR-B3-03 FR-B3-04 adds, assigns, returns and keeps the full holder history', async () => {
    const { agent } = await loginAs('ADMIN');
    const karim = String((await employee(agent, 'Karim Uddin', '01711000001')).body.data.id);
    const rafiq = String((await employee(agent, 'Rafiq Hasan', '01711000002')).body.data.id);

    const drill = await newAsset(agent, { tagNo: 'tl-001', name: 'Hammer drill', type: 'TOOL', serialNo: 'BOSCH-77' });
    expect(drill.status).toBe(201);
    expect(drill.body.data).toEqual(expect.objectContaining({ tagNo: 'TL-001', status: 'IN_STORE', holder: null, heldSince: null, history: [], serialNo: 'BOSCH-77' }));
    // FR-B3-03: no purchase date, price or supplier on the record
    const keys: string[] = Object.keys(await Asset.findById(drill.body.data.id).lean() ?? {});
    expect(keys.filter((k) => /price|purchase|supplier/i.test(k))).toEqual([]);
    expect((await newAsset(agent, { tagNo: 'TL-001', name: 'Copy', type: 'TOOL' })).body.error.code).toBe('DUPLICATE');
    const id = String(drill.body.data.id);

    const given = await agent.post(`/api/assets/${id}/assign`).set(CSRF).send({ employeeId: karim, date: '2026-12-01', note: 'For Shed 4' });
    expect(given.body.data).toMatchObject({ status: 'IN_USE', holder: { name: 'Karim Uddin' }, heldSince: '2026-12-01' });
    // Already held → 409 "Return it first"
    const twice = await agent.post(`/api/assets/${id}/assign`).set(CSRF).send({ employeeId: rafiq, date: '2026-12-02' });
    expect(twice.status).toBe(409);
    expect(twice.body.error.message).toMatch(/Return it first/);
    // Its status can't change while someone holds it
    expect((await agent.patch(`/api/assets/${id}`).set(CSRF).send({ status: 'LOST' })).status).toBe(422);
    expect((await agent.get(`/api/employees/${karim}`)).body.data.assets).toEqual([expect.objectContaining({ tagNo: 'TL-001' })]);
    expect((await agent.get(`/api/assets?holderId=${karim}`)).body.data).toHaveLength(1);

    // Returned before it was given → 400; then into repair, which can't be assigned until it is back in store
    expect((await agent.post(`/api/assets/${id}/return`).set(CSRF).send({ date: '2026-11-30', toStatus: 'IN_STORE' })).status).toBe(400);
    const back = await agent.post(`/api/assets/${id}/return`).set(CSRF).send({ date: '2026-12-05', toStatus: 'IN_REPAIR' });
    expect(back.body.data).toMatchObject({ status: 'IN_REPAIR', holder: null });
    expect((await agent.post(`/api/assets/${id}/return`).set(CSRF).send({ date: '2026-12-05', toStatus: 'IN_STORE' })).status).toBe(422);
    expect((await agent.post(`/api/assets/${id}/assign`).set(CSRF).send({ employeeId: rafiq, date: '2026-12-06' })).status).toBe(422);
    expect((await agent.patch(`/api/assets/${id}`).set(CSRF).send({ status: 'IN_STORE' })).body.data.status).toBe('IN_STORE');
    // Not before the last return
    expect((await agent.post(`/api/assets/${id}/assign`).set(CSRF).send({ employeeId: rafiq, date: '2026-12-04' })).status).toBe(400);
    await agent.post(`/api/assets/${id}/assign`).set(CSRF).send({ employeeId: rafiq, date: '2026-12-07' });

    const view = (await agent.get(`/api/assets/${id}`)).body.data;
    expect(view.history).toEqual([
      { employee: expect.objectContaining({ name: 'Rafiq Hasan' }), from: '2026-12-07', to: null, note: null },
      { employee: expect.objectContaining({ name: 'Karim Uddin' }), from: '2026-12-01', to: '2026-12-05', note: 'For Shed 4' },
    ]);
    // Integrity rule 6: one open entry, and holder matches it
    const stored = await Asset.findById(id).lean();
    expect(stored?.history.filter((h) => h.to === null).map((h) => String(h.employee))).toEqual([String(stored?.holder)]);

    // An inactive employee can't be given an asset; nor can a future date be used
    await agent.patch(`/api/employees/${karim}`).set(CSRF).send({ isActive: false });
    const laptop = String((await newAsset(agent, { tagNo: 'PC-1', name: 'Laptop', type: 'COMPUTER' })).body.data.id);
    expect((await agent.post(`/api/assets/${laptop}/assign`).set(CSRF).send({ employeeId: karim, date: '2026-12-07' })).body.error.details[0].path).toBe('employeeId');
    expect((await agent.post(`/api/assets/${laptop}/assign`).set(CSRF).send({ employeeId: rafiq, date: '2099-01-01' })).status).toBe(400);
  });

  it('FR-B3-05 searches and filters, and imports and exports Excel', async () => {
    const { agent } = await loginAs('ADMIN');
    await newAsset(agent, { tagNo: 'VH-1', name: 'Pickup van', type: 'VEHICLE', serialNo: 'DHK-11' });
    await newAsset(agent, { tagNo: 'TL-1', name: 'Grinder', type: 'TOOL' });
    expect((await agent.get('/api/assets?type=VEHICLE')).body.data.map((a: { tagNo: string }) => a.tagNo)).toEqual(['VH-1']);
    expect((await agent.get('/api/assets?q=grind')).body.data).toHaveLength(1);
    expect((await agent.get('/api/assets?q=dhk')).body.data).toHaveLength(1);
    expect((await agent.get('/api/assets?status=IN_USE')).body.data).toEqual([]);

    const C = Object.values(ASSET_COLUMNS);
    const sheetOf = async (rows: string[][]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Assets');
      ws.addRow(C);
      for (const r of rows) ws.addRow(r);
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    const upload = (file: Buffer, commit: boolean) => agent.post(`/api/assets/import${commit ? '?commit=true' : ''}`).set(CSRF).attach('file', file, 'assets.xlsx');

    const bad = await sheetOf([
      ['TL-1', 'Angle grinder', 'Tool', '', 'Blue case'],
      ['MC-1', 'Welding machine', 'machine', 'W-9', ''],
      ['MC-2', 'Mixer', 'Spaceship', '', ''],
      ['MC-1', 'Again', 'Machine', '', ''],
    ]);
    const preview = await upload(bad, false);
    expect(preview.body.data).toMatchObject({ committed: false, total: 4, toCreate: 1, toUpdate: 1 });
    expect(preview.body.data.errors.map((e: { row: number }) => e.row)).toEqual([4, 5]);
    expect((await upload(bad, true)).body.data.committed).toBe(false);

    const good = await sheetOf([
      ['TL-1', 'Angle grinder', 'Tool', '', 'Blue case'],
      ['MC-1', 'Welding machine', 'machine', 'W-9', ''],
    ]);
    expect((await upload(good, true)).body.data).toMatchObject({ committed: true, toCreate: 1, toUpdate: 1 });
    expect(await Asset.findOne({ tagNo: 'TL-1' }).lean()).toMatchObject({ name: 'Angle grinder', notes: 'Blue case', status: 'IN_STORE' });
    expect(await Asset.findOne({ tagNo: 'MC-1' }).lean()).toMatchObject({ type: 'MACHINE', serialNo: 'W-9' });

    const exported = await agent.get('/api/assets/export').buffer(true).responseType('blob');
    expect(exported.status).toBe(200);
    const body: unknown = exported.body;
    if (!Buffer.isBuffer(body)) throw new Error('no file');
    const copy = new ArrayBuffer(body.byteLength);
    new Uint8Array(copy).set(body);
    const read = new ExcelJS.Workbook();
    await read.xlsx.load(copy);
    expect(read.worksheets[0]?.rowCount).toBe(4);
  });

  it('FR-B3-06 SC-4 only Admin reaches assets and changes employees', async () => {
    for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/assets')).status).toBe(403);
      expect((await agent.get('/api/assets/export')).status).toBe(403);
      expect((await newAsset(agent, { tagNo: 'X-1', name: 'X', type: 'OTHER' })).status).toBe(403);
      // A Manager reads their team (M5) but never the assets they hold; an Employee reads no one
      expect((await agent.get('/api/employees')).status).toBe(role === 'MANAGER' ? 200 : 403);
    }
  });
});
