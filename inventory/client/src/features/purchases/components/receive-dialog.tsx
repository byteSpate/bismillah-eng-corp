import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { bizDateSchema, todayBizDate } from '@shared/dates';
import type { PurchaseView } from '@shared/schemas/purchases';
import { QTY_SCALE, fromMilli, qtySchema, toMilli } from '@shared/units';
import {
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@ui';
import { showError } from '../../../lib/errors';
import { newRequestKey } from '../api';
import { usePurchase, useReceivePurchase } from '../queries';

type Item = PurchaseView['items'][number];
const remainingOf = (i: Item) => toMilli(i.orderedQty) - toMilli(i.receivedQty);

/**
 * The form: a quantity per item still to come; blank means none came in this time. Checked here
 * against what is left, so the server's OVER_DELIVERY only shows when someone received meanwhile.
 */
function formSchemaFor(items: readonly Item[]) {
  return z
    .object({ date: bizDateSchema, lines: z.array(z.object({ itemId: z.string(), qty: z.string() })) })
    .superRefine((v, ctx) => {
      const any = v.lines.some((l) => qtySchema.safeParse(l.qty).data);
      v.lines.forEach((line, i) => {
        if (line.qty.trim() === '') return;
        const item = items.find((x) => x.id === line.itemId);
        const parsed = qtySchema.safeParse(line.qty);
        const path = ['lines', i, 'qty'];
        if (!parsed.success || !item) {
          ctx.addIssue({ code: 'custom', path, message: parsed.error?.issues[0]?.message ?? 'Enter a quantity' });
          return;
        }
        if (parsed.data === 0) return;
        if (parsed.data > remainingOf(item)) ctx.addIssue({ code: 'custom', path, message: `Only ${fromMilli(remainingOf(item))} still to come` });
        else if (!item.product.unit.allowDecimals && parsed.data % QTY_SCALE !== 0) {
          ctx.addIssue({ code: 'custom', path, message: `${item.product.unit.shortName} is counted in whole numbers` });
        }
      });
      if (!any) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Enter at least one quantity received' });
    });
}
type FormValues = z.input<ReturnType<typeof formSchemaFor>>;

function ReceiveForm({ purchase, onClose }: { purchase: PurchaseView; onClose: () => void }) {
  const pending = useMemo(() => purchase.items.filter((i) => remainingOf(i) > 0), [purchase.items]);
  const schema = useMemo(() => formSchemaFor(pending), [pending]);
  const receive = useReceivePurchase();
  const [key] = useState(newRequestKey);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { date: todayBizDate(), lines: pending.map((i) => ({ itemId: i.id, qty: '' })) },
  });
  const { errors, isSubmitting } = form.formState;
  const date = useWatch({ control: form.control, name: 'date' });
  const listError = errors.lines?.root?.message ?? errors.lines?.message;

  const submit = form.handleSubmit(async (values) => {
    const lines = values.lines.filter((l) => l.qty.trim() !== '' && toMilli(l.qty) > 0);
    try {
      const saved = await receive.mutateAsync({ id: purchase.id, input: { date: values.date, lines }, key });
      const receipt = saved.receipts.at(-1);
      toast.success(receipt ? `Goods receipt ${receipt.receiptNo} saved` : 'Goods received');
      onClose();
    } catch (err) {
      showError(err, { setError: form.setError, fields: ['date'] });
    }
  });

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      <Field label="Date received" htmlFor="receive-date" error={errors.date?.message}>
        <DatePicker id="receive-date" className="w-44" value={date} onValueChange={(v) => form.setValue('date', v)} />
      </Field>
      <div className="overflow-hidden rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">Still to come</TableHead>
              <TableHead className="w-32 text-right">Received now</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pending.map((item, i) => {
              const error = errors.lines?.[i]?.qty?.message;
              return (
                <TableRow key={item.id}>
                  <TableCell>
                    <span className="flex flex-col">
                      <span className="font-semibold">{item.product.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">{item.product.code}</span>
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fromMilli(remainingOf(item))} {item.product.unit.shortName}
                  </TableCell>
                  <TableCell className="py-2">
                    <div className="flex flex-col gap-1">
                      <Input
                        aria-label={`Received now: ${item.product.name}`}
                        inputMode="decimal"
                        className="text-right tabular-nums"
                        aria-invalid={Boolean(error)}
                        {...form.register(`lines.${i}.qty`)}
                      />
                      {error ? <span className="text-xs text-danger">{error}</span> : null}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {listError ? (
        <p role="alert" className="text-xs text-danger">
          {listError}
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Receive goods'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** FR-A3-03: a delivery against a pending purchase. Each quantity adds stock at the landed cost. */
export function ReceiveDialog({ purchaseId, onClose }: { purchaseId: string; onClose: () => void }) {
  const purchase = usePurchase(purchaseId);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Receive goods{purchase.data ? `: ${purchase.data.purchaseNo}` : ''}</DialogTitle>
        <DialogDescription>Enter what came in this time. Stock goes up when you save; the rest stays pending.</DialogDescription>
        {purchase.data ? <ReceiveForm purchase={purchase.data} onClose={onClose} /> : <Skeleton className="h-40 w-full" />}
      </DialogContent>
    </Dialog>
  );
}
