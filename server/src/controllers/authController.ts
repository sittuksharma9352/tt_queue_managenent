import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import type { AppConfig } from '../config/appConfig.js';
import * as authService from '../services/authService.js';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from '../services/tokenService.js';
import type { LoginInput, RegisterInput, ResetPasswordInput } from '../validators/authSchemas.js';

export function createAuthController(config: AppConfig) {
  const cookieOptions = (): CookieOptions => ({
    httpOnly: true, // not readable by JavaScript → safe from XSS token theft
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    path: REFRESH_COOKIE_PATH,
    maxAge: config.jwt.refreshTtlDays * 24 * 60 * 60 * 1000,
  });

  const sendAuth = (res: Response, status: number, result: authService.AuthResult) => {
    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, cookieOptions());
    // The refresh token is never put in the JSON body.
    res.status(status).json({ user: result.user, accessToken: result.accessToken });
  };

  const clearCookie = (res: Response) => {
    const { maxAge: _maxAge, ...opts } = cookieOptions();
    res.clearCookie(REFRESH_COOKIE_NAME, opts);
  };

  const readRefreshCookie = (req: Request): string | undefined => {
    const value: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
    return typeof value === 'string' ? value : undefined;
  };

  const register: RequestHandler = async (req, res) => {
    sendAuth(res, 201, await authService.registerUser(req.body as RegisterInput, config));
  };

  const login: RequestHandler = async (req, res) => {
    sendAuth(res, 200, await authService.loginUser(req.body as LoginInput, config));
  };

  const refresh: RequestHandler = async (req, res) => {
    try {
      sendAuth(res, 200, await authService.refreshSession(readRefreshCookie(req), config));
    } catch (err) {
      clearCookie(res);
      throw err;
    }
  };

  const resetPassword: RequestHandler = async (req, res) => {
    sendAuth(res, 200, await authService.resetPassword(req.body as ResetPasswordInput, config));
  };

  const logout: RequestHandler = (_req, res) => {
    clearCookie(res);
    res.status(204).end();
  };

  const logoutAll: RequestHandler = async (req, res) => {
    await authService.revokeAllSessions(req.user!.id);
    clearCookie(res);
    res.status(204).end();
  };

  const me: RequestHandler = async (req, res) => {
    res.json({ user: await authService.getCurrentUser(req.user!.id) });
  };

  return { register, login, refresh, resetPassword, logout, logoutAll, me };
}
