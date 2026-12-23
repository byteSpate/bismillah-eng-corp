import type TestAgent from 'supertest/lib/agent';
import { beforeEach, describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import type { LeaveCode } from '@shared/schemas/leave';
import { Attendance } from '../src/modules/attendance/attendance.model';
import { LeaveBalance, LeaveType, ensureLeaveTypes } from '../src/modules/leave/leave.model';
import { accruedDays, chargedDates, monthsBetween, sumWeights } from '../src/modules/leave/leave-rules';
import { yearRollover } from '../src/modules/leave/leave.service';
import { Notification } from '../src/modules/notifications/notification.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();
beforeEach(async () => {
  await ensureLeaveTypes();
});

/** Next year: always in the future, one calendar year, full quotas for a 2026 joiner. 1 Jan is a Friday in 2027. */
const Y = Number(todayBizDate().slice(0, 4)) + 1;
const d = (mmdd: string): string => `${String(Y)}-${mmdd}`;

let phone = 0;
const employee = async (admin: TestAgent, name: string, extra: object = {}): Promise<string> => {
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
      joinDate: '2026-01-01',
      ...extra,
    });
  expect(res.status).toBe(201);
  return String(res.body.data.id);
};
const link = async (admin: TestAgent, userId: string, employeeId: string) => {
  expect((await admin.patch(`/api/users/${userId}`).set(CSRF).send({ employeeId })).status).toBe(200);
};
const typeId = async (code: LeaveCode): Promise<string> =>
  String((await LeaveType.findOne({ code }).lean())?._id);
const linkedEmployee = async (
  admin: TestAgent,
  name: string,
  role: 'EMPLOYEE' | 'MANAGER' = 'EMPLOYEE',
  extra: object = {},
) => {
  const id = await employee(admin, name, extra);
  const { agent, user } = await loginAs(role);
  await link(admin, user.id, id);
  return { agent, id, userId: user.id };
};
interface Balance {
  leaveType: { code: string };
  available: number | null;
  used: number;
  pending: number;
  accrued: number;
}
const balanceOf = async (agent: TestAgent, code: string, year = Y): Promise<Balance | undefined> =>
  ((await agent.get(`/api/leave-balances/me?year=${String(year)}`)).body.data as Balance[]).find(
    (b) => b.leaveType.code === code,
  );

describe('M5 leave rules', () => {
  it('FR-B5-01 charged days skip weekends and holidays unless the type counts them, with half days', () => {
    const kind = (date: string) => (date === d('03-05') ? 'WEEKEND' : 'WORKDAY');
    const span = {
      startDate: d('03-04'),
      endDate: d('03-07'),
      startSession: 'FIRST_HALF',
      endSession: 'SECOND_HALF',
    } as const;
    expect(sumWeights(chargedDates(span, false, kind))).toBe(3);
    expect(sumWeights(chargedDates(span, true, kind))).toBe(4);
    expect(
      sumWeights(
        chargedDates({ ...span, startSession: 'SECOND_HALF', endSession: 'FIRST_HALF' }, false, kind),
      ),
    ).toBe(2);
    const oneDay = { startDate: d('03-04'), endDate: d('03-04') };
    expect(
      sumWeights(
        chargedDates({ ...oneDay, startSession: 'FIRST_HALF', endSession: 'FIRST_HALF' }, false, kind),
      ),
    ).toBe(0.5);
    expect(
      sumWeights(
        chargedDates({ ...oneDay, startSession: 'FIRST_HALF', endSession: 'SECOND_HALF' }, false, kind),
      ),
    ).toBe(1);
  });

  it('FR-B5-01 accrual: pro-rated for joiners, 1 day per 18 worked, capped; whole months of service', () => {
    const casual = { accrualBasis: 'PRO_RATED', annualQuota: 10, maxAccrual: null } as const;
    expect(accruedDays(casual, '2026-01-15', 2026, 0, 0)).toBe(10);
    expect(accruedDays(casual, '2026-07-01', 2026, 0, 0)).toBe(5);
    expect(accruedDays(casual, '2026-12-01', 2026, 0, 0)).toBe(0.5);
    expect(accruedDays(casual, '2026-07-01', 2027, 0, 0)).toBe(10);
    expect(accruedDays(casual, '2028-01-01', 2027, 0, 0)).toBe(0);
    const earned = { accrualBasis: 'EARNED_BY_DAYS_WORKED', annualQuota: 0, maxAccrual: 60 } as const;
    expect(accruedDays(earned, '2025-01-01', 2026, 0, 37)).toBe(2);
    expect(accruedDays(earned, '2025-01-01', 2026, 58, 90)).toBe(2);
    expect(monthsBetween('2026-01-15', '2026-07-14')).toBe(5);
    expect(monthsBetween('2026-01-15', '2026-07-15')).toBe(6);
  });
});

