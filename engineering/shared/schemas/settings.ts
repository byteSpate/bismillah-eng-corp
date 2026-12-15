import { z } from 'zod';
import { emailSchema } from './common';

export const SETTING_KEYS = ['company', 'vat'] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export const settingKeyParamsSchema = z.object({ key: z.enum(SETTING_KEYS) });

export const companySettingSchema = z.object({
  name: z.string().trim().min(1, 'Enter the company name').max(120),
  address: z.string().trim().max(300).default(''),
  phone: z.string().trim().max(40).default(''),
  email: z.union([emailSchema, z.literal('')]).default(''),
  binNo: z.string().trim().max(40).default(''),
  logoFile: z.string().nullable().default(null),
});
export type CompanySetting = z.infer<typeof companySettingSchema>;

/** Rates are percent × 100 (15% = 1500). */
const rate = z.number().int().min(0).max(10_000);
export const vatSettingSchema = z
  .object({ defaultRate: rate, allowedRates: z.array(rate).min(1) })
  .refine((v) => v.allowedRates.includes(v.defaultRate), {
    path: ['defaultRate'],
    error: 'The default rate must be one of the allowed rates',
  });
export type VatSetting = z.infer<typeof vatSettingSchema>;

export const SETTING_SCHEMAS = {
  company: companySettingSchema,
  vat: vatSettingSchema,
} as const;
export interface SettingValues {
  company: CompanySetting;
  vat: VatSetting;
}

export const SETTING_DEFAULTS: SettingValues = {
  company: { name: 'Bismillah Engineering Corporation', address: '', phone: '', email: '', binNo: '', logoFile: null },
  vat: { defaultRate: 1500, allowedRates: [0, 500, 750, 1000, 1500] },
};
