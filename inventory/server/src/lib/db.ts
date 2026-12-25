import mongoose, { type ClientSession } from 'mongoose';
import { env } from '../config/env';

export async function connectDb(uri: string = env().MONGODB_URI): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  return mongoose.connect(uri, { autoIndex: true, serverSelectionTimeoutMS: 10_000, dbName: env().MONGODB_DB });
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}

/**
 * Runs `work` in one MongoDB transaction (majority write concern). The driver retries the whole
 * callback on TransientTransactionError. Pass `session` to every query inside.
 */
export async function withTx<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let outcome: { value: T } | undefined;
    await session.withTransaction(
      async () => {
        outcome = { value: await work(session) };
      },
      { writeConcern: { w: 'majority' }, readConcern: { level: 'snapshot' } },
    );
    if (!outcome) throw new Error('transaction finished without running its work');
    return outcome.value;
  } finally {
    await session.endSession();
  }
}
