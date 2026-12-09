import type { Permission } from '@shared/permissions';
import type { Role } from '@shared/enums';

export interface AuthContext {
  userId: string;
  role: Role;
  name: string;
  permissions: readonly Permission[];
  mustChangePassword: boolean;
}

declare global {
  namespace Express {
    interface Locals {
      requestId: string;
      auth?: AuthContext;
      idempotencyError?: unknown;
    }
  }
}
