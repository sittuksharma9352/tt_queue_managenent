import { findLoneTurn, getTeams } from '../domain/pairing.js';
import type { EntryStatus, Side, WaitingPlayer } from '../domain/types.js';
import { GameSessionModel } from '../models/GameSession.js';
import { MatchModel } from '../models/Match.js';
import { QueueEntryModel } from '../models/QueueEntry.js';
import { UserModel } from '../models/User.js';
import type { EngineDeps } from './engine/context.js';
import { isRequestOpen, offerCandidates, SWITCH_REQUEST_TTL_MS } from './partnerSwitchService.js';
import { getController } from './controllerService.js';
import { getSettings } from './settingsService.js';

/**
 * Read models for dashboards. Plain reads (no lock): they may be a few ms behind a running
 * transaction, and clients refetch on every `queue:updated` event anyway.
 */

interface PlayerRef {
  id?: string;
  name: string;
}

const str = (x: unknown) => String(x);

async function nameMap(userIds: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Map();
  const users = await UserModel.find({ _id: { $in: unique } }).select('name').lean();
  return new Map(users.map((u) => [String(u._id), u.name]));
}

export async function getTableView(deps: EngineDeps, opts: { includeIds: boolean }) {
  const settings = await getSettings();
  const timeoutSec = settings.queueConfiguration?.checkInTimeoutSeconds ?? 120;
  const gs = await GameSessionModel.findOne({ tableId: deps.tableId, status: 'OPEN' }).lean();

  const recent = await MatchModel.find({ status: 'COMPLETED' }).sort({ completedAt: -1 }).limit(5).lean();
  const [entries, match] = gs
    ? await Promise.all([
        QueueEntryModel.find({ sessionId: gs._id, active: true }).lean(),
        MatchModel.findOne({ sessionId: gs._id, active: true }).lean(),
      ])
    : [[], null];

  const names = await nameMap([
    ...entries.map((e) => str(e.userId)),
    ...(match ? [...match.teamAPlayers, ...match.teamBPlayers].map(str) : []),
    ...recent.flatMap((m) => [...m.teamAPlayers, ...m.teamBPlayers].map(str)),
    ...(gs?.currentPlayers ?? []).map(str),
  ]);
  const ref = (id: string): PlayerRef => (opts.includeIds ? { id, name: names.get(id) ?? 'Player' } : { name: names.get(id) ?? 'Player' });

  const waiting = entries
    .filter((e) => e.status === 'WAITING')
    .map((e) => ({ userId: str(e.userId), queueNumber: e.queueNumber, partnerId: e.partnerId ? str(e.partnerId) : null }));
  const { teams, unpaired } = getTeams(waiting);
  const groups = [
    ...teams.map((t) => ({ priority: t.priority, players: t.players, complete: true })),
    ...unpaired.map((p) => ({ priority: p.queueNumber, players: [p], complete: false })),
  ].sort((a, b) => a.priority - b.priority);

  const upcoming = groups.map((g, i) => ({
    position: i + 1,
    complete: g.complete,
    players: g.players.map((p) => ({ ...ref(p.userId), queueNumber: p.queueNumber })),
  }));

  const currentMatch = match
    ? {
        ...(opts.includeIds ? { id: str(match._id), version: match.__v } : {}),
        matchNumber: match.matchNumber,
        matchType: match.matchType,
        status: match.status,
        championSide: (match.championSide as Side | null) ?? null,
        teamA: match.teamAPlayers.map((id) => ref(str(id))),
        teamB: match.teamBPlayers.map((id) => ref(str(id))),
        checkedIn: match.checkIns.map((id) => ref(str(id))),
        readyAt: match.readyAt,
        checkInDeadline: match.status === 'READY' && match.readyAt ? new Date(match.readyAt.getTime() + timeoutSec * 1000) : null,
        startedAt: match.startedAt,
        pauseReason: match.pauseReason,
        ...(opts.includeIds
          ? {
              withdrawn: match.withdrawnPlayers.map((id) => ref(str(id))),
              resultReport: match.resultReport
                ? {
                    reportedBy: ref(str(match.resultReport.reportedBy)),
                    winnerSide: match.resultReport.winnerSide,
                    scores: match.resultReport.scores ? { teamA: match.resultReport.scores.teamA, teamB: match.resultReport.scores.teamB } : null,
                    reportedAt: match.resultReport.reportedAt,
                  }
                : null,
            }
          : {}),
      }
    : null;

  const champions =
    gs && gs.currentPlayers.length > 0
      ? { players: gs.currentPlayers.map((id) => ref(str(id))), format: gs.championFormat, streak: gs.championStreak }
      : null;

  const controller = await getController(deps);
  return {
    session: gs ? { status: gs.status, openedAt: gs.openedAt } : null,
    controller: controller ? (opts.includeIds ? controller : { name: controller.name }) : null,
    currentMatch,
    champions,
    nextUp: upcoming.filter((g) => g.complete).slice(0, 1)[0] ?? null,
    upcoming,
    waitingCount: waiting.length,
    recentResults: recent.map((m) => ({
      matchNumber: m.matchNumber,
      matchType: m.matchType,
      teamA: m.teamAPlayers.map((id) => ref(str(id))),
      teamB: m.teamBPlayers.map((id) => ref(str(id))),
      winnerSide: m.winnerSide,
      scores: m.scores ?? null,
      forfeit: m.forfeit,
      completedAt: m.completedAt,
      durationSeconds: m.durationSeconds,
    })),
    settings: {
      allowSingles: settings.allowSingles,
      allowManualAssignment: settings.allowManualAssignment,
      winnerStreakLimit: settings.winnerStreakLimit ?? null,
      checkInTimeoutSeconds: timeoutSec,
    },
    serverTime: deps.now(),
  };
}

