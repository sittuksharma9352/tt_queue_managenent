import { detachPlayers } from '../domain/pairing.js';
import { forfeitWinnerSide } from '../domain/results.js';
import { assertMatchTransition } from '../domain/stateMachines.js';
import type { Side } from '../domain/types.js';
import { GameSessionModel } from '../models/GameSession.js';
import { TeamModel } from '../models/Team.js';
import { HttpError } from '../utils/httpError.js';
import { tryPlan } from './engine/allocation.js';
import { runLocked, type EngineDeps } from './engine/context.js';
import { cancelActiveMatch, completeActiveMatch, startMatch, type Scores } from './engine/lifecycle.js';
import { persistWaitingPartners, recordPartnerChanges, transitionEntries } from './engine/persist.js';
import {
  assertMatchVersion,
  entryOf,
  ids,
  loadNames,
  loadState,
  matchSnapshot,
  matchStatusOf,
  oid,
  requireActiveMatch,
  sideOf,
  waitingOf,
} from './engine/state.js';


// ---------------------------------------------------------------- player actions

/** A player reports the result. With confirmation enabled an admin must confirm it (not the opponent). */
export async function reportResult(
  deps: EngineDeps,
  userId: string,
  matchId: string,
  input: { winnerSide: Side; scores?: Scores | null },
): Promise<{ status: string }> {
  return runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const match = requireActiveMatch(state, matchId);
    const side = sideOf(match, userId);
    if (!side || !entryOf(state, userId)) throw HttpError.forbidden('Only players of this match can report the result');
    if (match.status !== 'IN_PROGRESS') throw new HttpError(409, 'INVALID_TRANSITION', `Cannot report a result while the match is ${match.status}`);
    if (input.scores) {
      const w = input.winnerSide === 'A' ? input.scores.teamA : input.scores.teamB;
      const l = input.winnerSide === 'A' ? input.scores.teamB : input.scores.teamA;
      if (w <= l) throw HttpError.badRequest('The winning side must have the higher score');
    }

    if (!(state.settings.queueConfiguration?.requireResultConfirmation ?? true)) {
      await completeActiveMatch(ctx, sessionId, input.winnerSide, { scores: input.scores ?? null, performedBy: userId });
      await tryPlan(ctx, sessionId);
      return { status: 'COMPLETED' };
    }

    assertMatchTransition('IN_PROGRESS', 'RESULT_PENDING');
    match.status = 'RESULT_PENDING';
    match.resultReport = {
      reportedBy: oid(userId),
      winnerSide: input.winnerSide,
      scores: input.scores ?? null,
      reportedAt: ctx.now,
      rejectedBy: null,
      rejectedAt: null,
    } as never;
    await match.save();

    ctx.log({ action: 'MATCH_RESULT_REPORTED', userId, sessionId, matchId: match._id, performedBy: userId, newState: input });
    ctx.emit('match:result-reported', { matchId: String(match._id), matchNumber: match.matchNumber, winnerSide: input.winnerSide, scores: input.scores ?? null });
    const score = input.scores ? ` (${input.scores.teamA}–${input.scores.teamB})` : '';
    ctx.notifyAdmins(`Match #${match.matchNumber}: team ${input.winnerSide} reported a win${score}. Please confirm or reject it.`, {
      kind: 'ADMIN_ACTION_REQUIRED',
      matchId: String(match._id),
    });
    return { status: 'RESULT_PENDING' };
  });
}

// ---------------------------------------------------------------- admin actions

/** Admin accepts the result a player reported: the match completes with exactly that result. */
export async function adminConfirmResult(deps: EngineDeps, adminId: string, matchId: string, version?: number) {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const match = requireActiveMatch(state, matchId);
    assertMatchVersion(match, version);
    const report = match.resultReport;
    if (match.status !== 'RESULT_PENDING' || !report) throw new HttpError(409, 'NO_PENDING_RESULT', 'There is no result waiting for confirmation');
    // Copy to a plain object: the subdocument has circular parent references.
    const scores = report.scores ? { teamA: report.scores.teamA, teamB: report.scores.teamB } : null;
    await completeActiveMatch(ctx, sessionId, report.winnerSide as Side, { scores, performedBy: adminId });
    await tryPlan(ctx, sessionId);
  });
}

