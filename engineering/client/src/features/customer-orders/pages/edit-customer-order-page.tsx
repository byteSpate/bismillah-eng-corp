import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { PageHeader, Skeleton, buttonVariants, toast } from '@ui';
import { OrderForm } from '../components/order-form';
import { useCustomerOrder, useUpdateCustomerOrder } from '../queries';

/** Edit an order that has nothing delivered or invoiced yet (app-flow.md §5.1 edge cases). */
export function EditCustomerOrderPage() {
  const id = useParams().id ?? '';
  const navigate = useNavigate();
  const found = useCustomerOrder(id);
  const update = useUpdateCustomerOrder();
  const o = found.data;
  if (!o) return <Skeleton className="h-64 w-full" />;
  if (!o.editable) return <Navigate to={`/jobs/orders/${o.id}`} replace />;
  return (
    <>
      <PageHeader title={`Edit ${o.orderNo}`} description="Once anything is delivered or invoiced, only the note can change." />
      <OrderForm
        order={o}
        submitLabel="Save changes"
        actions={
          <Link to={`/jobs/orders/${o.id}`} className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
        onSubmit={async (input) => {
          await update.mutateAsync({ id: o.id, input });
          toast.success(`${o.orderNo} saved`);
          void navigate(`/jobs/orders/${o.id}`);
        }}
      />
    </>
  );
}
