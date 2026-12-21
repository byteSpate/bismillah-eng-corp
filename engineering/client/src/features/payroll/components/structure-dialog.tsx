import { RiAddLine, RiDeleteBinLine } from '@remixicon/react';
import { useState } from 'react';
import { todayBizDate } from '@shared/dates';
import {
  COMPONENT_KINDS,
  salaryStructureInputSchema,
  type ComponentKind,
  type SalaryStructureView,
} from '@shared/schemas/payroll';
import { toPaisa } from '@shared/units';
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
  Money,
  Select,
  toast,
} from '@ui';
import { ApiError } from '../../../lib/http';
import { showError } from '../../../lib/errors';
import { useSaveStructure } from '../queries';

interface Row {
  key: number;
  kind: ComponentKind;
  name: string;
  amount: string;
}
const KIND_OPTIONS = COMPONENT_KINDS.map((k) => ({
  value: k,
  label: k === 'ALLOWANCE' ? 'Allowance' : 'Deduction',
}));
const paisaOf = (v: string): number => {
  try {
    return /^\d+(\.\d{1,2})?$/.test(v.trim()) ? toPaisa(v.trim()) : 0;
  } catch {
    return 0;
  }
};
let nextKey = 0;

/** A table cell of the lines grid: the input and, under it, its error. */
function Cell({
  error,
  className,
  children,
}: {
  error: string | undefined;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Payroll → Salaries → Set salary (FR-B6-02): basic plus any allowances and deductions. */
export function StructureDialog({ row, onClose }: { row: SalaryStructureView; onClose: () => void }) {
  const save = useSaveStructure();
  const s = row.structure;
  const [basic, setBasic] = useState(s?.basic ?? '');
  const [effectiveFrom, setEffectiveFrom] = useState(s?.effectiveFrom ?? todayBizDate());
  const [rows, setRows] = useState<Row[]>(() =>
    (s?.components ?? []).map((c) => ({ key: (nextKey += 1), ...c })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const allowances = rows.filter((r) => r.kind === 'ALLOWANCE').reduce((t, r) => t + paisaOf(r.amount), 0);
  const deductions = rows.filter((r) => r.kind === 'DEDUCTION').reduce((t, r) => t + paisaOf(r.amount), 0);
  const gross = paisaOf(basic) + allowances;
  const set = (key: number, patch: Partial<Row>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const submit = () => {
    const input = {
      basic,
      effectiveFrom,
      components: rows.map(({ kind, name, amount }) => ({ kind, name, amount })),
    };
    const parsed = salaryStructureInputSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    save.mutate(
      { employeeId: row.employee.id, input },
      {
        onSuccess: () => {
          toast.success(`Salary saved for ${row.employee.name}`);
          onClose();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.details.length)
            setErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
          showError(err);
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Salary for {row.employee.name}</DialogTitle>
        <DialogDescription>Monthly amounts. Only Admin ever sees this.</DialogDescription>
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Basic (monthly)" htmlFor="sal-basic" error={errors.basic}>
              <Input
                id="sal-basic"
                inputMode="decimal"
                className="text-right tabular-nums"
                value={basic}
                aria-invalid={Boolean(errors.basic)}
                onChange={(e) => setBasic(e.target.value)}
              />
            </Field>
            <Field label="Effective from" htmlFor="sal-from" error={errors.effectiveFrom}>
              <DatePicker id="sal-from" value={effectiveFrom} onValueChange={setEffectiveFrom} />
            </Field>
          </div>
          <div className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <div key={r.key} className="grid grid-cols-12 items-start gap-2">
                <Select
                  aria-label={`Line ${String(i + 1)} kind`}
                  className="col-span-3"
                  value={r.kind}
                  options={KIND_OPTIONS}
                  onValueChange={(kind) => set(r.key, { kind })}
                />
                <Cell error={errors[`components.${String(i)}.name`]} className="col-span-5">
                  <Input
                    id={`sal-name-${String(r.key)}`}
                    aria-label={`Line ${String(i + 1)} name`}
                    placeholder="e.g. House rent"
                    value={r.name}
                    onChange={(e) => set(r.key, { name: e.target.value })}
                  />
                </Cell>
                <Cell error={errors[`components.${String(i)}.amount`]} className="col-span-3">
                  <Input
                    id={`sal-amount-${String(r.key)}`}
                    aria-label={`Line ${String(i + 1)} amount`}
                    inputMode="decimal"
                    className="text-right tabular-nums"
                    value={r.amount}
                    onChange={(e) => set(r.key, { amount: e.target.value })}
                  />
                </Cell>
                <Button
                  variant="ghost"
                  size="icon"
                  className="col-span-1"
                  aria-label={`Remove line ${String(i + 1)}`}
                  onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
                >
                  <RiDeleteBinLine size={16} />
                </Button>
              </div>
            ))}
            {errors.components ? <p className="text-sm text-danger">{errors.components}</p> : null}
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setRows((list) => [
                    ...list,
                    { key: (nextKey += 1), kind: 'ALLOWANCE', name: '', amount: '' },
                  ])
                }
              >
                <RiAddLine size={16} /> Allowance
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setRows((list) => [
                    ...list,
                    { key: (nextKey += 1), kind: 'DEDUCTION', name: '', amount: '' },
                  ])
                }
              >
                <RiAddLine size={16} /> Deduction
              </Button>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Gross <Money paisa={gross} /> · after deductions <Money paisa={gross - deductions} />
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={save.isPending} onClick={submit}>
            {save.isPending ? 'Saving…' : 'Save salary'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
