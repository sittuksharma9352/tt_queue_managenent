import { Router, type RequestHandler } from 'express';
import { createMatchController } from '../controllers/matchController.js';
import { validateBody } from '../middleware/validate.js';
import type { EngineDeps } from '../services/engine/context.js';
import { reportSchema } from '../validators/gameSchemas.js';

export function createMatchRouter(deps: EngineDeps, authenticate: RequestHandler): Router {
  const router = Router();
  const ctrl = createMatchController(deps);
  router.use(authenticate);
  router.get('/history', ctrl.history);
  router.post('/:id/report', validateBody(reportSchema), ctrl.report);
  router.post('/:id/confirm', ctrl.confirm);
  router.post('/:id/reject', ctrl.reject);
  return router;
}

export function createPlayerRouter(deps: EngineDeps, authenticate: RequestHandler): Router {
  const router = Router();
  const ctrl = createMatchController(deps);
  router.use(authenticate);
  router.get('/leaderboard', ctrl.leaderboard);
  router.get('/:id', ctrl.profile); // "me" or a player id
  return router;
}
