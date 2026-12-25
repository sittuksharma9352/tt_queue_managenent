import { reassignPartners as domainReassign, detachPlayers } from '../domain/pairing.js';
import { classifyQuit } from '../domain/quit.js';
import { removeChampion } from '../domain/results.js';
import { GameSessionModel } from '../models/GameSession.js';
import { QueueEntryModel } from '../models/QueueEntry.js';
import { UserModel } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';
import { tryPlan } from './engine/allocation.js';
import { runLocked, type EngineDeps } from './engine/context.js';
import { cancelActiveMatch, startMatch } from './engine/lifecycle.js';
import { enqueueUser, persistWaitingPartners, recordPartnerChanges, transitionEntries } from './engine/persist.js';
import { championsOf, entryOf, ids, loadNames, loadState, matchPlayers, oid, waitingOf } from './engine/state.js';
import { verifyQrToken } from './qrService.js';
import { announceLonePlayer } from './partnerSwitchService.js';
import { getSettings } from './settingsService.js';

export type JoinOutcome = 'JOINED' | 'ALREADY_IN_QUEUE' | 'ALREADY_PLAYING';

const QR_ERRORS: Record<string, string> = {
  MALFORMED: 'This QR code is not a TT Arena code',
  INVALID: 'This QR code is not valid',
  EXPIRED: 'This QR code has expired. Scan the code on the display again.',
  MODE_DISABLED: 'This type of QR code is currently disabled',
};

/**
 * QR scan → join the queue. Idempotent: scanning again returns the existing status.
 * The user id always comes from the verified JWT, never from the request body.
 */
export async function joinQueue(
  deps: EngineDeps,
  userId: string,
  opts: { qrToken?: string; performedBy?: string; skipQr?: boolean },
): Promise<JoinOutcome> {
  if (!opts.skipQr) {
    const settings = await getSettings();
    const qc = settings.queueConfiguration;
    const check = verifyQrToken(opts.qrToken ?? '', {
      secret: deps.qrSecret,
      tableId: deps.tableId,
      mode: qc?.qrMode ?? 'ROTATING',
      now: deps.now(),
      rotationSeconds: qc?.qrRotationSeconds ?? 60,
      staticVersion: settings.staticQrVersion ?? 1,
    });
    if (!check.ok) throw new HttpError(400, `QR_${check.reason}`, QR_ERRORS[check.reason]!);
  }

  try {
    return await runLocked(deps, 'create', async (ctx, sessionId) => {
      const user = await UserModel.findById(userId).select('accountStatus').session(ctx.session).lean();
      if (!user) throw HttpError.notFound('User not found');
      if (user.accountStatus !== 'ACTIVE') throw HttpError.forbidden('Your account is suspended');

      const existing = await QueueEntryModel.findOne({ userId: oid(userId), active: true }).session(ctx.session).lean();
      if (existing) return existing.status === 'WAITING' ? 'ALREADY_IN_QUEUE' : 'ALREADY_PLAYING';

      await enqueueUser(ctx, sessionId, userId, opts.performedBy ?? userId);
      await tryPlan(ctx, sessionId);
      return 'JOINED' as const;
    });
  } catch (err) {
    // Safety net: the partial unique index caught a duplicate active entry.
    if ((err as { code?: number }).code === 11000) {
      const existing = await QueueEntryModel.findOne({ userId: oid(userId), active: true }).lean();
      if (existing) return existing.status === 'WAITING' ? 'ALREADY_IN_QUEUE' : 'ALREADY_PLAYING';
    }
    throw err;
  }
}

export type ExitStatus = 'LEFT' | 'REMOVED' | 'NO_SHOW';

/**
 * Handles all four quit flows (queue / before match / during match / after match) for a
 * player quitting, an admin removing a player, or a no-show.
 */
