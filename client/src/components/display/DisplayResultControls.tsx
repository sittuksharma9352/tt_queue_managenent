import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAction } from '../../hooks/useAction';
import { useTableState } from '../../hooks/useQueue';
import { controlApi } from '../../lib/adminApi';
import { teamNames } from '../../lib/format';
import { ConfirmDialog } from '../ui/ConfirmDialog';

type Pending = null | { kind: 'confirm' } | { kind: 'declare'; side: 'A' | 'B' };

/** Inner part: only mounted for a logged-in viewer, so the TV itself never calls the private API. */
function Controls({ userId, isAdmin, onChanged }: { userId: string; isAdmin: boolean; onChanged: () => void }) {
  const table = useTableState();
  const refresh = () => {
    void table.refresh();
    onChanged();
  };
  const { busy, run } = useAction(refresh);
  const [pending, setPending] = useState<Pending>(null);
  const s = table.data;
  if (!s || !(isAdmin || s.controller?.id === userId)) return null;
  const m = s.currentMatch;
  if (!m?.id) return null;
  const team = (side: 'A' | 'B') => teamNames(side === 'A' ? m.teamA : m.teamB);
  const canDecide = ['IN_PROGRESS', 'RESULT_PENDING', 'DISPUTED', 'PAUSED'].includes(m.status);
  const report = m.status === 'RESULT_PENDING' ? m.resultReport : null;
  const btn = 'rounded-2xl px-[1.5vw] py-[1vw] text-[clamp(16px,1.4vw,28px)] font-black disabled:opacity-60';

  const go = async () => {
    if (!pending) return;
    const ok =
      pending.kind === 'confirm'
        ? await run('confirm', () => controlApi.confirmResult(m.id!, m.version), 'Result confirmed')
        : await run('declare', () => controlApi.declareWinner(m.id!, pending.side, m.version), `${team(pending.side)} won`);
    if (ok) setPending(null);
  };

  return (
    <section aria-label="Result controls" className="rounded-3xl bg-white/10 p-[2%] ring-2 ring-accent-300/60">
      <p className="text-[clamp(11px,0.85vw,16px)] font-bold tracking-[0.15em] text-accent-300 uppercase">
        {isAdmin ? '🛠️ Admin' : '🎮 Match controller'} · only you see this
      </p>
      {m.status === 'READY' ? (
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
              </>
            ) : (
              'Who won?'
            )}
          </p>
          <div className="mt-[1%] grid grid-cols-2 gap-[1vw]">
            {(['A', 'B'] as const).map((side) => (
              <button key={side} type="button" disabled={busy !== null} onClick={() => setPending({ kind: 'declare', side })} className={`${btn} truncate bg-white text-brand-950 hover:bg-accent-200`}>
                🏆 {team(side)}
              </button>
            ))}
          </div>
        </>
      ) : null}
      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === 'declare' ? `${team(pending.side)} won?` : 'Confirm the reported result?'}
        confirmLabel="Confirm"
        loading={busy !== null}
        onCancel={() => setPending(null)}
        onConfirm={() => void go()}
      >
        <p>This decides the match. Winners stay on the table, losers go back to the queue.</p>
      </ConfirmDialog>
    </section>
  );
}

/** Result buttons on the TV board for an admin or the match controller who opened it while logged in. */
export function DisplayResultControls({ onChanged }: { onChanged: () => void }) {
  const { user } = useAuth();
  if (!user) return null;
  return <Controls userId={user.id} isAdmin={user.role === 'ADMIN'} onChanged={onChanged} />;
}
