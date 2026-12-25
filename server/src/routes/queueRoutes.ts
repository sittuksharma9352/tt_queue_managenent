import { Router, type RequestHandler } from 'express';
import type { AppConfig } from '../config/appConfig.js';
import { createQueueController } from '../controllers/queueController.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import type { EngineDeps } from '../services/engine/context.js';
import { joinSchema, switchRespondSchema, userIdSchema } from '../validators/gameSchemas.js';

export function createQueueRouter(config: AppConfig, deps: EngineDeps, authenticate: RequestHandler): Router {
  const router = Router();
  const ctrl = createQueueController(deps);
  const scanLimiter = createRateLimiter(config, { windowMs: 60_000, limit: 30 });

  const switchLimiter = createRateLimiter(config, { windowMs: 60_000, limit: 30 });

  router.use(authenticate);
  router.post('/join', scanLimiter, validateBody(joinSchema), ctrl.join);
  router.post('/quit', ctrl.quit);
  router.post('/check-in', ctrl.checkIn);
  router.post('/partner-switch', switchLimiter, validateBody(userIdSchema), ctrl.requestSwitch);
  router.post('/partner-switch/cancel', switchLimiter, ctrl.cancelSwitch);
  router.post('/partner-switch/respond', switchLimiter, validateBody(switchRespondSchema), ctrl.respondSwitch);
  router.post('/partner-switch/offer', switchLimiter, validateBody(switchRespondSchema), ctrl.answerOffer);
  router.get('/me', ctrl.me);
  router.get('/state', ctrl.state);
  return router;
}
