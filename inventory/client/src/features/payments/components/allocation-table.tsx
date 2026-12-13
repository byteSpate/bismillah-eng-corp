import { Link } from 'react-router';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { formatBizDate } from '@shared/dates';
import type { CreatePaymentFormInput, SupplierDues } from '@shared/schemas/payments';
import { toPaisa } from '@shared/units';
import { DataTable, Input, Money, linkClass, type Column } from '@ui';

/** One thing the supplier can be paid against: the opening payable or a purchase with something due. */
export interface DueRow {
  docType: 'OPENING' | 'PURCHASE';
  docId: string;
  label: string;
  bill: string | null;
  date: string | null;
  total: number;
  paid: number;
  due: number;
}

/** Opening payable first, then purchases oldest first (the order the server sends them). */
export function dueRows(dues: SupplierDues): DueRow[] {
  return [
    ...(dues.opening
      ? [
          {
            docType: 'OPENING' as const,
            docId: dues.supplier.id,
            label: 'Opening payable',
            bill: null,
            date: null,
            total: toPaisa(dues.opening.payable),
            paid: toPaisa(dues.opening.paid),
            due: toPaisa(dues.opening.due),
          },
        ]
      : []),
    ...dues.purchases.map((p) => ({
      docType: 'PURCHASE' as const,
      docId: p.id,
      label: p.purchaseNo,
      bill: p.supplierInvoiceNo,
      date: p.date,
      total: toPaisa(p.total),
      paid: toPaisa(p.paidAmount),
      due: toPaisa(p.due),
    })),
  ];
}

interface Props {
  rows: readonly DueRow[];
  register: UseFormRegister<CreatePaymentFormInput>;
  errors: FieldErrors<CreatePaymentFormInput>['allocations'];
}

/** The "Pay against" table: what is due on each item and how much of this payment goes to it. */
export function AllocationTable({ rows, register, errors }: Props) {
  const columns: Column<DueRow>[] = [
    {
      key: 'doc',
      header: 'Against',
      className: 'whitespace-nowrap',
      cell: (r) =>
        r.docType === 'OPENING' ? (
          <span className="font-semibold">{r.label}</span>
        ) : (
          <span className="flex flex-col">
            <Link to={`/purchases/${r.docId}`} className={linkClass}>
              {r.label}
            </Link>
            {r.bill ? <span className="text-xs text-muted-foreground">Bill {r.bill}</span> : null}
          </span>
        ),
    },
    { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (r) => (r.date ? formatBizDate(r.date) : '—') },
    { key: 'total', header: 'Total', align: 'right', cell: (r) => <Money paisa={r.total} /> },
    { key: 'paid', header: 'Paid', align: 'right', cell: (r) => <Money paisa={r.paid} /> },
    { key: 'due', header: 'Due', align: 'right', cell: (r) => <Money paisa={r.due} /> },
    {
      key: 'pay',
      header: 'Pay now',
      align: 'right',
      className: 'w-36',
      cell: (r) => {
        const i = rows.indexOf(r);
        const error = errors?.[i]?.amount?.message ?? errors?.[i]?.docId?.message;
        return (
          <div className="flex flex-col gap-1">
            <Input aria-label={`Pay now: ${r.label}`} inputMode="decimal" className="text-right tabular-nums" aria-invalid={Boolean(error)} {...register(`allocations.${i}.amount`)} />
            {error ? <span className="text-xs text-danger">{error}</span> : null}
          </div>
        );
      },
    },
  ];
  return <DataTable columns={columns} rows={[...rows]} rowKey={(r) => `${r.docType}:${r.docId}`} empty={null} />;
}
