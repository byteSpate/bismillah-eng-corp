/**
 * LedgerService: the ONLY writer of ledger entries (ai-rules.md, architecture.md §3).
 * Posting runs in the caller's transaction and moves the party's cached `balance` by the same amount:
 * customer balance = Σdebit − Σcredit (they owe us); supplier balance = Σcredit − Σdebit (we owe them).
 */
import type { ClientSession, Types } from 'mongoose';
import mongoose from 'mongoose';
import type { LedgerKind, PartyType } from '@shared/enums';
import type { LedgerQuery, LedgerView } from '@shared/schemas/ledger';
import { fromPaisa } from '@shared/units';
import { refView, type DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { Customer } from '../customers/customer.model';
import { Supplier } from '../suppliers/supplier.model';
import { LedgerEntry, type LedgerEntryDoc } from './ledger-entry.model';

type Id = Types.ObjectId | string;

export interface Posting {
  partyType: PartyType;
  party: Id;
  kind: LedgerKind;
  /** Paisa ≥ 0; exactly one of debit and credit is above 0. */
  debit?: number;
  credit?: number;
  date: string;
  ref: DocRef;
  note?: string | null;
}

/** How much one entry moves the party's balance, in the party's own sign. */
export function balanceEffect(partyType: PartyType, debit: number, credit: number): number {
  return partyType === 'CUSTOMER' ? debit - credit : credit - debit;
}

const partyLabel = (t: PartyType) => (t === 'CUSTOMER' ? 'Customer' : 'Supplier');

async function moveBalance(partyType: PartyType, party: Id, by: number, session: ClientSession): Promise<void> {
  const update = { $inc: { balance: by } };
  const res =
    partyType === 'CUSTOMER'
      ? await Customer.updateOne({ _id: party }, update, { session })
      : await Supplier.updateOne({ _id: party }, update, { session });
  if (res.matchedCount === 0) throw notFound(partyLabel(partyType));
}

async function partyHead(partyType: PartyType, id: string): Promise<{ _id: Types.ObjectId; code: string; name: string } | null> {
  const fields = { code: 1, name: 1 } as const;
  return partyType === 'CUSTOMER' ? Customer.findById(id, fields).lean() : Supplier.findById(id, fields).lean();
}

export async function post(
  postings: readonly Posting[],
  session: ClientSession,
  actor: Id | null = null,
): Promise<LedgerEntryDoc[]> {
  const out: LedgerEntryDoc[] = [];
  for (const p of postings) {
    const debit = p.debit ?? 0;
    const credit = p.credit ?? 0;
    for (const v of [debit, credit]) {
      if (!Number.isSafeInteger(v) || v < 0) throw new RangeError('ledger amounts are whole paisa ≥ 0');
    }
    if ((debit > 0) === (credit > 0)) throw new RangeError('a ledger entry has exactly one of debit and credit');
    await moveBalance(p.partyType, p.party, balanceEffect(p.partyType, debit, credit), session);
    const [doc] = await LedgerEntry.create(
      [{ partyType: p.partyType, party: p.party, kind: p.kind, debit, credit, date: p.date, ref: p.ref, note: p.note ?? null, createdBy: actor }],
      { session },
    );
    if (!doc) throw new Error('ledger entry was not saved');
    out.push(doc.toObject());
  }
  return out;
}

/** Voids a document's ledger effect: a VOID_REVERSAL with debit and credit swapped for each of its entries. */
export async function reverse(
  ref: Pick<DocRef, 'type' | 'id'>,
  ctx: { date: string; note?: string | null },
  session: ClientSession,
  actor: Id | null = null,
): Promise<LedgerEntryDoc[]> {
  const entries = await LedgerEntry.find({ 'ref.type': ref.type, 'ref.id': ref.id }).session(session).lean();
  if (entries.some((e) => e.kind === 'VOID_REVERSAL')) throw new AppError('BUSINESS_RULE', 'This document is already voided.');
  return post(
    entries.map((e) => ({
      partyType: e.partyType,
      party: e.party,
      kind: 'VOID_REVERSAL' as const,
      debit: e.credit,
      credit: e.debit,
      date: ctx.date,
      ref: e.ref,
      note: ctx.note ?? null,
    })),
    session,
    actor,
  );
}

/** Σ ledger for one party, in its own sign (schema.md §12 rule 10: equals the cached `balance`). */
export async function balanceFromLedger(partyType: PartyType, party: Id, before?: string): Promise<number> {
  const match: Record<string, unknown> = { partyType, party: new mongoose.Types.ObjectId(String(party)) };
  if (before) match.date = { $lt: before };
  const [sum] = await LedgerEntry.aggregate<{ debit: number; credit: number }>([
    { $match: match },
    { $group: { _id: null, debit: { $sum: '$debit' }, credit: { $sum: '$credit' } } },
  ]);
  return sum ? balanceEffect(partyType, sum.debit, sum.credit) : 0;
}

/** The statement for a date range: balance brought forward, each line with its running balance, totals. */
export async function statement(partyType: PartyType, partyId: string, q: LedgerQuery): Promise<LedgerView> {
  const party = await partyHead(partyType, partyId);
  if (!party) throw notFound(partyLabel(partyType));

  const opening = q.from ? await balanceFromLedger(partyType, party._id, q.from) : 0;
  const filter: Record<string, unknown> = { partyType, party: party._id };
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  const entries = await LedgerEntry.find(filter).sort({ date: 1, createdAt: 1, _id: 1 }).lean();

  let running = opening;
  let totalDebit = 0;
  let totalCredit = 0;
  const lines = entries.map((e) => {
    running += balanceEffect(partyType, e.debit, e.credit);
    totalDebit += e.debit;
    totalCredit += e.credit;
    return {
      id: String(e._id),
      date: e.date,
      kind: e.kind,
      debit: fromPaisa(e.debit),
      credit: fromPaisa(e.credit),
      balance: fromPaisa(running),
      ref: refView(e.ref),
      note: e.note,
    };
  });
  return {
    party: { id: String(party._id), type: partyType, code: party.code, name: party.name },
    from: q.from ?? null,
    to: q.to ?? null,
    openingBalance: fromPaisa(opening),
    lines,
    totalDebit: fromPaisa(totalDebit),
    totalCredit: fromPaisa(totalCredit),
    closingBalance: fromPaisa(running),
  };
}
