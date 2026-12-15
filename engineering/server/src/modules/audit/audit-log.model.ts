import mongoose, { type Types } from 'mongoose';
import { AUDIT_ACTIONS, type AuditAction } from '@shared/enums';

export interface AuditLogDoc {
  actor: Types.ObjectId | null;
  action: AuditAction;
  entity: string;
  entityId: Types.ObjectId | null;
  before?: unknown;
  after?: unknown;
  reason?: string;
  ip?: string;
  createdAt: Date;
}

const auditLogSchema = new mongoose.Schema<AuditLogDoc>(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    action: { type: String, enum: AUDIT_ACTIONS, required: true },
    entity: { type: String, required: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, default: null },
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
    reason: { type: String },
    ip: { type: String },
  },
  { timestamps: true, versionKey: false },
);
auditLogSchema.index({ entity: 1, entityId: 1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ action: 1, ip: 1, createdAt: -1 });

export const AuditLog = mongoose.model<AuditLogDoc>('AuditLog', auditLogSchema, 'auditLogs');
