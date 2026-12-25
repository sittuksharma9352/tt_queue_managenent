import { beforeEach, describe, expect, it } from 'vitest';
import { ActivityLogModel } from '../../src/models/ActivityLog.js';
import { GameSessionModel } from '../../src/models/GameSession.js';
import { MatchModel } from '../../src/models/Match.js';
import { QueueEntryModel } from '../../src/models/QueueEntry.js';
import { SettingsModel } from '../../src/models/Settings.js';
import { UserModel } from '../../src/models/User.js';
import { createStaticToken } from '../../src/services/qrService.js';
import { runMaintenance } from '../../src/services/sessionService.js';
import { client, createPlayers, names, pNames, type TestUser } from '../support/fixtures.js';
import { makeApp, useTestDatabase } from '../support/testApp.js';

useTestDatabase();

let ctx: ReturnType<typeof makeApp>;
let api: ReturnType<typeof client>;
let admin: TestUser;

beforeEach(async () => {
  ctx = makeApp();
  api = client(ctx.app, ctx.deps);
  [admin] = (await createPlayers(ctx.config, ['Admin'], 'ADMIN')) as [TestUser];
});

type Ref = { id: string; name: string };

/** Turns off "re-queue losers" (on by default): losers then leave the queue and must scan again. */
async function losersLeave() {
  await SettingsModel.updateOne({ key: 'global' }, { $set: { 'queueConfiguration.autoRequeueLosers': false } }, { upsert: true });
}

async function joinInOrder(players: TestUser[]) {
  for (const p of players) {
    const r = await api.join(p);
    expect([200, 201]).toContain(r.status);
  }
}

/** Everyone in the READY match checks in → match starts. */
async function checkInAll(players: TestUser[]) {
  const m = (await api.state(admin)).currentMatch;
  const inMatch = [...m.teamA, ...m.teamB].map((p: Ref) => p.id);
  const checked = m.checkedIn.map((p: Ref) => p.id);
  for (const p of players.filter((x) => inMatch.includes(x.id) && !checked.includes(x.id))) {
    await api.checkIn(p).expect(200);
  }
}

/** Plays the current match to completion with `winner` winning (player reports, admin confirms). */
async function playMatch(players: TestUser[], winner: 'A' | 'B') {
  if ((await api.state(admin)).currentMatch.status === 'READY') await checkInAll(players);
  const m = (await api.state(admin)).currentMatch;
  expect(m.status).toBe('IN_PROGRESS');
  const byId = (id: string) => players.find((p) => p.id === id)!;
  await api
    .report(byId(m.teamA[0].id), m.id, { winnerSide: winner, scores: winner === 'A' ? { teamA: 11, teamB: 7 } : { teamA: 5, teamB: 11 } })
    .expect(200);
  await api.admin(admin, 'post', `/matches/${m.id}/confirm-result`, {}).expect(200);
  return m;
}

