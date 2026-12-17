import { io, type Socket } from 'socket.io-client';
import { getAccessToken } from './api';

const apiOrigin = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || undefined;

/**
 * Creates a Socket.IO connection. The token is read on every (re)connect attempt, so a refreshed
 * access token is picked up automatically. Pass `anonymous` for the public display.
 */
export function createSocket(opts: { anonymous?: boolean } = {}): Socket {
  return io(apiOrigin ?? window.location.origin, {
    path: '/socket.io',
    withCredentials: true,
    autoConnect: false,
    transports: ['websocket', 'polling'],
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10_000,
    auth: (cb) => cb(opts.anonymous ? {} : { token: getAccessToken() ?? '' }),
  });
}
