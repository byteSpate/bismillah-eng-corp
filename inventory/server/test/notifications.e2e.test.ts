import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { Notification } from '../src/modules/notifications/notification.model';
import { CSRF, createUser, loginAs, testApp, useTestDb } from './helpers';

useTestDb();

const NO_ID = '0123456789abcdef01234567';

/** Saves `count` notifications for a user, one minute apart, "Note 1" the oldest. */
async function notify(user: string, count: number): Promise<string[]> {
  const start = Date.now() - count * 60_000;
  const docs = await Notification.insertMany(
    Array.from({ length: count }, (_, i) => ({
      user,
      kind: 'REFUND_DECIDED',
      title: `Note ${i + 1}`,
      body: null,
      link: '/sales/refunds',
      createdAt: new Date(start + i * 60_000),
    })),
  );
  return docs.map((d) => String(d._id));
}

describe('notifications (trd.md §6.4: any role, own only)', () => {
  it('every role lists its own, newest first, with a page and a total', async () => {
    const other = await createUser('ADMIN');
    await notify(other.id, 2);
    for (const role of ['ADMIN', 'MANAGER', 'SHOWROOM_STAFF'] as const) {
      const { agent, user } = await loginAs(role);
      await notify(user.id, 3);
      const res = await agent.get('/api/notifications?limit=2');
      expect(res.status).toBe(200);
      expect(res.body.meta).toEqual({ page: 1, limit: 2, total: 3 });
      expect(res.body.data.map((n: { title: string }) => n.title)).toEqual(['Note 3', 'Note 2']);
      expect(res.body.data[0]).toEqual({
        id: expect.any(String),
        kind: 'REFUND_DECIDED',
        title: 'Note 3',
        body: null,
        link: '/sales/refunds',
        readAt: null,
        createdAt: expect.any(String),
      });
      expect((await agent.get('/api/notifications/unread-count')).body.data).toEqual({ count: 3 });
    }
  });

  it('reading one lowers the count, and reading it again keeps the first time', async () => {
    const { agent, user } = await loginAs('SHOWROOM_STAFF');
    const [first] = await notify(user.id, 2);
    expect((await agent.post(`/api/notifications/${first}/read`).set(CSRF)).status).toBe(204);
    expect((await agent.get('/api/notifications/unread-count')).body.data).toEqual({ count: 1 });

    const readAt = (await Notification.findById(first).lean())?.readAt;
    expect(readAt).toBeInstanceOf(Date);
    expect((await agent.post(`/api/notifications/${first}/read`).set(CSRF)).status).toBe(204);
    expect((await Notification.findById(first).lean())?.readAt).toEqual(readAt);
  });

  it('read-all marks only your own', async () => {
    const { agent, user } = await loginAs('MANAGER');
    const other = await createUser('MANAGER');
    await notify(user.id, 3);
    await notify(other.id, 2);
    expect((await agent.post('/api/notifications/read-all').set(CSRF)).status).toBe(204);
    expect((await agent.get('/api/notifications/unread-count')).body.data).toEqual({ count: 0 });
    expect(await Notification.countDocuments({ user: other.id, readAt: null })).toBe(2);
  });

  it("404 for someone else's notification, even for Admin, and it stays unread", async () => {
    const owner = await createUser('SHOWROOM_STAFF');
    const [id] = await notify(owner.id, 1);
    const { agent } = await loginAs('ADMIN');
    expect((await agent.post(`/api/notifications/${id}/read`).set(CSRF)).status).toBe(404);
    expect((await agent.post(`/api/notifications/${NO_ID}/read`).set(CSRF)).status).toBe(404);
    expect(await Notification.countDocuments({ user: owner.id, readAt: null })).toBe(1);
  });

  it('400 for a bad id or page', async () => {
    const { agent } = await loginAs('ADMIN');
    expect((await agent.post('/api/notifications/nope/read').set(CSRF)).status).toBe(400);
    expect((await agent.get('/api/notifications?limit=1000')).status).toBe(400);
  });

  it('401 without a login', async () => {
    const app = testApp();
    expect((await request(app).get('/api/notifications')).status).toBe(401);
    expect((await request(app).get('/api/notifications/unread-count')).status).toBe(401);
    expect((await request(app).post(`/api/notifications/${NO_ID}/read`).set(CSRF)).status).toBe(401);
    expect((await request(app).post('/api/notifications/read-all').set(CSRF)).status).toBe(401);
  });
});
