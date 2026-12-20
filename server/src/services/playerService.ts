import { Types } from 'mongoose';
import { ActivityLogModel } from '../models/ActivityLog.js';
import { MatchModel } from '../models/Match.js';
import { QueueEntryModel } from '../models/QueueEntry.js';
import { UserModel } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';
import { logActivity } from './activityLogService.js';
import { toPublicUser } from './authService.js';
import type { EngineDeps } from './engine/context.js';
import { leaveQueue } from './queueService.js';

const str = (x: unknown) => String(x);

export interface Page {
  page: number;
  limit: number;
}

async function withNames<T extends { teamAPlayers: unknown[]; teamBPlayers: unknown[] }>(matches: T[]) {
  const all = [...new Set(matches.flatMap((m) => [...m.teamAPlayers, ...m.teamBPlayers].map(str)))];
  const users = await UserModel.find({ _id: { $in: all } }).select('name').lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return (id: unknown) => ({ id: str(id), name: names.get(str(id)) ?? 'Former player' });
}

/** Completed / cancelled matches, optionally only those a user played in. */
export async function getMatchHistory(opts: Page & { userId?: string }) {
  const filter: Record<string, unknown> = { status: { $in: ['COMPLETED', 'CANCELLED'] } };
  if (opts.userId) {
    const uid = new Types.ObjectId(opts.userId);
    filter.$or = [{ teamAPlayers: uid }, { teamBPlayers: uid }];
  }
  const [total, matches] = await Promise.all([
    MatchModel.countDocuments(filter),
    MatchModel.find(filter)
      .sort({ completedAt: -1, _id: -1 })
      .skip((opts.page - 1) * opts.limit)
      .limit(opts.limit)
      .lean(),
  ]);
  const ref = await withNames(matches);
  return {
    total,
    page: opts.page,
    limit: opts.limit,
    items: matches.map((m) => {
      const mySide = opts.userId ? (m.teamAPlayers.map(str).includes(opts.userId) ? 'A' : 'B') : null;
      return {
        id: str(m._id),
        matchNumber: m.matchNumber,
        matchType: m.matchType,
        status: m.status,
        teamA: m.teamAPlayers.map(ref),
        teamB: m.teamBPlayers.map(ref),
        winnerSide: m.winnerSide,
        scores: m.scores ?? null,
        forfeit: m.forfeit,
        cancelReason: m.cancelReason,
        startedAt: m.startedAt,
        completedAt: m.completedAt,
        durationSeconds: m.durationSeconds,
        ...(mySide ? { result: m.status !== 'COMPLETED' ? 'CANCELLED' : m.winnerSide === mySide ? 'WON' : 'LOST' } : {}),
      };
    }),
  };
}

export async function getPlayerProfile(userId: string) {
  if (!Types.ObjectId.isValid(userId)) throw HttpError.notFound('Player not found');
  const user = await UserModel.findById(userId).lean();
  if (!user) throw HttpError.notFound('Player not found');
  const history = await getMatchHistory({ userId, page: 1, limit: 10 });
  const totalMatches = user.totalMatches ?? 0;
  return {
    player: {
      id: str(user._id),
      name: user.name,
      totalWins: user.totalWins ?? 0,
      totalMatches,
      losses: totalMatches - (user.totalWins ?? 0),
      winRate: totalMatches > 0 ? Math.round(((user.totalWins ?? 0) / totalMatches) * 100) : 0,
      currentStreak: user.currentStreak ?? 0,
      bestStreak: user.bestStreak ?? 0,
      memberSince: user.createdAt,
    },
    recentMatches: history.items,
  };
}

/** Top players by wins (ties: best streak, then fewer matches). Active accounts with at least one match. */
export async function getLeaderboard(limit = 10) {
  const users = await UserModel.find({ totalMatches: { $gt: 0 }, accountStatus: 'ACTIVE' })
    .sort({ totalWins: -1, bestStreak: -1, totalMatches: 1, _id: 1 })
    .limit(limit)
    .select('name totalWins totalMatches bestStreak')
    .lean();
  return users.map((u, i) => ({
    rank: i + 1,
    id: str(u._id),
    name: u.name,
    wins: u.totalWins ?? 0,
    matches: u.totalMatches ?? 0,
    winRate: u.totalMatches ? Math.round(((u.totalWins ?? 0) / u.totalMatches) * 100) : 0,
    bestStreak: u.bestStreak ?? 0,
  }));
}

// ------------------------------------------------------------------ admin

