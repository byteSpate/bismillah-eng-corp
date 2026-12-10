import mongoose from 'mongoose';
import { LEDGER_KINDS, PARTY_TYPES, type LedgerKind, type PartyType } from '@shared/enums';
import { docRefSchema, type DocRef } from '../../lib/doc-ref';

/** schema.md §3. APPEND-ONLY: only LedgerService inserts rows. Money in paisa; one of debit/credit is 0. */
export interface LedgerEntryDoc {
  partyType: PartyType;
  party: mongoose.Types.ObjectId;
  date: string;
  kind: LedgerKind;
  debit: number;
  credit: number;
  ref: DocRef;
  note: string | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
}

const money = { type: Number, default: 0, min: 0, validate: Number.isSafeInteger } as const;

const ledgerSchema = new mongoose.Schema<LedgerEntryDoc>(
  {
    partyType: { type: String, enum: PARTY_TYPES, required: true },
    party: { type: mongoose.Schema.Types.ObjectId, required: true },
    date: { type: String, required: true },
    kind: { type: String, enum: LEDGER_KINDS, required: true },
    debit: money,
    credit: money,
    ref: { type: docRefSchema, required: true },
    note: { type: String, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
ledgerSchema.index({ partyType: 1, party: 1, date: 1 });
ledgerSchema.index({ 'ref.type': 1, 'ref.id': 1 });

export const LedgerEntry = mongoose.model<LedgerEntryDoc>('LedgerEntry', ledgerSchema, 'ledgerEntries');
