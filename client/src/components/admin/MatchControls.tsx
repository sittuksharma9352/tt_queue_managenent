import { useState } from 'react';
import { adminApi } from '../../lib/adminApi';
import { teamNames } from '../../lib/format';
import type { TableMatch, TableState } from '../../types/api';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Select } from '../ui/Select';
import { TextField } from '../ui/TextField';
import { useAction } from '../../hooks/useAction';

type Dialog = null | 'start' | 'declare' | 'cancel' | 'forfeit' | 'replace' | 'reject';

/** Admin actions for the active match. Which buttons appear depends on the match status. */
export function MatchControls({ state, onChanged }: { state: TableState; onChanged: () => void }) {
  const m = state.currentMatch as (TableMatch & { id: string }) | null;
  const { busy, run } = useAction(onChanged);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [winner, setWinner] = useState<'A' | 'B'>('A');
  const [scoreA, setScoreA] = useState('');
  const [scoreB, setScoreB] = useState('');
  const [reason, setReason] = useState('');
  const [outUser, setOutUser] = useState('');
  const [inUser, setInUser] = useState('');

  if (!m?.id) return null;
  const close = () => setDialog(null);
  const withdrawn = m.withdrawn ?? [];
  const waitingPlayers = state.upcoming.flatMap((g) => g.players).filter((p) => p.id);
  const canDeclare = ['IN_PROGRESS', 'RESULT_PENDING', 'DISPUTED', 'PAUSED'].includes(m.status);
  const report = m.resultReport;

  const openDeclare = () => {
    setWinner(report?.winnerSide ?? 'A');
    setScoreA(report?.scores ? String(report.scores.teamA) : '');
    setScoreB(report?.scores ? String(report.scores.teamB) : '');
    setDialog('declare');
  };

  const done = async (ok: Promise<boolean>) => {
    if (await ok) close();
  };

  return (
    <div className="mt-4 space-y-3 border-t border-gray-100 pt-4">
      {report && (
        <Alert tone={m.status === 'DISPUTED' ? 'warning' : 'info'}>
          <strong>{report.reportedBy.name}</strong> reported: {teamNames(report.winnerSide === 'A' ? m.teamA : m.teamB)} won
          {report.scores ? ` (${report.scores.teamA}–${report.scores.teamB})` : ''}.
          {m.status === 'DISPUTED' ? ' The result is disputed – please declare the winner.' : ' Please confirm it, reject it, or declare the correct winner.'}
        </Alert>
      )}
      {m.status === 'PAUSED' && withdrawn.length > 0 && (
        <Alert tone="warning">
          {teamNames(withdrawn)} left during the match. Forfeit it (their team loses), replace the player with someone from the queue, or cancel it.
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        {m.status === 'READY' && (
          <Button onClick={() => void run('start', () => adminApi.startMatch(m.id, m.version), 'Match started')} loading={busy === 'start'}>
            ▶ Start now
          </Button>
        )}
        {m.status === 'RESULT_PENDING' && report && (
          <>
            <Button onClick={() => void run('confirm', () => adminApi.confirmResult(m.id, m.version), 'Result confirmed')} loading={busy === 'confirm'}>
              ✓ Confirm result
            </Button>
            <Button variant="secondary" onClick={() => setDialog('reject')} loading={busy === 'reject'}>
              ✗ Reject
            </Button>
          </>
        )}
        {canDeclare && (
          <Button variant={m.status === 'RESULT_PENDING' ? 'secondary' : 'primary'} onClick={openDeclare} loading={busy === 'declare'}>
            🏆 {m.status === 'RESULT_PENDING' ? 'Declare a different result' : 'Declare winner'}
          </Button>
        )}
        {m.status === 'PAUSED' && withdrawn.length > 0 && (
          <>
            <Button variant="secondary" onClick={() => setDialog('forfeit')} loading={busy === 'forfeit'}>
              Forfeit
            </Button>
            <Button
              variant="secondary"
              disabled={waitingPlayers.length === 0}
              title={waitingPlayers.length === 0 ? 'Nobody is waiting in the queue' : undefined}
              onClick={() => {
                setOutUser(withdrawn[0]?.id ?? '');
                setInUser(waitingPlayers[0]?.id ?? '');
                setDialog('replace');
              }}
            >
              Replace player
            </Button>
          </>
        )}
        <Button variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => { setReason(''); setDialog('cancel'); }} loading={busy === 'cancel'}>
          Cancel match
        </Button>
      </div>

      <ConfirmDialog
        open={dialog === 'reject'}
        title="Reject the reported result?"
        confirmLabel="Reject"
        tone="danger"
        loading={busy === 'reject'}
        onCancel={close}
        onConfirm={() => void done(run('reject', () => adminApi.rejectResult(m.id, m.version), 'Result rejected – the players will report again'))}
      >
        <p>The match goes back to “playing” and the players are asked to report the result again.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'start'}
        title="Start the match now?"
        confirmLabel="Start"
        loading={busy === 'start'}
        onCancel={close}
        onConfirm={() => void done(run('start', () => adminApi.startMatch(m.id, m.version), 'Match started'))}
      >
        Use this when everyone is at the table but not all players checked in.
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'declare'}
        title="Declare the winner"
        confirmLabel="Declare winner"
        loading={busy === 'declare'}
        onCancel={close}
        onConfirm={() =>
          void done(
            run(
              'declare',
              () =>
                adminApi.declareWinner(m.id, {
                  winnerSide: winner,
                  scores: scoreA !== '' && scoreB !== '' ? { teamA: Number(scoreA), teamB: Number(scoreB) } : null,
                  version: m.version,
                }),
              'Winner declared',
            ),
          )
        }
      >
        <fieldset className="mt-2 space-y-2">
          <legend className="sr-only">Winning team</legend>
          {(['A', 'B'] as const).map((s) => (
            <label key={s} className={`flex cursor-pointer items-center gap-3 rounded-xl p-3 ring-1 ${winner === s ? 'bg-accent-100 ring-accent-300' : 'ring-gray-200'}`}>
              <input type="radio" name="winner" checked={winner === s} onChange={() => setWinner(s)} className="accent-brand-800" />
              <span className="font-semibold text-gray-900">
                Team {s}: {teamNames(s === 'A' ? m.teamA : m.teamB)}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <TextField label="Team A points" type="number" inputMode="numeric" min={0} max={99} value={scoreA} onChange={(e) => setScoreA(e.target.value)} />
          <TextField label="Team B points" type="number" inputMode="numeric" min={0} max={99} value={scoreB} onChange={(e) => setScoreB(e.target.value)} />
        </div>
        <p className="mt-2 text-xs text-gray-500">Scores are optional. The winners stay on the table.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'cancel'}
        title="Cancel this match?"
        tone="danger"
        confirmLabel="Cancel match"
        cancelLabel="Keep match"
        loading={busy === 'cancel'}
        onCancel={close}
        onConfirm={() => {
          if (reason.trim().length < 3) return;
          void done(run('cancel', () => adminApi.cancelMatch(m.id, reason.trim(), m.version), 'Match cancelled'));
        }}
      >
        <p>No result is recorded. Challengers go back to the queue with their original positions.</p>
        <TextField className="mt-3" label="Reason (shown in the log)" value={reason} onChange={(e) => setReason(e.target.value)} error={reason !== '' && reason.trim().length < 3 ? 'At least 3 characters' : undefined} placeholder="e.g. Table needed for a meeting" />
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'forfeit'}
        title="Forfeit the match?"
        tone="danger"
        confirmLabel="Forfeit"
        loading={busy === 'forfeit'}
        onCancel={close}
        onConfirm={() => void done(run('forfeit', () => adminApi.forfeit(m.id, m.version), 'Match forfeited'))}
      >
        The team of {teamNames(withdrawn)} loses. The other team wins and stays on the table.
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'replace'}
        title="Replace a player"
        confirmLabel="Replace & resume"
        loading={busy === 'replace'}
        onCancel={close}
        onConfirm={() => {
          if (!outUser || !inUser) return;
          void done(run('replace', () => adminApi.replacePlayer(m.id, outUser, inUser, m.version), 'Player replaced'));
        }}
      >
        <div className="mt-2 space-y-3">
          <Select label="Player who left" value={outUser} onChange={(e) => setOutUser(e.target.value)}>
            {withdrawn.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select label="Replacement from the queue" value={inUser} onChange={(e) => setInUser(e.target.value)}>
            {waitingPlayers.map((p) => (
              <option key={p.id} value={p.id}>
                #{p.queueNumber} {p.name}
              </option>
            ))}
          </Select>
        </div>
      </ConfirmDialog>
    </div>
  );
}
