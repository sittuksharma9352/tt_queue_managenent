import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AppConfig } from '../config/appConfig.js';

const passThrough: RequestHandler = (_req, _res, next) => next();

export function createRateLimiter(config: AppConfig, opts: { windowMs: number; limit: number }): RequestHandler {
  if (!config.rateLimit.enabled) return passThrough;
  return rateLimit({
    windowMs: opts.windowMs,
    limit: opts.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please try again later.' } },
  });
}

/** Limits brute-force attempts on login / register / refresh. */
export function createAuthRateLimiter(config: AppConfig): RequestHandler {
  return createRateLimiter(config, { windowMs: config.rateLimit.authWindowMs, limit: config.rateLimit.authMax });
}
