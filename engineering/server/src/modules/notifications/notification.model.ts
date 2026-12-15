import mongoose from 'mongoose';

/** schema.md §1 notifications: in-app only, never about payroll. The bell UI comes with its milestone. */
export interface NotificationDoc {
  user: mongoose.Types.ObjectId;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}

const notificationSchema = new mongoose.Schema<NotificationDoc>(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: null },
    link: { type: String, default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });

export const Notification = mongoose.model<NotificationDoc>('Notification', notificationSchema, 'notifications');
