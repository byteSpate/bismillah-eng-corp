/**
 * Assets (prd.md B3, schema.md §9 assets, trd.md §6.4 Assets): a simple register of what we own and
 * who has it now. No purchase date, price or supplier (FR-B3-03). Admin only.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { ASSET_STATUSES, ASSET_TYPES } from '../enums';
import { listQuerySchema, objectIdSchema } from './common';

const blankToNull = <T>(v: T | '' | null | undefined): T | null | undefined => (v === '' ? null : v);
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform(blankToNull);

export const tagNoSchema = z.string().trim().toUpperCase().min(1, 'Enter a tag number').max(30);

export const assetInputSchema = z.object({
  tagNo: tagNoSchema,
  name: z.string().trim().min(1, 'Enter a name').max(120),
  type: z.enum(ASSET_TYPES),
  serialNo: optionalText(60),
  notes: optionalText(500),
});
export type AssetInput = z.infer<typeof assetInputSchema>;
export type AssetFormInput = z.input<typeof assetInputSchema>;

/** Details, or a status an Admin sets by hand: In store, In repair, Sold, Lost (never In use: assign does that). */
export const updateAssetSchema = assetInputSchema
  .partial()
  .extend({ status: z.enum(['IN_STORE', 'IN_REPAIR', 'SOLD', 'LOST']).optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateAssetInput = z.infer<typeof updateAssetSchema>;

export const assignAssetSchema = z.object({ employeeId: objectIdSchema, date: bizDateSchema, note: optionalText(300) });
export type AssignAssetInput = z.infer<typeof assignAssetSchema>;
export type AssignAssetFormInput = z.input<typeof assignAssetSchema>;

export const returnAssetSchema = z.object({ date: bizDateSchema, toStatus: z.enum(['IN_STORE', 'IN_REPAIR']), note: optionalText(300) });
export type ReturnAssetInput = z.infer<typeof returnAssetSchema>;
export type ReturnAssetFormInput = z.input<typeof returnAssetSchema>;

export const assetListQuerySchema = listQuerySchema.extend({
  type: z.enum(ASSET_TYPES).optional(),
  status: z.enum(ASSET_STATUSES).optional(),
  holderId: objectIdSchema.optional(),
});
export type AssetListQuery = z.infer<typeof assetListQuerySchema>;

const employeeRef = z.object({ id: z.string(), code: z.string(), name: z.string() });

export const assetListItemSchema = z.object({
  id: z.string(),
  tagNo: z.string(),
  name: z.string(),
  type: z.enum(ASSET_TYPES),
  serialNo: z.string().nullable(),
  status: z.enum(ASSET_STATUSES),
  holder: employeeRef.nullable(),
  heldSince: z.string().nullable(),
});
export type AssetListItem = z.infer<typeof assetListItemSchema>;

export const assetViewSchema = assetListItemSchema.extend({
  notes: z.string().nullable(),
  /** Every holder, newest first; `to` is null while they still have it. */
  history: z.array(z.object({ employee: employeeRef, from: z.string(), to: z.string().nullable(), note: z.string().nullable() })),
  createdAt: z.string(),
});
export type AssetView = z.infer<typeof assetViewSchema>;

// ---------- Excel (FR-B3-05) ----------
export const ASSET_COLUMNS = {
  tagNo: 'Tag no',
  name: 'Name',
  type: 'Type',
  serialNo: 'Serial no',
  notes: 'Notes',
} as const;
