import { useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useCountdown } from '../../hooks/useCountdown';
import { useToast } from '../../context/ToastContext';
import type { MyMatch, Side } from '../../types/api';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { TeamsVersus } from './TeamsVersus';

interface Props {
  match: MyMatch;
  me: { id: string; name: string };
  onChanged: () => void;
}

const statusLabel: Record<string, { text: string; tone: 'green' | 'dark' | 'amber' | 'red' | 'gray' }> = {
  READY: { text: 'Get ready', tone: 'amber' },
  IN_PROGRESS: { text: 'Playing now', tone: 'dark' },
  RESULT_PENDING: { text: 'Result pending', tone: 'amber' },
  PAUSED: { text: 'Paused', tone: 'red' },
  DISPUTED: { text: 'Disputed', tone: 'red' },
};

function CheckIn({ match, onChanged }: { match: MyMatch; onChanged: () => void }) {
  const left = useCountdown(match.checkInDeadline);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (match.checkedIn) {
    return <p className="rounded-xl bg-accent-100 px-4 py-3 text-sm font-medium text-brand-900">✅ You are checked in. Waiting for the others…</p>;
  }
  const mm = left !== null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
  return (
    <div className="space-y-2">
      <Button
        size="lg"
        block
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api.post('/queue/check-in');
            toast.show('Checked in. Have a great game!', 'success');
            onChanged();
          } catch (err) {
            toast.show(errorMessage(err), 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        I'm at the table – Check in
      </Button>
      {left !== null && (
        <p className={`text-center text-sm ${left <= 30 ? 'font-semibold text-red-700' : 'text-gray-600'}`}>
          Check in within <span className="tabular-nums">{mm}</span> or your spot goes to the next player.
        </p>
      )}
    </div>
  );
}

function ReportResult({ match, onChanged }: { match: MyMatch; onChanged: () => void }) {
  const toast = useToast();
  const [winner, setWinner] = useState<Side | null>(null);
  const [mine, setMine] = useState('');
  const [theirs, setTheirs] = useState('');
  const [busy, setBusy] = useState(false);
  const opp: Side = match.mySide === 'A' ? 'B' : 'A';

  const submit = async () => {
    if (!winner) return;
    setBusy(true);
    try {
      const my = mine === '' ? null : Number(mine);
      const th = theirs === '' ? null : Number(theirs);
      const scores =
        my !== null && th !== null ? (match.mySide === 'A' ? { teamA: my, teamB: th } : { teamA: th, teamB: my }) : null;
      await api.post(`/matches/${match.id}/report`, { winnerSide: winner, scores });
      toast.show('Result sent. Waiting for the other team to confirm.', 'success');
      setWinner(null);
      onChanged();
    } catch (err) {
      toast.show(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button size="lg" onClick={() => setWinner(match.mySide)}>
          🏆 We won
        </Button>
        <Button size="lg" variant="secondary" onClick={() => setWinner(opp)}>
          They won
        </Button>
      </div>
      <ConfirmDialog
        open={winner !== null}
        title={winner === match.mySide ? 'Report: your team won?' : 'Report: the other team won?'}
        confirmLabel="Send result"
        loading={busy}
        onCancel={() => setWinner(null)}
        onConfirm={() => void submit()}
      >
        <p>The other team will be asked to confirm. Scores are optional.</p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="text-xs font-medium text-gray-600">
            Your points
            <input inputMode="numeric" min={0} max={99} type="number" value={mine} onChange={(e) => setMine(e.target.value)} className="mt-1 h-11 w-full rounded-xl border border-gray-300 px-3 text-base" />
          </label>
          <label className="text-xs font-medium text-gray-600">
            Their points
            <input inputMode="numeric" min={0} max={99} type="number" value={theirs} onChange={(e) => setTheirs(e.target.value)} className="mt-1 h-11 w-full rounded-xl border border-gray-300 px-3 text-base" />
          </label>
        </div>
      </ConfirmDialog>
    </>
  );
}

function RespondToResult({ match, onChanged }: { match: MyMatch; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<'confirm' | 'reject' | null>(null);
  const report = match.resultReport!;
  const theyClaimWin = report.winnerSide !== match.mySide;
  const act = async (kind: 'confirm' | 'reject') => {
    setBusy(kind);
    try {
      await api.post(`/matches/${match.id}/${kind}`);
      toast.show(kind === 'confirm' ? 'Result confirmed.' : 'Result disputed. An admin will decide.', kind === 'confirm' ? 'success' : 'warning');
      onChanged();
    } catch (err) {
      toast.show(errorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-3 rounded-xl bg-amber-50 p-4 ring-1 ring-amber-200">
      <p className="font-semibold text-amber-900">
        The other team reported: {theyClaimWin ? 'they won' : 'your team won'}
        {report.scores ? ` (${report.scores.teamA}–${report.scores.teamB})` : ''}. Is that correct?
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => void act('confirm')} loading={busy === 'confirm'} disabled={busy !== null}>
          Yes, confirm
        </Button>
        <Button variant="danger" onClick={() => void act('reject')} loading={busy === 'reject'} disabled={busy !== null}>
          No, dispute
        </Button>
      </div>
    </div>
  );
}

export function MatchPanel({ match, me, onChanged }: Props) {
  const badge = statusLabel[match.status] ?? { text: match.status, tone: 'gray' as const };
  const myTeam = [{ id: me.id, name: me.name }, ...match.teammates];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={badge.tone}>{badge.text}</Badge>
        <span className="text-sm text-gray-500">
          Match #{match.matchNumber} · {match.matchType === 'DOUBLES' ? 'Doubles' : 'Singles'}
        </span>
        {match.isChampionSide && <Badge tone="green">👑 Holding the table</Badge>}
      </div>

      <TeamsVersus left={myTeam} right={match.opponents} leftLabel="Your team" rightLabel="Opponents" youId={me.id} highlightLeft />

      {match.status === 'READY' && <CheckIn match={match} onChanged={onChanged} />}
      {match.status === 'IN_PROGRESS' && <ReportResult match={match} onChanged={onChanged} />}
      {match.status === 'RESULT_PENDING' && match.canRespondToResult && <RespondToResult match={match} onChanged={onChanged} />}
      {match.status === 'RESULT_PENDING' && !match.canRespondToResult && (
        <p className="rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-700 ring-1 ring-gray-200">⏳ Result sent. Waiting for the other team to confirm.</p>
      )}
      {match.status === 'PAUSED' && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">⏸ A player left during the match. An admin will decide how to continue.</p>
      )}
      {match.status === 'DISPUTED' && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">⚖️ The result is disputed. An admin will declare the winner.</p>
      )}
    </div>
  );
}
