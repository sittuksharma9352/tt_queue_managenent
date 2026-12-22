import { Schema, model, type InferSchemaType } from 'mongoose';

export const ACTIVITY_ACTIONS = [
  'USER_REGISTERED',
  'QUEUE_JOINED',
  'QUEUE_LEFT',
  'PLAYER_REMOVED',
  'PLAYER_NO_SHOW',
  'PARTNER_ASSIGNED',
  'PARTNER_CHANGED',
  'MATCH_CREATED',
  'MATCH_CHECK_IN',
  'MATCH_STARTED',
  'MATCH_PAUSED',
  'MATCH_RESUMED',
  'MATCH_RESULT_REPORTED',
  'MATCH_RESULT_REJECTED',
  'MATCH_COMPLETED',
  'MATCH_CANCELLED',
  'WINNER_DECLARED',
  'CHAMPION_RETIRED',
  'CHAMPION_LEFT',
  'SETTINGS_UPDATED',
  'SESSION_OPENED',
  'SESSION_CLOSED',
  'CONTROLLER_ASSIGNED',
  'CONTROLLER_REMOVED',
  'USER_UPDATED',
  'PASSWORD_RESET_LINK',
  'PASSWORD_RESET',
  'PLAYER_REPLACED',
] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

/** Append-only audit trail. Never updated or deleted by the application. */
const activityLogSchema = new Schema(
  {
    action: { type: String, enum: ACTIVITY_ACTIONS, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null }, // subject
    performedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }, // null = system
    sessionId: { type: Schema.Types.ObjectId, ref: 'GameSession', default: null },
    matchId: { type: Schema.Types.ObjectId, ref: 'Match', default: null },
    previousState: { type: Schema.Types.Mixed, default: null },
    newState: { type: Schema.Types.Mixed, default: null },
    message: { type: String, default: null, maxlength: 500 },
    timestamp: { type: Date, default: () => new Date(), required: true },
  },
  { versionKey: false },
);

activityLogSchema.index({ timestamp: -1 });
activityLogSchema.index({ userId: 1, timestamp: -1 });
activityLogSchema.index({ sessionId: 1, timestamp: -1 });
activityLogSchema.index({ matchId: 1 });

export type ActivityLog = InferSchemaType<typeof activityLogSchema>;
export const ActivityLogModel = model('ActivityLog', activityLogSchema);
