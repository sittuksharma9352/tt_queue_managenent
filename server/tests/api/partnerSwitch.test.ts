import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { GameSessionModel } from '../../src/models/GameSession.js';
import { QueueEntryModel } from '../../src/models/QueueEntry.js';
import { client, createPlayers, names, pNames, type TestUser } from '../support/fixtures.js';
import { makeApp, useTestDatabase } from '../support/testApp.js';

useTestDatabase();
const { app, config, deps } = makeApp();
const api = client(app, deps);

const post = (u: TestUser, path: string, body: object = {}) =>
  request(app).post(`/api/queue/partner-switch${path}`).set('Authorization', `Bearer ${u.token}`).send(body);

/** P1..P4 on the table; waiting: P5+P6, P7+P8, P9+P10. */
async function setup(n = 10) {
  const p = await createPlayers(config, pNames(n));
  for (const u of p) await api.join(u).expect(201);
  return p;
}
const order = async (u: TestUser) => (await api.state(u)).upcoming.map((g: { players: Array<{ name: string }> }) => names(g.players).sort().join('+'));

describe('partner switch', () => {
  it('request → accept: new pair on the later turn, others unmoved', async () => {
    const p = await setup();
    await post(p[4]!, '', { userId: p[8]!.id }).expect(201);
    expect((await api.me(p[4]!)).partnerSwitch.sent).toMatchObject({ name: 'P9', newTurn: 3 });
    const inbox = (await api.me(p[8]!)).partnerSwitch.received;
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ name: 'P5', newTurn: 3 });
    expect(await order(p[4]!)).toEqual(['P5+P6', 'P7+P8', 'P10+P9']); // nothing changes before the yes

    await post(p[8]!, '/respond', { userId: p[4]!.id, accept: true }).expect(200);
    expect(await order(p[4]!)).toEqual(['P10+P6', 'P7+P8', 'P5+P9']);
    const me = await api.me(p[4]!);
    expect(me.partner.name).toBe('P9');
    expect(me.position).toBe(3);
    expect(me.partnerSwitch.sent).toBeNull();
    // Answering twice does nothing.
    await post(p[8]!, '/respond', { userId: p[4]!.id, accept: true }).expect(409);
  });

  it('decline keeps everything and blocks asking the same player again', async () => {
    const p = await setup();
    await post(p[4]!, '', { userId: p[6]!.id }).expect(201);
    await post(p[6]!, '/respond', { userId: p[4]!.id, accept: false }).expect(200);
    expect(await order(p[4]!)).toEqual(['P5+P6', 'P7+P8', 'P10+P9']);
    expect((await post(p[4]!, '', { userId: p[6]!.id }).expect(409)).body.error.code).toBe('SWITCH_DECLINED');
    await post(p[4]!, '', { userId: p[7]!.id }).expect(201);
  });

  it('cannot accept a request that was cancelled, expired, or never sent', async () => {
    const p = await setup();
    await post(p[4]!, '', { userId: p[6]!.id }).expect(201);
    await post(p[7]!, '/respond', { userId: p[4]!.id, accept: true }).expect(409); // asked P7, not P8
    await post(p[4]!, '/cancel').expect(200);
    await post(p[6]!, '/respond', { userId: p[4]!.id, accept: true }).expect(409);
    await post(p[4]!, '', { userId: p[6]!.id }).expect(201);
    await QueueEntryModel.updateOne({ userId: p[4]!.id }, { $set: { switchRequestAt: new Date(deps.now().getTime() - 4 * 60_000) } });
    expect((await api.me(p[6]!)).partnerSwitch.received).toHaveLength(0);
    await post(p[6]!, '/respond', { userId: p[4]!.id, accept: true }).expect(409);
  });

  it('refuses playing, own partner and self', async () => {
    const p = await setup(9);
    for (const target of [p[0]!, p[5]!]) await post(p[4]!, '', { userId: target.id }).expect(409);
    await post(p[4]!, '', { userId: p[4]!.id }).expect(400);
    await post(p[0]!, '', { userId: p[4]!.id }).expect(409);
    await request(app).post('/api/queue/partner-switch').send({ userId: p[4]!.id }).expect(401);
  });

  it('two accepts at the same moment never corrupt the pairs', async () => {
    const p = await setup();
    await post(p[4]!, '', { userId: p[6]!.id }).expect(201);
    await post(p[8]!, '', { userId: p[7]!.id }).expect(201);
    const res = await Promise.all([
      post(p[6]!, '/respond', { userId: p[4]!.id, accept: true }),
      post(p[7]!, '/respond', { userId: p[8]!.id, accept: true }),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]); // the second was for pairs that no longer exist
    const groups = (await api.state(p[4]!)).upcoming;
    expect(groups).toHaveLength(3);
    expect(groups.every((g: { complete: boolean }) => g.complete)).toBe(true);
  });
});

