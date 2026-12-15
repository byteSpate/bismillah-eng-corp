import type { Role } from '@shared/enums';
import {
  userViewSchema,
  userWithTempPasswordSchema,
  type CreateUserInput,
  type UserView,
  type UserWithTempPassword,
} from '@shared/schemas/users';
import { api, type ListMeta } from '../../lib/http';

export interface UserListParams {
  page: number;
  limit: number;
  q: string;
  role: Role | undefined;
}
export interface UserUpdate {
  name?: string;
  role?: Role;
  isActive?: boolean;
}

export const usersApi = {
  list: (p: UserListParams): Promise<{ rows: UserView[]; meta: ListMeta }> =>
    api.list('/users', userViewSchema, { page: p.page, limit: p.limit, q: p.q, role: p.role }),
  create: (input: CreateUserInput): Promise<UserWithTempPassword> =>
    api.send('POST', '/users', userWithTempPasswordSchema, input),
  update: (id: string, input: UserUpdate): Promise<UserView> =>
    api.send('PATCH', `/users/${id}`, userViewSchema, input),
  resetPassword: (id: string): Promise<UserWithTempPassword> =>
    api.send('POST', `/users/${id}/reset-password`, userWithTempPasswordSchema),
};
