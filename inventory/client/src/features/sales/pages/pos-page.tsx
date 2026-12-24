import { RiAddLine, RiCheckLine, RiDeleteBinLine, RiPrinterLine, RiShoppingCartLine, RiUserAddLine } from '@remixicon/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { todayBizDate } from '@shared/dates';
import { CASH_PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type PriceTier } from '@shared/enums';
import type { CustomerView } from '@shared/schemas/parties';
import type { SaleView } from '@shared/schemas/sales';
import { fromPaisa, toPaisa } from '@shared/units';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  LineItems,
  Money,
  PageHeader,
  Select,
  Textarea,
  buttonVariants,
  toast,
  type LineColumn,
  type SelectOption,
} from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { useAuth } from '../../auth/auth-provider';
import { catalogApi } from '../../catalog/api';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
import { catalogKeys } from '../../catalog/queries';
import { CustomerFormDialog } from '../../customers/components/customer-form-dialog';
import { CustomerPicker } from '../../customers/components/customer-picker';
import { salesApi } from '../api';
import {
  cartTotals,
  emptyCart,
  isOverridden,
  newPayment,
  overLimit,
  plusOne,
  shortOfStock,
  tierOf,
  toSaleInput,
  useCart,
  type Cart,
  type CartCustomer,
  type CartLine,
  type CartPayment,
} from '../cart';
import { useCreateSale, usePosConfig } from '../queries';

type Method = CartPayment['method'];
const METHOD_OPTIONS: SelectOption<Method>[] = CASH_PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));
const TIER_LABEL: Record<PriceTier, string> = { SHOP: 'Shop price', WHOLESALE: 'Wholesale price' };
const WALK_IN_DUE = 'Walk-in sales must be paid in full. Select or add a customer.';
const PRODUCT_SEARCH_ID = 'pos-product';

/** Error paths the POS shows next to a field; anything else is a toast. */
const PLACED = /^(items\.\d+\.(qty|unitPrice|discount|productId)|discount|extraCharges|vatRate|payments(\.\d+\.amount)?|customerId)$/;

const cartCustomer = (c: CustomerView): CartCustomer => ({
  id: c.id,
  code: c.code,
  name: c.name,
  phone: c.phone,
  tier: c.type === 'DISTRIBUTOR' ? 'WHOLESALE' : 'SHOP',
  creditLimit: c.creditLimit,
  balance: c.balance,
});

function Row({ label, children, strong = false }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className={strong ? 'flex items-baseline justify-between border-t border-border pt-2 font-semibold' : 'flex justify-between'}>
      <dt className={strong ? 'text-base' : 'text-muted-foreground'}>{label}</dt>
      <dd className={strong ? 'text-3xl' : undefined}>{children}</dd>
    </div>
  );
}

/** After Complete sale: the totals, the change to hand back, print and next sale. */
function SaleDone({ sale, change, onNext }: { sale: SaleView; change: number; onNext: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
      <PageHeader title="Sale complete" description={`${sale.saleNo}${sale.customer ? ` · ${sale.customer.name}` : ''}`} />
      <dl className="flex flex-col gap-2 panel py-4 text-sm" aria-label="Sale totals">
        <Row label="Total" strong>
          <Money paisa={toPaisa(sale.total)} />
        </Row>
        <Row label="Paid">
          <Money paisa={toPaisa(sale.paidAmount)} />
        </Row>
        <Row label="Due">
          <Money paisa={toPaisa(sale.due)} />
        </Row>
        {change > 0 ? (
          <Row label="Change to give" strong>
            <Money paisa={change} />
          </Row>
        ) : null}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button
          size="lg"
          variant="outline"
          onClick={() => {
            salesApi.pdf(sale.id, sale.saleNo).catch((err: unknown) => showError(err));
          }}
        >
          <RiPrinterLine size={18} />
          Print invoice
        </Button>
        <Link to={`/sales/${sale.id}`} className={buttonVariants({ variant: 'outline', size: 'lg' })}>
          View sale
        </Link>
        <Button size="lg" autoFocus onClick={onNext}>
          <RiAddLine size={18} />
          New sale
        </Button>
      </div>
    </div>
  );
}

