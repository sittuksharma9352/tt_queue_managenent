import { useNow } from '../../hooks/useNow';

/** "About 12:34 until your match" – a rough countdown based on how long matches usually take. */
export function WaitCountdown({ startAt, averageMatchSeconds }: { startAt: string | null; averageMatchSeconds: number | null }) {
  const now = useNow(1000);
  if (!startAt) return null;
  const left = Math.max(0, Math.round((new Date(startAt).getTime() - now) / 1000));
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, '0');
  const avgMin = averageMatchSeconds ? Math.round(averageMatchSeconds / 60) : null;
  return (
    <div className="rounded-xl bg-green-50 px-4 py-3 text-center ring-1 ring-green-200">
      <p className="text-xs font-semibold tracking-wide text-brand-800 uppercase">Estimated wait</p>
      {left > 0 ? (
        <p className="text-3xl font-black text-brand-900 tabular-nums" aria-live="off">
          ~{mm}:{ss}
        </p>
      ) : (
        <p className="text-xl font-bold text-brand-900">Any moment now – stay close to the table</p>
      )}
      {avgMin && <p className="mt-0.5 text-xs text-gray-500">A match takes about {avgMin} min · it's an estimate</p>}
    </div>
  );
}
