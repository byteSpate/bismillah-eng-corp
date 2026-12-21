import { RiMore2Line } from '@remixicon/react';
import { ROLE_LABELS } from '@shared/enums';
import type { UserView } from '@shared/schemas/users';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  StatusBadge,
  type Column,
} from '@ui';
import { formatDateTime } from '../../../lib/dates';

export type UserAction = 'edit' | 'reset' | 'toggle';

function statusOfUser(u: UserView): string {
  if (!u.isActive) return 'DISABLED';
  if (u.lockedUntil) return 'LOCKED';
  return 'ACTIVE';
}

/** Columns of the users table. You can't reset, disable or demote yourself (the API refuses too). */
export function userColumns(meId: string | undefined, onAction: (action: UserAction, user: UserView) => void): Column<UserView>[] {
  return [
    {
      key: 'name',
      header: 'Name',
      cell: (u) => (
        <div className="flex flex-col">
          <span className="font-semibold whitespace-nowrap">{u.name}</span>
          {u.email ? <span className="text-xs text-muted-foreground">{u.email}</span> : null}
        </div>
      ),
    },
    { key: 'phone', header: 'Phone', cell: (u) => <span className="tabular-nums">{u.phone}</span> },
    { key: 'role', header: 'Role', cell: (u) => ROLE_LABELS[u.role] },
    {
      key: 'employee',
      header: 'Employee',
      cell: (u) =>
        u.employee ? (
          <span>
            {u.employee.name} <span className="font-mono text-xs text-muted-foreground">{u.employee.code}</span>
          </span>
        ) : u.role === 'ADMIN' ? (
          '—'
        ) : (
          <Badge tone="warning">Not linked</Badge>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (u) => (
        <div className="flex items-center gap-2">
          <StatusBadge status={statusOfUser(u)} />
          {u.mustChangePassword && u.isActive ? <span className="text-xs text-muted-foreground">Temporary password</span> : null}
        </div>
      ),
    },
    {
      key: 'lastLogin',
      header: 'Last login',
      className: 'whitespace-nowrap',
      cell: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt) : <span className="text-muted-foreground">Never</span>),
    },
    {
      key: 'actions',
      header: '',
      className: 'w-12',
      cell: (u) => {
        const self = u.id === meId;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon" aria-label={`Actions for ${u.name}`}>
                  <RiMore2Line size={16} />
                </Button>
              }
            />
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => onAction('edit', u)}>Edit</DropdownMenuItem>
              <DropdownMenuItem disabled={self} onClick={() => onAction('reset', u)}>
                Reset password
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={self} destructive={u.isActive} onClick={() => onAction('toggle', u)}>
                {u.isActive ? 'Disable' : 'Enable'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];
}