describe('M5 leave', () => {
  it('FR-B5-01 leave types are seeded per the Labour Act; Admin edits them, nobody else', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const list = await admin.get('/api/leave-types');
    expect(list.status).toBe(200);
    expect(list.body.data.map((t: { code: string }) => t.code)).toEqual([
      'CASUAL',
      'SICK',
      'EARNED',
      'MATERNITY',
      'UNPAID',
    ]);
    expect(list.body.data[3]).toMatchObject({
      annualQuota: 112,
      genderRestriction: 'FEMALE',
      minServiceMonths: 6,
    });
    const casual = await typeId('CASUAL');
    const res = await admin.put(`/api/leave-types/${casual}`).set(CSRF).send({ annualQuota: 12 });
    expect(res.status).toBe(200);
    expect(res.body.data.annualQuota).toBe(12);
    expect((await admin.put(`/api/leave-types/${casual}`).set(CSRF).send({ annualQuota: 1.25 })).status).toBe(
      400,
    );
    expect((await admin.put(`/api/leave-types/${casual}`).set(CSRF).send({ name: 'Sick' })).status).toBe(409);
    await ensureLeaveTypes();
    expect((await LeaveType.findById(casual).lean())?.annualQuota).toBe(12);

    const { agent } = await loginAs('EMPLOYEE');
    expect((await agent.get('/api/leave-types')).status).toBe(200);
    expect((await agent.put(`/api/leave-types/${casual}`).set(CSRF).send({ annualQuota: 30 })).status).toBe(
      403,
    );
  });

  it('FR-B5-02 apply: preview, charged days without the weekend, balance held while pending, the Manager is told', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const boss = await linkedEmployee(admin, 'Karim Uddin', 'MANAGER');
    const me = await linkedEmployee(admin, 'Rafiq Hasan', 'EMPLOYEE', { managerId: boss.id });
    const casual = await typeId('CASUAL');
    const span = { leaveTypeId: casual, startDate: d('03-04'), endDate: d('03-07') };

    const preview = await me.agent.get('/api/leave-requests/preview').query(span);
    expect(preview.status).toBe(200);
    expect(preview.body.data).toEqual({ chargedDays: 3, available: 10, year: Y });

    const res = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ ...span, reason: 'Family wedding' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: 'PENDING',
      chargedDays: 3,
      employee: { name: 'Rafiq Hasan' },
      leaveType: { code: 'CASUAL' },
    });
    expect(await balanceOf(me.agent, 'CASUAL')).toMatchObject({
      accrued: 10,
      pending: 3,
      used: 0,
      available: 7,
    });
    const told = await Notification.find({ user: boss.userId }).lean();
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ kind: 'LEAVE_REQUESTED', link: '/team/leave' });

    // Overlap, too many days, the wrong order
    const overlap = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ ...span, startDate: d('03-07'), endDate: d('03-08') });
    expect(overlap.status).toBe(422);
    expect(overlap.body.error.message).toMatch(/already have leave/);
    const tooMany = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: casual, startDate: d('04-01'), endDate: d('04-12') });
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.message).toBe('You have 7 days of Casual left.');
    expect(
      (
        await me.agent
          .post('/api/leave-requests')
          .set(CSRF)
          .send({ ...span, startDate: d('03-09'), endDate: d('03-08') })
      ).status,
    ).toBe(400);
    expect((await me.agent.get('/api/leave-requests?mine=true')).body.data).toHaveLength(1);
  });

  it('FR-B5-02 back-dated casual is blocked and sick is allowed; maternity, earned and whole-day rules hold', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const me = await linkedEmployee(admin, 'Rafiq Hasan');
    const past = `${todayBizDate().slice(0, 4)}-01-04`;
    const casual = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: await typeId('CASUAL'), startDate: past, endDate: past });
    expect(casual.status).toBe(422);
    expect(casual.body.error.message).toMatch(/can't start in the past/);
    const sick = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: await typeId('SICK'), startDate: past, endDate: past, reason: 'Fever' });
    expect(sick.status).toBe(201);

    const maternity = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: await typeId('MATERNITY'), startDate: d('05-02'), endDate: d('05-03') });
    expect(maternity.status).toBe(422);
    expect(maternity.body.error.message).toMatch(/isn't available to you/);
    const earned = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: await typeId('EARNED'), startDate: d('05-02'), endDate: d('05-03') });
    expect(earned.status).toBe(422);
    expect(earned.body.error.message).toBe('You have 0 days of Earned (annual) left.');
    const half = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({
        leaveTypeId: await typeId('EARNED'),
        startDate: d('05-02'),
        endDate: d('05-02'),
        endSession: 'FIRST_HALF',
      });
    expect(half.status).toBe(400);
    const unpaid = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: await typeId('UNPAID'), startDate: d('06-01'), endDate: d('06-30') });
    expect(unpaid.status).toBe(201);

    const { agent: stranger } = await loginAs('EMPLOYEE');
    const unlinked = await stranger
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: await typeId('CASUAL'), startDate: d('05-02'), endDate: d('05-02') });
    expect(unlinked.status).toBe(422);
    expect(unlinked.body.error.message).toMatch(/ask Admin/);
  });

  it('FR-B5-03 the Manager approves their team: balance used, days On leave, employee told; never their own', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const boss = await linkedEmployee(admin, 'Karim Uddin', 'MANAGER');
    const me = await linkedEmployee(admin, 'Rafiq Hasan', 'EMPLOYEE', { managerId: boss.id });
    const outsider = await linkedEmployee(admin, 'Selim Reza');
    const casual = await typeId('CASUAL');
    const mine = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: casual, startDate: d('03-04'), endDate: d('03-07') });
    const theirs = await outsider.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: casual, startDate: d('03-04'), endDate: d('03-04') });
    const own = await boss.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: casual, startDate: d('03-10'), endDate: d('03-10') });

    const team = await boss.agent.get('/api/leave-requests?status=PENDING');
    expect(team.body.data.map((r: { employee: { name: string } }) => r.employee.name).sort()).toEqual([
      'Karim Uddin',
      'Rafiq Hasan',
    ]);
    expect(
      (await boss.agent.post(`/api/leave-requests/${String(theirs.body.data.id)}/approve`).set(CSRF)).status,
    ).toBe(404);
    const self = await boss.agent.post(`/api/leave-requests/${String(own.body.data.id)}/approve`).set(CSRF);
    expect(self.status).toBe(422);
    expect(self.body.error.message).toMatch(/Admin does/);
    expect(
      (await me.agent.post(`/api/leave-requests/${String(mine.body.data.id)}/approve`).set(CSRF)).status,
    ).toBe(403);

    const ok = await boss.agent.post(`/api/leave-requests/${String(mine.body.data.id)}/approve`).set(CSRF);
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('APPROVED');
    expect(
      (await boss.agent.post(`/api/leave-requests/${String(mine.body.data.id)}/approve`).set(CSRF)).status,
    ).toBe(409);
    expect(await balanceOf(me.agent, 'CASUAL')).toMatchObject({ used: 3, pending: 0, available: 7 });
    const days = await Attendance.find({ employee: me.id }).sort({ date: 1 }).lean();
    expect(days.map((x) => [x.date, x.status])).toEqual([
      [d('03-04'), 'ON_LEAVE'],
      [d('03-06'), 'ON_LEAVE'],
      [d('03-07'), 'ON_LEAVE'],
    ]);
    expect(await Notification.exists({ kind: 'LEAVE_DECIDED', title: /approved/ })).toBeTruthy();

    // Admin decides the Manager's own, and is told on Admin's own leave page
    expect(await Notification.exists({ kind: 'LEAVE_REQUESTED', title: /^Karim Uddin asks for/, link: '/hr/leave' })).toBeTruthy();
    const reject = await admin
      .post(`/api/leave-requests/${String(own.body.data.id)}/reject`)
      .set(CSRF)
      .send({ note: 'Stock count that day' });
    expect(reject.status).toBe(200);
    expect(reject.body.data).toMatchObject({ status: 'REJECTED', decisionNote: 'Stock count that day' });
    expect(
      (
        await admin
          .post(`/api/leave-requests/${String(theirs.body.data.id)}/reject`)
          .set(CSRF)
          .send({})
      ).status,
    ).toBe(400);
    expect(
      await Notification.exists({ user: boss.userId, kind: 'LEAVE_DECIDED', body: 'Stock count that day' }),
    ).toBeTruthy();
  });

  it('FR-B5-03 cancel: the employee while pending, only Admin once approved (the balance and days come back)', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const me = await linkedEmployee(admin, 'Rafiq Hasan');
    const casual = await typeId('CASUAL');
    const a = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: casual, startDate: d('03-01'), endDate: d('03-01') });
    const cancelled = await me.agent.post(`/api/leave-requests/${String(a.body.data.id)}/cancel`).set(CSRF);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    expect(
      (await me.agent.post(`/api/leave-requests/${String(a.body.data.id)}/cancel`).set(CSRF)).status,
    ).toBe(409);

    const b = await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: casual, startDate: d('03-02'), endDate: d('03-03') });
    expect((await admin.post(`/api/leave-requests/${String(b.body.data.id)}/approve`).set(CSRF)).status).toBe(
      200,
    );
    expect(await Attendance.countDocuments({ employee: me.id, status: 'ON_LEAVE' })).toBe(2);
    const blocked = await me.agent.post(`/api/leave-requests/${String(b.body.data.id)}/cancel`).set(CSRF);
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.message).toMatch(/only be cancelled by Admin/);
    expect(
      (await admin.post(`/api/leave-requests/${String(b.body.data.id)}/cancel`).set(CSRF)).body.data.status,
    ).toBe('CANCELLED');
    expect(await balanceOf(me.agent, 'CASUAL')).toMatchObject({ used: 0, available: 10 });
    expect(await Attendance.countDocuments({ employee: me.id })).toBe(0);
    expect(await Notification.exists({ kind: 'LEAVE_DECIDED', title: /cancelled by Admin/ })).toBeTruthy();

    const { agent: other } = await loginAs('EMPLOYEE');
    expect((await other.post(`/api/leave-requests/${String(b.body.data.id)}/cancel`).set(CSRF)).status).toBe(
      404,
    );
  });

  it('An Admin’s own leave needs no approval', async () => {
    const { agent: admin, user } = await loginAs('ADMIN');
    const id = await employee(admin, 'Owner Self');
    await link(admin, user.id, id);
    const res = await admin
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: await typeId('CASUAL'), startDate: d('03-02'), endDate: d('03-02') });
    expect(res.body.data.status).toBe('APPROVED');
  });

  it('FR-B5-04 the calendar: Admin sees everyone, a Manager the team, an employee nothing; balances by employee', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const boss = await linkedEmployee(admin, 'Karim Uddin', 'MANAGER');
    const me = await linkedEmployee(admin, 'Rafiq Hasan', 'EMPLOYEE', { managerId: boss.id });
    const outsider = await linkedEmployee(admin, 'Selim Reza');
    const casual = await typeId('CASUAL');
    await me.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: casual, startDate: d('02-27'), endDate: d('03-02') });
    await outsider.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: casual, startDate: d('03-15'), endDate: d('03-15') });
    await outsider.agent
      .post('/api/leave-requests')
      .set(CSRF)
      .send({ leaveTypeId: casual, startDate: d('04-15'), endDate: d('04-15') });

    const all = await admin.get(`/api/leave-calendar?month=${d('03').slice(0, 7)}`);
    expect(all.status).toBe(200);
    expect(all.body.data.map((r: { employee: { name: string } }) => r.employee.name)).toEqual([
      'Rafiq Hasan',
      'Selim Reza',
    ]);
    const team = await boss.agent.get(`/api/leave-calendar?month=${String(Y)}-03`);
    expect(team.body.data.map((r: { employee: { name: string } }) => r.employee.name)).toEqual([
      'Rafiq Hasan',
    ]);
    expect((await me.agent.get(`/api/leave-calendar?month=${String(Y)}-03`)).status).toBe(403);

    expect((await boss.agent.get(`/api/leave-balances?employeeId=${me.id}&year=${String(Y)}`)).status).toBe(
      200,
    );
    expect((await boss.agent.get(`/api/leave-balances?employeeId=${outsider.id}`)).status).toBe(404);
    expect((await me.agent.get(`/api/leave-balances?employeeId=${me.id}`)).status).toBe(403);
  });

  it('leave:year-rollover carries unused Earned leave, capped, and can run twice', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const id = await employee(admin, 'Rafiq Hasan', { joinDate: '2024-01-01' });
    const earned = await LeaveType.findOne({ code: 'EARNED' }).lean();
    // 40 days worked last year → 2 days earned, 1 used, plus 3 carried in → 4 left
    const last = Y - 1;
    await Attendance.insertMany(
      Array.from({ length: 40 }, (_, i) => ({
        employee: id,
        date: `${String(last)}-${String(2 + Math.floor(i / 28)).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
        status: 'PRESENT',
        source: 'ADMIN',
        approval: 'APPROVED',
      })),
    );
    await LeaveBalance.create({ employee: id, leaveType: earned?._id, year: last, carriedIn: 3, used: 1 });
    expect(await yearRollover(Y)).toEqual({ carried: 1 });
    expect(await yearRollover(Y)).toEqual({ carried: 1 });
    expect(
      (await LeaveBalance.findOne({ employee: id, leaveType: earned?._id, year: Y }).lean())?.carriedIn,
    ).toBe(4);
    expect(await LeaveBalance.countDocuments({ year: Y })).toBe(1);
  });
});
