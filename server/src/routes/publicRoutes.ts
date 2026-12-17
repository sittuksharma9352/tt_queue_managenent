import { Router } from 'express';
import type { AppConfig } from '../config/appConfig.js';
import { createPublicController } from '../controllers/publicController.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import type { EngineDeps } from '../services/engine/context.js';

export function createPublicRouter(config: AppConfig, deps: EngineDeps): Router {
  const router = Router();
  const ctrl = createPublicController(deps);
  const limiter = createRateLimiter(config, { windowMs: 60_000, limit: 120 });
  router.get('/state', limiter, ctrl.state);
  router.get('/qr', limiter, ctrl.qr);
  return router;
}
