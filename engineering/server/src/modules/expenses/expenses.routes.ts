import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './expenses.controller';

/** Engineering expenses (trd.md §6.4): `expenses.manage` (Admin only), void `records.void`. */
export const expenseCategoriesRouter = Router();
expenseCategoriesRouter.get(
  '/',
  authenticate,
  authorize('expenses.manage'),
  validate(c.noInput),
  c.listCategories,
);
expenseCategoriesRouter.post(
  '/',
  authenticate,
  authorize('expenses.manage'),
  validate(c.createCategoryInput),
  c.createCategory,
);
expenseCategoriesRouter.patch(
  '/:id',
  authenticate,
  authorize('expenses.manage'),
  validate(c.updateCategoryInput),
  c.updateCategory,
);

export const expensesRouter = Router();
expensesRouter.get('/', authenticate, authorize('expenses.manage'), validate(c.listInput), c.list);
expensesRouter.get('/:id', authenticate, authorize('expenses.manage'), validate(c.getInput), c.get);
expensesRouter.post(
  '/',
  authenticate,
  authorize('expenses.manage'),
  validate(c.createInput),
  idempotency,
  c.create,
);
expensesRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
