import { drawPartner, recordAutoPick } from './autoPick.js';
import type { Types } from 'mongoose';
import { findLoneTurn } from '../../domain/pairing.js';
import { applyMatchResult, playersReturningOnCancel } from '../../domain/results.js';
import { assertMatchTransition } from '../../domain/stateMachines.js';
import type { Side } from '../../domain/types.js';
import { GameSessionModel } from '../../models/GameSession.js';
import { QueueEntryModel } from '../../models/QueueEntry.js';
import { TeamModel } from '../../models/Team.js';
import { UserModel } from '../../models/User.js';
import { HttpError } from '../../utils/httpError.js';
import type { TxContext } from './context.js';
import { enqueueUser, transitionEntries } from './persist.js';
import {
  entryOf,
  ids,
  loadNames,
  loadState,
  matchPlayers,
  matchSnapshot,
  matchStatusOf,
  oid,
  requireActiveMatch,
  waitingOf,
  type TableState,
} from './state.js';

export interface Scores {
  teamA: number;
  teamB: number;
}

async function matchSummary(ctx: TxContext, state: TableState) {
  const match = requireActiveMatch(state);
  const names = await loadNames(matchPlayers(match), ctx.session);
  const toPlayers = (list: string[]) => list.map((id) => ({ id, name: names.get(id) ?? 'Player' }));
  return {
    matchId: String(match._id),
    matchNumber: match.matchNumber,
    matchType: match.matchType,
    status: match.status,
    championSide: match.championSide ?? null,
    teamA: toPlayers(ids(match.teamAPlayers)),
    teamB: toPlayers(ids(match.teamBPlayers)),
  };
}

/** READY → IN_PROGRESS. Called players move from CALLED to ON_TABLE. */
export async function startMatch(ctx: TxContext, sessionId: Types.ObjectId, performedBy: string | null): Promise<void> {
  const state = await loadState(ctx, sessionId);
  const match = requireActiveMatch(state);
  if (match.status !== 'READY') throw new HttpError(409, 'INVALID_TRANSITION', `Match is ${match.status}, not READY`);
  assertMatchTransition('READY', 'IN_PROGRESS');

  const called = matchPlayers(match).filter((id) => entryOf(state, id)?.status === 'CALLED');
  await transitionEntries(ctx, state, called, 'ON_TABLE');
  match.status = 'IN_PROGRESS';
  match.startedAt = ctx.now;
  await match.save();

  ctx.log({ action: 'MATCH_STARTED', sessionId, matchId: match._id, performedBy });
  ctx.emit('match:started', await matchSummary(ctx, state));
}

/**
 * Challengers go back to WAITING with their ORIGINAL queue number. A doubles pair returning
 * together stays paired; a returning player whose teammate is gone becomes unpaired.
 */
async function returnToQueue(ctx: TxContext, state: TableState, returning: readonly string[]) {
  const match = requireActiveMatch(state);
  const sides = [ids(match.teamAPlayers), ids(match.teamBPlayers)];
  for (const id of returning) {
    const side = sides.find((s) => s.includes(id)) ?? [];
    const mate = side.find((x) => x !== id && returning.includes(x)) ?? null;
    await transitionEntries(ctx, state, [id], 'WAITING', {
      teamId: null,
      calledAt: null,
      partnerId: mate ? oid(mate) : null,
    });
  }
}