describe('QR join', () => {
  it('joins with a valid rotating QR and shows the queue position', async () => {
    const [p1] = await createPlayers(ctx.config, ['P1']);
    const res = await api.join(p1!).expect(201);
    expect(res.body.outcome).toBe('JOINED');
    expect(res.body.me).toMatchObject({ status: 'WAITING', queueNumber: 1, position: 1, partner: null });
  });

  it('rejects missing, forged, expired and disabled-mode QR tokens', async () => {
    const [p1] = await createPlayers(ctx.config, ['P1']);
    await api.join(p1!, 'garbage').expect(400);
    await api.join(p1!, 'r.1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA').expect(400);
    const old = api.qr();
    ctx.clock.advance(180);
    expect((await api.join(p1!, old).expect(400)).body.error.code).toBe('QR_EXPIRED');
    const staticToken = createStaticToken(ctx.config.qrSecret, 'main', 1);
    expect((await api.join(p1!, staticToken).expect(400)).body.error.code).toBe('QR_MODE_DISABLED');
    await SettingsModel.updateOne({ key: 'global' }, { $set: { 'queueConfiguration.qrMode': 'BOTH' } }, { upsert: true });
    await api.join(p1!, staticToken).expect(201);
  });

  it('requires authentication and ignores any client-supplied user id', async () => {
    const [p1, p2] = await createPlayers(ctx.config, ['P1', 'P2']);
    await api.anonymous().post('/api/queue/join').send({ qrToken: api.qr() }).expect(401);
    await api.join(p1!, api.qr(), { userId: p2!.id, queueNumber: 99 }).expect(201);
    expect(await QueueEntryModel.countDocuments({ userId: p2!.id })).toBe(0);
    expect((await api.me(p1!)).queueNumber).toBe(1);
  });

  it('scanning again returns the existing status without a duplicate entry', async () => {
    const [p1] = await createPlayers(ctx.config, ['P1']);
    await api.join(p1!).expect(201);
    const again = await api.join(p1!).expect(200);
    expect(again.body.outcome).toBe('ALREADY_IN_QUEUE');
    expect(again.body.me.queueNumber).toBe(1);
    expect(await QueueEntryModel.countDocuments({ userId: p1!.id })).toBe(1);
  });

  it('the same player scanning 6 times at once creates exactly one entry', async () => {
    const [p1] = await createPlayers(ctx.config, ['P1']);
    const results = await Promise.all(Array.from({ length: 6 }, () => api.join(p1!)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.every((r) => [200, 201].includes(r.status))).toBe(true);
    expect(await QueueEntryModel.countDocuments({ userId: p1!.id })).toBe(1);
  });

  it('10 different players scanning at the same moment get unique, gap-free queue numbers', async () => {
    const players = await createPlayers(ctx.config, pNames(10));
    const results = await Promise.all(players.map((p) => api.join(p)));
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(201));
    const entries = await QueueEntryModel.find({ active: true }).sort({ queueNumber: 1 }).lean();
    expect(entries.map((e) => e.queueNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(await GameSessionModel.countDocuments({ status: 'OPEN' })).toBe(1);

    const matches = await MatchModel.find({ active: true }).lean();
    expect(matches).toHaveLength(1);
    const lowestFour = entries.slice(0, 4).map((e) => String(e.userId)).sort();
    expect([...matches[0]!.teamAPlayers, ...matches[0]!.teamBPlayers].map(String).sort()).toEqual(lowestFour);
    const waiting = entries.filter((e) => e.status === 'WAITING');
    expect(waiting).toHaveLength(6);
    expect(waiting.every((e) => e.partnerId)).toBe(true);
  });
});

describe('FIFO allocation and match formation', () => {
  it('8 players: P1+P2 vs P3+P4, P5+P6 next; partner and opponents are visible', async () => {
    const players = await createPlayers(ctx.config, pNames(8));
    await joinInOrder(players);
    const state = await api.state(admin);
    expect(state.currentMatch).toMatchObject({ matchType: 'DOUBLES', status: 'READY' });
    expect(names(state.currentMatch.teamA)).toEqual(['P1', 'P2']);
    expect(names(state.currentMatch.teamB)).toEqual(['P3', 'P4']);
    expect(state.upcoming.map((g: { players: Ref[] }) => names(g.players))).toEqual([
      ['P5', 'P6'],
      ['P7', 'P8'],
    ]);

    const p1 = await api.me(players[0]!);
    expect(p1.status).toBe('CALLED');
    expect(p1.partner.name).toBe('P2');
    expect(names(p1.match.opponents)).toEqual(['P3', 'P4']);
    const p5 = await api.me(players[4]!);
    expect(p5).toMatchObject({ status: 'WAITING', position: 1 });
    expect(p5.partner.name).toBe('P6');
  });

  it('1 player waits, 2 players play singles, a 3rd waits', async () => {
    const [p1, p2, p3] = await createPlayers(ctx.config, pNames(3));
    await api.join(p1!);
    expect((await api.state(admin)).currentMatch).toBeNull();
    await api.join(p2!);
    expect((await api.state(admin)).currentMatch.matchType).toBe('SINGLES');
    await api.join(p3!);
    expect((await api.me(p3!)).status).toBe('WAITING');
    expect((await MatchModel.findOne({ active: true }).lean())!.matchType).toBe('SINGLES');
  });

  it('with singles disabled, 3 players wait; enabling singles starts a match immediately', async () => {
    await SettingsModel.updateOne({ key: 'global' }, { $set: { allowSingles: false } });
    const players = await createPlayers(ctx.config, pNames(3));
    await joinInOrder(players);
    expect((await api.state(admin)).currentMatch).toBeNull();
    await api.admin(admin, 'patch', '/settings', { allowSingles: true }).expect(200);
    expect((await api.state(admin)).currentMatch.matchType).toBe('SINGLES');
  });

  it('check-in by all called players starts the match automatically', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    for (const p of players.slice(0, 3)) {
      expect((await api.checkIn(p).expect(200)).body.started).toBe(false);
    }
    expect((await api.checkIn(players[3]!).expect(200)).body.started).toBe(true);
    expect((await api.state(admin)).currentMatch.status).toBe('IN_PROGRESS');
    expect((await api.me(players[0]!)).status).toBe('ON_TABLE');
  });

  it('a READY singles match is upgraded to doubles when the 4th player arrives', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players.slice(0, 3));
    expect((await api.state(admin)).currentMatch.matchType).toBe('SINGLES');
    await api.join(players[3]!).expect(201);
    const m = (await api.state(admin)).currentMatch;
    expect(m.matchType).toBe('DOUBLES');
    expect(names(m.teamA)).toEqual(['P1', 'P2']);
    expect(names(m.teamB)).toEqual(['P3', 'P4']);
    expect(await MatchModel.countDocuments({ status: 'CANCELLED', cancelReason: /Upgraded to doubles/ })).toBe(1);
  });

  it('a singles match that already started is never interrupted', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players.slice(0, 2));
    await checkInAll(players);
    await joinInOrder(players.slice(2));
    const m = (await api.state(admin)).currentMatch;
    expect(m).toMatchObject({ matchType: 'SINGLES', status: 'IN_PROGRESS' });
  });

  it('a player who is not called cannot check in', async () => {
    const players = await createPlayers(ctx.config, pNames(5));
    await joinInOrder(players);
    await api.checkIn(players[4]!).expect(409);
  });
});

