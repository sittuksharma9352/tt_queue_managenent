import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useAction } from '../../hooks/useAction';
import { KickList } from './KickList';
import { controlApi } from '../../lib/adminApi';
import { teamNames } from '../../lib/format';
import type { TableState } from '../../types/api';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';

type Pending = null | { kind: 'start' } | { kind: 'confirm' } | { kind: 'reject' } | { kind: 'declare'; side: 'A' | 'B' };

/** Shown to the match controller: decide who won the match on the table. Nothing else. */
export function ControllerPanel({ state, onChanged }: { state: TableState; onChanged: () => void }) {
  const { busy, run } = useAction(onChanged);
  const [pending, setPending] = useState<Pending>(null);
  const { user } = useAuth();
  const m = state.currentMatch;
  const canDecide = m?.id && ['IN_PROGRESS', 'RESULT_PENDING', 'DISPUTED', 'PAUSED'].includes(m.status);
  const report = m?.resultReport ?? null;
  const team = (side: 'A' | 'B') => teamNames(side === 'A' ? m?.teamA : m?.teamB);

  const go = async () => {
    if (!m?.id || !pending) return;
    const ok =
      pending.kind === 'start'
        ? await run('start', () => controlApi.startMatch(m.id!, m.version), 'Match started')
        : pending.kind === 'confirm'
        ? await run('confirm', () => controlApi.confirmResult(m.id!, m.version), 'Result confirmed')
        : pending.kind === 'reject'
          ? await run('reject', () => controlApi.rejectResult(m.id!, m.version), 'Result rejected – the players will report again')
          : await run('declare', () => controlApi.declareWinner(m.id!, pending.side, m.version), `${team(pending.side)} won`);
    if (ok) setPending(null);
  };

  return (
    <section aria-label="Match controller" className="rounded-2xl bg-white p-4 ring-2 ring-brand-700">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-brand-800 uppercase">🎮 You're the match controller</h2>
        <Link to="/tv" className="text-sm font-semibold whitespace-nowrap text-brand-800 hover:underline">
          📺 TV board
        </Link>
      </div>
      {m?.id && m.status === 'READY' && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-gray-800">
            Next match: <strong>{team('A')}</strong> vs <strong>{team('B')}</strong>
          </p>
          <Button className="w-full" loading={busy === 'start'} onClick={() => void run('start', () => controlApi.startMatch(m.id!, m.version), 'Match started')}>
            ▶ Start the match
          </Button>
        </div>
      )}
      {m?.status === 'READY' ? null : !canDecide ? (
        <p className="mt-2 text-sm text-gray-600">Nothing to decide right now. When a match is being played, you can confirm who won here.</p>
      ) : (
        <div className="mt-3 space-y-3">
          {report && m.status === 'RESULT_PENDING' ? (
            <>
              <p className="text-sm text-gray-800">
                <strong>{report.reportedBy.name}</strong> reported: <strong>{team(report.winnerSide)}</strong> won
                {report.scores ? ` (${report.scores.teamA}–${report.scores.teamB})` : ''}.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={() => setPending({ kind: 'confirm' })}>✓ Confirm</Button>
                <Button variant="secondary" onClick={() => setPending({ kind: 'reject' })}>✗ Reject</Button>
              </div>
              <p className="text-xs text-gray-500">Or pick the winner yourself:</p>
            </>
          ) : (
            <p className="text-sm text-gray-800">Who won the match on the table?</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {(['A', 'B'] as const).map((side) => (
              <Button key={side} variant="secondary" onClick={() => setPending({ kind: 'declare', side })}>
                🏆 {team(side)}
              </Button>
            ))}
          </div>
        </div>
      )}
      <KickList state={state} selfId={user?.id ?? ''} onChanged={onChanged} />
      <ConfirmDialog
        open={pending !== null}
        title={
          pending?.kind === 'start'
            ? 'Start the match now?'
            : pending?.kind === 'confirm'
              ? 'Confirm the reported result?'
            : pending?.kind === 'reject'
              ? 'Reject the reported result?'
              : pending?.kind === 'declare'
                ? `${team(pending.side)} won?`
                : ''
        }
        confirmLabel={pending?.kind === 'reject' ? 'Reject' : pending?.kind === 'start' ? 'Start' : 'Confirm'}
        tone={pending?.kind === 'reject' ? 'danger' : 'primary'}
        loading={busy !== null}
        onCancel={() => setPending(null)}
        onConfirm={() => void go()}
      >
        <p>{pending?.kind === 'start' ? 'Start once all four players are at the table.' : pending?.kind === 'reject' ? 'The match goes back to playing and the players report again.' : 'This decides the match. Winners stay on the table, losers go back to the queue.'}</p>
      </ConfirmDialog>
    </section>
  );
}
