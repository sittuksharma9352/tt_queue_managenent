import { Router } from 'express';
import mongoose from 'mongoose';
import type { AppConfig } from '../config/appConfig.js';
import { createAuthenticate } from '../middleware/authenticate.js';
import type { EngineDeps } from '../services/engine/context.js';
import { createAdminRouter } from './adminRoutes.js';
import { createAuthRouter } from './authRoutes.js';
import { createControlRouter } from './controlRoutes.js';
import { createMatchRouter, createPlayerRouter } from './matchRoutes.js';
import { createPublicRouter } from './publicRoutes.js';
import { createQueueRouter } from './queueRoutes.js';

export function createApiRouter(config: AppConfig, deps: EngineDeps): Router {
  const router = Router();
  const authenticate = createAuthenticate(config);
  const displayBaseUrl = `${config.clientOrigins[0] ?? 'http://localhost:5173'}/display`;

  // 503 when the database is unreachable, so the platform health check restarts / reroutes.
  router.get('/health', (_req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({
      status: connected ? 'ok' : 'degraded',
      database: connected ? 'connected' : 'disconnected',
      time: new Date().toISOString(),
    });
  });

  router.use('/auth', createAuthRouter(config));
  router.use('/queue', createQueueRouter(config, deps, authenticate));
  router.use('/matches', createMatchRouter(deps, authenticate));
  router.use('/players', createPlayerRouter(deps, authenticate));
  router.use('/admin', createAdminRouter(deps, authenticate, displayBaseUrl));
  router.use('/control', createControlRouter(deps, authenticate));
  router.use('/public', createPublicRouter(config, deps));
  return router;
}
