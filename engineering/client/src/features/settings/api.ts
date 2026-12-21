import {
  attendanceSettingSchema,
  companySettingSchema,
  payrollSettingSchema,
  vatSettingSchema,
  type SettingKey,
  type SettingValues,
} from '@shared/schemas/settings';
import { api } from '../../lib/http';

interface SettingApi<K extends SettingKey> {
  get: () => Promise<SettingValues[K]>;
  put: (value: SettingValues[K]) => Promise<SettingValues[K]>;
}

/** One entry per key, so a generic key keeps its exact value type. */
export const settingsApi: { [K in SettingKey]: SettingApi<K> } = {
  company: {
    get: () => api.get('/settings/company', companySettingSchema),
    put: (value) => api.send('PUT', '/settings/company', companySettingSchema, { value }),
  },
  vat: {
    get: () => api.get('/settings/vat', vatSettingSchema),
    put: (value) => api.send('PUT', '/settings/vat', vatSettingSchema, { value }),
  },
  attendance: {
    get: () => api.get('/settings/attendance', attendanceSettingSchema),
    put: (value) => api.send('PUT', '/settings/attendance', attendanceSettingSchema, { value }),
  },
  payroll: {
    get: () => api.get('/settings/payroll', payrollSettingSchema),
    put: (value) => api.send('PUT', '/settings/payroll', payrollSettingSchema, { value }),
  },
};
