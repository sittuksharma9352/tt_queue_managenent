import { useDisplayQr } from '../../hooks/useDisplayQr';
import { useNow } from '../../hooks/useNow';

/** With no display key, a logged-in admin or match controller still gets the QR through their own login. */
export function DisplayQrPanel({ displayKey, viaLogin = false }: { displayKey: string | null; viaLogin?: boolean }) {
  const state = useDisplayQr(displayKey, !displayKey && viaLogin ? '/control/qr' : '/public/qr');
  const now = useNow(250);

  if (state.status !== 'ready') {
    const text =
      state.status === 'loading'
        ? 'Loading QR code…'
        : state.status === 'missing-key'
          ? 'This screen has no display key. Open the TV link from Admin › Settings & QR.'
          : 'This display link is no longer valid. Open the current link from Admin › Settings & QR.';
    return (
      <div className="flex aspect-square w-full items-center justify-center rounded-3xl bg-white/5 p-6 text-center text-[clamp(14px,1.2vw,22px)] text-white/70 ring-1 ring-white/10">
        {text}
      </div>
    );
  }

  const { qr, expiresAtLocal, error } = state;
  const total = (qr.rotationSeconds ?? 0) * 1000;
  const left = expiresAtLocal ? Math.max(0, expiresAtLocal - now) : null;
  const fraction = left !== null && total > 0 ? Math.min(1, left / total) : 1;

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative w-full rounded-3xl bg-white p-[4%] shadow-2xl">
        <img src={qr.dataUrl} alt="QR code to join the queue" className="aspect-square w-full [image-rendering:pixelated]" />
        {error && <span className="absolute inset-x-0 -bottom-7 text-center text-xs text-amber-300">Reconnecting…</span>}
      </div>
      {left !== null && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Time until the code changes" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}>
          <div className="h-full rounded-full bg-accent-300 transition-[width] duration-300 ease-linear" style={{ width: `${fraction * 100}%` }} />
        </div>
      )}
      <p className="text-center text-[clamp(16px,1.5vw,28px)] font-bold text-white">📱 Scan to join the queue</p>
      <p className="-mt-2 text-center text-[clamp(12px,0.9vw,16px)] text-white/60">Log in on your phone · partner assigned automatically</p>
    </div>
  );
}
