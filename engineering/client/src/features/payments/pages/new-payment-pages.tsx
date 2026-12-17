import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { CustomerDues, SupplierDues } from '@shared/schemas/payments';
import { toPaisa } from '@shared/units';
import { Field, PageHeader, Skeleton, buttonVariants } from '@ui';
import { CustomerPicker } from '../../customers/components/customer-picker';
import { SupplierPicker } from '../../suppliers/components/supplier-picker';
import { PaymentForm, type DueRow } from '../components/payment-form';
import { useCustomerDues, useSupplierDues } from '../queries';

/** Opening due first, then invoices oldest first. */
function customerRows(d: CustomerDues): DueRow[] {
  return [
    ...(d.opening
      ? [{ docType: 'OPENING' as const, docId: d.customer.id, label: 'Opening due', sub: null, href: null, date: null, total: toPaisa(d.opening.due), paid: toPaisa(d.opening.paid), due: toPaisa(d.opening.left) }]
      : []),
    ...d.invoices.map((i) => ({
      docType: 'ENG_INVOICE' as const,
      docId: i.id,
      label: i.invoiceNo,
      sub: `${i.order.orderNo} · ${i.order.title}`,
      href: `/jobs/invoices/${i.id}`,
      date: i.date,
      total: toPaisa(i.total),
      paid: toPaisa(i.paidAmount),
      due: toPaisa(i.due),
    })),
  ];
}

/** Opening payable first, then bills oldest first. */
function supplierRows(d: SupplierDues): DueRow[] {
  return [
    ...(d.opening
      ? [{ docType: 'OPENING' as const, docId: d.supplier.id, label: 'Opening payable', sub: null, href: null, date: null, total: toPaisa(d.opening.payable), paid: toPaisa(d.opening.paid), due: toPaisa(d.opening.due) }]
      : []),
    ...d.bills.map((b) => ({
      docType: 'BILL' as const,
      docId: b.id,
      label: b.billNo,
      sub: b.supplierBillNo ? `Their bill ${b.supplierBillNo}` : null,
      href: `/purchasing/bills/${b.id}`,
      date: b.date,
      total: toPaisa(b.total),
      paid: toPaisa(b.paidAmount),
      due: toPaisa(b.due),
    })),
  ];
}

const cancel = (
  <Link to="/payments" className={buttonVariants({ variant: 'outline' })}>
    Cancel
  </Link>
);

/** FR-B1-06: money from a customer. Opened from an invoice, `?customerId=&invoiceId=` fill it in. */
export function NewReceiptPage() {
  const [search] = useSearchParams();
  const [customerId, setCustomerId] = useState(search.get('customerId') ?? '');
  const dues = useCustomerDues(customerId);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Receive money" description="Money from a customer. Anything not put against an invoice stays with them as credit." actions={cancel} />
      {customerId === '' ? (
        <section className="rounded-lg border border-border bg-card p-4 md:max-w-md">
          <Field label="Customer" htmlFor="payment-party-search">
            <CustomerPicker id="payment-party-search" onPick={(c) => setCustomerId(c.id)} />
          </Field>
        </section>
      ) : dues.data ? (
        <PaymentForm
          key={dues.data.customer.id}
          direction="IN"
          party={dues.data.customer}
          balance={dues.data.balance}
          ahead={dues.data.credit}
          rows={customerRows(dues.data)}
          presetDocId={search.get('invoiceId') ?? ''}
          onChangeParty={() => setCustomerId('')}
        />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </div>
  );
}

/** FR-B2-03: money to a supplier or subcontractor. Opened from a bill, `?supplierId=&billId=` fill it in. */
export function NewPaymentPage() {
  const [search] = useSearchParams();
  const [supplierId, setSupplierId] = useState(search.get('supplierId') ?? '');
  const dues = useSupplierDues(supplierId);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Pay supplier" description="Money paid to a supplier. Anything not put against a bill stays with them as an advance." actions={cancel} />
      {supplierId === '' ? (
        <section className="rounded-lg border border-border bg-card p-4 md:max-w-md">
          <Field label="Supplier" htmlFor="payment-party-search">
            <SupplierPicker id="payment-party-search" onPick={(s) => setSupplierId(s.id)} />
          </Field>
        </section>
      ) : dues.data ? (
        <PaymentForm
          key={dues.data.supplier.id}
          direction="OUT"
          party={dues.data.supplier}
          balance={dues.data.balance}
          ahead={dues.data.advance}
          rows={supplierRows(dues.data)}
          presetDocId={search.get('billId') ?? ''}
          onChangeParty={() => setSupplierId('')}
        />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </div>
  );
}
