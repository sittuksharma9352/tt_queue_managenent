import { useEffect, useRef } from 'react';
import { alertPlayer } from '../lib/alert';
import type { MyStatus } from '../types/api';

/** Fires an alert when the player becomes next in line or is put into a match. */
export function useTurnAlert(me: MyStatus | null) {
  const prev = useRef<string | null>(null);
  const key = !me ? null : me.status === 'NOT_IN_QUEUE' ? 'out' : me.match ? `match:${me.match.id}` : me.status === 'WAITING' && me.position === 1 ? 'next' : 'wait';
  useEffect(() => {
    if (key === null) return; // still loading
    const before = prev.current;
    prev.current = key;
    if (before === null || before === key) return; // no alert on first load
    if (key.startsWith('match:')) alertPlayer("It's your turn – go to the table!");
    else if (key === 'next' && before !== 'out') alertPlayer("You're next – get ready!");
  }, [key]);
}