describe('losers go back to the queue (default)', () => {
  it('losers rejoin the end of the queue on their own, so the table never runs dry', async () => {
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players);
    await playMatch(players, 'A'); // P1+P2 beat P3+P4; P5+P6 challenge next
    let state = await api.state(admin);
    expect(names(state.currentMatch.teamB)).toEqual(['P5', 'P6']);
    expect(state.upcoming.flatMap((g: { players: Ref[] }) => names(g.players))).toEqual(['P3', 'P4']); // back at the end, together
    expect((await api.me(players[2]!)).status).toBe('WAITING');

    await playMatch(players, 'B'); // P5+P6 win; P1+P2 go back to the queue behind P3+P4
    state = await api.state(admin);
    expect(names(state.currentMatch.teamA)).toEqual(['P5', 'P6']);
    expect(names(state.currentMatch.teamB)).toEqual(['P3', 'P4']);
    expect(state.upcoming.flatMap((g: { players: Ref[] }) => names(g.players))).toEqual(['P1', 'P2']);
  });

  it('a waiting player sees whose turn comes before theirs and how many are ahead / behind', async () => {
    const players = await createPlayers(ctx.config, pNames(9));
    await joinInOrder(players); // P1+P2 vs P3+P4 on the table; queue: P5+P6, P7+P8, P9
    const p5 = await api.me(players[4]!);
    expect(p5).toMatchObject({ playersAhead: 0, playersBehind: 3, turnAfter: { kind: 'CURRENT_MATCH' } });
    expect(names(p5.turnAfter.players)).toEqual(['P1', 'P2', 'P3', 'P4']);
    const p7 = await api.me(players[6]!);
    expect(p7).toMatchObject({ playersAhead: 2, playersBehind: 1, turnAfter: { kind: 'QUEUE' } });
    expect(names(p7.turnAfter.players)).toEqual(['P5', 'P6']);
    const p9 = await api.me(players[8]!);
    expect(p9).toMatchObject({ playersAhead: 4, playersBehind: 0 });
    expect(names(p9.turnAfter.players)).toEqual(['P7', 'P8']);
    expect((await api.me(players[0]!)).turnAfter).toBeNull(); // on the table, not waiting

    // Estimated wait: no history yet → 6 min per match. P5's group is next (rest of the current
    // match), P9 waits for that plus two groups ahead.
    const startIn = (me: { estimatedStartAt: string }) => (new Date(me.estimatedStartAt).getTime() - ctx.clock.now().getTime()) / 1000;
    expect(p5.averageMatchSeconds).toBe(360);
    expect(startIn(p5)).toBeGreaterThan(0);
    expect(startIn(p5)).toBeLessThanOrEqual(360);
    expect(startIn(p9) - startIn(p5)).toBe(720);
    expect((await api.me(players[0]!)).estimatedStartAt).toBeNull();
  });

  it('with only 4 players the losers play the champions again right away', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    await playMatch(players, 'A');
    const state = await api.state(admin);
    expect(state.currentMatch).toMatchObject({ status: 'READY' });
    expect(names(state.currentMatch.teamB)).toEqual(['P3', 'P4']);
  });
});

describe('winner stays', () => {
  beforeEach(losersLeave);

  it('winners keep the table, losers leave, the next pair challenges; streak and stats tracked', async () => {
    const players = await createPlayers(ctx.config, pNames(8));
    await joinInOrder(players);
    await playMatch(players, 'A');

    let state = await api.state(admin);
    expect(state.champions).toMatchObject({ format: 'DOUBLES', streak: 1 });
    expect(names(state.champions.players)).toEqual(['P1', 'P2']);
    expect(names(state.currentMatch.teamA)).toEqual(['P1', 'P2']);
    expect(names(state.currentMatch.teamB)).toEqual(['P5', 'P6']);
    expect(state.currentMatch.championSide).toBe('A');
    expect(names(state.currentMatch.checkedIn)).toEqual(expect.arrayContaining(['P1', 'P2']));
    expect(state.upcoming.flatMap((g: { players: Ref[] }) => names(g.players))).not.toContain('P1');
    expect((await api.me(players[2]!)).status).toBe('NOT_IN_QUEUE');
    expect(await QueueEntryModel.countDocuments({ userId: players[2]!.id, status: 'LOST' })).toBe(1);

    await playMatch(players, 'A');
    state = await api.state(admin);
    expect(state.champions.streak).toBe(2);
    expect(names(state.currentMatch.teamB)).toEqual(['P7', 'P8']);

    expect(await UserModel.findById(players[0]!.id).lean()).toMatchObject({ totalWins: 2, totalMatches: 2, currentStreak: 2, bestStreak: 2 });
    expect(await UserModel.findById(players[2]!.id).lean()).toMatchObject({ totalWins: 0, totalMatches: 1, currentStreak: 0 });
  });

  it('when the challengers win, they stay and the old champions exit', async () => {
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players);
    await playMatch(players, 'A'); // P1+P2 champions, now vs P5+P6
    await playMatch(players, 'B'); // P5+P6 win
    const state = await api.state(admin);
    expect(names(state.champions.players)).toEqual(['P5', 'P6']);
    expect(state.champions.streak).toBe(1);
    expect(state.currentMatch).toBeNull();
    expect((await api.me(players[0]!)).status).toBe('NOT_IN_QUEUE');
  });

  it('streak limit retires the champions to the end of the queue', async () => {
    await SettingsModel.updateOne({ key: 'global' }, { $set: { winnerStreakLimit: 1 } }, { upsert: true });
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players);
    await playMatch(players, 'A');
    const state = await api.state(admin);
    expect(state.champions).toBeNull();
    expect(names(state.currentMatch.teamA)).toEqual(['P5', 'P6']);
    expect(names(state.currentMatch.teamB)).toEqual(['P1', 'P2']);
    expect(await QueueEntryModel.countDocuments({ userId: players[0]!.id, status: 'RETIRED' })).toBe(1);
  });

  it('a new player joining while a match runs gets paired with the unpaired waiting player', async () => {
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players.slice(0, 5));
    expect((await api.me(players[4]!)).partner).toBeNull();
    await api.join(players[5]!).expect(201);
    expect((await api.me(players[4]!)).partner.name).toBe('P6');
  });
});

