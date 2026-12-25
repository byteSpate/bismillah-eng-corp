/**
 * The jobs a host's timer may start over HTTP, for a host without cron, as Vercel (ADR-0008).
 * Its timer is only exact to the hour.
 */
import { seed } from './seed';
import { stockIntegrity } from './stock-integrity';

export const TIMED_JOBS: Readonly<Record<string, () => Promise<unknown>>> = {
  seed,
  'stock-integrity': stockIntegrity,
};
