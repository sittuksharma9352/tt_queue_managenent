import { Link } from 'react-router';
import { teamNames } from '../../lib/format';
import type { TableState } from '../../types/api';
import { Badge } from '../ui/Badge';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';

/** Compact live view of the table: who is playing, who is next, the waiting line. */
export function TableSnapshot({ state, youId }: { state: TableState; youId: string }) {
  const m = state.currentMatch;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Currently playing" action={m && <Badge tone={m.status === 'IN_PROGRESS' ? 'dark' : 'amber'}>{m.status.replace('_', ' ').toLowerCase()}</Badge>}>
        {m ? (
          <div className="space-y-2">
            <p className="text-xs text-gray-500">
              Match #{m.matchNumber} · {m.matchType === 'DOUBLES' ? 'Doubles' : 'Singles'}
              {state.champions && state.champions.streak > 0 && ` · 👑 streak ${state.champions.streak}`}
            </p>
            <p className="text-lg font-bold text-gray-900">{teamNames(m.teamA)}</p>
            <p className="text-xs font-black text-brand-700">VS</p>
            <p className="text-lg font-bold text-gray-900">{teamNames(m.teamB)}</p>
          </div>
        ) : state.champions ? (
          <EmptyState icon="👑" title={`${teamNames(state.champions.players)} hold the table`}>
            Waiting for challengers.
          </EmptyState>
        ) : (
          <EmptyState title="The table is free">Scan the QR code to start a game.</EmptyState>
        )}
      </Card>

      <Card title={`Queue · ${state.waitingCount} waiting`} action={<Link to="/queue" className="text-sm font-semibold text-brand-800 hover:underline">Full queue</Link>}>
        {state.upcoming.length === 0 ? (
          <EmptyState icon="🕐" title="Nobody is waiting" />
        ) : (
          <ol className="space-y-2">
            {state.upcoming.slice(0, 6).map((g) => {
              const isYou = g.players.some((p) => p.id === youId);
              return (
                <li key={g.position} className={`flex items-center gap-3 rounded-xl px-3 py-2 ${isYou ? 'bg-accent-100 ring-1 ring-accent-300' : 'bg-gray-50'}`}>
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-900 text-xs font-bold text-white">{g.position}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{teamNames(g.players)}</span>
                  {!g.complete && <Badge tone="amber">needs partner</Badge>}
                  {isYou && <Badge tone="dark">you</Badge>}
                </li>
              );
            })}
            {state.upcoming.length > 6 && <li className="text-center text-xs text-gray-500">+{state.upcoming.length - 6} more</li>}
          </ol>
        )}
      </Card>
    </div>
  );
}
