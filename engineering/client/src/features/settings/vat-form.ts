import { z } from 'zod';
import { vatSettingSchema, type VatSetting } from '@shared/schemas/settings';
import { fromRate, toRate } from '@shared/units';

/** "0, 5, 7.5" → [0, 500, 750] (percent × 100), sorted, no duplicates. */
export const ratesText = z
  .string()
  .trim()
  .min(1, 'Enter at least one rate')
  .transform((text, ctx) => {
    const rates: number[] = [];
    for (const part of text.split(',').map((p) => p.trim()).filter(Boolean)) {
      try {
        const rate = toRate(part);
        if (rate < 0 || rate > 10_000) throw new RangeError(part);
        rates.push(rate);
      } catch {
        ctx.addIssue({ code: 'custom', message: `"${part}" is not a rate between 0 and 100 (up to 2 decimals)` });
        return z.NEVER;
      }
    }
    return [...new Set(rates)].sort((a, b) => a - b);
  });

/** The form edits rates as text; the API stores percent × 100. */
export const vatFormSchema = z
  .object({ allowedRates: ratesText, defaultRate: z.string().min(1, 'Choose the default rate') })
  .transform((v) => ({ allowedRates: v.allowedRates, defaultRate: toRate(v.defaultRate) }))
  .pipe(vatSettingSchema);
export type VatFormInput = z.input<typeof vatFormSchema>;

export function toVatFormInput(v: VatSetting): VatFormInput {
  return { allowedRates: v.allowedRates.map(fromRate).join(', '), defaultRate: fromRate(v.defaultRate) };
}
