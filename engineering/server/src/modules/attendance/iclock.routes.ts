import { Router } from 'express';
import { publicRoute } from '../../middlewares/route-markers';

/**
 * Attendance machine push (ZKTeco ADMS, trd.md §5.8, prd.md FR-B4-02): reserved now, built later.
 * The device speaks plain text, not the JSON envelope, and has no login, so these routes are public
 * and answer 501 until the integration lands.
 */
export const iclockRouter = Router();

const notYet = publicRoute;
for (const path of ['/cdata', '/getrequest']) {
  iclockRouter.all(path, notYet, (_req, res) => {
    res.status(501).type('text/plain').send('Attendance machine integration is not built yet.');
  });
}
