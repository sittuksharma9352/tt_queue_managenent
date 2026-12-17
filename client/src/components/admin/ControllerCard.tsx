import { useState } from 'react';
import { useAction } from '../../hooks/useAction';
import { adminApi } from '../../lib/adminApi';
import type { TableState } from '../../types/api';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Select } from '../ui/Select';

/**
 * Admin picks a "match controller": a player in the queue or playing who can confirm who won
 * while no admin is around. They get no queue rights. The role ends when they leave the queue.
 */
export function ControllerCard({ state, onChanged }: { state: TableState; onChanged: () => void }) {
  const { busy, run } = useAction(onChanged);
  const m = state.currentMatch;
  const candidates = [
    ...(m ? [...m.teamA, ...m.teamB] : []),
    ...state.upcoming.flatMap((g) => g.players),
  ].filter((p, i, all) => p.id && all.findIndex((x) => x.id === p.id) === i);
  const [pick, setPick] = useState('');
  const current = state.controller;

  return (
    <Card title="Match controller">
      <p className="text-xs text-gray-500">
        A player who can confirm who won when no admin is at the table. No queue rights. Must be in the queue or playing.
      </p>
      {current ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-green-50 px-3 py-2 ring-1 ring-green-200">
          <span className="text-sm">
            🎮 <strong>{current.name}</strong> is the controller
          </span>
          <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" loading={busy === 'remove'} onClick={() => void run('remove', () => adminApi.setController(null), 'Controller removed')}>
            Remove
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-gray-600">No controller right now.</p>
      )}
      {candidates.length > 0 ? (
        <div className="mt-3 flex items-end gap-2">
          <Select label={current ? 'Change to' : 'Choose a player'} className="min-w-0 flex-1" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Select…</option>
            {candidates
              .filter((p) => p.id !== current?.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </Select>
          <Button
            disabled={!pick}
            loading={busy === 'set'}
            onClick={() => void run('set', () => adminApi.setController(pick), 'Controller set').then((ok) => ok && setPick(''))}
          >
            Make controller
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-xs text-gray-500">Nobody is in the queue or playing yet.</p>
      )}
    </Card>
  );
}
