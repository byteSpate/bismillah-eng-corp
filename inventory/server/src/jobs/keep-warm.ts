import { PUBLIC_API_PATH } from '../config/constants';
import { logger } from '../lib/logger';

/**
 * Pings /health so the first sale of the morning isn't a cold start (hosts that idle the process).
 * KEEP_WARM_URL is the public base URL, e.g. https://inventory.example.com.
 */
export async function keepWarm(): Promise<void> {
  const base = process.env.KEEP_WARM_URL;
  if (!base) throw new Error('keep-warm: set KEEP_WARM_URL to the public base URL');
  const url = new URL(`${PUBLIC_API_PATH}/health`, base).toString();
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  logger().info({ url, status: res.status }, 'keep-warm');
  if (!res.ok) throw new Error(`keep-warm: ${url} answered ${res.status}`);
}
