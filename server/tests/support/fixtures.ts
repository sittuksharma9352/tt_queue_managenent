import bcrypt from 'bcryptjs';
import request from 'supertest';
import type { Express } from 'express';
import type { AppConfig } from '../../src/config/appConfig.js';
import { UserModel } from '../../src/models/User.js';
import { signAccessToken } from '../../src/services/tokenService.js';
import { createRotatingToken } from '../../src/services/qrService.js';
import type { EngineDeps } from '../../src/services/engine/context.js';

const HASH = bcrypt.hashSync('secret123', 4);

export interface TestUser {
  id: string;
  name: string;
  token: string;
}

/** Inserts players directly and returns ids + access tokens. */
export async function createPlayers(config: AppConfig, names: string[], role: 'PLAYER' | 'ADMIN' = 'PLAYER'): Promise<TestUser[]> {
  const docs = await UserModel.insertMany(
    names.map((name) => ({
      name,
      employeeId: `E-${name.replace(/\W/g, '')}`,
      email: `${name.replace(/\W/g, '').toLowerCase()}@company.com`,
      password: HASH,
      role,
    })),
  );
  return docs.map((d) => ({ id: String(d._id), name: d.name, token: signAccessToken(String(d._id), role, config) }));
}

export const pNames = (n: number, prefix = 'P') => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

/** Small API client bound to one app. */
export function client(app: Express, deps: EngineDeps) {
  const qr = () => createRotatingToken(deps.qrSecret, deps.tableId, deps.now(), 60).token;
  const auth = (u: TestUser) => ({ Authorization: `Bearer ${u.token}` });
  return {
    qr,
    join: (u: TestUser, token = qr(), extra: object = {}) =>
      request(app).post('/api/queue/join').set(auth(u)).send({ qrToken: token, ...extra }),
    quit: (u: TestUser) => request(app).post('/api/queue/quit').set(auth(u)),
    checkIn: (u: TestUser) => request(app).post('/api/queue/check-in').set(auth(u)),
    me: async (u: TestUser) => (await request(app).get('/api/queue/me').set(auth(u)).expect(200)).body.me,
    state: async (u: TestUser) => (await request(app).get('/api/queue/state').set(auth(u)).expect(200)).body,
    report: (u: TestUser, matchId: string, body: object) => request(app).post(`/api/matches/${matchId}/report`).set(auth(u)).send(body),
    /** Old player endpoints, removed: results are confirmed by admins only. */
    playerConfirm: (u: TestUser, matchId: string) => request(app).post(`/api/matches/${matchId}/confirm`).set(auth(u)),
    admin: (u: TestUser, method: 'get' | 'post' | 'patch', path: string, body?: object) => {
      const r = request(app)[method](`/api/admin${path}`).set(auth(u));
      return body ? r.send(body) : r;
    },
    /** Result decisions for admins and the match controller. */
    control: (u: TestUser, path: string, body: object = {}) => request(app).post(`/api/control${path}`).set(auth(u)).send(body),
    get: (u: TestUser | null, path: string) => (u ? request(app).get(path).set(auth(u)) : request(app).get(path)),
    anonymous: () => request(app),
  };
}

export const names = (players: Array<{ name: string }> | null | undefined) => (players ?? []).map((p) => p.name);