/** Cancels the active match. Champions keep the table; challengers keep their queue priority. */
export async function cancelActiveMatch(
  ctx: TxContext,
  sessionId: Types.ObjectId,
  reason: string,
  performedBy: string | null,
): Promise<void> {
  const state = await loadState(ctx, sessionId);
  const match = requireActiveMatch(state);
  assertMatchTransition(matchStatusOf(match), 'CANCELLED');
  const summary = await matchSummary(ctx, state);
  const snap = matchSnapshot(match);
  const isActive = (id: string) => !!entryOf(state, id);

  const returning = playersReturningOnCancel(snap).filter(isActive);
  await returnToQueue(ctx, state, returning);

  const gsUpdate: Record<string, unknown> = { currentMatchId: null };
  if (snap.championSide) {
    const champSide = snap.championSide === 'A' ? snap.teamA : snap.teamB;
    const remaining = champSide.filter(isActive);
    if (remaining.length !== champSide.length) {
      gsUpdate.currentPlayers = remaining.map(oid);
      gsUpdate.championTeamId = null;
      if (remaining.length === 0) Object.assign(gsUpdate, { championFormat: null, championStreak: 0 });
    }
  }
  await GameSessionModel.updateOne({ _id: sessionId }, { $set: gsUpdate }, { session: ctx.session });

  const challengerTeams = snap.championSide === 'A' ? [match.teamB] : snap.championSide === 'B' ? [match.teamA] : [match.teamA, match.teamB];
  await TeamModel.updateMany({ _id: { $in: challengerTeams } }, { $set: { teamStatus: 'CANCELLED' } }, { session: ctx.session });
  if (snap.championSide) {
    const champTeam = snap.championSide === 'A' ? match.teamA : match.teamB;
    await TeamModel.updateOne({ _id: champTeam }, { $set: { teamStatus: 'CHAMPION' } }, { session: ctx.session });
  }

  match.status = 'CANCELLED';
  match.cancelReason = reason;
  match.completedAt = ctx.now;
  await match.save();

  ctx.log({ action: 'MATCH_CANCELLED', sessionId, matchId: match._id, performedBy, message: reason });
  ctx.emit('match:cancelled', { ...summary, status: 'CANCELLED', reason });
  ctx.notify(returning, `Match #${match.matchNumber} was cancelled. You keep your place in the queue.`, { kind: 'MATCH' });
}

/**
 * Completes the active match with the winner-stays rule: winners keep the table, losers leave
 * (optionally re-queued), streak limit retires champions. Updates player statistics.
 */
