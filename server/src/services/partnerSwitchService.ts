import { getTeams, switchPartners } from '../domain/pairing.js';
import type { WaitingPlayer } from '../domain/types.js';
import { QueueEntryModel } from '../models/QueueEntry.js';
import { HttpError } from '../utils/httpError.js';
import { runLocked, type EngineDeps, type TxContext } from './engine/context.js';
import { persistQueueNumbers, persistWaitingPartners, recordPartnerChanges } from './engine/persist.js';
import { loadNames, loadState, oid, waitingOf, type TableState } from './engine/state.js';

/** A request nobody answers disappears after this long. */
export const SWITCH_REQUEST_TTL_MS = 3 * 60 * 1000;

const NO_REQUEST = { switchRequestTo: null, switchRequestAt: null };

export function isRequestOpen(at: Date | null | undefined, now: Date): boolean {
  return !!at && now.getTime() - at.getTime() < SWITCH_REQUEST_TTL_MS;
}

/** Both must be waiting, each with a partner, and not already be partners. */
function assertCanSwitch(waiting: readonly WaitingPlayer[], me: string, other: string): void {
  if (me === other) throw new HttpError(400, 'SWITCH_SELF', 'Choose another player');
  const { teams } = getTeams(waiting);
  const mine = teams.find((t) => t.players.some((p) => p.userId === me));
  const theirs = teams.find((t) => t.players.some((p) => p.userId === other));
  if (!mine) throw new HttpError(409, 'SWITCH_NOT_POSSIBLE', 'You can change your partner only while you are waiting with a partner');
  if (!theirs) throw new HttpError(409, 'SWITCH_NOT_POSSIBLE', 'That player is no longer waiting with a partner');
  if (mine === theirs) throw new HttpError(409, 'SWITCH_NOT_POSSIBLE', 'You are already partners');
}

const nameOf = async (ctx: TxContext, id: string) => (await loadNames([id], ctx.session)).get(id) ?? 'A player';

const updateEntry = (ctx: TxContext, state: TableState, userId: string, update: Record<string, unknown>) =>
  QueueEntryModel.updateOne({ sessionId: state.gs._id, userId: oid(userId), active: true }, update, { session: ctx.session });

/** Ask another waiting player to be my partner. Replaces my previous open request. */
export async function requestSwitch(deps: EngineDeps, userId: string, targetId: string): Promise<void> {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    assertCanSwitch(waitingOf(state), userId, targetId);
    const mine = await QueueEntryModel.findOne({ sessionId, userId: oid(userId), active: true }).session(ctx.session).lean();
    if (mine?.switchDeclinedBy?.some((id) => String(id) === targetId)) {
      throw new HttpError(409, 'SWITCH_DECLINED', 'This player already said no. Choose someone else.');
    }
    if (String(mine?.switchRequestTo) === targetId && isRequestOpen(mine?.switchRequestAt, ctx.now)) return; // already asked
    await updateEntry(ctx, state, userId, { $set: { switchRequestTo: oid(targetId), switchRequestAt: ctx.now } });
    ctx.notify([targetId], `${await nameOf(ctx, userId)} wants to be your partner. Accept or decline on the Home page.`, { kind: 'PARTNER_REQUEST' });
  });
}

export async function cancelSwitch(deps: EngineDeps, userId: string): Promise<void> {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    await QueueEntryModel.updateOne({ sessionId, userId: oid(userId), active: true }, { $set: NO_REQUEST }, { session: ctx.session });
  });
}

/** The asked player answers. Accepting re-pairs both teams with the fair rule of switchPartners. */
export async function respondSwitch(deps: EngineDeps, userId: string, requesterId: string, accept: boolean): Promise<void> {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const request = await QueueEntryModel.findOne({
      sessionId,
      userId: oid(requesterId),
      active: true,
      status: 'WAITING',
      switchRequestTo: oid(userId),
    })
      .session(ctx.session)
      .lean();
    if (!request || !isRequestOpen(request.switchRequestAt, ctx.now)) {
      throw new HttpError(409, 'SWITCH_EXPIRED', 'This request is no longer open');
    }

    if (!accept) {
      await updateEntry(ctx, state, requesterId, { $set: NO_REQUEST, $addToSet: { switchDeclinedBy: oid(userId) } });
      ctx.notify([requesterId], `${await nameOf(ctx, userId)} said no to changing partners.`, { kind: 'PARTNER' });
      return;
    }

    const waiting = waitingOf(state);
    assertCanSwitch(waiting, userId, requesterId);
    const result = switchPartners(waiting, requesterId, userId);
    await persistWaitingPartners(ctx, state, result.players);
    await persistQueueNumbers(ctx, state, result.players);

    // Any other open request from or to these four was made for the old pairs: drop it.
    const affected = result.changes.map((c) => oid(c.userId));
    await QueueEntryModel.updateMany(
      { sessionId, active: true, $or: [{ userId: { $in: affected } }, { switchRequestTo: { $in: affected } }] },
      { $set: NO_REQUEST },
      { session: ctx.session },
    );
    await recordPartnerChanges(ctx, sessionId, result.changes);
  });
}