export async function leaveQueue(
  deps: EngineDeps,
  userId: string,
  opts: { exitStatus?: ExitStatus; performedBy?: string | null; reason?: string } = {},
): Promise<{ quitType: string }> {
  const exitStatus = opts.exitStatus ?? 'LEFT';
  const performedBy = opts.performedBy === undefined ? userId : opts.performedBy;
  const pre = await QueueEntryModel.exists({ userId: oid(userId), active: true });
  if (!pre) throw new HttpError(409, 'NOT_ACTIVE', 'You are not in the queue');

  return runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const entry = entryOf(state, userId);
    if (!entry) throw new HttpError(409, 'NOT_ACTIVE', 'You are not in the queue');
    const inMatch = !!state.match && matchPlayers(state.match).includes(userId);
    const quitType = classifyQuit({
      entryStatus: entry.status,
      activeMatchStatus: (state.match?.status as never) ?? null,
      inActiveMatch: inMatch,
    });
    const names = await loadNames([userId], ctx.session);
    const name = names.get(userId) ?? 'Player';
    const action = exitStatus === 'LEFT' ? 'QUEUE_LEFT' : exitStatus === 'REMOVED' ? 'PLAYER_REMOVED' : 'PLAYER_NO_SHOW';
    const exitReason = opts.reason ?? quitType;

    switch (quitType) {
      case 'QUIT_QUEUE': {
        const detached = detachPlayers(waitingOf(state), [userId], 'PARTNER_LEFT');
        await transitionEntries(ctx, state, [userId], exitStatus, { exitReason, partnerId: null });
        await persistWaitingPartners(ctx, state, detached.players);
        await recordPartnerChanges(ctx, sessionId, detached.changes);
        break;
      }
      case 'QUIT_BEFORE_MATCH': {
        await transitionEntries(ctx, state, [userId], exitStatus, { exitReason, partnerId: null, teamId: null });
        await cancelActiveMatch(ctx, sessionId, `${name} withdrew before the match started (${exitStatus})`, performedBy);
        break;
      }
      case 'QUIT_DURING_MATCH': {
        const match = state.match!;
        await transitionEntries(ctx, state, [userId], exitStatus, { exitReason });
        if (!ids(match.withdrawnPlayers).includes(userId)) match.withdrawnPlayers.push(oid(userId));
        if (match.status === 'IN_PROGRESS' || match.status === 'RESULT_PENDING') {
          match.status = 'PAUSED';
          match.pausedAt = ctx.now;
        }
        match.pauseReason = `${name} left during the match`;
        await match.save();
        ctx.log({ action: 'MATCH_PAUSED', userId, sessionId, matchId: match._id, performedBy, message: match.pauseReason });
        ctx.emit('match:paused', { matchId: String(match._id), matchNumber: match.matchNumber, reason: match.pauseReason });
        ctx.notifyAdmins(`Match #${match.matchNumber} paused: ${name} left. Choose forfeit, replace or cancel.`, {
          kind: 'ADMIN_ACTION_REQUIRED',
          matchId: String(match._id),
        });
        break;
      }
      case 'QUIT_AFTER_MATCH': {
        const champions = championsOf(state);
        await transitionEntries(ctx, state, [userId], exitStatus, { exitReason, partnerId: null, teamId: null });
        if (champions && champions.players.includes(userId)) {
          const remaining = removeChampion(champions, userId);
          await GameSessionModel.updateOne(
            { _id: sessionId },
            {
              $set: {
                currentPlayers: (remaining?.players ?? []).map(oid),
                championFormat: remaining?.format ?? null,
                championStreak: remaining?.streak ?? 0,
                championTeamId: null,
              },
            },
            { session: ctx.session },
          );
          for (const mate of remaining?.players ?? []) {
            await QueueEntryModel.updateOne({ sessionId, userId: oid(mate), active: true }, { $set: { partnerId: null, teamId: null } }, { session: ctx.session });
          }
          ctx.log({ action: 'CHAMPION_LEFT', userId, sessionId, performedBy });
          ctx.notify(remaining?.players ?? [], `${name} left the table. You keep the table and will get the next available partner.`, { kind: 'PARTNER' });
        }
        break;
      }
    }

    ctx.log({ action, userId, sessionId, performedBy, previousState: { status: entry.status }, newState: { status: exitStatus, quitType } });
    ctx.emit('player:left', { name, quitType, exitStatus });
    if (exitStatus === 'REMOVED') {
      ctx.notify([userId], `You were removed from the queue${opts.reason?.startsWith('Removed by ') ? ` by ${opts.reason.slice(11)}` : ''}. Scan the QR code again to rejoin.`, { kind: 'REMOVED' });
    }
    await tryPlan(ctx, sessionId);
    if (quitType === 'QUIT_QUEUE') await announceLonePlayer(ctx, sessionId);
    return { quitType };
  });
}

/** Called player confirms they are at the table. When everyone is in, the match starts. */
export async function checkIn(deps: EngineDeps, userId: string): Promise<{ started: boolean }> {
  return runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const match = state.match;
    const entry = entryOf(state, userId);
    if (!match || match.status !== 'READY' || !entry || !matchPlayers(match).includes(userId)) {
      throw new HttpError(409, 'NOT_CALLED', 'You have not been called for a match');
    }
    if (!ids(match.checkIns).includes(userId)) {
      match.checkIns.push(oid(userId));
      await match.save();
      await QueueEntryModel.updateOne({ _id: entry._id }, { $set: { checkedInAt: ctx.now } }, { session: ctx.session });
      ctx.log({ action: 'MATCH_CHECK_IN', userId, sessionId, matchId: match._id, performedBy: userId });
    }
    const allIn = matchPlayers(match).every((id) => ids(match.checkIns).includes(id));
    if (allIn) await startMatch(ctx, sessionId, null);
    return { started: allIn };
  });
}

/** Admin manual partner reassignment between two WAITING players. */
export async function reassignPartners(deps: EngineDeps, adminId: string, userA: string, userB: string): Promise<void> {
  const settings = await getSettings();
  if (!settings.allowManualAssignment) throw HttpError.forbidden('Manual partner assignment is disabled in settings');
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const result = domainReassign(waitingOf(state), userA, userB);
    await persistWaitingPartners(ctx, state, result.players);
    await recordPartnerChanges(ctx, sessionId, result.changes.map((c) => ({ ...c, reason: c.reason })));
    ctx.log({ action: 'PARTNER_CHANGED', performedBy: adminId, sessionId, message: 'Admin reassignment', newState: { userA, userB } });
    await tryPlan(ctx, sessionId);
  });
}

/** Re-runs allocation (e.g. after settings changed). Safe to call any time. */
export async function replan(deps: EngineDeps): Promise<void> {
  const open = await GameSessionModel.exists({ tableId: deps.tableId, status: 'OPEN' });
  if (!open) return;
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    await tryPlan(ctx, sessionId);
  });
}
