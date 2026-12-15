import { z } from 'zod';
import { PERMISSIONS } from '../permissions';
import { ROLES } from '../enums';

export const PASSWORD_MIN = 8;
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`)
  .max(128, 'Use at most 128 characters');

export const loginSchema = z.object({
  login: z.string().trim().min(1, 'Enter your phone number or email').max(120),
  password: z.string().min(1, 'Enter your password').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(128),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ['newPassword'],
    error: 'Choose a password different from the current one',
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
  permissions: z.array(z.enum(PERMISSIONS)),
  mustChangePassword: z.boolean(),
  /** The linked employee record (null until M5 links one; Admin may have none). */
  employeeId: z.string().nullable(),
});
export type Me = z.infer<typeof meSchema>;

export const loginResultSchema = z.object({ user: meSchema, mustChangePassword: z.boolean() });
export type LoginResult = z.infer<typeof loginResultSchema>;
