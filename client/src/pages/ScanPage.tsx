import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { QrScanner } from '../components/scan/QrScanner';
import { AdminJoinButton } from '../components/dashboard/AdminJoinButton';
import { Alert } from '../components/ui/Alert';
import { Card } from '../components/ui/Card';
import { PageLoader } from '../components/ui/Spinner';
import { useToast } from '../context/ToastContext';
import { useMyStatus } from '../hooks/useQueue';
import { api, errorCode, errorMessage } from '../lib/api';
import { extractQrToken } from '../lib/qr';
import type { JoinOutcome } from '../types/api';

const OUTCOME_TEXT: Record<JoinOutcome, string> = {
  JOINED: "You're in the queue! 🎉",
  ALREADY_IN_QUEUE: "You're already in the queue – here's your status.",
  ALREADY_PLAYING: "You're already playing – here's your match.",
};

const ERROR_HINT: Record<string, string> = {
  QR_EXPIRED: 'The code on the display changes every minute – scan it again.',
  QR_INVALID: 'This is not a valid TT Arena code. Scan the code shown at the table.',
  QR_MODE_DISABLED: 'This code is no longer in use. Scan the code currently shown at the table.',
};

/**
 * Joining the queue.
 * - /scan?t=<token>: opened by the phone's camera app from the table QR code → join immediately.
 * - /scan: the in-app camera scanner.
 */
export function ScanPage() {
  const [params, setParams] = useSearchParams();
  const urlToken = params.get('t');
  const navigate = useNavigate();
  const toast = useToast();
  const my = useMyStatus();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<{ message: string; code: string | null } | null>(null);
  const sentToken = useRef<string | null>(null);

  const join = useCallback(
    async (token: string) => {
      if (sentToken.current === token) return; // StrictMode / duplicate frames – backend is idempotent anyway
      sentToken.current = token;
      setJoining(true);
      setError(null);
      try {
        const { data } = await api.post<{ outcome: JoinOutcome }>('/queue/join', { qrToken: token });
        toast.show(OUTCOME_TEXT[data.outcome], data.outcome === 'JOINED' ? 'success' : 'info');
        if ('vibrate' in navigator) navigator.vibrate?.(80);
        navigate('/tv', { replace: true });
      } catch (err) {
        setError({ message: errorMessage(err), code: errorCode(err) });
        sentToken.current = null;
        setJoining(false);
        if (urlToken) setParams({}, { replace: true }); // drop the bad token so the scanner shows
      }
    },
    [navigate, toast, urlToken, setParams],
  );

  useEffect(() => {
    if (urlToken) void join(urlToken);
  }, [urlToken, join]);

  const onDecode = useCallback(
    (text: string) => {
      const token = extractQrToken(text);
      if (!token) {
        setError({ message: 'That QR code is not a TT Arena table code.', code: 'QR_INVALID' });
        return false;
      }
      void join(token);
      return true;
    },
    [join],
  );

  if (urlToken && !error) return <PageLoader label="Joining the queue…" />;

  const me = my.data;
  const alreadyIn = me && me.status !== 'NOT_IN_QUEUE';

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-gray-900">Join the queue</h1>
        <p className="text-sm text-gray-500">Point your camera at the QR code at the table.</p>
      </div>

      {alreadyIn && (
        <Alert tone="info" action={<Link to="/" className="font-semibold whitespace-nowrap underline">View status</Link>}>
          You're already {me.status === 'WAITING' ? `in the queue – your turn: ${me.position ?? '–'}` : 'playing'}.
        </Alert>
      )}

      {error && (
        <Alert tone="error">
          <p className="font-semibold">Could not join</p>
          <p>{error.message}</p>
          {error.code && ERROR_HINT[error.code] && <p className="mt-1">{ERROR_HINT[error.code]}</p>}
        </Alert>
      )}

      {!alreadyIn && <AdminJoinButton onJoined={() => navigate('/tv', { replace: true })} />}

      <Card>
        <QrScanner onDecode={onDecode} paused={joining} autoStart={!!me && !alreadyIn} />
      </Card>

      <p className="text-center text-xs text-gray-500">Camera not working? Open your phone's camera app, point it at the code and tap the link.</p>
    </div>
  );
}
