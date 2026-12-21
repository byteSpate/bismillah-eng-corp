import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const employee = (agent: TestAgent, name: string, phone: string, extra: object = {}) =>
  agent
    .post('/api/employees')
    .set(CSRF)
    .send({ name, phone, designation: 'Technician', workUnit: 'ENGINEERING', employmentType: 'PERMANENT', gender: 'MALE', joinDate: '2026-01-01', ...extra });

describe('M5 HR setup', () => {
  it('FR-B4-03 Admin sets the attendance rules; bad times and weekends are refused', async () => {
    const { agent } = await loginAs('ADMIN');
    expect((await agent.get('/api/settings/attendance')).body.data).toEqual({
      officeStart: '09:00',
      officeEnd: '18:00',
      graceMinutes: 15,
      weekendDays: [5],
      requireSelfApproval: true,
    });
    const value = { officeStart: '08:30', officeEnd: '17:30', graceMinutes: 10, weekendDays: [5, 6], requireSelfApproval: true };
    expect((await agent.put('/api/settings/attendance').set(CSRF).send({ value })).body.data).toEqual(value);
    const bad = await agent.put('/api/settings/attendance').set(CSRF).send({ value: { ...value, officeEnd: '08:00' } });
    expect(bad.status).toBe(400);
    expect((await agent.put('/api/settings/attendance').set(CSRF).send({ value: { ...value, officeStart: '9am' } })).status).toBe(400);
    expect((await agent.put('/api/settings/attendance').set(CSRF).send({ value: { ...value, weekendDays: [5, 5] } })).status).toBe(400);
    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.get('/api/settings/attendance')).status).toBe(403);
  });

  it('holidays: Admin adds, renames and deletes; one per date; every role reads them', async () => {
    const { agent } = await loginAs('ADMIN');
    const added = await agent.post('/api/holidays').set(CSRF).send({ date: '2026-12-16', name: 'Victory Day' });
    expect(added.status).toBe(201);
    expect(added.body.data).toMatchObject({ date: '2026-12-16', name: 'Victory Day' });
    await agent.post('/api/holidays').set(CSRF).send({ date: '2026-03-26', name: 'Independence Day' });
    await agent.post('/api/holidays').set(CSRF).send({ date: '2027-02-21', name: 'Language Day' });
    const dup = await agent.post('/api/holidays').set(CSRF).send({ date: '2026-12-16', name: 'Again' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].path).toBe('date');
    const id = String(added.body.data.id);
    expect((await agent.patch(`/api/holidays/${id}`).set(CSRF).send({ name: 'Bijoy Dibosh' })).body.data.name).toBe('Bijoy Dibosh');

    const { agent: staff } = await loginAs('EMPLOYEE');
    const year = await staff.get('/api/holidays?year=2026');
    expect(year.status).toBe(200);
    expect(year.body.data.map((h: { date: string }) => h.date)).toEqual(['2026-03-26', '2026-12-16']);
    expect((await staff.post('/api/holidays').set(CSRF).send({ date: '2026-05-01', name: 'May Day' })).status).toBe(403);
    expect((await staff.delete(`/api/holidays/${id}`).set(CSRF)).status).toBe(403);

    expect((await agent.delete(`/api/holidays/${id}`).set(CSRF)).status).toBe(200);
    expect((await agent.get('/api/holidays?year=2026')).body.data).toHaveLength(1);
    expect((await agent.get('/api/holidays')).status).toBe(400);
  });

  it('a login links to one active employee, on create or later; /auth/me shows it', async () => {
    const { agent } = await loginAs('ADMIN');
    const karim = String((await employee(agent, 'Karim Uddin', '01711000001')).body.data.id);
    const rafiq = String((await employee(agent, 'Rafiq Hasan', '01711000002')).body.data.id);
    const gone = String((await employee(agent, 'Old Hand', '01711000003', { joinDate: '2020-01-01' })).body.data.id);
    await agent.patch(`/api/employees/${gone}`).set(CSRF).send({ isActive: false });

    const made = await agent.post('/api/users').set(CSRF).send({ name: 'Karim', phone: '01811000001', role: 'MANAGER', employeeId: karim });
    expect(made.status).toBe(201);
    expect(made.body.data.user.employee).toMatchObject({ id: karim, code: 'EMP-000001', name: 'Karim Uddin' });
    const userId = String(made.body.data.user.id);
    // One login per employee
    const twice = await agent.post('/api/users').set(CSRF).send({ name: 'Copy', phone: '01811000002', role: 'EMPLOYEE', employeeId: karim });
    expect(twice.status).toBe(409);
    expect(twice.body.error.details[0].path).toBe('employeeId');
    expect((await agent.post('/api/users').set(CSRF).send({ name: 'X', phone: '01811000003', role: 'EMPLOYEE', employeeId: gone })).status).toBe(400);
    // Unlinked is fine (owner, 2026-12-17)
    const plain = await agent.post('/api/users').set(CSRF).send({ name: 'Rafiq', phone: '01811000004', role: 'EMPLOYEE' });
    expect(plain.body.data.user.employee).toBeNull();
    const plainId = String(plain.body.data.user.id);

    // Link later, change, clear
    expect((await agent.patch(`/api/users/${plainId}`).set(CSRF).send({ employeeId: karim })).status).toBe(409);
    expect((await agent.patch(`/api/users/${plainId}`).set(CSRF).send({ employeeId: rafiq })).body.data.employee).toMatchObject({ name: 'Rafiq Hasan' });
    expect((await agent.patch(`/api/users/${userId}`).set(CSRF).send({ employeeId: null })).body.data.employee).toBeNull();
    expect((await agent.patch(`/api/users/${userId}`).set(CSRF).send({ employeeId: karim })).body.data.employee).toMatchObject({ name: 'Karim Uddin' });
    const list = await agent.get('/api/users?role=MANAGER');
    expect(list.body.data.find((u: { id: string }) => u.id === userId).employee.name).toBe('Karim Uddin');
  });

  it('a Manager reads their team and themself, without the assets they hold; an Employee reads no one', async () => {
    const { agent } = await loginAs('ADMIN');
    const boss = String((await employee(agent, 'Karim Uddin', '01711000001')).body.data.id);
    const tech = String((await employee(agent, 'Rafiq Hasan', '01711000002', { managerId: boss })).body.data.id);
    const other = String((await employee(agent, 'Selim Reza', '01711000003')).body.data.id);
    const drill = await agent.post('/api/assets').set(CSRF).send({ tagNo: 'TL-1', name: 'Drill', type: 'TOOL' });
    await agent.post(`/api/assets/${String(drill.body.data.id)}/assign`).set(CSRF).send({ employeeId: tech, date: '2026-12-01' });

    const { agent: manager, user } = await loginAs('MANAGER');
    // Not linked yet: sees no one
    expect((await manager.get('/api/employees')).body.data).toEqual([]);
    await agent.patch(`/api/users/${user.id}`).set(CSRF).send({ employeeId: boss });
    expect((await manager.get('/api/auth/me')).body.data.employeeId).toBe(boss);

    const team = await manager.get('/api/employees');
    expect(team.status).toBe(200);
    expect(team.body.data.map((e: { name: string }) => e.name)).toEqual(['Karim Uddin', 'Rafiq Hasan']);
    const one = await manager.get(`/api/employees/${tech}`);
    expect(one.body.data).toMatchObject({ name: 'Rafiq Hasan', assets: [] });
    expect((await agent.get(`/api/employees/${tech}`)).body.data.assets).toHaveLength(1);
    expect((await manager.get(`/api/employees/${other}`)).status).toBe(404);
    expect((await manager.post('/api/employees').set(CSRF).send({})).status).toBe(403);
    expect((await manager.patch(`/api/employees/${tech}`).set(CSRF).send({ designation: 'Lead' })).status).toBe(403);

    const { agent: staff } = await loginAs('EMPLOYEE');
    expect((await staff.get('/api/employees')).status).toBe(403);
  });
});
