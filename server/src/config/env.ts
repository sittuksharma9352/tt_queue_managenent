import 'dotenv/config';
import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  MONGODB_DB_NAME: z.string().min(1).default('tt_arena'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),

  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
  // "strict" works when client and API share a site (e.g. localhost:5173 → localhost:5000).
  // Use "none" (HTTPS only) when the client is on a different domain than the API.
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  COOKIE_SECURE: booleanString.optional(),
  RATE_LIMIT_ENABLED: booleanString.default(true),
  // Signs QR tokens. Defaults to a value derived from JWT_ACCESS_SECRET.
  QR_SECRET: z.string().min(32).optional(),
  TABLE_ID: z.string().trim().min(1).max(40).default('main'),
  // Folder with the built React app (client/dist). When set, the API also serves the frontend,
  // so the whole app runs on one origin (no CORS, same-site cookies). Leave empty in development.
  SERVE_CLIENT_DIR: z.string().trim().optional(),
  // Number of reverse proxies in front of the app (Render/Railway/Nginx = 1). Used for client IPs
  // in rate limiting; set 0 when the app is exposed directly so X-Forwarded-For can't be spoofed.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

/** Validates process.env once. Fails fast with a readable message (never prints secret values). */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  if (parsed.data.COOKIE_SAME_SITE === 'none' && parsed.data.COOKIE_SECURE === false) {
    throw new Error('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true');
  }
  if (parsed.data.NODE_ENV === 'production') {
    const origins = parsed.data.CLIENT_ORIGIN.split(',').map((o) => o.trim());
    if (origins.some((o) => !o.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(o))) {
      throw new Error('In production CLIENT_ORIGIN must use https:// (QR codes, cameras and secure cookies need HTTPS)');
    }
    if (parsed.data.JWT_ACCESS_SECRET === parsed.data.JWT_REFRESH_SECRET) {
      throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
    }
    if (parsed.data.RATE_LIMIT_ENABLED === false) console.warn('[env] WARNING: rate limiting is disabled in production');
  }
  cached = parsed.data;
  return cached;
}

export function getClientOrigins(env: Env = getEnv()): string[] {
  return env.CLIENT_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
}
