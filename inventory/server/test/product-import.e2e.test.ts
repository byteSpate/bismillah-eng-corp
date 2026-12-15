import ExcelJS from 'exceljs';
import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { PRODUCT_COLUMNS } from '@shared/schemas/catalog';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { Product } from '../src/modules/products/product.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const HEADERS = Object.values(PRODUCT_COLUMNS);
type Row = (string | number)[];

async function xlsx(rows: Row[], headers: readonly string[] = HEADERS): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Products');
  ws.addRow([...headers]);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function upload(agent: TestAgent, file: Buffer, commit = false) {
  return agent
    .post(`/api/products/import${commit ? '?commit=true' : ''}`)
    .set(CSRF)
    .attach('file', file, 'products.xlsx');
}

async function setup(agent: TestAgent): Promise<void> {
  await agent.post('/api/categories').set(CSRF).send({ name: 'Cable' });
  await agent.post('/api/units').set(CSRF).send({ name: 'Metre', shortName: 'm', allowDecimals: true });
  await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pcs', allowDecimals: false });
}

/** Downloads an .xlsx route and opens it. */
async function download(
  agent: TestAgent,
  path: string,
): Promise<{ status: number; bytes: Buffer; wb: ExcelJS.Workbook }> {
  const res = await agent.get(path).buffer(true).responseType('blob');
  const body: unknown = res.body;
  if (!Buffer.isBuffer(body)) throw new Error(`${path} did not return a file`);
  const copy = new ArrayBuffer(body.byteLength);
  new Uint8Array(copy).set(body);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(copy);
  return { status: res.status, bytes: body, wb };
}

describe('FR-A1-04 Excel import and export', () => {
  it('the dry run reports every row error and saves nothing, even when asked to commit', async () => {
    const { agent } = await loginAs('ADMIN');
    await setup(agent);
    const file = await xlsx([
      ['CB-1', 'Cable 1 rm', 'Cable', 'm', '20', '28', '25', '100.5'],
      ['cb-1', 'Same code again', 'Cable', 'm', '20', '28', '25', ''],
      ['SW-1', 'Switch', 'Switches', 'pcs', '50', '80', '70', '2'],
      ['SW-2', 'Switch 2', 'Cable', 'pcs', '-5', '80', '70', '1.5'],
      ['', 'No code', 'Cable', 'm', '1', '1', '1', '0'],
    ]);
    for (const commit of [false, true]) {
      const res = await upload(agent, file, commit);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ committed: false, total: 5, toCreate: 1, toUpdate: 0 });
      const errors = res.body.data.errors as { row: number; column: string | null; message: string }[];
      expect(errors.map((e) => [e.row, e.column])).toEqual([
        [3, 'Code'],
        [4, 'Category'],
        [5, 'Buy price'],
        [6, 'Code'],
      ]);
      expect(errors[0]?.message).toBe('Code CB-1 is also on row 2');
    }
    expect(await Product.countDocuments()).toBe(0);
  });

  it('commits new codes and updates existing ones, leaving stock alone', async () => {
    const { agent } = await loginAs('MANAGER');
    await setup(agent);
    await upload(agent, await xlsx([['CB-1', 'Cable 1 rm', 'Cable', 'm', '20', '28', '25', '10']]), true);
    await Product.updateOne({ code: 'CB-1' }, { stockQty: 7000 });
    const res = await upload(
      agent,
      await xlsx([
        ['CB-1', 'Cable 1 rm (BRB)', 'cable', 'Metre', '1,200.50', '30', '27', '10'],
        ['CB-2', 'Cable 2 rm', 'Cable', 'm', '30', '40', '35', ''],
      ]),
      true,
    );
    expect(res.body.data).toEqual({ committed: true, total: 2, toCreate: 1, toUpdate: 1, errors: [] });
    expect(await Product.findOne({ code: 'CB-1' }).lean()).toMatchObject({
      name: 'Cable 1 rm (BRB)',
      nameLower: 'cable 1 rm (brb)',
      buyPrice: 120_050,
      stockQty: 7000,
    });
    expect(await Product.findOne({ code: 'CB-2' }).lean()).toMatchObject({
      minStock: 0,
      stockQty: 0,
      isActive: true,
    });
    expect(await AuditLog.findOne({ action: 'IMPORT' }).lean()).toMatchObject({
      after: { created: 1, updated: 1 },
    });
  });

  it('rejects a sheet without the template columns, and files that are not xlsx', async () => {
    const { agent } = await loginAs('ADMIN');
    const wrong = await upload(agent, await xlsx([], ['Code', 'Name']));
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.message).toMatch(/missing these columns: Category, Unit/);
    const text = await agent
      .post('/api/products/import')
      .set(CSRF)
      .attach('file', Buffer.from('a,b'), 'products.csv');
    expect(text.status).toBe(400);
    expect((await agent.post('/api/products/import').set(CSRF)).status).toBe(400);
  });

  it('export round-trips through import, and the template has only the headers', async () => {
    const { agent } = await loginAs('ADMIN');
    await setup(agent);
    await upload(agent, await xlsx([['=CMD', 'Risky', 'Cable', 'm', '1', '2', '3', '0']]), true).then((r) => {
      expect(r.body.data.errors[0].column).toBe('Code'); // codes can't start with "="
    });
    await upload(
      agent,
      await xlsx([['CB-1', '=HYPERLINK("x")', 'Cable', 'm', '20', '28', '25', '1.25']]),
      true,
    );

    const exported = await download(agent, '/api/products/export');
    expect(exported.status).toBe(200);
    const ws = exported.wb.worksheets[0];
    expect(ws?.getRow(1).values).toEqual([undefined, ...HEADERS, 'Stock', 'Active']);
    expect(ws?.getRow(2).getCell(2).value).toBe(`'=HYPERLINK("x")`); // formula injection is escaped

    const again = await upload(agent, exported.bytes);
    expect(again.body.data).toMatchObject({ toCreate: 0, toUpdate: 1, errors: [] });

    const template = await download(agent, '/api/products/export?template=true');
    expect(template.wb.worksheets[0]?.rowCount).toBe(1);
  });
});

describe('NFR-1 / FR-A1-03 4,000 products', () => {
  it(
    'imports 4,000 products in under 30 s and searches them in under 300 ms',
    { timeout: 60_000 },
    async () => {
      const { agent } = await loginAs('ADMIN');
      await setup(agent);
      const rows: Row[] = Array.from({ length: 4000 }, (_, i) => [
        `P-${String(i).padStart(4, '0')}`,
        `Product number ${i}`,
        'Cable',
        i % 2 ? 'm' : 'pcs',
        '10',
        '12.50',
        '11',
        '5',
      ]);
      const started = Date.now();
      const res = await upload(agent, await xlsx(rows), true);
      expect(res.body.data).toMatchObject({ committed: true, toCreate: 4000 });
      expect(Date.now() - started).toBeLessThan(30_000);

      for (const path of [
        '/api/products/lookup?q=number 39',
        '/api/products/lookup?q=P-12',
        '/api/products?q=number&limit=50',
      ]) {
        const t0 = Date.now();
        const r = await agent.get(path);
        expect(r.status).toBe(200);
        expect(Date.now() - t0).toBeLessThan(300);
      }
    },
  );
});
