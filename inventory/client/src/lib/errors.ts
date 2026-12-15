import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { toast } from '@ui';
import { ApiError } from './http';

/**
 * Field errors go under their field; everything else is a toast (design-system.md §7).
 * `fields` lists the form's field names, so a server path we don't show still reaches the user.
 */
export function showError<T extends FieldValues>(
  error: unknown,
  form?: { setError: UseFormSetError<T>; fields: readonly Path<T>[] },
): void {
  if (!(error instanceof ApiError)) {
    toast.error('Something went wrong. Try again.');
    return;
  }
  let unplaced = error.details.length === 0;
  for (const detail of error.details) {
    const field = form?.fields.find((f) => f === detail.path);
    if (form && field) form.setError(field, { type: 'server', message: detail.message });
    else unplaced = true;
  }
  if (unplaced) toast.error(error.message);
}
