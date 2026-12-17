import { teamNames } from '../../lib/format';
import type { TableState } from '../../types/api';
import { Badge } from '../ui/Badge';

const STATUS: Record<string, { text: string; tone: 'green' | 'dark' | 'amber' | 'red' | 'gray' }> = {
  READY: { text: 'Getting ready', tone: 'amber' },
  IN_PROGRESS: { text: 'Playing now', tone: 'green' },
  RESULT_PENDING: { text: 'Confirming result', tone: 'amber' },
  PAUSED: { text: 'Paused', tone: 'red' },
  DISPUTED: { text: 'Result disputed', tone: 'red' },
};

/** "Who is on the table right now?" – shown to everyone who isn't in that match. */
export function NowPlaying({ state }: { state: TableState }) {
  const m = state.currentMatch;
  if (!m) {
    return (
      <section className="rounded-2xl bg-white p-4 text-sm text-gray-600 ring-1 ring-gray-200">
        🏓 The table is free right now.
      </section>
    );
  }
  const s = STATUS[m.status] ?? { text: m.status, tone: 'gray' as const };
  return (
    <section aria-label="Now playing" className="rounded-2xl bg-white p-4 ring-1 ring-gray-200">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-gray-500 uppercase">On the table</h2>
        <Badge tone={s.tone}>{s.text}</Badge>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
        <p className="font-bold text-gray-900">
          {m.championSide === 'A' && <span aria-label="holding the table">👑 </span>}
          {teamNames(m.teamA)}
        </p>
        <span className="text-xs font-black text-gray-400">VS</span>
        <p className="font-bold text-gray-900">
          {m.championSide === 'B' && <span aria-label="holding the table">👑 </span>}
          {teamNames(m.teamB)}
        </p>
      </div>
      {state.controller && <p className="mt-3 text-center text-xs text-gray-500">🎮 Results decided by {state.controller.name}</p>}
    </section>
  );
}
