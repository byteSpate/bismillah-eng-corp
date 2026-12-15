import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { PriceTier } from '@shared/enums';
import type { ProductLookupRow } from '@shared/schemas/catalog';
import { Input, cn } from '@ui';
import { useDebounced } from '../../../lib/use-debounced';
import { showError } from '../../../lib/errors';
import { catalogApi } from '../api';
import { catalogKeys, useProductLookup } from '../queries';

export interface PickedProduct {
  id: string;
  code: string;
  name: string;
  unit: { shortName: string; allowDecimals: boolean };
  /** Saleable stock when picked (decimal string). */
  stockQty?: string;
  /** The `tier` price when picked (decimal string). */
  price?: string;
}

const picked = (p: ProductLookupRow): PickedProduct => ({ id: p.id, code: p.code, name: p.name, unit: p.unit, stockQty: p.stockQty, price: p.price });

/** Find an active product by code or name and pick it. Shows up to the lookup's own limit. */
export function ProductPicker({
  id,
  onPick,
  invalid,
  tier = 'SHOP',
  autoFocus,
}: {
  id: string;
  onPick: (product: PickedProduct) => void;
  invalid?: boolean;
  tier?: PriceTier;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 250);
  const lookup = useProductLookup(q, tier);
  const queryClient = useQueryClient();
  const rows: ProductLookupRow[] = q === '' ? [] : (lookup.data ?? []);

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        value={text}
        autoComplete="off"
        placeholder="Type a code or name"
        aria-invalid={invalid}
        autoFocus={autoFocus}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter takes the first match (an exact code comes first), so a barcode scan adds the product.
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const typed = text.trim();
          if (!typed) return;
          queryClient
            .query({ queryKey: catalogKeys.lookup(typed, tier), queryFn: () => catalogApi.lookup(typed, tier) })
            .then((found) => {
              const first = found[0];
              if (first) {
                onPick(picked(first));
                setText('');
              }
            })
            .catch((err: unknown) => showError(err));
        }}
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
                onClick={() => {
                  onPick(picked(p));
                  setText('');
                }}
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
