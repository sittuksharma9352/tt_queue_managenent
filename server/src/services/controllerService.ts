import { GameSessionModel } from '../models/GameSession.js';
import { QueueEntryModel } from '../models/QueueEntry.js';
import { UserModel } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';
import { runLocked, type EngineDeps } from './engine/context.js';

/**
 * Match controller: a player an admin trusts to decide results while no admin is at the table.
 * A controller may only confirm / reject a reported result or declare the winner – never touch the
 * queue. The role only counts while that player is in the queue or playing (an active queue entry
 * in the open session); leaving the queue or the session closing ends it automatically.
 */
export async function getController(deps: EngineDeps): Promise<{ id: string; name: string } | null> {
  const gs = await GameSessionModel.findOne({ tableId: deps.tableId, status: 'OPEN' }).select('controllerId').lean();
  if (!gs?.controllerId) return null;
  const inQueue = await QueueEntryModel.exists({ sessionId: gs._id, userId: gs.controllerId, active: true });
  if (!inQueue) return null;
  const user = await UserModel.findOne({ _id: gs.controllerId, accountStatus: 'ACTIVE' }).select('name').lean();
  return user ? { id: String(user._id), name: user.name } : null;
}

export async function isController(deps: EngineDeps, userId: string): Promise<boolean> {
  return (await getController(deps))?.id === userId;
}

/** Admin sets (userId) or removes (null) the match controller; a controller may hand the role on. */
export async function assignController(deps: EngineDeps, adminId: string, userId: string | null, by = 'An admin'): Promise<void> {
  const open = await GameSessionModel.exists({ tableId: deps.tableId, status: 'OPEN' });
  if (!open) throw new HttpError(409, 'NO_SESSION', 'Nobody is playing yet. A controller can be chosen once players join.');
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const gs = await GameSessionModel.findById(sessionId).session(ctx.session);
    const previous = gs?.controllerId ? String(gs.controllerId) : null;
    if (userId) {
      const entry = await QueueEntryModel.exists({ sessionId, userId, active: true }).session(ctx.session);
      if (!entry) throw new HttpError(409, 'NOT_IN_QUEUE', 'The controller must be someone in the queue or playing right now.');
    }
    await GameSessionModel.updateOne({ _id: sessionId }, { $set: { controllerId: userId } }, { session: ctx.session });
    if (userId) {
      ctx.log({ action: 'CONTROLLER_ASSIGNED', userId, sessionId, performedBy: adminId });
      ctx.notify([userId], `${by} made you the match controller. You can now confirm who won each match.`, { kind: 'QUEUE' });
    } else if (previous) {
      ctx.log({ action: 'CONTROLLER_REMOVED', userId: previous, sessionId, performedBy: adminId });
    }
    if (previous && previous !== userId) {
      ctx.notify([previous], 'You are no longer the match controller.', { kind: 'QUEUE' });
    }
  });
}
