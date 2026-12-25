import path from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4200),
  API_PREFIX: z.string().regex(/^(\/[a-z0-9-]+)*$/i).default('/api'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  /** The database to use when MONGODB_URI names none, as the address a hosting add-on sets. */
  MONGODB_DB: z.string().min(1).optional(),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  APP_DATA_DIR: z.string().default('./app-data'),
  /** Where the `backup` job writes. Default: APP_DATA_DIR/backups. */
  BACKUP_DIR: z.string().min(1).optional(),
  /** Where uploaded files go: APP_DATA_DIR/uploads, or the database on a host without a lasting disk. */
  FILE_STORE: z.enum(['disk', 'database']).default('disk'),
  /** Where a production server logs: a file per day, or stdout for a host that collects it. */
  LOG_TO: z.enum(['file', 'stdout']).default('file'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Set when the app runs behind a proxy (LiteSpeed/Nginx) so req.ip is the client's address. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
      throw new Error(`Invalid environment:\n${lines}`);
    }
    cached = { ...parsed.data, APP_DATA_DIR: path.resolve(parsed.data.APP_DATA_DIR) };
  }
  return cached;
}

export const isProduction = (): boolean => env().NODE_ENV === 'production';
