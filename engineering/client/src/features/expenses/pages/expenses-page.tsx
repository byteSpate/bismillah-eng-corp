import { RiAddLine, RiForbidLine, RiWallet3Line } from '@remixicon/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from '@shared/enums';
import type { ExpenseView } from '@shared/schemas/expenses';
import { toPaisa } from '@shared/units';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Money,
  PageHeader,
  Select,
  StatusBadge,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  linkClass,
  toast,
  type Column,
  type SelectOption,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { useDateRange } from '../../ledger/use-date-range';
import { CategoriesTable } from '../components/categories-table';
import { ExpenseDialog } from '../components/expense-dialog';
import { useCategories, useExpenses, useVoidExpense } from '../queries';

const PAGE_SIZE = 25;
const ANY = 'ALL';
const METHOD_OPTIONS: SelectOption<PaymentMethod | typeof ANY>[] = [
  { value: ANY, label: 'Any method' },
  ...PAYMENT_METHODS.filter((m) => m !== 'CREDIT_BALANCE').map((m) => ({
    value: m,
    label: PAYMENT_METHOD_LABELS[m],
  })),
];

function ExpensesTable() {
  const { can } = useAuth();
  const params = useListParams<'q' | 'method' | 'category'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const dates = useDateRange();
  const method = PAYMENT_METHODS.find((m) => m === params.get('method'));
  const categories = useCategories();
  const categoryId = (categories.data ?? []).find((c) => c.id === params.get('category'))?.id;
  const list = useExpenses({
    page: params.page,
    limit: PAGE_SIZE,
    q,
    categoryId,
    method,
    status: undefined,
    ...dates.range,
  });
  const voidRun = useVoidExpense();
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<ExpenseView | null>(null);
  const filtered =
    q !== '' ||
    method !== undefined ||
    categoryId !== undefined ||
    dates.range.from !== undefined ||
    dates.range.to !== undefined;
  const categoryOptions: SelectOption<string>[] = [
    { value: ANY, label: 'Any category' },
    ...(categories.data ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];

  const columns: Column<ExpenseView>[] = [
    { key: 'no', header: 'Expense', className: 'whitespace-nowrap font-mono', cell: (e) => e.expenseNo },
    {
      key: 'date',
      header: 'Date',
      className: 'whitespace-nowrap tabular-nums',
      cell: (e) => formatBizDate(e.date),
    },
    { key: 'category', header: 'Category', cell: (e) => e.category.name },
    {
      key: 'note',
      header: 'Note',
      cell: (e) =>
        e.payrollRun ? (
          <Link to={`/payroll/${e.payrollRun.id}`} className={linkClass}>
            {e.note ?? 'Payroll'}
          </Link>
        ) : (
          (e.note ?? '—')
        ),
    },
    { key: 'method', header: 'Paid by', cell: (e) => PAYMENT_METHOD_LABELS[e.method] },
    { key: 'amount', header: 'Amount', align: 'right', cell: (e) => <Money paisa={toPaisa(e.amount)} /> },
    { key: 'status', header: 'Status', cell: (e) => <StatusBadge status={e.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'w-12',
      cell: (e) =>
        e.status === 'ACTIVE' && !e.payrollRun && can('records.void') ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Void ${e.expenseNo}`}
            onClick={() => setVoiding(e)}
          >
            <RiForbidLine size={16} />
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        rows={list.data?.rows ?? []}
        rowKey={(e) => e.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search number or note' }}
        toolbar={
          <>
            <Select
              aria-label="Filter by category"
              className="w-44"
              value={categoryId ?? ANY}
              options={categoryOptions}
              onValueChange={(v) => params.update({ category: v === ANY ? undefined : v })}
            />
            <Select
              aria-label="Filter by method"
              className="w-40"
              value={method ?? ANY}
              options={METHOD_OPTIONS}
              onValueChange={(v) => params.update({ method: v === ANY ? undefined : v })}
            />
            <DateRangeFilter
              from={dates.raw.from}
              to={dates.raw.to}
              error={dates.error}
              onChange={dates.set}
            />
            <Button className="ml-auto" onClick={() => setAdding(true)}>
              <RiAddLine size={16} /> New expense
            </Button>
          </>
        }
        pagination={
          list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined
        }
        empty={
          <EmptyState
            icon={<RiWallet3Line size={32} />}
            title={filtered ? 'No expenses match' : 'No expenses yet'}
            message={
              filtered ? 'Try another search or filter.' : 'Record office and job costs as they happen.'
            }
          />
        }
      />
      {adding ? <ExpenseDialog onClose={() => setAdding(false)} /> : null}
      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(o) => !o && setVoiding(null)}
        title={`Void ${voiding?.expenseNo ?? ''}?`}
        description="It stays on the list as voided and drops out of the totals. This can’t be undone."
        confirmLabel="Void expense"
        requireReason
        pending={voidRun.isPending}
        onConfirm={(reason) => {
          if (!voiding) return;
          voidRun.mutate(
            { id: voiding.id, reason },
            {
              onSuccess: () => {
                toast.success(`${voiding.expenseNo} voided`);
                setVoiding(null);
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </>
  );
}

/** Engineering expenses (FR-B7-03), Admin only: the list and the categories. */
export function ExpensesPage() {
  return (
    <>
      <PageHeader
        title="Expenses"
        description="Office and job costs, and the salary payroll posts when a month is paid."
      />
      <Tabs defaultValue="expenses">
        <TabsList>
          <TabsTab value="expenses">Expenses</TabsTab>
          <TabsTab value="categories">Categories</TabsTab>
        </TabsList>
        <TabsPanel value="expenses">
          <ExpensesTable />
        </TabsPanel>
        <TabsPanel value="categories">
          <CategoriesTable />
        </TabsPanel>
      </Tabs>
    </>
  );
}