describe('auto-start (default on)', () => {
  it('starts the match as soon as four players are set, with no check-in', async () => {
    await SettingsModel.updateOne({ key: 'global' }, { $set: { 'queueConfiguration.autoStartMatches': true, allowSingles: false } });
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players.slice(0, 3));
    expect((await api.state(admin)).currentMatch).toBeNull();
    await joinInOrder(players.slice(3));
    const m = (await api.state(admin)).currentMatch;
    expect(m.status).toBe('IN_PROGRESS');
    expect((await api.me(players[0]!)).status).toBe('ON_TABLE');
  });
});

describe('match controller', () => {
  it('a controller can hand the role to someone playing or waiting; other players cannot', async () => {
    const players = await createPlayers(ctx.config, pNames(7));
    await joinInOrder(players.slice(0, 6));
    await api.admin(admin, 'post', '/controller', { userId: players[4]!.id }).expect(200);
    await api.control(players[0]!, '/controller', { userId: players[0]!.id }).expect(403);
    await api.control(players[4]!, '/controller', { userId: players[6]!.id }).expect(409); // not in the queue
    const res = await api.control(players[4]!, '/controller', { userId: players[0]!.id }).expect(200);
    expect(res.body.controller.id).toBe(players[0]!.id);
    await api.control(players[4]!, '/controller', { userId: players[4]!.id }).expect(403); // handed over: no power left
    await api.control(admin, '/controller', { userId: players[4]!.id }).expect(200);
  });

  it('the controller and admins can kick out any player; other players cannot', async () => {
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players); // P1+P2 vs P3+P4 on the table, P5+P6 waiting
    await checkInAll(players);
    await api.admin(admin, 'post', '/controller', { userId: players[4]!.id }).expect(200);

    await api.control(players[0]!, '/kick', { userId: players[5]!.id }).expect(403);
    await api.control(players[4]!, '/kick', { userId: players[5]!.id }).expect(200); // waiting player
    expect((await api.me(players[5]!)).status).toBe('NOT_IN_QUEUE');
    await api.control(players[4]!, '/kick', { userId: players[0]!.id }).expect(200); // player at the table
    expect((await api.me(players[0]!)).status).toBe('NOT_IN_QUEUE');
    const log = await ActivityLogModel.findOne({ userId: players[5]!.id, performedBy: players[4]!.id }).lean();
    expect(log).toBeTruthy();
    await api.control(admin, '/kick', { userId: players[1]!.id }).expect(200);
    expect((await api.me(players[1]!)).status).toBe('NOT_IN_QUEUE');
  });

  it('the controller can start the match on the table; other players cannot', async () => {
    const players = await createPlayers(ctx.config, pNames(5));
    await joinInOrder(players);
    const m = (await api.state(admin)).currentMatch;
    expect(m.status).toBe('READY');
    await api.admin(admin, 'post', '/controller', { userId: players[4]!.id }).expect(200); // P5, waiting
    await api.control(players[0]!, `/matches/${m.id}/start`, { version: m.version }).expect(403);
    const after = (await api.control(players[4]!, `/matches/${m.id}/start`, { version: m.version }).expect(200)).body;
    expect(after.currentMatch.status).toBe('IN_PROGRESS');
    const log = await ActivityLogModel.findOne({ action: 'MATCH_STARTED' }).lean();
    expect(String(log!.performedBy)).toBe(players[4]!.id);
  });

  it('an admin picks a queued player who may only decide results, never touch the queue', async () => {
    const players = await createPlayers(ctx.config, pNames(7));
    await joinInOrder(players.slice(0, 6)); // P1+P2 vs P3+P4, P5+P6 waiting; P7 not in the queue
    await checkInAll(players);
    const m = (await api.state(admin)).currentMatch;

    await api.admin(admin, 'post', '/controller', { userId: players[6]!.id }).expect(409); // not in the queue
    await api.admin(admin, 'post', '/controller', { userId: players[4]!.id }).expect(200);
    expect((await api.state(players[0]!)).controller).toMatchObject({ name: 'P5' });
    expect((await api.me(players[4]!)).isController).toBe(true);
    expect((await api.me(players[5]!)).isController).toBe(false);
    const pub = (await api.get(null, '/api/public/state').expect(200)).body;
    expect(pub.controller).toEqual({ name: 'P5' }); // names only in public

    // No queue or admin rights.
    await api.admin(players[4]!, 'post', '/queue/add', { userId: players[6]!.id }).expect(403);
    await api.admin(players[4]!, 'post', `/matches/${m.id}/cancel`, { reason: 'x' }).expect(403);
    await api.admin(players[4]!, 'post', '/controller', { userId: players[5]!.id }).expect(403);

    // The controller gets the join QR to let others scan it; other players do not.
    const qr = (await api.get(players[4]!, '/api/control/qr').expect(200)).body;
    expect(qr.url).toContain('/scan');
    expect(qr.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(JSON.stringify(qr)).not.toMatch(/displayKey|key=/);
    await api.get(players[5]!, '/api/control/qr').expect(403);
    await api.get(null, '/api/control/qr').expect(401);

    await api.report(players[0]!, m.id, { winnerSide: 'A' }).expect(200);
    await api.control(players[5]!, `/matches/${m.id}/confirm-result`).expect(403); // not the controller
    await api.control(players[4]!, `/matches/${m.id}/confirm-result`).expect(200);
    expect(names((await api.state(admin)).champions.players)).toEqual(['P1', 'P2']);
    const log = await ActivityLogModel.findOne({ action: 'MATCH_COMPLETED' }).lean();
    expect(String(log!.performedBy)).toBe(players[4]!.id);

    // P5 is now playing (P1+P2 vs P5+P6) and can still declare a winner.
    await checkInAll(players);
    const m2 = (await api.state(admin)).currentMatch;
    expect(names(m2.teamB)).toEqual(['P5', 'P6']);
    await api.control(players[4]!, `/matches/${m2.id}/declare-winner`, { winnerSide: 'B' }).expect(200);

    // Leaving the queue ends the role.
    await api.quit(players[4]!).expect(200);
    expect((await api.state(admin)).controller).toBeNull();
    const m3 = (await api.state(admin)).currentMatch;
    await api.control(players[4]!, `/matches/${m3.id}/declare-winner`, { winnerSide: 'A' }).expect(403);

    // The admin can remove a controller.
    await api.admin(admin, 'post', '/controller', { userId: players[5]!.id }).expect(200);
    await api.admin(admin, 'post', '/controller', { userId: null }).expect(200);
    expect((await api.state(admin)).controller).toBeNull();
  });
});

