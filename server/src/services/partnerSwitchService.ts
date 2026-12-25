import type { Types } from 'mongoose';
import { canSwitch, findLoneTurn, getTeams, joinLonePlayer, switchPartners, type PairingResult } from '../domain/pairing.js';
import { nextSequence } from '../models/Counter.js';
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

/**
 * Both must be waiting and not already partners. A partnerless player may switch only from the end
 * of the queue; one with pairs behind keeps their turn and gets offers instead.
 */
function assertCanSwitch(waiting: readonly WaitingPlayer[], me: string, other: string): void {
  if (me === other) throw new HttpError(400, 'SWITCH_SELF', 'Choose another player');
  if (!canSwitch(waiting, me)) throw new HttpError(409, 'SWITCH_NOT_POSSIBLE', 'You can change your partner only while you are waiting in the queue');
  if (!canSwitch(waiting, other)) throw new HttpError(409, 'SWITCH_NOT_POSSIBLE', 'That player cannot switch right now');
  if (waiting.find((p) => p.userId === me)!.partnerId === other) throw new HttpError(409, 'SWITCH_NOT_POSSIBLE', 'You are already partners');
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
    const withSolo = waiting.some((p) => (p.userId === userId || p.userId === requesterId) && p.partnerId === null);
    const newNumber = withSolo ? await nextSequence(`queue:${String(sessionId)}`, ctx.session) : undefined;
    const result = switchPartners(waiting, requesterId, userId, newNumber);
    await applySwitch(ctx, sessionId, state, result);
    const leftBehind = result.changes.find((c) => c.newPartnerId === null);
    if (leftBehind) {
      // The two who just switched are not asked to come back.
      await updateEntry(ctx, state, leftBehind.userId, { $set: { offerNotFor: [oid(userId), oid(requesterId)] } });
      await announceLonePlayer(ctx, sessionId);
    }
  });
}

async function applySwitch(ctx: TxContext, sessionId: Types.ObjectId, state: TableState, result: PairingResult): Promise<void> {
  await persistWaitingPartners(ctx, state, result.players);
  await persistQueueNumbers(ctx, state, result.players);
  // Any other open request from or to these players was made for the old pairs: drop it.
  const affected = result.changes.map((c) => oid(c.userId));
  await QueueEntryModel.updateMany(
    { sessionId, active: true, $or: [{ userId: { $in: affected } }, { switchRequestTo: { $in: affected } }] },
    { $set: NO_REQUEST },
    { session: ctx.session },
  );
  await recordPartnerChanges(ctx, sessionId, result.changes);
}

/** Players in complete pairs behind the lone player, except those who said no or just left them. */
export function offerCandidates(waiting: readonly WaitingPlayer[], lone: WaitingPlayer, notFor: readonly string[]): string[] {
  return getTeams(waiting)
    .teams.filter((t) => t.priority > lone.queueNumber)
    .flatMap((t) => t.players.map((p) => p.userId))
    .filter((id) => !notFor.includes(id));
}

const notForOf = async (ctx: TxContext, sessionId: Types.ObjectId, loneId: string) =>
  ((await QueueEntryModel.findOne({ sessionId, userId: oid(loneId), active: true }).session(ctx.session).lean())?.offerNotFor ?? []).map(String);

/** Someone kept their turn but lost their partner: ask the players waiting behind them. */
export async function announceLonePlayer(ctx: TxContext, sessionId: Types.ObjectId): Promise<void> {
  const waiting = waitingOf(await loadState(ctx, sessionId));
  const lone = findLoneTurn(waiting);
  if (!lone) return;
  const candidates = offerCandidates(waiting, lone, await notForOf(ctx, sessionId, lone.userId));
  ctx.notify(candidates, `${await nameOf(ctx, lone.userId)} needs a partner and plays before you. Want to join? Answer on the Home page.`, { kind: 'PARTNER_REQUEST' });
}

/** A player waiting behind answers "play with <lone player>?". The first yes gets the place. */
export async function answerOffer(deps: EngineDeps, userId: string, loneId: string, accept: boolean): Promise<void> {
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const waiting = waitingOf(state);
    const lone = findLoneTurn(waiting);
    if (!lone || lone.userId !== loneId || !offerCandidates(waiting, lone, await notForOf(ctx, sessionId, loneId)).includes(userId)) {
      throw new HttpError(409, 'OFFER_CLOSED', 'This player already has a partner');
    }
    if (!accept) {
      await updateEntry(ctx, state, loneId, { $addToSet: { offerNotFor: oid(userId) } });
      return;
    }
    const mateId = waiting.find((p) => p.userId === userId)!.partnerId!;
    await applySwitch(ctx, sessionId, state, joinLonePlayer(waiting, loneId, userId));
    await updateEntry(ctx, state, mateId, { $set: { offerNotFor: [] } });
    await announceLonePlayer(ctx, sessionId);
  });
}
