import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { MatchRow } from '../components/history/MatchRow';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { PageLoader } from '../components/ui/Spinner';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api, errorMessage } from '../lib/api';
import type { HistoryMatch, Paged } from '../types/api';

const PAGE_SIZE = 15;

/** Match results. Players see "My matches" / "All matches"; admins (`admin`) see every match. */
export function HistoryPage({ admin = false }: { admin?: boolean }) {
  const { user } = useAuth();
  const { subscribe } = useRealtime();
  const [params, setParams] = useSearchParams();
  const scope = admin || params.get('scope') === 'all' ? 'all' : 'mine';
  const [items, setItems] = useState<HistoryMatch[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (p: number, replace: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const { data } = await api.get<Paged<HistoryMatch>>('/matches/history', {
          params: { page: p, limit: PAGE_SIZE, ...(scope === 'mine' ? { mine: 'true' } : {}) },
        });
        setItems((prev) => (replace ? data.items : [...prev, ...data.items.filter((m) => !prev.some((x) => x.id === m.id))]));
        setTotal(data.total);
        setPage(p);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [scope],
  );

  useEffect(() => {
    void load(1, true);
  }, [load]);

  // A finished match appears at the top without a manual refresh.
  useEffect(() => subscribe(['match:completed', 'match:cancelled'], () => void load(1, true)), [subscribe, load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Match results</h1>
          <p className="text-sm text-gray-500">{total} {total === 1 ? 'match' : 'matches'}</p>
        </div>
        {!admin && <div role="tablist" aria-label="Show" className="inline-flex rounded-xl bg-gray-200 p-1 text-sm font-semibold">
          {(['mine', 'all'] as const).map((s) => (
            <button
              key={s}
              role="tab"
              type="button"
              aria-selected={scope === s}
              onClick={() => setParams(s === 'all' ? { scope: 'all' } : {}, { replace: true })}
              className={`rounded-lg px-4 py-1.5 ${scope === s ? 'bg-white text-brand-900 shadow-sm' : 'text-gray-600'}`}
            >
              {s === 'mine' ? 'My matches' : 'All matches'}
            </button>
          ))}
        </div>}
      </div>

      {error && <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={() => void load(page, items.length === 0)}>Retry</Button>}>{error}</Alert>}

      {loading && items.length === 0 ? (
        <PageLoader label="Loading matches…" />
      ) : items.length === 0 && !error ? (
        <EmptyState icon="📋" title={scope === 'mine' ? "You haven't played yet" : 'No matches yet'}>
          {scope === 'mine' ? 'Scan the QR code at the table to play your first match.' : 'Finished matches will show up here.'}
        </EmptyState>
      ) : (
        <ul className="space-y-2">
          {items.map((m) => (
            <MatchRow key={m.id} match={m} youId={user?.id} />
          ))}
        </ul>
      )}

      {items.length < total && (
        <Button variant="secondary" block loading={loading} onClick={() => void load(page + 1, false)}>
          Load more
        </Button>
      )}
    </div>
  );
}
