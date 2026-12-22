import { Router } from 'express';
import type { AppConfig } from '../config/appConfig.js';
import { createAuthController } from '../controllers/authController.js';
import { createAuthenticate } from '../middleware/authenticate.js';
import { createAuthRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { loginSchema, registerSchema, resetPasswordSchema } from '../validators/authSchemas.js';

export function createAuthRouter(config: AppConfig): Router {
  const router = Router();
  const ctrl = createAuthController(config);
  const authenticate = createAuthenticate(config);
  const limiter = createAuthRateLimiter(config);

  router.post('/register', limiter, validateBody(registerSchema), ctrl.register);
  router.post('/login', limiter, validateBody(loginSchema), ctrl.login);
  router.post('/reset-password', limiter, validateBody(resetPasswordSchema), ctrl.resetPassword);
  router.post('/refresh', limiter, ctrl.refresh);
  router.post('/logout', ctrl.logout);
  router.post('/logout-all', authenticate, ctrl.logoutAll);
  router.get('/me', authenticate, ctrl.me);

  return router;
}
