import { useState } from 'react';
import { Input, cn } from '@ui';
import { useDebounced } from '../../../lib/use-debounced';
import { useSuppliers } from '../queries';

export interface PickedSupplier {
  id: string;
  code: string;
  name: string;
}

/** Find an active supplier by name, phone or code and pick it (purchases; later, payments out). */
export function SupplierPicker({ id, onPick, invalid }: { id: string; onPick: (s: PickedSupplier) => void; invalid?: boolean }) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 250);
  const list = useSuppliers({ page: 1, limit: 8, q, active: 'true' });
  const rows = q === '' ? [] : (list.data?.rows ?? []);

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        value={text}
        autoComplete="off"
        placeholder="Type a name, phone or code"
        aria-invalid={invalid}
        onChange={(e) => setText(e.target.value)}
      />
      {q !== '' ? (
        <ul aria-label="Matching suppliers" className="flex max-h-56 flex-col overflow-y-auto rounded-md border border-border">
          {rows.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className={cn('flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm outline-none', 'hover:bg-muted focus-visible:bg-muted')}
                onClick={() => onPick({ id: s.id, code: s.code, name: s.name })}
              >
                <span className="font-semibold">{s.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{s.code}</span>
              </button>
            </li>
          ))}
          {!list.isPending && rows.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">No active supplier matches</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
