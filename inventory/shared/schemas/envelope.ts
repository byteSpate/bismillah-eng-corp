import { z } from 'zod';
import { ERROR_STATUS, type ErrorCode } from '../errors';

/** Runtime checks for the API envelope (trd.md §4.1), used by the client's HTTP layer. */
export const listMetaSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
});

export const successEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.unknown(),
  meta: listMetaSchema.optional(),
});

const errorCodes = Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]];
export const errorEnvelopeSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.enum(errorCodes).catch('INTERNAL'),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() }).loose()).optional(),
    requestId: z.string().optional(),
  }),
});
