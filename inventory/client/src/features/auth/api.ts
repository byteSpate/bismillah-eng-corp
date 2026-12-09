import {
  loginResultSchema,
  meSchema,
  type ChangePasswordInput,
  type LoginInput,
  type LoginResult,
  type Me,
} from '@shared/schemas/auth';
import { ApiError, api } from '../../lib/http';

export const authApi = {
  /** The current user, or null when there is no session. */
  me: async (): Promise<Me | null> => {
    try {
      return await api.get('/auth/me', meSchema);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  },
  login: (input: LoginInput): Promise<LoginResult> => api.send('POST', '/auth/login', loginResultSchema, input),
  logout: (): Promise<void> => api.sendNoContent('POST', '/auth/logout'),
  changePassword: (input: ChangePasswordInput): Promise<Me> =>
    api.send('POST', '/auth/change-password', meSchema, input),
};
