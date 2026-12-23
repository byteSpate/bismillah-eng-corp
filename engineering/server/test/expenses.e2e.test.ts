import type TestAgent from 'supertest/lib/agent';
import { beforeEach, describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { Expense, ExpenseCategory, ensureExpenseCategories } from '../src/modules/expenses/expense.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();
beforeEach(async () => {
  await ensureExpenseCategories();
});

let keySeq = 0;
const key = () => `exp-${String(++keySeq).padStart(5, '0')}`;
const post = (agent: TestAgent, body: object) =>
  agent.post('/api/expenses').set(CSRF).set('Idempotency-Key', key()).send(body);
const category = async (admin: TestAgent, name: string): Promise<string> => {
  const res = await admin.post('/api/expense-categories').set(CSRF).send({ name });
  expect(res.status).toBe(201);
  return String(res.body.data.id);
};

describe('M6 Engineering expenses', () => {
  it('FR-B7-03 Manager and Employee get 403 on every expense route', async () => {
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
    for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
      const { agent } = await loginAs(role);
      for (const [method, path] of routes) {
        const res =
          method === 'get'
            ? await agent.get(path)
            : await agent[method === 'patch' ? 'patch' : 'post'](path)
                .set(CSRF)
                .set('Idempotency-Key', key())
                .send({});
        expect(res.status, `${role} ${method.toUpperCase()} ${path}`).toBe(403);
      }
    }
  });

  it('FR-B7-03 categories: add, rename, switch off; names are unique; Salary stays as payroll left it', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const rent = await category(admin, 'Office rent');
    expect((await admin.post('/api/expense-categories').set(CSRF).send({ name: 'Office rent' })).status).toBe(
      409,
    );
    expect((await admin.post('/api/expense-categories').set(CSRF).send({ name: ' ' })).status).toBe(400);
    const renamed = await admin.patch(`/api/expense-categories/${rent}`).set(CSRF).send({ name: 'Rent' });
    expect(renamed.body.data).toMatchObject({ name: 'Rent', isSystem: false, isActive: true });
    await category(admin, 'Fuel');
    expect(
      (await admin.patch(`/api/expense-categories/${rent}`).set(CSRF).send({ name: 'Fuel' })).status,
    ).toBe(409);
    expect(
      (await admin.patch(`/api/expense-categories/${rent}`).set(CSRF).send({ isActive: false })).body.data
        .isActive,
    ).toBe(false);

    const salary = await ExpenseCategory.findOne({ name: 'Salary' }).lean();
    const locked = await admin
      .patch(`/api/expense-categories/${String(salary?._id)}`)
      .set(CSRF)
      .send({ name: 'Wages' });
    expect(locked.status).toBe(422);
    const list = await admin.get('/api/expense-categories');
    expect(list.body.data.map((c: { name: string; isActive: boolean }) => [c.name, c.isActive])).toEqual([
      ['Fuel', true],
      ['Salary', true],
      ['Rent', false],
    ]);
  });

  it('FR-B7-03 record, list and void an expense; checks on date, amount, method and category', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const fuel = await category(admin, 'Fuel');
    const off = await category(admin, 'Old');
    await admin.patch(`/api/expense-categories/${off}`).set(CSRF).send({ isActive: false });
    const salary = String((await ExpenseCategory.findOne({ name: 'Salary' }).lean())?._id);
    const today = todayBizDate();
    const base = {
      date: today,
      categoryId: fuel,
      amount: '1500.50',
      method: 'CASH',
      note: 'Generator diesel',
    };

    const bad = async (body: object, path: string) => {
      const res = await post(admin, { ...base, ...body });
      expect(res.status, path).toBe(400);
      expect(res.body.error.details[0].path).toBe(path);
    };
    await bad({ date: '2999-01-01' }, 'date');
    await bad({ amount: '0' }, 'amount');
    await bad({ amount: '-5' }, 'amount');
    await bad({ method: 'CREDIT_BALANCE' }, 'method');
    await bad({ categoryId: off }, 'categoryId');
    await bad({ categoryId: salary }, 'categoryId');
    await bad({ categoryId: '0123456789abcdef01234567' }, 'categoryId');

    const made = await post(admin, base);
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({
      amount: '1500.50',
      method: 'CASH',
      note: 'Generator diesel',
      status: 'ACTIVE',
      payrollRun: null,
      category: { name: 'Fuel', isSystem: false },
    });
    expect(made.body.data.expenseNo).toMatch(new RegExp(`^EEX-${today.slice(0, 4)}-\\d{6}$`));
    const second = await post(admin, { ...base, amount: '200', method: 'BKASH', note: undefined });
    expect(second.status).toBe(201);

    const all = await admin.get('/api/expenses');
    expect(all.body.meta.total).toBe(2);
    expect((await admin.get('/api/expenses?method=BKASH')).body.data).toHaveLength(1);
    expect((await admin.get('/api/expenses?q=diesel')).body.data).toHaveLength(1);
    expect(
      (await admin.get(`/api/expenses?q=${String(made.body.data.expenseNo).slice(0, 8)}`)).body.meta.total,
    ).toBe(2);
    expect(
      (await admin.get(`/api/expenses?categoryId=${fuel}&from=${today}&to=${today}`)).body.meta.total,
    ).toBe(2);

    const id = String(made.body.data.id);
    expect((await admin.post(`/api/expenses/${id}/void`).set(CSRF).send({ reason: 'x' })).status).toBe(400);
    const voided = await admin.post(`/api/expenses/${id}/void`).set(CSRF).send({ reason: 'Entered twice' });
    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', void: { reason: 'Entered twice' } });
    expect(
      (await admin.post(`/api/expenses/${id}/void`).set(CSRF).send({ reason: 'Entered twice' })).status,
    ).toBe(422);
    expect((await admin.get('/api/expenses?status=ACTIVE')).body.meta.total).toBe(1);
    expect(await AuditLog.countDocuments({ entity: 'Expense' })).toBe(3);
  });

  it('FR-B7-03 new numbers are EEX; an expense issued as EXP keeps its number', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const fuel = await category(admin, 'Fuel');
    const today = todayBizDate();
    const year = today.slice(0, 4);
    const old = `EXP-${year}-000007`;
    await Expense.create({ expenseNo: old, date: today, category: fuel, amount: 5000, method: 'CASH' });

    const made = await post(admin, { date: today, categoryId: fuel, amount: '80', method: 'CASH' });
    expect(made.status).toBe(201);
    expect(made.body.data.expenseNo).toBe(`EEX-${year}-000001`);

    const found = await admin.get(`/api/expenses?q=${old}`);
    expect(found.body.data).toHaveLength(1);
    expect(found.body.data[0]).toMatchObject({ expenseNo: old, amount: '50.00' });
  });

  it('FR-B6-04 a paid payroll month shows as its Salary expense and can’t be voided here', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const salary = await ExpenseCategory.findOne({ name: 'Salary' }).lean();
    const [y, m] = todayBizDate().split('-').map(Number);
    const month = new Date(Date.UTC(y ?? 0, (m ?? 1) - 2, 1)).toISOString().slice(0, 7);
    const emp = await admin
      .post('/api/employees')
      .set(CSRF)
      .send({
        name: 'Rafiq Hasan',
        phone: '01912345678',
        designation: 'Technician',
        workUnit: 'ENGINEERING',
        employmentType: 'PERMANENT',
        gender: 'MALE',
        joinDate: '2025-01-01',
      });
    await admin
      .put(`/api/salary-structures/${String(emp.body.data.id)}`)
      .set(CSRF)
      .send({ basic: '20000', effectiveFrom: '2025-01-01', components: [] });
    const run = await admin.post('/api/payroll-runs').set(CSRF).send({ month });
    const runId = String(run.body.data.id);
    await admin.post(`/api/payroll-runs/${runId}/approve`).set(CSRF);
    expect(
      (
        await admin
          .post(`/api/payroll-runs/${runId}/mark-paid`)
          .set(CSRF)
          .send({ date: todayBizDate(), method: 'BANK' })
      ).status,
    ).toBe(200);

    const listed = await admin.get(`/api/expenses?categoryId=${String(salary?._id)}`);
    expect(listed.body.data).toHaveLength(1);
    expect(listed.body.data[0]).toMatchObject({
      category: { name: 'Salary', isSystem: true },
      payrollRun: { id: runId, month },
      method: 'BANK',
    });
    const res = await admin
      .post(`/api/expenses/${String(listed.body.data[0].id)}/void`)
      .set(CSRF)
      .send({ reason: 'Try it' });
    expect(res.status).toBe(422);
    expect(await Expense.countDocuments({ status: 'ACTIVE' })).toBe(1);
  });
});
