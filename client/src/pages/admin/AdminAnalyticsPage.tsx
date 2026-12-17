import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ColumnChart, type Column } from '../../components/admin/ColumnChart';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageLoader } from '../../components/ui/Spinner';
import { useLiveResource } from '../../hooks/useLiveResource';
import { api } from '../../lib/api';
import { formatDuration } from '../../lib/format';
import type { Analytics } from '../../types/api';

const RANGES = [7, 30, 90] as const;

function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-gray-200">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className="mt-1 text-2xl font-extrabold text-gray-900 tabular-nums">{value}</p>
      {sub && <p className="text-xs text-gray-500">{sub}</p>}
    </div>
  );
}

export function AdminAnalyticsPage() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(7);
  const data = useLiveResource(async () => (await api.get<Analytics>('/admin/analytics', { params: { days } })).data, ['match:completed']);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false; // the hook already fetched on mount
      return;
    }
    void data.refresh();
  }, [days]);

  const a = data.data;
  const rangePicker = (
    <div role="tablist" aria-label="Time range" className="inline-flex rounded-xl bg-gray-200 p-1 text-sm font-semibold">
      {RANGES.map((r) => (
        <button key={r} role="tab" type="button" aria-selected={days === r} onClick={() => setDays(r)} className={`rounded-lg px-3 py-1 ${days === r ? 'bg-white text-brand-900 shadow-sm' : 'text-gray-600'}`}>
          {r} days
        </button>
      ))}
    </div>
  );

  if (!a) {
    return data.error ? (
      <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={() => void data.refresh()}>Retry</Button>}>{data.error}</Alert>
    ) : (
      <PageLoader label="Crunching numbers…" />
    );
  }

  const fmtDay = (iso: string, short: boolean) => {
    const d = new Date(`${iso}T12:00:00Z`);
    return short ? d.toLocaleDateString([], { day: 'numeric', timeZone: 'UTC' }) : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  };
  const every = a.daily.length > 31 ? 14 : a.daily.length > 7 ? 5 : 1;
  const dailyCols: Column[] = a.daily.map((d, i) => ({
    key: d.date,
    label: i % every === 0 || i === a.daily.length - 1 ? (a.daily.length <= 7 ? new Date(`${d.date}T12:00:00Z`).toLocaleDateString([], { weekday: 'short', timeZone: 'UTC' }) : fmtDay(d.date, true)) : '',
    fullLabel: fmtDay(d.date, false),
    value: d.matches,
  }));
  // Show 08:00–20:59 by default, widened to include any match played outside that window.
  const firstHour = a.byHour.findIndex((v) => v > 0);
  const lastHour = 23 - [...a.byHour].reverse().findIndex((v) => v > 0);
  const from = firstHour === -1 ? 8 : Math.min(8, firstHour);
  const to = firstHour === -1 ? 20 : Math.max(20, lastHour);
  const hourCols: Column[] = a.byHour.slice(from, to + 1).map((v, i) => {
    const h = from + i;
    return { key: String(h), label: h % 2 === 0 ? `${h}` : '', fullLabel: `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59`, value: v };
  });
  const busiest = a.byHour.indexOf(Math.max(...a.byHour));
  const typeTotal = a.singles + a.doubles;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          Last {days} days · times in {a.timezone}
        </p>
        {rangePicker}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Matches played" value={a.matchesCompleted} sub={`${(a.matchesCompleted / days).toFixed(1)} per day`} />
        <Tile label="Average match" value={formatDuration(a.averageDurationSeconds)} />
        <Tile label="Queue joins" value={a.queueJoins} />
        <Tile label="Cancelled / forfeits" value={`${a.matchesCancelled} / ${a.forfeits}`} />
      </div>

      {a.matchesCompleted === 0 ? (
        <Card>
          <EmptyState icon="📊" title="No matches in this period">Charts appear once matches are completed.</EmptyState>
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Matches per day">
            <ColumnChart columns={dailyCols} unit="matches" />
          </Card>
          <Card title="Busiest hours">
            <p className="-mt-1 mb-3 text-sm text-gray-600">
              Peak: <strong>{String(busiest).padStart(2, '0')}:00–{String(busiest + 1).padStart(2, '0')}:00</strong>
            </p>
            <ColumnChart columns={hourCols} unit="matches" />
          </Card>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[2fr_3fr]">
        <Card title="Format">
          {typeTotal === 0 ? (
            <p className="text-sm text-gray-500">No matches yet.</p>
          ) : (
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-xs text-gray-500">Doubles</dt>
                <dd className="text-2xl font-extrabold tabular-nums">{a.doubles}</dd>
                <dd className="text-xs text-gray-500">{Math.round((a.doubles / typeTotal) * 100)}%</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Singles</dt>
                <dd className="text-2xl font-extrabold tabular-nums">{a.singles}</dd>
                <dd className="text-xs text-gray-500">{Math.round((a.singles / typeTotal) * 100)}%</dd>
              </div>
            </dl>
          )}
        </Card>
        <Card title="Top players (all time)">
          {a.leaderboard.length === 0 ? (
            <p className="text-sm text-gray-500">No results yet.</p>
          ) : (
            <ol className="space-y-1 text-sm">
              {a.leaderboard.slice(0, 5).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2">
                  <Link to={`/players/${r.id}`} className="truncate font-semibold hover:underline">
                    {r.rank}. {r.name}
                  </Link>
                  <span className="text-gray-600 tabular-nums">
                    {r.wins} won · {r.matches} played · {r.winRate}% wins
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}
