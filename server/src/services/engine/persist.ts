import type { Types } from 'mongoose';
import { assertEntryTransition } from '../../domain/stateMachines.js';
import type { EntryStatus, PartnerChange, WaitingPlayer } from '../../domain/types.js';
import { nextSequence } from '../../models/Counter.js';
import { isActiveEntryStatus, QueueEntryModel } from '../../models/QueueEntry.js';
import { HttpError } from '../../utils/httpError.js';
import type { TxContext } from './context.js';
import { loadNames, oid, waitingOf, type TableState } from './state.js';

/** Persists partner links of WAITING players that differ between the state and `after`. */
export async function persistWaitingPartners(ctx: TxContext, state: TableState, after: readonly WaitingPlayer[]) {
  const before = new Map(waitingOf(state).map((p) => [p.userId, p.partnerId]));
  const ops = after
    .filter((p) => before.has(p.userId) && before.get(p.userId) !== p.partnerId)
    .map((p) => ({
      updateOne: {
        filter: { sessionId: state.gs._id, userId: oid(p.userId), active: true, status: 'WAITING' as const },
        update: { $set: { partnerId: p.partnerId ? oid(p.partnerId) : null } },
      },
    }));
  if (ops.length > 0) await QueueEntryModel.bulkWrite(ops, { session: ctx.session });
}

/** Persists swapped queue numbers. Goes through negative values because numbers are unique per session. */
export async function persistQueueNumbers(ctx: TxContext, state: TableState, after: readonly WaitingPlayer[]) {
  const before = new Map(waitingOf(state).map((p) => [p.userId, p.queueNumber]));
  const moved = after.filter((p) => before.has(p.userId) && before.get(p.userId) !== p.queueNumber);
  for (const sign of [-1, 1]) {
    for (const p of moved) {
      await QueueEntryModel.updateOne(
        { sessionId: state.gs._id, userId: oid(p.userId), active: true, status: 'WAITING' },
        { $set: { queueNumber: sign * p.queueNumber } },
        { session: ctx.session },
      );
    }
  }
}

/** Writes audit logs and live notifications for partner changes. */
export async function recordPartnerChanges(ctx: TxContext, sessionId: Types.ObjectId, changes: readonly PartnerChange[]) {
  if (changes.length === 0) return;
  const names = await loadNames(
    [...new Set(changes.flatMap((c) => [c.userId, c.newPartnerId, c.previousPartnerId].filter((x): x is string => !!x)))],
    ctx.session,
  );
  // Remember who lost their partner to someone else's switch (cleared once they have a partner).
  const abandoned = changes.filter((c) => c.newPartnerId === null && (c.reason === 'PLAYER_SWITCH' || c.reason === 'TURN_FILL')).map((c) => oid(c.userId));
  const paired = changes.filter((c) => c.newPartnerId !== null).map((c) => oid(c.userId));
  if (abandoned.length > 0) await QueueEntryModel.updateMany({ sessionId, active: true, userId: { $in: abandoned } }, { $set: { leftBySwitch: true } }, { session: ctx.session });
  if (paired.length > 0) await QueueEntryModel.updateMany({ sessionId, active: true, leftBySwitch: true, userId: { $in: paired } }, { $set: { leftBySwitch: false } }, { session: ctx.session });
  for (const c of changes) {
    const assigned = c.newPartnerId !== null;
    ctx.log({
      action: assigned && c.previousPartnerId === null ? 'PARTNER_ASSIGNED' : 'PARTNER_CHANGED',
      userId: c.userId,
      sessionId,
      previousState: { partnerId: c.previousPartnerId },
      newState: { partnerId: c.newPartnerId },
      message: c.reason,
    });
    const payload = {
      userId: c.userId,
      partner: c.newPartnerId ? { id: c.newPartnerId, name: names.get(c.newPartnerId) ?? 'Unknown' } : null,
      previousPartner: c.previousPartnerId ? { id: c.previousPartnerId, name: names.get(c.previousPartnerId) ?? 'Unknown' } : null,
      reason: c.reason,
    };
    ctx.emit(assigned && c.previousPartnerId === null ? 'partner:assigned' : 'partner:changed', payload, {
      type: 'users',
      userIds: [c.userId],
    });
    ctx.notify(
      [c.userId],
      assigned
        ? `Your partner is now ${names.get(c.newPartnerId!) ?? 'assigned'}`
        : c.reason === 'PLAYER_SWITCH' || c.reason === 'TURN_FILL'
          ? 'Your partner now plays with someone else. You keep your turn – we are finding you a new partner.'
          : 'Your partner left. We will pair you with the next available player.',
      { kind: 'PARTNER' },
    );
  }
}

/**
 * Moves entries to a new status after checking the state machine. Keeps the `active` flag in
 * sync (bulk updates skip Mongoose hooks) and updates the in-memory rows.
 */
export async function transitionEntries(
  ctx: TxContext,
  state: TableState,
  userIds: readonly string[],
  to: EntryStatus,
  set: Record<string, unknown> = {},
): Promise<void> {
  if (userIds.length === 0) return;
  const rows = userIds.map((id) => {
    const row = state.entries.find((e) => e.userId === id);
    if (!row) throw new HttpError(409, 'NOT_ACTIVE', 'Player is not active in this session');
    assertEntryTransition(row.status, to);
    return row;
  });
  const active = isActiveEntryStatus(to);
  await QueueEntryModel.updateMany(
    { _id: { $in: rows.map((r) => r._id) } },
    { $set: { status: to, active, ...(active ? {} : { endedAt: ctx.now }), ...set } },
    { session: ctx.session },
  );
  for (const r of rows) r.status = to;
}

/** Creates a WAITING entry at the end of the queue with a server-generated queue number. */
export async function enqueueUser(ctx: TxContext, sessionId: Types.ObjectId, userId: string, performedBy: string | null) {
  const queueNumber = await nextSequence(`queue:${String(sessionId)}`, ctx.session);
  const [entry] = await QueueEntryModel.create(
    [{ userId: oid(userId), sessionId, queueNumber, status: 'WAITING', joinedAt: ctx.now }],
    { session: ctx.session },
  );
  const names = await loadNames([userId], ctx.session);
  ctx.log({ action: 'QUEUE_JOINED', userId, performedBy, sessionId, newState: { queueNumber } });
  ctx.emit('player:joined', { name: names.get(userId) ?? 'Player', queueNumber });
  return entry!;
}
