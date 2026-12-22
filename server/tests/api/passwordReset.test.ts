import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { UserModel } from '../../src/models/User.js';
import { createPlayers } from '../support/fixtures.js';
import { makeApp, useTestDatabase } from '../support/testApp.js';

useTestDatabase();
const { app, config } = makeApp();

async function setup() {
  const reg = await request(app).post('/api/auth/register').send({ name: 'Forgetful', phone: '9876543210', password: 'oldpass123' }).expect(201);
  const [admin] = await createPlayers(config, ['Boss'], 'ADMIN');
  return { userId: reg.body.user.id as string, admin: admin!, player: reg.body.accessToken as string };
}
const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

describe('forgot password (admin reset link)', () => {
  it('admin makes a one-time link; the player sets a new password and is logged in', async () => {
    const { userId, admin } = await setup();
    const link = await request(app).post(`/api/admin/players/${userId}/reset-link`).set('Authorization', `Bearer ${admin.token}`).expect(200);
    expect(link.body.url).toMatch(/\/reset-password\?token=/);
    expect(link.body.name).toBe('Forgetful');

    const stored = await UserModel.findById(userId).select('+resetTokenHash').lean();
    expect(stored?.resetTokenHash).toBeTruthy();
    expect(stored?.resetTokenHash).not.toBe(tokenOf(link.body.url)); // only the hash is stored

    const res = await request(app).post('/api/auth/reset-password').send({ token: tokenOf(link.body.url), password: 'newpass123' }).expect(200);
    expect(res.body.user.name).toBe('Forgetful');
    expect(res.body.accessToken).toBeTruthy();

    await request(app).post('/api/auth/login').send({ identifier: '9876543210', password: 'oldpass123' }).expect(401);
    await request(app).post('/api/auth/login').send({ identifier: '9876543210', password: 'newpass123' }).expect(200);
    // The link works only once.
    await request(app).post('/api/auth/reset-password').send({ token: tokenOf(link.body.url), password: 'another123' }).expect(400);
  });

  it('an expired link, a wrong token or a weak password are rejected', async () => {
    const { userId, admin } = await setup();
    const link = await request(app).post(`/api/admin/players/${userId}/reset-link`).set('Authorization', `Bearer ${admin.token}`).expect(200);
    const token = tokenOf(link.body.url);
    await request(app).post('/api/auth/reset-password').send({ token, password: 'short' }).expect(400);
    await request(app).post('/api/auth/reset-password').send({ token: 'x'.repeat(43), password: 'newpass123' }).expect(400);
    await UserModel.updateOne({ _id: userId }, { $set: { resetTokenExpiresAt: new Date(Date.now() - 1000) } });
    const expired = await request(app).post('/api/auth/reset-password').send({ token, password: 'newpass123' }).expect(400);
    expect(expired.body.error.code).toBe('RESET_LINK_INVALID');
  });

  it('only admins can create a link; a new link replaces the old one', async () => {
    const { userId, admin, player } = await setup();
    await request(app).post(`/api/admin/players/${userId}/reset-link`).set('Authorization', `Bearer ${player}`).expect(403);
    await request(app).post(`/api/admin/players/${userId}/reset-link`).expect(401);
    const first = await request(app).post(`/api/admin/players/${userId}/reset-link`).set('Authorization', `Bearer ${admin.token}`).expect(200);
    await request(app).post(`/api/admin/players/${userId}/reset-link`).set('Authorization', `Bearer ${admin.token}`).expect(200);
    await request(app).post('/api/auth/reset-password').send({ token: tokenOf(first.body.url), password: 'newpass123' }).expect(400);
  });

  it('never leaks the reset fields in player data', async () => {
    const { userId, admin } = await setup();
    await request(app).post(`/api/admin/players/${userId}/reset-link`).set('Authorization', `Bearer ${admin.token}`).expect(200);
    const list = await request(app).get('/api/admin/players').set('Authorization', `Bearer ${admin.token}`).expect(200);
    expect(JSON.stringify(list.body)).not.toMatch(/resetToken/);
  });
});
