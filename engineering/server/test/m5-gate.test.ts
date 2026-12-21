import type TestAgent from 'supertest/lib/agent';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { todayBizDate } from '@shared/dates';
import type { LeaveCode } from '@shared/schemas/leave';
import { runViewSchema } from '@shared/schemas/payroll';
import { attendanceCloseDay } from '../src/jobs/attendance-close-day';
import { Attendance } from '../src/modules/attendance/attendance.model';
import { Expense } from '../src/modules/expenses/expense.model';
import { LeaveType, ensureLeaveTypes } from '../src/modules/leave/leave.model';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import { Notification } from '../src/modules/notifications/notification.model';
import { CSRF, loginAs, useTestDb } from './helpers';

/**
 * The M5 gate (plan.md M5 row, "as the old M4 gate"): one past month run end to end.
 * - Attendance: a late check-in, a missing check-out flagged by `attendance:close-day`, and an
 *   absence that close-day writes.
 * - Leave: back-dated sick leave and unpaid leave, approved by the Manager.
 * - Payroll: the month taken from all of that; the totals add up, and mark paid posts one Salary
 *   expense and no ledger entry.
 * - Nobody is told anything about salary, and Manager and Employee get 403 on every payroll and
 *   HR-admin route (SC-4).
 * Leave charged-days cases are in `leave.e2e.test.ts`. The UI half ("see no payroll UI") is in
 * `client/e2e/payroll.spec.ts`.
 */
useTestDb();
beforeEach(async () => {
  await ensureLeaveTypes();
});

