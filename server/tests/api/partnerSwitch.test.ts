import request from 'supertest';
import { describe, expect, it } from 'vitest';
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

  it('refuses playing, partnerless, own partner and self', async () => {
    const p = await setup(9); // P9 waits alone
    for (const target of [p[0]!, p[8]!, p[5]!]) await post(p[4]!, '', { userId: target.id }).expect(409);
    await post(p[4]!, '', { userId: p[4]!.id }).expect(400);
    await post(p[0]!, '', { userId: p[4]!.id }).expect(409);
    await post(p[8]!, '', { userId: p[4]!.id }).expect(409);
    expect((await api.me(p[8]!)).partnerSwitch).toBeNull();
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
