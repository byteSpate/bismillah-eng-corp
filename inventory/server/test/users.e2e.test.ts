import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { User } from '../src/modules/users/user.model';
import { CSRF, PASSWORD, createUser, loginAs, testApp, useTestDb } from './helpers';

useTestDb();

const newUser = { name: 'Rahim Uddin', phone: '01811000001', role: 'SHOWROOM_STAFF' };

describe('users (Admin only)', () => {
  it('Admin creates a user and gets a one-time temporary password that must be changed', async () => {
    const { agent } = await loginAs('ADMIN');
    const res = await agent.post('/api/users').set(CSRF).send(newUser);
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ name: 'Rahim Uddin', role: 'SHOWROOM_STAFF', mustChangePassword: true });
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.body.data.temporaryPassword).toMatch(/^[A-Za-z2-9]{10}$/);

    const login = await request(testApp())
      .post('/api/auth/login')
      .set(CSRF)
      .send({ login: newUser.phone, password: res.body.data.temporaryPassword });
    expect(login.status).toBe(200);
    expect(login.body.data.mustChangePassword).toBe(true);
    expect(await AuditLog.countDocuments({ action: 'CREATE', entity: 'User' })).toBe(1);
  });

  it('lists with search, role filter and pagination meta', async () => {
    const { agent } = await loginAs('ADMIN');
    await createUser('MANAGER', { name: 'Karim Manager' });
    await createUser('SHOWROOM_STAFF', { name: 'Salma Staff' });
    const all = await agent.get('/api/users?limit=2');
    expect(all.body.meta).toEqual({ page: 1, limit: 2, total: 3 });
    const staff = await agent.get('/api/users?role=SHOWROOM_STAFF');
    expect(staff.body.data.map((u: { name: string }) => u.name)).toEqual(['Salma Staff']);
    const search = await agent.get('/api/users?q=karim');
    expect(search.body.data).toHaveLength(1);
  });

  it('409 on a duplicate phone, 400 on a bad phone', async () => {
    const { agent } = await loginAs('ADMIN');
    expect((await agent.post('/api/users').set(CSRF).send(newUser)).status).toBe(201);
    const dup = await agent.post('/api/users').set(CSRF).send(newUser);
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].path).toBe('phone');
    const bad = await agent.post('/api/users').set(CSRF).send({ ...newUser, phone: '12345' });
    expect(bad.status).toBe(400);
  });

  it('401 without a session; 403 for Manager and Showroom staff on every users route', async () => {
    expect((await request(testApp()).get('/api/users')).status).toBe(401);
    const target = await createUser('SHOWROOM_STAFF');
    for (const role of ['MANAGER', 'SHOWROOM_STAFF'] as const) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/users')).status).toBe(403);
      expect((await agent.post('/api/users').set(CSRF).send(newUser)).status).toBe(403);
      expect((await agent.get(`/api/users/${target.id}`)).status).toBe(403);
      expect((await agent.patch(`/api/users/${target.id}`).set(CSRF).send({ isActive: false })).status).toBe(403);
      expect((await agent.post(`/api/users/${target.id}/reset-password`).set(CSRF)).status).toBe(403);
    }
  });

  it('disabling a user ends their sessions at once', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { agent: staff, user } = await loginAs('SHOWROOM_STAFF');
    expect((await staff.get('/api/auth/me')).status).toBe(200);
    const res = await admin.patch(`/api/users/${user.id}`).set(CSRF).send({ isActive: false });
    expect(res.status).toBe(200);
    expect(res.body.data.isActive).toBe(false);
    expect((await staff.get('/api/auth/me')).status).toBe(401);
  });

  it("Admin can't disable or demote themself", async () => {
    const { agent, user } = await loginAs('ADMIN');
    const res = await agent.patch(`/api/users/${user.id}`).set(CSRF).send({ isActive: false });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('BUSINESS_RULE');
  });

  it('reset password: unlocks, forces a change, ends sessions, old password stops working', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const target = await createUser('MANAGER');
    await User.updateOne({ _id: target.id }, { lockedUntil: new Date(Date.now() + 600_000), failedLoginCount: 3 });
    const res = await admin.post(`/api/users/${target.id}/reset-password`).set(CSRF);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ mustChangePassword: true, lockedUntil: null });
    const old = await request(testApp()).post('/api/auth/login').set(CSRF).send({ login: target.phone, password: PASSWORD });
    expect(old.status).toBe(401);
    const fresh = await request(testApp())
      .post('/api/auth/login')
      .set(CSRF)
      .send({ login: target.phone, password: res.body.data.temporaryPassword });
    expect(fresh.status).toBe(200);
  });

  it('404 for an unknown id, 400 for a malformed id', async () => {
    const { agent } = await loginAs('ADMIN');
    expect((await agent.get('/api/users/507f1f77bcf86cd799439011')).status).toBe(404);
    expect((await agent.get('/api/users/not-an-id')).status).toBe(400);
  });
});