/** Admin rejects a reported result: the match goes back to playing and the players report again. */
export async function adminRejectResult(deps: EngineDeps, adminId: string, matchId: string, version?: number) {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const match = requireActiveMatch(state, matchId);
    assertMatchVersion(match, version);
    const report = match.resultReport;
    if (match.status !== 'RESULT_PENDING' || !report) throw new HttpError(409, 'NO_PENDING_RESULT', 'There is no result waiting for confirmation');
    const rejected = { winnerSide: report.winnerSide, scores: report.scores ? { teamA: report.scores.teamA, teamB: report.scores.teamB } : null };
    assertMatchTransition('RESULT_PENDING', 'IN_PROGRESS');
    match.status = 'IN_PROGRESS';
    match.resultReport = null as never;
    await match.save();
    ctx.log({ action: 'MATCH_RESULT_REJECTED', sessionId, matchId: match._id, performedBy: adminId, previousState: rejected });
    ctx.emit('match:resumed', { matchId: String(match._id), matchNumber: match.matchNumber, reason: 'RESULT_REJECTED' });
    const players = [...ids(match.teamAPlayers), ...ids(match.teamBPlayers)].filter((id) => entryOf(state, id));
    ctx.notify(players, `An admin rejected the result reported for match #${match.matchNumber}. Keep playing and report it again.`, {
      kind: 'MATCH',
      matchId: String(match._id),
    });
  });
}

export async function adminStartMatch(deps: EngineDeps, adminId: string, matchId: string, version?: number) {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    assertMatchVersion(requireActiveMatch(state, matchId), version);
    await startMatch(ctx, sessionId, adminId);
  });
}

export async function adminDeclareWinner(
  deps: EngineDeps,
  adminId: string,
  matchId: string,
  input: { winnerSide: Side; scores?: Scores | null; version?: number },
) {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const match = requireActiveMatch(state, matchId);
    assertMatchVersion(match, input.version);
    if (match.status === 'READY') throw new HttpError(409, 'INVALID_TRANSITION', 'Start the match before declaring a winner');
    await completeActiveMatch(ctx, sessionId, input.winnerSide, { scores: input.scores ?? null, performedBy: adminId });
    await tryPlan(ctx, sessionId);
  });
}

export async function adminCancelMatch(deps: EngineDeps, adminId: string, matchId: string, input: { reason: string; version?: number }) {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    assertMatchVersion(requireActiveMatch(state, matchId), input.version);
    await cancelActiveMatch(ctx, sessionId, input.reason, adminId);
    await tryPlan(ctx, sessionId);
  });
}

/** Paused match: the side of the player who left loses. */
export async function adminForfeit(deps: EngineDeps, adminId: string, matchId: string, version?: number) {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const match = requireActiveMatch(state, matchId);
    assertMatchVersion(match, version);
    const withdrawn = ids(match.withdrawnPlayers);
    if (match.status !== 'PAUSED' || withdrawn.length === 0) {
      throw new HttpError(409, 'INVALID_TRANSITION', 'Forfeit is only possible for a paused match with a withdrawn player');
    }
    const sides = new Set(withdrawn.map((id) => sideOf(match, id)));
    if (sides.size > 1) throw new HttpError(409, 'BOTH_SIDES_WITHDREW', 'Players from both teams left. Cancel the match instead.');
    const winner = forfeitWinnerSide(matchSnapshot(match), withdrawn[0]!);
    await completeActiveMatch(ctx, sessionId, winner, { performedBy: adminId, forfeit: true });
    await tryPlan(ctx, sessionId);
  });
}

