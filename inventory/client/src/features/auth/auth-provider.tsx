import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useMemo, type ReactNode } from 'react';
import type { Permission } from '@shared/permissions';
import type { ChangePasswordInput, LoginInput, LoginResult, Me } from '@shared/schemas/auth';
import { onSessionEnded } from '../../lib/http';
import { authApi } from './api';

const ME_KEY = ['auth', 'me'] as const;

/**
 * Drops every cached query except `me`, then sets `me`. (queryClient.clear() would also remove
 * the query AuthProvider observes, and the new user would never reach the UI.)
 */
function resetSession(queryClient: QueryClient, user: Me | null): void {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
  queryClient.setQueryData(ME_KEY, user);
}

interface AuthValue {
  user: Me | null;
  loading: boolean;
  login: (input: LoginInput) => Promise<LoginResult>;
  logout: () => Promise<void>;
  changePassword: (input: ChangePasswordInput) => Promise<Me>;
  /** UI hint only: the server checks every permission again. */
  can: (permission: Permission) => boolean;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ME_KEY, queryFn: authApi.me, staleTime: Infinity, retry: false });

  useEffect(
    () =>
      onSessionEnded(() => {
        resetSession(queryClient, null);
      }),
    [queryClient],
  );

  const value = useMemo<AuthValue>(() => {
    const user = me.data ?? null;
    return {
      user,
      loading: me.isPending,
      async login(input) {
        const result = await authApi.login(input);
        resetSession(queryClient, result.user);
        return result;
      },
      async logout() {
        try {
          await authApi.logout();
        } finally {
          resetSession(queryClient, null);
        }
      },
      async changePassword(input) {
        const updated = await authApi.changePassword(input);
        queryClient.setQueryData(ME_KEY, updated);
        return updated;
      },
      can: (permission) => user?.permissions.includes(permission) ?? false,
    };
  }, [me.data, me.isPending, queryClient]);

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthValue {
  const value = use(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
