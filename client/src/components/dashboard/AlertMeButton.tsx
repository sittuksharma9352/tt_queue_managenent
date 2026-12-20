import { useState } from 'react';
import { askNotifications, canAskNotifications } from '../../lib/alert';

/** One tap so the phone pings the player when their turn comes, even with the screen in their pocket. */
export function AlertMeButton() {
  const [show, setShow] = useState(canAskNotifications);
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={() => void askNotifications().finally(() => setShow(false))}
      className="w-full rounded-xl bg-green-50 px-3 py-2.5 text-sm font-semibold text-brand-800 ring-1 ring-green-200 hover:bg-green-100"
    >
      🔔 Alert me when it's my turn
    </button>
  );
}
