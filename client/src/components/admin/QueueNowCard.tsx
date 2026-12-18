import type { TableState } from '../../types/api';
import { Card } from '../ui/Card';

/** At a glance for admins: who is on the table and who is waiting, in turn order. Live. */
export function QueueNowCard({ state }: { state: TableState | null }) {
  if (!state) return null;
  const m = state.currentMatch;
  const waiting = state.upcoming.flatMap((g) => g.players.map((p) => ({ ...p, group: g.position })));
  const controllerId = state.controller?.id;
  const tag = (id?: string) => (id && id === controllerId ? ' 🎮' : '');

  return (
    <Card title={`Queue right now · ${(m ? m.teamA.length + m.teamB.length : 0) + waiting.length} players`}>
      {!state.session ? (
        <p className="text-sm text-gray-600">No session is open.</p>
      ) : (
        <div className="space-y-3 text-sm">
          <div>
            <p className="text-xs font-semibold tracking-wide text-gray-500 uppercase">On the table</p>
            {m ? (
              <p className="mt-1 font-medium text-gray-900">
                {m.teamA.map((p) => p.name + tag(p.id)).join(' & ')} <span className="text-gray-400">vs</span>{' '}
                {m.teamB.map((p) => p.name + tag(p.id)).join(' & ')}
              </p>
            ) : (
              <p className="mt-1 text-gray-600">Nobody</p>
            )}
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-gray-500 uppercase">Waiting · {waiting.length}</p>
            {waiting.length === 0 ? (
              <p className="mt-1 text-gray-600">Nobody is waiting.</p>
            ) : (
              <ol className="mt-1 space-y-1">
                {state.upcoming.map((g) => (
                  <li key={g.position} className="flex items-baseline gap-2">
                    <span className="w-7 shrink-0 text-right font-semibold text-brand-800 tabular-nums">{g.position}.</span>
                    <span className="text-gray-900">
                      {g.players.map((p) => p.name + tag(p.id)).join(' & ')}
                      {!g.complete && <span className="ml-1 text-xs text-gray-500">(waiting for a partner)</span>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
