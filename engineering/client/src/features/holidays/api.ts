import { z } from 'zod';
import { holidayViewSchema, type HolidayFormInput, type HolidayView } from '@shared/schemas/holidays';
import { api } from '../../lib/http';

export const holidaysApi = {
  list: (year: number): Promise<HolidayView[]> => api.get('/holidays', z.array(holidayViewSchema), { year: String(year) }),
  create: (input: HolidayFormInput): Promise<HolidayView> => api.send('POST', '/holidays', holidayViewSchema, input),
  update: (id: string, input: Partial<HolidayFormInput>): Promise<HolidayView> => api.send('PATCH', `/holidays/${id}`, holidayViewSchema, input),
  remove: (id: string): Promise<unknown> => api.send('DELETE', `/holidays/${id}`, z.object({ id: z.string() })),
};
