import { z } from 'zod';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const idParamsSchema = z.object({ id: objectIdSchema });

export const MAX_PAGE_SIZE = 100;
export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
  q: z.string().trim().max(100).optional(),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

/** Bangladesh mobile number, 11 digits starting 01. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^01\d{9}$/, 'Enter an 11-digit mobile number starting with 01');
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email'));
