import type { ReactNode } from 'react';
import { useCountdown } from '../../hooks/useCountdown';
import { useElapsed } from '../../hooks/useElapsed';
import { formatDuration, teamNames } from '../../lib/format';
import type { PlayerRef, TableState } from '../../types/api';
import { Badge } from '../ui/Badge';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { PlayerChip } from '../ui/PlayerChip';

const STATUS: Record<string, { label: string; tone: 'dark' | 'amber' | 'red' | 'green' }> = {
  READY: { label: 'Waiting for check-in', tone: 'amber' },
  IN_PROGRESS: { label: 'Playing now', tone: 'dark' },
  RESULT_PENDING: { label: 'Result pending', tone: 'amber' },
  PAUSED: { label: 'Paused', tone: 'red' },
  DISPUTED: { label: 'Disputed', tone: 'red' },
};

function Team({ players, label, champion, checkedIn, showCheckIn, youId }: { players: PlayerRef[]; label: string; champion: boolean; checkedIn: Set<string>; showCheckIn: boolean; youId: string }) {
  return (
    <div className={`flex-1 rounded-xl p-3 ${champion ? 'bg-accent-100 ring-1 ring-accent-300' : 'bg-gray-50 ring-1 ring-gray-200'}`}>
      <p className="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
        {label} {champion && <span className="text-brand-800 normal-case">👑 holding the table</span>}
      </p>
      <ul className="space-y-2">
        {players.map((p) => (
          <li key={p.id ?? p.name} className="flex items-center justify-between gap-2">
            <PlayerChip player={p} you={p.id === youId} />
            {showCheckIn && (checkedIn.has(p.id ?? '') ? <Badge tone="green">✓ here</Badge> : <Badge tone="gray">on the way</Badge>)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** `children` renders below the teams (used for the admin match controls). */
export function LiveMatchCard({ state, youId, children }: { state: TableState; youId: string; children?: ReactNode }) {
  const m = state.currentMatch;
  const left = useCountdown(m?.status === 'READY' ? m.checkInDeadline : null);
  const elapsed = useElapsed(m && m.status !== 'READY' ? m.startedAt : null);

  if (!m) {
    return (
      <Card title="On the table">
        {state.champions ? (
          <EmptyState icon="👑" title={`${teamNames(state.champions.players)} hold the table`}>
            Streak {state.champions.streak}. Waiting for challengers – {state.waitingCount === 0 ? 'nobody is in the queue.' : 'a full team is needed.'}
          </EmptyState>
        ) : (
          <EmptyState title="The table is free">Scan the QR code to start a game.</EmptyState>
        )}
      </Card>
    );
  }

  const status = STATUS[m.status] ?? { label: m.status, tone: 'amber' as const };
  const checked = new Set(m.checkedIn.map((p) => p.id ?? ''));
  return (
    <Card title="On the table" action={<Badge tone={status.tone}>{status.label}</Badge>}>
      <p className="mb-3 text-sm text-gray-500">
        Match #{m.matchNumber} · {m.matchType === 'DOUBLES' ? 'Doubles' : 'Singles'}
        {state.champions && state.champions.streak > 0 && ` · champions' streak ${state.champions.streak}`}
        {elapsed !== null && <span className="tabular-nums"> · {formatDuration(elapsed)}</span>}
        {left !== null && <span className="font-semibold text-amber-800 tabular-nums"> · check-in closes in {formatDuration(left)}</span>}
      </p>
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
        <Team players={m.teamA} label="Team A" champion={m.championSide === 'A'} checkedIn={checked} showCheckIn={m.status === 'READY'} youId={youId} />
        <span className="self-center rounded-full bg-brand-900 px-3 py-1 text-xs font-black text-accent-300">VS</span>
        <Team players={m.teamB} label="Team B" champion={m.championSide === 'B'} checkedIn={checked} showCheckIn={m.status === 'READY'} youId={youId} />
      </div>
      {m.status === 'PAUSED' && m.pauseReason && <p className="mt-3 text-sm text-red-700">⏸ {m.pauseReason}</p>}
      {children}
    </Card>
  );
}
