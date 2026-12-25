import { useEffect, useRef, useState } from 'react';
import { useAction } from '../../hooks/useAction';
import { api } from '../../lib/api';
import { ordinal } from '../../lib/format';
import type { PartnerSwitchState } from '../../types/api';
import { Button } from '../ui/Button';

interface Props {
  data: PartnerSwitchState;
  myTurn: number;
  onChanged: () => void;
}

/** "Change partner": incoming requests first, then my open request, else the button to pick someone. */
export function PartnerSwitch({ data, myTurn, onChanged }: Props) {
  const { busy, run } = useAction(onChanged);
  const [open, setOpen] = useState(false);

  // Requests expire on their own: refresh once when the first one does.
  const refresh = useRef(onChanged);
  refresh.current = onChanged;
  const waits = [...data.received, ...(data.sent ? [data.sent] : [])].map((r) => r.expiresInMs);
  const nextExpiry = waits.length ? Math.min(...waits) : null;
  useEffect(() => {
    if (nextExpiry === null) return;
    const t = window.setTimeout(() => refresh.current(), nextExpiry + 500);
    return () => window.clearTimeout(t);
  }, [nextExpiry]);

  const send = async (key: string, path: string, body: object, success: string) => {
    const ok = await run(key, () => api.post(`/queue/partner-switch${path}`, body), success);
    if (!ok) onChanged(); // the queue probably moved: show the current state
    return ok;
  };
  const turnText = (turn: number) => (turn === myTurn ? `Your turn stays ${ordinal(turn)}` : `Your turn becomes ${ordinal(turn)}`);

  return (
    <div className="space-y-3">
      {data.offer && (
        <div role="alert" className="rounded-2xl border-2 border-brand-700 bg-green-50 p-4">
          <p className="text-lg leading-snug font-black text-brand-950">🏓 Play with {data.offer.name}?</p>
          <p className="mt-1 text-sm text-gray-700">
            {data.offer.name} needs a partner. Your turn becomes {ordinal(data.offer.turn)} (now {ordinal(myTurn)}). The first yes gets the place.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button size="lg" variant="secondary" disabled={!!busy} loading={busy === 'offer-no'} onClick={() => void send('offer-no', '/offer', { userId: data.offer!.id, accept: false }, 'OK, nothing changes for you.')}>
              No
            </Button>
            <Button size="lg" disabled={!!busy} loading={busy === 'offer-yes'} onClick={() => void send('offer-yes', '/offer', { userId: data.offer!.id, accept: true }, `${data.offer!.name} is now your partner`)}>
              Yes
            </Button>
          </div>
        </div>
      )}

      {data.received.map((r) => (
        <div key={r.id} role="alert" className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4">
          <p className="text-lg leading-snug font-black text-amber-950">🔄 {r.name} wants to be your partner</p>
          <p className="mt-1 text-sm text-amber-900">
            {turnText(r.newTurn)}
            {r.newTurn !== myTurn && ` (now ${ordinal(myTurn)})`}.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button size="lg" variant="secondary" disabled={!!busy} loading={busy === `no-${r.id}`} onClick={() => void send(`no-${r.id}`, '/respond', { userId: r.id, accept: false }, 'Declined. Your partner stays the same.')}>
              No
            </Button>
            <Button size="lg" disabled={!!busy} loading={busy === `yes-${r.id}`} onClick={() => void send(`yes-${r.id}`, '/respond', { userId: r.id, accept: true }, `${r.name} is now your partner`)}>
              Accept
            </Button>
          </div>
        </div>
      ))}

      {data.sent ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-gray-100 p-3">
          <p className="min-w-0 text-sm text-gray-700">
            ⏳ Waiting for <b className="[overflow-wrap:anywhere]">{data.sent.name}</b> to accept…
          </p>
          <Button size="sm" variant="secondary" loading={busy === 'cancel'} onClick={() => void send('cancel', '/cancel', {}, 'Request cancelled')}>
            Cancel
          </Button>
        </div>
      ) : (
        data.options.length > 0 && (
          <Button block variant="secondary" onClick={() => setOpen(true)}>
            🔄 Change partner
          </Button>
        )
      )}

      <PickDialog
        open={open}
        data={data}
        busy={busy}
        turnText={turnText}
        onClose={() => setOpen(false)}
        onPick={async (id, name) => {
          await send(`ask-${id}`, '', { userId: id }, `Request sent to ${name}`);
          setOpen(false);
        }}
      />
    </div>
  );
}

interface PickProps {
  open: boolean;
  data: PartnerSwitchState;
  busy: string | null;
  turnText: (turn: number) => string;
  onClose: () => void;
  onPick: (id: string, name: string) => void;
}

function PickDialog({ open, data, busy, turnText, onClose, onPick }: PickProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="pick-partner" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl p-0 shadow-xl backdrop:bg-black/40">
      <div className="p-5">
        <h2 id="pick-partner" className="text-lg font-bold text-gray-900">
          Who do you want to play with?
        </h2>
        <p className="mt-1 text-sm text-gray-600">They must accept. To keep it fair, you both play at the later of your two turns. Your old partner keeps a turn too.</p>
        <ul className="mt-3 max-h-[50vh] divide-y divide-gray-100 overflow-y-auto">
          {data.options.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-bold text-gray-900 [overflow-wrap:anywhere]">{o.name}</p>
                <p className="text-xs text-gray-500">{turnText(o.newTurn)}</p>
              </div>
              {o.declined ? (
                <span className="shrink-0 text-sm text-gray-500">Said no</span>
              ) : (
                <Button size="sm" className="shrink-0" disabled={!!busy} loading={busy === `ask-${o.id}`} onClick={() => onPick(o.id, o.name)}>
                  Ask
                </Button>
              )}
            </li>
          ))}
          {data.options.length === 0 && <li className="py-3 text-sm text-gray-500">Nobody else is waiting right now.</li>}
        </ul>
        <Button block variant="secondary" className="mt-4" onClick={onClose}>
          Close
        </Button>
      </div>
    </dialog>
  );
}
