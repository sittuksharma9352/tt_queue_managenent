import { z } from 'zod';
import { QR_MODES } from '../models/Settings.js';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const side = z.enum(['A', 'B']);
const version = z.number().int().min(0).optional();
const scores = z
  .object({ teamA: z.number().int().min(0).max(99), teamB: z.number().int().min(0).max(99) })
  .nullable()
  .optional();

export const joinSchema = z.object({ qrToken: z.string().trim().min(1, 'QR token is required').max(200) });
export const reportSchema = z.object({ winnerSide: side, scores });
export const declareSchema = z.object({ winnerSide: side, scores, version });
export const cancelSchema = z.object({ reason: z.string().trim().min(3).max(300), version });
export const versionSchema = z.object({ version });
export const replaceSchema = z.object({ outUserId: objectId, inUserId: objectId, version });
export const userIdSchema = z.object({ userId: objectId });
export const switchRespondSchema = z.object({ userId: objectId, accept: z.boolean() });
export const controllerSchema = z.object({ userId: objectId.nullable() });
export const reassignSchema = z
  .object({ userA: objectId, userB: objectId })
  .refine((v) => v.userA !== v.userB, { message: 'Choose two different players', path: ['userB'] });

export const settingsUpdateSchema = z
  .object({
    winnerStreakLimit: z.number().int().min(1).max(50).nullable().optional(),
    allowSingles: z.boolean().optional(),
    allowManualAssignment: z.boolean().optional(),
    queueConfiguration: z
      .object({
        autoRequeueLosers: z.boolean(),
        requeueRetiredChampions: z.boolean(),
        autoStartMatches: z.boolean().optional(),
        checkInTimeoutSeconds: z.number().int().min(30).max(900),
        requireResultConfirmation: z.boolean(),
        qrMode: z.enum(QR_MODES),
        qrRotationSeconds: z.number().int().min(15).max(600),
        dailyResetTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm'),
        timezone: z.string().refine((tz) => {
          try {
            new Intl.DateTimeFormat('en-US', { timeZone: tz });
            return true;
          } catch {
            return false;
          }
        }, 'Unknown time zone'),
        allowedEmailDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Invalid domain')).max(20),
      })
      .partial()
      .optional(),
    version,
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'version'), 'Nothing to update');
export type SettingsUpdateInput = z.infer<typeof settingsUpdateSchema>;

export const updatePlayerSchema = z
  .object({
    accountStatus: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    role: z.enum(['PLAYER', 'ADMIN']).optional(),
    name: z.string().trim().min(2).max(80).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const historyQuery = pageQuery.extend({ mine: z.enum(['true', 'false']).optional() });
export const playersQuery = pageQuery.extend({
  search: z.string().trim().max(80).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  role: z.enum(['PLAYER', 'ADMIN']).optional(),
});
export const logsQuery = pageQuery.extend({
  userId: objectId.optional(),
  matchId: objectId.optional(),
  /** One action, or several separated by commas (e.g. "USER_REGISTERED,SESSION_CLOSED"). */
  action: z.string().trim().max(400).optional(),
});
export const analyticsQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(7) });
