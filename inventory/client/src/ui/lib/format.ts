import { fromMilli } from '@shared/units';

/** South Asian grouping: 1,23,45,678. `digits` holds only 0-9. */
function groupLakh(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+$)/g, ',')},${last3}`;
}

/** 12345650 paisa → "৳ 1,23,456.50"; negatives get parentheses: "(৳ 1,23,456.50)". */
export function formatMoney(paisa: number, { symbol = true }: { symbol?: boolean } = {}): string {
  if (!Number.isSafeInteger(paisa)) throw new RangeError('formatMoney expects integer paisa');
  const abs = Math.abs(paisa);
  const taka = groupLakh(String(Math.floor(abs / 100)));
  const rest = String(abs % 100).padStart(2, '0');
  const text = `${symbol ? '৳ ' : ''}${taka}.${rest}`;
  return paisa < 0 ? `(${text})` : text;
}

/** 12500 milli-units → "12.5"; trailing zeros dropped, grouping kept. */
export function formatQty(milli: number): string {
  if (!Number.isSafeInteger(milli)) throw new RangeError('formatQty expects integer milli-units');
  const [whole = '0', frac = ''] = fromMilli(milli).replace('-', '').split('.');
  const trimmed = frac.replace(/0+$/, '');
  const text = `${groupLakh(whole)}${trimmed ? `.${trimmed}` : ''}`;
  return milli < 0 ? `-${text}` : text;
}

