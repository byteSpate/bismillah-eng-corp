import ExcelJS from 'exceljs';
import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CUSTOMER_COLUMNS, SUPPLIER_COLUMNS } from '@shared/schemas/parties';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { Customer } from '../src/modules/customers/customer.model';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const listBody = z.object({ data: z.array(z.object({ code: z.string(), name: z.string() })) });
const names = (body: unknown) => listBody.parse(body).data.map((r) => r.name);

const retail = { name: 'Rahim Traders', type: 'RETAIL', phone: '01711000001' };

describe('FR-A4-01 customers (retail and distributor)', () => {
  it('Admin adds a customer with every field and an opening due; codes run CUS-000001…', async () => {
    const { agent } = await loginAs('ADMIN');
    const res = await agent
      .post('/api/customers')
      .set(CSRF)
      .send({ ...retail, type: 'DISTRIBUTOR', email: 'Rahim@Example.com', address: 'Nawabpur, Dhaka', binNo: '0012', creditLimit: '50000', openingDue: '1250.50' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      code: 'CUS-000001',
      type: 'DISTRIBUTOR',
      email: 'rahim@example.com',
      creditLimit: '50000.00',
      openingDue: '1250.50',
      balance: '0.00',
      isActive: true,
    });
    const second = await agent.post('/api/customers').set(CSRF).send({ name: 'No phone', type: 'RETAIL' });
    expect(second.body.data).toMatchObject({ code: 'CUS-000002', phone: null });
    expect(await AuditLog.countDocuments({ entity: 'Customer', action: 'CREATE' })).toBe(2);
  });

  it('FR-A2-02 only Admin sets opening dues; Manager manages everything else', async () => {
    const { agent } = await loginAs('MANAGER');
    expect((await agent.post('/api/customers').set(CSRF).send({ ...retail, openingDue: '10' })).status).toBe(403);
    const created = await agent.post('/api/customers').set(CSRF).send({ ...retail, creditLimit: '1000' });
    expect(created.status).toBe(201);
    const id = String(created.body.data.id);
    const edit = await agent.patch(`/api/customers/${id}`).set(CSRF).send({ type: 'DISTRIBUTOR', email: '', creditLimit: '' });
    expect(edit.body.data).toMatchObject({ type: 'DISTRIBUTOR', email: null, creditLimit: null });
    expect((await agent.patch(`/api/customers/${id}`).set(CSRF).send({ openingDue: '5' })).status).toBe(403);
  });

  it('Showroom staff quick-add with name, phone and type only, and cannot edit', async () => {
    const { agent } = await loginAs('SHOWROOM_STAFF');
    const ok = await agent.post('/api/customers').set(CSRF).send(retail);
    expect(ok.status).toBe(201);
    const noPhone = await agent.post('/api/customers').set(CSRF).send({ name: 'X', type: 'RETAIL' });
    expect(noPhone.status).toBe(400);
    expect(noPhone.body.error.details).toEqual([{ path: 'phone', message: 'Enter the mobile number' }]);
    expect((await agent.post('/api/customers').set(CSRF).send({ ...retail, phone: '01711000002', creditLimit: '5' })).status).toBe(403);
    expect((await agent.patch(`/api/customers/${ok.body.data.id}`).set(CSRF).send({ name: 'Y' })).status).toBe(403);
    expect((await agent.get('/api/customers')).body.data).toHaveLength(1);
    expect((await agent.get('/api/customers/export')).status).toBe(403);
  });

  it('a phone belongs to one customer; customers without a phone are fine', async () => {
    const { agent } = await loginAs('ADMIN');
    await agent.post('/api/customers').set(CSRF).send(retail);
    const dup = await agent.post('/api/customers').set(CSRF).send({ ...retail, name: 'Other' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].path).toBe('phone');
    await agent.post('/api/customers').set(CSRF).send({ name: 'A', type: 'RETAIL' });
    expect((await agent.post('/api/customers').set(CSRF).send({ name: 'B', type: 'RETAIL', phone: '' })).status).toBe(201);
  });

  it('searches name, phone and code, and filters by type and status', async () => {
    const { agent } = await loginAs('MANAGER');
    await agent.post('/api/customers').set(CSRF).send(retail);
    await agent.post('/api/customers').set(CSRF).send({ name: 'Karim Electric', type: 'DISTRIBUTOR', phone: '01822000000' });
    const third = await agent.post('/api/customers').set(CSRF).send({ name: 'Salam Store', type: 'RETAIL' });
    await agent.patch(`/api/customers/${third.body.data.id}`).set(CSRF).send({ isActive: false });

    expect(names((await agent.get('/api/customers?q=karim')).body)).toEqual(['Karim Electric']);
    expect(names((await agent.get('/api/customers?q=01711')).body)).toEqual(['Rahim Traders']);
    expect(names((await agent.get('/api/customers?q=cus-000003')).body)).toEqual(['Salam Store']);
    expect(names((await agent.get('/api/customers?type=DISTRIBUTOR')).body)).toEqual(['Karim Electric']);
    expect(names((await agent.get('/api/customers?active=true')).body)).toEqual(['Karim Electric', 'Rahim Traders']);
  });
});

