import { Link } from 'react-router';
import { formatDuration } from '../../lib/format';
import type { HistoryMatch, PlayerRef } from '../../types/api';
import { Badge } from '../ui/Badge';

function Names({ players, bold, youId }: { players: PlayerRef[]; bold: boolean; youId?: string }) {
  return (
    <span className={bold ? 'font-bold text-gray-900' : 'text-gray-600'}>
      {players.map((p, i) => (
        <span key={p.id ?? p.name}>
          {i > 0 && ' & '}
          {p.id && p.id !== youId ? (
            <Link to={`/players/${p.id}`} className="hover:underline">
              {p.name}
            </Link>
          ) : (
            <span>{p.id === youId ? 'You' : p.name}</span>
          )}
        </span>
      ))}
    </span>
  );
}

const RESULT = {
  WON: { label: 'Won', tone: 'green' as const, bar: 'bg-brand-700' },
  LOST: { label: 'Lost', tone: 'red' as const, bar: 'bg-red-400' },
  CANCELLED: { label: 'Cancelled', tone: 'gray' as const, bar: 'bg-gray-300' },
};

/** `youId` labels the signed-in user as "You"; `perspectiveId` (default: you) decides whose team comes first. */
export function MatchRow({ match, youId, perspectiveId = youId }: { match: HistoryMatch; youId?: string; perspectiveId?: string }) {
  const result = match.result ? RESULT[match.result] : match.status === 'CANCELLED' ? RESULT.CANCELLED : null;
  const date = match.completedAt ?? match.startedAt;
  // The viewer's own team is always shown first, with the score in the same order.
  const flip = !!perspectiveId && match.teamB.some((p) => p.id === perspectiveId);
  const left = flip ? { players: match.teamB, side: 'B' } : { players: match.teamA, side: 'A' };
  const right = flip ? { players: match.teamA, side: 'A' } : { players: match.teamB, side: 'B' };
  return (
    <li className="flex gap-3 rounded-xl bg-white p-3 ring-1 ring-gray-200">
      <span aria-hidden="true" className={`w-1 shrink-0 rounded-full ${result?.bar ?? 'bg-brand-800'}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
          <span>#{match.matchNumber}</span>
          <span>{match.matchType === 'DOUBLES' ? 'Doubles' : 'Singles'}</span>
          {date && <span>{new Date(date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>}
          {match.durationSeconds !== null && <span>{formatDuration(match.durationSeconds)}</span>}
          {match.forfeit && <Badge tone="amber">forfeit</Badge>}
        </div>
        <p className="mt-1 text-sm">
          <Names players={left.players} bold={match.winnerSide === left.side} youId={youId} />
          <span className="mx-1.5 text-xs font-black text-brand-700">vs</span>
          <Names players={right.players} bold={match.winnerSide === right.side} youId={youId} />
        </p>
        {match.status === 'CANCELLED' && match.cancelReason && <p className="mt-0.5 text-xs text-gray-500">{match.cancelReason}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-end justify-between gap-1">
        {result && <Badge tone={result.tone}>{result.label}</Badge>}
        {match.scores && match.status === 'COMPLETED' && (
          <span className="text-sm font-bold text-gray-800 tabular-nums">
            {flip ? `${match.scores.teamB}–${match.scores.teamA}` : `${match.scores.teamA}–${match.scores.teamB}`}
          </span>
        )}
      </div>
    </li>
  );
}
