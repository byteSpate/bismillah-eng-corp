import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { Product } from '../src/modules/products/product.model';
import { Unit, ensureDefaultUnits } from '../src/modules/units/unit.model';
import { z } from 'zod';
import { CSRF, loginAs, useTestDb } from './helpers';

const productListBody = z.object({ data: z.array(z.object({ code: z.string() })) });

useTestDb();

async function master(
  agent: TestAgent,
  path: '/api/categories' | '/api/units',
  body: object,
): Promise<string> {
  const res = await agent.post(path).set(CSRF).send(body);
  if (res.status !== 201) throw new Error(`${path}: ${res.status} ${JSON.stringify(res.body)}`);
  return String(res.body.data.id);
}

async function catalog(agent: TestAgent) {
  const cable = await master(agent, '/api/categories', { name: 'Cable' });
  const switches = await master(agent, '/api/categories', { name: 'Switch' });
  const metre = await master(agent, '/api/units', { name: 'Metre', shortName: 'm', allowDecimals: true });
  const piece = await master(agent, '/api/units', { name: 'Piece', shortName: 'pcs', allowDecimals: false });
  return { cable, switches, metre, piece };
}

function product(ids: { categoryId: string; unitId: string }, over: Record<string, string> = {}) {
  return {
    code: 'cb-1.5',
    name: 'BRB Cable 1.5 rm',
    buyPrice: '20.50',
    shopPrice: '28',
    wholesalePrice: '25.75',
    minStock: '100.5',
    ...ids,
    ...over,
  };
}

describe('FR-A1-05 categories and units are managed lists', () => {
  it('Admin and Manager create and rename; names are unique regardless of case', async () => {
    const { agent } = await loginAs('MANAGER');
    const id = await master(agent, '/api/categories', { name: 'Lights' });
    const dup = await agent.post('/api/categories').set(CSRF).send({ name: 'LIGHTS' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].path).toBe('name');
    const renamed = await agent.patch(`/api/categories/${id}`).set(CSRF).send({ name: 'Lighting' });
    expect(renamed.body.data).toMatchObject({ name: 'Lighting', isActive: true, productCount: 0 });
    expect(await AuditLog.countDocuments({ entity: 'Category' })).toBe(2);
  });

  it('Showroom staff can read the lists but not change them', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    await master(admin, '/api/units', { name: 'Box', shortName: 'box', allowDecimals: false });
    const { agent } = await loginAs('SHOWROOM_STAFF');
    expect((await agent.get('/api/units')).body.data).toHaveLength(1);
    expect((await agent.post('/api/categories').set(CSRF).send({ name: 'X' })).status).toBe(403);
    expect(
      (await agent.post('/api/units').set(CSRF).send({ name: 'Y', shortName: 'y', allowDecimals: false }))
        .status,
    ).toBe(403);
  });

  it('a used category or unit cannot be deleted; an unused one can', async () => {
    const { agent } = await loginAs('ADMIN');
    const ids = await catalog(agent);
    await agent
      .post('/api/products')
      .set(CSRF)
      .send(product({ categoryId: ids.cable, unitId: ids.metre }));
    const blocked = await agent.delete(`/api/categories/${ids.cable}`).set(CSRF);
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.message).toMatch(/1 product use/);
    expect((await agent.delete(`/api/units/${ids.metre}`).set(CSRF)).status).toBe(422);
    expect((await agent.delete(`/api/categories/${ids.switches}`).set(CSRF)).status).toBe(204);
    expect((await agent.delete(`/api/units/${ids.piece}`).set(CSRF)).status).toBe(204);
    const cats = await agent.get('/api/categories');
    expect(cats.body.data).toEqual([{ id: ids.cable, name: 'Cable', isActive: true, productCount: 1 }]);
  });

  it('the seed adds common units once (safe to rerun)', async () => {
    await ensureDefaultUnits();
    await ensureDefaultUnits();
    expect(await Unit.countDocuments()).toBeGreaterThanOrEqual(10);
    expect(await Unit.findOne({ shortName: 'm' }).lean()).toMatchObject({ allowDecimals: true });
    expect(await Unit.findOne({ shortName: 'pcs' }).lean()).toMatchObject({ allowDecimals: false });
  });
});

