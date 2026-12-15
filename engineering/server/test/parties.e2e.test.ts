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

const corporate = { name: 'Akij Steel Ltd', type: 'CORPORATE', phone: '01711000001' };

describe('FR-B7-01 Engineering customers (corporate and individual)', () => {
  it('Admin adds a customer with every field and an opening due; codes run ECUS-000001…', async () => {
    const { agent } = await loginAs('ADMIN');
    const res = await agent
      .post('/api/customers')
      .set(CSRF)
      .send({ ...corporate, email: 'Accounts@Akij.com', address: 'Tejgaon, Dhaka', binNo: '0012', openingDue: '1250.50' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      code: 'ECUS-000001',
      type: 'CORPORATE',
      email: 'accounts@akij.com',
      openingDue: '1250.50',
      balance: '0.00',
      isActive: true,
    });
    expect(res.body.data).not.toHaveProperty('creditLimit');
    const second = await agent.post('/api/customers').set(CSRF).send({ name: 'Mr Hasan', type: 'INDIVIDUAL' });
    expect(second.body.data).toMatchObject({ code: 'ECUS-000002', phone: null });
    expect((await agent.post('/api/customers').set(CSRF).send({ name: 'X', type: 'RETAIL' })).status).toBe(400);
    expect(await AuditLog.countDocuments({ entity: 'Customer', action: 'CREATE' })).toBe(2);
  });

  it('parties are Admin only: Manager and Employee get 403 everywhere', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const created = await admin.post('/api/customers').set(CSRF).send(corporate);
    const id = String(created.body.data.id);
    for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/customers')).status).toBe(403);
      expect((await agent.get(`/api/customers/${id}`)).status).toBe(403);
      expect((await agent.post('/api/customers').set(CSRF).send(corporate)).status).toBe(403);
      expect((await agent.patch(`/api/customers/${id}`).set(CSRF).send({ name: 'Y' })).status).toBe(403);
      expect((await agent.get('/api/suppliers')).status).toBe(403);
      expect((await agent.get(`/api/customers/${id}/ledger`)).status).toBe(403);
    }
  });

  it('companies may share a phone; edits clear optional fields; there is no delete, only deactivate', async () => {
    const { agent } = await loginAs('ADMIN');
    const a = await agent.post('/api/customers').set(CSRF).send(corporate);
    expect((await agent.post('/api/customers').set(CSRF).send({ ...corporate, name: 'Akij Cement Ltd' })).status).toBe(201);
    const id = String(a.body.data.id);
    const edit = await agent.patch(`/api/customers/${id}`).set(CSRF).send({ type: 'INDIVIDUAL', phone: '', isActive: false });
    expect(edit.body.data).toMatchObject({ type: 'INDIVIDUAL', phone: null, isActive: false });
    expect((await agent.delete(`/api/customers/${id}`).set(CSRF)).status).toBe(404);
  });

  it('searches name, phone and code, and filters by type and status', async () => {
    const { agent } = await loginAs('ADMIN');
    await agent.post('/api/customers').set(CSRF).send(corporate);
    await agent.post('/api/customers').set(CSRF).send({ name: 'Karim Hossain', type: 'INDIVIDUAL', phone: '01822000000' });
    const third = await agent.post('/api/customers').set(CSRF).send({ name: 'Summit Power', type: 'CORPORATE' });
    await agent.patch(`/api/customers/${third.body.data.id}`).set(CSRF).send({ isActive: false });

    expect(names((await agent.get('/api/customers?q=karim')).body)).toEqual(['Karim Hossain']);
    expect(names((await agent.get('/api/customers?q=01711')).body)).toEqual(['Akij Steel Ltd']);
    expect(names((await agent.get('/api/customers?q=ecus-000003')).body)).toEqual(['Summit Power']);
    expect(names((await agent.get('/api/customers?type=INDIVIDUAL')).body)).toEqual(['Karim Hossain']);
    expect(names((await agent.get('/api/customers?active=true')).body)).toEqual(['Akij Steel Ltd', 'Karim Hossain']);
  });
});