describe('result confirmation (admins only)', () => {
  it('a reported result waits for an admin; players (incl. opponents) cannot confirm', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    await checkInAll(players);
    const m = (await api.state(admin)).currentMatch;
    await api.report(players[0]!, m.id, { winnerSide: 'A', scores: { teamA: 3, teamB: 11 } }).expect(400);
    await api.report(players[0]!, m.id, { winnerSide: 'A', scores: { teamA: 11, teamB: 8 } }).expect(200);
    await api.playerConfirm(players[2]!, m.id).expect(404); // the old opponent endpoint is gone
    await api.admin(players[2]!, 'post', `/matches/${m.id}/confirm-result`, {}).expect(403); // a player is not an admin
    expect((await api.me(players[2]!)).match.resultReport).toMatchObject({ winnerSide: 'A', reportedBySide: 'A' });
    expect((await api.state(admin)).currentMatch.status).toBe('RESULT_PENDING');

    await api.admin(admin, 'post', `/matches/${m.id}/confirm-result`, {}).expect(200);
    const after = await api.state(admin);
    expect(names(after.champions.players)).toEqual(['P1', 'P2']);
    expect(after.recentResults[0]).toMatchObject({ winnerSide: 'A', scores: { teamA: 11, teamB: 8 } });
    await api.admin(admin, 'post', `/matches/${m.id}/confirm-result`, {}).expect(409);

    // The admin's default log view: only registrations and sessions, no match events.
    const important = (await api.admin(admin, 'get', '/activity-logs?action=USER_REGISTERED,SESSION_OPENED,SESSION_CLOSED&limit=100').expect(200)).body.items;
    expect(important.length).toBeGreaterThan(0);
    for (const l of important) expect(['USER_REGISTERED', 'SESSION_OPENED', 'SESSION_CLOSED']).toContain(l.action);

    // Activity log details show player names, not team letters.
    const logs = (await api.admin(admin, 'get', '/activity-logs?action=MATCH_RESULT_REPORTED').expect(200)).body.items;
    expect(logs[0].newState).toEqual({ winner: 'P1_AND_P2', scores: { P1_AND_P2: 11, P3_AND_P4: 8 } });
  });

  it('admin rejects: the match is back in play, the players report again', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    await checkInAll(players);
    const m = (await api.state(admin)).currentMatch;
    await api.report(players[0]!, m.id, { winnerSide: 'A' }).expect(200);
    await api.admin(admin, 'post', `/matches/${m.id}/reject-result`, {}).expect(200);
    const back = (await api.state(admin)).currentMatch;
    expect(back.status).toBe('IN_PROGRESS');
    expect(back.resultReport).toBeNull();
    expect(await ActivityLogModel.countDocuments({ action: 'MATCH_RESULT_REJECTED' })).toBe(1);
    await api.admin(admin, 'post', `/matches/${m.id}/confirm-result`, {}).expect(409); // nothing pending now

    await api.report(players[2]!, m.id, { winnerSide: 'B' }).expect(200);
    await api.admin(admin, 'post', `/matches/${m.id}/declare-winner`, { winnerSide: 'A' }).expect(200); // admin may still decide differently
    expect(names((await api.state(admin)).champions.players)).toEqual(['P1', 'P2']);
  });

  it('confirm uses the version the admin saw (stale → 409)', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    await checkInAll(players);
    const m = (await api.state(admin)).currentMatch;
    await api.report(players[0]!, m.id, { winnerSide: 'A' }).expect(200);
    await api.admin(admin, 'post', `/matches/${m.id}/confirm-result`, { version: m.version }).expect(409);
  });

  it('players outside the match cannot report', async () => {
    const players = await createPlayers(ctx.config, pNames(5));
    await joinInOrder(players);
    await checkInAll(players);
    const m = (await api.state(admin)).currentMatch;
    await api.report(players[4]!, m.id, { winnerSide: 'A' }).expect(403);
  });
});

