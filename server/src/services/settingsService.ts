import { randomBytes } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import { HttpError } from '../utils/httpError.js';
import type { SettingsUpdateInput } from '../validators/gameSchemas.js';
import { logActivity } from './activityLogService.js';
import { SettingsModel, type SettingsDocument } from '../models/Settings.js';

/** Returns the singleton settings document, creating it with defaults on first use. */
export async function getSettings(session?: ClientSession): Promise<SettingsDocument> {
  const existing = await SettingsModel.findOne({ key: 'global' }).session(session ?? null);
  if (existing) return existing;
  try {
    const [created] = await SettingsModel.create([{ key: 'global' }], { session });
    return created!;
  } catch (err) {
    // Another request created it at the same moment (unique index on key) → read it.
    if ((err as { code?: number }).code === 11000) {
      return (await SettingsModel.findOne({ key: 'global' }).session(session ?? null))!;
    }
    throw err;
  }
}

/**
 * Settings documents created before the TV display existed have no stored displayKey. Mongoose
 * would then invent a new default on every read, so the link shown to admins never matched.
 * This stores one key, once (no-op when a key already exists).
 */
export async function ensureDisplayKey(): Promise<void> {
  await SettingsModel.updateOne(
    { key: 'global', displayKey: { $exists: false } },
    { $set: { displayKey: randomBytes(18).toString('base64url') } },
  );
}

export function isEmailDomainAllowed(email: string, allowedDomains: readonly string[]): boolean {
  if (allowedDomains.length === 0) return true;
  const domain = email.split('@')[1]?.toLowerCase();
  return !!domain && allowedDomains.some((d) => d.toLowerCase() === domain);
}

export function settingsView(s: SettingsDocument) {
  return {
    version: s.__v,
    maxPlayers: s.maxPlayers,
    winnerStreakLimit: s.winnerStreakLimit ?? null,
    allowSingles: s.allowSingles,
    allowManualAssignment: s.allowManualAssignment,
    queueConfiguration: s.queueConfiguration,
    staticQrVersion: s.staticQrVersion,
    updatedAt: (s as unknown as { updatedAt?: Date }).updatedAt ?? null,
  };
}

/** Admin settings update with optimistic concurrency (pass the version you loaded). */
export async function updateSettings(adminId: string, input: SettingsUpdateInput): Promise<SettingsDocument> {
  const settings = await getSettings();
  if (input.version !== undefined && input.version !== settings.__v) {
    throw new HttpError(409, 'STALE_UPDATE', 'Settings were changed by someone else. Refresh and try again.');
  }
  const previous = settingsView(settings);
  if (input.winnerStreakLimit !== undefined) settings.winnerStreakLimit = input.winnerStreakLimit;
  if (input.allowSingles !== undefined) settings.allowSingles = input.allowSingles;
  if (input.allowManualAssignment !== undefined) settings.allowManualAssignment = input.allowManualAssignment;
  if (input.queueConfiguration) {
    for (const [k, v] of Object.entries(input.queueConfiguration)) {
      if (v !== undefined) settings.set(`queueConfiguration.${k}`, v);
    }
  }
  settings.updatedBy = adminId as never;
  settings.increment();
  await settings.save();
  await logActivity({ action: 'SETTINGS_UPDATED', performedBy: adminId, previousState: previous, newState: settingsView(settings) });
  return settings;
}