describe('switch with a partnerless player (the Pankaj case)', () => {
  const NAMES = ['Ashish', 'Utkarsh', 'Shivam', 'Mahen', 'Pankaj', 'Sandeep', 'Mayank', 'Gambhir', 'Deependra'] as const;
  type Who = Record<(typeof NAMES)[number], TestUser>;

  async function afterSwitch(asker: 'Sandeep' | 'Deependra' = 'Sandeep') {
    const list = await createPlayers(config, [...NAMES]);
    for (const u of list) await api.join(u).expect(201);
    const w = Object.fromEntries(list.map((u) => [u.name, u])) as Who;
    const [boss] = await createPlayers(config, ['Boss'], 'ADMIN');
    const other = asker === 'Sandeep' ? 'Deependra' : 'Sandeep';
    await post(w[asker], '', { userId: w[other].id }).expect(201);
    await post(w[other], '/respond', { userId: w[asker].id, accept: true }).expect(200);
    return { w, boss: boss! };
  }
  const finish = async (boss: TestUser, w: Who) => {
    const m = (await api.state(w.Ashish)).currentMatch;
    if (m.status === 'READY') await api.control(boss, `/matches/${m.id}/start`).expect(200);
    await api.control(boss, `/matches/${m.id}/declare-winner`, { winnerSide: 'A' }).expect(200);
    return (await api.state(w.Ashish)).currentMatch;
  };

  it.each(['Sandeep', 'Deependra'] as const)('%s asks: Pankaj keeps turn 1, the new pair is turn 3', async (asker) => {
    const { w } = await afterSwitch(asker);
    expect(await order(w.Pankaj)).toEqual(['Pankaj', 'Gambhir+Mayank', 'Deependra+Sandeep']);
    expect((await api.me(w.Pankaj)).partnerSwitch.seeking).toBe(true);
    for (const u of [w.Mayank, w.Gambhir]) expect((await api.me(u)).partnerSwitch.offer).toMatchObject({ name: 'Pankaj', turn: 1 });
    for (const u of [w.Sandeep, w.Deependra]) expect((await api.me(u)).partnerSwitch.offer).toBeNull();
    await post(w.Sandeep, '/offer', { userId: w.Pankaj.id, accept: true }).expect(409);
  });

  it('Mayank says yes: plays with Pankaj; Gambhir keeps turn 2 and is offered to those behind', async () => {
    const { w } = await afterSwitch();
    await post(w.Mayank, '/offer', { userId: w.Pankaj.id, accept: true }).expect(200);
    expect(await order(w.Pankaj)).toEqual(['Mayank+Pankaj', 'Gambhir', 'Deependra+Sandeep']);
    await post(w.Gambhir, '/offer', { userId: w.Pankaj.id, accept: true }).expect(409); // too late
    expect((await api.me(w.Sandeep)).partnerSwitch.offer).toMatchObject({ name: 'Gambhir', turn: 2 });
  });

  it('everyone says no: a random loser joins Pankaj and they play next', async () => {
    const { w, boss } = await afterSwitch();
    for (const u of [w.Mayank, w.Gambhir]) {
      await post(u, '/offer', { userId: w.Pankaj.id, accept: false }).expect(200);
      expect((await api.me(u)).partnerSwitch.offer).toBeNull();
    }
    const next = await finish(boss, w);
    expect(names(next.teamA).sort()).toEqual(['Ashish', 'Utkarsh']);
    const team = names(next.teamB);
    expect(team).toContain('Pankaj');
    const loser = team.find((n) => n !== 'Pankaj')!;
    expect(['Shivam', 'Mahen']).toContain(loser);
    const otherLoser = loser === 'Shivam' ? 'Mahen' : 'Shivam';
    expect(await order(w.Ashish)).toEqual(['Gambhir+Mayank', 'Deependra+Sandeep', otherLoser]);
  });

  it('losers are not re-queued: a random player of the last pair joins Pankaj', async () => {
    const { w, boss } = await afterSwitch();
    const current = (await api.admin(boss, 'get', '/settings').expect(200)).body;
    const qc = (current.settings ?? current).queueConfiguration;
    await api.admin(boss, 'patch', '/settings', { queueConfiguration: { ...qc, autoRequeueLosers: false } }).expect(200);
    const team = names((await finish(boss, w)).teamB);
    expect(team).toContain('Pankaj');
    const picked = team.find((n) => n !== 'Pankaj')!;
    expect(['Sandeep', 'Deependra']).toContain(picked);
    expect(await order(w.Ashish)).toEqual(['Gambhir+Mayank', picked === 'Sandeep' ? 'Deependra' : 'Sandeep']);
  });

  it('a new player who scans is paired with Pankaj at once', async () => {
    const { w } = await afterSwitch();
    const [x] = await createPlayers(config, ['Rahul']);
    await api.join(x!).expect(201);
    expect(await order(w.Pankaj)).toEqual(['Pankaj+Rahul', 'Gambhir+Mayank', 'Deependra+Sandeep']);
  });

  it('two people accept at the same moment: only one gets the place', async () => {
    const { w } = await afterSwitch();
    const res = await Promise.all([w.Mayank, w.Gambhir].map((u) => post(u, '/offer', { userId: w.Pankaj.id, accept: true })));
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});

describe('auto-picked players take turns (the Asif case)', () => {
  // Repeated because the first draw is random: both outcomes must follow the same rules.
  it.each([1, 2, 3, 4])('full story, run %i: the picked loser is not picked again next time', async () => {
    const list = await createPlayers(config, ['Utkarsh', 'Ashish', 'Asif', 'Shivam', 'Pankaj', 'Caram', 'Mayank', 'Sudhir', 'Deependra']);
    for (const u of list) await api.join(u).expect(201);
    const w = Object.fromEntries(list.map((u) => [u.name, u]));
    const [boss] = await createPlayers(config, ['Boss'], 'ADMIN');
    const table = async () => (await api.state(w.Utkarsh!)).currentMatch;
    const finish = async () => {
      const m = await table();
      if (m.status === 'READY') await api.control(boss!, `/matches/${m.id}/start`).expect(200);
      await api.control(boss!, `/matches/${m.id}/declare-winner`, { winnerSide: 'A' }).expect(200);
      return names((await table()).teamB).sort();
    };
    const swap = async (from: string, to: string) => {
      await post(w[from]!, '', { userId: w[to]!.id }).expect(201);
      await post(w[to]!, '/respond', { userId: w[from]!.id, accept: true }).expect(200);
    };

    await swap('Caram', 'Deependra');
    for (const n of ['Mayank', 'Sudhir']) await post(w[n]!, '/offer', { userId: w.Pankaj!.id, accept: false }).expect(200);

    // Match 1 ends: one loser is drawn for Pankaj ("picked" is Asif in the story).
    const second = await finish();
    const picked = second.find((n) => n !== 'Pankaj')!;
    const other = picked === 'Asif' ? 'Shivam' : 'Asif';
    expect(await order(w.Utkarsh!)).toEqual(['Mayank+Sudhir', 'Caram+Deependra', other]);

    // Match 2: Pankaj + picked lose too.
    expect(await finish()).toEqual(['Mayank', 'Sudhir']);
    expect(await order(w.Utkarsh!)).toEqual(['Caram+Deependra', ['Pankaj', other].sort().join('+'), picked]);

    // The picked player asks the other loser to play together.
    await swap(picked, other);
    expect(await order(w.Utkarsh!)).toEqual(['Caram+Deependra', 'Pankaj', 'Asif+Shivam']);

    // Match 3 ends: Caram + Deependra play, Pankaj gets one of Mayank / Sudhir for the next turn.
    expect(await finish()).toEqual(['Caram', 'Deependra']);
    const [pankajTeam, ...rest] = await order(w.Utkarsh!);
    const third = pankajTeam.split('+').find((n: string) => n !== 'Pankaj');
    expect(['Mayank', 'Sudhir']).toContain(third);
    expect(rest).toEqual(['Asif+Shivam', third === 'Mayank' ? 'Sudhir' : 'Mayank']);
  });

  it.each([1, 2, 3, 4])('someone already picked is skipped for the other loser, run %i', async () => {
    const list = await createPlayers(config, ['U1', 'A1', 'X1', 'Y1', 'L1', 'S1', 'M1', 'M2', 'D1']);
    for (const u of list) await api.join(u).expect(201);
    const w = Object.fromEntries(list.map((u) => [u.name, u]));
    // X was drawn earlier in this session.
    await GameSessionModel.updateOne({ status: 'OPEN' }, { $set: { autoPicked: [w.X1!.id] } });
    await post(w.S1!, '', { userId: w.D1!.id }).expect(201);
    await post(w.D1!, '/respond', { userId: w.S1!.id, accept: true }).expect(200);
    const [boss] = await createPlayers(config, ['Boss'], 'ADMIN');
    const m = (await api.state(w.U1!)).currentMatch;
    if (m.status === 'READY') await api.control(boss!, `/matches/${m.id}/start`).expect(200);
    await api.control(boss!, `/matches/${m.id}/declare-winner`, { winnerSide: 'A' }).expect(200);
    expect(names((await api.state(w.U1!)).currentMatch.teamB).sort()).toEqual(['L1', 'Y1']);
  });
});
