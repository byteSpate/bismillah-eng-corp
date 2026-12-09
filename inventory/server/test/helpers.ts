import mongoose from 'mongoose';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import type { Role } from '@shared/enums';
import { createApp } from '../src/app';
import { connectDb, disconnectDb } from '../src/lib/db';
import { hashPassword } from '../src/modules/auth/password';
import { User } from '../src/modules/users/user.model';

export const PASSWORD = 'Correct-horse-1';
export const CSRF = { 'X-Requested-With': 'bec' } as const;

/** Connects once per file, empties every collection before each test, builds indexes. */
export function useTestDb(): void {
  beforeAll(async () => {
    await connectDb();
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  });
  beforeEach(async () => {
    const collections = await mongoose.connection.db?.collections();
    await Promise.all((collections ?? []).map((c) => c.deleteMany({})));
  });
  afterAll(async () => {
    await disconnectDb();
  });
}

let app: Express | undefined;
export function testApp(): Express {
  app ??= createApp();
  return app;
}

let phoneSeq = 0;
export interface TestUser {
  id: string;
  phone: string;
  role: Role;
}
export async function createUser(
  role: Role,
  overrides: Partial<{ mustChangePassword: boolean; isActive: boolean; email: string; name: string }> = {},
): Promise<TestUser> {
  phoneSeq += 1;
  const phone = `017${String(10_000_000 + phoneSeq).slice(-8)}`;
  const user = await User.create({
    name: overrides.name ?? `${role} ${phoneSeq}`,
    phone,
    email: overrides.email ?? null,
    role,
    passwordHash: await hashPassword(PASSWORD),
    mustChangePassword: overrides.mustChangePassword ?? false,
    isActive: overrides.isActive ?? true,
  });
  return { id: String(user._id), phone, role };
}

/** A supertest agent (keeps cookies) that is logged in as a new user with `role`. */
export async function loginAs(role: Role): Promise<{ agent: TestAgent; user: TestUser }> {
  const user = await createUser(role);
  const agent = request.agent(testApp());
  const res = await agent.post('/api/auth/login').set(CSRF).send({ login: user.phone, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, user };
}

export function cookieValue(setCookie: string[] | string | undefined, name: string): string | undefined {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const line = list.find((c) => c.startsWith(`${name}=`));
  return line?.split(';')[0]?.slice(name.length + 1);
}
