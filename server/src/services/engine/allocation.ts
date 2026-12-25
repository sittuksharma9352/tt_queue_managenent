import type { Types } from 'mongoose';
import { drawPartner, recordAutoPick } from './autoPick.js';
import { fillLoneTurn, findLoneTurn, pairUnpaired } from '../../domain/pairing.js';
import { planNextMatch, type PlannedMatch } from '../../domain/planner.js';
import type { PartnerChange } from '../../domain/types.js';
import { nextSequence } from '../../models/Counter.js';
import { GameSessionModel } from '../../models/GameSession.js';
import { MatchModel } from '../../models/Match.js';
import { QueueEntryModel } from '../../models/QueueEntry.js';
import { TeamModel } from '../../models/Team.js';
import type { TxContext } from './context.js';
import { playersReturningOnCancel } from '../../domain/results.js';
import { cancelActiveMatch, startMatch } from './lifecycle.js';
import { persistQueueNumbers, persistWaitingPartners, recordPartnerChanges, transitionEntries } from './persist.js';
import { championsOf, entryOf, ids, loadNames, loadState, matchSnapshot, oid, waitingOf, type TableState } from './state.js';

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Normalizes pairing and, if the table is free, forms the next match. Call it once at the end
 * of every operation, AFTER all other state changes (never in the middle of a batch).
 */
export async function tryPlan(ctx: TxContext, sessionId: Types.ObjectId): Promise<void> {
  let state = await loadState(ctx, sessionId);
  if (state.gs.status === 'OPEN' && (await upgradeReadySinglesIfPossible(ctx, state))) {
    state = await loadState(ctx, sessionId);
  }
  if (state.gs.status !== 'OPEN' || state.match) {
    // Even while a match runs, unpaired waiting players must be paired (e.g. new joiners).
    await normalizePairs(ctx, state);
    return;
  }
  if (await normalizePairs(ctx, state)) state = await loadState(ctx, sessionId);

  // A switch left someone alone, nobody agreed to join them and their turn is here: draw someone.
  const lone = findLoneTurn(waitingOf(state));
  const mustFill = !!lone && !!entryOf(state, lone.userId)?.leftBySwitch;
  const championCount = championsOf(state)?.players.length ?? 0;
  const drawFrom = state;
  const filled = !mustFill || championCount === 1 ? null : fillLoneTurn(waitingOf(state), championCount === 2 ? 1 : 2, (c) => drawPartner(drawFrom, c));
  if (filled) {
    await persistWaitingPartners(ctx, state, filled.players);
    await persistQueueNumbers(ctx, state, filled.players);
    await recordPartnerChanges(ctx, sessionId, filled.changes);
    await recordAutoPick(ctx, state, filled.changes[0]!.newPartnerId!);
    state = await loadState(ctx, sessionId);
  }

  const plan = planNextMatch({
    champions: championsOf(state),
    waiting: waitingOf(state),
    allowSingles: state.settings.allowSingles ?? true,
  });
  if (plan.kind === 'WAIT') return;
  await createMatch(ctx, state, plan.match);
}

/**
 * "If 4 or more players are available, prioritize doubles": a SINGLES match that has not
 * started yet is re-formed as DOUBLES as soon as enough players are available. Its players go
 * back with their original queue numbers, so nobody loses priority.
 */
async function upgradeReadySinglesIfPossible(ctx: TxContext, state: TableState): Promise<boolean> {
  const match = state.match;
  if (!match || match.status !== 'READY' || match.matchType !== 'SINGLES') return false;
  const returning = playersReturningOnCancel(matchSnapshot(match));
  const hypotheticalWaiting = [
    ...waitingOf(state),
    ...returning.map((id) => ({ userId: id, queueNumber: entryOf(state, id)!.queueNumber, partnerId: null })),
  ];
  const plan = planNextMatch({
    champions: championsOf(state),
    waiting: hypotheticalWaiting,
    allowSingles: state.settings.allowSingles ?? true,
  });
  if (plan.kind !== 'MATCH' || plan.match.matchType !== 'DOUBLES') return false;
  await cancelActiveMatch(ctx, state.gs._id, 'Upgraded to doubles: more players arrived', null);
  return true;
}

async function normalizePairs(ctx: TxContext, state: TableState): Promise<boolean> {
  const norm = pairUnpaired(waitingOf(state));
  if (norm.changes.length === 0) return false;
  await persistWaitingPartners(ctx, state, norm.players);
  await recordPartnerChanges(ctx, state.gs._id, norm.changes);
  return true;
}

