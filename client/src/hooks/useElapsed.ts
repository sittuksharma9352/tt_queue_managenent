import { useEffect, useState } from 'react';

/** Seconds elapsed since `since` (ISO), ticking every second; null when not started. */
export function useElapsed(since: string | null | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [since]);
  if (!since) return null;
  return Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
}
