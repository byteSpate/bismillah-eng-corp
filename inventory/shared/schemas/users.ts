import { z } from 'zod';
import { ROLES } from '../enums';
import { emailSchema, listQuerySchema, phoneSchema } from './common';

export const createUserSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80),
  phone: phoneSchema,
  email: emailSchema.optional(),
  role: z.enum(ROLES),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    role: z.enum(ROLES).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const userListQuerySchema = listQuerySchema.extend({
  role: z.enum(ROLES).optional(),
  active: z.enum(['true', 'false']).optional(),
});
export type UserListQuery = z.infer<typeof userListQuerySchema>;

export const userViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  role: z.enum(ROLES),
  isActive: z.boolean(),
  mustChangePassword: z.boolean(),
  lockedUntil: z.string().nullable(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
});
export type UserView = z.infer<typeof userViewSchema>;

export const userWithTempPasswordSchema = z.object({
  user: userViewSchema,
  temporaryPassword: z.string(),
});
export type UserWithTempPassword = z.infer<typeof userWithTempPasswordSchema>;
