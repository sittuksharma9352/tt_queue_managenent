import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../lib/api';
import type { Paged } from '../types/api';

/** Loads one page of a paginated admin list; refetches when the path or params change. */
export function usePaged<T>(path: string, params: Record<string, string | number | undefined>) {
  const [data, setData] = useState<Paged<T> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const key = JSON.stringify(params);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const clean = Object.fromEntries(Object.entries(JSON.parse(key) as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== ''));
      const res = await api.get<Paged<T>>(path, { params: clean });
      if (mine === seq.current) {
        setData(res.data);
        setError(null);
      }
    } catch (err) {
      if (mine === seq.current) setError(errorMessage(err));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [path, key]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load };
}
