import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAction } from '../../hooks/useAction';
import { controlApi } from '../../lib/adminApi';
import { teamNames } from '../../lib/format';
import type { TableState } from '../../types/api';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ControllerPicker } from './ControllerPicker';

type Pending = null | { kind: 'confirm' } | { kind: 'reject' } | { kind: 'declare'; side: 'A' | 'B' };

function Controls({ state: s, isAdmin, onChanged }: { state: TableState; isAdmin: boolean; onChanged: () => void }) {
  const { busy, run } = useAction(onChanged);
  const [pending, setPending] = useState<Pending>(null);
  const m = s.currentMatch;
  const team = (side: 'A' | 'B') => teamNames(side === 'A' ? m?.teamA : m?.teamB);
  const canDecide = !!m?.id && ['IN_PROGRESS', 'RESULT_PENDING', 'DISPUTED', 'PAUSED'].includes(m.status);
  const report = m?.status === 'RESULT_PENDING' ? m.resultReport : null;
  const btn = 'rounded-2xl px-[1.5vw] py-[1vw] text-[clamp(16px,1.4vw,28px)] font-black disabled:opacity-60';

  const go = async () => {
    if (!pending || !m?.id) return;
    const ok =
      pending.kind === 'confirm'
        ? await run('confirm', () => controlApi.confirmResult(m.id!, m.version), 'Result confirmed')
        : pending.kind === 'reject'
          ? await run('reject', () => controlApi.rejectResult(m.id!, m.version), 'Result rejected – the players will report again')
        : await run('declare', () => controlApi.declareWinner(m.id!, pending.side, m.version), `${team(pending.side)} won`);
    if (ok) setPending(null);
  };

  return (
    <section aria-label="Result controls" className="rounded-3xl bg-white/10 p-[max(2%,14px)] ring-2 ring-accent-300/60">
      <p className="text-[clamp(11px,0.85vw,16px)] font-bold tracking-[0.15em] text-accent-300 uppercase">
        {isAdmin ? '🛠️ Admin' : '🎮 Match controller'} · only you see this
      </p>
      {m?.id && m.status === 'READY' ? (
        <button type="button" disabled={busy !== null} onClick={() => void run('start', () => controlApi.startMatch(m.id!, m.version), 'Match started')} className={`${btn} mt-[1%] w-full bg-accent-300 text-brand-950`}>
          ▶ Start the match
        </button>
      ) : canDecide ? (
        <>
          <p className="mt-[0.5%] text-[clamp(14px,1.25vw,24px)] text-white/90">
            {report ? (
              <>
                {report.reportedBy.name} says <strong>{team(report.winnerSide)}</strong> won.{' '}
                <button type="button" onClick={() => setPending({ kind: 'confirm' })} className="ml-2 rounded-xl bg-accent-300 px-3 py-1 font-bold text-brand-950">
                  ✓ Confirm
                </button>
                <button type="button" onClick={() => setPending({ kind: 'reject' })} className="ml-2 rounded-xl px-3 py-1 font-bold text-white ring-1 ring-white/50">
                  ✗ Reject
                </button>
              </>
            ) : (
              'Who won?'
            )}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-[max(1vw,10px)]">
            {(['A', 'B'] as const).map((side) => (
              <button key={side} type="button" disabled={busy !== null} onClick={() => setPending({ kind: 'declare', side })} className={`${btn} min-h-14 bg-white px-3 leading-tight text-brand-950 [overflow-wrap:anywhere] hover:bg-accent-200`}>
                🏆 {team(side)}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="mt-1 text-sm text-white/70">No match on the table. When one is playing, choose the winner here.</p>
      )}
      <ControllerPicker state={s} busy={busy} run={run} />
      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === 'declare' ? `${team(pending.side)} won?` : pending?.kind === 'reject' ? 'Reject the reported result?' : 'Confirm the reported result?'}
        confirmLabel={pending?.kind === 'reject' ? 'Reject' : 'Confirm'}
        loading={busy !== null}
        onCancel={() => setPending(null)}
        onConfirm={() => void go()}
      >
        <p>{pending?.kind === 'reject' ? 'The match goes back to playing and the players report again.' : 'This decides the match. Winners stay on the table, losers go back to the queue.'}</p>
      </ConfirmDialog>
    </section>
  );
}

/** Result buttons on the TV board for an admin or the match controller who opened it while logged in. */
export function DisplayResultControls({ state, onChanged }: { state: TableState; onChanged: () => void }) {
  const { user } = useAuth();
  // Without ids the state came from the public API (the TV itself): never show controls.
  if (!user || !(user.role === 'ADMIN' || (state.controller?.id && state.controller.id === user.id))) return null;
  return <Controls state={state} isAdmin={user.role === 'ADMIN'} onChanged={onChanged} />;
}
