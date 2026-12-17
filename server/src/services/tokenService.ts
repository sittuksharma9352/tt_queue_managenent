import jwt, { type SignOptions } from 'jsonwebtoken';
import type { AppConfig } from '../config/appConfig.js';
import { ROLES, type Role } from '../domain/types.js';
import { HttpError } from '../utils/httpError.js';

export const REFRESH_COOKIE_NAME = 'tt_refresh';
export const REFRESH_COOKIE_PATH = '/api/auth';
const ISSUER = 'tt-arena';

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  typ: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  ver: number; // must equal user.tokenVersion
  typ: 'refresh';
}

export function signAccessToken(userId: string, role: Role, config: AppConfig): string {
  const payload: AccessTokenPayload = { sub: userId, role, typ: 'access' };
  return jwt.sign(payload, config.jwt.accessSecret, {
    expiresIn: config.jwt.accessTtl as SignOptions['expiresIn'],
    issuer: ISSUER,
    algorithm: 'HS256',
  });
}

export function signRefreshToken(userId: string, tokenVersion: number, config: AppConfig): string {
  const payload: RefreshTokenPayload = { sub: userId, ver: tokenVersion, typ: 'refresh' };
  return jwt.sign(payload, config.jwt.refreshSecret, {
    expiresIn: `${config.jwt.refreshTtlDays}d`,
    issuer: ISSUER,
    algorithm: 'HS256',
  });
}

function verify(token: string, secret: string): jwt.JwtPayload {
  try {
    const decoded = jwt.verify(token, secret, { issuer: ISSUER, algorithms: ['HS256'] });
    if (typeof decoded === 'string') throw new Error('unexpected payload');
    return decoded;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) throw new HttpError(401, 'TOKEN_EXPIRED', 'Session expired');
    throw new HttpError(401, 'INVALID_TOKEN', 'Invalid authentication token');
  }
}

export function verifyAccessToken(token: string, config: AppConfig): AccessTokenPayload {
  const p = verify(token, config.jwt.accessSecret);
  if (p.typ !== 'access' || typeof p.sub !== 'string' || !ROLES.includes(p.role)) {
    throw new HttpError(401, 'INVALID_TOKEN', 'Invalid authentication token');
  }
  return { sub: p.sub, role: p.role as Role, typ: 'access' };
}

export function verifyRefreshToken(token: string, config: AppConfig): RefreshTokenPayload {
  const p = verify(token, config.jwt.refreshSecret);
  if (p.typ !== 'refresh' || typeof p.sub !== 'string' || typeof p.ver !== 'number') {
    throw new HttpError(401, 'INVALID_TOKEN', 'Invalid refresh token');
  }
  return { sub: p.sub, ver: p.ver, typ: 'refresh' };
}
