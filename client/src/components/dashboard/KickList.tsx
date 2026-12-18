import { useState } from 'react';
import { useAction } from '../../hooks/useAction';
import { controlApi } from '../../lib/adminApi';
import type { TableState } from '../../types/api';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';

/** For the controller: free up a spot when someone left without updating the app. */
export function KickList({ state, selfId, onChanged }: { state: TableState; selfId: string; onChanged: () => void }) {
  const { busy, run } = useAction(onChanged);
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const m = state.currentMatch;
  const people = [
    ...(m ? [...m.teamA, ...m.teamB].map((p) => ({ ...p, where: 'Playing' })) : []),
    ...state.upcoming.flatMap((g) => g.players.map((p) => ({ ...p, where: g.position === 1 ? 'Next up' : `Turn ${g.position}` }))),
  ].filter((p, i, all) => p.id && p.id !== selfId && all.findIndex((x) => x.id === p.id) === i);

  if (people.length === 0) return null;
  return (
    <details className="mt-4 rounded-xl bg-gray-50 ring-1 ring-gray-200">
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-gray-800">🚪 Someone left? Kick them out</summary>
      <ul className="divide-y divide-gray-200 px-3 pb-2">
        {people.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 py-2">
            <span className="text-sm">
              <strong>{p.name}</strong> <span className="text-xs text-gray-500">· {p.where}</span>
            </span>
            <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => setTarget({ id: p.id!, name: p.name })}>
              Kick out
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={target !== null}
        title={`Kick out ${target?.name ?? ''}?`}
        tone="danger"
        confirmLabel="Kick out"
        loading={busy === 'kick'}
        onCancel={() => setTarget(null)}
        onConfirm={() => void run('kick', () => controlApi.kick(target!.id), `${target?.name} was removed`).then((ok) => ok && setTarget(null))}
      >
        They are removed from the queue (or the table) so the game can go on. They can scan again to rejoin.
      </ConfirmDialog>
    </details>
  );
}
