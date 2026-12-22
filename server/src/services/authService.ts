import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import type { AppConfig } from '../config/appConfig.js';
import { UserModel } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';
import { normalizePhone, type LoginInput, type RegisterInput, type ResetPasswordInput } from '../validators/authSchemas.js';
import { logActivity } from './activityLogService.js';
import { getSettings, isEmailDomainAllowed } from './settingsService.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from './tokenService.js';

export interface PublicUser {
  id: string;
  name: string;
  employeeId: string | null;
  email: string | null;
  phone: string | null;
  role: 'PLAYER' | 'ADMIN';
  accountStatus: 'ACTIVE' | 'SUSPENDED';
  totalWins: number;
  totalMatches: number;
  currentStreak: number;
  bestStreak: number;
  createdAt: Date;
}

export interface AuthResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

// Used to keep login timing similar whether or not the account exists.
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer-password-1', 10);

type UserLike = {
  _id: unknown;
  name: string;
  employeeId?: string | null;
  email?: string | null;
  phone?: string | null;
  role: 'PLAYER' | 'ADMIN';
  accountStatus: 'ACTIVE' | 'SUSPENDED';
  totalWins?: number | null;
  totalMatches?: number | null;
  currentStreak?: number | null;
  bestStreak?: number | null;
  createdAt?: Date | null;
};

export function toPublicUser(u: UserLike): PublicUser {
  return {
    id: String(u._id),
    name: u.name,
    employeeId: u.employeeId ?? null,
    email: u.email ?? null,
    phone: u.phone ?? null,
    role: u.role,
    accountStatus: u.accountStatus,
    totalWins: u.totalWins ?? 0,
    totalMatches: u.totalMatches ?? 0,
    currentStreak: u.currentStreak ?? 0,
    bestStreak: u.bestStreak ?? 0,
    createdAt: u.createdAt ?? new Date(0),
  };
}

export async function hashPassword(password: string, rounds: number): Promise<string> {
  return bcrypt.hash(password, rounds);
}

function issueTokens(user: UserLike & { tokenVersion?: number | null }, config: AppConfig) {
  const id = String(user._id);
  return {
    accessToken: signAccessToken(id, user.role, config),
    refreshToken: signRefreshToken(id, user.tokenVersion ?? 0, config),
  };
}

/** Public registration always creates a PLAYER. Admins are created by the seed script. */
export async function registerUser(input: RegisterInput, config: AppConfig): Promise<AuthResult> {
  const settings = await getSettings();
  const domains = settings.queueConfiguration?.allowedEmailDomains ?? [];
  // When an admin limits sign-up to company domains, a company email is still required.
  if (domains.length > 0 && (!input.email || !isEmailDomainAllowed(input.email, domains))) {
    throw HttpError.badRequest('Please register with your company email address');
  }

  if (input.email && (await UserModel.exists({ email: input.email }))) {
    throw HttpError.conflict('Email is already registered', 'DUPLICATE');
  }
  if (input.phone && (await UserModel.exists({ phone: input.phone }))) {
    throw HttpError.conflict('Phone number is already registered', 'DUPLICATE');
  }

  const password = await hashPassword(input.password, config.bcryptRounds);
  // The unique indexes still protect against two simultaneous registrations (→ 409 via error handler).
  const user = await UserModel.create({
    name: input.name,
    ...(input.email ? { email: input.email } : {}),
    ...(input.phone ? { phone: input.phone } : {}),
    password,
    role: 'PLAYER',
  });

  await logActivity({ action: 'USER_REGISTERED', userId: user._id, performedBy: user._id });
  return { user: toPublicUser(user), ...issueTokens(user, config) };
}

export async function loginUser(input: LoginInput, config: AppConfig): Promise<AuthResult> {
  const identifier = input.identifier.trim();
  const phone = normalizePhone(identifier);
  const query = identifier.includes('@')
    ? { email: identifier.toLowerCase() }
    : /^[\d\s()+-]+$/.test(identifier) && phone.length >= 10
      ? { phone }
      : { employeeId: identifier.toUpperCase() };

  const user = await UserModel.findOne(query).select('+password +tokenVersion');
  const ok = await bcrypt.compare(input.password, user?.password ?? DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Wrong email/phone or password');
  if (user.accountStatus !== 'ACTIVE') throw HttpError.forbidden('Your account is suspended. Contact an admin.');

  return { user: toPublicUser(user), ...issueTokens(user, config) };
}

/** Exchanges a valid refresh token for new tokens (rotation). */
export async function refreshSession(refreshToken: string | undefined, config: AppConfig): Promise<AuthResult> {
  if (!refreshToken) throw HttpError.unauthorized('No active session');
  const payload = verifyRefreshToken(refreshToken, config);
  const user = await UserModel.findById(payload.sub).select('+tokenVersion');
  if (!user || (user.tokenVersion ?? 0) !== payload.ver) {
    throw new HttpError(401, 'INVALID_TOKEN', 'Session is no longer valid. Please log in again.');
  }
  if (user.accountStatus !== 'ACTIVE') throw HttpError.forbidden('Your account is suspended. Contact an admin.');
  return { user: toPublicUser(user), ...issueTokens(user, config) };
}

export const RESET_LINK_MINUTES = 30;
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

/**
 * Forgot password without email/SMS: an admin creates a one-time link and sends it to the player
 * (e.g. on WhatsApp). A new link replaces the previous one.
 */
export async function createPasswordResetLink(adminId: string, userId: string, baseUrl: string): Promise<{ url: string; expiresAt: Date; name: string }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + RESET_LINK_MINUTES * 60_000);
  const user = await UserModel.findByIdAndUpdate(userId, { $set: { resetTokenHash: sha256(token), resetTokenExpiresAt: expiresAt } }, { new: true });
  if (!user) throw HttpError.notFound('User not found');
  await logActivity({ action: 'PASSWORD_RESET_LINK', userId: user._id, performedBy: adminId });
  const url = new URL('/reset-password', baseUrl);
  url.searchParams.set('token', token);
  return { url: url.toString(), expiresAt, name: user.name };
}

/** Uses a reset link: sets the new password, signs out every other device and logs the player in. */
export async function resetPassword(input: ResetPasswordInput, config: AppConfig): Promise<AuthResult> {
  const password = await hashPassword(input.password, config.bcryptRounds);
  const user = await UserModel.findOneAndUpdate(
    { resetTokenHash: sha256(input.token), resetTokenExpiresAt: { $gt: new Date() } },
    { $set: { password, resetTokenHash: null, resetTokenExpiresAt: null }, $inc: { tokenVersion: 1 } },
    { new: true },
  ).select('+tokenVersion');
  if (!user) throw new HttpError(400, 'RESET_LINK_INVALID', 'This reset link has expired or was already used. Ask an admin for a new one.');
  if (user.accountStatus !== 'ACTIVE') throw HttpError.forbidden('Your account is suspended. Contact an admin.');
  await logActivity({ action: 'PASSWORD_RESET', userId: user._id, performedBy: user._id });
  return { user: toPublicUser(user), ...issueTokens(user, config) };
}

/** Invalidates every refresh token of the user (logout from all devices). */
export async function revokeAllSessions(userId: string): Promise<void> {
  await UserModel.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}

export async function getCurrentUser(userId: string): Promise<PublicUser> {
  const user = await UserModel.findById(userId).lean();
  if (!user) throw HttpError.notFound('User not found');
  return toPublicUser(user);
}
