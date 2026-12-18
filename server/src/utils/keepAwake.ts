/**
 * Render's free plan puts a service to sleep after 15 minutes without incoming traffic, and the
 * next visitor then waits ~50 s. Pinging our own public URL every 10 minutes keeps it awake.
 * Only runs where Render sets RENDER_EXTERNAL_URL (or KEEP_AWAKE_URL is set); a no-op locally.
 */
export function startKeepAwake(baseUrl = process.env.KEEP_AWAKE_URL ?? process.env.RENDER_EXTERNAL_URL, intervalMs = 10 * 60_000): () => void {
  if (!baseUrl) return () => {};
  const url = `${baseUrl.replace(/\/+$/, '')}/api/health`;
  const ping = async () => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) console.warn(`[keep-awake] ${url} answered ${res.status}`);
    } catch (err) {
      console.warn('[keep-awake] ping failed:', err instanceof Error ? err.message : err);
    }
  };
  const timer = setInterval(() => void ping(), intervalMs);
  timer.unref();
  console.log(`[keep-awake] pinging ${url} every ${Math.round(intervalMs / 60_000)} min`);
  return () => clearInterval(timer);
}
