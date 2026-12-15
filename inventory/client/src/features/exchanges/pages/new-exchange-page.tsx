import { RiAddLine, RiArrowGoBackLine, RiDeleteBinLine, RiSearchLine } from '@remixicon/react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { formatBizDate, todayBizDate } from '@shared/dates';
import {
  CASH_PAYMENT_METHODS,
  DAMAGE_TYPES,
  DAMAGE_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  RETURN_CONDITIONS,
  RETURN_CONDITION_LABELS,
  type DamageType,
  type ReturnCondition,
} from '@shared/enums';
import type { ReturnableSale } from '@shared/schemas/exchanges';
import { fromMilli, fromPaisa, toPaisa } from '@shared/units';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  Input,
  LineItems,
  Money,
  PageHeader,
  Select,
  Textarea,
  linkClass,
  toast,
  type Column,
  type LineColumn,
  type SelectOption,
} from '@ui';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { useDebounced } from '../../../lib/use-debounced';
import { useAuth } from '../../auth/auth-provider';
import { ProductPicker, type PickedProduct } from '../../catalog/components/product-picker';
import { newRequestKey } from '../../purchases/api';
import { newPayment, type CartPayment } from '../../sales/cart';
import { draftTotals, returnRows, settlementOf, toExchangeInput, type IssueRow, type ReturnRow } from '../exchange-draft';
import { useCreateExchange, useReturnable } from '../queries';

type Method = CartPayment['method'];
type ReturnEdit = Pick<ReturnRow, 'qty' | 'condition' | 'damageType'>;
/** A return row with its place in the list (DataTable cells get the row only). */
type IndexedReturn = ReturnRow & { i: number };
const METHOD_OPTIONS: SelectOption<Method>[] = CASH_PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));
const CONDITION_OPTIONS: SelectOption<ReturnCondition>[] = RETURN_CONDITIONS.map((c) => ({ value: c, label: RETURN_CONDITION_LABELS[c] }));
const DAMAGE_OPTIONS: SelectOption<DamageType>[] = DAMAGE_TYPES.map((t) => ({ value: t, label: DAMAGE_TYPE_LABELS[t] }));
const OWED_OPTIONS: SelectOption<'CREDIT' | 'REFUND'>[] = [
  { value: 'CREDIT', label: 'Keep as credit' },
  { value: 'REFUND', label: 'Ask for a cash refund' },
];
const PRODUCT_SEARCH_ID = 'exchange-product';

/** Error paths shown next to a field; anything else is a toast. */
const PLACED = /^(returnLines(\.\d+\.(qty|damageType))?|issueLines\.\d+\.(qty|unitPrice|productId)|settlement|payments(\.\d+\.amount)?|newCustomer\.(name|phone))$/;

const buyerOf = (s: ReturnableSale): string => s.customer?.name ?? (s.walkIn.name ? `${s.walkIn.name} (walk-in)` : 'Walk-in');
const short = (milli: number): string => fromMilli(milli).replace(/\.?0+$/, '');

