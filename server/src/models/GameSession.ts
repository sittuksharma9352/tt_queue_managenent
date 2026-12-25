import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { MATCH_TYPES, SESSION_STATUSES } from '../domain/types.js';

/**
 * One playing day on one table. Holds the "winner stays" champion state so it survives
 * server restarts. Optimistic concurrency (__v) protects against concurrent admin edits.
 */
const gameSessionSchema = new Schema(
  {
    tableId: { type: String, required: true, default: 'main', trim: true, maxlength: 40 },
    status: { type: String, enum: SESSION_STATUSES, default: 'OPEN', required: true },
    currentMatchId: { type: Schema.Types.ObjectId, ref: 'Match', default: null },
    nextMatchId: { type: Schema.Types.ObjectId, ref: 'Match', default: null },
    // Champions holding the table (winner stays).
    currentPlayers: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    championTeamId: { type: Schema.Types.ObjectId, ref: 'Team', default: null },
    championFormat: { type: String, enum: [...MATCH_TYPES, null], default: null },
    championStreak: { type: Number, default: 0, min: 0 },
    // Player an admin picked to decide match results (see controllerService).
    controllerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Incremented at the start of every state-changing transaction. Concurrent transactions
    // touching the same session conflict and are retried → operations are serialized.
    // Everyone the system picked as a partner for a player left alone (one item per pick), so
    // the same person is not picked again while someone else could be.
    autoPicked: { type: [Schema.Types.ObjectId], default: [] },
    lockSeq: { type: Number, default: 0 },
    openedAt: { type: Date, default: () => new Date(), required: true },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true, optimisticConcurrency: true },
);

// At most one open session per table.
gameSessionSchema.index(
  { tableId: 1 },
  { unique: true, partialFilterExpression: { status: 'OPEN' }, name: 'uniq_open_session_per_table' },
);

export type GameSession = InferSchemaType<typeof gameSessionSchema>;
export type GameSessionDocument = HydratedDocument<GameSession>;
export const GameSessionModel = model('GameSession', gameSessionSchema);
