import type { Express } from 'express';
import { isPublic, permissionOf } from '../src/middlewares/route-markers';

/** Every route the app serves, with its full path and the guards on it. Used by the permission tests. */
export interface Found {
  /** e.g. `/sales/:id/void`, without the API prefix. */
  path: string;
  method: string;
  permission: string | undefined;
  isPublic: boolean;
}

/** The path each router is mounted on in src/routes.ts. Express keeps only a matcher, so we ask it. */
const MOUNTS = [
  'health', 'auth', 'users', 'settings', 'audit-logs', 'categories', 'units', 'products', 'customers', 'suppliers', 'opening',
  'purchases', 'sales', 'damages', 'supplier-returns', 'exchanges', 'refunds', 'payments', 'stock-adjustments',
  'expense-categories', 'expenses', 'dashboard', 'reports', 'files', 'notifications',
].map((m) => `/${m}`);

interface LayerLike {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
  handle?: unknown;
  match?: (path: string) => boolean;
}

function asLayers(value: unknown): LayerLike[] {
  if (typeof value !== 'object' && typeof value !== 'function') return [];
  if (value === null) return [];
  const stack: unknown = Reflect.get(value, 'stack');
  return Array.isArray(stack) ? stack.filter((l): l is LayerLike => typeof l === 'object' && l !== null) : [];
}

/** Walks the Express 5 router tree. A router mounted on a path missing from MOUNTS is an error. */
export function collectRoutes(app: Express): Found[] {
  const out: Found[] = [];
  const walk = (layers: LayerLike[], prefix: string, depth: number): void => {
    for (const layer of layers) {
      if (layer.route) {
        const handlers = layer.route.stack.map((s) => s.handle);
        for (const method of Object.keys(layer.route.methods)) {
          out.push({
            path: (prefix + layer.route.path).replace(/\/$/, ''),
            method: method.toUpperCase(),
            permission: handlers.map(permissionOf).find((p) => p !== undefined),
            isPublic: handlers.some(isPublic),
          });
        }
        continue;
      }
      const nested = asLayers(layer.handle);
      if (nested.length === 0) continue;
      // Depth 0 is the /api router itself; the feature routers hang on it.
      const mount = depth === 0 ? '' : MOUNTS.find((m) => layer.match?.(m));
      if (mount === undefined) throw new Error('A router is mounted on a path that test/route-walk.ts MOUNTS does not list');
      walk(nested, prefix + mount, depth + 1);
    }
  };
  walk(asLayers(Reflect.get(app, 'router')), '', 0);
  return out;
}
