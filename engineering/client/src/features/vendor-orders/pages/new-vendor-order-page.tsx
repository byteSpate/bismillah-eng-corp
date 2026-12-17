import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { todayBizDate } from '@shared/dates';
import { PageHeader, Skeleton, buttonVariants, toast } from '@ui';
import { newRequestKey } from '../../../lib/request-key';
import { useCustomerOrder } from '../../customer-orders/queries';
import { VendorOrderForm } from '../components/vendor-order-form';
import { useCreateVendorOrder } from '../queries';

/** New PO issued (app-flow.md §5.2 step 1), saved as a draft; `?orderId=` links it to a job. */
export function NewVendorOrderPage() {
  const navigate = useNavigate();
  const create = useCreateVendorOrder();
  const [key] = useState(newRequestKey);
  const orderId = useSearchParams()[0].get('orderId') ?? '';
  const job = useCustomerOrder(orderId);
  if (orderId && !job.data) return <Skeleton className="h-64 w-full" />;
  return (
    <>
      <PageHeader title="New PO" description="Saved as a draft you can still change. Issue it when it is ready to send." />
      <VendorOrderForm
        today={todayBizDate()}
        job={job.data ? { id: job.data.id, orderNo: job.data.orderNo, title: job.data.title } : null}
        submitLabel="Save draft"
        actions={
          <Link to="/purchasing/orders" className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
        onSubmit={async (input) => {
          const saved = await create.mutateAsync({ input, key });
          toast.success(`${saved.poNo} saved as a draft`);
          void navigate(`/purchasing/orders/${saved.id}`);
        }}
      />
    </>
  );
}
