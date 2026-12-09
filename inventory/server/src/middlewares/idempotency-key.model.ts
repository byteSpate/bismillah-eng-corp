import mongoose from 'mongoose';
import { IDEMPOTENCY_TTL_SECONDS } from '../config/constants';

export interface IdempotencyKeyDoc {
  _id: string;
  user: mongoose.Types.ObjectId;
  route: string;
  bodyHash: string;
  statusCode: number;
  response: unknown;
  createdAt: Date;
}

const idempotencyKeySchema = new mongoose.Schema<IdempotencyKeyDoc>(
  {
    _id: { type: String, required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    route: { type: String, required: true },
    bodyHash: { type: String, required: true },
    statusCode: { type: Number, required: true },
    response: { type: mongoose.Schema.Types.Mixed, default: null }, // null while the request is running
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
idempotencyKeySchema.index({ createdAt: 1 }, { expireAfterSeconds: IDEMPOTENCY_TTL_SECONDS });

export const IdempotencyKey = mongoose.model<IdempotencyKeyDoc>(
  'IdempotencyKey',
  idempotencyKeySchema,
  'idempotencyKeys',
);