export async function completeActiveMatch(
  ctx: TxContext,
  sessionId: Types.ObjectId,
  winnerSide: Side,
  opts: { scores?: Scores | null; performedBy: string | null; forfeit?: boolean },
): Promise<void> {
  const state = await loadState(ctx, sessionId);
  const match = requireActiveMatch(state);
  assertMatchTransition(matchStatusOf(match), 'COMPLETED');
  if (opts.scores) {
    const w = winnerSide === 'A' ? opts.scores.teamA : opts.scores.teamB;
    const l = winnerSide === 'A' ? opts.scores.teamB : opts.scores.teamA;
    if (w <= l) throw HttpError.badRequest('The winning side must have the higher score');
  }

  const summary = await matchSummary(ctx, state);
  const snap = matchSnapshot(match);
  const qc = state.settings.queueConfiguration;
  const outcome = applyMatchResult(snap, winnerSide, state.gs.championStreak ?? 0, {
    winnerStreakLimit: state.settings.winnerStreakLimit ?? null,
    autoRequeueLosers: qc?.autoRequeueLosers ?? true,
    requeueRetiredChampions: qc?.requeueRetiredChampions ?? true,
  });
  const isActive = (id: string) => !!entryOf(state, id);
  const winnerTeamId = winnerSide === 'A' ? match.teamA : match.teamB;
  const loserTeamId = winnerSide === 'A' ? match.teamB : match.teamA;
  const startedAt = match.startedAt ?? match.readyAt ?? ctx.now;

  match.status = 'COMPLETED';
  match.winnerSide = winnerSide;
  match.winnerTeam = winnerTeamId;
  match.scores = opts.scores ?? null;
  match.completedAt = ctx.now;
  match.durationSeconds = Math.max(0, Math.round((ctx.now.getTime() - startedAt.getTime()) / 1000));
  match.forfeit = !!opts.forfeit;
  await match.save();

  await transitionEntries(ctx, state, outcome.losers.filter(isActive), 'LOST', {
    exitReason: opts.forfeit ? `Lost match #${match.matchNumber} by forfeit` : `Lost match #${match.matchNumber}`,
    teamId: null,
    partnerId: null,
  });
  await transitionEntries(ctx, state, outcome.retired.filter(isActive), 'RETIRED', {
    exitReason: `Reached the winner streak limit (${state.settings.winnerStreakLimit ?? '-'})`,
    teamId: null,
    partnerId: null,
  });

  const champs = outcome.champions ? outcome.champions.players.filter(isActive) : [];
  const intact = !!outcome.champions && champs.length === outcome.champions.players.length;
  await GameSessionModel.updateOne(
    { _id: sessionId },
    {
      $set: {
        currentPlayers: champs.map(oid),
        championFormat: champs.length > 0 ? outcome.champions!.format : null,
        championStreak: champs.length > 0 ? outcome.champions!.streak : 0,
        championTeamId: champs.length > 0 && intact ? winnerTeamId : null,
        currentMatchId: null,
      },
    },
    { session: ctx.session },
  );
  for (const id of champs) {
    const mate = champs.find((x) => x !== id) ?? null;
    await QueueEntryModel.updateOne(
      { sessionId, userId: oid(id), active: true },
      { $set: { teamId: intact ? winnerTeamId : null, partnerId: mate ? oid(mate) : null } },
      { session: ctx.session },
    );
  }

  const streak = outcome.champions?.streak ?? (match.championSide === winnerSide ? (state.gs.championStreak ?? 0) + 1 : 1);
  await TeamModel.updateOne(
    { _id: winnerTeamId },
    { $set: { teamStatus: outcome.retired.length > 0 ? 'RETIRED' : 'CHAMPION', streak } },
    { session: ctx.session },
  );
  await TeamModel.updateOne({ _id: loserTeamId }, { $set: { teamStatus: 'LOST' } }, { session: ctx.session });

  // Player statistics (all players of the match, including anyone who withdrew).
  await UserModel.bulkWrite(
    [
      {
        updateMany: {
          filter: { _id: { $in: outcome.winners.map(oid) } },
          update: [
            {
              $set: {
                totalMatches: { $add: [{ $ifNull: ['$totalMatches', 0] }, 1] },
                totalWins: { $add: [{ $ifNull: ['$totalWins', 0] }, 1] },
                currentStreak: { $add: [{ $ifNull: ['$currentStreak', 0] }, 1] },
                bestStreak: { $max: [{ $ifNull: ['$bestStreak', 0] }, { $add: [{ $ifNull: ['$currentStreak', 0] }, 1] }] },
              },
            },
          ],
        },
      },
      {
        updateMany: {
          filter: { _id: { $in: outcome.losers.map(oid) } },
          update: { $inc: { totalMatches: 1 }, $set: { currentStreak: 0 } },
        },
      },
    ],
    { session: ctx.session },
  );

  // Re-queue (losers if enabled, retired champions if enabled) at the END of the queue.
  const requeueable = await UserModel.find({ _id: { $in: outcome.requeue.map(oid) }, accountStatus: 'ACTIVE' })
    .select('_id')
    .session(ctx.session)
    .lean();
  const allowed = new Set(requeueable.map((u) => String(u._id)));
  const requeued: string[] = [];
  // The first one back becomes the partner of a player whose turn is waiting for one: draw lots.
  let order = [...outcome.requeue];
  const losers = order.filter((id) => allowed.has(id) && outcome.losers.includes(id));
  if (losers.length > 0 && findLoneTurn(waitingOf(state))) {
    const picked = drawPartner(state, losers);
    order = [picked, ...order.filter((id) => id !== picked)];
    await recordAutoPick(ctx, state, picked);
  }
  for (const id of order) {
    if (!allowed.has(id)) continue;
    await enqueueUser(ctx, sessionId, id, null);
    requeued.push(id);
  }

  const winnerNames = (winnerSide === 'A' ? summary.teamA : summary.teamB).map((p) => p.name);
  ctx.log({
    action: 'MATCH_COMPLETED',
    sessionId,
    matchId: match._id,
    performedBy: opts.performedBy,
    newState: { winnerSide, scores: opts.scores ?? null, forfeit: !!opts.forfeit, streak },
  });
  ctx.log({ action: 'WINNER_DECLARED', sessionId, matchId: match._id, performedBy: opts.performedBy, message: winnerNames.join(' & ') });
  for (const id of outcome.retired) {
    ctx.log({ action: 'CHAMPION_RETIRED', userId: id, sessionId, matchId: match._id, newState: { streak } });
  }

  const payload = {
    ...summary,
    status: 'COMPLETED',
    winnerSide,
    winners: winnerNames,
    scores: opts.scores ?? null,
    forfeit: !!opts.forfeit,
    streak,
    durationSeconds: match.durationSeconds,
    retired: outcome.retired.length > 0,
  };
  ctx.emit('winner:declared', payload);
  ctx.emit('match:completed', payload);
  ctx.notify(
    outcome.losers.filter((id) => !requeued.includes(id)),
    `Match #${match.matchNumber} is over. Scan the QR code again to rejoin the queue.`,
    { kind: 'MATCH' },
  );
  ctx.notify(requeued, 'You have been added back to the end of the queue.', { kind: 'QUEUE' });
  if (outcome.retired.length === 0) {
    ctx.notify(champs, `You won! You stay on the table (streak ${streak}).`, { kind: 'MATCH' });
  } else {
    ctx.notify(outcome.retired, `You reached the streak limit of ${state.settings.winnerStreakLimit}. Great run!`, { kind: 'MATCH' });
  }
}
