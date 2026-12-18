import { useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import type { MyStatus } from '../../types/api';
import { ConfirmDialog } from '../ui/ConfirmDialog';

function explain(me: Exclude<MyStatus, { status: 'NOT_IN_QUEUE' }>): { title: string; body: string; label: string } {
  const m = me.match;
  if (m && ['IN_PROGRESS', 'PAUSED', 'RESULT_PENDING', 'DISPUTED'].includes(m.status)) {
    return {
      title: 'Leave during the match?',
      body: 'The match will be paused and an admin decides what happens (your team may lose by forfeit).',
      label: 'Leave match',
    };
  }
  if (m) return { title: 'Withdraw from this match?', body: 'The match will be re-formed with the next available player.', label: 'Withdraw' };
  if (me.isChampion) return { title: 'Leave the table?', body: 'You give up your winning streak. Your partner keeps the table.', label: 'Leave table' };
  return { title: 'Leave the queue?', body: 'You lose your place. Your partner will be paired with the next available player.', label: 'Leave queue' };
}

export function QuitButton({ me, onChanged }: { me: MyStatus; onChanged: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (me.status === 'NOT_IN_QUEUE') return null;
  const text = explain(me);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-xl border-2 border-red-600 bg-red-50 px-4 py-3 text-base font-bold text-red-700 hover:bg-red-100"
      >
        🚪 {text.label}
      </button>
      <ConfirmDialog
        open={open}
        title={text.title}
        tone="danger"
        confirmLabel={text.label}
        loading={busy}
        onCancel={() => setOpen(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api.post('/queue/quit');
            toast.show('You left.', 'info');
            setOpen(false);
            onChanged();
          } catch (err) {
            toast.show(errorMessage(err), 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        {text.body}
      </ConfirmDialog>
    </>
  );
}