describe('FR-B7-01 Engineering suppliers and subcontractors', () => {
  it('Admin adds suppliers and subcontractors with an opening payable; codes run ESUP-000001…; phones may repeat', async () => {
    const { agent } = await loginAs('ADMIN');
    const a = await agent.post('/api/suppliers').set(CSRF).send({ name: 'BRB Cables', phone: '01911000000', address: 'Kushtia' });
    expect(a.body.data).toMatchObject({ code: 'ESUP-000001', isSubcontractor: false, openingPayable: '0.00', balance: '0.00' });
    const b = await agent.post('/api/suppliers').set(CSRF).send({ name: 'Rafiq Electric Works', phone: '01911000000', isSubcontractor: true, openingPayable: '20000' });
    expect(b.body.data).toMatchObject({ code: 'ESUP-000002', isSubcontractor: true, openingPayable: '20000.00' });
    expect(names((await agent.get('/api/suppliers?subcontractor=true')).body)).toEqual(['Rafiq Electric Works']);
    expect(names((await agent.get('/api/suppliers?subcontractor=false')).body)).toEqual(['BRB Cables']);
    const edit = await agent.patch(`/api/suppliers/${a.body.data.id}`).set(CSRF).send({ isSubcontractor: true });
    expect(edit.body.data.isSubcontractor).toBe(true);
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

describe('FR-B7-01 customer and supplier Excel import', () => {
  it('reports row errors in the dry run and saves nothing', async () => {
    const { agent } = await loginAs('ADMIN');
    await agent.post('/api/customers').set(CSRF).send(corporate);
    const file = await xlsx(C, [
      ['', 'Good one', 'Corporate', '01700000001', '', '', '', ''],
      ['', 'Bad type', 'Retail', '01700000002', '', '', '', ''],
      ['ECUS-000999', 'Unknown code', 'Corporate', '', '', '', '', ''],
      ['CUS-000001', 'Wrong prefix', 'Corporate', '', '', '', '', ''],
    ]);
    const res = await upload(agent, '/api/customers/import', file, true);
    expect(res.body.data).toMatchObject({ committed: false, total: 4, toCreate: 1, toUpdate: 0 });
    const errors = res.body.data.errors as { row: number; column: string }[];
    expect(errors.map((e) => [e.row, e.column])).toEqual([
      [3, 'Type'],
      [4, 'Code'],
      [5, 'Code'],
    ]);
    expect(await Customer.countDocuments()).toBe(1);
  });

  it('updates by code or phone, adds the rest with new codes', async () => {
    const { agent } = await loginAs('ADMIN');
    await agent.post('/api/customers').set(CSRF).send(corporate);
    await agent.post('/api/customers').set(CSRF).send({ name: 'Karim', type: 'INDIVIDUAL', phone: '01822000000' });
    const res = await upload(
      agent,
      '/api/customers/import',
      await xlsx(C, [
        ['ecus-000001', 'Akij Steel Mills Ltd', 'Corporate', '01711000001', '', 'Dhaka', '', '1,500'],
        ['', 'Karim Hossain', 'individual', '01822000000', '', '', '', ''],
        ['', 'New company', 'Corporate', '01933000000', '', '', '', '75.25'],
      ]),
      true,
    );
    expect(res.body.data).toEqual({ committed: true, total: 3, toCreate: 1, toUpdate: 2, errors: [] });
    expect(await Customer.findOne({ code: 'ECUS-000001' }).lean()).toMatchObject({ name: 'Akij Steel Mills Ltd', openingDue: 150_000 });
    expect(await Customer.findOne({ code: 'ECUS-000002' }).lean()).toMatchObject({ name: 'Karim Hossain' });
    expect(await Customer.findOne({ code: 'ECUS-000003' }).lean()).toMatchObject({ name: 'New company', openingDue: 7525 });
  });

  it('export round-trips through import; the template has the headers only', async () => {
    const { agent } = await loginAs('ADMIN');
    await agent.post('/api/customers').set(CSRF).send({ ...corporate, openingDue: '10' });
    const res = await agent.get('/api/customers/export').buffer(true).responseType('blob');
    const body: unknown = res.body;
    if (!Buffer.isBuffer(body)) throw new Error('no file');
    const again = await upload(agent, '/api/customers/import', body);
    expect(again.body.data).toMatchObject({ toCreate: 0, toUpdate: 1, errors: [] });
    const template = await agent.get('/api/suppliers/export?template=true').buffer(true).responseType('blob');
    const t: unknown = template.body;
    if (!Buffer.isBuffer(t)) throw new Error('no file');
    const copy = new ArrayBuffer(t.byteLength);
    new Uint8Array(copy).set(t);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(copy);
    expect(wb.worksheets[0]?.getRow(1).values).toEqual([undefined, ...S]);
    expect(wb.worksheets[0]?.rowCount).toBe(1);
  });

  it('suppliers: a shared phone needs the code; the Subcontractor column takes Yes or No', async () => {
    const { agent } = await loginAs('ADMIN');
    await agent.post('/api/suppliers').set(CSRF).send({ name: 'A', phone: '01911000000' });
    await agent.post('/api/suppliers').set(CSRF).send({ name: 'B', phone: '01911000000' });
    const res = await upload(
      agent,
      '/api/suppliers/import',
      await xlsx(S, [
        ['', 'Who?', '01911000000', '', '', '', ''],
        ['', 'Maybe', '', '', '', 'Perhaps', ''],
      ]),
    );
    expect(res.body.data.errors).toEqual([
      { row: 2, column: 'Phone', message: 'More than one supplier has this phone; put the code in the row.' },
      { row: 3, column: 'Subcontractor', message: 'Write Yes or No' },
    ]);
    const fixed = await upload(
      agent,
      '/api/suppliers/import',
      await xlsx(S, [
        ['ESUP-000002', 'B Works', '01911000000', '', 'Kushtia', 'Yes', '2000'],
        ['', 'New supplier', '', '', '', '', ''],
      ]),
      true,
    );
    expect(fixed.body.data).toMatchObject({ committed: true, toCreate: 1, toUpdate: 1 });
    expect(await Supplier.findOne({ code: 'ESUP-000003' }).lean()).toMatchObject({ name: 'New supplier', isSubcontractor: false });
    expect(await Supplier.findOne({ code: 'ESUP-000002' }).lean()).toMatchObject({ openingPayable: 200_000, address: 'Kushtia', isSubcontractor: true });
  });
});
