import { formatDuration, teamNames, timeAgo } from '../../lib/format';
import type { RecentResult } from '../../types/api';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';

export function RecentResults({ results }: { results: RecentResult[] }) {
  return (
    <Card title="Recent results">
      {results.length === 0 ? (
        <EmptyState icon="📋" title="No matches yet today" />
      ) : (
        <ul className="space-y-2">
          {results.map((r) => {
            const winners = r.winnerSide === 'A' ? r.teamA : r.teamB;
            const losers = r.winnerSide === 'A' ? r.teamB : r.teamA;
            const score = r.scores ? (r.winnerSide === 'A' ? `${r.scores.teamA}–${r.scores.teamB}` : `${r.scores.teamB}–${r.scores.teamA}`) : null;
            return (
              <li key={r.matchNumber} className="rounded-xl bg-gray-50 px-3 py-2">
                <p className="text-sm">
                  <span className="font-bold text-brand-900">🏆 {teamNames(winners)}</span>
                  <span className="text-gray-500"> beat </span>
                  <span className="font-medium text-gray-700">{teamNames(losers)}</span>
                  {score && <span className="ml-1 font-semibold tabular-nums">{score}</span>}
                </p>
                <p className="text-xs text-gray-500">
                  #{r.matchNumber} · {r.matchType === 'DOUBLES' ? 'Doubles' : 'Singles'}
                  {r.forfeit && ' · forfeit'}
                  {r.durationSeconds !== null && ` · ${formatDuration(r.durationSeconds)}`} · {timeAgo(r.completedAt)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
