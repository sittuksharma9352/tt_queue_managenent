import { Router, type RequestHandler } from 'express';
import { createAdminController } from '../controllers/adminController.js';
import { requireRole } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';
import type { EngineDeps } from '../services/engine/context.js';
import {
  cancelSchema,
  controllerSchema,
  declareSchema,
  reassignSchema,
  replaceSchema,
  settingsUpdateSchema,
  updatePlayerSchema,
  userIdSchema,
  versionSchema,
} from '../validators/gameSchemas.js';

export function createAdminRouter(deps: EngineDeps, authenticate: RequestHandler, displayBaseUrl: string): Router {
  const router = Router();
  const ctrl = createAdminController(deps, displayBaseUrl);
  router.use(authenticate, requireRole('ADMIN'));

  router.get('/ping', (req, res) => {
    res.json({ ok: true, admin: req.user!.name });
  });

  router.post('/matches/:id/start', validateBody(versionSchema), ctrl.startMatch);
  router.post('/matches/:id/declare-winner', validateBody(declareSchema), ctrl.declareWinner);
  router.post('/matches/:id/confirm-result', validateBody(versionSchema), ctrl.confirmResult);
  router.post('/matches/:id/reject-result', validateBody(versionSchema), ctrl.rejectResult);
  router.post('/matches/:id/cancel', validateBody(cancelSchema), ctrl.cancelMatch);
  router.post('/matches/:id/forfeit', validateBody(versionSchema), ctrl.forfeit);
  router.post('/matches/:id/replace-player', validateBody(replaceSchema), ctrl.replacePlayer);

  router.post('/queue/add', validateBody(userIdSchema), ctrl.addToQueue);
  router.post('/queue/remove', validateBody(userIdSchema), ctrl.removeFromQueue);
  router.post('/queue/reassign', validateBody(reassignSchema), ctrl.reassign);
  router.post('/session/close', ctrl.closeSession);
  router.post('/controller', validateBody(controllerSchema), ctrl.setController);

  router.get('/settings', ctrl.getSettings);
  router.patch('/settings', validateBody(settingsUpdateSchema), ctrl.updateSettings);

  router.get('/qr', ctrl.getQr);
  router.post('/qr/rotate-static', ctrl.rotateStaticQr);
  router.post('/display-key/rotate', ctrl.rotateDisplayKey);

  router.get('/players', ctrl.listPlayers);
  router.post('/players/:id/reset-link', ctrl.passwordResetLink);
  router.patch('/players/:id', validateBody(updatePlayerSchema), ctrl.updatePlayer);
  router.get('/activity-logs', ctrl.activityLogs);
  router.get('/analytics', ctrl.analytics);
  return router;
}
