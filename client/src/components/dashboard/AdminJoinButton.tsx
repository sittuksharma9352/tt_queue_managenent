import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import { errorMessage } from '../../lib/api';

/** Admins show the QR on their own phone, so they can't scan it: one tap puts them in the queue instead. */
export function AdminJoinButton({ onJoined, className = '' }: { onJoined?: () => void; className?: string }) {
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (user?.role !== 'ADMIN') return null;
  const join = async () => {
    setBusy(true);
    try {
      const r = await adminApi.addToQueue(user.id);
      toast.show(r.outcome === 'JOINED' ? "You're in the queue! 🎉" : "You're already in the queue.", 'success');
      onJoined?.();
    } catch (err) {
      toast.show(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void join()}
      className={`w-full rounded-xl bg-white px-5 py-3 text-center text-base font-bold text-brand-900 ring-2 ring-accent-300 hover:bg-green-50 disabled:opacity-60 ${className}`}
    >
      {busy ? 'Joining…' : '🙋 Join the queue myself (no scan)'}
    </button>
  );
}
