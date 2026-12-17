import { GameSessionModel } from '../models/GameSession.js';
import { MatchModel } from '../models/Match.js';
import { QueueEntryModel } from '../models/QueueEntry.js';
import { tryPlan } from './engine/allocation.js';
import { runLocked, type EngineDeps } from './engine/context.js';
import { cancelActiveMatch } from './engine/lifecycle.js';
import { transitionEntries } from './engine/persist.js';
import { entryOf, ids, loadNames, loadState, matchPlayers } from './engine/state.js';
import { getSettings } from './settingsService.js';

/** Ends the playing day: cancels the active match and expires every active entry. */
export async function closeSession(deps: EngineDeps, performedBy: string | null, reason = 'Session closed'): Promise<boolean> {
  const open = await GameSessionModel.exists({ tableId: deps.tableId, status: 'OPEN' });
  if (!open) return false;
  await runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    if (state.match) await cancelActiveMatch(ctx, sessionId, reason, performedBy);
    await QueueEntryModel.updateMany(
      { sessionId, active: true },
      { $set: { status: 'EXPIRED', active: false, endedAt: ctx.now, exitReason: reason } },
      { session: ctx.session },
    );
    await GameSessionModel.updateOne(
      { _id: sessionId },
      {
        $set: {
          status: 'CLOSED',
          closedAt: ctx.now,
          currentPlayers: [],
          championTeamId: null,
          championFormat: null,
          championStreak: 0,
          currentMatchId: null,
        },
      },
      { session: ctx.session },
    );
    ctx.log({ action: 'SESSION_CLOSED', sessionId, performedBy, message: reason });
    ctx.emit('session:closed', { reason });
  });
  return true;
}

/** Returns the UTC instant of HH:mm "today" in the given IANA time zone. */
export function zonedTimeToday(now: Date, hhmm: string, timeZone: string): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const guess = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), h, m);
  // Offset of the zone at that moment: wall clock (as UTC) minus real UTC.
  const wall = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(guess))
      .map((p) => [p.type, p.value]),
  );
  const wallAsUtc = Date.UTC(Number(wall.year), Number(wall.month) - 1, Number(wall.day), Number(wall.hour), Number(wall.minute), Number(wall.second));
  return new Date(guess - (wallAsUtc - guess));
}

/**
 * All players of the READY match who missed the check-in deadline become NO_SHOW in ONE
 * transaction; the match is cancelled, everyone else keeps their priority, and allocation runs
 * once afterwards.
 */
async function expireNoShows(deps: EngineDeps, timeoutMs: number): Promise<string[]> {
  return runLocked(deps, 'require', async (ctx, sessionId) => {
    const state = await loadState(ctx, sessionId);
    const match = state.match;
    if (!match || match.status !== 'READY') return [];
    if (ctx.now.getTime() < (match.readyAt ?? ctx.now).getTime() + timeoutMs) return [];
    const checked = ids(match.checkIns);
    const missing = matchPlayers(match).filter((id) => !checked.includes(id) && entryOf(state, id));
    if (missing.length === 0) return [];

    const names = await loadNames(missing, ctx.session);
    await transitionEntries(ctx, state, missing, 'NO_SHOW', { exitReason: 'Did not check in on time', partnerId: null, teamId: null });
    for (const id of missing) {
      ctx.log({ action: 'PLAYER_NO_SHOW', userId: id, sessionId, matchId: match._id });
      ctx.emit('player:left', { name: names.get(id) ?? 'Player', quitType: 'QUIT_BEFORE_MATCH', exitStatus: 'NO_SHOW' });
    }
    ctx.notify(missing, 'You missed the check-in for your match and were removed from the queue. Scan again to rejoin.', { kind: 'NO_SHOW' });
    await cancelActiveMatch(ctx, sessionId, `No-show: ${missing.map((id) => names.get(id) ?? 'Player').join(', ')}`, null);
    await tryPlan(ctx, sessionId);
    return missing;
  });
}

export interface MaintenanceReport {
  noShows: string[];
  sessionClosed: boolean;
}

/**
 * Periodic, restart-safe housekeeping driven purely by data in MongoDB:
 * 1. Called players who did not check in before the deadline become NO_SHOW.
 * 2. The session is closed once the daily reset time has passed.
 */
export async function runMaintenance(deps: EngineDeps): Promise<MaintenanceReport> {
  const report: MaintenanceReport = { noShows: [], sessionClosed: false };
  const gs = await GameSessionModel.findOne({ tableId: deps.tableId, status: 'OPEN' }).lean();
  if (!gs) return report;
  const settings = await getSettings();
  const qc = settings.queueConfiguration;
  const now = deps.now();

  // 1. No-shows (cheap read first; the real decision is re-checked inside the transaction)
  const match = await MatchModel.findOne({ sessionId: gs._id, active: true, status: 'READY' }).lean();
  const timeoutMs = (qc?.checkInTimeoutSeconds ?? 120) * 1000;
  if (match && now.getTime() >= (match.readyAt ?? now).getTime() + timeoutMs) {
    report.noShows = await expireNoShows(deps, timeoutMs);
  }

  // 2. Daily reset
  const resetAt = zonedTimeToday(now, qc?.dailyResetTime ?? '19:00', qc?.timezone ?? 'Asia/Kolkata');
  if (now >= resetAt && gs.openedAt < resetAt) {
    report.sessionClosed = await closeSession(deps, null, 'Daily reset');
  }
  return report;
}

/** Starts the maintenance loop. Returns a stop function. */
export function startScheduler(deps: EngineDeps, intervalMs = 5000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    runMaintenance(deps)
      .catch((err) => console.error('[scheduler]', err instanceof Error ? err.message : err))
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

