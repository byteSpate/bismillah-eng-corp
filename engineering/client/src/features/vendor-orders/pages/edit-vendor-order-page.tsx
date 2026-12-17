import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { todayBizDate } from '@shared/dates';
import { PageHeader, Skeleton, buttonVariants, toast } from '@ui';
import { VendorOrderForm } from '../components/vendor-order-form';
import { useUpdateVendorOrder, useVendorOrder } from '../queries';

/** Edit a draft PO; once issued it is locked. */
export function EditVendorOrderPage() {
  const id = useParams().id ?? '';
  const navigate = useNavigate();
  const found = useVendorOrder(id);
  const update = useUpdateVendorOrder();
  const po = found.data;
  if (!po) return <Skeleton className="h-64 w-full" />;
  if (po.state !== 'DRAFT') return <Navigate to={`/purchasing/orders/${po.id}`} replace />;
  return (
    <>
      <PageHeader title={`Edit ${po.poNo}`} description="A draft can change freely. Once issued, it is locked." />
      <VendorOrderForm
        po={po}
        today={todayBizDate()}
        submitLabel="Save changes"
        actions={
          <Link to={`/purchasing/orders/${po.id}`} className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
        onSubmit={async (input) => {
          await update.mutateAsync({ id: po.id, input });
          toast.success(`${po.poNo} saved`);
          void navigate(`/purchasing/orders/${po.id}`);
        }}
      />
    </>
  );
}
