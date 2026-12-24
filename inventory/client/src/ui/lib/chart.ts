/** Round axis steps (1, 2, 2.5 or 5 × 10ⁿ taka) from 0 to at or just above `max` paisa, at most five. */
export function axisTicks(max: number): number[] {
  const taka = Math.max(max / 100, 1);
  const rough = taka / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  return Array.from({ length: Math.ceil(taka / step) + 1 }, (_, i) => Math.round(i * step * 100));
}

/** Paisa on an axis, short, in the South Asian steps: 500, 50K, 2.5L (lakh), 1.2Cr (crore). */
export function shortTaka(paisa: number): string {
  const taka = paisa / 100;
  const [size, unit] =
    taka >= 1e7 ? [1e7, 'Cr'] : taka >= 1e5 ? [1e5, 'L'] : taka >= 1e3 ? [1e3, 'K'] : [1, ''];
  return `${String(Math.round((taka / size) * 100) / 100)}${unit}`;
}
