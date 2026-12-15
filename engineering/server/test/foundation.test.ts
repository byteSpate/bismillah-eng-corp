import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { withTx } from '../src/lib/db';
import { nextCode, nextDocNumber } from '../src/lib/sequence';
import { errorHandler } from '../src/middlewares/error-handler';
import { idempotency } from '../src/middlewares/idempotency';
import { requestId } from '../src/middlewares/request-id';
import { stripOperators } from '../src/middlewares/validate';
import { useTestDb } from './helpers';

useTestDb();

describe('counters', () => {
  it('numbers documents per prefix and year, padded to 6 digits', async () => {
    expect(await nextDocNumber('SAL', '2026')).toBe('SAL-2026-000001');
    expect(await nextDocNumber('SAL', '2026')).toBe('SAL-2026-000002');
    expect(await nextDocNumber('SAL', '2027')).toBe('SAL-2027-000001');
    expect(await nextCode('CUS')).toBe('CUS-000001');
  });

  it('a number taken inside a failed transaction is rolled back', async () => {
    await expect(
      withTx(async (session) => {
        await nextDocNumber('PUR', '2026', session);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await nextDocNumber('PUR', '2026')).toBe('PUR-2026-000001');
  });

  it('parallel requests never get the same number', async () => {
    const numbers = await Promise.all(Array.from({ length: 20 }, () => nextDocNumber('EXP', '2026')));
    expect(new Set(numbers).size).toBe(20);
  });
});

describe('withTx', () => {
  it('commits all writes or none', async () => {
    const Thing = mongoose.models.TxThing ?? mongoose.model('TxThing', new mongoose.Schema({ n: Number }));
    await Thing.init();
    await withTx(async (session) => {
      await Thing.create([{ n: 1 }, { n: 2 }], { session, ordered: true });
    });
    await expect(
      withTx(async (session) => {
        await Thing.create([{ n: 3 }], { session });
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(await Thing.countDocuments()).toBe(2);
  });
});

describe('stripOperators', () => {
  it('drops $-keys and dotted keys at any depth', () => {
    expect(stripOperators({ a: 1, $where: 'x', 'b.c': 2, d: { $gt: 1, e: [{ $ne: 1, f: 2 }] } })).toEqual({
      a: 1,
      d: { e: [{ f: 2 }] },
    });
  });
});

describe('idempotency middleware', () => {
  function appWithCounter(): { app: express.Express; calls: () => number } {
    let count = 0;
    const app = express();
    app.use(express.json());
    app.use(requestId);
    app.use((_req, res, next) => {
      res.locals.auth = {
        userId: '507f1f77bcf86cd799439011',
        role: 'ADMIN',
        name: 'Test',
        permissions: [],
        mustChangePassword: false,
      };
      next();
    });
    app.post('/things', idempotency, (req, res) => {
      count += 1;
      if (req.body.fail === true) {
        res.status(422).json({ success: false });
        return;
      }
      res.status(201).json({ success: true, data: { n: count } });
    });
    app.use(errorHandler);
    return { app, calls: () => count };
  }

  it('requires the header', async () => {
    const { app } = appWithCounter();
    const res = await request(app).post('/things').send({});
    expect(res.status).toBe(400);
  });

  it('replays the stored response for the same key and body, without running the handler again', async () => {
    const { app, calls } = appWithCounter();
    const first = await request(app).post('/things').set('Idempotency-Key', 'key-00000001').send({ a: 1 });
    const again = await request(app).post('/things').set('Idempotency-Key', 'key-00000001').send({ a: 1 });
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(calls()).toBe(1);
  });

  it('409 when the same key comes with a different body', async () => {
    const { app } = appWithCounter();
    await request(app).post('/things').set('Idempotency-Key', 'key-00000002').send({ a: 1 });
    const res = await request(app).post('/things').set('Idempotency-Key', 'key-00000002').send({ a: 2 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE');
  });

  it('does not keep failed responses, so the same key can be retried', async () => {
    const { app, calls } = appWithCounter();
    const failed = await request(app).post('/things').set('Idempotency-Key', 'key-00000003').send({ fail: true });
    expect(failed.status).toBe(422);
    const retry = await request(app).post('/things').set('Idempotency-Key', 'key-00000003').send({ fail: true });
    expect(retry.status).toBe(422);
    expect(calls()).toBe(2);
  });
});

describe('escapeRegex', () => {
  it('makes user text match literally', async () => {
    const { escapeRegex } = await import('../src/lib/pagination');
    const text = `a.b*c+(d)[e]$f^g|h?i{j}k${String.fromCharCode(92)}l`;
    expect(new RegExp(`^${escapeRegex(text)}$`).test(text)).toBe(true);
    expect(new RegExp(escapeRegex('a.b')).test('axb')).toBe(false);
  });
});
