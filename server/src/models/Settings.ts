import { randomBytes } from 'node:crypto';
import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const QR_MODES = ['ROTATING', 'STATIC', 'BOTH'] as const;
export type QrMode = (typeof QR_MODES)[number];

const queueConfigurationSchema = new Schema(
  {
    // Losers go straight back to the end of the queue (no need to scan again).
    autoRequeueLosers: { type: Boolean, default: true },
    requeueRetiredChampions: { type: Boolean, default: true },
    // Start a match as soon as its players are set (no check-in step).
    autoStartMatches: { type: Boolean, default: true },
    checkInTimeoutSeconds: { type: Number, default: 120, min: 30, max: 900 },
    requireResultConfirmation: { type: Boolean, default: true },
    qrMode: { type: String, enum: QR_MODES, default: 'ROTATING' },
    qrRotationSeconds: { type: Number, default: 60, min: 15, max: 600 },
    dailyResetTime: { type: String, default: '19:00', match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    timezone: { type: String, default: 'Asia/Kolkata' },
    allowedEmailDomains: { type: [String], default: [] }, // empty = any domain
  },
  { _id: false },
);

/** Singleton document (key = "global"). */
const settingsSchema = new Schema(
  {
    key: { type: String, default: 'global', required: true },
    maxPlayers: { type: Number, default: 4, min: 2, max: 4, immutable: true },
    winnerStreakLimit: { type: Number, default: null, min: 1, max: 50 }, // null = disabled
    allowSingles: { type: Boolean, default: true },
    allowManualAssignment: { type: Boolean, default: true },
    queueConfiguration: { type: queueConfigurationSchema, default: () => ({}) },
    // Bump to invalidate every printed static QR code.
    staticQrVersion: { type: Number, default: 1, min: 1 },
    // Secret key in the public-display URL; required to fetch the rotating QR token.
    displayKey: { type: String, default: () => randomBytes(18).toString('base64url'), select: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, optimisticConcurrency: true },
);

settingsSchema.index({ key: 1 }, { unique: true });

export type Settings = InferSchemaType<typeof settingsSchema>;
export type SettingsDocument = HydratedDocument<Settings>;
export const SettingsModel = model('Settings', settingsSchema);