/** Everything a player needs on their dashboard: position, partner, opponents, match status. */
export async function getMyStatus(deps: EngineDeps, userId: string) {
  const entry = await QueueEntryModel.findOne({ userId, active: true }).lean();
  const user = await UserModel.findById(userId).select('totalWins totalMatches currentStreak bestStreak').lean();
  const stats = {
    totalWins: user?.totalWins ?? 0,
    totalMatches: user?.totalMatches ?? 0,
    currentStreak: user?.currentStreak ?? 0,
    bestStreak: user?.bestStreak ?? 0,
  };
  if (!entry) return { status: 'NOT_IN_QUEUE' as const, stats };

  const settings = await getSettings();
  const timeoutSec = settings.queueConfiguration?.checkInTimeoutSeconds ?? 120;
  const [gs, match, waitingRaw] = await Promise.all([
    GameSessionModel.findById(entry.sessionId).lean(),
    MatchModel.findOne({ sessionId: entry.sessionId, active: true }).lean(),
    QueueEntryModel.find({ sessionId: entry.sessionId, active: true, status: 'WAITING' }).lean(),
  ]);

  const inMatch = !!match && [...match.teamAPlayers, ...match.teamBPlayers].map(str).includes(userId);
  const names = await nameMap([
    ...(entry.partnerId ? [str(entry.partnerId)] : []),
    ...(match ? [...match.teamAPlayers, ...match.teamBPlayers].map(str) : []),
  ]);
  const ref = (id: string) => ({ id, name: names.get(id) ?? 'Player' });

  let position: number | null = null;
  let groupsAhead: number | null = null;
  let playersAhead: number | null = null;
  let playersBehind: number | null = null;
  let partnerSwitch: Awaited<ReturnType<typeof switchView>> = null;
  let afterIds: string[] = []; // the group whose turn comes right before mine
  if (entry.status === 'WAITING') {
    const waiting = waitingRaw.map((e) => ({ userId: str(e.userId), queueNumber: e.queueNumber, partnerId: e.partnerId ? str(e.partnerId) : null }));
    const { teams, unpaired } = getTeams(waiting);
    const groups = [
      ...teams.map((t) => ({ priority: t.priority, members: t.players.map((p) => p.userId) })),
      ...unpaired.map((p) => ({ priority: p.queueNumber, members: [p.userId] })),
    ].sort((a, b) => a.priority - b.priority);
    partnerSwitch = await switchView(deps.now(), userId, groups, waitingRaw, waiting);
    const idx = groups.findIndex((g) => g.members.includes(userId));
    position = idx + 1;
    groupsAhead = idx;
    playersAhead = groups.slice(0, idx).reduce((n, g) => n + g.members.length, 0);
    playersBehind = groups.slice(idx + 1).reduce((n, g) => n + g.members.length, 0);
    afterIds = idx > 0 ? groups[idx - 1]!.members : [];
  }
  const afterNames = await nameMap(afterIds);
  // Nobody ahead in the queue: my turn comes after the match on the table now.
  const onTableNow = match ? [...match.teamAPlayers, ...match.teamBPlayers].map(str) : [];
  const tableNames = !afterIds.length && entry.status === 'WAITING' ? await nameMap(onTableNow) : new Map<string, string>();
  const turnAfter =
    entry.status !== 'WAITING'
      ? null
      : afterIds.length
        ? { kind: 'QUEUE' as const, players: afterIds.map((id) => ({ id, name: afterNames.get(id) ?? 'Player' })) }
        : match
          ? { kind: 'CURRENT_MATCH' as const, players: onTableNow.map((id) => ({ id, name: tableNames.get(id) ?? 'Player' })) }
          : { kind: 'NOBODY' as const, players: [] };

  let matchView = null;
  if (match && inMatch) {
    const mySide: Side = match.teamAPlayers.map(str).includes(userId) ? 'A' : 'B';
    const mine = (mySide === 'A' ? match.teamAPlayers : match.teamBPlayers).map(str);
    const theirs = (mySide === 'A' ? match.teamBPlayers : match.teamAPlayers).map(str);
    const report = match.resultReport;
    const reporterSide = report ? (match.teamAPlayers.map(str).includes(str(report.reportedBy)) ? 'A' : 'B') : null;
    matchView = {
      id: str(match._id),
      version: match.__v,
      matchNumber: match.matchNumber,
      matchType: match.matchType,
      status: match.status,
      mySide,
      isChampionSide: match.championSide === mySide,
      teammates: mine.filter((id) => id !== userId).map(ref),
      opponents: theirs.map(ref),
      checkedIn: match.checkIns.map(str).includes(userId),
      checkInDeadline: match.status === 'READY' && match.readyAt ? new Date(match.readyAt.getTime() + timeoutSec * 1000) : null,
      startedAt: match.startedAt,
      resultReport: report ? { winnerSide: report.winnerSide, scores: report.scores ?? null, reportedBySide: reporterSide } : null,
    };
  }

  const wait = entry.status === 'WAITING' ? await estimateWait(deps.now(), match, groupsAhead ?? 0) : null;

  const isChampion = !!gs && gs.currentPlayers.map(str).includes(userId);
  return {
    status: entry.status as EntryStatus,
    queueNumber: entry.queueNumber,
    joinedAt: entry.joinedAt,
    position,
    groupsAhead,
    playersAhead,
    playersBehind,
    turnAfter,
    /** Rough time until my match starts (null when not waiting). */
    estimatedStartAt: wait?.startAt ?? null,
    averageMatchSeconds: wait?.averageMatchSeconds ?? null,
    partner: matchView ? (matchView.teammates[0] ?? null) : entry.partnerId ? ref(str(entry.partnerId)) : null,
    match: matchView,
    /** Who I can ask to be my partner, and open requests (null when switching isn't possible). */
    partnerSwitch,
    isChampion,
    championStreak: isChampion ? gs!.championStreak : 0,
    /** Admin made me the match controller (only while I'm in the queue / playing). */
    isController: !!gs?.controllerId && str(gs.controllerId) === userId,
    stats,
  };
}

