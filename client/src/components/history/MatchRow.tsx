import { Link } from 'react-router';
import type { HistoryMatch, PlayerRef } from '../../types/api';

function Names({ players, youId }: { players: PlayerRef[]; youId?: string }) {
  return (
    <>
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
    </>
  );
}

export function matchTime(m: HistoryMatch, withDate: boolean): string {
  const raw = m.completedAt ?? m.startedAt;
  if (!raw) return '';
  const d = new Date(raw);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return withDate && d.toDateString() !== new Date().toDateString() ? `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}` : time;
}

/**
 * One finished match, said in plain words.
 * - When `perspectiveId` (default: you) played in it: "Won / Lost", with whom and against whom.
 * - Otherwise: "Winners beat Losers".
 */
export function MatchRow({ match, youId, perspectiveId = youId, showDate = true }: { match: HistoryMatch; youId?: string; perspectiveId?: string; showDate?: boolean }) {
  const mySide = perspectiveId ? (match.teamA.some((p) => p.id === perspectiveId) ? 'A' : match.teamB.some((p) => p.id === perspectiveId) ? 'B' : null) : null;
  const cancelled = match.status === 'CANCELLED';
  const winners = match.winnerSide === 'A' ? match.teamA : match.teamB;
  const losers = match.winnerSide === 'A' ? match.teamB : match.teamA;
  const score = (first: 'A' | 'B') =>
    match.scores && !cancelled ? (first === 'A' ? `${match.scores.teamA}–${match.scores.teamB}` : `${match.scores.teamB}–${match.scores.teamA}`) : null;

  let icon: string;
  let title: React.ReactNode;
  let detail: React.ReactNode;
  let tone: string;
  let shownScore: string | null = null;

  if (cancelled) {
    icon = '⏸️';
    tone = 'bg-gray-100';
    title = <span className="text-gray-600">Not finished</span>;
    detail = (
      <>
        <Names players={match.teamA} youId={youId} /> vs <Names players={match.teamB} youId={youId} />
      </>
    );
  } else if (mySide) {
    const won = match.winnerSide === mySide;
    const mine = mySide === 'A' ? match.teamA : match.teamB;
    const theirs = mySide === 'A' ? match.teamB : match.teamA;
    const partner = mine.filter((p) => p.id !== perspectiveId);
    icon = won ? '🏆' : '😞';
    tone = won ? 'bg-green-50' : 'bg-red-50';
    title = <span className={won ? 'text-green-800' : 'text-red-700'}>{won ? 'Won' : 'Lost'}</span>;
    detail = (
      <>
        {partner.length > 0 && (
          <>
            with <Names players={partner} youId={youId} />{' '}
          </>
        )}
        vs <Names players={theirs} youId={youId} />
      </>
    );
    shownScore = score(mySide);
  } else {
    icon = '🏓';
    tone = 'bg-gray-50';
    title = (
      <span className="text-gray-900">
        <Names players={winners} youId={youId} /> won
      </span>
    );
    detail = (
      <>
        against <Names players={losers} youId={youId} />
      </>
    );
    shownScore = match.winnerSide ? score(match.winnerSide) : null;
  }

  return (
    <li className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-gray-200">
      <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-full text-xl ${tone}`}>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-base font-bold">
          {title}
          {match.forfeit && !cancelled && <span className="ml-1.5 text-xs font-medium text-gray-500">(someone left)</span>}
        </p>
        <p className="text-sm leading-snug text-gray-600">{detail}</p>
      </div>
      <div className="shrink-0 text-right">
        {shownScore && <p className="text-lg font-black text-gray-900 tabular-nums">{shownScore}</p>}
        <p className="text-xs text-gray-500">{matchTime(match, showDate)}</p>
      </div>
    </li>
  );
}
