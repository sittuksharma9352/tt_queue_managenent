import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { ACTIVE_MATCH_STATUSES, MATCH_STATUSES, MATCH_TYPES, type MatchStatus } from '../domain/types.js';

const scoreSchema = new Schema(
  {
    teamA: { type: Number, min: 0, max: 99, required: true },
    teamB: { type: Number, min: 0, max: 99, required: true },
  },
  { _id: false },
);

const resultReportSchema = new Schema(
  {
    reportedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    winnerSide: { type: String, enum: ['A', 'B'], required: true },
    scores: { type: scoreSchema, default: null },
    reportedAt: { type: Date, required: true },
    rejectedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    rejectedAt: { type: Date, default: null },
  },
  { _id: false },
);

const matchSchema = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, ref: 'GameSession', required: true },
    matchNumber: { type: Number, required: true, min: 1 },
    matchType: { type: String, enum: MATCH_TYPES, required: true },
    teamA: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
    teamB: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
    // Denormalized player ids for cheap history / stats queries.
    teamAPlayers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    teamBPlayers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    // Which side (if any) are the retained winners from the previous match.
    championSide: { type: String, enum: ['A', 'B', null], default: null },
    status: { type: String, enum: MATCH_STATUSES, default: 'READY', required: true },
    active: { type: Boolean, default: true, required: true },
    winnerSide: { type: String, enum: ['A', 'B', null], default: null },
    winnerTeam: { type: Schema.Types.ObjectId, ref: 'Team', default: null },
    scores: { type: scoreSchema, default: null },
    checkIns: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    // Players who quit while the match was underway (match is PAUSED until an admin resolves it).
    withdrawnPlayers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    resultReport: { type: resultReportSchema, default: null },
    readyAt: { type: Date, default: () => new Date() },
    startedAt: { type: Date, default: null },
    pausedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationSeconds: { type: Number, default: null, min: 0 },
    pauseReason: { type: String, default: null, maxlength: 300 },
    cancelReason: { type: String, default: null, maxlength: 300 },
    forfeit: { type: Boolean, default: false },
  },
  { timestamps: true, optimisticConcurrency: true },
);

export function isActiveMatchStatus(status: MatchStatus): boolean {
  return ACTIVE_MATCH_STATUSES.includes(status);
}

matchSchema.pre('validate', function syncActive() {
  this.active = isActiveMatchStatus(this.status as MatchStatus);
});

// Only one non-terminal match per session: the table can never host two matches.
matchSchema.index(
  { sessionId: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'uniq_active_match_per_session' },
);
matchSchema.index({ sessionId: 1, matchNumber: 1 }, { unique: true });
matchSchema.index({ status: 1, completedAt: -1 });
matchSchema.index({ teamAPlayers: 1, completedAt: -1 });
matchSchema.index({ teamBPlayers: 1, completedAt: -1 });

export type Match = InferSchemaType<typeof matchSchema>;
export type MatchDocument = HydratedDocument<Match>;
export const MatchModel = model('Match', matchSchema);
