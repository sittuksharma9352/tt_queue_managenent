import { Router, type RequestHandler } from 'express';
import { currentJoinQr } from '../controllers/publicController.js';
import { validateBody } from '../middleware/validate.js';
import { isController } from '../services/controllerService.js';
import type { EngineDeps } from '../services/engine/context.js';
import * as matchService from '../services/matchService.js';
import * as viewService from '../services/viewService.js';
import { HttpError } from '../utils/httpError.js';
import { declareSchema, objectId, versionSchema } from '../validators/gameSchemas.js';

/**
 * Result decisions for admins and the match controller. Nothing here can change the queue:
 * start the match on the table, confirm a reported result, reject it, or declare the winner. Also the join QR to show others.
 */
export function createControlRouter(deps: EngineDeps, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate, async (req, _res, next) => {
    if (req.user!.role === 'ADMIN' || (await isController(deps, req.user!.id))) return next();
    throw new HttpError(403, 'NOT_CONTROLLER', 'Only an admin or the match controller can do this.');
  });
  const id = (raw: unknown) => objectId.parse(raw);
  const state = () => viewService.getTableView(deps, { includeIds: true });

  /** The join QR, so the controller can let others scan it from their phone. */
  router.get('/qr', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await currentJoinQr(deps));
  });
  router.post('/matches/:id/start', validateBody(versionSchema), async (req, res) => {
    await matchService.adminStartMatch(deps, req.user!.id, id(req.params.id), req.body.version);
    res.json(await state());
  });
  router.post('/matches/:id/confirm-result', validateBody(versionSchema), async (req, res) => {
    await matchService.adminConfirmResult(deps, req.user!.id, id(req.params.id), req.body.version);
    res.json(await state());
  });
  router.post('/matches/:id/reject-result', validateBody(versionSchema), async (req, res) => {
    await matchService.adminRejectResult(deps, req.user!.id, id(req.params.id), req.body.version);
    res.json(await state());
  });
  router.post('/matches/:id/declare-winner', validateBody(declareSchema), async (req, res) => {
    await matchService.adminDeclareWinner(deps, req.user!.id, id(req.params.id), req.body);
    res.json(await state());
  });
  return router;
}
