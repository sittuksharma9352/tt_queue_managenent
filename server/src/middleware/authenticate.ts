import type { RequestHandler } from 'express';
import type { AppConfig } from '../config/appConfig.js';
import type { Role } from '../domain/types.js';
import { UserModel } from '../models/User.js';
import { verifyAccessToken } from '../services/tokenService.js';
import { HttpError } from '../utils/httpError.js';

/**
 * Verifies the Bearer access token and loads the user from the DB on every request, so a
 * suspended account or a role change takes effect immediately.
 */
export function createAuthenticate(config: AppConfig): RequestHandler {
  return async (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw HttpError.unauthorized();
    const payload = verifyAccessToken(header.slice(7).trim(), config);

    const user = await UserModel.findById(payload.sub).select('name role accountStatus').lean();
    if (!user) throw HttpError.unauthorized('Account no longer exists');
    if (user.accountStatus !== 'ACTIVE') throw HttpError.forbidden('Your account is suspended');

    req.user = { id: String(user._id), role: user.role, name: user.name };
    next();
  };
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) throw HttpError.unauthorized();
    if (!roles.includes(req.user.role)) throw HttpError.forbidden();
    next();
  };
}