describe('quit handling', () => {
  it('quit queue: partner is re-paired with the next unpaired player, other pairs untouched', async () => {
    const players = await createPlayers(ctx.config, pNames(9));
    await joinInOrder(players); // match P1-P4; waiting P5+P6, P7+P8, P9
    const r = await api.quit(players[5]!).expect(200); // P6 quits
    expect(r.body.quitType).toBe('QUIT_QUEUE');
    expect((await api.me(players[4]!)).partner.name).toBe('P9');
    expect((await api.me(players[6]!)).partner.name).toBe('P8');
    const logs = await ActivityLogModel.find({ action: { $in: ['PARTNER_CHANGED', 'PARTNER_ASSIGNED'] }, userId: players[4]!.id }).lean();
    expect(logs.map((l) => l.message)).toEqual(expect.arrayContaining(['PARTNER_LEFT', 'AUTO_PAIR']));
  });

  it('quit queue with nobody unpaired: the partner waits and pairs with the next newcomer', async () => {
    const players = await createPlayers(ctx.config, pNames(9));
    await joinInOrder(players.slice(0, 8));
    await api.quit(players[5]!).expect(200);
    expect((await api.me(players[4]!)).partner).toBeNull();
    expect((await api.me(players[6]!)).partner.name).toBe('P8'); // never stolen
    await api.join(players[8]!).expect(201);
    expect((await api.me(players[4]!)).partner.name).toBe('P9');
  });

  it('a player quitting right after joining leaves no trace in the queue', async () => {
    const [p1] = await createPlayers(ctx.config, ['P1']);
    await api.join(p1!).expect(201);
    await api.quit(p1!).expect(200);
    expect(await QueueEntryModel.countDocuments({ active: true })).toBe(0);
    await api.join(p1!).expect(201); // can rejoin, new number
    expect((await api.me(p1!)).queueNumber).toBe(2);
  });

  it('quit before match: the READY match is re-formed with the next unpaired player', async () => {
    const players = await createPlayers(ctx.config, pNames(5));
    await joinInOrder(players); // READY P1+P2 vs P3+P4, P5 waiting
    const before = (await api.state(admin)).currentMatch.matchNumber;
    expect((await api.quit(players[1]!).expect(200)).body.quitType).toBe('QUIT_BEFORE_MATCH');
    const state = await api.state(admin);
    expect(state.currentMatch.matchNumber).toBe(before + 1);
    expect(names(state.currentMatch.teamA)).toEqual(['P1', 'P5']);
    expect(names(state.currentMatch.teamB)).toEqual(['P3', 'P4']);
    expect(await MatchModel.countDocuments({ status: 'CANCELLED', cancelReason: /withdrew/ })).toBe(1);
  });

  it('quit during match: match pauses; admin forfeit gives the win to the other side', async () => {
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players);
    await checkInAll(players);
    expect((await api.quit(players[3]!).expect(200)).body.quitType).toBe('QUIT_DURING_MATCH');
    const paused = (await api.state(admin)).currentMatch;
    expect(paused.status).toBe('PAUSED');
    expect(names(paused.withdrawn)).toEqual(['P4']);
    expect(names(paused.teamB)).toEqual(['P3', 'P4']); // nobody silently swapped in
    await api.admin(admin, 'post', `/matches/${paused.id}/forfeit`, {}).expect(200);
    const state = await api.state(admin);
    expect(names(state.champions.players)).toEqual(['P1', 'P2']);
    expect(names(state.currentMatch.teamB)).toEqual(['P5', 'P6']);
    expect((await MatchModel.findById(paused.id).lean())!.forfeit).toBe(true);
  });

  it('quit during match: admin replaces the player and the match resumes', async () => {
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players);
    await checkInAll(players);
    await api.quit(players[3]!).expect(200);
    const paused = (await api.state(admin)).currentMatch;
    await api
      .admin(admin, 'post', `/matches/${paused.id}/replace-player`, { outUserId: players[3]!.id, inUserId: players[4]!.id })
      .expect(200);
    const state = await api.state(admin);
    expect(state.currentMatch.status).toBe('IN_PROGRESS');
    expect(names(state.currentMatch.teamB)).toEqual(['P3', 'P5']);
    expect((await api.me(players[4]!)).status).toBe('ON_TABLE');
    expect((await api.me(players[5]!)).partner).toBeNull();
  });

  it('a winning player quits after the match: partner keeps the table (doubles) and gets a new partner', async () => {
    await losersLeave();
    const players = await createPlayers(ctx.config, pNames(9));
    await joinInOrder(players.slice(0, 6));
    await playMatch(players, 'A'); // P1+P2 beat P3+P4, now vs P5+P6
    await playMatch(players, 'A'); // P1+P2 beat P5+P6; nobody waiting
    expect((await api.state(admin)).currentMatch).toBeNull();

    expect((await api.quit(players[1]!).expect(200)).body.quitType).toBe('QUIT_AFTER_MATCH');
    let state = await api.state(admin);
    expect(names(state.champions.players)).toEqual(['P1']);
    expect(state.champions).toMatchObject({ format: 'DOUBLES', streak: 2 });

    await joinInOrder([players[6]!, players[7]!]); // P7+P8 pair: champion still needs a partner
    expect((await api.state(admin)).currentMatch).toBeNull();
    await api.join(players[8]!).expect(201); // P9 unpaired → P1's partner
    state = await api.state(admin);
    expect(names(state.currentMatch.teamA)).toEqual(['P1', 'P9']);
    expect(names(state.currentMatch.teamB)).toEqual(['P7', 'P8']);
  });

  it('a player who is already playing cannot join again', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    expect((await api.join(players[0]!).expect(200)).body.outcome).toBe('ALREADY_PLAYING');
  });

  it('quitting when not in the queue → 409', async () => {
    const [p1] = await createPlayers(ctx.config, ['P1']);
    await api.quit(p1!).expect(409);
  });
});

