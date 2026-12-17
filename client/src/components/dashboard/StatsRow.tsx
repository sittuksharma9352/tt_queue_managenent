import type { Stats } from '../../types/api';

/** Kept short on purpose: how many matches you played and how many you won. */
export function StatsRow({ stats }: { stats: Stats }) {
  const items = [
    { label: 'Played', value: stats.totalMatches },
    { label: 'Won', value: stats.totalWins },
    { label: 'Lost', value: stats.totalMatches - stats.totalWins },
  ];
  return (
    <dl className="grid grid-cols-3 gap-2">
      {items.map((i) => (
        <div key={i.label} className="rounded-xl bg-white p-3 text-center ring-1 ring-gray-200">
          <dt className="text-xs text-gray-500">{i.label}</dt>
          <dd className="text-2xl font-bold text-brand-900 tabular-nums">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
