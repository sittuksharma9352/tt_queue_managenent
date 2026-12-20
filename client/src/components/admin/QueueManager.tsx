import { useEffect, useState } from 'react';
import { adminApi } from '../../lib/adminApi';
import { api } from '../../lib/api';
import { useAction } from '../../hooks/useAction';
import type { AdminPlayer, Paged, PlayerRef, TableState } from '../../types/api';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { PlayerChip } from '../ui/PlayerChip';
import { Select } from '../ui/Select';

function AddPlayer({ onChanged }: { onChanged: () => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<AdminPlayer[]>([]);
  const { busy, run } = useAction(onChanged);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      api
        .get<Paged<AdminPlayer>>('/admin/players', { params: { search: term, status: 'ACTIVE', limit: 6 }, signal: ctrl.signal })
        .then((r) => setResults(r.data.items))
        .catch(() => undefined);
    }, 250);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  return (
    <div>
      <label htmlFor="add-player" className="mb-1 block text-sm font-medium text-gray-700">
        Add a player to the queue
      </label>
      <input
        id="add-player"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search by name, phone or email"
        className="h-11 w-full rounded-xl border border-gray-300 px-3 text-base outline-none focus:border-brand-700 focus:ring-2 focus:ring-accent-200 sm:text-sm"
      />
      {results.length > 0 && (
        <ul className="mt-2 divide-y divide-gray-100 rounded-xl ring-1 ring-gray-200">
          {results.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{p.name}</span>
                <span className="block truncate text-xs text-gray-500">{p.email ?? p.phone}</span>
              </span>
              {p.queue ? (
                <Badge tone="gray">{p.queue.status.toLowerCase().replace('_', ' ')}</Badge>
              ) : (
                <Button
                  size="sm"
                  loading={busy === p.id}
                  onClick={async () => {
                    if (await run(p.id, () => adminApi.addToQueue(p.id), `${p.name} added to the queue`)) setQ('');
                  }}
                >
                  Add
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs text-gray-500">For players without a phone. Skips the QR check.</p>
    </div>
  );
}

/** Waiting line + champions with remove / re-pair tools. */
export function QueueManager({ state, onChanged }: { state: TableState; onChanged: () => void }) {
  const { busy, run } = useAction(onChanged);
  const [removing, setRemoving] = useState<PlayerRef | null>(null);
  const [pairOpen, setPairOpen] = useState(false);
  const [pairA, setPairA] = useState('');
  const [pairB, setPairB] = useState('');
  const waiting = state.upcoming.flatMap((g) => g.players).filter((p): p is typeof p & { id: string } => !!p.id);
  const champions = (state.champions?.players ?? []).filter((p) => p.id);

  return (
    <Card
      title={`Queue · ${state.waitingCount} waiting`}
      action={
        state.settings.allowManualAssignment && waiting.length >= 2 && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setPairA(waiting[0]!.id);
              setPairB(waiting[1]!.id);
              setPairOpen(true);
            }}
          >
            Re-pair players
          </Button>
        )
      }
    >
      {champions.length > 0 && !state.currentMatch && (
        <div className="mb-3 rounded-xl bg-accent-100 p-3">
          <p className="mb-2 text-xs font-semibold text-brand-900 uppercase">👑 Holding the table · streak {state.champions?.streak}</p>
          <ul className="space-y-1">
            {champions.map((p) => (
              <li key={p.id} className="flex items-center justify-between">
                <PlayerChip player={p} size="sm" />
                <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setRemoving(p)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {state.upcoming.length === 0 ? (
        <EmptyState icon="🕐" title="Nobody is waiting" />
      ) : (
        <ol className="divide-y divide-gray-100">
          {state.upcoming.map((g) => (
            <li key={g.position} className="flex items-start gap-3 py-2">
              <span className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-900 text-xs font-bold text-white">{g.position}</span>
              <div className="min-w-0 flex-1 space-y-1">
                {g.players.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <PlayerChip player={p} size="sm" />
                      <span className="text-xs text-gray-400">#{p.queueNumber}</span>
                    </span>
                    <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setRemoving(p)}>
                      Remove
                    </Button>
                  </div>
                ))}
                {!g.complete && <Badge tone="amber">needs partner</Badge>}
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-4 border-t border-gray-100 pt-4">
        <AddPlayer onChanged={onChanged} />
      </div>

      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${removing?.name ?? ''}?`}
        tone="danger"
        confirmLabel="Remove"
        loading={busy === 'remove'}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing?.id) return;
          if (await run('remove', () => adminApi.removeFromQueue(removing.id!), `${removing.name} removed`)) setRemoving(null);
        }}
      >
        They leave the queue (or the table). Their partner keeps their place and is paired with the next available player.
      </ConfirmDialog>

      <ConfirmDialog
        open={pairOpen}
        title="Re-pair players"
        confirmLabel="Make them partners"
        loading={busy === 'pair'}
        onCancel={() => setPairOpen(false)}
        onConfirm={async () => {
          if (!pairA || !pairB || pairA === pairB) return;
          if (await run('pair', () => adminApi.reassign(pairA, pairB), 'Partners updated')) setPairOpen(false);
        }}
      >
        <p>Makes two waiting players partners. Anyone left without a partner is re-paired in queue order. Queue numbers don't change.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {[
            ['Player 1', pairA, setPairA],
            ['Player 2', pairB, setPairB],
          ].map(([label, value, set]) => (
            <Select key={label as string} label={label as string} value={value as string} onChange={(e) => (set as (v: string) => void)(e.target.value)}>
              {waiting.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.queueNumber} {p.name}
                </option>
              ))}
            </Select>
          ))}
        </div>
        {pairA === pairB && <p className="mt-2 text-xs text-red-700">Choose two different players.</p>}
      </ConfirmDialog>
    </Card>
  );
}
