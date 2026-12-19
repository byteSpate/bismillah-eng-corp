import type TestAgent from 'supertest/lib/agent';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { Attendance } from '../src/modules/attendance/attendance.model';
import { closeDay } from '../src/modules/attendance/attendance.service';
import { Notification } from '../src/modules/notifications/notification.model';
import { CSRF, loginAs, testApp, useTestDb } from './helpers';

useTestDb();

let phone = 0;
const employee = async (admin: TestAgent, name: string, extra: object = {}): Promise<string> => {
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
      joinDate: '2026-01-01',
      ...extra,
    });
  expect(res.status).toBe(201);
  return String(res.body.data.id);
};
/** Rules that make any check-in today Late on a workday (start 00:00, no grace, no weekend). */
const lateRules = { officeStart: '00:00', officeEnd: '23:59', graceMinutes: 0, weekendDays: [], requireSelfApproval: true };
const setRules = async (admin: TestAgent, value: object = lateRules) => {
  expect((await admin.put('/api/settings/attendance').set(CSRF).send({ value })).status).toBe(200);
};
const link = async (admin: TestAgent, userId: string, employeeId: string) => {
  expect((await admin.patch(`/api/users/${userId}`).set(CSRF).send({ employeeId })).status).toBe(200);
};

describe('M5 attendance', () => {
  it('FR-B4-01 an unlinked login is told to ask Admin and cannot check in', async () => {
    const { agent } = await loginAs('EMPLOYEE');
    const today = await agent.get('/api/attendance/me/today');
    expect(today.status).toBe(200);
    expect(today.body.data).toMatchObject({ linked: false, canCheckIn: false, day: null });
    const res = await agent.post('/api/attendance/check-in').set(CSRF);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/ask Admin/);
  });

  it('FR-B4-01 FR-B4-03 self check-in records server time, Late and Pending; a second tap changes nothing', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    await setRules(admin);
    const id = await employee(admin, 'Rafiq Hasan');
    const { agent, user } = await loginAs('EMPLOYEE');
    await link(admin, user.id, id);

    expect((await agent.post('/api/attendance/check-out').set(CSRF)).status).toBe(422);
    const first = await agent.post('/api/attendance/check-in').set(CSRF);
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ linked: true, canCheckIn: false, canCheckOut: true, dayKind: 'WORKDAY' });
    expect(first.body.data.day).toMatchObject({ status: 'LATE', approval: 'PENDING', source: 'SELF', date: todayBizDate() });
    expect(first.body.data.day.lateMinutes).toBeGreaterThan(0);
    const again = await agent.post('/api/attendance/check-in').set(CSRF);
    expect(again.status).toBe(200);
    expect(again.body.data.day.checkInAt).toBe(first.body.data.day.checkInAt);

    const out = await agent.post('/api/attendance/check-out').set(CSRF);
    expect(out.body.data).toMatchObject({ canCheckIn: false, canCheckOut: false });
    expect(out.body.data.day.workedMinutes).toBeGreaterThanOrEqual(0);
    expect((await agent.post('/api/attendance/check-out').set(CSRF)).body.data.day.checkOutAt).toBe(out.body.data.day.checkOutAt);
    expect((await Attendance.findOne({}).lean())?.checkInIp).toBeTruthy();

    // Their own days only, and no correcting or approving
    const mine = await agent.get('/api/attendance');
    expect(mine.body.data).toHaveLength(1);
    const dayId = String(first.body.data.day.id);
    expect((await agent.patch(`/api/attendance/${dayId}`).set(CSRF).send({ status: 'PRESENT', reason: 'Mine' })).status).toBe(403);
    expect((await agent.post(`/api/attendance/${dayId}/approve`).set(CSRF)).status).toBe(403);
    expect((await agent.get('/api/attendance/report?month=2026-12')).status).toBe(403);
  });

  it('self check-in can be off for an employee, and Admin’s own check-in needs no approval', async () => {
    const { agent: admin, user: adminUser } = await loginAs('ADMIN');
    await setRules(admin, { ...lateRules, officeStart: '23:58', officeEnd: '23:59' });
    const machine = await employee(admin, 'Machine Man', { selfCheckInAllowed: false });
    const { agent, user } = await loginAs('EMPLOYEE');
    await link(admin, user.id, machine);
    expect((await agent.get('/api/attendance/me/today')).body.data).toMatchObject({ linked: true, selfCheckInAllowed: false, canCheckIn: false });
    expect((await agent.post('/api/attendance/check-in').set(CSRF)).status).toBe(422);

    const boss = await employee(admin, 'Owner Self');
    await link(admin, adminUser.id, boss);
    const res = await admin.post('/api/attendance/check-in').set(CSRF);
    expect(res.body.data.day).toMatchObject({ approval: 'NOT_REQUIRED' });
    expect(['PRESENT', 'LATE']).toContain(res.body.data.day.status);
  });

  it('FR-B4-05 a Manager sees and approves their team, never their own day; reject makes the day Absent and tells the employee', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    await setRules(admin);
    const boss = await employee(admin, 'Karim Uddin');
    const tech = await employee(admin, 'Rafiq Hasan', { managerId: boss });
    const helper = await employee(admin, 'Babul Mia', { managerId: boss });
    const other = await employee(admin, 'Selim Reza');
    const { agent: manager, user: managerUser } = await loginAs('MANAGER');
    await link(admin, managerUser.id, boss);
    const logins: Record<string, TestAgent> = {};
    for (const [name, id] of [['tech', tech], ['helper', helper], ['other', other]] as const) {
      const { agent, user } = await loginAs('EMPLOYEE');
      await link(admin, user.id, id);
      await agent.post('/api/attendance/check-in').set(CSRF);
      logins[name] = agent;
    }
    const mineRes = await manager.post('/api/attendance/check-in').set(CSRF);
    expect(mineRes.body.data.day.approval).toBe('PENDING');

    const daily = await manager.get(`/api/attendance?date=${todayBizDate()}`);
    expect(daily.status).toBe(200);
    expect(daily.body.data.map((r: { employee: { name: string } }) => r.employee.name)).toEqual(['Babul Mia', 'Karim Uddin', 'Rafiq Hasan']);
    const idOf = (name: string) => String(daily.body.data.find((r: { employee: { name: string } }) => r.employee.name === name).id);
    const pending = await manager.get(`/api/attendance?date=${todayBizDate()}&approval=PENDING`);
    expect(pending.body.data).toHaveLength(3);

    // Own day: Admin decides
    const own = await manager.post(`/api/attendance/${idOf('Karim Uddin')}/approve`).set(CSRF);
    expect(own.status).toBe(422);
    // Not their team
    const otherDay = (await admin.get(`/api/attendance?date=${todayBizDate()}&employeeId=${other}`)).body.data[0].id;
    expect((await manager.post(`/api/attendance/${String(otherDay)}/approve`).set(CSRF)).status).toBe(404);

    const ok = await manager.post(`/api/attendance/${idOf('Rafiq Hasan')}/approve`).set(CSRF);
    expect(ok.body.data.approval).toBe('APPROVED');
    expect((await manager.post(`/api/attendance/${idOf('Rafiq Hasan')}/approve`).set(CSRF)).status).toBe(409);

    expect((await manager.post(`/api/attendance/${idOf('Babul Mia')}/reject`).set(CSRF).send({})).status).toBe(400);
    const rejected = await manager.post(`/api/attendance/${idOf('Babul Mia')}/reject`).set(CSRF).send({ note: 'Was not on site' });
    expect(rejected.body.data).toMatchObject({ approval: 'REJECTED', status: 'ABSENT', approvalNote: 'Was not on site', lateMinutes: 0 });
    expect(rejected.body.data.checkInAt).not.toBeNull();
    const told = await Notification.find({ kind: 'ATTENDANCE_REJECTED' }).lean();
    expect(told).toHaveLength(1);
    expect(told[0]?.body).toBe('Was not on site');

    // Bulk: Admin approves the rest; decided days are skipped
    const bulk = await admin.post('/api/attendance/approve-bulk').set(CSRF).send({ ids: [idOf('Karim Uddin'), idOf('Rafiq Hasan'), String(otherDay)] });
    expect(bulk.body.data).toEqual({ approved: 2, skipped: 1 });
    expect((await manager.post('/api/attendance/approve-bulk').set(CSRF).send({ ids: [String(otherDay)] })).status).toBe(404);
    expect((await logins.tech?.post('/api/attendance/approve-bulk').set(CSRF).send({ ids: [String(otherDay)] }))?.status).toBe(403);
  });

  it('FR-B4-04 Admin enters and corrects a day with a reason; times decide Late and worked time', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    await setRules(admin, { officeStart: '09:00', officeEnd: '18:00', graceMinutes: 15, weekendDays: [5], requireSelfApproval: true });
    const tech = await employee(admin, 'Rafiq Hasan');

    const noReason = await admin.post('/api/attendance').set(CSRF).send({ employeeId: tech, date: '2026-11-02', checkInAt: '2026-11-02T09:30:00+06:00' });
    expect(noReason.status).toBe(400);
    const made = await admin
      .post('/api/attendance')
      .set(CSRF)
      .send({ employeeId: tech, date: '2026-11-02', checkInAt: '2026-11-02T09:30:00+06:00', reason: 'Forgot his phone' });
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({ status: 'LATE', lateMinutes: 30, source: 'ADMIN', missingCheckOut: true, approval: 'NOT_REQUIRED' });
    expect((await admin.post('/api/attendance').set(CSRF).send({ employeeId: tech, date: '2026-11-02', status: 'ABSENT', reason: 'Again' })).status).toBe(409);
    expect((await admin.post('/api/attendance').set(CSRF).send({ employeeId: tech, date: '2099-01-01', status: 'ABSENT', reason: 'Later' })).status).toBe(400);
    expect((await admin.post('/api/attendance').set(CSRF).send({ employeeId: tech, date: '2025-12-31', status: 'ABSENT', reason: 'Before' })).status).toBe(400);

    const id = String(made.body.data.id);
    const bad = await admin.patch(`/api/attendance/${id}`).set(CSRF).send({ checkOutAt: '2026-11-02T08:00:00+06:00', reason: 'Wrong' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('checkOutAt');
    expect((await admin.patch(`/api/attendance/${id}`).set(CSRF).send({ checkInAt: '2026-11-03T09:00:00+06:00', reason: 'Other day' })).status).toBe(400);

    const fixed = await admin
      .patch(`/api/attendance/${id}`)
      .set(CSRF)
      .send({ checkInAt: '2026-11-02T09:10:00+06:00', checkOutAt: '2026-11-02T18:00:00+06:00', reason: 'Gate log shows 9:10' });
    expect(fixed.body.data).toMatchObject({ status: 'PRESENT', lateMinutes: 0, workedMinutes: 530, missingCheckOut: false });
    expect(fixed.body.data.corrections.map((c: { reason: string }) => c.reason)).toEqual(['Forgot his phone', 'Gate log shows 9:10']);
    const absent = await admin.patch(`/api/attendance/${id}`).set(CSRF).send({ status: 'ABSENT', reason: 'Left early, unpaid' });
    expect(absent.body.data).toMatchObject({ status: 'ABSENT', lateMinutes: 0 });

    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.patch(`/api/attendance/${id}`).set(CSRF).send({ status: 'PRESENT', reason: 'Nope' })).status).toBe(403);
    expect((await manager.post('/api/attendance').set(CSRF).send({ employeeId: tech, date: '2026-11-03', status: 'ABSENT', reason: 'Nope' })).status).toBe(403);
  });

  it('close-day marks Absent, Weekend and Holiday for everyone on the books, flags missing check-outs, and is safe to rerun', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const tech = await employee(admin, 'Rafiq Hasan');
    const machine = await employee(admin, 'Machine Man', { selfCheckInAllowed: false });
    await employee(admin, 'New Joiner', { joinDate: '2026-12-01' });
    const gone = await employee(admin, 'Old Hand');
    await admin.patch(`/api/employees/${gone}`).set(CSRF).send({ isActive: false });
    await admin.post('/api/holidays').set(CSRF).send({ date: '2026-11-03', name: 'Test Holiday' });
    // 2026-11-02 is a Monday, 2026-11-06 a Friday (default weekend)
    await admin.post('/api/attendance').set(CSRF).send({ employeeId: tech, date: '2026-11-02', checkInAt: '2026-11-02T08:55:00+06:00', reason: 'Entered' });
    await Attendance.updateOne({}, { $set: { missingCheckOut: false } });

    expect(await closeDay('2026-11-02')).toEqual({ created: 1, flagged: 1 });
    expect(await closeDay('2026-11-02')).toEqual({ created: 0, flagged: 0 });
    await closeDay('2026-11-03');
    await closeDay('2026-11-06');
    const byDate = async (date: string) => (await Attendance.find({ date }).lean()).map((d) => d.status).sort();
    expect(await byDate('2026-11-02')).toEqual(['ABSENT', 'PRESENT']);
    expect((await Attendance.findOne({ date: '2026-11-02', employee: machine }).lean())?.source).toBe('SYSTEM');
    expect(await byDate('2026-11-03')).toEqual(['HOLIDAY', 'HOLIDAY']);
    expect(await byDate('2026-11-06')).toEqual(['WEEKEND', 'WEEKEND']);
  });

  it('FR-B4-05 the month report counts each status; Admin sees all, a Manager the team; Excel and PDF export', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const boss = await employee(admin, 'Karim Uddin');
    const tech = await employee(admin, 'Rafiq Hasan', { managerId: boss });
    await employee(admin, 'Selim Reza');
    await admin.post('/api/attendance').set(CSRF).send({ employeeId: tech, date: '2026-11-02', checkInAt: '2026-11-02T09:40:00+06:00', checkOutAt: '2026-11-02T18:00:00+06:00', reason: 'Entered' });
    await admin.post('/api/attendance').set(CSRF).send({ employeeId: tech, date: '2026-11-04', checkInAt: '2026-11-04T08:50:00+06:00', reason: 'Entered' });
    await closeDay('2026-11-05');

    const all = await admin.get('/api/attendance/report?month=2026-11');
    expect(all.status).toBe(200);
    expect(all.body.data.days).toHaveLength(30);
    expect(all.body.data.days[5]).toEqual({ date: '2026-11-06', dayKind: 'WEEKEND' });
    const rafiq = all.body.data.rows.find((r: { employee: { name: string } }) => r.employee.name === 'Rafiq Hasan');
    expect(rafiq).toMatchObject({ present: 2, late: 1, absent: 1, missingCheckOut: 1 });
    expect(rafiq.cells.slice(0, 6)).toEqual([null, 'LATE', null, 'PRESENT', 'ABSENT', 'WEEKEND']);
    expect(all.body.data.rows).toHaveLength(3);

    const { agent: manager, user } = await loginAs('MANAGER');
    await link(admin, user.id, boss);
    const team = await manager.get('/api/attendance/report?month=2026-11');
    expect(team.body.data.rows.map((r: { employee: { name: string } }) => r.employee.name)).toEqual(['Karim Uddin', 'Rafiq Hasan']);

    const xlsx = await admin.get('/api/attendance/report/export?month=2026-11');
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
    const pdf = await admin.get('/api/attendance/report/export?month=2026-11&format=pdf');
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((await admin.get('/api/attendance/report?month=2026-13')).status).toBe(400);
  });

  it('FR-B4-02 the attendance machine push routes are reserved and answer 501 in plain text', async () => {
    const res = await request(testApp()).post('/api/iclock/cdata?SN=TEST').send('PIN=1');
    expect(res.status).toBe(501);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect((await request(testApp()).get('/api/iclock/getrequest?SN=TEST')).status).toBe(501);
  });
});
