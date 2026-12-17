import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import type { AppConfig } from './config/appConfig.js';
import type { EngineDeps } from './services/engine/context.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createApiRouter } from './routes/index.js';
import { serveClient } from './staticClient.js';

export function createApp(config: AppConfig, deps: EngineDeps): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy); // correct client IPs behind Render/Railway/Nginx for rate limiting
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // Same-origin app: scripts/styles from self; QR codes are data: images; Socket.IO uses ws(s) to self.
          'img-src': ["'self'", 'data:'],
          'connect-src': ["'self'", ...config.clientOrigins.map((o) => o.replace(/^http/, 'ws'))],
          'upgrade-insecure-requests': config.isProduction ? [] : null,
        },
      },
    }),
  );
  // The in-app QR scanner needs the camera; nothing else is allowed.
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
    next();
  });
  app.use(cors({ origin: config.clientOrigins, credentials: true }));
  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());

  app.use('/api', createApiRouter(config, deps));
  if (config.clientDir) serveClient(app, config.clientDir);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