async function createMatch(ctx: TxContext, state: TableState, plan: PlannedMatch): Promise<void> {
  const s = ctx.session;
  const gs = state.gs;
  const champions = ids(gs.currentPlayers);
  const matchNumber = await nextSequence(`match:${String(gs._id)}`, s);

  // Team A: reuse the champion team document when its composition is unchanged.
  let teamAId: Types.ObjectId | null = null;
  let newChampionTeam = false;
  if (plan.championSide === 'A' && gs.championTeamId) {
    const champTeam = await TeamModel.findById(gs.championTeamId).session(s).lean();
    if (champTeam && sameSet(ids(champTeam.players), plan.teamA)) teamAId = champTeam._id;
  }
  if (!teamAId) {
    const [t] = await TeamModel.create(
      [
        {
          sessionId: gs._id,
          players: plan.teamA.map(oid),
          matchType: plan.matchType,
          streak: plan.championSide === 'A' ? gs.championStreak ?? 0 : 0,
        },
      ],
      { session: s },
    );
    teamAId = t!._id;
    newChampionTeam = plan.championSide === 'A';
  }
  const [teamB] = await TeamModel.create([{ sessionId: gs._id, players: plan.teamB.map(oid), matchType: plan.matchType }], {
    session: s,
  });

  // Champions are already at the table; called players who checked in earlier (e.g. their
  // previous match was cancelled because of a no-show) keep their check-in.
  const preChecked = plan.called.filter((id) => entryOf(state, id)?.checkedInAt);
  const [match] = await MatchModel.create(
    [
      {
        sessionId: gs._id,
        matchNumber,
        matchType: plan.matchType,
        teamA: teamAId,
        teamB: teamB!._id,
        teamAPlayers: plan.teamA.map(oid),
        teamBPlayers: plan.teamB.map(oid),
        championSide: plan.championSide,
        status: 'READY',
        checkIns: [...champions, ...preChecked].map(oid),
        readyAt: ctx.now,
      },
    ],
    { session: s },
  );
  await TeamModel.updateMany({ _id: { $in: [teamAId, teamB!._id] } }, { $set: { matchId: match!._id, teamStatus: 'PLAYING' } }, { session: s });

  // Remaining waiting players (partners of called players may have been re-paired).
  await persistWaitingPartners(ctx, state, plan.waiting);

  // Assign team + partner to every player of the match; called players → CALLED.
  const tableChanges: PartnerChange[] = [];
  for (const [team, teamId] of [
    [plan.teamA, teamAId],
    [plan.teamB, teamB!._id],
  ] as const) {
    for (const id of team) {
      const mate = team.find((x) => x !== id) ?? null;
      const prev = entryOf(state, id)?.partnerId ?? null;
      if (mate && mate !== prev) {
        tableChanges.push({ userId: id, previousPartnerId: prev, newPartnerId: mate, reason: 'PARTNER_PROMOTED_TO_TABLE' });
      }
      const set = { teamId, partnerId: mate ? oid(mate) : null };
      if (plan.called.includes(id)) {
        await transitionEntries(ctx, state, [id], 'CALLED', { ...set, calledAt: ctx.now });
      } else {
        await QueueEntryModel.updateOne({ sessionId: gs._id, userId: oid(id), active: true }, { $set: set }, { session: s });
      }
    }
  }

  await GameSessionModel.updateOne(
    { _id: gs._id },
    { $set: { currentMatchId: match!._id, ...(newChampionTeam ? { championTeamId: teamAId } : {}) } },
    { session: s },
  );

  await recordPartnerChanges(ctx, gs._id, [...plan.partnerChanges, ...tableChanges]);

  const names = await loadNames([...plan.teamA, ...plan.teamB], s);
  const toPlayers = (list: string[]) => list.map((id) => ({ id, name: names.get(id) ?? 'Player' }));
  const timeout = state.settings.queueConfiguration?.checkInTimeoutSeconds ?? 120;
  const payload = {
    matchId: String(match!._id),
    matchNumber,
    matchType: plan.matchType,
    status: 'READY',
    championSide: plan.championSide,
    teamA: toPlayers(plan.teamA),
    teamB: toPlayers(plan.teamB),
    checkInDeadline: new Date(ctx.now.getTime() + timeout * 1000).toISOString(),
  };
  ctx.log({ action: 'MATCH_CREATED', sessionId: gs._id, matchId: match!._id, newState: payload });
  ctx.emit('match:ready', payload);
  const autoStart = state.settings.queueConfiguration?.autoStartMatches ?? true;
  ctx.notify(
    plan.called,
    autoStart
      ? `Match #${matchNumber} is starting – go to the table now!`
      : `Match #${matchNumber} is ready! Go to the table and check in within ${Math.round(timeout / 60)} min.`,
    { kind: 'MATCH_READY', matchId: String(match!._id) },
  );

  const everyoneHere = [...plan.teamA, ...plan.teamB].every((id) => champions.includes(id) || preChecked.includes(id));
  if (autoStart || everyoneHere) await startMatch(ctx, gs._id, null);
}
