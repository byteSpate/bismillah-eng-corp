import { describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { isPublic, permissionOf } from '../src/middlewares/route-markers';
import { testApp } from './helpers';

interface Found {
  path: string;
  method: string;
  permission: string | undefined;
  isPublic: boolean;
}

interface LayerLike {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
  handle?: unknown;
  matchers?: unknown;
  regexp?: unknown;
}

function asLayers(value: unknown): LayerLike[] {
  if (typeof value !== 'object' && typeof value !== 'function') return [];
  if (value === null) return [];
  const stack: unknown = Reflect.get(value, 'stack');
  return Array.isArray(stack) ? stack.filter((l): l is LayerLike => typeof l === 'object' && l !== null) : [];
}

/** Walks the Express 5 router tree and lists every route with the guards on it. */
function collectRoutes(app: Express): Found[] {
  const out: Found[] = [];
  const walk = (layers: LayerLike[], prefix: string): void => {
    for (const layer of layers) {
      if (layer.route) {
        const handlers = layer.route.stack.map((s) => s.handle);
        for (const method of Object.keys(layer.route.methods)) {
          out.push({
            path: prefix + layer.route.path,
            method: method.toUpperCase(),
            permission: handlers.map(permissionOf).find((p) => p !== undefined),
            isPublic: handlers.some(isPublic),
          });
        }
      } else if (layer.handle) {
        const nested = asLayers(layer.handle);
        if (nested.length > 0) walk(nested, prefix + '/*');
      }
    }
  };
  walk(asLayers(Reflect.get(app, 'router')), '');
  return out;
}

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
    expect(publicRoutes.sort()).toEqual(['GET /*/*/', 'POST /*/*/login', 'POST /*/*/refresh', '_ALL /*/cdata', '_ALL /*/getrequest'].sort());
  });
});
