import type { ClientSession, Types } from 'mongoose';
import { ActivityLogModel, type ActivityAction } from '../models/ActivityLog.js';

type Id = string | Types.ObjectId | null | undefined;

export interface LogEntryInput {
  action: ActivityAction;
  userId?: Id;
  performedBy?: Id; // omit / null = system
  sessionId?: Id;
  matchId?: Id;
  previousState?: unknown;
  newState?: unknown;
  message?: string;
}

/** Appends audit entries. Pass the transaction session so logs commit/rollback with the change. */
export async function logActivity(entries: LogEntryInput | LogEntryInput[], session?: ClientSession): Promise<void> {
  const list = Array.isArray(entries) ? entries : [entries];
  if (list.length === 0) return;
  const now = new Date();
  await ActivityLogModel.insertMany(
    list.map((e) => ({
      action: e.action,
      userId: e.userId ?? null,
      performedBy: e.performedBy ?? null,
      sessionId: e.sessionId ?? null,
      matchId: e.matchId ?? null,
      previousState: e.previousState ?? null,
      newState: e.newState ?? null,
      message: e.message ?? null,
      timestamp: now,
    })),
    { session },
  );
}