/** Paused match: replace a withdrawn player with a WAITING player and resume. */
export async function adminReplacePlayer(
  deps: EngineDeps,
  adminId: string,
  matchId: string,
  input: { outUserId: string; inUserId: string; version?: number },
) {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const match = requireActiveMatch(state, matchId);
    assertMatchVersion(match, input.version);
    if (match.status !== 'PAUSED') throw new HttpError(409, 'INVALID_TRANSITION', 'Only a paused match can have a player replaced');
    if (!ids(match.withdrawnPlayers).includes(input.outUserId)) throw HttpError.badRequest('That player has not withdrawn from this match');
    const incoming = entryOf(state, input.inUserId);
    if (!incoming || incoming.status !== 'WAITING') throw HttpError.badRequest('The replacement must be a player waiting in the queue');

    // Take the replacement out of the queue; their partner becomes unpaired (re-paired by tryPlan).
    const detached = detachPlayers(waitingOf(state), [input.inUserId], 'PARTNER_PROMOTED_TO_TABLE');
    await persistWaitingPartners(ctx, state, detached.players);
    await recordPartnerChanges(ctx, sessionId, detached.changes);

    const side = sideOf(match, input.outUserId)!;
    const key = side === 'A' ? 'teamAPlayers' : 'teamBPlayers';
    const teamId = side === 'A' ? match.teamA : match.teamB;
    const newPlayers = ids(match[key]).map((id) => (id === input.outUserId ? input.inUserId : id));
    match[key] = newPlayers.map(oid) as never;
    match.withdrawnPlayers = ids(match.withdrawnPlayers).filter((id) => id !== input.outUserId).map(oid) as never;
    if (!ids(match.checkIns).includes(input.inUserId)) match.checkIns.push(oid(input.inUserId));
    const mate = newPlayers.find((id) => id !== input.inUserId) ?? null;

    // The state machine has no WAITING → ON_TABLE edge: go through CALLED explicitly.
    await transitionEntries(ctx, state, [input.inUserId], 'CALLED', { teamId, partnerId: mate ? oid(mate) : null, calledAt: ctx.now });
    await transitionEntries(ctx, state, [input.inUserId], 'ON_TABLE', { checkedInAt: ctx.now });
    await TeamModel.updateOne({ _id: teamId }, { $set: { players: newPlayers.map(oid) } }, { session: ctx.session });

    // If a champion was replaced, the replacement joins the champion side.
    const champs = ids(state.gs.currentPlayers);
    if (champs.includes(input.outUserId)) {
      await GameSessionModel.updateOne(
        { _id: sessionId },
        { $set: { currentPlayers: champs.map((id) => (id === input.outUserId ? input.inUserId : id)).map(oid) } },
        { session: ctx.session },
      );
    }

    let resumed = false;
    if (match.withdrawnPlayers.length === 0) {
      assertMatchTransition(matchStatusOf(match), 'IN_PROGRESS');
      match.status = 'IN_PROGRESS';
      match.pauseReason = null;
      resumed = true;
    }
    await match.save();

    const names = await loadNames([input.outUserId, input.inUserId], ctx.session);
    ctx.log({
      action: 'PLAYER_REPLACED',
      sessionId,
      matchId: match._id,
      performedBy: adminId,
      previousState: { userId: input.outUserId },
      newState: { userId: input.inUserId },
    });
    if (resumed) {
      ctx.log({ action: 'MATCH_RESUMED', sessionId, matchId: match._id, performedBy: adminId });
      ctx.emit('match:resumed', { matchId: String(match._id), matchNumber: match.matchNumber });
    }
    ctx.notify([input.inUserId], `You replace ${names.get(input.outUserId) ?? 'a player'} in match #${match.matchNumber}. Go to the table now!`, {
      kind: 'MATCH_READY',
      matchId: String(match._id),
    });
    if (mate) ctx.notify([mate], `Your new partner is ${names.get(input.inUserId) ?? 'a new player'}`, { kind: 'PARTNER' });
    await tryPlan(ctx, sessionId);
  });
}