describe('FR-A1-01 product master', () => {
  it('creates a product from decimal strings and stores integers', async () => {
    const { agent } = await loginAs('ADMIN');
    const ids = await catalog(agent);
    const res = await agent
      .post('/api/products')
      .set(CSRF)
      .send(product({ categoryId: ids.cable, unitId: ids.metre }));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      code: 'CB-1.5',
      category: { id: ids.cable, name: 'Cable' },
      unit: { id: ids.metre, shortName: 'm', allowDecimals: true },
      buyPrice: '20.50',
      shopPrice: '28.00',
      wholesalePrice: '25.75',
      minStock: '100.500',
      stockQty: '0.000',
      avgCost: '0.0000',
      lowStock: true, // no stock yet, min stock 100.5
      isActive: true,
    });
    const stored = await Product.findOne({ code: 'CB-1.5' }).lean();
    expect(stored).toMatchObject({
      buyPrice: 2050,
      shopPrice: 2800,
      minStock: 100_500,
      nameLower: 'brb cable 1.5 rm',
    });
  });

  it('codes are unique regardless of case', async () => {
    const { agent } = await loginAs('ADMIN');
    const ids = await catalog(agent);
    const body = product({ categoryId: ids.cable, unitId: ids.metre });
    await agent.post('/api/products').set(CSRF).send(body);
    const dup = await agent
      .post('/api/products')
      .set(CSRF)
      .send({ ...body, code: 'CB-1.5', name: 'Other' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].path).toBe('code');
  });

  it('rejects an inactive category or unit, and bad prices', async () => {
    const { agent } = await loginAs('ADMIN');
    const ids = await catalog(agent);
    await agent.patch(`/api/categories/${ids.switches}`).set(CSRF).send({ isActive: false });
    const inactive = await agent
      .post('/api/products')
      .set(CSRF)
      .send(product({ categoryId: ids.switches, unitId: ids.piece }, { minStock: '2' }));
    expect(inactive.status).toBe(400);
    expect(inactive.body.error.details[0].path).toBe('categoryId');
    const negative = await agent
      .post('/api/products')
      .set(CSRF)
      .send(product({ categoryId: ids.cable, unitId: ids.metre }, { shopPrice: '-5' }));
    expect(negative.status).toBe(400);
  });

  it('Showroom staff see products without cost fields and cannot write', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const ids = await catalog(admin);
    const created = await admin
      .post('/api/products')
      .set(CSRF)
      .send(product({ categoryId: ids.cable, unitId: ids.metre }));
    const { agent } = await loginAs('SHOWROOM_STAFF');
    const list = await agent.get('/api/products');
    expect(list.body.data[0]).toMatchObject({
      code: 'CB-1.5',
      buyPrice: null,
      avgCost: null,
      shopPrice: '28.00',
    });
    expect((await agent.get(`/api/products/${created.body.data.id}`)).body.data.buyPrice).toBeNull();
    expect(
      (await agent.patch(`/api/products/${created.body.data.id}`).set(CSRF).send({ name: 'x' })).status,
    ).toBe(403);
    expect((await agent.get('/api/products/export')).status).toBe(403);
  });

  it('a product with stock keeps its unit; deactivating hides it from the lookup', async () => {
    const { agent } = await loginAs('ADMIN');
    const ids = await catalog(agent);
    const created = await agent
      .post('/api/products')
      .set(CSRF)
      .send(product({ categoryId: ids.cable, unitId: ids.metre }));
    const id = String(created.body.data.id);
    await Product.updateOne({ _id: id }, { stockQty: 5000 }); // stands in for StockService
    const change = await agent
      .patch(`/api/products/${id}`)
      .set(CSRF)
      .send({ unitId: ids.piece, minStock: '1' });
    expect(change.status).toBe(422);
    expect(
      (await agent.patch(`/api/products/${id}`).set(CSRF).send({ isActive: false })).body.data.isActive,
    ).toBe(false);
    expect((await agent.get('/api/products/lookup?q=cb')).body.data).toEqual([]);
  });
});

