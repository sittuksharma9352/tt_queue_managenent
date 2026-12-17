import mongoose, { type ClientSession, type Types } from 'mongoose';
import { GameSessionModel } from '../../models/GameSession.js';
import { EventBus, type AppEvent, type EventAudience, type SocketEventName } from '../../realtime/events.js';
import { HttpError } from '../../utils/httpError.js';
import { logActivity, type LogEntryInput } from '../activityLogService.js';

export interface EngineDeps {
  events: EventBus;
  now: () => Date; // injectable clock (tests, recovery)
  tableId: string;
  qrSecret: string;
  scanBaseUrl: string; // e.g. http://localhost:5173/scan
}

export function createEngineDeps(partial: Partial<EngineDeps> & Pick<EngineDeps, 'qrSecret'>): EngineDeps {
  return {
    events: partial.events ?? new EventBus(),
    now: partial.now ?? (() => new Date()),
    tableId: partial.tableId ?? 'main',
    qrSecret: partial.qrSecret,
    scanBaseUrl: partial.scanBaseUrl ?? 'http://localhost:5173/scan',
  };
}

/** Everything a single transaction attempt needs. Events/logs are discarded if it aborts. */
export class TxContext {
  readonly events: AppEvent[] = [];
  readonly logs: LogEntryInput[] = [];

  constructor(
    readonly session: ClientSession,
    readonly now: Date,
    readonly deps: EngineDeps,
  ) {}

  emit(name: SocketEventName, payload: Record<string, unknown> = {}, audience: EventAudience = { type: 'all' }): void {
    this.events.push({ name, payload, audience });
  }

  notify(userIds: readonly string[], message: string, extra: Record<string, unknown> = {}): void {
    if (userIds.length === 0) return;
    this.emit('player:notification', { message, ...extra }, { type: 'users', userIds: [...userIds] });
  }

  notifyAdmins(message: string, extra: Record<string, unknown> = {}): void {
    this.emit('player:notification', { message, ...extra }, { type: 'admins' });
  }

  log(entry: LogEntryInput): void {
    this.logs.push(entry);
  }
}

export type LockMode = 'create' | 'require';

/**
 * Takes the table "lock" by incrementing GameSession.lockSeq as the FIRST write of the
 * transaction. Any concurrent transaction on the same table hits a WriteConflict and is retried
 * by the driver, so all state changes on one table are effectively serialized.
 */
async function lockTable(ctx: TxContext, mode: LockMode): Promise<Types.ObjectId> {
  const gs = await GameSessionModel.findOneAndUpdate(
    { tableId: ctx.deps.tableId, status: 'OPEN' },
    { $inc: { lockSeq: 1 } },
    { session: ctx.session, returnDocument: 'after', projection: { _id: 1 } },
  ).lean();
  if (gs) return gs._id;
  if (mode === 'require') throw new HttpError(409, 'NO_ACTIVE_SESSION', 'The table is not open right now');

  const [created] = await GameSessionModel.create([{ tableId: ctx.deps.tableId, openedAt: ctx.now, lockSeq: 1 }], {
    session: ctx.session,
  });
  ctx.log({ action: 'SESSION_OPENED', sessionId: created!._id });
  return created!._id;
}

function isSessionCreateRace(err: unknown): boolean {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  return e?.code === 11000 && !!e.keyPattern && 'tableId' in e.keyPattern;
}

/**
 * Runs `fn` inside a MongoDB transaction holding the table lock. Events are published only
 * after a successful commit. Retries on transient errors (driver) and on the "two requests
 * opened the first session at the same time" race.
 */
export async function runLocked<T>(
  deps: EngineDeps,
  mode: LockMode,
  fn: (ctx: TxContext, sessionId: Types.ObjectId) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const session = await mongoose.startSession();
    const box: { ctx?: TxContext } = {};
    try {
      const result = await session.withTransaction(
        async () => {
          const ctx = new TxContext(session, deps.now(), deps);
          const sessionId = await lockTable(ctx, mode);
          const value = await fn(ctx, sessionId);
          ctx.emit('queue:updated', {});
          if (ctx.logs.length > 0) await logActivity(ctx.logs, session);
          box.ctx = ctx;
          return value;
        },
        { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' },
      );
      if (box.ctx) deps.events.publish(box.ctx.events);
      return result as T;
    } catch (err) {
      if (attempt < 4 && isSessionCreateRace(err)) continue;
      throw err;
    } finally {
      await session.endSession();
    }
  }
}