describe('FR-A3-01 suppliers', () => {
  it('Admin and Manager manage suppliers; only Admin sets the opening payable; phones may repeat', async () => {
    const { agent: manager } = await loginAs('MANAGER');
    const a = await manager.post('/api/suppliers').set(CSRF).send({ name: 'BRB Cables', phone: '01911000000', address: 'Kushtia' });
    expect(a.body.data).toMatchObject({ code: 'SUP-000001', openingPayable: '0.00', balance: '0.00' });
    expect((await manager.post('/api/suppliers').set(CSRF).send({ name: 'BRB Depot', phone: '01911000000' })).status).toBe(201);
    expect((await manager.post('/api/suppliers').set(CSRF).send({ name: 'X', openingPayable: '1' })).status).toBe(403);

    const { agent: admin } = await loginAs('ADMIN');
    const edit = await admin.patch(`/api/suppliers/${a.body.data.id}`).set(CSRF).send({ openingPayable: '20000' });
    expect(edit.body.data.openingPayable).toBe('20000.00');

    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    expect(names((await staff.get('/api/suppliers?q=brb')).body)).toEqual(['BRB Cables', 'BRB Depot']);
    expect((await staff.post('/api/suppliers').set(CSRF).send({ name: 'Y' })).status).toBe(403);
  });
});

