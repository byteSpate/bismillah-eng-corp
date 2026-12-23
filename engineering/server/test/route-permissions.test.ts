import { describe, expect, it } from 'vitest';
import { testApp } from './helpers';
import { collectRoutes } from './route-walk';

describe('route-permission check (default deny, trd.md §5.5)', () => {
  const routes = collectRoutes(testApp());

  it('finds the routes', () => {
    expect(routes.length).toBeGreaterThan(8);
  });

  it('every route calls authorize() unless it is one of the known public routes', () => {
    const unguarded = routes.filter((r) => !r.permission && !r.isPublic);
    expect(unguarded).toEqual([]);
  });

  it('only login, refresh, health and the attendance machine push (501 until built) are public', () => {
    const publicRoutes = routes.filter((r) => r.isPublic).map((r) => `${r.method} ${r.path}`);
    expect(publicRoutes.sort()).toEqual(['GET /health', 'POST /auth/login', 'POST /auth/refresh', '_ALL /iclock/cdata', '_ALL /iclock/getrequest'].sort());
  });
});
