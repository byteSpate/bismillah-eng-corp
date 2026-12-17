import { useState } from 'react';
import { Input, cn } from '@ui';
import { useDebounced } from '../../../lib/use-debounced';
import { useCustomerOrders } from '../queries';

export interface PickedJob {
  id: string;
  orderNo: string;
  title: string;
}

/** Find a job (PO received or direct) by its number or title and pick it, to link a cost to it. */
export function JobPicker({ id, onPick, invalid }: { id: string; onPick: (job: PickedJob) => void; invalid?: boolean }) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 250);
  const list = useCustomerOrders({ page: 1, limit: 8, q });
  const rows = q === '' ? [] : (list.data?.rows ?? []).filter((o) => o.status === 'ACTIVE');

  return (
    <div className="flex flex-col gap-2">
      <Input id={id} value={text} autoComplete="off" placeholder="Type a job number or title" aria-invalid={invalid} onChange={(e) => setText(e.target.value)} />
      {q !== '' ? (
        <ul aria-label="Matching jobs" className="flex max-h-56 flex-col overflow-y-auto rounded-md border border-border">
          {rows.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className={cn('flex w-full flex-col px-3 py-2 text-left text-sm outline-none', 'hover:bg-muted focus-visible:bg-muted')}
                onClick={() => {
                  onPick({ id: o.id, orderNo: o.orderNo, title: o.title });
                  setText('');
                }}
              >
                <span className="font-semibold">{o.title}</span>
                <span className="text-xs text-muted-foreground">{`${o.orderNo} · ${o.customer.name}`}</span>
              </button>
            </li>
          ))}
          {!list.isPending && rows.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">No job matches</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