interface SwitchEntry {
  userId: unknown;
  switchRequestTo?: unknown;
  switchRequestAt?: Date | null;
  switchDeclinedBy?: unknown[] | null;
  offerNotFor?: unknown[] | null;
}

/** Partner switching for one waiting player. A new pair always plays at the later of the two turns. */
async function switchView(now: Date, userId: string, groups: Array<{ members: string[] }>, entries: SwitchEntry[], waiting: WaitingPlayer[]) {
  const myIdx = groups.findIndex((g) => g.members.includes(userId));
  if (myIdx < 0) return null;
  const lone = findLoneTurn(waiting);
  // I keep my turn without a partner: the players behind me are being asked.
  if (lone?.userId === userId) return { seeking: true, offer: null, options: [], sent: null, received: [] };
  const mine = entries.find((e) => str(e.userId) === userId);
  const declined = (mine?.switchDeclinedBy ?? []).map(str);
  const names = await nameMap(groups.flatMap((g) => g.members));
  const others = groups.flatMap((g, i) =>
    i === myIdx || (lone !== null && g.members.includes(lone.userId))
      ? []
      : g.members.map((id) => ({
          id,
          name: names.get(id) ?? 'Player',
          turn: i + 1,
          newTurn: Math.max(i, myIdx) + 1,
        })),
  );
  const expiresInMs = (at: Date) => Math.max(0, SWITCH_REQUEST_TTL_MS - (now.getTime() - at.getTime()));
  const sentTo = isRequestOpen(mine?.switchRequestAt, now) ? others.find((o) => o.id === str(mine!.switchRequestTo)) : undefined;
  const notFor = lone ? (entries.find((e) => str(e.userId) === lone.userId)?.offerNotFor ?? []).map(str) : [];
  return {
    seeking: false,
    /** A partnerless player ahead of me: I may take the free place on their turn. */
    offer:
      lone && offerCandidates(waiting, lone, notFor).includes(userId)
        ? { id: lone.userId, name: names.get(lone.userId) ?? 'Player', turn: groups.findIndex((g) => g.members.includes(lone.userId)) + 1 }
        : null,
    options: others.map((o) => ({ ...o, declined: declined.includes(o.id) })),
    sent: sentTo ? { ...sentTo, expiresInMs: expiresInMs(mine!.switchRequestAt!) } : null,
    received: entries
      .filter((e) => e.switchRequestTo && str(e.switchRequestTo) === userId && isRequestOpen(e.switchRequestAt, now))
      .flatMap((e) => {
        const from = others.find((o) => o.id === str(e.userId));
        return from ? [{ ...from, expiresInMs: expiresInMs(e.switchRequestAt!) }] : [];
      }),
  };
}

