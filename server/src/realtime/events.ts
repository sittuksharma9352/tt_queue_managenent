import { EventEmitter } from 'node:events';

export const SOCKET_EVENTS = [
  'player:joined',
  'player:left',
  'queue:updated',
  'partner:assigned',
  'partner:changed',
  'match:ready',
  'match:started',
  'match:completed',
  'match:paused',
  'match:resumed',
  'match:cancelled',
  'match:result-reported',
  'match:disputed',
  'winner:declared',
  'player:notification',
  'session:closed',
  // Server → one user: their access was revoked (suspended / role changed). The socket is
  // disconnected right after; the client must refresh its token and reconnect.
  'auth:revoked',
] as const;
export type SocketEventName = (typeof SOCKET_EVENTS)[number];

export type EventAudience = { type: 'all' } | { type: 'users'; userIds: string[] } | { type: 'admins' };

export interface AppEvent {
  name: SocketEventName;
  payload: Record<string, unknown>;
  audience: EventAudience;
}

/**
 * In-process bus. Services publish events only AFTER their transaction commits; the Socket.IO
 * layer (Phase 4) subscribes and forwards them. Clients can never publish through it.
 */
export class EventBus extends EventEmitter {
  /**
   * Never throws: the state change is already committed, so a failing listener (e.g. a socket
   * serialization problem) must not turn a successful request into an error.
   */
  publish(events: readonly AppEvent[]): void {
    const listeners = this.listeners('event') as Array<(e: AppEvent) => void>;
    for (const e of events) {
      for (const listener of listeners) {
        try {
          listener(e); // isolated: one failing listener cannot starve the others
        } catch (err) {
          console.error(`[events] listener failed for ${e.name}:`, err instanceof Error ? err.message : err);
        }
      }
    }
  }

  subscribe(listener: (e: AppEvent) => void): () => void {
    this.on('event', listener);
    return () => this.off('event', listener);
  }
}
