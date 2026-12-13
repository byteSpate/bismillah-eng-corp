import { RiAddLine, RiDownload2Line, RiUpload2Line, RiUserLine, RiWallet3Line } from '@remixicon/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { CUSTOMER_TYPES, type CustomerType } from '@shared/enums';
import type { CustomerView } from '@shared/schemas/parties';
import { Button, ConfirmDialog, DataTable, EmptyState, ImportDialog, PageHeader, Select, buttonVariants, toast, type SelectOption } from '@ui';
import { showError } from '../../../lib/errors';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { customersApi } from '../api';
import { customerColumns, type CustomerAction } from '../components/customer-columns';
import { CustomerFormDialog, TYPE_OPTIONS } from '../components/customer-form-dialog';
import { useCustomers, useImportCustomers, useSaveCustomer } from '../queries';

const PAGE_SIZE = 25;
type StatusFilter = 'ALL' | 'true' | 'false';
const STATUS_OPTIONS: SelectOption<StatusFilter>[] = [
  { value: 'ALL', label: 'Any status' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];
const TYPE_FILTER: SelectOption<CustomerType | 'ALL'>[] = [{ value: 'ALL', label: 'All types' }, ...TYPE_OPTIONS];
type Open = { kind: CustomerAction; customer: CustomerView } | { kind: 'create' } | { kind: 'import' } | null;

export function CustomersPage() {
  const { can } = useAuth();
  const canManage = can('customers.manage');
  const canAdd = canManage || can('sales.create');
  const params = useListParams<'q' | 'type' | 'active'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const type = CUSTOMER_TYPES.find((t) => t === params.get('type'));
  const active = STATUS_OPTIONS.find((o) => o.value !== 'ALL' && o.value === params.get('active'))?.value;
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);

  const list = useCustomers({
    page: params.page,
    limit: PAGE_SIZE,
    q,
    type,
    active: active === 'true' || active === 'false' ? active : undefined,
  });
  const save = useSaveCustomer();
  const importRun = useImportCustomers();
  const toggling = open?.kind === 'toggle' ? open.customer : null;
  const filtered = q !== '' || type !== undefined || active !== undefined;

  return (
    <>
      <PageHeader
        title="Customers"
        description="Retail customers pay the shop price, distributors the wholesale price. Dues come from sales and payments."
        actions={
          <>
            {can('payments.in') ? (
              <Link to="/customers/receipts" className={buttonVariants({ variant: 'outline' })}>
                <RiWallet3Line size={18} />
                Money receipts
              </Link>
            ) : null}
            {canManage ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    customersApi.exportFile().catch((err: unknown) => showError(err));
                  }}
                >
                  <RiDownload2Line size={18} />
                  Export
                </Button>
                <Button variant="outline" onClick={() => setOpen({ kind: 'import' })}>
                  <RiUpload2Line size={18} />
                  Import
                </Button>
              </>
            ) : null}
            {canAdd ? (
              <Button onClick={() => setOpen({ kind: 'create' })}>
                <RiAddLine size={18} />
                Add customer
              </Button>
            ) : null}
          </>
        }
      />
      <DataTable
        columns={customerColumns({ canManage, onAction: (kind, customer) => setOpen({ kind, customer }) })}
        rows={list.data?.rows ?? []}
        rowKey={(c) => c.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search name, phone or code' }}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by type"
              className="w-40"
              value={type ?? 'ALL'}
              options={TYPE_FILTER}
              onValueChange={(value) => params.update({ type: value === 'ALL' ? undefined : value })}
            />
            <Select
              aria-label="Filter by status"
              className="w-36"
              value={active ?? 'ALL'}
              options={STATUS_OPTIONS}
              onValueChange={(value) => params.update({ active: value === 'ALL' ? undefined : value })}
            />
          </div>
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiUserLine size={32} />}
            title={filtered ? 'No customers match' : 'No customers yet'}
            message={
              filtered ? 'Try another search or filter.' : canManage ? 'Add customers one by one or import them from Excel.' : undefined
            }
          />
        }
      />

      {open?.kind === 'create' || open?.kind === 'edit' ? (
        <CustomerFormDialog customer={open.kind === 'edit' ? open.customer : null} onClose={close} />
      ) : null}
      {open?.kind === 'import' ? (
        <ImportDialog
          title="Import customers from Excel"
          description={
            can('opening.manage')
              ? 'Fill in the template and upload it. We check every row first; nothing is saved until you import. A row with a code, or with the phone of an existing customer, updates that customer.'
              : 'Fill in the template and upload it. A row with a code, or with the phone of an existing customer, updates that customer. Only Admin can fill in the opening due.'
          }
          noun="customers"
          run={(file, commit) => importRun.mutateAsync({ file, commit })}
          onDownloadTemplate={() => {
            customersApi.template().catch((err: unknown) => showError(err));
          }}
          onImported={(r) => {
            toast.success(`Imported ${r.toCreate} new and ${r.toUpdate} updated customers`);
            close();
          }}
          onError={(err) => showError(err)}
          onClose={close}
        />
      ) : null}

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={toggling?.isActive ? `Deactivate ${toggling.name}?` : `Activate ${toggling?.name ?? 'this customer'}?`}
        description={
          toggling?.isActive
            ? 'They no longer show in POS search. Their dues and history stay.'
            : 'They show in POS search again.'
        }
        confirmLabel={toggling?.isActive ? 'Deactivate' : 'Activate'}
        pending={save.isPending}
        onConfirm={() => {
          if (!toggling) return;
          save.mutate(
            { id: toggling.id, input: { isActive: !toggling.isActive } },
            {
              onSuccess: () => {
                close();
                toast.success('Customer saved');
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </>
  );
}
