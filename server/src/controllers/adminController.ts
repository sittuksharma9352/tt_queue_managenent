import * as authService from '../services/authService.js';
import * as controllerService from '../services/controllerService.js';
import type { RequestHandler } from 'express';
import type { EngineDeps } from '../services/engine/context.js';
import * as matchService from '../services/matchService.js';
import * as playerService from '../services/playerService.js';
import * as qrService from '../services/qrService.js';
import * as queueService from '../services/queueService.js';
import * as sessionService from '../services/sessionService.js';
import * as settingsService from '../services/settingsService.js';
import { SettingsModel } from '../models/Settings.js';
import { randomBytes } from 'node:crypto';
import { logActivity } from '../services/activityLogService.js';
import * as viewService from '../services/viewService.js';
import { analyticsQuery, logsQuery, objectId, playersQuery } from '../validators/gameSchemas.js';

export function createAdminController(deps: EngineDeps, displayBaseUrl: string) {
  const id = (raw: unknown) => objectId.parse(raw);
  const admin = (req: Parameters<RequestHandler>[0]) => req.user!.id;
  const state = async () => viewService.getTableView(deps, { includeIds: true });

  // ---- matches
  const startMatch: RequestHandler = async (req, res) => {
    await matchService.adminStartMatch(deps, admin(req), id(req.params.id), req.body.version);
    res.json(await state());
  };
  const declareWinner: RequestHandler = async (req, res) => {
    await matchService.adminDeclareWinner(deps, admin(req), id(req.params.id), req.body);
    res.json(await state());
  };
  const confirmResult: RequestHandler = async (req, res) => {
    await matchService.adminConfirmResult(deps, admin(req), id(req.params.id), req.body.version);
    res.json(await state());
  };
  const rejectResult: RequestHandler = async (req, res) => {
    await matchService.adminRejectResult(deps, admin(req), id(req.params.id), req.body.version);
    res.json(await state());
  };
  const setController: RequestHandler = async (req, res) => {
    await controllerService.assignController(deps, admin(req), req.body.userId);
    res.json(await state());
  };
  const cancelMatch: RequestHandler = async (req, res) => {
    await matchService.adminCancelMatch(deps, admin(req), id(req.params.id), req.body);
    res.json(await state());
  };
  const forfeit: RequestHandler = async (req, res) => {
    await matchService.adminForfeit(deps, admin(req), id(req.params.id), req.body.version);
    res.json(await state());
  };
  const replacePlayer: RequestHandler = async (req, res) => {
    await matchService.adminReplacePlayer(deps, admin(req), id(req.params.id), req.body);
    res.json(await state());
  };

  // ---- queue
  const addToQueue: RequestHandler = async (req, res) => {
    const outcome = await queueService.joinQueue(deps, req.body.userId, { skipQr: true, performedBy: admin(req) });
    res.status(outcome === 'JOINED' ? 201 : 200).json({ outcome, state: await state() });
  };
  const removeFromQueue: RequestHandler = async (req, res) => {
    const result = await queueService.leaveQueue(deps, req.body.userId, { exitStatus: 'REMOVED', performedBy: admin(req), reason: 'Removed by admin' });
    res.json({ ...result, state: await state() });
  };
  const reassign: RequestHandler = async (req, res) => {
    await queueService.reassignPartners(deps, admin(req), req.body.userA, req.body.userB);
    res.json(await state());
  };
  const closeSession: RequestHandler = async (req, res) => {
    const closed = await sessionService.closeSession(deps, admin(req), 'Closed by admin');
    res.json({ closed, state: await state() });
  };

  // ---- settings
  const getSettings: RequestHandler = async (_req, res) => {
    res.json({ settings: settingsService.settingsView(await settingsService.getSettings()) });
  };
  const updateSettings: RequestHandler = async (req, res) => {
    const updated = await settingsService.updateSettings(admin(req), req.body);
    await queueService.replan(deps); // e.g. enabling singles can start a match right away
    res.json({ settings: settingsService.settingsView(updated) });
  };

  // ---- QR codes
  const getQr: RequestHandler = async (_req, res) => {
    await settingsService.getSettings();
    await settingsService.ensureDisplayKey();
    const settings = await SettingsModel.findOne({ key: 'global' }).select('+displayKey');
    const s = settings ?? (await settingsService.getSettings());
    const mode = s.queueConfiguration?.qrMode ?? 'ROTATING';
    const staticToken = qrService.createStaticToken(deps.qrSecret, deps.tableId, s.staticQrVersion ?? 1);
    const staticUrl = qrService.buildScanUrl(deps.scanBaseUrl, staticToken);
    const displayKey = settings?.displayKey ?? '';
    res.json({
      mode,
      static: mode === 'ROTATING' ? null : { version: s.staticQrVersion, url: staticUrl, dataUrl: await qrService.qrDataUrl(staticUrl) },
      displayUrl: `${displayBaseUrl}?key=${encodeURIComponent(displayKey)}`,
    });
  };
  const rotateStaticQr: RequestHandler = async (req, res) => {
    const s = await settingsService.getSettings();
    s.staticQrVersion = (s.staticQrVersion ?? 1) + 1;
    await s.save();
    await logActivity({ action: 'SETTINGS_UPDATED', performedBy: admin(req), message: 'Static QR code rotated', newState: { staticQrVersion: s.staticQrVersion } });
    res.json({ staticQrVersion: s.staticQrVersion });
  };
  const rotateDisplayKey: RequestHandler = async (req, res) => {
    await settingsService.getSettings();
    const key = randomBytes(18).toString('base64url');
    await SettingsModel.updateOne({ key: 'global' }, { $set: { displayKey: key } });
    await logActivity({ action: 'SETTINGS_UPDATED', performedBy: admin(req), message: 'Display key rotated' });
    res.json({ displayUrl: `${displayBaseUrl}?key=${encodeURIComponent(key)}` });
  };

  // ---- players, logs, analytics
  const listPlayers: RequestHandler = async (req, res) => {
    res.json(await playerService.listPlayers(playersQuery.parse(req.query)));
  };
  const passwordResetLink: RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await authService.createPasswordResetLink(admin(req), id(req.params.id), deps.scanBaseUrl));
  };
  const updatePlayer: RequestHandler = async (req, res) => {
    res.json({ user: await playerService.updatePlayer(deps, admin(req), id(req.params.id), req.body) });
  };
  const activityLogs: RequestHandler = async (req, res) => {
    res.json(await playerService.listActivityLogs(logsQuery.parse(req.query)));
  };
  const analytics: RequestHandler = async (req, res) => {
    const { days } = analyticsQuery.parse(req.query);
    const settings = await settingsService.getSettings();
    const now = deps.now();
    res.json(
      await playerService.getAnalytics(new Date(now.getTime() - days * 86_400_000), {
        now,
        days,
        timezone: settings.queueConfiguration?.timezone ?? 'Asia/Kolkata',
      }),
    );
  };

  return {
    startMatch,
    declareWinner,
    confirmResult,
    rejectResult,
    setController,
    cancelMatch,
    forfeit,
    replacePlayer,
    addToQueue,
    removeFromQueue,
    reassign,
    closeSession,
    getSettings,
    updateSettings,
    getQr,
    rotateStaticQr,
    rotateDisplayKey,
    listPlayers,
    updatePlayer,
    passwordResetLink,
    activityLogs,
    analytics,
  };
}
