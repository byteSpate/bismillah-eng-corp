import { useState } from 'react';
import type { SupplierView } from '@shared/schemas/parties';
import { Input, cn } from '@ui';
import { useDebounced } from '../../../lib/use-debounced';
import { useSuppliers } from '../queries';

/** Find an active supplier or subcontractor by name, phone or code and pick it (PO issued, bills). */
export function SupplierPicker({ id, onPick, invalid }: { id: string; onPick: (s: SupplierView) => void; invalid?: boolean }) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 250);
  const list = useSuppliers({ page: 1, limit: 8, q, active: 'true', subcontractor: undefined });
  const rows = q === '' ? [] : (list.data?.rows ?? []);

  return (
    <div className="flex flex-col gap-2">
      <Input id={id} value={text} autoComplete="off" placeholder="Type a name, phone or code" aria-invalid={invalid} onChange={(e) => setText(e.target.value)} />
      {q !== '' ? (
        <ul aria-label="Matching suppliers" className="flex max-h-56 flex-col overflow-y-auto rounded-md border border-border">
          {rows.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className={cn('flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm outline-none', 'hover:bg-muted focus-visible:bg-muted')}
                onClick={() => {
                  onPick(s);
                  setText('');
                }}
              >
                <span className="flex flex-col">
                  <span className="font-semibold">{s.name}</span>
                  <span className="text-xs text-muted-foreground">{[s.code, s.phone].filter((v) => v).join(' · ')}</span>
                </span>
                <span className="text-xs text-muted-foreground">{s.isSubcontractor ? 'Subcontractor' : 'Supplier'}</span>
              </button>
            </li>
          ))}
          {!list.isPending && rows.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">No active supplier matches</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
