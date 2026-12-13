import { useState } from 'react';
import type { ProductLookupRow } from '@shared/schemas/catalog';
import { Input, cn } from '@ui';
import { useDebounced } from '../../../lib/use-debounced';
import { useProductLookup } from '../queries';

export interface PickedProduct {
  id: string;
  code: string;
  name: string;
  unit: { shortName: string; allowDecimals: boolean };
  /** Saleable stock when picked (decimal string). */
  stockQty?: string;
}

/** Find an active product by code or name and pick it. Shows up to the lookup's own limit. */
export function ProductPicker({
  id,
  onPick,
  invalid,
}: {
  id: string;
  onPick: (product: PickedProduct) => void;
  invalid?: boolean;
}) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 250);
  const lookup = useProductLookup(q);
  const rows: ProductLookupRow[] = q === '' ? [] : (lookup.data ?? []);

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        value={text}
        autoComplete="off"
        placeholder="Type a code or name"
        aria-invalid={invalid}
        onChange={(e) => setText(e.target.value)}
      />
      {q !== '' ? (
        <ul aria-label="Matching products" className="flex max-h-56 flex-col overflow-y-auto rounded-md border border-border">
          {rows.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className={cn(
                  'flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm outline-none',
                  'hover:bg-muted focus-visible:bg-muted',
                )}
                onClick={() => onPick({ id: p.id, code: p.code, name: p.name, unit: p.unit, stockQty: p.stockQty })}
              >
                <span className="flex flex-col">
                  <span className="font-semibold">{p.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{p.code}</span>
                </span>
                <span className="text-xs text-muted-foreground">{p.unit.shortName}</span>
              </button>
            </li>
          ))}
          {!lookup.isPending && rows.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">No active product matches</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
