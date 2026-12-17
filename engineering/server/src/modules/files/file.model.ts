import mongoose from 'mongoose';
import { FILE_OWNER_TYPES, type FileOwnerType } from '@shared/enums';

/**
 * schema.md §1 files: an upload stored under APP_DATA_DIR/uploads with a random name (trd.md §5.5).
 * The owner decides who may read it (`GET /files/:id`).
 */
export interface FileDoc {
  ownerType: FileOwnerType;
  ownerId: mongoose.Types.ObjectId | null;
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const fileSchema = new mongoose.Schema<FileDoc>(
  {
    ownerType: { type: String, enum: FILE_OWNER_TYPES, required: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, default: null },
    originalName: { type: String, required: true },
    storedName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
fileSchema.index({ storedName: 1 }, { unique: true });
fileSchema.index({ ownerType: 1, ownerId: 1 });

export const StoredFile = mongoose.model<FileDoc>('File', fileSchema, 'files');
