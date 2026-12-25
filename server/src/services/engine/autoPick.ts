import { randomInt } from 'node:crypto';
import { GameSessionModel } from '../../models/GameSession.js';
import type { TxContext } from './context.js';
import { ids, oid, type TableState } from './state.js';

/** Fair draw: whoever was auto-picked least in this session; random only between equals. */
export function drawPartner(state: TableState, candidates: readonly string[]): string {
  const history = ids(state.gs.autoPicked);
  const times = (id: string) => history.filter((x) => x === id).length;
  const least = Math.min(...candidates.map(times));
  const pool = candidates.filter((id) => times(id) === least);
  return pool[randomInt(pool.length)]!;
}

export async function recordAutoPick(ctx: TxContext, state: TableState, userId: string): Promise<void> {
  await GameSessionModel.updateOne({ _id: state.gs._id }, { $push: { autoPicked: oid(userId) } }, { session: ctx.session });
}
