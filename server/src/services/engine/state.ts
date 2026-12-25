import { Types } from 'mongoose';
import type { Champions, EntryStatus, MatchStatus, MatchType, Side, WaitingPlayer } from '../../domain/types.js';
import type { MatchSnapshot } from '../../domain/results.js';
import { GameSessionModel, type GameSessionDocument } from '../../models/GameSession.js';
import { MatchModel, type MatchDocument } from '../../models/Match.js';
import { QueueEntryModel } from '../../models/QueueEntry.js';
import type { SettingsDocument } from '../../models/Settings.js';
import { UserModel } from '../../models/User.js';
import { HttpError } from '../../utils/httpError.js';
import { getSettings } from '../settingsService.js';
import type { TxContext } from './context.js';

export interface EntryRow {
  _id: Types.ObjectId;
  userId: string;
  status: EntryStatus;
  queueNumber: number;
  partnerId: string | null;
  teamId: Types.ObjectId | null;
  joinedAt: Date;
  calledAt: Date | null;
  checkedInAt: Date | null;
  leftBySwitch: boolean;
}

export interface TableState {
  gs: GameSessionDocument;
  entries: EntryRow[]; // active entries only
  match: MatchDocument | null; // the active match, if any
  settings: SettingsDocument;
}

export const oid = (id: string | Types.ObjectId) => (typeof id === 'string' ? new Types.ObjectId(id) : id);
export const ids = (list: ReadonlyArray<Types.ObjectId | string> | null | undefined) => (list ?? []).map(String);

/** Reads the full authoritative state inside the transaction (sees its own writes). */
export async function loadState(ctx: TxContext, sessionId: Types.ObjectId): Promise<TableState> {
  const s = ctx.session;
  const [gs, rawEntries, match, settings] = await Promise.all([
    GameSessionModel.findById(sessionId).session(s),
    QueueEntryModel.find({ sessionId, active: true }).session(s).lean(),
    MatchModel.findOne({ sessionId, active: true }).session(s),
    getSettings(s),
  ]);
  if (!gs) throw new HttpError(409, 'NO_ACTIVE_SESSION', 'The table session no longer exists');
  const entries: EntryRow[] = rawEntries.map((e) => ({
    _id: e._id,
    userId: String(e.userId),
    status: e.status as EntryStatus,
    queueNumber: e.queueNumber,
    partnerId: e.partnerId ? String(e.partnerId) : null,
    teamId: e.teamId ?? null,
    joinedAt: e.joinedAt,
    calledAt: e.calledAt ?? null,
    checkedInAt: e.checkedInAt ?? null,
    leftBySwitch: e.leftBySwitch ?? false,
  }));
  return { gs, entries, match, settings };
}

export function entryOf(state: TableState, userId: string): EntryRow | undefined {
  return state.entries.find((e) => e.userId === userId);
}

export function waitingOf(state: TableState): WaitingPlayer[] {
  return state.entries
    .filter((e) => e.status === 'WAITING')
    .map((e) => ({ userId: e.userId, queueNumber: e.queueNumber, partnerId: e.partnerId }))
    .sort((a, b) => a.queueNumber - b.queueNumber);
}

export function championsOf(state: TableState): Champions | null {
  const players = ids(state.gs.currentPlayers);
  if (players.length === 0) return null;
  return {
    players,
    format: (state.gs.championFormat as MatchType | null) ?? (players.length === 2 ? 'DOUBLES' : 'SINGLES'),
    streak: state.gs.championStreak ?? 0,
  };
}

export function matchSnapshot(match: MatchDocument): MatchSnapshot {
  return {
    matchType: match.matchType as MatchType,
    teamA: ids(match.teamAPlayers),
    teamB: ids(match.teamBPlayers),
    championSide: (match.championSide as Side | null) ?? null,
  };
}

export function matchPlayers(match: MatchDocument): string[] {
  return [...ids(match.teamAPlayers), ...ids(match.teamBPlayers)];
}

export function sideOf(match: MatchDocument, userId: string): Side | null {
  if (ids(match.teamAPlayers).includes(userId)) return 'A';
  if (ids(match.teamBPlayers).includes(userId)) return 'B';
  return null;
}

export function matchStatusOf(match: MatchDocument): MatchStatus {
  return match.status as MatchStatus;
}

/** Throws 409 if the client's copy of the match is stale (two admins editing at once). */
export function assertMatchVersion(match: MatchDocument, expected: number | undefined): void {
  if (expected !== undefined && match.__v !== expected) {
    throw new HttpError(409, 'STALE_UPDATE', 'This match was changed by someone else. Refresh and try again.');
  }
}

export function requireActiveMatch(state: TableState, matchId?: string): MatchDocument {
  const match = state.match;
  if (!match || (matchId !== undefined && String(match._id) !== matchId)) {
    throw new HttpError(409, 'MATCH_NOT_ACTIVE', 'This match is not the active match on the table');
  }
  return match;
}

export async function loadNames(userIds: readonly string[], session?: TxContext['session']): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const users = await UserModel.find({ _id: { $in: userIds.map(oid) } })
    .select('name')
    .session(session ?? null)
    .lean();
  return new Map(users.map((u) => [String(u._id), u.name]));
}
