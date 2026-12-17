import { useState } from 'react';
import type { EmployeeView } from '@shared/schemas/employees';
import { Input, cn } from '@ui';
import { useDebounced } from '../../../lib/use-debounced';
import { useEmployees } from '../queries';

/** Find an active employee by name, phone or code and pick it (asset assign, an employee's manager). */
export function EmployeePicker({
  id,
  onPick,
  invalid,
  exclude,
}: {
  id: string;
  onPick: (e: EmployeeView) => void;
  invalid?: boolean;
  exclude?: string;
}) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 250);
  const list = useEmployees({ page: 1, limit: 8, q, workUnit: undefined, active: 'true' });
  const rows = q === '' ? [] : (list.data?.rows ?? []).filter((e) => e.id !== exclude);

  return (
    <div className="flex flex-col gap-2">
      <Input id={id} value={text} autoComplete="off" placeholder="Type a name, phone or code" aria-invalid={invalid} onChange={(e) => setText(e.target.value)} />
      {q !== '' ? (
        <ul aria-label="Matching employees" className="flex max-h-56 flex-col overflow-y-auto rounded-md border border-border">
          {rows.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className={cn('flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm outline-none', 'hover:bg-muted focus-visible:bg-muted')}
                onClick={() => {
                  onPick(e);
                  setText('');
                }}
              >
                <span className="flex flex-col">
                  <span className="font-semibold">{e.name}</span>
                  <span className="text-xs text-muted-foreground">{[e.code, e.phone].join(' · ')}</span>
                </span>
                <span className="text-xs text-muted-foreground">{e.designation}</span>
              </button>
            </li>
          ))}
          {!list.isPending && rows.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">No active employee matches</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
