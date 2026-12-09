import { Router } from 'express';
import { authenticateAllowingPasswordChange } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { publicRoute } from '../../middlewares/route-markers';
import { validate } from '../../middlewares/validate';
import * as c from './auth.controller';

export const authRouter = Router();

authRouter.post('/login', publicRoute, validate(c.loginInput), c.login);
authRouter.post('/refresh', publicRoute, c.refresh);
authRouter.post('/logout', authenticateAllowingPasswordChange, authorize('self'), c.logout);
authRouter.get('/me', authenticateAllowingPasswordChange, authorize('self'), c.me);
authRouter.post(
  '/change-password',
  authenticateAllowingPasswordChange,
  authorize('self'),
  validate(c.changePasswordInput),
  c.changePassword,
);