// ---------- Excel ----------
type Row = (string | number)[];
async function xlsx(headers: readonly string[], rows: Row[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet');
  ws.addRow([...headers]);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
async function upload(agent: TestAgent, path: string, file: Buffer, commit = false) {
  return agent.post(`${path}${commit ? '?commit=true' : ''}`).set(CSRF).attach('file', file, 'sheet.xlsx');
}
const C = Object.values(CUSTOMER_COLUMNS);
const S = Object.values(SUPPLIER_COLUMNS);

describe('customer and supplier Excel import (app-flow §4.1)', () => {
  it('reports row errors in the dry run and saves nothing', async () => {
    const { agent } = await loginAs('ADMIN');
    await agent.post('/api/customers').set(CSRF).send(retail); // CUS-000001, 01711000001
    const file = await xlsx(C, [
      ['', 'Good one', 'Retail', '01700000001', '', '', '', '', ''],
      ['', 'Bad type', 'Wholesale', '01700000002', '', '', '', '', ''],
      ['CUS-000999', 'Unknown code', 'Retail', '', '', '', '', '', ''],
      ['', 'Same phone', 'Retail', '01700000001', '', '', '', '', ''],
      ['CUS-000001', 'Steals phone', 'Retail', '01700000001', '', '', '', '', ''],
    ]);
    const res = await upload(agent, '/api/customers/import', file, true);
    expect(res.body.data).toMatchObject({ committed: false, total: 5, toCreate: 1, toUpdate: 0 });
    const errors = res.body.data.errors as { row: number; column: string; message: string }[];
    expect(errors.map((e) => [e.row, e.column])).toEqual([
      [3, 'Type'],
      [4, 'Code'],
      [5, 'Phone'],
      [6, 'Phone'],
    ]);
    expect(await Customer.countDocuments()).toBe(1);
  });

  it('updates by code or phone, adds the rest with new codes, and keeps Manager away from opening dues', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    await admin.post('/api/customers').set(CSRF).send(retail);
    await admin.post('/api/customers').set(CSRF).send({ name: 'Karim', type: 'RETAIL', phone: '01822000000' });
    const res = await upload(
      admin,
      '/api/customers/import',
      await xlsx(C, [
        ['cus-000001', 'Rahim Traders Ltd', 'Distributor', '01711000001', '', 'Dhaka', '', '1,000', '500'],
        ['', 'Karim Electric', 'retail', '01822000000', '', '', '', '', ''],
        ['', 'New shop', 'Retail', '01933000000', '', '', '', '', '75.25'],
      ]),
      true,
    );
    expect(res.body.data).toEqual({ committed: true, total: 3, toCreate: 1, toUpdate: 2, errors: [] });
    expect(await Customer.findOne({ code: 'CUS-000001' }).lean()).toMatchObject({ name: 'Rahim Traders Ltd', type: 'DISTRIBUTOR', creditLimit: 100_000, openingDue: 50_000 });
    expect(await Customer.findOne({ code: 'CUS-000002' }).lean()).toMatchObject({ name: 'Karim Electric' });
    expect(await Customer.findOne({ code: 'CUS-000003' }).lean()).toMatchObject({ name: 'New shop', openingDue: 7525 });

    const { agent: manager } = await loginAs('MANAGER');
    const blocked = await upload(manager, '/api/customers/import', await xlsx(C, [['CUS-000002', 'Karim', 'Retail', '01822000000', '', '', '', '', '10']]));
    expect(blocked.body.data.errors).toEqual([{ row: 2, column: 'Opening due', message: 'Only Admin can set opening dues' }]);
    const same = await upload(manager, '/api/customers/import', await xlsx(C, [['CUS-000001', 'Rahim', 'Retail', '01711000001', '', '', '', '', '500']]));
    expect(same.body.data.errors).toEqual([]); // unchanged opening due is fine
  });

  it('export round-trips through import; the template has the headers only', async () => {
    const { agent } = await loginAs('ADMIN');
    await agent.post('/api/customers').set(CSRF).send({ ...retail, openingDue: '10' });
    const res = await agent.get('/api/customers/export').buffer(true).responseType('blob');
    const body: unknown = res.body;
    if (!Buffer.isBuffer(body)) throw new Error('no file');
    const again = await upload(agent, '/api/customers/import', body);
    expect(again.body.data).toMatchObject({ toCreate: 0, toUpdate: 1, errors: [] });
    const template = await agent.get('/api/customers/export?template=true').buffer(true).responseType('blob');
    const t: unknown = template.body;
    if (!Buffer.isBuffer(t)) throw new Error('no file');
    const copy = new ArrayBuffer(t.byteLength);
    new Uint8Array(copy).set(t);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(copy);
    expect(wb.worksheets[0]?.getRow(1).values).toEqual([undefined, ...C]);
    expect(wb.worksheets[0]?.rowCount).toBe(1);
  });

  it('suppliers: a phone shared by two suppliers needs the code', async () => {
    const { agent } = await loginAs('ADMIN');
    await agent.post('/api/suppliers').set(CSRF).send({ name: 'A', phone: '01911000000' });
    await agent.post('/api/suppliers').set(CSRF).send({ name: 'B', phone: '01911000000' });
    const res = await upload(
      agent,
      '/api/suppliers/import',
      await xlsx(S, [
        ['', 'Who?', '01911000000', '', '', ''],
        ['SUP-000002', 'B Traders', '01911000000', '', 'Kushtia', '2000'],
        ['', 'New supplier', '', '', '', ''],
      ]),
    );
    expect(res.body.data.errors).toEqual([{ row: 2, column: 'Phone', message: 'More than one supplier has this phone; put the code in the row.' }]);
    const fixed = await upload(
      agent,
      '/api/suppliers/import',
      await xlsx(S, [
        ['SUP-000002', 'B Traders', '01911000000', '', 'Kushtia', '2000'],
        ['', 'New supplier', '', '', '', ''],
      ]),
      true,
    );
    expect(fixed.body.data).toMatchObject({ committed: true, toCreate: 1, toUpdate: 1 });
    expect(await Supplier.findOne({ code: 'SUP-000003' }).lean()).toMatchObject({ name: 'New supplier' });
    expect(await Supplier.findOne({ code: 'SUP-000002' }).lean()).toMatchObject({ openingPayable: 200_000, address: 'Kushtia' });
  });
});
