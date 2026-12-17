import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type { AppConfig } from '../config/appConfig.js';
import type { Role } from '../domain/types.js';
import { UserModel } from '../models/User.js';
import { verifyAccessToken } from '../services/tokenService.js';
import type { AppEvent, EventBus } from './events.js';

/** Rooms */
export const ROOM_PUBLIC = 'public'; // unauthenticated displays: sanitized payloads only
export const ROOM_AUTHENTICATED = 'authenticated';
export const ROOM_ADMINS = 'admins';
export const userRoom = (userId: string) => `user:${userId}`;

interface SocketData {
  userId: string | null;
  role: Role | null;
  name: string | null;
}

/**
 * Removes anything identifying from payloads sent to the public display: keys named id / userId /
 * matchId and anything that looks like a MongoDB ObjectId. Names stay.
 */
export function sanitizeForPublic(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeForPublic);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (['id', 'userId', 'matchId', 'previousPartner', 'email', 'employeeId'].includes(k)) continue;
      out[k] = sanitizeForPublic(v);
    }
    return out;
  }
  if (typeof value === 'string' && /^[a-f\d]{24}$/i.test(value)) return undefined;
  return value;
}

export interface RealtimeServer {
  io: Server;
  close: () => Promise<void>;
}

/**
 * Socket.IO is a one-way broadcast channel. The server never registers handlers that change
 * state: every change goes through the authenticated REST API, and the event bus forwards the
 * committed results here.
 */
export function createRealtimeServer(httpServer: HttpServer, config: AppConfig, bus: EventBus): RealtimeServer {
  const io = new Server<Record<string, never>, Record<string, (payload: unknown) => void>, Record<string, never>, SocketData>(httpServer, {
    cors: { origin: config.clientOrigins, credentials: true },
    serveClient: false,
    maxHttpBufferSize: 1e4, // clients have nothing large to send
    pingInterval: 20_000,
    pingTimeout: 20_000,
  });

  // Handshake authentication. No token → public (read-only, sanitized) connection.
  io.use(async (socket, next) => {
    const raw: unknown = socket.handshake.auth?.token;
    socket.data = { userId: null, role: null, name: null };
    if (raw === undefined || raw === null || raw === '') return next();
    try {
      if (typeof raw !== 'string') throw new Error('bad token');
      const payload = verifyAccessToken(raw, config);
      const user = await UserModel.findById(payload.sub).select('name role accountStatus').lean();
      if (!user || user.accountStatus !== 'ACTIVE') throw new Error('inactive');
      socket.data = { userId: String(user._id), role: user.role, name: user.name };
      // Disconnect when the access token expires; the client reconnects with a fresh one.
      const decodedExp = JSON.parse(Buffer.from(raw.split('.')[1]!, 'base64url').toString()).exp as number | undefined;
      if (decodedExp) (socket as Socket & { expiresAt?: number }).expiresAt = decodedExp * 1000;
      next();
    } catch {
      const err = new Error('UNAUTHORIZED') as Error & { data?: unknown };
      err.data = { code: 'UNAUTHORIZED', message: 'Invalid or expired token' };
      next(err);
    }
  });

  io.on('connection', (socket) => {
    const { userId, role } = socket.data;
    if (!userId) {
      void socket.join(ROOM_PUBLIC);
    } else {
      void socket.join([ROOM_AUTHENTICATED, userRoom(userId)]);
      if (role === 'ADMIN') void socket.join(ROOM_ADMINS);
      const expiresAt = (socket as Socket & { expiresAt?: number }).expiresAt;
      if (expiresAt) {
        const timer = setTimeout(() => {
          socket.emit('auth:revoked', { reason: 'TOKEN_EXPIRED' });
          socket.disconnect(true);
        }, Math.max(0, expiresAt - Date.now()));
        timer.unref();
        socket.on('disconnect', () => clearTimeout(timer));
      }
    }
    socket.emit('connection:ready', { authenticated: !!userId, role: role ?? null });
    // Intentionally NO socket.on(...) handlers for game actions: clients cannot change state.
  });

  const forward = (event: AppEvent) => {
    const { name, audience } = event;
    // Guarantee plain JSON (no Mongoose documents, ObjectIds or Dates) on the wire.
    const payload = JSON.parse(JSON.stringify(event.payload)) as Record<string, unknown>;
    switch (audience.type) {
      case 'all':
        io.to(ROOM_AUTHENTICATED).emit(name, payload);
        io.to(ROOM_PUBLIC).emit(name, sanitizeForPublic(payload));
        break;
      case 'admins':
        io.to(ROOM_ADMINS).emit(name, payload);
        break;
      case 'users':
        if (audience.userIds.length > 0) io.to(audience.userIds.map(userRoom)).emit(name, payload);
        if (name === 'auth:revoked') {
          for (const id of audience.userIds) io.in(userRoom(id)).disconnectSockets(true);
        }
        break;
    }
  };
  const unsubscribe = bus.subscribe(forward);

  return {
    io,
    close: async () => {
      unsubscribe();
      await io.close();
    },
  };
}
