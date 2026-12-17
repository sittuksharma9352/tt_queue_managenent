import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QueueEntryModel } from '../../src/models/QueueEntry.js';
import { createRealtimeServer, sanitizeForPublic, type RealtimeServer } from '../../src/realtime/socketServer.js';
import { client, createPlayers, pNames, type TestUser } from '../support/fixtures.js';
import { makeApp, useTestDatabase } from '../support/testApp.js';

useTestDatabase();

let ctx: ReturnType<typeof makeApp>;
let api: ReturnType<typeof client>;
let http: HttpServer;
let realtime: RealtimeServer;
let url: string;
const sockets: Socket[] = [];

beforeEach(async () => {
  ctx = makeApp();
  api = client(ctx.app, ctx.deps);
  http = createServer(ctx.app);
  realtime = createRealtimeServer(http, ctx.config, ctx.deps.events);
  await new Promise<void>((resolve) => http.listen(0, resolve));
  url = `http://localhost:${(http.address() as AddressInfo).port}`;
});

afterEach(async () => {
  sockets.splice(0).forEach((s) => s.disconnect());
  await realtime.close();
});

/** Connects and resolves once the server confirms the connection (rooms joined). */
async function open(token?: string): Promise<Socket> {
  const s = connect(url, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(s);
  await new Promise<void>((resolve, reject) => {
    s.once('connection:ready', () => resolve());
    s.once('connect_error', reject);
  });
  return s;
}

/** Collects every event a socket receives. */
function record(s: Socket) {
  const got: Array<{ name: string; payload: any }> = [];
  s.onAny((name, payload) => got.push({ name, payload }));
  return got;
}

function waitFor(s: Socket, name: string, predicate: (p: any) => boolean = () => true, ms = 3000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${name}`)), ms);
    const handler = (payload: any) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      s.off(name, handler);
      resolve(payload);
    };
    s.on(name, handler);
  });
}

const settle = () => new Promise((r) => setTimeout(r, 150));

describe('socket authentication and rooms', () => {
  it('connects without a token as a public display', async () => {
    const s = await open();
    expect(s.connected).toBe(true);
  });

  it('rejects an invalid token', async () => {
    const s = connect(url, { auth: { token: 'garbage' }, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(s);
    const err = await new Promise<Error & { data?: { code: string } }>((resolve) => s.once('connect_error', resolve));
    expect(err.message).toBe('UNAUTHORIZED');
  });

  it('rejects a suspended user', async () => {
    const [p1] = await createPlayers(ctx.config, ['P1']);
    const { UserModel } = await import('../../src/models/User.js');
    await UserModel.updateOne({ _id: p1!.id }, { accountStatus: 'SUSPENDED' });
    await expect(open(p1!.token)).rejects.toThrow('UNAUTHORIZED');
  });
});

describe('live updates', () => {
  it('everyone gets queue updates without refreshing; the TV gets sanitized payloads', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    const tv = await open();
    const watcher = await open(players[3]!.token);
    const tvEvents = record(tv);

    const joined = waitFor(watcher, 'player:joined', (p) => p.name === 'P1');
    await api.join(players[0]!).expect(201);
    expect(await joined).toMatchObject({ name: 'P1', queueNumber: 1 });

    const ready = waitFor(watcher, 'match:ready', (p) => p.matchType === 'DOUBLES');
    for (const p of players.slice(1)) await api.join(p).expect(201);
    const full = await ready;
    expect(full.teamA.map((p: { id: string }) => p.id)).toEqual([players[0]!.id, players[1]!.id]);

    await settle();
    const tvReady = tvEvents.filter((e) => e.name === 'match:ready').at(-1)!;
    expect(tvReady.payload.teamA.map((p: { name: string }) => p.name)).toEqual(['P1', 'P2']);
    expect(JSON.stringify(tvEvents)).not.toMatch(/[a-f0-9]{24}|"id"|"userId"|"matchId"/);
    expect(tvEvents.some((e) => e.name === 'queue:updated')).toBe(true);
  });

  it('personal events reach only the affected player', async () => {
    const players = await createPlayers(ctx.config, pNames(3));
    const s1 = await open(players[0]!.token);
    const s3 = await open(players[2]!.token);
    const tv = await open();
    const got3 = record(s3);
    const gotTv = record(tv);

    const assigned = waitFor(s1, 'partner:assigned');
    const notified = waitFor(s1, 'player:notification', (p) => p.kind === 'PARTNER');
    await api.join(players[0]!).expect(201);
    await api.join(players[1]!).expect(201); // P1+P2 paired (and a singles match is called)
    expect((await assigned).partner.name).toBe('P2');
    expect((await notified).message).toMatch(/P2/);

    await settle();
    expect(got3.some((e) => e.name === 'partner:assigned' || e.name === 'player:notification')).toBe(false);
    expect(gotTv.some((e) => e.name === 'partner:assigned' || e.name === 'player:notification')).toBe(false);
  });

  it('match lifecycle events: started, result reported, completed, winner declared', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    for (const p of players) await api.join(p).expect(201);
    const watcher = await open(players[0]!.token);
    const events = record(watcher);
    const state = await api.state(players[0]!);
    const m = state.currentMatch;

    const started = waitFor(watcher, 'match:started');
    for (const p of players) await api.checkIn(p).expect(200);
    expect((await started).matchId).toBe(m.id);

    const [admin] = await createPlayers(ctx.config, ['Admin'], 'ADMIN');
    const adminAsk = waitFor(await open(admin!.token), 'player:notification', (p) => p.kind === 'ADMIN_ACTION_REQUIRED');
    await api.report(players[0]!, m.id, { winnerSide: 'A', scores: { teamA: 11, teamB: 9 } }).expect(200);
    expect(await adminAsk).toMatchObject({ matchId: m.id, message: expect.stringMatching(/confirm/) });

    const winner = waitFor(watcher, 'winner:declared');
    await api.admin(admin!, 'post', `/matches/${m.id}/confirm-result`, {}).expect(200);
    expect(await winner).toMatchObject({ winnerSide: 'A', winners: ['P1', 'P2'], streak: 1 });
    await settle();
    expect(events.map((e) => e.name)).toEqual(expect.arrayContaining(['match:result-reported', 'match:completed', 'queue:updated']));
  });

  it('admins are alerted when a match pauses because a player left', async () => {
    const [admin] = await createPlayers(ctx.config, ['Admin'], 'ADMIN');
    const players = await createPlayers(ctx.config, pNames(4));
    for (const p of players) await api.join(p).expect(201);
    for (const p of players) await api.checkIn(p).expect(200);
    const adminSocket = await open(admin!.token);
    const playerSocket = await open(players[0]!.token);
    const playerEvents = record(playerSocket);

    const alert = waitFor(adminSocket, 'player:notification', (p) => p.kind === 'ADMIN_ACTION_REQUIRED');
    const paused = waitFor(playerSocket, 'match:paused');
    await api.quit(players[3]!).expect(200);
    expect((await alert).message).toMatch(/paused/);
    expect((await paused).reason).toMatch(/P4/);
    await settle();
    expect(playerEvents.some((e) => e.payload?.kind === 'ADMIN_ACTION_REQUIRED')).toBe(false);
  });
});

describe('clients cannot change state through sockets', () => {
  it('emitting game events from a client does nothing', async () => {
    const players = await createPlayers(ctx.config, pNames(2));
    const s = await open(players[0]!.token);
    for (const name of ['queue:join', 'player:joined', 'match:completed', 'winner:declared', 'queue:updated']) {
      s.emit(name, { userId: players[0]!.id, winnerSide: 'A' });
    }
    await settle();
    expect(await QueueEntryModel.countDocuments({})).toBe(0);
    expect(s.connected).toBe(true);
  });
});

describe('access revocation', () => {
  it('suspending a user disconnects their live socket', async () => {
    const [admin] = await createPlayers(ctx.config, ['Admin'], 'ADMIN');
    const [p1] = await createPlayers(ctx.config, ['P1']);
    const s = await open(p1!.token);
    const revoked = waitFor(s, 'auth:revoked');
    const disconnected = new Promise((resolve) => s.once('disconnect', resolve));
    await api.admin(admin!, 'patch', `/players/${p1!.id}`, { accountStatus: 'SUSPENDED' }).expect(200);
    expect((await revoked).reason).toBe('ACCOUNT_SUSPENDED');
    await disconnected;
    expect(s.connected).toBe(false);
  });

  it('a promoted user is reconnected into the admin room only after re-authenticating', async () => {
    const [admin] = await createPlayers(ctx.config, ['Admin'], 'ADMIN');
    const [p1] = await createPlayers(ctx.config, ['P1']);
    const s = await open(p1!.token);
    const revoked = waitFor(s, 'auth:revoked');
    await api.admin(admin!, 'patch', `/players/${p1!.id}`, { role: 'ADMIN' }).expect(200);
    expect((await revoked).reason).toBe('ROLE_CHANGED');
  });
});

describe('sanitizeForPublic', () => {
  it('strips ids but keeps names and numbers', () => {
    expect(
      sanitizeForPublic({
        matchId: '6b2363dc41127313611ef651',
        matchNumber: 3,
        teamA: [{ id: '6b2363dc41127313611ef652', name: 'Asha' }],
        nested: { userId: 'x', note: '6b2363dc41127313611ef653', ok: true },
      }),
    ).toEqual({ matchNumber: 3, teamA: [{ name: 'Asha' }], nested: { note: undefined, ok: true } });
  });
});