describe('FR-A1-02 fractional quantities follow the unit', () => {
  it('a whole-number unit rejects a fractional min stock', async () => {
    const { agent } = await loginAs('ADMIN');
    const ids = await catalog(agent);
    const res = await agent
      .post('/api/products')
      .set(CSRF)
      .send(product({ categoryId: ids.switches, unitId: ids.piece }, { minStock: '1.5' }));
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      { path: 'minStock', message: 'pcs is counted in whole numbers' },
    ]);
  });

  it("a unit can't stop allowing decimals while a product holds a fractional quantity", async () => {
    const { agent } = await loginAs('ADMIN');
    const ids = await catalog(agent);
    await agent
      .post('/api/products')
      .set(CSRF)
      .send(product({ categoryId: ids.cable, unitId: ids.metre }));
    const res = await agent.patch(`/api/units/${ids.metre}`).set(CSRF).send({ allowDecimals: false });
    expect(res.status).toBe(422);
    await Product.updateMany({}, { minStock: 100_000 });
    expect(
      (await agent.patch(`/api/units/${ids.metre}`).set(CSRF).send({ allowDecimals: false })).status,
    ).toBe(200);
  });
});

describe('FR-A1-03 search and filters', () => {
  it('searches code prefix and name, filters by category, low stock and status', async () => {
    const { agent } = await loginAs('MANAGER');
    const ids = await catalog(agent);
    const cable = { categoryId: ids.cable, unitId: ids.metre };
    const sw = { categoryId: ids.switches, unitId: ids.piece };
    await agent.post('/api/products').set(CSRF).send(product(cable));
    await agent
      .post('/api/products')
      .set(CSRF)
      .send(product(cable, { code: 'CB-2.5', name: 'BRB Cable 2.5 rm' }));
    await agent
      .post('/api/products')
      .set(CSRF)
      .send(product(sw, { code: 'SW-1', name: 'One-gang switch', minStock: '10' }));
    await Product.updateOne({ code: 'SW-1' }, { stockQty: 4000 });
    await Product.updateOne({ code: 'CB-1.5' }, { stockQty: 500_000 });

    const codes = (body: unknown) => productListBody.parse(body).data.map((p) => p.code);
    expect(codes((await agent.get('/api/products?q=cb-')).body)).toEqual(['CB-1.5', 'CB-2.5']);
    expect(codes((await agent.get('/api/products?q=gang')).body)).toEqual(['SW-1']);
    expect(codes((await agent.get(`/api/products?categoryId=${ids.switches}`)).body)).toEqual(['SW-1']);
    // CB-2.5 has no stock and a min stock, so it is low too.
    expect(codes((await agent.get('/api/products?lowStock=true')).body)).toEqual(['CB-2.5', 'SW-1']);
    expect((await agent.get('/api/products?q=(')).status).toBe(200); // regex characters are escaped
  });

  it('lookup returns the chosen price tier, exact code first, at most 20', async () => {
    const { agent } = await loginAs('ADMIN');
    const ids = await catalog(agent);
    const cable = { categoryId: ids.cable, unitId: ids.metre };
    await agent
      .post('/api/products')
      .set(CSRF)
      .send(product(cable, { code: 'CB-10', name: 'Cable 10 rm' }));
    await agent
      .post('/api/products')
      .set(CSRF)
      .send(product(cable, { code: 'CB-1', name: 'Cable 1 rm' }));
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    const shop = await staff.get('/api/products/lookup?q=cb-1');
    expect(shop.body.data.map((p: { code: string }) => p.code)).toEqual(['CB-1', 'CB-10']);
    expect(shop.body.data[0]).toMatchObject({
      price: '28.00',
      unit: { shortName: 'm', allowDecimals: true },
      stockQty: '0.000',
    });
    const wholesale = await staff.get('/api/products/lookup?q=cb-1&tier=WHOLESALE');
    expect(wholesale.body.data[0].price).toBe('25.75');
    expect((await staff.get('/api/products/lookup?q=')).status).toBe(400);
  });
});