/** Used until there are enough finished matches to learn from (a match takes ~5–7 minutes). */
export const DEFAULT_MATCH_SECONDS = 6 * 60;

/**
 * When will a waiting player's match roughly start? The match on the table finishes after about one
 * average match (minus the time it has already been running), then every group ahead of me plays
 * one match first (winner stays: each challenger group takes one match).
 */
export async function estimateWait(
  now: Date,
  match: { status: string; startedAt?: Date | null } | null,
  groupsAhead: number,
): Promise<{ startAt: Date; averageMatchSeconds: number }> {
  const recent = await MatchModel.find({ status: 'COMPLETED', forfeit: { $ne: true }, durationSeconds: { $gt: 30 } })
    .sort({ completedAt: -1 })
    .limit(10)
    .select('durationSeconds')
    .lean();
  const avg =
    recent.length >= 3
      ? Math.min(20 * 60, Math.max(2 * 60, Math.round(recent.reduce((s, m) => s + (m.durationSeconds ?? 0), 0) / recent.length)))
      : DEFAULT_MATCH_SECONDS;
  let current = 0;
  if (match) {
    if (match.status === 'IN_PROGRESS' && match.startedAt) {
      const elapsed = (now.getTime() - match.startedAt.getTime()) / 1000;
      current = Math.max(60, avg - elapsed); // running over time: assume about a minute more
    } else if (match.status === 'RESULT_PENDING') current = 30;
    else current = avg; // READY / PAUSED / DISPUTED: count a full match
  }
  const seconds = Math.round(current + groupsAhead * avg);
  return { startAt: new Date(now.getTime() + seconds * 1000), averageMatchSeconds: avg };
}
