import type TestAgent from 'supertest/lib/agent';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { todayBizDate } from '@shared/dates';
import { runViewSchema, type RunLineView } from '@shared/schemas/payroll';
import { Attendance } from '../src/modules/attendance/attendance.model';
import { Expense, ExpenseCategory } from '../src/modules/expenses/expense.model';
import { LeaveRequest, LeaveType, ensureLeaveTypes } from '../src/modules/leave/leave.model';
import { Notification } from '../src/modules/notifications/notification.model';
import { lineMoney, prorate } from '../src/modules/payroll/payroll-calc';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();
beforeEach(async () => {
  await ensureLeaveTypes();
});

/** Last month: every day is in the past. */
const MONTH = (() => {
  const [y, m] = todayBizDate().split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 0, (m ?? 1) - 2, 1));
  return d.toISOString().slice(0, 7);
})();
const DAYS = (() => {
  const [y, m] = MONTH.split('-').map(Number);
  return new Date(Date.UTC(y ?? 0, m ?? 1, 0)).getUTCDate();
})();
const day = (n: number): string => `${MONTH}-${String(n).padStart(2, '0')}`;
/** Workdays (not Friday, the default weekend) of the month, in order. */
const WORKDAYS = Array.from({ length: DAYS }, (_, i) => day(i + 1)).filter(
  (d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 5,
);

let phone = 0;
const employee = async (admin: TestAgent, name: string, extra: object = {}): Promise<string> => {
  phone += 1;
  const res = await admin
    .post('/api/employees')
    .set(CSRF)
    .send({
      name,
      phone: `0191${String(1_000_000 + phone)}`,
      designation: 'Technician',
      workUnit: 'ENGINEERING',
      employmentType: 'PERMANENT',
      gender: 'MALE',
      joinDate: '2025-01-01',
      ...extra,
    });
  expect(res.status).toBe(201);
  return String(res.body.data.id);
};
const structure = {
  basic: '30000',
  effectiveFrom: '2025-01-01',
  components: [
    { kind: 'ALLOWANCE', name: 'House rent', amount: '5000' },
    { kind: 'DEDUCTION', name: 'Advance', amount: '1000' },
  ],
};
/** A run as the API answers it: checked, so the test never reads an untyped body. */
const runBody = z.object({ data: runViewSchema });
type Line = RunLineView;
const lineOf = (body: unknown, id: string): Line | undefined =>
  runBody.parse(body).data.lines.find((l) => l.employee.id === id);

describe('M5 payroll calc', () => {
  it('FR-B6-03 pro-rates part months and deducts absent and unpaid days from gross', () => {
    expect(prorate(3_000_000, 30, 30)).toBe(3_000_000);
    expect(prorate(3_000_000, 15, 30)).toBe(1_500_000);
    expect(prorate(100, 1, 3)).toBe(33);
    const s = {
      basic: 3_000_000,
      components: [
        { kind: 'ALLOWANCE' as const, name: 'House', amount: 600_000 },
        { kind: 'DEDUCTION' as const, name: 'Advance', amount: 100_000 },
      ],
    };
    const full = lineMoney(s, { employed: 30, inMonth: 30, absent: 2, unpaidLeave: 0.5 }, true, 50_000);
    expect(full).toMatchObject({
      basic: 3_000_000,
      allowancesTotal: 600_000,
      deductionsTotal: 100_000,
      gross: 3_600_000,
      absenceDeduction: 300_000,
    });
    expect(full.net).toBe(3_600_000 - 100_000 - 300_000 + 50_000);
    expect(
      lineMoney(s, { employed: 30, inMonth: 30, absent: 2, unpaidLeave: 0 }, false, 0).absenceDeduction,
    ).toBe(0);
    const half = lineMoney(s, { employed: 15, inMonth: 30, absent: 0, unpaidLeave: 0 }, true, 0);
    expect(half).toMatchObject({
      basic: 1_500_000,
      gross: 1_800_000,
      deductionsTotal: 50_000,
      net: 1_750_000,
    });
  });
});

describe('M5 payroll', () => {
  it('FR-B6-01 Manager and Employee get 403 on every payroll route', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const id = await employee(admin, 'Rafiq Hasan');
    const run = '0123456789abcdef01234567';
    const routes: [string, string][] = [
      ['get', '/api/salary-structures'],
      ['get', `/api/salary-structures/${id}`],
      ['put', `/api/salary-structures/${id}`],
      ['get', '/api/payroll-runs'],
      ['post', '/api/payroll-runs'],
      ['get', `/api/payroll-runs/${run}`],
      ['patch', `/api/payroll-runs/${run}/lines/${id}`],
      ['post', `/api/payroll-runs/${run}/regenerate`],
      ['post', `/api/payroll-runs/${run}/approve`],
      ['post', `/api/payroll-runs/${run}/mark-paid`],
      ['get', `/api/payroll-runs/${run}/pay-sheet.pdf`],
      ['get', `/api/payroll-runs/${run}/payslips.pdf`],
      ['get', `/api/payroll-runs/${run}/export.xlsx`],
      ['get', '/api/settings/payroll'],
      ['put', '/api/settings/payroll'],
    ];
    for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
      const { agent } = await loginAs(role);
      for (const [method, path] of routes) {
        const res = await (method === 'get'
          ? agent.get(path)
          : agent[method as 'post' | 'put' | 'patch'](path).set(CSRF).send({}));
        expect(res.status, `${role} ${method.toUpperCase()} ${path}`).toBe(403);
      }
    }
  });

  it('FR-B6-02 Admin sets basic, allowances and deductions per employee', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const id = await employee(admin, 'Rafiq Hasan');
    const none = await admin.get(`/api/salary-structures/${id}`);
    expect(none.body.data.structure).toBeNull();
    const res = await admin.put(`/api/salary-structures/${id}`).set(CSRF).send(structure);
    expect(res.status).toBe(200);
    expect(res.body.data.structure).toMatchObject({ basic: '30000.00', gross: '35000.00', net: '34000.00' });
    const list = await admin.get('/api/salary-structures');
    expect(list.body.data).toHaveLength(1);
    expect(
      (
        await admin
          .put(`/api/salary-structures/${id}`)
          .set(CSRF)
          .send({ ...structure, components: [{ kind: 'DEDUCTION', name: 'Loan', amount: '99999' }] })
      ).status,
    ).toBe(400);
    expect(
      (
        await admin
          .put(`/api/salary-structures/${id}`)
          .set(CSRF)
          .send({ ...structure, basic: '0' })
      ).status,
    ).toBe(400);
    expect(
      (await admin.put('/api/salary-structures/0123456789abcdef01234567').set(CSRF).send(structure)).status,
    ).toBe(404);
  });

  it('FR-B6-03 FR-B6-04 open a month from attendance and leave, adjust, regenerate, approve, mark paid, print; no one is notified', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const rafiq = await employee(admin, 'Rafiq Hasan');
    const joiner = await employee(admin, 'Babul Mia', { joinDate: day(16) });
    await employee(admin, 'No Salary');
    for (const id of [rafiq, joiner])
      expect((await admin.put(`/api/salary-structures/${id}`).set(CSRF).send(structure)).status).toBe(200);
    const [a1, a2, l1, u1] = WORKDAYS;
    await Attendance.insertMany([
      { employee: rafiq, date: a1, status: 'ABSENT', source: 'SYSTEM', approval: 'NOT_REQUIRED' },
      { employee: rafiq, date: a2, status: 'ABSENT', source: 'SYSTEM', approval: 'NOT_REQUIRED' },
      {
        employee: rafiq,
        date: l1,
        status: 'LATE',
        source: 'SELF',
        approval: 'PENDING',
        checkInAt: new Date(`${l1 ?? ''}T04:00:00Z`),
      },
    ]);
    const unpaid = await LeaveType.findOne({ code: 'UNPAID' }).lean();
    await LeaveRequest.create({
      employee: rafiq,
      leaveType: unpaid?._id,
      startDate: u1,
      endDate: u1,
      chargedDays: 1,
      status: 'APPROVED',
    });

    expect((await admin.post('/api/payroll-runs').set(CSRF).send({ month: '2999-01' })).status).toBe(400);
    const open = await admin.post('/api/payroll-runs').set(CSRF).send({ month: MONTH });
    expect(open.status).toBe(201);
    expect(open.body.data).toMatchObject({
      month: MONTH,
      state: 'DRAFT',
      daysInMonth: DAYS,
      lineCount: 2,
      pendingApprovals: 1,
    });
    expect(open.body.data.skipped.map((e: { name: string }) => e.name)).toEqual(['No Salary']);
    const r = lineOf(open.body, rafiq);
    // 35,000 gross − 1,000 advance − 35,000 ÷ days × 3 (2 absent + 1 unpaid)
    const ded = Math.round((3_500_000 * 3) / DAYS);
    expect(r).toMatchObject({
      employedDays: DAYS,
      absentDays: 2,
      unpaidLeaveDays: 1,
      lateDays: 1,
      gross: '35000.00',
    });
    expect(r?.absenceDeduction).toBe((ded / 100).toFixed(2));
    expect(r?.net).toBe(((3_400_000 - ded) / 100).toFixed(2));
    const j = lineOf(open.body, joiner);
    expect(j?.employedDays).toBe(DAYS - 15);
    expect(j?.gross).toBe(
      (
        Math.round((3_000_000 * (DAYS - 15)) / DAYS) / 100 +
        Math.round((500_000 * (DAYS - 15)) / DAYS) / 100
      ).toFixed(2),
    );
    expect((await admin.post('/api/payroll-runs').set(CSRF).send({ month: MONTH })).status).toBe(409);

    const runId = String(open.body.data.id);
    expect(
      (await admin.patch(`/api/payroll-runs/${runId}/lines/${rafiq}`).set(CSRF).send({ adjustment: '500' }))
        .status,
    ).toBe(400);
    const adj = await admin
      .patch(`/api/payroll-runs/${runId}/lines/${rafiq}`)
      .set(CSRF)
      .send({ adjustment: '500', adjustmentNote: 'Overtime' });
    expect(adj.status).toBe(200);
    expect(lineOf(adj.body, rafiq)?.net).toBe(((3_450_000 - ded) / 100).toFixed(2));
    expect(
      (
        await admin
          .patch(`/api/payroll-runs/${runId}/lines/${rafiq}`)
          .set(CSRF)
          .send({ adjustment: '-99999', adjustmentNote: 'Too much' })
      ).status,
    ).toBe(400);

    // Admin fixes a day and turns absence deduction off; regenerate keeps the adjustment
    await Attendance.updateOne({ employee: rafiq, date: a1 }, { $set: { status: 'PRESENT' } });
    expect(
      (
        await admin
          .put('/api/settings/payroll')
          .set(CSRF)
          .send({ value: { absenceDeduction: 'NONE' } })
      ).status,
    ).toBe(200);
    const regen = await admin.post(`/api/payroll-runs/${runId}/regenerate`).set(CSRF);
    expect(lineOf(regen.body, rafiq)).toMatchObject({
      absentDays: 1,
      absenceDeduction: '0.00',
      adjustment: '500.00',
      net: '34500.00',
    });

    const approved = await admin.post(`/api/payroll-runs/${runId}/approve`).set(CSRF);
    expect(approved.body.data.state).toBe('APPROVED');
    expect((await admin.post(`/api/payroll-runs/${runId}/approve`).set(CSRF)).status).toBe(409);
    expect(
      (await admin.patch(`/api/payroll-runs/${runId}/lines/${rafiq}`).set(CSRF).send({ adjustment: '0' }))
        .status,
    ).toBe(422);
    expect((await admin.post(`/api/payroll-runs/${runId}/regenerate`).set(CSRF)).status).toBe(422);

    expect(
      (
        await admin
          .post(`/api/payroll-runs/${runId}/mark-paid`)
          .set(CSRF)
          .send({ date: '2999-01-01', method: 'BANK' })
      ).status,
    ).toBe(400);
    expect(
      (
        await admin
          .post(`/api/payroll-runs/${runId}/mark-paid`)
          .set(CSRF)
          .send({ date: todayBizDate(), method: 'CREDIT_BALANCE' })
      ).status,
    ).toBe(400);
    const paid = await admin
      .post(`/api/payroll-runs/${runId}/mark-paid`)
      .set(CSRF)
      .send({ date: todayBizDate(), method: 'BANK' });
    expect(paid.status).toBe(200);
    expect(paid.body.data).toMatchObject({ state: 'PAID', paid: { date: todayBizDate(), method: 'BANK' } });
    expect(paid.body.data.expenseNo).toMatch(/^EEX-\d{4}-\d{6}$/);
    const expense = await Expense.findOne({}).lean();
    const salary = await ExpenseCategory.findOne({ name: 'Salary' }).lean();
    expect(expense).toMatchObject({ method: 'BANK', status: 'ACTIVE' });
    expect(String(expense?.category)).toBe(String(salary?._id));
    expect(((expense?.amount ?? 0) / 100).toFixed(2)).toBe(paid.body.data.totalNet);
    expect(
      (
        await admin
          .post(`/api/payroll-runs/${runId}/mark-paid`)
          .set(CSRF)
          .send({ date: todayBizDate(), method: 'CASH' })
      ).status,
    ).toBe(409);
    expect(await Expense.countDocuments()).toBe(1);

    const past = await admin.get('/api/payroll-runs');
    expect(past.body.data).toMatchObject([{ month: MONTH, state: 'PAID', lineCount: 2 }]);
    for (const file of ['pay-sheet.pdf', 'payslips.pdf']) {
      const pdf = await admin.get(`/api/payroll-runs/${runId}/${file}`).buffer(true);
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
    }
    const xlsx = await admin.get(`/api/payroll-runs/${runId}/export.xlsx`).buffer(true);
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);

    expect(await Notification.countDocuments({})).toBe(0);
  });
});
