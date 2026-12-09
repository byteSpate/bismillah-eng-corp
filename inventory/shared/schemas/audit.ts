import { z } from 'zod';
import { AUDIT_ACTIONS } from '../enums';
import { bizDateSchema } from '../dates';
import { listQuerySchema, objectIdSchema } from './common';

export const auditLogQuerySchema = listQuerySchema.extend({
  entity: z.string().trim().max(40).optional(),
  entityId: objectIdSchema.optional(),
  actorId: objectIdSchema.optional(),
  from: bizDateSchema.optional(),
  to: bizDateSchema.optional(),
});
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

export const auditLogViewSchema = z.object({
  id: z.string(),
  actorId: z.string().nullable(),
  action: z.enum(AUDIT_ACTIONS),
  entity: z.string(),
  entityId: z.string().nullable(),
  reason: z.string().nullable(),
  ip: z.string().nullable(),
  createdAt: z.string(),
});
export type AuditLogView = z.infer<typeof auditLogViewSchema>;
