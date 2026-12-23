import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { todayBizDate } from '@shared/dates';
import { createChallanSchema, type CreateChallanFormInput } from '@shared/schemas/challans';
import type { CustomerOrderLineView } from '@shared/schemas/customer-orders';
import { Button, DataTable, DatePicker, EmptyState, Facts, Field, Input, PageHeader, Skeleton, Textarea, buttonVariants, linkClass, toast, type Column } from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { newRequestKey } from '../../../lib/request-key';
import { useCustomerOrder } from '../../customer-orders/queries';
import { useCreateChallan } from '../queries';

const isZero = (v: string) => v.trim() === '' || Number(v) === 0;

/**
 * Make a challan from an order (app-flow.md §5.1 step 3, FR-B1-04): the goods lines still to deliver,
 * pre-filled with what remains. A blank or 0 line is left off. Short stock or more than remains is
 * shown on its line and nothing is saved.
 */
export function NewChallanPage() {
  const orderId = useSearchParams()[0].get('orderId') ?? '';
  const found = useCustomerOrder(orderId);
  const o = found.data;
  if (!orderId) {
    return (
      <>
        <PageHeader title="New challan" />
        <EmptyState
          title="Make a challan from an order"
          message="Open the order to deliver and choose Make challan."
          action={
            <Link to="/jobs/orders" className={buttonVariants()}>
              Go to orders
            </Link>
          }
        />
      </>
    );
  }
  if (!o) return <Skeleton className="h-64 w-full" />;
  return <ChallanForm key={o.id} order={o} />;
}

function ChallanForm({ order }: { order: NonNullable<ReturnType<typeof useCustomerOrder>['data']> }) {
  const navigate = useNavigate();
  const create = useCreateChallan();
  const [key] = useState(newRequestKey);
  const open = useMemo(() => order.lines.filter((l) => l.lineType === 'GOODS' && Number(l.remainingQty) > 0), [order.lines]);
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(open.map((l) => [l.id, l.remainingQty])));
  const [date, setDate] = useState(todayBizDate());
  const [deliveryAddress, setDeliveryAddress] = useState(order.siteAddress ?? '');
  const [receivedByName, setReceivedByName] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const columns: Column<CustomerOrderLineView>[] = [
    {
      key: 'item',
      header: 'Item',
      cell: (l) => (
        <span className="flex flex-col">
          <span className="font-semibold">{l.description}</span>
          <span className="font-mono text-xs text-muted-foreground">{l.product?.code}</span>
        </span>
      ),
    },
    { key: 'ordered', header: 'Ordered', align: 'right', cell: (l) => <span className="tabular-nums">{`${l.qty} ${l.unitLabel}`}</span> },
    { key: 'delivered', header: 'Delivered', align: 'right', cell: (l) => <span className="tabular-nums">{l.deliveredQty}</span> },
    { key: 'remaining', header: 'Remaining', align: 'right', cell: (l) => <span className="tabular-nums">{l.remainingQty}</span> },
    {
      key: 'qty',
      header: 'Deliver now',
      align: 'right',
      className: 'w-40',
      cell: (l) => (
        <div className="flex flex-col items-end gap-1">
          <Input
            aria-label={`Deliver now: ${l.description}`}
            inputMode="decimal"
            className="text-right tabular-nums"
            aria-invalid={Boolean(errors[l.id])}
            value={qty[l.id] ?? ''}
            onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })}
          />
          {errors[l.id] ? <span className="text-xs text-danger">{errors[l.id]}</span> : null}
        </div>
      ),
    },
  ];

  const submit = async () => {
    const chosen = open.filter((l) => !isZero(qty[l.id] ?? ''));
    const input: CreateChallanFormInput = {
      orderId: order.id,
      date,
      deliveryAddress,
      receivedByName,
      vehicleNo,
      lines: chosen.map((l) => ({ orderLineId: l.id, qty: qty[l.id] ?? '' })),
    };
    const parsed = createChallanSchema.safeParse(input);
    const next: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [head, index] = issue.path;
        const line = head === 'lines' && typeof index === 'number' ? chosen[index] : undefined;
        next[line ? line.id : String(head ?? 'form')] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    try {
      const saved = await create.mutateAsync({ input, key });
      toast.success(`Challan ${saved.challanNo} saved`);
      void navigate(`/jobs/challans/${saved.id}`);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'OVER_DELIVERY' || err.code === 'INSUFFICIENT_STOCK' || err.code === 'VALIDATION_FAILED')) {
        for (const d of err.details) {
          const byIndex = /^lines\.(\d+)\./.exec(d.path);
          const line = byIndex ? chosen[Number(byIndex[1])] : chosen.find((l) => l.product?.id === d.path);
          next[line ? line.id : d.path] = d.message;
        }
        setErrors(next);
        toast.error(err.message);
        return;
      }
      showError(err);
    }
  };

  return (
    <>
      <PageHeader title="New challan" description="Goods leave Engineering stock when you save. Print the challan for the customer to sign." />
      <div className="flex flex-col gap-6">
        <Facts
          items={[
            {
              label: 'Order',
              value: (
                <Link to={`/jobs/orders/${order.id}`} className={linkClass}>
                  {order.orderNo}
                </Link>
              ),
            },
            { label: 'Customer', value: order.customer.name },
            { label: 'Job', value: order.title },
            ...(order.customerPoNo ? [{ label: 'Customer PO', value: order.customerPoNo }] : []),
          ]}
        />
        {open.length ? (
          <>
            <DataTable columns={columns} rows={open} rowKey={(l) => l.id} empty={null} />
            {errors.lines ? (
              <p role="alert" className="text-xs text-danger">
                {errors.lines}
              </p>
            ) : null}
            <section className="grid gap-4 rounded-lg border border-border bg-card p-4 md:grid-cols-3">
              <Field label="Date" htmlFor="challan-date" error={errors.date}>
                <DatePicker id="challan-date" value={date} onValueChange={setDate} />
              </Field>
              <Field label="Received by (optional)" htmlFor="challan-received" error={errors.receivedByName}>
                <Input id="challan-received" value={receivedByName} onChange={(e) => setReceivedByName(e.target.value)} />
              </Field>
              <Field label="Vehicle number (optional)" htmlFor="challan-vehicle" error={errors.vehicleNo}>
                <Input id="challan-vehicle" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} />
              </Field>
              <div className="md:col-span-3">
                <Field label="Delivery address (optional)" htmlFor="challan-address" error={errors.deliveryAddress}>
                  <Textarea id="challan-address" value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} />
                </Field>
              </div>
            </section>
            <div className="flex flex-wrap justify-end gap-2">
              <Link to={`/jobs/orders/${order.id}`} className={buttonVariants({ variant: 'outline' })}>
                Cancel
              </Link>
              <Button disabled={create.isPending} onClick={() => void submit()}>
                {create.isPending ? 'Saving…' : 'Save challan'}
              </Button>
            </div>
          </>
        ) : (
          <EmptyState title="Nothing left to deliver" message="Every goods line on this order has been delivered." />
        )}
      </div>
    </>
  );
}
