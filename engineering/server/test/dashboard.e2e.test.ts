import type TestAgent from 'supertest/lib/agent';
import { beforeEach, describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { dashboardViewSchema } from '@shared/schemas/dashboard';
import { attendanceCloseDay } from '../src/jobs/attendance-close-day';
import { Attendance } from '../src/modules/attendance/attendance.model';
import { summary } from '../src/modules/dashboard/dashboard.service';
import { LeaveType, ensureLeaveTypes } from '../src/modules/leave/leave.model';
import { CSRF, loginAs, useTestDb } from './helpers';

/**
 * The Engineering Admin dashboard (FR-B7-03, app-flow.md §1.1, owner 2026-12-21): open jobs by
 * state, challans not yet invoiced at the order's rates, receivables with overdue invoices and the
 * top customers, payables, and one workday's attendance with the approvals waiting.
 */
useTestDb();
beforeEach(async () => {
  await ensureLeaveTypes();
});

let keySeq = 0;
const key = () => `dash-${String(++keySeq).padStart(5, '0')}`;
async function post(agent: TestAgent, path: string, body: object, status = 201) {
  const res = await agent.post(path).set(CSRF).set('Idempotency-Key', key()).send(body);
  expect(res.status, `${path} ${JSON.stringify(res.body.error ?? null)}`).toBe(status);
  return res;
}
const idOf = (res: { body: { data: { id: string } } }): string => res.body.data.id;

/** The last Wednesday before today: a past workday (the default weekend is Friday). */
const DAY = (() => {
  const d = new Date(`${todayBizDate()}T00:00:00Z`);
  do d.setUTCDate(d.getUTCDate() - 1);
  while (d.getUTCDay() !== 3);
  return d.toISOString().slice(0, 10);
})();
/** The Tuesday before it, another past workday. Today won't do for a leave request: it may be the weekend. */
const DAY_BEFORE = new Date(Date.parse(`${DAY}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
/** Noon in Dhaka on DAY. */
const NOON = new Date(`${DAY}T06:00:00.000Z`);
const at = (utc: string): string => `${DAY}T${utc}:00.000Z`;

let phone = 0;
async function employee(admin: TestAgent, name: string): Promise<string> {
  phone += 1;
  const res = await admin
    .post('/api/employees')
    .set(CSRF)
    .send({
      name,
      phone: `0181${String(1_000_000 + phone)}`,
      designation: 'Technician',
      workUnit: 'ENGINEERING',
      employmentType: 'PERMANENT',
      gender: 'MALE',
      joinDate: '2025-01-01',
    });
  expect(res.status).toBe(201);
  return String(res.body.data.id);
}

describe('M6 Engineering dashboard', () => {
  it('FR-B7-03 only Admin can read the dashboard', async () => {
    for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/dashboard')).status, role).toBe(403);
    }
    const { agent: admin } = await loginAs('ADMIN');
    const res = await admin.get('/api/dashboard');
    expect(res.status).toBe(200);
    const view = dashboardViewSchema.parse(res.body.data);
    expect(view).toMatchObject({
      date: todayBizDate(),
      openingLocked: false,
      jobs: { open: 0, uninvoicedChallans: { count: 0, value: '0.00' } },
      receivables: { total: '0.00', customers: 0, overdue: { count: 0, amount: '0.00' }, top: [] },
      payables: { total: '0.00', suppliers: 0 },
    });
  });

  it('FR-B7-03 jobs, receivables and payables add up from the documents', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const category = await admin.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
    const piece = await admin
      .post('/api/units')
      .set(CSRF)
      .send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
    const sw = idOf(
      await admin
        .post('/api/products')
        .set(CSRF)
        .send({
          categoryId: category.body.data.id,
          unitId: piece.body.data.id,
          minStock: '0',
          code: 'SW-1',
          name: 'Switch',
        }),
    );
    const akij = idOf(
      await admin
        .post('/api/customers')
        .set(CSRF)
        .send({ name: 'Akij Steel Ltd', type: 'CORPORATE', openingDue: '2000' }),
    );
    const bsrm = idOf(await admin.post('/api/customers').set(CSRF).send({ name: 'BSRM', type: 'CORPORATE' }));
    await admin.post('/api/suppliers').set(CSRF).send({ name: 'Switch Depot', openingPayable: '3000' });
    await admin.put('/api/opening').set(CSRF).send({ asOfDate: '2026-01-01' });
    await admin
      .put('/api/opening/stock-lines')
      .set(CSRF)
      .send({ lines: [{ productId: sw, qty: '10', unitCost: '100' }] });
    expect((await admin.post('/api/opening/lock').set(CSRF)).status).toBe(200);

    const order = async (customerId: string, poNo: string, qty: string, rate: string) => {
      const res = await post(admin, '/api/customer-orders', {
        kind: 'PO',
        customerPoNo: poNo,
        poDate: '2026-01-05',
        customerId,
        title: `Job ${poNo}`,
        lines: [{ lineType: 'GOODS', productId: sw, qty, rate }],
      });
      return { id: idOf(res), line: String(res.body.data.lines[0].id) };
    };
    // Akij: 4 switches at 250, 2 delivered and not invoiced (500); another job not started
    const a1 = await order(akij, 'AK-1', '4', '250');
    await post(admin, '/api/challans', {
      orderId: a1.id,
      date: '2026-01-06',
      lines: [{ orderLineId: a1.line, qty: '2' }],
    });
    await order(akij, 'AK-2', '1', '250');
    // BSRM: 2 switches at 300, delivered and invoiced (600), due 20 Jan, so overdue
    const b1 = await order(bsrm, 'BS-1', '2', '300');
    const ch = idOf(
      await post(admin, '/api/challans', {
        orderId: b1.id,
        date: '2026-01-06',
        lines: [{ orderLineId: b1.line, qty: '2' }],
      }),
    );
    await post(admin, '/api/eng-invoices', {
      orderId: b1.id,
      date: '2026-01-07',
      dueDate: '2026-01-20',
      challanIds: [ch],
      serviceLines: [],
      discount: '0',
      vatRate: '0',
    });

    const view = dashboardViewSchema.parse((await admin.get('/api/dashboard')).body.data);
    expect(view.openingLocked).toBe(true);
    expect(view.jobs).toEqual({
      open: 3,
      byState: { RECEIVED: 1, PARTLY_DELIVERED: 1, DELIVERED: 0, INVOICED: 1 },
      uninvoicedChallans: { count: 1, value: '500.00' },
    });
    expect(view.receivables).toMatchObject({
      total: '2600.00',
      customers: 2,
      overdue: { count: 1, amount: '600.00' },
    });
    expect(view.receivables.top.map((c) => [c.name, c.balance])).toEqual([
      ['Akij Steel Ltd', '2000.00'],
      ['BSRM', '600.00'],
    ]);
    expect(view.payables).toEqual({ total: '3000.00', suppliers: 1 });
  });

  it("FR-B7-03 a workday's attendance: present, late, on leave, not checked in, then absent after close-day; approvals waiting", async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const onTime = await employee(admin, 'Rafiq Hasan');
    const late = await employee(admin, 'Karim Uddin');
    const away = await employee(admin, 'Babul Mia');
    await employee(admin, 'Jamal Hossain'); // no record that day
    const enter = (employeeId: string, checkInAt: string) =>
      admin
        .post('/api/attendance')
        .set(CSRF)
        .send({ employeeId, date: DAY, checkInAt, reason: 'Machine was down' });
    expect((await enter(onTime, at('02:55'))).status).toBe(201);
    expect((await enter(late, at('04:30'))).status).toBe(201);

    // Babul's sick leave that day, approved; Rafiq asks for another day and is still waiting
    const sick = String((await LeaveType.findOne({ code: 'SICK' }).lean())?._id);
    const { agent: babul, user: babulUser } = await loginAs('EMPLOYEE');
    expect(
      (await admin.patch(`/api/users/${babulUser.id}`).set(CSRF).send({ employeeId: away })).status,
    ).toBe(200);
    const applied = await babul
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: sick, startDate: DAY, endDate: DAY });
    expect(applied.status).toBe(201);
    expect(
      (await admin.post(`/api/leave-requests/${String(applied.body.data.id)}/approve`).set(CSRF)).status,
    ).toBe(200);
    const { agent: rafiq, user: rafiqUser } = await loginAs('EMPLOYEE');
    expect(
      (await admin.patch(`/api/users/${rafiqUser.id}`).set(CSRF).send({ employeeId: onTime })).status,
    ).toBe(200);
    expect(
      (
        await rafiq
          .post('/api/leave-requests')
          .set(CSRF)
          .send({ leaveTypeId: sick, startDate: DAY_BEFORE, endDate: DAY_BEFORE })
      ).status,
    ).toBe(201);
    // One check-in waiting for its manager
    await Attendance.updateOne({ employee: late, date: DAY }, { $set: { approval: 'PENDING' } });

    expect((await summary(NOON)).attendance).toEqual({
      dayKind: 'WORKDAY',
      holidayName: null,
      employees: 4,
      present: 1,
      late: 1,
      absent: 0,
      onLeave: 1,
      notCheckedIn: 1,
      pendingCheckIns: 1,
      pendingLeave: 1,
    });

    await attendanceCloseDay(DAY);
    expect((await summary(NOON)).attendance).toMatchObject({ absent: 1, notCheckedIn: 0 });
  });
});
