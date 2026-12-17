import type { Stats } from '../../types/api';

export function StatsRow({ stats }: { stats: Stats }) {
  const losses = stats.totalMatches - stats.totalWins;
  const rate = stats.totalMatches > 0 ? Math.round((stats.totalWins / stats.totalMatches) * 100) : 0;
  const items = [
    { label: 'Matches', value: stats.totalMatches },
    { label: 'Wins', value: stats.totalWins },
    { label: 'Losses', value: losses },
    { label: 'Win rate', value: `${rate}%` },
    { label: 'Best streak', value: stats.bestStreak },
  ];
  return (
    <dl className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {items.map((i) => (
        <div key={i.label} className="rounded-xl bg-white p-3 text-center ring-1 ring-gray-200">
          <dt className="text-xs text-gray-500">{i.label}</dt>
          <dd className="text-xl font-bold text-brand-900 tabular-nums">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
