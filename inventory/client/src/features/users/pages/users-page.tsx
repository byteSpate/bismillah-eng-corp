import { RiAddLine, RiUserSettingsLine } from '@remixicon/react';
import { useState } from 'react';
import { ROLES, type Role } from '@shared/enums';
import type { UserView, UserWithTempPassword } from '@shared/schemas/users';
import { Button, ConfirmDialog, DataTable, EmptyState, PageHeader, Select, toast, type SelectOption } from '@ui';
import { showError } from '../../../lib/errors';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { TempPasswordDialog } from '../components/temp-password-dialog';
import { userColumns, type UserAction } from '../components/user-columns';
import { ROLE_OPTIONS, UserFormDialog } from '../components/user-form-dialog';
import { useResetPassword, useUpdateUser, useUsers } from '../queries';

const PAGE_SIZE = 20;
type RoleFilter = Role | 'ALL';
const ROLE_FILTER_OPTIONS: SelectOption<RoleFilter>[] = [{ value: 'ALL', label: 'All roles' }, ...ROLE_OPTIONS];

type Open = { kind: UserAction; user: UserView } | { kind: 'create' } | null;

export function UsersPage() {
  const { user: me } = useAuth();
  const params = useListParams<'q' | 'role'>();
  const role = ROLES.find((r) => r === params.get('role'));
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const [open, setOpen] = useState<Open>(null);
  const [issued, setIssued] = useState<UserWithTempPassword | null>(null);

  const list = useUsers({ page: params.page, limit: PAGE_SIZE, q, role });
  const update = useUpdateUser();
  const reset = useResetPassword();
  const close = () => setOpen(null);
  const filtered = q !== '' || role !== undefined;
  const toggling = open?.kind === 'toggle' ? open.user : null;
  const resetting = open?.kind === 'reset' ? open.user : null;

  return (
    <>
      <PageHeader
        title="Users"
        description="Who can log in to Inventory, and what they can do."
        actions={
          <Button onClick={() => setOpen({ kind: 'create' })}>
            <RiAddLine size={18} />
            Add user
          </Button>
        }
      />
      <DataTable
        columns={userColumns(me?.id, (kind, user) => setOpen({ kind, user }))}
        rows={list.data?.rows ?? []}
        rowKey={(u) => u.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search name, phone or email' }}
        toolbar={
          <Select
            aria-label="Filter by role"
            className="w-44"
            value={role ?? 'ALL'}
            options={ROLE_FILTER_OPTIONS}
            onValueChange={(value) => params.update({ role: value === 'ALL' ? undefined : value })}
          />
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiUserSettingsLine size={32} />}
            title={filtered ? 'No users match' : 'No users yet'}
            message={filtered ? 'Try another search or role.' : 'Add the Manager and showroom staff.'}
          />
        }
      />

      {open?.kind === 'create' || open?.kind === 'edit' ? (
        <UserFormDialog
          user={open.kind === 'edit' ? open.user : null}
          isSelf={open.kind === 'edit' && open.user.id === me?.id}
          onClose={close}
          onCreated={(result) => {
            close();
            setIssued(result);
          }}
          onUpdated={() => {
            close();
            toast.success('User saved');
          }}
        />
      ) : null}

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={toggling?.isActive ? `Disable ${toggling.name}?` : `Enable ${toggling?.name ?? 'this user'}?`}
        description={
          toggling?.isActive
            ? 'They are logged out at once and can’t log in until you enable them again. Their records stay.'
            : 'They can log in again with their current password.'
        }
        confirmLabel={toggling?.isActive ? 'Disable user' : 'Enable user'}
        destructive={toggling?.isActive ?? false}
        pending={update.isPending}
        onConfirm={() => {
          if (!toggling) return;
          update.mutate(
            { id: toggling.id, input: { isActive: !toggling.isActive } },
            {
              onSuccess: (u) => {
                close();
                toast.success(u.isActive ? `${u.name} can log in again` : `${u.name} is disabled and logged out`);
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />

      <ConfirmDialog
        open={resetting !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={`Reset ${resetting?.name ?? 'this user'}'s password?`}
        description="Their current password stops working and they are logged out. You get a temporary password to give them; they must change it when they log in."
        confirmLabel="Reset password"
        pending={reset.isPending}
        onConfirm={() => {
          if (!resetting) return;
          reset.mutate(resetting.id, {
            onSuccess: (result) => {
              close();
              setIssued(result);
            },
            onError: (err) => showError(err),
          });
        }}
      />

      <TempPasswordDialog issued={issued} onClose={() => setIssued(null)} />
    </>
  );
}
