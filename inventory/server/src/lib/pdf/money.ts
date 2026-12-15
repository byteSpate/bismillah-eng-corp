import { fromPaisa } from '@shared/units';

/** Paisa → "1,23,456.00" (Indian grouping, no float). Negative as "-1,234.00". */
export function pdfMoney(paisa: number): string {
  const [whole = '0', frac = '00'] = fromPaisa(Math.abs(paisa)).split('.');
  const grouped = BigInt(whole).toLocaleString('en-IN');
  return `${paisa < 0 ? '-' : ''}${grouped}.${frac}`;
}
