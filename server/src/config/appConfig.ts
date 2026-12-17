import { createHash } from 'node:crypto';
import path from 'node:path';
import { getClientOrigins, type Env } from './env.js';

/**
 * Runtime configuration passed explicitly into the app (no hidden globals), so tests can
 * build an app with their own secrets and limits.
 */
export interface AppConfig {
  isProduction: boolean;
  clientOrigins: string[];
  jwt: {
    accessSecret: string;
    refreshSecret: string;
    accessTtl: string; // e.g. "15m"
    refreshTtlDays: number;
  };
  bcryptRounds: number;
  qrSecret: string;
  tableId: string;
  trustProxy: number;
  /** Absolute path of the built client to serve, or null (API only). */
  clientDir: string | null;
  cookie: {
    secure: boolean;
    sameSite: 'strict' | 'lax' | 'none';
  };
  rateLimit: {
    enabled: boolean;
    authWindowMs: number;
    authMax: number;
  };
}

export function buildAppConfig(env: Env): AppConfig {
  const isProduction = env.NODE_ENV === 'production';
  return {
    isProduction,
    clientOrigins: getClientOrigins(env),
    jwt: {
      accessSecret: env.JWT_ACCESS_SECRET,
      refreshSecret: env.JWT_REFRESH_SECRET,
      accessTtl: env.ACCESS_TOKEN_TTL,
      refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    },
    bcryptRounds: env.BCRYPT_ROUNDS,
    qrSecret: env.QR_SECRET ?? createHash('sha256').update(`qr:${env.JWT_ACCESS_SECRET}`).digest('hex'),
    tableId: env.TABLE_ID,
    trustProxy: env.TRUST_PROXY,
    clientDir: env.SERVE_CLIENT_DIR ? path.resolve(env.SERVE_CLIENT_DIR) : null,
    cookie: {
      secure: env.COOKIE_SECURE ?? isProduction,
      sameSite: env.COOKIE_SAME_SITE,
    },
    rateLimit: {
      enabled: env.RATE_LIMIT_ENABLED,
      authWindowMs: 15 * 60 * 1000,
      authMax: 20,
    },
  };
}