export async function listPlayers(opts: Page & { search?: string; status?: string; role?: string }) {
  const filter: Record<string, unknown> = {};
  if (opts.search) {
    const rx = new RegExp(opts.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }, { employeeId: rx }];
  }
  if (opts.status) filter.accountStatus = opts.status;
  if (opts.role) filter.role = opts.role;
  const [total, users] = await Promise.all([
    UserModel.countDocuments(filter),
    UserModel.find(filter).sort({ createdAt: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).lean(),
  ]);
  const active = await QueueEntryModel.find({ userId: { $in: users.map((u) => u._id) }, active: true }).select('userId status queueNumber').lean();
  const byUser = new Map(active.map((e) => [str(e.userId), { status: e.status, queueNumber: e.queueNumber }]));
  return {
    total,
    page: opts.page,
    limit: opts.limit,
    items: users.map((u) => ({ ...toPublicUser(u), queue: byUser.get(str(u._id)) ?? null })),
  };
}

export async function updatePlayer(
  deps: EngineDeps,
  adminId: string,
  userId: string,
  input: { accountStatus?: 'ACTIVE' | 'SUSPENDED'; role?: 'PLAYER' | 'ADMIN'; name?: string },
) {
  if (userId === adminId && (input.accountStatus || input.role)) {
    throw HttpError.badRequest('You cannot change your own role or account status');
  }
  const user = await UserModel.findById(userId);
  if (!user) throw HttpError.notFound('Player not found');
  const previous = { accountStatus: user.accountStatus, role: user.role, name: user.name };
  if (input.accountStatus) user.accountStatus = input.accountStatus;
  if (input.role) user.role = input.role;
  if (input.name) user.name = input.name;
  if (input.accountStatus === 'SUSPENDED') user.tokenVersion = (user.tokenVersion ?? 0) + 1; // revoke sessions
  await user.save();
  await logActivity({ action: 'USER_UPDATED', userId, performedBy: adminId, previousState: previous, newState: input });

  // A suspended player is taken out of the queue / table through the normal quit flows.
  if (input.accountStatus === 'SUSPENDED' && (await QueueEntryModel.exists({ userId, active: true }))) {
    await leaveQueue(deps, userId, { exitStatus: 'REMOVED', performedBy: adminId, reason: 'Account suspended' });
  }
  // Live sockets carry the old role / status: drop them so the client reconnects with fresh rights.
  const roleChanged = input.role !== undefined && input.role !== previous.role;
  const suspended = input.accountStatus === 'SUSPENDED' && previous.accountStatus !== 'SUSPENDED';
  if (roleChanged || suspended) {
    deps.events.publish([
      {
        name: 'auth:revoked',
        payload: { reason: suspended ? 'ACCOUNT_SUSPENDED' : 'ROLE_CHANGED' },
        audience: { type: 'users', userIds: [userId] },
      },
    ]);
  }
  return toPublicUser(user);
}

