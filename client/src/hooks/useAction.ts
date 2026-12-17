import { useCallback, useState } from 'react';
import { errorCode, errorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';

/**
 * Runs one admin action at a time with a busy flag, success toast and readable errors.
 * A 409 (someone else changed the match / queue first) triggers `onStale` so the screen refreshes.
 */
export function useAction(onDone: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async (key: string, fn: () => Promise<unknown>, success?: string): Promise<boolean> => {
      setBusy(key);
      try {
        await fn();
        if (success) toast.show(success, 'success');
        onDone();
        return true;
      } catch (err) {
        const code = errorCode(err);
        toast.show(
          code === 'STALE_UPDATE' || code === 'MATCH_NOT_ACTIVE' ? 'Someone else changed this just now. The screen has been refreshed – please check and try again.' : errorMessage(err),
          'error',
          7000,
        );
        if (code && ['STALE_UPDATE', 'MATCH_NOT_ACTIVE', 'INVALID_TRANSITION', 'NO_ACTIVE_SESSION'].includes(code)) onDone();
        return false;
      } finally {
        setBusy(null);
      }
    },
    [onDone, toast],
  );
  return { busy, run };
}
