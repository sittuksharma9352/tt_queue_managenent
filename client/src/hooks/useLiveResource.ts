import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../lib/api';
import { useRealtime } from '../context/RealtimeContext';

interface LiveResource<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

/**
 * Fetches a resource and refetches it whenever one of `events` arrives or the socket reconnects.
 * Bursts of events (one commit can emit several) are coalesced into a single request.
 */
export function useLiveResource<T>(fetcher: () => Promise<T>, events: readonly string[] = ['queue:updated']): LiveResource<T> {
  const { subscribe, connectionEpoch } = useRealtime();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const seq = useRef(0);
  const timer = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const result = await fetcherRef.current();
      if (mine === seq.current) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (mine === seq.current) setError(errorMessage(err));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, connectionEpoch]);

  const eventsKey = events.join('|');
  useEffect(() => {
    return subscribe(eventsKey.split('|'), () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void refresh(), 120);
    });
  }, [subscribe, eventsKey, refresh]);

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  return { data, error, loading, refresh };
}
