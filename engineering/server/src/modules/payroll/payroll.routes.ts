import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './payroll.controller';

/**
 * Payroll (trd.md §6.4 Payroll, FR-B6-01): Admin only. Every route needs `payroll.manage`, which no
 * other role holds, so Manager and Employee get 403 everywhere here.
 */
const P = 'payroll.manage';

export const salaryStructuresRouter = Router();
salaryStructuresRouter.get('/', authenticate, authorize(P), validate(c.noInput), c.listStructures);
salaryStructuresRouter.get(
  '/:employeeId',
  authenticate,
  authorize(P),
  validate(c.employeeInput),
  c.getStructure,
);
salaryStructuresRouter.put(
  '/:employeeId',
  authenticate,
  authorize(P),
  validate(c.putStructureInput),
  c.putStructure,
);

export const payrollRunsRouter = Router();
payrollRunsRouter.get('/', authenticate, authorize(P), validate(c.noInput), c.listRuns);
payrollRunsRouter.post('/', authenticate, authorize(P), validate(c.openInput), c.openRun);
payrollRunsRouter.get('/:id', authenticate, authorize(P), validate(c.runInput), c.getRun);
payrollRunsRouter.patch(
  '/:id/lines/:employeeId',
  authenticate,
  authorize(P),
  validate(c.adjustInput),
  c.adjustLine,
);
payrollRunsRouter.post('/:id/regenerate', authenticate, authorize(P), validate(c.runInput), c.regenerate);
payrollRunsRouter.post('/:id/approve', authenticate, authorize(P), validate(c.runInput), c.approve);
payrollRunsRouter.post('/:id/mark-paid', authenticate, authorize(P), validate(c.markPaidInput), c.markPaid);
payrollRunsRouter.get('/:id/pay-sheet.pdf', authenticate, authorize(P), validate(c.runInput), c.paySheet);
payrollRunsRouter.get('/:id/payslips.pdf', authenticate, authorize(P), validate(c.runInput), c.payslips);
payrollRunsRouter.get('/:id/export.xlsx', authenticate, authorize(P), validate(c.runInput), c.exportXlsx);
