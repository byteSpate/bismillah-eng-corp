/**
 * Engineering party ledgers (prd.md FR-B7-01, schema.md §3 ledgerEntries).
 * Customer balance = Σdebit − Σcredit (they owe us); supplier balance = Σcredit − Σdebit (we owe them).
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { LEDGER_KINDS, PARTY_TYPES } from '../enums';
import { docRefSchema } from './stock';

export const ledgerQuerySchema = z
  .object({ from: bizDateSchema.optional(), to: bizDateSchema.optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'The start date is after the end date', path: ['to'] });
export type LedgerQuery = z.infer<typeof ledgerQuerySchema>;

export const ledgerLineSchema = z.object({
  id: z.string(),
  date: z.string(),
  kind: z.enum(LEDGER_KINDS),
  debit: z.string(),
  credit: z.string(),
  /** Running balance after this line, in the party's own sign. */
  balance: z.string(),
  ref: docRefSchema,
  note: z.string().nullable(),
});
export type LedgerLineView = z.infer<typeof ledgerLineSchema>;

export const ledgerViewSchema = z.object({
  party: z.object({ id: z.string(), type: z.enum(PARTY_TYPES), code: z.string(), name: z.string() }),
  from: z.string().nullable(),
  to: z.string().nullable(),
  /** Balance brought forward from before `from` (0 without `from`). */
  openingBalance: z.string(),
  lines: z.array(ledgerLineSchema),
  totalDebit: z.string(),
  totalCredit: z.string(),
  closingBalance: z.string(),
});
export type LedgerView = z.infer<typeof ledgerViewSchema>;
