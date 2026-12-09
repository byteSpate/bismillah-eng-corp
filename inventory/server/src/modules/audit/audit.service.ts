import type { ClientSession, Types } from 'mongoose';
import type { AuditAction } from '@shared/enums';
import type { AuditLogQuery, AuditLogView } from '@shared/schemas/audit';
import { pageWindow } from '../../lib/pagination';
import { AuditLog } from './audit-log.model';

export interface AuditEntry {
  actor: Types.ObjectId | string | null;
  action: AuditAction;
  entity: string;
  entityId?: Types.ObjectId | string | null;
  before?: unknown;
  after?: unknown;
  reason?: string;
  ip?: string;
}

/** Append-only. Pass the session when the audited change runs in a transaction. */
export async function record(entry: AuditEntry, session?: ClientSession): Promise<void> {
  await AuditLog.create([{ ...entry, entityId: entry.entityId ?? null }], { session: session ?? null });
}

export async function countRecentFailuresFromIp(ip: string, since: Date): Promise<number> {
  return AuditLog.countDocuments({ action: 'LOGIN_FAIL', ip, createdAt: { $gte: since } });
}

export async function list(q: AuditLogQuery): Promise<{ rows: AuditLogView[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.entity) filter.entity = q.entity;
  if (q.entityId) filter.entityId = q.entityId;
  if (q.actorId) filter.actor = q.actorId;
  if (q.from || q.to) {
    filter.createdAt = {
      ...(q.from ? { $gte: new Date(`${q.from}T00:00:00+06:00`) } : {}),
      ...(q.to ? { $lte: new Date(`${q.to}T23:59:59.999+06:00`) } : {}),
    };
  }
  const { skip, limit } = pageWindow(q);
  const [docs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  const rows = docs.map((d) => ({
    id: String(d._id),
    actorId: d.actor ? String(d.actor) : null,
    action: d.action,
    entity: d.entity,
    entityId: d.entityId ? String(d.entityId) : null,
    reason: d.reason ?? null,
    ip: d.ip ?? null,
    createdAt: d.createdAt.toISOString(),
  }));
  return { rows, total };
}
