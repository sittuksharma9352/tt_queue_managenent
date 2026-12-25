import { useEffect, useRef, useState } from 'react';
import { controlApi } from '../../lib/adminApi';
import type { TableState } from '../../types/api';
import { Button } from '../ui/Button';

interface Props {
  state: TableState;
  busy: string | null;
  run: (key: string, fn: () => Promise<unknown>, success?: string) => Promise<boolean>;
}

/** Admin or current controller: choose who decides the matches (anyone playing or waiting). */
export function ControllerPicker({ state, busy, run }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const people = new Map<string, { name: string; where: string }>();
  const add = (list: Array<{ id?: string; name: string }> | undefined, where: string) =>
    list?.forEach((p) => p.id && !people.has(p.id) && people.set(p.id, { name: p.name, where }));
  add(state.currentMatch?.teamA, 'On the table');
  add(state.currentMatch?.teamB, 'On the table');
  add(state.champions?.players, 'On the table');
  state.upcoming.forEach((g) => add(g.players, `Turn ${g.position}`));

  return (
    <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/15 pt-3">
      <p className="min-w-0 text-sm text-white/80">
        🎮 Controller: <strong className="text-white [overflow-wrap:anywhere]">{state.controller?.name ?? 'nobody'}</strong>
      </p>
      <Button size="sm" variant="secondary" className="shrink-0" disabled={people.size === 0} onClick={() => setOpen(true)}>
        {state.controller ? 'Change' : 'Choose'}
      </Button>
      <dialog ref={ref} onClose={() => setOpen(false)} aria-labelledby="pick-controller" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl p-0 shadow-xl backdrop:bg-black/40">
        <div className="p-5 text-gray-900">
          <h2 id="pick-controller" className="text-lg font-bold">
            Who should be the controller?
          </h2>
          <p className="mt-1 text-sm text-gray-600">They can start matches, say who won and kick players out. There is one controller at a time.</p>
          <ul className="mt-3 max-h-[50vh] divide-y divide-gray-100 overflow-y-auto pr-3">
            {[...people].map(([id, p]) => (
              <li key={id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-bold [overflow-wrap:anywhere]">{p.name}</p>
                  <p className="text-xs text-gray-500">{p.where}</p>
                </div>
                {state.controller?.id === id ? (
                  <span className="shrink-0 text-sm font-semibold text-brand-800">Controller now</span>
                ) : (
                  <Button
                    size="sm"
                    className="shrink-0"
                    disabled={busy !== null}
                    loading={busy === `ctl-${id}`}
                    onClick={() => void run(`ctl-${id}`, () => controlApi.setController(id), `${p.name} is now the controller`).then((ok) => ok && setOpen(false))}
                  >
                    Make controller
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <Button block variant="secondary" className="mt-4" onClick={() => setOpen(false)}>
            Close
          </Button>
        </div>
      </dialog>
    </div>
  );
}
