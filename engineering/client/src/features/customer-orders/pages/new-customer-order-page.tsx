import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PageHeader, buttonVariants, toast } from '@ui';
import { newRequestKey } from '../../../lib/request-key';
import { OrderForm } from '../components/order-form';
import { useCreateCustomerOrder } from '../queries';

/** New PO received or direct job (app-flow.md §5.1 step 1–2). */
export function NewCustomerOrderPage() {
  const navigate = useNavigate();
  const create = useCreateCustomerOrder();
  const [key] = useState(newRequestKey);
  return (
    <>
      <PageHeader title="New order" description="Record the customer's PO, or a direct job without one. Attach the PO file on the next page." />
      <OrderForm
        submitLabel="Save order"
        actions={
          <Link to="/jobs/orders" className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
        onSubmit={async (input) => {
          const saved = await create.mutateAsync({ input, key });
          toast.success(`Order ${saved.orderNo} saved`);
          void navigate(`/jobs/orders/${saved.id}`);
        }}
      />
    </>
  );
}
