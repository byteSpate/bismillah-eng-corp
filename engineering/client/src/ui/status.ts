import type { BadgeTone } from './components/badge';

/**
 * One map from status code to color and label, for both apps (design-system.md §5).
 * Color means state: success/warning/danger/info only here, in alerts and negative amounts.
 */
export const STATUS: Record<string, { tone: BadgeTone; label: string }> = {
  // success
  PAID: { tone: 'success', label: 'Paid' },
  APPROVED: { tone: 'success', label: 'Approved' },
  PRESENT: { tone: 'success', label: 'Present' },
  RECEIVED: { tone: 'success', label: 'Received' },
  DELIVERED: { tone: 'success', label: 'Delivered' },
  IN_STORE: { tone: 'success', label: 'In store' },
  ACTIVE: { tone: 'success', label: 'Active' },
  RESTORED: { tone: 'success', label: 'Restored' },
  SETTLED: { tone: 'success', label: 'Settled' },
  // warning
  PARTIAL: { tone: 'warning', label: 'Partial' },
  PENDING: { tone: 'warning', label: 'Pending' },
  LATE: { tone: 'warning', label: 'Late' },
  PARTLY_DELIVERED: { tone: 'warning', label: 'Partly delivered' },
  REQUESTED: { tone: 'warning', label: 'Requested' },
  IN_REPAIR: { tone: 'warning', label: 'In repair' },
  LOW_STOCK: { tone: 'warning', label: 'Low stock' },
  LOCKED: { tone: 'warning', label: 'Locked' },
  HELD: { tone: 'warning', label: 'Held' },
  PARTLY_SETTLED: { tone: 'warning', label: 'Partly settled' },
  // danger
  DUE: { tone: 'danger', label: 'Due' },
  REJECTED: { tone: 'danger', label: 'Rejected' },
  ABSENT: { tone: 'danger', label: 'Absent' },
  LOST: { tone: 'danger', label: 'Lost' },
  OUT_OF_STOCK: { tone: 'danger', label: 'Out of stock' },
  WRITTEN_OFF: { tone: 'danger', label: 'Written off' },
  // info
  ON_LEAVE: { tone: 'info', label: 'On leave' },
  INVOICED: { tone: 'info', label: 'Invoiced' },
  ISSUED: { tone: 'info', label: 'Issued' },
  IN_USE: { tone: 'info', label: 'In use' },
  RETURNED_TO_SUPPLIER: { tone: 'info', label: 'Returned to supplier' },
  SENT: { tone: 'info', label: 'Sent' },
  // neutral
  DRAFT: { tone: 'neutral', label: 'Draft' },
  HOLIDAY: { tone: 'neutral', label: 'Holiday' },
  WEEKEND: { tone: 'neutral', label: 'Weekend' },
  SOLD: { tone: 'neutral', label: 'Sold' },
  VOIDED: { tone: 'neutral', label: 'Voided' },
  DISABLED: { tone: 'neutral', label: 'Disabled' },
  INACTIVE: { tone: 'neutral', label: 'Inactive' },
};

/** Unknown codes still render as neutral text, "SOME_CODE" → "Some code". */
export function statusOf(code: string): { tone: BadgeTone; label: string } {
  const known = STATUS[code];
  if (known) return known;
  const words = code.toLowerCase().replaceAll('_', ' ');
  return { tone: 'neutral', label: words.charAt(0).toUpperCase() + words.slice(1) };
}