describe('admin control, concurrency and recovery', () => {
  it('admin cancel: challengers keep their queue numbers and are re-called', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    const m = (await api.state(admin)).currentMatch;
    await api.admin(admin, 'post', `/matches/${m.id}/cancel`, { reason: 'Table being cleaned' }).expect(200);
    const state = await api.state(admin);
    expect(state.currentMatch.matchNumber).toBe(m.matchNumber + 1);
    expect(names(state.currentMatch.teamA)).toEqual(['P1', 'P2']);
    expect((await api.me(players[0]!)).queueNumber).toBe(1);
  });

  it('two admins declaring at the same time: one succeeds, the other gets 409', async () => {
    const [admin2] = await createPlayers(ctx.config, ['Admin2'], 'ADMIN');
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    await checkInAll(players);
    const m = (await api.state(admin)).currentMatch;
    const [a, b] = await Promise.all([
      api.admin(admin, 'post', `/matches/${m.id}/declare-winner`, { winnerSide: 'A', version: m.version }),
      api.admin(admin2!, 'post', `/matches/${m.id}/declare-winner`, { winnerSide: 'B', version: m.version }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await MatchModel.countDocuments({ status: 'COMPLETED' })).toBe(1);
  });

  it('a stale version is rejected', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    const m = (await api.state(admin)).currentMatch;
    await api.checkIn(players[0]!).expect(200); // changes the match
    const res = await api.admin(admin, 'post', `/matches/${m.id}/start`, { version: m.version }).expect(409);
    expect(res.body.error.code).toBe('STALE_UPDATE');
  });

  it('no-show: players who miss the check-in are removed and the match is re-formed', async () => {
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players);
    for (const p of players.slice(0, 3)) await api.checkIn(p).expect(200); // P4 never comes
    ctx.clock.advance(60);
    expect((await runMaintenance(ctx.deps)).noShows).toEqual([]);
    ctx.clock.advance(61);
    expect((await runMaintenance(ctx.deps)).noShows).toEqual([players[3]!.id]);
    expect(await QueueEntryModel.countDocuments({ userId: players[3]!.id, status: 'NO_SHOW' })).toBe(1);
    const state = await api.state(admin);
    expect(names(state.currentMatch.teamA)).toEqual(['P1', 'P2']);
    expect(names(state.currentMatch.teamB)).toEqual(['P5', 'P6']);
    expect(names(state.currentMatch.checkedIn)).toEqual(expect.arrayContaining(['P1', 'P2'])); // kept their check-in
    expect((await api.me(players[2]!)).status).toBe('WAITING'); // P3 keeps priority, waits for a partner
  });

  it('server restart: a fresh app instance continues the match from the database', async () => {
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players);
    await checkInAll(players);
    const restarted = makeApp({}, ctx.clock); // new app, event bus and engine deps; same DB
    const api2 = client(restarted.app, restarted.deps);
    const before = await api2.state(admin);
    expect(before.currentMatch.status).toBe('IN_PROGRESS');
    await runMaintenance(restarted.deps); // recovery pass must not disturb a running match
    await api2.report(players[0]!, before.currentMatch.id, { winnerSide: 'A' }).expect(200);
    await api2.admin(admin, 'post', `/matches/${before.currentMatch.id}/confirm-result`, {}).expect(200);
    expect(names((await api2.state(admin)).currentMatch.teamB)).toEqual(['P5', 'P6']);
  });

  it('admin can add and remove players, and reassign partners', async () => {
    const players = await createPlayers(ctx.config, pNames(8));
    await joinInOrder(players.slice(0, 7));
    await api.admin(admin, 'post', '/queue/add', { userId: players[7]!.id }).expect(201);
    await api.admin(admin, 'post', '/queue/reassign', { userA: players[4]!.id, userB: players[6]!.id }).expect(200);
    expect((await api.me(players[4]!)).partner.name).toBe('P7');
    expect((await api.me(players[5]!)).partner.name).toBe('P8');
    await api.admin(admin, 'post', '/queue/remove', { userId: players[6]!.id }).expect(200);
    expect(await QueueEntryModel.countDocuments({ userId: players[6]!.id, status: 'REMOVED' })).toBe(1);
  });

  it('suspending a queued player removes them from the queue', async () => {
    const players = await createPlayers(ctx.config, pNames(5));
    await joinInOrder(players);
    await api.admin(admin, 'patch', `/players/${players[4]!.id}`, { accountStatus: 'SUSPENDED' }).expect(200);
    expect(await QueueEntryModel.countDocuments({ userId: players[4]!.id, active: true })).toBe(0);
  });

  it('closing the session expires everyone', async () => {
    const players = await createPlayers(ctx.config, pNames(5));
    await joinInOrder(players);
    await api.admin(admin, 'post', '/session/close').expect(200);
    expect(await QueueEntryModel.countDocuments({ active: true })).toBe(0);
    expect(await MatchModel.countDocuments({ active: true })).toBe(0);
    expect((await api.state(admin)).session).toBeNull();
  });

  it('daily reset closes the session after the configured time', async () => {
    const players = await createPlayers(ctx.config, pNames(2));
    await joinInOrder(players);
    ctx.clock.advance(9 * 3600); // 10:30 IST → 19:30 IST
    expect((await runMaintenance(ctx.deps)).sessionClosed).toBe(true);
    expect(await GameSessionModel.countDocuments({ status: 'OPEN' })).toBe(0);
  });

  it('the database refuses a second active match on the same session', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    const m = (await MatchModel.findOne({ active: true }).lean())!;
    const { _id, __v, ...copy } = m;
    await expect(MatchModel.create({ ...copy, matchNumber: 99 })).rejects.toMatchObject({ code: 11000 });
  });

  it('players cannot reach admin routes', async () => {
    const [p1] = await createPlayers(ctx.config, ['P1']);
    await api.admin(p1!, 'post', '/session/close').expect(403);
  });
});

