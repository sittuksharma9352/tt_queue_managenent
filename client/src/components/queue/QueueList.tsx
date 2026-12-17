import type { QueueGroup } from '../../types/api';
import { Badge } from '../ui/Badge';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { PlayerChip } from '../ui/PlayerChip';

/** The full waiting line, in the exact order the server will call teams. */
export function QueueList({ groups, waitingCount, youId }: { groups: QueueGroup[]; waitingCount: number; youId: string }) {
  return (
    <Card title={`Waiting line · ${waitingCount} ${waitingCount === 1 ? 'player' : 'players'}`}>
      {groups.length === 0 ? (
        <EmptyState icon="🕐" title="Nobody is waiting">Scan the QR code to be first in line.</EmptyState>
      ) : (
        <ol className="divide-y divide-gray-100">
          {groups.map((g) => {
            const isYou = g.players.some((p) => p.id === youId);
            return (
              <li key={g.position} className={`flex items-center gap-3 py-3 ${isYou ? '-mx-2 rounded-xl bg-accent-100 px-2' : ''}`}>
                <span
                  className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-black ${g.position === 1 ? 'bg-accent-300 text-brand-950' : 'bg-brand-900 text-white'}`}
                  aria-label={`Position ${g.position}`}
                >
                  {g.position}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
                  {g.players.map((p) => (
                    <PlayerChip key={p.id ?? p.name} player={p} you={p.id === youId} size="sm" />
                  ))}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {g.position === 1 && g.complete && <Badge tone="dark">next up</Badge>}
                  {!g.complete && <Badge tone="amber">needs partner</Badge>}
                  <span className="text-xs text-gray-400">#{Math.min(...g.players.map((p) => p.queueNumber))}</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