function Row({ label, children, strong = false }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-4 ${strong ? 'text-base font-semibold' : ''}`}>
      <dt className={strong ? undefined : 'text-muted-foreground'}>{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

/** Find the sale by number or phone (FR-A5-01). No costs are shown. */
function SaleFinder({ initial, onPick }: { initial: string; onPick: (s: ReturnableSale) => void }) {
  const [text, setText] = useState(initial);
  const q = useDebounced(text.trim(), 250);
  const found = useReturnable(q);
  const rows = q.length >= 3 ? (found.data ?? []) : [];
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4" aria-label="Find the sale">
      <Field label="Sale number or customer phone" htmlFor="exchange-sale" hint="At least 3 characters">
        <Input id="exchange-sale" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {rows.length ? (
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {rows.map((s) => {
            const phone = s.customer?.phone ?? s.walkIn.phone;
            return (
              <li key={s.id}>
                <button type="button" className="flex w-full items-center justify-between gap-4 p-3 text-left text-sm hover:bg-muted" onClick={() => onPick(s)}>
                  <span className="flex flex-col">
                    <span className="font-semibold">{s.saleNo}</span>
                    <span className="text-xs text-muted-foreground">
                      {[formatBizDate(s.date), buyerOf(s), phone].filter((v) => v).join(' · ')}
                    </span>
                  </span>
                  <Money paisa={toPaisa(s.total)} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : q.length >= 3 && !found.isPending ? (
        <EmptyState icon={<RiSearchLine size={32} />} title="No sale found" message="Only active sales with something left to return show here." />
      ) : null}
    </section>
  );
}

/** Return or exchange against an earlier sale (FR-A5-01…03; app-flow.md §4.5). */
export function NewExchangePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const staff = user?.role === 'SHOWROOM_STAFF';
  const [params] = useSearchParams();
  const create = useCreateExchange();
  const [key, setKey] = useState(newRequestKey);
  const [sale, setSale] = useState<ReturnableSale | null>(null);
  const [edits, setEdits] = useState<Readonly<Record<string, ReturnEdit>>>({});
  const [issues, setIssues] = useState<readonly IssueRow[]>([]);
  const [payments, setPayments] = useState<readonly CartPayment[]>([newPayment('CASH')]);
  const [refund, setRefund] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '' });
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [confirmLimit, setConfirmLimit] = useState(false);

  const header = (
    <PageHeader
      title="Return / exchange"
      description="Take goods back from an earlier sale and, if the customer wants, give others in their place."
      actions={
        <Link to="/sales/exchanges" className={linkClass}>
          All exchanges
        </Link>
      }
    />
  );
  if (!sale) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <SaleFinder
          initial={params.get('q') ?? ''}
          onPick={(s) => {
            setSale(s);
            setEdits({});
            setIssues([]);
            setErrors({});
          }}
        />
      </div>
    );
  }

  const returns: ReturnRow[] = returnRows(sale).map((r) => ({ ...r, ...edits[r.saleItemId] }));
  const totals = draftTotals(returns, issues, sale.vatRate, payments);
  const settlement = settlementOf(totals.difference, refund);
  const walkIn = sale.customer === null;
  const askCustomer = walkIn && totals.difference < 0;

  const clear = (...paths: string[]) =>
    setErrors((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !paths.some((p) => k === p || k.startsWith(`${p}.`)))));
  const editReturn = (i: number, patch: Partial<ReturnEdit>) => {
    const r = returns[i];
    if (!r) return;
    setEdits((cur) => ({ ...cur, [r.saleItemId]: { qty: r.qty, condition: r.condition, damageType: r.damageType, ...patch } }));
    clear(`returnLines.${String(i)}`, 'returnLines', 'settlement');
  };
  const editIssue = (i: number, patch: Partial<IssueRow>) => {
    setIssues((cur) => cur.map((l, j) => (j === i ? { ...l, ...patch } : l)));
    clear(`issueLines.${String(i)}`, 'settlement');
  };
  const editPayment = (i: number, patch: Partial<CartPayment>) => {
    setPayments((cur) => cur.map((p, j) => (j === i ? { ...p, ...patch } : p)));
    clear('payments');
  };
  const addProduct = (p: PickedProduct) => {
    if (issues.some((l) => l.product.id === p.id)) {
      toast.info(`${p.code} is already in the list`);
      return;
    }
    const price = p.price ?? '0';
    setIssues((cur) => [...cur, { product: { id: p.id, code: p.code, name: p.name, unit: p.unit }, listPrice: price, stockQty: p.stockQty ?? '0', qty: '1', unitPrice: price }]);
    clear('settlement');
  };

  const save = (confirmOverLimit: boolean) => {
    if (!returns.some((r) => r.qty.trim() !== '')) {
      setErrors({ returnLines: 'Enter how many of an item come back' });
      return;
    }
    if (totals.problem) {
      toast.error(totals.problem);
      return;
    }
    if (walkIn && totals.due > 0) {
      setErrors({ payments: 'A walk-in pays the difference in full.' });
      return;
    }
    const input = toExchangeInput({
      saleId: sale.id,
      date: todayBizDate(),
      returns,
      issues,
      vatRate: sale.vatRate,
      payments,
      refund,
      newCustomer: askCustomer ? newCustomer : null,
      reason,
      confirmOverLimit,
    });
    create.mutate(
      { input, key },
      {
        onSuccess: (x) => {
          setKey(newRequestKey());
          toast.success(`${x.exchangeNo} saved${x.refund ? `; refund ${x.refund.refundNo} sent to Admin` : ''}`);
          void navigate(`/sales/exchanges/${x.id}`);
        },
        onError: (err) => {
          setConfirmLimit(false);
          if (!(err instanceof ApiError)) {
            showError(err);
            return;
          }
          if (!staff && err.details.some((d) => d.path === 'confirmOverLimit')) {
            setConfirmLimit(true);
            return;
          }
          const placed = err.details.filter((d) => PLACED.test(d.path));
          setErrors(Object.fromEntries(placed.map((d) => [d.path.replace(/^payments\.\d+\.amount$/, 'payments'), d.message])));
          if (placed.length < err.details.length || err.details.length === 0) toast.error(err.message);
        },
      },
    );
  };

  const returnColumns: Column<IndexedReturn>[] = [
    {
      key: 'product',
      header: 'Sold',
      cell: (r) => (
        <span className="flex flex-col gap-1">
          <span className="font-semibold">{r.product.name}</span>
          <span className="text-xs text-muted-foreground">
            <span className="font-mono">{r.product.code}</span> · {short(r.sold)} sold, {short(r.returnable)} {r.product.unit.shortName} can come back
          </span>
        </span>
      ),
    },
    {
      key: 'qty',
      header: 'Coming back',
      align: 'right',
      className: 'w-28',
      cell: ({ i, ...r }) => {
        const error = errors[`returnLines.${String(i)}.qty`];
        return (
          <div className="flex flex-col gap-1">
            <Input
              aria-label={`Coming back, ${r.product.code} (${r.product.unit.shortName})`}
              inputMode="decimal"
              className="text-right tabular-nums"
              placeholder="0"
              aria-invalid={Boolean(error)}
              disabled={r.returnable === 0}
              value={r.qty}
              onChange={(e) => editReturn(i, { qty: e.target.value })}
            />
            {error ? <span className="text-xs text-danger">{error}</span> : null}
          </div>
        );
      },
    },
    {
      key: 'condition',
      header: 'Condition',
      className: 'w-40',
      cell: ({ i, ...r }) => (
        <div className="flex flex-col gap-2">
          <Select aria-label={`Condition, ${r.product.code}`} value={r.condition} options={CONDITION_OPTIONS} onValueChange={(v) => editReturn(i, { condition: v })} />
          {r.condition === 'FAULTY' ? (
            <Select aria-label={`What is wrong, ${r.product.code}`} value={r.damageType} options={DAMAGE_OPTIONS} onValueChange={(v) => editReturn(i, { damageType: v })} />
          ) : null}
        </div>
      ),
    },
    { key: 'value', header: 'Value', align: 'right', className: 'w-28', cell: (r) => <Money paisa={totals.returnValues[r.i] ?? 0} /> },
  ];

  const issueInput = (field: 'qty' | 'unitPrice', label: string) => (l: IssueRow, i: number) => {
    const error = errors[`issueLines.${String(i)}.${field}`];
    return (
      <div className="flex flex-col gap-1">
        <Input
          aria-label={`${label}, ${l.product.code}${field === 'qty' ? ` (${l.product.unit.shortName})` : ''}`}
          inputMode="decimal"
          className="text-right tabular-nums"
          aria-invalid={Boolean(error)}
          value={l[field]}
          onChange={(e) => editIssue(i, { [field]: e.target.value })}
        />
        {error ? <span className="text-xs text-danger">{error}</span> : null}
      </div>
    );
  };
  const issueColumns: LineColumn<IssueRow>[] = [
    {
      key: 'product',
      header: 'Product',
      render: (l) => (
        <span className="flex flex-col gap-1">
          <span className="font-semibold">{l.product.name}</span>
          <span className="text-xs text-muted-foreground">
            <span className="font-mono">{l.product.code}</span> · {l.stockQty} {l.product.unit.shortName} in stock
          </span>
        </span>
      ),
    },
    { key: 'qty', header: 'Quantity', align: 'right', className: 'w-28', render: issueInput('qty', 'Quantity') },
    { key: 'unitPrice', header: 'Price', align: 'right', className: 'w-28', render: issueInput('unitPrice', 'Price') },
    { key: 'amount', header: 'Amount', align: 'right', className: 'w-28', render: (_l, i) => <Money paisa={totals.issueAmounts[i] ?? 0} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      {header}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4" aria-label="Sale">
        <span className="flex flex-col">
          <span className="font-semibold">{sale.saleNo}</span>
          <span className="text-xs text-muted-foreground">
            {formatBizDate(sale.date)} · {buyerOf(sale)} · VAT {sale.vatRate}%
          </span>
        </span>
        <Button variant="ghost" size="sm" onClick={() => setSale(null)}>
          Another sale
        </Button>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <section className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">Coming back</h2>
            <DataTable columns={returnColumns} rows={returns.map((r, i) => ({ ...r, i }))} rowKey={(r) => r.saleItemId} empty={null} />
            {errors.returnLines ? (
              <p role="alert" className="text-sm text-danger">
                {errors.returnLines}
              </p>
            ) : null}
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">Given in exchange</h2>
            <Field
              label="Add a product"
              htmlFor={PRODUCT_SEARCH_ID}
              hint={`At the ${sale.priceTier === 'WHOLESALE' ? 'wholesale' : 'shop'} price. Leave empty for a plain return.`}
            >
              <ProductPicker id={PRODUCT_SEARCH_ID} tier={sale.priceTier} onPick={addProduct} />
            </Field>
            {issues.length ? (
              <LineItems
                columns={issueColumns}
                rows={[...issues]}
                rowKey={(l) => l.product.id}
                minRows={0}
                addLabel="Add product"
                onAdd={() => document.getElementById(PRODUCT_SEARCH_ID)?.focus()}
                onRemove={(i) => {
                  setIssues((cur) => cur.filter((_, j) => j !== i));
                  clear('issueLines', 'settlement');
                }}
              />
            ) : null}
          </section>
        </div>

        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4" aria-label="Difference">
            <dl className="flex flex-col gap-2 text-sm" aria-label="Totals">
              <Row label="Coming back">
                <Money paisa={totals.returnTotal} />
              </Row>
              <Row label="Given, before VAT">
                <Money paisa={totals.issueSubtotal} />
              </Row>
              <Row label={`VAT ${sale.vatRate}%`}>
                <Money paisa={totals.issueVat} />
              </Row>
              <Row label="Given, total">
                <Money paisa={totals.issueTotal} />
              </Row>
              <Row label={totals.difference > 0 ? 'Customer pays' : totals.difference < 0 ? 'Owed to customer' : 'Difference'} strong>
                <Money paisa={Math.abs(totals.difference)} />
              </Row>
            </dl>
            {errors.settlement ? (
              <p role="alert" className="text-sm text-danger">
                {errors.settlement}
              </p>
            ) : null}

            {totals.difference < 0 ? (
              <Field
                label="What they get"
                htmlFor="exchange-owed"
                hint={refund ? 'Admin approves before cash is paid out; until then it is held.' : 'Used on their next purchase, or refunded later.'}
              >
                <Select id="exchange-owed" aria-label="What they get" value={refund ? 'REFUND' : 'CREDIT'} options={OWED_OPTIONS} onValueChange={(v) => setRefund(v === 'REFUND')} />
              </Field>
            ) : null}
            {askCustomer ? (
              <div className="flex flex-col gap-3 border-t border-border pt-3">
                <p className="text-sm text-muted-foreground">A walk-in owed money is added as a customer.</p>
                <Field label="Customer name" htmlFor="exchange-cname" error={errors['newCustomer.name']}>
                  <Input id="exchange-cname" value={newCustomer.name} onChange={(e) => setNewCustomer((c) => ({ ...c, name: e.target.value }))} />
                </Field>
                <Field label="Phone" htmlFor="exchange-cphone" hint="An existing customer's phone uses that customer" error={errors['newCustomer.phone']}>
                  <Input id="exchange-cphone" inputMode="tel" value={newCustomer.phone} onChange={(e) => setNewCustomer((c) => ({ ...c, phone: e.target.value }))} />
                </Field>
              </div>
            ) : null}

            {settlement === 'CUSTOMER_PAYS' ? (
              <div className="flex flex-col gap-3 border-t border-border pt-3" aria-label="Payment">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold">Payment</h2>
                  <Button variant="ghost" size="sm" onClick={() => setPayments([newPayment('CASH', fromPaisa(totals.difference))])}>
                    Paid in full
                  </Button>
                </div>
                {payments.map((p, i) => (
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
                        disabled={payments.length === 1}
                        onClick={() => setPayments((cur) => cur.filter((_, j) => j !== i))}
                      >
                        <RiDeleteBinLine size={16} />
                      </Button>
                    </div>
                    {p.method !== 'CASH' ? (
                      <Input
                        aria-label={`Reference, payment ${String(i + 1)}`}
                        placeholder="Transaction or cheque no."
                        value={p.reference}
                        onChange={(e) => editPayment(i, { reference: e.target.value })}
                      />
                    ) : null}
                  </div>
                ))}
                {payments.length < 10 ? (
                  <Button variant="outline" size="sm" className="self-start" onClick={() => setPayments((cur) => [...cur, newPayment('BKASH')])}>
                    <RiAddLine size={18} />
                    Add method
                  </Button>
                ) : null}
                {errors.payments ? (
                  <p role="alert" className="text-sm text-danger">
                    {errors.payments}
                  </p>
                ) : null}
                <dl className="flex flex-col gap-2 text-sm" aria-label="Payment totals">
                  <Row label="Paid">
                    <Money paisa={totals.paid} />
                  </Row>
                  {totals.change > 0 ? (
                    <Row label="Change" strong>
                      <Money paisa={totals.change} />
                    </Row>
                  ) : (
                    <Row label={walkIn ? 'Due' : 'Due (on account)'}>
                      <Money paisa={totals.due} />
                    </Row>
                  )}
                </dl>
              </div>
            ) : null}

            <Field label="Reason" htmlFor="exchange-reason" hint="Optional">
              <Textarea id="exchange-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Button size="lg" disabled={create.isPending} onClick={() => save(false)}>
              <RiArrowGoBackLine size={18} />
              {create.isPending ? 'Saving…' : 'Save exchange'}
            </Button>
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmLimit}
        onOpenChange={setConfirmLimit}
        title="Go past the credit limit?"
        description={`${sale.customer?.name ?? 'This customer'} would owe more than their credit limit after this exchange.`}
        confirmLabel="Save exchange"
        pending={create.isPending}
        onConfirm={() => save(true)}
      />
    </div>
  );
}
