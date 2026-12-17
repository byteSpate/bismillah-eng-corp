/** Holidays (schema.md §10 holidays, trd.md §6.4 HR `/holidays`): Admin keeps the list; everyone reads it. */
import { z } from 'zod';
import { bizDateSchema } from '../dates';

export const holidayInputSchema = z.object({
  date: bizDateSchema,
  name: z.string().trim().min(1, 'Enter a name').max(80),
});
export type HolidayInput = z.infer<typeof holidayInputSchema>;
export type HolidayFormInput = z.input<typeof holidayInputSchema>;

export const updateHolidaySchema = holidayInputSchema.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateHolidayInput = z.infer<typeof updateHolidaySchema>;

/** A calendar year, e.g. 2026. */
export const holidayListQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
export type HolidayListQuery = z.infer<typeof holidayListQuerySchema>;

export const holidayViewSchema = z.object({ id: z.string(), date: z.string(), name: z.string() });
export type HolidayView = z.infer<typeof holidayViewSchema>;