describe('public display and realtime events', () => {
  it('public state shows names only: no ids, emails or employee IDs', async () => {
    const players = await createPlayers(ctx.config, pNames(6));
    await joinInOrder(players);
    const res = await api.get(null, '/api/public/state').expect(200);
    const text = JSON.stringify(res.body);
    expect(text).toContain('P1');
    expect(text).not.toMatch(/@company\.com|E-P1|"id"|[a-f0-9]{24}/);
    expect(names(res.body.currentMatch.teamA)).toEqual(['P1', 'P2']);
    expect(names(res.body.nextUp.players)).toEqual(['P5', 'P6']);
  });

  it('public QR requires the display key and its token lets players join', async () => {
    await api.get(null, '/api/public/qr?key=wrong').expect(403);
    const qr = await api.admin(admin, 'get', '/qr').expect(200);
    const key = new URL(qr.body.displayUrl).searchParams.get('key')!;
    const res = await api.get(null, `/api/public/qr?key=${encodeURIComponent(key)}`).expect(200);
    expect(res.body.mode).toBe('ROTATING');
    expect(res.body.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(new Date(res.body.expiresAt).getTime()).toBeGreaterThan(new Date(res.body.serverTime).getTime());
    const token = new URL(res.body.url).searchParams.get('t')!;
    const [p1] = await createPlayers(ctx.config, ['P1']);
    await api.join(p1!, token).expect(201);
  });

  it('an old settings document without a stored display key gets one stable key', async () => {
    // Settings created before the display existed: the field is missing in MongoDB.
    await SettingsModel.updateOne({ key: 'global' }, { $unset: { displayKey: 1 } }, { upsert: true });
    const first = await api.admin(admin, 'get', '/qr').expect(200);
    const second = await api.admin(admin, 'get', '/qr').expect(200);
    expect(second.body.displayUrl).toBe(first.body.displayUrl);
    const key = new URL(first.body.displayUrl).searchParams.get('key')!;
    await api.get(null, `/api/public/qr?key=${encodeURIComponent(key)}`).expect(200);
  });

  it('events are published after commit and notifications target the right players', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    expect(ctx.events.map((e) => e.name)).toEqual(expect.arrayContaining(['player:joined', 'queue:updated', 'partner:assigned', 'match:ready']));
    const ready = ctx.events.findLast((e) => e.name === 'player:notification' && e.payload.kind === 'MATCH_READY')!; // latest = the doubles match
    expect(ready.audience).toEqual({ type: 'users', userIds: expect.arrayContaining(players.map((p) => p.id)) });
  });

  it('failed operations publish nothing', async () => {
    const [p1] = await createPlayers(ctx.config, ['P1']);
    const before = ctx.events.length;
    await api.quit(p1!).expect(409);
    await api.join(p1!, 'garbage').expect(400);
    expect(ctx.events.length).toBe(before);
  });
});

describe('history, profile, settings, analytics', () => {
  it('history, profile, analytics and audit logs reflect completed matches', async () => {
    const players = await createPlayers(ctx.config, pNames(4));
    await joinInOrder(players);
    await playMatch(players, 'A');
    const mine = await api.get(players[0]!, '/api/matches/history?mine=true').expect(200);
    expect(mine.body.items[0]).toMatchObject({ result: 'WON', matchType: 'DOUBLES', scores: { teamA: 11, teamB: 7 } });
    const profile = await api.get(players[2]!, '/api/players/me').expect(200);
    expect(profile.body.player).toMatchObject({ totalMatches: 1, totalWins: 0, losses: 1, winRate: 0 });
    const board = await api.get(players[3]!, '/api/players/leaderboard').expect(200);
    expect(board.body.items).toHaveLength(4);
    expect(board.body.items.slice(0, 2).map((r: { wins: number }) => r.wins)).toEqual([1, 1]);
    expect(board.body.items[0]).toMatchObject({ rank: 1, matches: 1, winRate: 100 });
    expect(board.body.items[0]).not.toHaveProperty('email');
    const analytics = await api.admin(admin, 'get', '/analytics?days=7').expect(200);
    expect(analytics.body).toMatchObject({ matchesCompleted: 1, doubles: 1, timezone: 'Asia/Kolkata' });
    expect(analytics.body.daily).toHaveLength(7);
    expect(analytics.body.daily.at(-1)).toEqual({ date: '2026-12-17', matches: 1 });
    expect(analytics.body.byHour).toHaveLength(24);
    expect(analytics.body.byHour.reduce((a: number, b: number) => a + b, 0)).toBe(1);
    const logs = await api.admin(admin, 'get', '/activity-logs?limit=100').expect(200);
    expect(logs.body.items.map((l: { action: string }) => l.action)).toEqual(
      expect.arrayContaining(['MATCH_COMPLETED', 'WINNER_DECLARED', 'QUEUE_JOINED', 'MATCH_STARTED']),
    );
  });

  it('settings update uses optimistic concurrency and validation', async () => {
    const s = (await api.admin(admin, 'get', '/settings').expect(200)).body.settings;
    await api.admin(admin, 'patch', '/settings', { winnerStreakLimit: 3, version: s.version }).expect(200);
    await api.admin(admin, 'patch', '/settings', { winnerStreakLimit: 4, version: s.version }).expect(409);
    await api.admin(admin, 'patch', '/settings', { queueConfiguration: { dailyResetTime: '25:00' } }).expect(400);
    await api.admin(admin, 'patch', '/settings', { queueConfiguration: { timezone: 'Mars/Base' } }).expect(400);
  });
});
