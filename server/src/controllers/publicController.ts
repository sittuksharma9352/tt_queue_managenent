import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { SettingsModel } from '../models/Settings.js';
import type { EngineDeps } from '../services/engine/context.js';
import * as qrService from '../services/qrService.js';
import { ensureDisplayKey, getSettings } from '../services/settingsService.js';
import * as viewService from '../services/viewService.js';
import { HttpError } from '../utils/httpError.js';

/** The join QR exactly as the TV shows it right now (rotating or printed, per the QR mode). */
export async function currentJoinQr(deps: EngineDeps) {
  const settings = await getSettings();
  const qc = settings.queueConfiguration;
  const mode = qc?.qrMode ?? 'ROTATING';
  const rotation = qc?.qrRotationSeconds ?? 60;
  const now = deps.now();
  const { token, expiresAt } =
    mode === 'STATIC'
      ? { token: qrService.createStaticToken(deps.qrSecret, deps.tableId, settings.staticQrVersion ?? 1), expiresAt: null }
      : qrService.createRotatingToken(deps.qrSecret, deps.tableId, now, rotation);
  const url = qrService.buildScanUrl(deps.scanBaseUrl, token);
  // serverTime lets the screen correct for its own clock drift when scheduling the next refresh.
  return { mode, url, dataUrl: await qrService.qrDataUrl(url), expiresAt, rotationSeconds: mode === 'STATIC' ? null : rotation, serverTime: now };
}

export function createPublicController(deps: EngineDeps) {
  /** Read-only board for the office TV: names only, no ids, emails or employee IDs. */
  const state: RequestHandler = async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await viewService.getTableView(deps, { includeIds: false }));
  };

  /** QR for the display. Requires the display key so remote users cannot fetch fresh tokens. */
  const qr: RequestHandler = async (req, res) => {
    await getSettings();
    await ensureDisplayKey();
    const settings = await SettingsModel.findOne({ key: 'global' }).select('+displayKey');
    const given = typeof req.query.key === 'string' ? req.query.key : '';
    const expected = settings?.displayKey ?? '';
    const ok = given.length === expected.length && expected.length > 0 && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
    if (!ok) throw HttpError.forbidden('Invalid display key');

    res.set('Cache-Control', 'no-store');
    res.json(await currentJoinQr(deps));
  };

  return { state, qr };
}
