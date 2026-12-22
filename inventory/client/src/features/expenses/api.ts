import { z } from 'zod';
import type { DocStatus, PaymentMethod } from '@shared/enums';
import {
  categoryViewSchema,
  expenseViewSchema,
  type CategoryView,
  type ExpenseFormInput,
  type ExpenseView,
} from '@shared/schemas/expenses';
import { api, type ListMeta } from '../../lib/http';

export interface ExpenseListParams {
  page: number;
  limit: number;
  q: string;
  categoryId: string | undefined;
  method: PaymentMethod | undefined;
  status: DocStatus | undefined;
  from: string | undefined;
  to: string | undefined;
}

/** Inventory expenses (trd.md §6.4 `/expenses`, `/expense-categories`). Admin and Manager; void Admin only. */
export const expensesApi = {
  categories: (): Promise<CategoryView[]> => api.get('/expense-categories', z.array(categoryViewSchema)),
  addCategory: (name: string): Promise<CategoryView> =>
    api.send('POST', '/expense-categories', categoryViewSchema, { name }),
  updateCategory: (id: string, patch: { name?: string; isActive?: boolean }): Promise<CategoryView> =>
    api.send('PATCH', `/expense-categories/${id}`, categoryViewSchema, patch),
  list: (p: ExpenseListParams): Promise<{ rows: ExpenseView[]; meta: ListMeta }> =>
    api.list('/expenses', expenseViewSchema, { ...p }),
  record: (input: ExpenseFormInput, key: string): Promise<ExpenseView> =>
    api.send('POST', '/expenses', expenseViewSchema, input, key),
  void: (id: string, reason: string): Promise<ExpenseView> =>
    api.send('POST', `/expenses/${id}/void`, expenseViewSchema, { reason }),
};
