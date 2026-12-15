import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../src/config/constants';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { RefreshToken } from '../src/modules/auth/refresh-token.model';
import { User } from '../src/modules/users/user.model';
import { CSRF, PASSWORD, cookieValue, createUser, loginAs, testApp, useTestDb } from './helpers';

useTestDb();

const login = (body: object) => request(testApp()).post('/api/auth/login').set(CSRF).send(body);

describe('POST /auth/login', () => {
  it('logs in by phone, sets httpOnly SameSite=Strict cookies, returns the user', async () => {
    const u = await createUser('MANAGER');
    const res = await login({ login: u.phone, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ id: u.id, role: 'MANAGER', mustChangePassword: false, employeeId: null });
    expect(res.body.data.user.permissions).toEqual(['attendance.self', 'attendance.team', 'leave.self', 'leave.team']);
    const cookies = res.headers['set-cookie'] as unknown as string[];
    const at = cookies.find((c) => c.startsWith(`${ACCESS_COOKIE}=`));
    const rt = cookies.find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
    expect(at).toMatch(/HttpOnly/);
    expect(at).toMatch(/SameSite=Strict/);
    expect(rt).toMatch(/Path=\/api\/auth/);
  });

  it('logs in by email, case-insensitive', async () => {
    const u = await createUser('ADMIN', { email: 'owner@example.com' });
    const res = await login({ login: 'Owner@Example.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(u.id);
  });

  it('gives the same message for a wrong password and an unknown login (no enumeration)', async () => {
    const u = await createUser('EMPLOYEE');
    const wrong = await login({ login: u.phone, password: 'nope-nope' });
    const unknown = await login({ login: '01999999999', password: 'nope-nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
    expect(await AuditLog.countDocuments({ action: 'LOGIN_FAIL' })).toBe(2);
  });

  it('locks the account on the 5th failure and refuses even the right password while locked', async () => {
    const u = await createUser('EMPLOYEE');
    for (let i = 0; i < 4; i += 1) expect((await login({ login: u.phone, password: 'bad-pass' })).status).toBe(401);
    const fifth = await login({ login: u.phone, password: 'bad-pass' });
    expect(fifth.status).toBe(403);
    expect(fifth.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(fifth.body.error.message).toMatch(/Try again after \d{1,2}:\d{2} [AP]M/);
    const right = await login({ login: u.phone, password: PASSWORD });
    expect(right.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('lets the user in again after the lock expires', async () => {
    const u = await createUser('MANAGER');
    await User.updateOne({ _id: u.id }, { lockedUntil: new Date(Date.now() - 1000) });
    const res = await login({ login: u.phone, password: PASSWORD });
    expect(res.status).toBe(200);
    const fresh = await User.findById(u.id).lean();
    expect(fresh?.lockedUntil).toBeNull();
    expect(fresh?.failedLoginCount).toBe(0);
  });

  it('refuses a disabled account with its own message', async () => {
    const u = await createUser('MANAGER', { isActive: false });
    const res = await login({ login: u.phone, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('rate-limits a network after 20 failures in 15 minutes (429)', async () => {
    const u = await createUser('MANAGER');
    await login({ login: u.phone, password: 'bad-pass' });
    const ip = (await AuditLog.findOne({ action: 'LOGIN_FAIL' }).lean())?.ip;
    expect(ip).toBeTruthy();
    await AuditLog.insertMany(Array.from({ length: 19 }, () => ({ action: 'LOGIN_FAIL', entity: 'User', ip })));
    const res = await login({ login: u.phone, password: PASSWORD });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });

  it('400 with field details for a bad body; 403 without the CSRF header', async () => {
    const bad = await request(testApp()).post('/api/auth/login').set(CSRF).send({ login: '' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    expect(bad.body.error.details.map((d: { path: string }) => d.path)).toEqual(['login', 'password']);
    expect(bad.body.error.requestId).toBeTruthy();
    const noCsrf = await request(testApp()).post('/api/auth/login').send({ login: 'x', password: 'y' });
    expect(noCsrf.status).toBe(403);
  });
});

describe('session', () => {
  it('GET /auth/me needs a session (401)', async () => {
    const res = await request(testApp()).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('an expired access token answers TOKEN_EXPIRED, and /auth/refresh rotates the refresh token', async () => {
    const { agent, user } = await loginAs('MANAGER');
    const expired = jwt.sign({ role: 'MANAGER', ver: 0 }, process.env.JWT_ACCESS_SECRET ?? '', {
      subject: user.id,
      expiresIn: -10,
    });
    const res = await request(testApp()).get('/api/auth/me').set('Cookie', `${ACCESS_COOKIE}=${expired}`);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');

    const refreshed = await agent.post('/api/auth/refresh').set(CSRF);
    expect(refreshed.status).toBe(204);
    expect(await RefreshToken.countDocuments({ user: user.id, revokedAt: null })).toBe(1);
    expect(await RefreshToken.countDocuments({ user: user.id })).toBe(2);
    expect((await agent.get('/api/auth/me')).status).toBe(200);
  });

  it('reusing a rotated refresh token after the grace window ends the whole family', async () => {
    const u = await createUser('MANAGER');
    const first = await login({ login: u.phone, password: PASSWORD });
    const oldRt = cookieValue(first.headers['set-cookie'], REFRESH_COOKIE);
    const rotate = await request(testApp())
      .post('/api/auth/refresh')
      .set(CSRF)
      .set('Cookie', `${REFRESH_COOKIE}=${oldRt}`);
    expect(rotate.status).toBe(204);
    await RefreshToken.updateMany({ revokedAt: { $ne: null } }, { revokedAt: new Date(Date.now() - 60_000) });

    const replay = await request(testApp())
      .post('/api/auth/refresh')
      .set(CSRF)
      .set('Cookie', `${REFRESH_COOKIE}=${oldRt}`);
    expect(replay.status).toBe(401);
    expect(await RefreshToken.countDocuments({ user: u.id, revokedAt: null })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'TOKEN_REUSE' })).toBe(1);
  });

  it('logout revokes the refresh token and clears cookies', async () => {
    const { agent, user } = await loginAs('EMPLOYEE');
    const res = await agent.post('/api/auth/logout').set(CSRF);
    expect(res.status).toBe(204);
    expect(await RefreshToken.countDocuments({ user: user.id, revokedAt: null })).toBe(0);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('a role change ends existing sessions at once (tokenVersion)', async () => {
    const { agent, user } = await loginAs('MANAGER');
    await User.updateOne({ _id: user.id }, { $inc: { tokenVersion: 1 } });
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });
});

describe('must change password', () => {
  it('only /auth routes work until the password is changed; changing it unlocks the app', async () => {
    const u = await createUser('ADMIN', { mustChangePassword: true });
    const agent = request.agent(testApp());
    const res = await agent.post('/api/auth/login').set(CSRF).send({ login: u.phone, password: PASSWORD });
    expect(res.body.data.mustChangePassword).toBe(true);

    const blocked = await agent.get('/api/users');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await agent.get('/api/auth/me')).status).toBe(200);

    const sameAsOld = await agent
      .post('/api/auth/change-password')
      .set(CSRF)
      .send({ currentPassword: PASSWORD, newPassword: PASSWORD });
    expect(sameAsOld.status).toBe(400);

    const wrongCurrent = await agent
      .post('/api/auth/change-password')
      .set(CSRF)
      .send({ currentPassword: 'wrong-one', newPassword: 'Brand-new-pass-9' });
    expect(wrongCurrent.status).toBe(400);
    expect(wrongCurrent.body.error.details[0].path).toBe('currentPassword');

    const changed = await agent
      .post('/api/auth/change-password')
      .set(CSRF)
      .send({ currentPassword: PASSWORD, newPassword: 'Brand-new-pass-9' });
    expect(changed.status).toBe(200);
    expect(changed.body.data.mustChangePassword).toBe(false);
    expect((await agent.get('/api/users')).status).toBe(200);
    expect((await login({ login: u.phone, password: 'Brand-new-pass-9' })).status).toBe(200);
  });
});

describe('errors and health', () => {
  it('GET /health is public', async () => {
    const res = await request(testApp()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', db: 'up' });
  });
  it('unknown routes answer 404 in the envelope; bad JSON answers 400', async () => {
    const res = await request(testApp()).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
    const bad = await request(testApp())
      .post('/api/auth/login')
      .set(CSRF)
      .set('Content-Type', 'application/json')
      .send('{"login":');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
  });
});
