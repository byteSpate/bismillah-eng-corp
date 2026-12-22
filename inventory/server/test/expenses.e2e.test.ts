import type TestAgent from 'supertest/lib/agent';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { todayBizDate } from '@shared/dates';
import { categoryViewSchema } from '@shared/schemas/expenses';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { ExpenseCategory, ensureExpenseCategories } from '../src/modules/expenses/expense.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();
beforeEach(async () => {
  await ensureExpenseCategories();
});

let keySeq = 0;
const key = () => `exp-${String(++keySeq).padStart(5, '0')}`;
const post = (agent: TestAgent, body: object) =>
  agent.post('/api/expenses').set(CSRF).set('Idempotency-Key', key()).send(body);
const category = async (agent: TestAgent, name: string): Promise<string> => {
  const res = await agent.post('/api/expense-categories').set(CSRF).send({ name });
  expect(res.status).toBe(201);
  return String(res.body.data.id);
};
const categoriesOf = async (agent: TestAgent) =>
  z.array(categoryViewSchema).parse((await agent.get('/api/expense-categories')).body.data);

describe('M6 Inventory expenses', () => {
  it('FR-A8-01 Showroom staff get 403 on every expense route; a Manager can’t void', async () => {
    const id = '0123456789abcdef01234567';
    const routes: [string, string][] = [
      ['get', '/api/expense-categories'],
      ['post', '/api/expense-categories'],
      ['patch', `/api/expense-categories/${id}`],
      ['get', '/api/expenses'],
      ['get', `/api/expenses/${id}`],
      ['post', '/api/expenses'],
      ['post', `/api/expenses/${id}/void`],
    ];
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    for (const [method, path] of routes) {
      const res =
        method === 'get'
          ? await staff.get(path)
          : await staff[method === 'patch' ? 'patch' : 'post'](path)
              .set(CSRF)
              .set('Idempotency-Key', key())
              .send({});
      expect(res.status, `${method.toUpperCase()} ${path}`).toBe(403);
    }
    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.get('/api/expenses')).status).toBe(200);
    const voided = await manager.post(`/api/expenses/${id}/void`).set(CSRF).send({ reason: 'Entered twice' });
    expect(voided.status).toBe(403);
  });

  it('FR-A8-01 the five starting categories are seeded once and are ordinary', async () => {
    const { agent: manager } = await loginAs('MANAGER');
    expect((await categoriesOf(manager)).map((c) => [c.name, c.isSystem, c.isActive])).toEqual([
      ['Others', false, true],
      ['Rent', false, true],
      ['Salary', false, true],
      ['Transport', false, true],
      ['Utilities', false, true],
    ]);
    const salary = String((await ExpenseCategory.findOne({ name: 'Salary' }).lean())?._id);
    const renamed = await manager
      .patch(`/api/expense-categories/${salary}`)
      .set(CSRF)
      .send({ name: 'Wages' });
    expect(renamed.status).toBe(200);
    const others = String((await ExpenseCategory.findOne({ name: 'Others' }).lean())?._id);
    await manager.patch(`/api/expense-categories/${others}`).set(CSRF).send({ isActive: false });

    // The seed runs again (every deploy): the rename and the switch-off stay
    await ensureExpenseCategories();
    expect((await categoriesOf(manager)).map((c) => [c.name, c.isActive])).toEqual([
      ['Rent', true],
      ['Transport', true],
      ['Utilities', true],
      ['Wages', true],
      ['Others', false],
    ]);
  });

  it('FR-A8-01 categories: add, rename, switch off; names are unique', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const shop = await category(admin, 'Shop repairs');
    expect(
      (await admin.post('/api/expense-categories').set(CSRF).send({ name: 'Shop repairs' })).status,
    ).toBe(409);
    expect((await admin.post('/api/expense-categories').set(CSRF).send({ name: ' ' })).status).toBe(400);
    const renamed = await admin.patch(`/api/expense-categories/${shop}`).set(CSRF).send({ name: 'Repairs' });
    expect(renamed.body.data).toMatchObject({ name: 'Repairs', isSystem: false, isActive: true });
    expect(
      (await admin.patch(`/api/expense-categories/${shop}`).set(CSRF).send({ name: 'Rent' })).status,
    ).toBe(409);
    expect((await admin.patch(`/api/expense-categories/${shop}`).set(CSRF).send({})).status).toBe(400);
    const off = await admin.patch(`/api/expense-categories/${shop}`).set(CSRF).send({ isActive: false });
    expect(off.body.data.isActive).toBe(false);
  });

  it('FR-A8-01 record, list and void an expense; checks on date, amount, method and category', async () => {
    const { agent: manager } = await loginAs('MANAGER');
    const { agent: admin } = await loginAs('ADMIN');
    const rent = String((await ExpenseCategory.findOne({ name: 'Rent' }).lean())?._id);
    const off = await category(manager, 'Old');
    await manager.patch(`/api/expense-categories/${off}`).set(CSRF).send({ isActive: false });
    const today = todayBizDate();
    const base = { date: today, categoryId: rent, amount: '15000.50', method: 'CASH', note: 'December rent' };

    const bad = async (body: object, path: string) => {
      const res = await post(manager, { ...base, ...body });
      expect(res.status, path).toBe(400);
      expect(res.body.error.details[0].path).toBe(path);
    };
    await bad({ date: '2999-01-01' }, 'date');
    await bad({ amount: '0' }, 'amount');
    await bad({ amount: '-5' }, 'amount');
    await bad({ method: 'CREDIT_BALANCE' }, 'method');
    await bad({ categoryId: off }, 'categoryId');
    await bad({ categoryId: '0123456789abcdef01234567' }, 'categoryId');

    const made = await post(manager, base);
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({
      amount: '15000.50',
      method: 'CASH',
      note: 'December rent',
      status: 'ACTIVE',
      category: { name: 'Rent', isSystem: false },
    });
    expect(made.body.data.expenseNo).toMatch(new RegExp(`^EXP-${today.slice(0, 4)}-\\d{6}$`));
    const salary = String((await ExpenseCategory.findOne({ name: 'Salary' }).lean())?._id);
    const second = await post(manager, {
      ...base,
      categoryId: salary,
      amount: '200',
      method: 'BKASH',
      note: undefined,
    });
    expect(second.status).toBe(201);

    expect((await manager.get('/api/expenses')).body.meta.total).toBe(2);
    expect((await manager.get('/api/expenses?method=BKASH')).body.data).toHaveLength(1);
    expect((await manager.get('/api/expenses?q=december')).body.data).toHaveLength(1);
    expect(
      (await manager.get(`/api/expenses?q=${String(made.body.data.expenseNo).slice(0, 8)}`)).body.meta.total,
    ).toBe(2);
    expect(
      (await manager.get(`/api/expenses?categoryId=${rent}&from=${today}&to=${today}`)).body.meta.total,
    ).toBe(1);

    const id = String(made.body.data.id);
    expect((await admin.post(`/api/expenses/${id}/void`).set(CSRF).send({ reason: 'x' })).status).toBe(400);
    const voided = await admin.post(`/api/expenses/${id}/void`).set(CSRF).send({ reason: 'Entered twice' });
    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', void: { reason: 'Entered twice' } });
    expect(
      (await admin.post(`/api/expenses/${id}/void`).set(CSRF).send({ reason: 'Entered twice' })).status,
    ).toBe(422);
    expect((await manager.get('/api/expenses?status=ACTIVE')).body.meta.total).toBe(1);
    expect((await manager.get(`/api/expenses/${id}`)).body.data.status).toBe('VOIDED');
    expect(await AuditLog.countDocuments({ entity: 'Expense' })).toBe(3);
  });
});