/** Last month: every day is in the past. */
const MONTH = (() => {
  const [y, m] = todayBizDate().split('-').map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 2, 1)).toISOString().slice(0, 7);
})();
const DAYS = (() => {
  const [y, m] = MONTH.split('-').map(Number);
  return new Date(Date.UTC(y ?? 0, m ?? 1, 0)).getUTCDate();
})();
const day = (n: number): string => `${MONTH}-${String(n).padStart(2, '0')}`;
/** Workdays (the default weekend is Friday; the test database has no holidays). */
const WORKDAYS = Array.from({ length: DAYS }, (_, i) => day(i + 1)).filter(
  (d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 5,
);
const at = (date: string, utc: string): string => `${date}T${utc}:00.000Z`;

let phone = 0;
async function employee(admin: TestAgent, name: string, extra: object = {}): Promise<string> {
  phone += 1;
  const res = await admin
    .post('/api/employees')
    .set(CSRF)
    .send({
      name,
      phone: `0171${String(1_000_000 + phone)}`,
      designation: 'Technician',
      workUnit: 'ENGINEERING',
      employmentType: 'PERMANENT',
      gender: 'MALE',
      joinDate: '2025-01-01',
      ...extra,
    });
  expect(res.status).toBe(201);
  return String(res.body.data.id);
}
async function linked(admin: TestAgent, name: string, role: 'MANAGER' | 'EMPLOYEE', extra: object = {}) {
  const id = await employee(admin, name, extra);
  const { agent, user } = await loginAs(role);
  expect((await admin.patch(`/api/users/${user.id}`).set(CSRF).send({ employeeId: id })).status).toBe(200);
  return { agent, id };
}
const typeId = async (code: LeaveCode): Promise<string> =>
  String((await LeaveType.findOne({ code }).lean())?._id);
const salary = {
  basic: '30000',
  effectiveFrom: '2025-01-01',
  components: [
    { kind: 'ALLOWANCE', name: 'House rent', amount: '6000' },
    { kind: 'DEDUCTION', name: 'Advance', amount: '1000' },
  ],
};
const paisa = (v: string): number => Math.round(Number(v) * 100);
const runBody = z.object({ data: runViewSchema });

describe('M5 gate', () => {
  it('FR-B4 FR-B5 FR-B6 a month from attendance and leave to a paid payroll: the totals add up and nobody hears about salary', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const boss = await linked(admin, 'Karim Uddin', 'MANAGER');
    const worker = await linked(admin, 'Rafiq Hasan', 'EMPLOYEE', { managerId: boss.id });
    const joiner = await employee(admin, 'Babul Mia', { joinDate: day(16) });
    await employee(admin, 'No Salary');
    for (const id of [boss.id, worker.id, joiner]) {
      expect((await admin.put(`/api/salary-structures/${id}`).set(CSRF).send(salary)).status).toBe(200);
    }
    const [late, open, absent, sick, unpaid] = WORKDAYS;
    if (!late || !open || !absent || !sick || !unpaid) throw new Error('the month has too few workdays');

    // Attendance: Admin enters a late day (10:00 Dhaka) and a day with no check-out; close-day runs for two days
    const lateDay = await admin
      .post('/api/attendance')
      .set(CSRF)
      .send({
        employeeId: worker.id,
        date: late,
        checkInAt: at(late, '04:00'),
        checkOutAt: at(late, '12:00'),
        reason: 'Machine was down',
      });
    expect(lateDay.status).toBe(201);
    expect(lateDay.body.data.status).toBe('LATE');
    expect(
      (
        await admin
          .post('/api/attendance')
          .set(CSRF)
          .send({
            employeeId: worker.id,
            date: open,
            checkInAt: at(open, '02:55'),
            reason: 'Machine was down',
          })
      ).status,
    ).toBe(201);
    await attendanceCloseDay(open);
    await attendanceCloseDay(absent);
    await attendanceCloseDay(absent); // safe to run twice
    const workerDays = await Attendance.find({ employee: worker.id }).sort({ date: 1 }).lean();
    expect(workerDays.map((d) => [d.date, d.status, d.missingCheckOut])).toEqual([
      [late, 'LATE', false],
      [open, 'PRESENT', true],
      [absent, 'ABSENT', false],
    ]);
    // The joiner wasn't employed yet, so close-day wrote nothing for them; the Manager had no record either day
    expect(await Attendance.countDocuments({ employee: joiner })).toBe(0);
    expect(await Attendance.countDocuments({ employee: boss.id, status: 'ABSENT' })).toBe(2);

    // Leave: back-dated sick leave; unpaid leave after Admin allows it to be back-dated; the Manager approves both
    const unpaidType = await typeId('UNPAID');
    expect(
      (
        await worker.agent
          .post('/api/leave-requests')
          .set(CSRF)
          .send({ leaveTypeId: unpaidType, startDate: unpaid, endDate: unpaid })
      ).status,
    ).toBe(422);
    expect(
      (await admin.put(`/api/leave-types/${unpaidType}`).set(CSRF).send({ allowsBackdating: true })).status,
    ).toBe(200);
    for (const [code, date] of [
      ['SICK', sick],
      ['UNPAID', unpaid],
    ] as const) {
      const applied = await worker.agent
        .post('/api/leave-requests')
        .set(CSRF)
        .send({ leaveTypeId: await typeId(code), startDate: date, endDate: date });
      expect(applied.status, code).toBe(201);
      expect(
        (await boss.agent.post(`/api/leave-requests/${String(applied.body.data.id)}/approve`).set(CSRF))
          .status,
      ).toBe(200);
    }
    expect(await Attendance.countDocuments({ employee: worker.id, status: 'ON_LEAVE' })).toBe(2);

    // Payroll: the month from all of that
    const opened = await admin.post('/api/payroll-runs').set(CSRF).send({ month: MONTH });
    expect(opened.status).toBe(201);
    const run = runBody.parse(opened.body).data;
    expect(run.skipped.map((e) => e.name)).toEqual(['No Salary']);
    const line = (id: string) => run.lines.find((l) => l.employee.id === id);
    expect(line(worker.id)).toMatchObject({
      employedDays: DAYS,
      lateDays: 1,
      absentDays: 1,
      paidLeaveDays: 1,
      unpaidLeaveDays: 1,
      presentDays: WORKDAYS.length - 3,
    });
    expect(line(boss.id)).toMatchObject({ absentDays: 2, unpaidLeaveDays: 0 });
    expect(line(joiner)?.employedDays).toBe(DAYS - 15);
    // gross 36,000 − 1,000 advance − a day's gross for each of the absent and unpaid days
    const gross = 3_600_000;
    expect(paisa(line(worker.id)?.absenceDeduction ?? '')).toBe(Math.round((gross * 2) / DAYS));
    expect(paisa(line(worker.id)?.net ?? '')).toBe(gross - 100_000 - Math.round((gross * 2) / DAYS));
    expect(paisa(line(boss.id)?.net ?? '')).toBe(gross - 100_000 - Math.round((gross * 2) / DAYS));
    const sum = run.lines.reduce((t, l) => t + paisa(l.net), 0);
    expect(paisa(run.totalNet)).toBe(sum);

    // Approve, mark paid: one Salary expense for the total, no ledger entry
    expect((await admin.post(`/api/payroll-runs/${run.id}/approve`).set(CSRF)).status).toBe(200);
    const paid = await admin
      .post(`/api/payroll-runs/${run.id}/mark-paid`)
      .set(CSRF)
      .send({ date: todayBizDate(), method: 'CASH' });
    expect(paid.status).toBe(200);
    const expenses = await Expense.find({}).lean();
    expect(expenses).toHaveLength(1);
    expect(expenses[0]?.amount).toBe(sum);
    expect(await LedgerEntry.countDocuments()).toBe(0);

    // Leave told the Manager and the employee; nothing anyone received mentions pay
    expect(await Notification.countDocuments()).toBeGreaterThan(0);
    const texts = (await Notification.find({}, { kind: 1, title: 1, body: 1 }).lean()).map(
      (n) => `${n.kind} ${n.title} ${n.body ?? ''}`,
    );
    for (const text of texts) expect(text).not.toMatch(/salar|payroll|pay ?slip|pay sheet|wage/i);
  });

  it('SC-4 Manager and Employee get 403 on every payroll and HR-admin route, and their own pages carry no pay', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const boss = await linked(admin, 'Karim Uddin', 'MANAGER');
    const worker = await linked(admin, 'Rafiq Hasan', 'EMPLOYEE', { managerId: boss.id });
    expect((await admin.put(`/api/salary-structures/${worker.id}`).set(CSRF).send(salary)).status).toBe(200);
    const run = '0123456789abcdef01234567';
    const day0 = '0123456789abcdef01234568';
    const both: [string, string][] = [
      ['get', '/api/salary-structures'],
      ['get', `/api/salary-structures/${worker.id}`],
      ['put', `/api/salary-structures/${worker.id}`],
      ['get', '/api/payroll-runs'],
      ['post', '/api/payroll-runs'],
      ['get', `/api/payroll-runs/${run}`],
      ['patch', `/api/payroll-runs/${run}/lines/${worker.id}`],
      ['post', `/api/payroll-runs/${run}/regenerate`],
      ['post', `/api/payroll-runs/${run}/approve`],
      ['post', `/api/payroll-runs/${run}/mark-paid`],
      ['get', `/api/payroll-runs/${run}/pay-sheet.pdf`],
      ['get', `/api/payroll-runs/${run}/payslips.pdf`],
      ['get', `/api/payroll-runs/${run}/export.xlsx`],
      ['get', '/api/settings/payroll'],
      ['put', '/api/settings/payroll'],
      ['get', '/api/settings/attendance'],
      ['put', '/api/settings/attendance'],
      ['post', '/api/employees'],
      ['patch', `/api/employees/${worker.id}`],
      ['post', '/api/attendance'],
      ['patch', `/api/attendance/${day0}`],
      ['post', '/api/holidays'],
      ['patch', `/api/holidays/${day0}`],
      ['delete', `/api/holidays/${day0}`],
      ['put', `/api/leave-types/${day0}`],
      ['get', '/api/assets'],
    ];
    // An employee also can't read the team's attendance, balances or calendar
    const employeeOnly: [string, string][] = [
      ['get', '/api/employees'],
      ['get', `/api/attendance/report?month=${MONTH}`],
      ['post', '/api/attendance/approve-bulk'],
      ['get', '/api/leave-balances'],
      ['get', `/api/leave-calendar?month=${MONTH}`],
    ];
    const call = (agent: TestAgent, method: string, path: string) =>
      method === 'get'
        ? agent.get(path)
        : method === 'delete'
          ? agent.delete(path).set(CSRF)
          : agent[method === 'put' ? 'put' : method === 'patch' ? 'patch' : 'post'](path).set(CSRF).send({});
    for (const [role, agent, routes] of [
      ['MANAGER', boss.agent, both],
      ['EMPLOYEE', worker.agent, [...both, ...employeeOnly]],
    ] as const) {
      for (const [method, path] of routes) {
        expect((await call(agent, method, path)).status, `${role} ${method.toUpperCase()} ${path}`).toBe(403);
      }
    }

    // What they can read has no pay in it
    const reads = [
      await boss.agent.get('/api/employees'),
      await boss.agent.get(`/api/employees/${worker.id}`),
      await boss.agent.get(`/api/attendance/report?month=${MONTH}`),
      await worker.agent.get('/api/attendance/me/today'),
      await worker.agent.get('/api/leave-balances/me'),
      await worker.agent.get('/api/auth/me'),
    ];
    for (const res of reads) {
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toMatch(
        /"(basic|gross|net|salary|components|allowances\w*|deductions\w*)"/i,
      );
    }
  });
});