/** Sale at the counter (app-flow.md §4.3, FR-A4-01…05). The cart survives a refresh (sessionStorage). */
export function PosPage() {
  const { user } = useAuth();
  const staff = user?.role === 'SHOWROOM_STAFF';
  const queryClient = useQueryClient();
  const config = usePosConfig();
  const create = useCreateSale();
  const [cart, setCart] = useCart();
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [done, setDone] = useState<{ sale: SaleView; change: number } | null>(null);
  const [quickAdd, setQuickAdd] = useState(false);
  const [confirmLimit, setConfirmLimit] = useState(false);

  const tier = tierOf(cart);
  const vatRate = cart.vatRate ?? config.data?.vat.defaultRate ?? '0';
  const totals = cartTotals(cart, vatRate);
  const limitPassed = overLimit(cart, totals.due);

  if (done) return <SaleDone sale={done.sale} change={done.change} onNext={() => setDone(null)} />;

  /** Applies a change and clears the errors it may fix (those at or under `paths`). */
  const edit = (patch: Partial<Cart>, ...paths: string[]) => {
    setCart((cur) => ({ ...cur, ...patch }));
    if (paths.length) setErrors((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !paths.some((p) => k === p || k.startsWith(`${p}.`)))));
  };
  const editLine = (i: number, patch: Partial<CartLine>) =>
    edit({ lines: cart.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }, ...Object.keys(patch).map((k) => `items.${String(i)}.${k}`));
  const editPayment = (i: number, patch: Partial<CartPayment>) => edit({ payments: cart.payments.map((p, j) => (j === i ? { ...p, ...patch } : p)) }, 'payments');

  const addProduct = (p: PickedProduct) => {
    const at = cart.lines.findIndex((l) => l.product.id === p.id);
    const line = cart.lines[at];
    if (line) {
      editLine(at, { qty: plusOne(line.qty) }); // a second scan adds one more
      return;
    }
    const price = p.price ?? '0';
    edit({ lines: [...cart.lines, { product: { id: p.id, code: p.code, name: p.name, unit: p.unit }, listPrice: price, stockQty: p.stockQty ?? '0', qty: '1', unitPrice: price, discount: '0' }] }, 'items');
  };

  /** A new customer may change the price tier: lines still at the tier price move to the new one. */
  const pickCustomer = (c: CustomerView | null) => {
    const customer = c ? cartCustomer(c) : null;
    const nextTier: PriceTier = customer?.tier ?? 'SHOP';
    edit({ customer }, 'customerId', 'payments');
    if (nextTier === tier || cart.lines.length === 0) return;
    Promise.all(
      cart.lines.map((l) =>
        queryClient
          .query({ queryKey: catalogKeys.lookup(l.product.code, nextTier), queryFn: () => catalogApi.lookup(l.product.code, nextTier) })
          .then((rows) => rows.find((r) => r.id === l.product.id)),
      ),
    )
      .then((found) => {
        const byId = new Map(found.flatMap((r) => (r ? [[r.id, r] as const] : [])));
        setCart((cur) => ({
          ...cur,
          lines: cur.lines.map((l) => {
            const row = byId.get(l.product.id);
            return row ? { ...l, listPrice: row.price, stockQty: row.stockQty, unitPrice: isOverridden(l) ? l.unitPrice : row.price } : l;
          }),
        }));
        toast.info(`Prices changed to the ${TIER_LABEL[nextTier].toLowerCase()}`);
      })
      .catch((err: unknown) => showError(err));
  };

  const complete = (confirmOverLimit: boolean) => {
    if (cart.lines.length === 0) {
      toast.error('Add at least one item');
      return;
    }
    if (totals.problem) {
      toast.error(totals.problem);
      return;
    }
    if (!cart.customer && totals.due > 0) {
      setErrors({ payments: WALK_IN_DUE });
      return;
    }
    if (limitPassed && !staff && !confirmOverLimit) {
      setConfirmLimit(true);
      return;
    }
    const change = totals.change;
    create.mutate(
      { input: toSaleInput(cart, vatRate, todayBizDate(), confirmOverLimit), key: cart.requestKey },
      {
        onSuccess: (sale) => {
          setConfirmLimit(false);
          setErrors({});
          setCart(emptyCart());
          setDone({ sale, change });
        },
        onError: (err) => {
          setConfirmLimit(false);
          if (!(err instanceof ApiError)) {
            showError(err);
            return;
          }
          const placed = err.details.filter((d) => PLACED.test(d.path));
          setErrors(Object.fromEntries(placed.map((d) => [d.path.replace(/^payments\.\d+\.amount$/, 'payments'), d.message])));
          if (placed.length < err.details.length || err.details.length === 0) toast.error(err.message);
          else if (err.code === 'INSUFFICIENT_STOCK') toast.error('Not enough stock for a line. The cart is kept.');
        },
      },
    );
  };

  const lineInput = (field: 'qty' | 'unitPrice' | 'discount', label: string) => (l: CartLine, i: number) => {
    const error = errors[`items.${String(i)}.${field}`] ?? (field === 'qty' && shortOfStock(l) ? `Only ${l.stockQty} left` : undefined);
    return (
      <div className="flex flex-col gap-1">
        <Input
          aria-label={`${label}, line ${String(i + 1)}${field === 'qty' ? ` (${l.product.unit.shortName})` : ''}`}
          inputMode="decimal"
          className="text-right tabular-nums"
          aria-invalid={Boolean(error)}
          value={l[field]}
          onChange={(e) => editLine(i, { [field]: e.target.value })}
        />
        {error ? <span className="text-xs text-danger">{error}</span> : null}
      </div>
    );
  };
  const columns: LineColumn<CartLine>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (l) => (
        <span className="flex flex-col gap-1">
          <span className="font-semibold">{l.product.name}</span>
          <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono">{l.product.code}</span>
            <span className={shortOfStock(l) ? 'text-danger' : undefined}>
              {l.stockQty} {l.product.unit.shortName} in stock
            </span>
            {isOverridden(l) ? <Badge tone="warning">Overridden</Badge> : null}
          </span>
        </span>
      ),
    },
    { key: 'qty', header: 'Quantity', align: 'right', className: 'w-28', render: lineInput('qty', 'Quantity') },
    { key: 'unitPrice', header: 'Price', align: 'right', className: 'w-28', render: lineInput('unitPrice', 'Price') },
    { key: 'discount', header: 'Discount', align: 'right', className: 'w-24', render: lineInput('discount', 'Discount') },
    { key: 'amount', header: 'Amount', align: 'right', className: 'w-28', render: (_l, i) => <Money paisa={totals.lineTotals[i] ?? 0} /> },
  ];
  const vatOptions: SelectOption<string>[] = (config.data?.vat.allowedRates ?? [vatRate]).map((r) => ({ value: r, label: `${r}%` }));
  const paymentsError = errors.payments ?? (totals.problem && totals.tendered > totals.total ? totals.problem : undefined);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="POS"
        description="Search or scan a product, take the money, complete the sale."
        actions={
          cart.lines.length || cart.customer ? (
            <Button
              variant="outline"
              onClick={() => {
                setCart(emptyCart());
                setErrors({});
              }}
            >
              Clear sale
            </Button>
          ) : null
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <section className="flex flex-col gap-4 panel py-4" aria-label="Customer">
            {cart.customer ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="flex flex-col">
                  <span className="flex items-center gap-2 font-semibold">
                    {cart.customer.name}
                    <Badge>{TIER_LABEL[tier]}</Badge>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {[cart.customer.code, cart.customer.phone].filter((v) => v).join(' · ')} · owes <Money paisa={toPaisa(cart.customer.balance)} />
                  </span>
                </span>
                <Button variant="ghost" size="sm" onClick={() => pickCustomer(null)}>
                  Walk-in instead
                </Button>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Customer" htmlFor="pos-customer" hint="Walk-in unless you pick one" error={errors.customerId}>
                  <CustomerPicker id="pos-customer" onPick={pickCustomer} />
                </Field>
                <Field label="Walk-in name" htmlFor="pos-walkin-name" hint="Optional">
                  <Input id="pos-walkin-name" value={cart.walkIn.name} onChange={(e) => edit({ walkIn: { ...cart.walkIn, name: e.target.value } })} />
                </Field>
                <Field label="Walk-in phone" htmlFor="pos-walkin-phone" hint="Optional">
                  <Input id="pos-walkin-phone" inputMode="tel" value={cart.walkIn.phone} onChange={(e) => edit({ walkIn: { ...cart.walkIn, phone: e.target.value } })} />
                </Field>
                <div className="md:col-span-3">
                  <Button variant="outline" size="sm" onClick={() => setQuickAdd(true)}>
                    <RiUserAddLine size={18} />
                    Add customer
                  </Button>
                </div>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <Field label="Add a product" htmlFor={PRODUCT_SEARCH_ID} hint="Type or scan a code, press Enter">
              <ProductPicker id={PRODUCT_SEARCH_ID} tier={tier} autoFocus onPick={addProduct} />
            </Field>
            {cart.lines.length ? (
              <LineItems
                columns={columns}
                rows={cart.lines}
                rowKey={(l) => l.product.id}
                minRows={0}
                addLabel="Add product"
                onAdd={() => document.getElementById(PRODUCT_SEARCH_ID)?.focus()}
                onRemove={(i) => edit({ lines: cart.lines.filter((_, j) => j !== i) }, 'items')}
              />
            ) : (
              <div className="panel flex flex-col items-center gap-1 px-6 py-12 text-center">
                <RiShoppingCartLine size={28} aria-hidden className="text-muted-foreground" />
                <p className="pt-2 font-semibold">The cart is empty.</p>
                <p className="text-sm text-muted-foreground">Scan a barcode, or type a code or name above.</p>
              </div>
            )}
          </section>

          <Field label="Note" htmlFor="pos-note" hint="Optional">
            <Textarea id="pos-note" rows={2} value={cart.note} onChange={(e) => edit({ note: e.target.value })} />
          </Field>
        </div>

        {/* Stays on screen while a long cart scrolls: the total and Complete sale are always in reach. */}
        <div className="tally divide-y divide-border lg:sticky lg:top-18">
          <section className="flex flex-col gap-3 p-4" aria-label="Charges">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Discount" htmlFor="pos-discount" error={errors.discount}>
                <Input id="pos-discount" inputMode="decimal" className="text-right tabular-nums" value={cart.discount} onChange={(e) => edit({ discount: e.target.value }, 'discount')} />
              </Field>
              <Field label="VAT" htmlFor="pos-vat" error={errors.vatRate}>
                <Select id="pos-vat" aria-label="VAT rate" value={vatRate} options={vatOptions} onValueChange={(v) => edit({ vatRate: v }, 'vatRate')} />
              </Field>
              <Field label="Extra charges" htmlFor="pos-charges" error={errors.extraCharges}>
                <Input id="pos-charges" inputMode="decimal" className="text-right tabular-nums" value={cart.extraCharges} onChange={(e) => edit({ extraCharges: e.target.value }, 'extraCharges')} />
              </Field>
            </div>
            <dl className="flex flex-col gap-1.5 text-sm" aria-label="Totals">
              <Row label="Subtotal">
                <Money paisa={totals.subtotal} />
              </Row>
              <Row label={`VAT ${vatRate}%`}>
                <Money paisa={totals.vat} />
              </Row>
              <Row label="Total" strong>
                <Money paisa={totals.total} />
              </Row>
            </dl>
          </section>

          <section className="flex flex-col gap-2.5 p-4" aria-label="Payment">
            <div className="flex items-center justify-between">
              <h2 className="section-title">Payment</h2>
              <Button variant="ghost" size="sm" onClick={() => edit({ payments: [newPayment('CASH', fromPaisa(totals.total))] }, 'payments')}>
                Paid in full
              </Button>
            </div>
            {cart.payments.map((p, i) => (
              <div key={p.id} className="flex flex-col gap-2">
                <div className="flex items-end gap-2">
                  <Select className="w-32" aria-label={`Method, payment ${String(i + 1)}`} value={p.method} options={METHOD_OPTIONS} onValueChange={(v) => editPayment(i, { method: v })} />
                  <Input
                    aria-label={`Amount, payment ${String(i + 1)}`}
                    inputMode="decimal"
                    className="text-right tabular-nums"
                    placeholder="0"
                    value={p.amount}
                    onChange={(e) => editPayment(i, { amount: e.target.value })}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove payment ${String(i + 1)}`}
                    disabled={cart.payments.length === 1}
                    onClick={() => edit({ payments: cart.payments.filter((_, j) => j !== i) }, 'payments')}
                  >
                    <RiDeleteBinLine size={16} />
                  </Button>
                </div>
                {p.method !== 'CASH' ? (
                  <Input aria-label={`Reference, payment ${String(i + 1)}`} placeholder="Transaction or cheque no." value={p.reference} onChange={(e) => editPayment(i, { reference: e.target.value })} />
                ) : null}
              </div>
            ))}
            {cart.payments.length < 10 ? (
              <Button variant="outline" size="sm" className="self-start" onClick={() => edit({ payments: [...cart.payments, newPayment('BKASH')] })}>
                <RiAddLine size={18} />
                Add method
              </Button>
            ) : null}
            {paymentsError ? (
              <p role="alert" className="text-sm text-danger">
                {paymentsError}
              </p>
            ) : null}
            <dl className="flex flex-col gap-1.5 text-sm" aria-label="Payment totals">
              <Row label="Paid">
                <Money paisa={totals.paid} />
              </Row>
              {totals.change > 0 ? (
                <Row label="Change" strong>
                  <Money paisa={totals.change} />
                </Row>
              ) : (
                <Row label={cart.customer ? 'Due (on account)' : 'Due'}>
                  <Money paisa={totals.due} />
                </Row>
              )}
            </dl>
            {limitPassed ? (
              <p role="status" className="text-sm text-warning">
                This passes {cart.customer?.name}&apos;s credit limit.{staff ? ' Ask a Manager to complete it.' : ''}
              </p>
            ) : null}
            <Button size="lg" disabled={create.isPending} onClick={() => complete(false)}>
              <RiCheckLine size={18} />
              {create.isPending ? 'Saving…' : 'Complete sale'}
            </Button>
          </section>
        </div>
      </div>

      {quickAdd ? <CustomerFormDialog customer={null} onClose={() => setQuickAdd(false)} onSaved={pickCustomer} /> : null}
      <ConfirmDialog
        open={confirmLimit}
        onOpenChange={setConfirmLimit}
        title="Go past the credit limit?"
        description={`${cart.customer?.name ?? 'This customer'} would owe more than their credit limit after this sale.`}
        confirmLabel="Complete sale"
        pending={create.isPending}
        onConfirm={() => complete(true)}
      />
    </div>
  );
}
