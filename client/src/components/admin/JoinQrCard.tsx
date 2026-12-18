import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useDisplayQr } from '../../hooks/useDisplayQr';
import { useNow } from '../../hooks/useNow';
import { api, errorMessage } from '../../lib/api';
import type { AdminQrInfo } from '../../types/api';
import { Card } from '../ui/Card';
import { PageLoader } from '../ui/Spinner';

/**
 * The join QR code, right on Live control: players can scan it from the admin's screen.
 * Shows the same live code as the TV (rotating or printed, depending on the QR mode).
 */
export function JoinQrCard({ forController = false }: { forController?: boolean }) {
  const [info, setInfo] = useState<AdminQrInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (forController) return;
    api
      .get<AdminQrInfo>('/admin/qr')
      .then((r) => setInfo(r.data))
      .catch((e) => setError(errorMessage(e)));
  }, [forController]);
  const key = info ? new URL(info.displayUrl).searchParams.get('key') : null;
  // The controller gets the code from their own endpoint (login-checked) and never sees the display key.
  const qr = useDisplayQr(key, forController ? '/control/qr' : undefined);
  const now = useNow(1000);

  let body;
  if (error) body = <p className="text-sm text-red-700">{error}</p>;
  else if ((!forController && !info) || qr.status === 'loading') body = <PageLoader label="Loading QR…" />;
  else if (qr.status !== 'ready') body = <p className="text-sm text-gray-600">{forController ? 'The QR code could not be loaded.' : 'The QR code could not be loaded. Check Settings & QR.'}</p>;
  else {
    const left = qr.expiresAtLocal ? Math.max(0, Math.ceil((qr.expiresAtLocal - now) / 1000)) : null;
    body = (
      <div className="flex flex-col items-center gap-2">
        <img src={qr.qr.dataUrl} alt="QR code to join the queue" className="size-52 rounded-xl ring-1 ring-gray-200 [image-rendering:pixelated]" />
        <p className="text-sm font-semibold text-gray-900">📱 Scan to join the queue</p>
        <p className="text-xs text-gray-500">{left !== null ? `New code in ${left}s` : 'Printed code – does not change'}</p>
      </div>
    );
  }

  return (
    <Card title="Join QR code">
      {forController && <p className="mb-3 text-xs text-gray-500">Let others scan this from your phone to join the queue.</p>}
      {body}
      {!forController && (
      <p className="mt-3 text-center text-xs">
        <Link to="/admin/settings" className="font-semibold text-brand-800 hover:underline">
          QR settings, TV link & printable code →
        </Link>
      </p>
      )}
    </Card>
  );
}
