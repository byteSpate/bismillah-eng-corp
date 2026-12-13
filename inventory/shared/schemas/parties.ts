/**
 * Customers and suppliers (prd.md A3/A4, schema.md §3, trd.md §6.4 Parties).
 * Money travels as decimal strings. Optional text: "" means "not set" (stored as null).
 */
import { z } from 'zod';
import { CUSTOMER_TYPES } from '../enums';
import { moneySchema } from '../units';
import { emailSchema, listQuerySchema, phoneSchema } from './common';

const blankToNull = <T>(v: T | '' | null | undefined): T | null | undefined => (v === '' ? null : v);
/** "" or null clears the field; absent leaves it unchanged (PATCH). */
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform(blankToNull);
const optionalPhone = z.union([z.literal(''), phoneSchema]).nullish().transform(blankToNull);
const optionalEmail = z.union([z.literal(''), emailSchema]).nullish().transform(blankToNull);
const optionalMoney = z.union([z.literal(''), moneySchema]).nullish().transform(blankToNull);
const nameSchema = z.string().trim().min(1, 'Enter a name').max(120);
const activeFilter = z.enum(['true', 'false']).optional();

// ---------- customers ----------
/** What Showroom staff may send: the POS quick-add. A phone is required so the customer can carry a due. */
export const quickCustomerSchema = z.object({
  name: nameSchema,
  phone: phoneSchema,
  type: z.enum(CUSTOMER_TYPES),
});
export type QuickCustomerInput = z.infer<typeof quickCustomerSchema>;

export const customerInputSchema = z.object({
  name: nameSchema,
  type: z.enum(CUSTOMER_TYPES),
  phone: optionalPhone,
  email: optionalEmail,
  address: optionalText(300),
  binNo: optionalText(30),
  /** Distributors: a warning at the POS when a sale would pass it (app-flow.md §4.3). */
  creditLimit: optionalMoney,
  /** Admin only (opening.manage): what they owed us on day one (FR-A2-02). */
  openingDue: moneySchema.optional(),
});
export type CustomerInput = z.infer<typeof customerInputSchema>;
export type CustomerFormInput = z.input<typeof customerInputSchema>;
/** Fields beyond the quick-add need customers.manage. */
export const CUSTOMER_MANAGED_FIELDS = ['email', 'address', 'binNo', 'creditLimit'] as const;

export const updateCustomerSchema = customerInputSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

export const customerListQuerySchema = listQuerySchema.extend({
  type: z.enum(CUSTOMER_TYPES).optional(),
  active: activeFilter,
});
export type CustomerListQuery = z.infer<typeof customerListQuerySchema>;

export const customerViewSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  type: z.enum(CUSTOMER_TYPES),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  binNo: z.string().nullable(),
  creditLimit: z.string().nullable(),
  openingDue: z.string(),
  /** Σ ledger: > 0 they owe us, < 0 they have credit. */
  balance: z.string(),
  isActive: z.boolean(),
  createdAt: z.string(),
});
export type CustomerView = z.infer<typeof customerViewSchema>;

// ---------- suppliers ----------
export const supplierInputSchema = z.object({
  name: nameSchema,
  phone: optionalPhone,
  email: optionalEmail,
  address: optionalText(300),
  /** Admin only (opening.manage): what we owed them on day one (FR-A2-02). */
  openingPayable: moneySchema.optional(),
});
export type SupplierInput = z.infer<typeof supplierInputSchema>;
export type SupplierFormInput = z.input<typeof supplierInputSchema>;

export const updateSupplierSchema = supplierInputSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;

export const supplierListQuerySchema = listQuerySchema.extend({ active: activeFilter });
export type SupplierListQuery = z.infer<typeof supplierListQuerySchema>;

export const supplierViewSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  openingPayable: z.string(),
  /** Σ ledger: > 0 we owe them. */
  balance: z.string(),
  isActive: z.boolean(),
  createdAt: z.string(),
});
export type SupplierView = z.infer<typeof supplierViewSchema>;

// ---------- Excel ----------
export const CUSTOMER_COLUMNS = {
  code: 'Code',
  name: 'Name',
  type: 'Type',
  phone: 'Phone',
  email: 'Email',
  address: 'Address',
  binNo: 'BIN',
  creditLimit: 'Credit limit',
  openingDue: 'Opening due',
} as const;
export const SUPPLIER_COLUMNS = {
  code: 'Code',
  name: 'Name',
  phone: 'Phone',
  email: 'Email',
  address: 'Address',
  openingPayable: 'Opening payable',
} as const;