export async function listActivityLogs(opts: Page & { userId?: string; action?: string; matchId?: string }) {
  const filter: Record<string, unknown> = {};
  if (opts.userId) filter.userId = opts.userId;
  if (opts.action) {
    const actions = opts.action.split(',').map((a) => a.trim()).filter(Boolean);
    filter.action = actions.length > 1 ? { $in: actions } : actions[0];
  }
  if (opts.matchId) filter.matchId = opts.matchId;
  const [total, logs] = await Promise.all([
    ActivityLogModel.countDocuments(filter),
    ActivityLogModel.find(filter).sort({ timestamp: -1, _id: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).lean(),
  ]);
  // Matches referenced by the logs: their teams turn "winnerSide: B" into player names.
  const matchIds = [...new Set(logs.map((l) => l.matchId).filter(Boolean).map(str))];
  const matches = matchIds.length
    ? await MatchModel.find({ _id: { $in: matchIds } }).select('teamAPlayers teamBPlayers').lean()
    : [];
  const people = [
    ...new Set([
      ...logs.flatMap((l) => [l.userId, l.performedBy].filter(Boolean).map(str)),
      ...matches.flatMap((m) => [...m.teamAPlayers, ...m.teamBPlayers].map(str)),
    ]),
  ];
  const users = await UserModel.find({ _id: { $in: people } }).select('name').lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  const teamNames = new Map(
    matches.map((m) => {
      const team = (ids: unknown[]) => ids.map((id) => names.get(str(id)) ?? 'Unknown').join('_AND_');
      return [str(m._id), { A: team(m.teamAPlayers), B: team(m.teamBPlayers) }];
    }),
  );
  const readable = (state: unknown, matchId: unknown) =>
    withTeamNames(state, matchId ? teamNames.get(str(matchId)) : undefined);
  return {
    total,
    page: opts.page,
    limit: opts.limit,
    items: logs.map((l) => ({
      id: str(l._id),
      action: l.action,
      user: l.userId ? { id: str(l.userId), name: names.get(str(l.userId)) ?? 'Unknown' } : null,
      performedBy: l.performedBy ? { id: str(l.performedBy), name: names.get(str(l.performedBy)) ?? 'Unknown' } : { id: null, name: 'System' },
      matchId: l.matchId ? str(l.matchId) : null,
      previousState: readable(l.previousState, l.matchId),
      newState: readable(l.newState, l.matchId),
      message: l.message,
      timestamp: l.timestamp,
    })),
  };
}

/**
 * Replaces team letters in a logged result with the players' names, e.g.
 * { winnerSide: 'B', scores: { teamA: 7, teamB: 11 } } becomes
 * { winner: 'Rohan_AND_Sneha', scores: { 'Aarav_AND_Priya': 7, 'Rohan_AND_Sneha': 11 } }.
 * Anything else in the state is kept as it is.
 */
export function withTeamNames(state: unknown, teams: { A: string; B: string } | undefined): unknown {
  if (!teams || !state || typeof state !== 'object' || Array.isArray(state)) return state;
  const { winnerSide, scores, ...rest } = state as Record<string, unknown>;
  const hasWinner = winnerSide === 'A' || winnerSide === 'B';
  const s = scores as { teamA?: unknown; teamB?: unknown } | null | undefined;
  const hasScores = !!s && typeof s === 'object' && 'teamA' in s && 'teamB' in s;
  if (!hasWinner && !hasScores) return state;
  // Both teams can't share a key; only happens if two teams have identical names.
  const nameB = teams.B === teams.A ? `${teams.B} (2)` : teams.B;
  return {
    ...(hasWinner ? { winner: winnerSide === 'A' ? teams.A : nameB } : {}),
    ...(hasScores ? { scores: { [teams.A]: s!.teamA, [nameB]: s!.teamB } } : scores !== undefined ? { scores } : {}),
    ...rest,
  };
}

/** YYYY-MM-DD of an instant in a time zone. */
function dayKey(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export async function getAnalytics(since: Date, opts: { now: Date; days: number; timezone: string }) {
  const tz = opts.timezone;
  const [summary] = await MatchModel.aggregate<{ matches: number; avgDuration: number | null; singles: number; doubles: number; forfeits: number }>([
    { $match: { status: 'COMPLETED', completedAt: { $gte: since } } },
    {
      $group: {
        _id: null,
        matches: { $sum: 1 },
        avgDuration: { $avg: '$durationSeconds' },
        singles: { $sum: { $cond: [{ $eq: ['$matchType', 'SINGLES'] }, 1, 0] } },
        doubles: { $sum: { $cond: [{ $eq: ['$matchType', 'DOUBLES'] }, 1, 0] } },
        forfeits: { $sum: { $cond: ['$forfeit', 1, 0] } },
      },
    },
  ]);
  const cancelled = await MatchModel.countDocuments({ status: 'CANCELLED', completedAt: { $gte: since } });
  const joins = await ActivityLogModel.countDocuments({ action: 'QUEUE_JOINED', timestamp: { $gte: since } });
  const buckets = await MatchModel.aggregate<{ _id: { day: string; hour: number }; n: number }>([
    { $match: { status: 'COMPLETED', completedAt: { $gte: since } } },
    {
      $group: {
        _id: {
          day: { $dateToString: { format: '%Y-%m-%d', date: '$completedAt', timezone: tz } },
          hour: { $hour: { date: '$completedAt', timezone: tz } },
        },
        n: { $sum: 1 },
      },
    },
  ]);
  const perDay = new Map<string, number>();
  const byHour = Array.from({ length: 24 }, () => 0);
  for (const b of buckets) {
    perDay.set(b._id.day, (perDay.get(b._id.day) ?? 0) + b.n);
    byHour[b._id.hour] = (byHour[b._id.hour] ?? 0) + b.n;
  }
  // One entry per calendar day in the office time zone, oldest first, zero-filled.
  const daily = Array.from({ length: opts.days }, (_, i) => {
    const date = dayKey(new Date(opts.now.getTime() - (opts.days - 1 - i) * 86_400_000), tz);
    return { date, matches: perDay.get(date) ?? 0 };
  });
  return {
    timezone: tz,
    daily,
    byHour,
    since,
    matchesCompleted: summary?.matches ?? 0,
    matchesCancelled: cancelled,
    averageDurationSeconds: summary?.avgDuration ? Math.round(summary.avgDuration) : null,
    singles: summary?.singles ?? 0,
    doubles: summary?.doubles ?? 0,
    forfeits: summary?.forfeits ?? 0,
    queueJoins: joins,
    leaderboard: await getLeaderboard(10),
  };
}
