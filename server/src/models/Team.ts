import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { MATCH_TYPES, TEAM_STATUSES } from '../domain/types.js';

/**
 * A team is created when a match is formed. A winning team keeps the same document across
 * consecutive matches (winner stays), so its streak lives here.
 */
const teamSchema = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, ref: 'GameSession', required: true },
    players: {
      type: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
      validate: {
        validator: (v: unknown[]) => v.length === 1 || v.length === 2,
        message: 'A team must have 1 (singles) or 2 (doubles) players',
      },
      required: true,
    },
    matchType: { type: String, enum: MATCH_TYPES, required: true },
    matchId: { type: Schema.Types.ObjectId, ref: 'Match', default: null }, // latest match
    teamStatus: { type: String, enum: TEAM_STATUSES, default: 'PLAYING', required: true },
    streak: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

teamSchema.index({ sessionId: 1, teamStatus: 1 });
teamSchema.index({ players: 1 });

export type Team = InferSchemaType<typeof teamSchema>;
export type TeamDocument = HydratedDocument<Team>;
export const TeamModel = model('Team', teamSchema);
