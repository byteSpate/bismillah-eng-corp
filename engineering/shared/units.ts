/**
 * The only converters between API decimal strings and stored integers (ADR-0003).
 * Money: integer paisa ("1250.00" ↔ 125000). Qty: integer milli-units ("12.500" ↔ 12500).
 * Cost: paisa × 100, i.e. 4 decimals of taka ("41.2500" ↔ 412500).
 * Rate: percent × 100 ("15" or "7.5" percent ↔ 1500 / 750), for VAT and discount rates.
 * Copied file: Inventory holds the original.
 */
import { z } from 'zod';

const DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

function parseScaled(value: string, decimals: number, label: string): number {
  const match = DECIMAL.exec(value.trim());
  if (!match) throw new RangeError(`${label}: "${value}" is not a decimal number`);
  const [, sign, whole = '0', fraction = ''] = match;
  if (fraction.length > decimals) {
    throw new RangeError(`${label}: "${value}" has more than ${decimals} decimal places`);
  }
  const scaled = Number(whole + fraction.padEnd(decimals, '0'));
  if (!Number.isSafeInteger(scaled)) throw new RangeError(`${label}: "${value}" is too large`);
  return sign === '-' && scaled !== 0 ? -scaled : scaled;
}

function formatScaled(value: number, decimals: number, label: string): string {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${label}: ${value} is not an integer`);
  const negative = value < 0;
  const digits = String(Math.abs(value)).padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals);
  return `${negative ? '-' : ''}${whole}${decimals > 0 ? `.${fraction}` : ''}`;
}

export const MONEY_DECIMALS = 2;
export const QTY_DECIMALS = 3;
export const COST_DECIMALS = 4;
export const RATE_DECIMALS = 2;
export const QTY_SCALE = 1000;
export const COST_PER_PAISA = 100;

export function toPaisa(value: string): number {
  return parseScaled(value, MONEY_DECIMALS, 'money');
}
export function fromPaisa(paisa: number): string {
  return formatScaled(paisa, MONEY_DECIMALS, 'money');
}
export function toMilli(value: string): number {
  return parseScaled(value, QTY_DECIMALS, 'qty');
}
export function fromMilli(milli: number): string {
  return formatScaled(milli, QTY_DECIMALS, 'qty');
}
export function toCost(value: string): number {
  return parseScaled(value, COST_DECIMALS, 'cost');
}
export function fromCost(cost: number): string {
  return formatScaled(cost, COST_DECIMALS, 'cost');
}
export function toRate(percent: string): number {
  return parseScaled(percent, RATE_DECIMALS, 'rate');
}
/** 1500 → "15", 750 → "7.5" (trailing zeros dropped: rates are read, not summed). */
export function fromRate(rate: number): string {
  return formatScaled(rate, RATE_DECIMALS, 'rate').replace(/\.?0+$/, '');
}

/** Zod helpers: accept decimal strings, output stored integers. */
function decimalString(decimals: number, label: string, convert: (v: string) => number) {
  const pattern = new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`);
  return z
    .string()
    .trim()
    .regex(pattern, `Enter a ${label} with at most ${decimals} decimal places`)
    .transform((v, ctx) => {
      try {
        return convert(v);
      } catch {
        ctx.addIssue({ code: 'custom', message: `The ${label} is too large` });
        return z.NEVER;
      }
    });
}
export const moneySchema = decimalString(MONEY_DECIMALS, 'amount', toPaisa);
export const qtySchema = decimalString(QTY_DECIMALS, 'quantity', toMilli);
export const costSchema = decimalString(COST_DECIMALS, 'cost', toCost);
export const rateSchema = decimalString(RATE_DECIMALS, 'rate', toRate);
