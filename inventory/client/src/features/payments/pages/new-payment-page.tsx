import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Field, PageHeader, Skeleton, buttonVariants } from '@ui';
import { SupplierPicker } from '../../suppliers/components/supplier-picker';
import { PaymentForm } from '../components/payment-form';
import { useSupplierDues } from '../queries';

/**
 * Record a supplier payment (app-flow.md §4.2a). Opened from a purchase or a supplier, the supplier
 * (and the purchase's due) come from `?supplierId=&purchaseId=`.
 */
export function NewPaymentPage() {
  const [search] = useSearchParams();
  const [supplierId, setSupplierId] = useState(search.get('supplierId') ?? '');
  const dues = useSupplierDues(supplierId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Record payment"
        description="Money paid to a supplier. Anything not put against a purchase stays with them as an advance."
        actions={
          <Link to="/purchases/payments" className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
      />
      {supplierId === '' ? (
        <section className="rounded-lg border border-border bg-card p-4 md:max-w-md">
          <Field label="Supplier" htmlFor="payment-supplier-search">
            <SupplierPicker id="payment-supplier-search" invalid={false} onPick={(s) => setSupplierId(s.id)} />
          </Field>
        </section>
      ) : dues.data ? (
        <PaymentForm key={dues.data.supplier.id} dues={dues.data} presetPurchaseId={search.get('purchaseId') ?? ''} onChangeSupplier={() => setSupplierId('')} />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </div>
  );
}
