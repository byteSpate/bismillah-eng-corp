import { useState } from 'react';
import { CUSTOMER_TYPE_LABELS } from '@shared/enums';
import type { CustomerView } from '@shared/schemas/parties';
import { Input, cn } from '@ui';
import { useDebounced } from '../../../lib/use-debounced';
import { useCustomers } from '../queries';

/** Find an active customer by name, phone or code and pick it (PO received; later, payments in). */
export function CustomerPicker({ id, onPick, invalid }: { id: string; onPick: (c: CustomerView) => void; invalid?: boolean }) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 250);
  const list = useCustomers({ page: 1, limit: 8, q, type: undefined, active: 'true' });
  const rows = q === '' ? [] : (list.data?.rows ?? []);

  return (
    <div className="flex flex-col gap-2">
      <Input id={id} value={text} autoComplete="off" placeholder="Type a name, phone or code" aria-invalid={invalid} onChange={(e) => setText(e.target.value)} />
      {q !== '' ? (
        <ul aria-label="Matching customers" className="flex max-h-56 flex-col overflow-y-auto rounded-md border border-border">
          {rows.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={cn('flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm outline-none', 'hover:bg-muted focus-visible:bg-muted')}
                onClick={() => {
                  onPick(c);
                  setText('');
                }}
              >
                <span className="flex flex-col">
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-xs text-muted-foreground">{[c.code, c.phone].filter((v) => v).join(' · ')}</span>
                </span>
                <span className="text-xs text-muted-foreground">{CUSTOMER_TYPE_LABELS[c.type]}</span>
              </button>
            </li>
          ))}
          {!list.isPending && rows.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">No active customer matches</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
