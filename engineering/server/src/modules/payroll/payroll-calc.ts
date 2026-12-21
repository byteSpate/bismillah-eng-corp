/**
 * Payroll arithmetic (trd.md §5.3), pure and in paisa. Kept in the Engineering app: `@shared/calc`
 * is a copied file, and payroll exists only here.
 *   gross = basic + allowances; net = gross − deductions − absenceDeduction + adjustment;
 *   absenceDeduction = gross ÷ daysInMonth × (absent + unpaid leave days), when on.
 * A person employed part of the month gets every amount × employedDays ÷ daysInMonth.
 */
import type { ComponentDoc } from './payroll.model';

export const prorate = (paisa: number, employedDays: number, daysInMonth: number): number =>
  employedDays >= daysInMonth ? paisa : Math.round((paisa * employedDays) / daysInMonth);

export interface LineMoney {
  basic: number;
  allowancesTotal: number;
  deductionsTotal: number;
  gross: number;
  absenceDeduction: number;
  net: number;
  components: ComponentDoc[];
}

export function lineMoney(
  structure: { basic: number; components: readonly ComponentDoc[] },
  days: { employed: number; inMonth: number; absent: number; unpaidLeave: number },
  deductAbsence: boolean,
  adjustment: number,
): LineMoney {
  const components = structure.components.map((c) => ({
    ...c,
    amount: prorate(c.amount, days.employed, days.inMonth),
  }));
  const basic = prorate(structure.basic, days.employed, days.inMonth);
  const allowancesTotal = components.filter((c) => c.kind === 'ALLOWANCE').reduce((s, c) => s + c.amount, 0);
  const deductionsTotal = components.filter((c) => c.kind === 'DEDUCTION').reduce((s, c) => s + c.amount, 0);
  const gross = basic + allowancesTotal;
  const missed = days.absent + days.unpaidLeave;
  const absenceDeduction = deductAbsence && missed > 0 ? Math.round((gross * missed) / days.inMonth) : 0;
  return {
    basic,
    allowancesTotal,
    deductionsTotal,
    gross,
    absenceDeduction,
    net: gross - deductionsTotal - absenceDeduction + adjustment,
    components,
  };
}
