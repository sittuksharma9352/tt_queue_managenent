import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ActivityLogModel } from '../../src/models/ActivityLog.js';
import { UserModel } from '../../src/models/User.js';
import { SettingsModel } from '../../src/models/Settings.js';
import { migrateEmployeeIdIndex } from '../../src/config/db.js';
import { makeApp, useTestDatabase, validPlayer } from '../support/testApp.js';

useTestDatabase();
const { app } = makeApp();

function refreshCookie(res: request.Response): string {
  const cookies = res.headers['set-cookie'] as unknown as string[] | undefined;
  const c = cookies?.find((x) => x.startsWith('tt_refresh='));
  if (!c) throw new Error('refresh cookie missing');
  return c.split(';')[0]!;
}

describe('POST /api/auth/register', () => {
  it('creates a PLAYER, hashes the password, returns access token + httpOnly refresh cookie', async () => {
    const res = await request(app).post('/api/auth/register').send(validPlayer(1)).expect(201);

    expect(res.body.user).toMatchObject({ name: 'Player 1', employeeId: null, email: 'player1@company.com', role: 'PLAYER' });
    expect(res.body.user.password).toBeUndefined();
    expect(typeof res.body.accessToken).toBe('string');
    expect(res.body.refreshToken).toBeUndefined();

    const setCookie = (res.headers['set-cookie'] as unknown as string[]).join(';');
    expect(setCookie).toMatch(/tt_refresh=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Path=\/api\/auth/);

    const stored = await UserModel.findOne({ email: 'player1@company.com' }).select('+password').lean();
    expect(stored!.password).not.toBe('secret123');
    expect(stored!.password).toMatch(/^\$2[aby]\$/);
    expect(await ActivityLogModel.countDocuments({ action: 'USER_REGISTERED' })).toBe(1);
  });

  it('ignores a client-supplied role (cannot self-register as admin)', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...validPlayer(1), role: 'ADMIN' }).expect(201);
    expect(res.body.user.role).toBe('PLAYER');
  });

  it('rejects a duplicate email (case-insensitive)', async () => {
    await request(app).post('/api/auth/register').send(validPlayer(1)).expect(201);
    const dupEmail = await request(app)
      .post('/api/auth/register')
      .send({ ...validPlayer(2), email: 'PLAYER1@company.com' })
      .expect(409);
    expect(dupEmail.body.error.message).toMatch(/Email/);
  });

  it('does not ask for an employee ID: many accounts without one, a sent one is ignored', async () => {
    for (const n of [1, 2, 3]) await request(app).post('/api/auth/register').send(validPlayer(n)).expect(201);
    const res = await request(app).post('/api/auth/register').send({ ...validPlayer(4), employeeId: 'E-99' }).expect(201);
    expect(res.body.user.employeeId).toBeNull();
    expect(await UserModel.countDocuments({ employeeId: { $exists: false } })).toBe(4);
  });

  it('migrates the old "unique for everyone" employee ID index to unique-when-set', async () => {
    const col = UserModel.collection;
    await col.dropIndex('employeeId_unique_if_set');
    await col.createIndex({ employeeId: 1 }, { unique: true, name: 'employeeId_1' }); // legacy index
    await UserModel.create({ name: 'Old Timer', employeeId: 'E-1', email: 'old@company.com', password: 'x' });

    await migrateEmployeeIdIndex();
    await UserModel.createIndexes();
    const names = (await col.indexes()).map((i) => i.name);
    expect(names).toContain('employeeId_unique_if_set');
    expect(names).not.toContain('employeeId_1');

    // Existing IDs stay unique; accounts without an ID are no longer limited to one.
    await expect(UserModel.create({ name: 'Copy', employeeId: 'E-1', email: 'copy@company.com', password: 'x' })).rejects.toThrow(/duplicate key/);
    await request(app).post('/api/auth/register').send(validPlayer(1)).expect(201);
    await request(app).post('/api/auth/register').send(validPlayer(2)).expect(201);
    await migrateEmployeeIdIndex(); // running it again is a no-op
  });

  it('two simultaneous registrations with the same email → exactly one succeeds', async () => {
    const results = await Promise.all(
      [2, 3, 4].map((n) => request(app).post('/api/auth/register').send({ ...validPlayer(n), email: 'same@company.com' })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect(await UserModel.countDocuments({ email: 'same@company.com' })).toBe(1);
  });

  it('validates input', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'A', email: 'nope', password: 'short' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'password']));
  });

  it('enforces the allowed company email domains setting', async () => {
    await SettingsModel.updateOne({ key: 'global' }, { $set: { 'queueConfiguration.allowedEmailDomains': ['company.com'] } });
    await request(app).post('/api/auth/register').send({ ...validPlayer(1), email: 'x@gmail.com' }).expect(400);
    await request(app).post('/api/auth/register').send(validPlayer(1)).expect(201);
  });
});

describe('phone number sign-up', () => {
  it('registers with only a phone, with only an email, and never with neither', async () => {
    const a = await request(app).post('/api/auth/register').send({ name: 'Phone One', phone: '+91 98765-43210', password: 'secret123' }).expect(201);
    expect(a.body.user).toMatchObject({ email: null, phone: '9876543210' });
    await request(app).post('/api/auth/register').send({ name: 'Phone Two', phone: '09876543211', email: '', password: 'secret123' }).expect(201);
    await request(app).post('/api/auth/register').send({ name: 'Mail Only', email: 'mail@company.com', phone: '', password: 'secret123' }).expect(201);
    const none = await request(app).post('/api/auth/register').send({ name: 'Nobody', password: 'secret123' }).expect(400);
    expect(JSON.stringify(none.body)).toMatch(/email or a phone/);
    await request(app).post('/api/auth/register').send({ name: 'Bad', phone: '12345', password: 'secret123' }).expect(400);
  });

  it('rejects a duplicate phone written differently', async () => {
    await request(app).post('/api/auth/register').send({ name: 'Phone One', phone: '9876543210', password: 'secret123' }).expect(201);
    await request(app).post('/api/auth/register').send({ name: 'Copy', phone: '+919876543210', password: 'secret123' }).expect(409);
  });

  it('logs in with the phone in any format, or with the email', async () => {
    await request(app).post('/api/auth/register').send({ name: 'Both', phone: '9876543210', email: 'both@company.com', password: 'secret123' }).expect(201);
    for (const identifier of ['9876543210', '+91 98765 43210', '09876543210', 'both@company.com']) {
      const res = await request(app).post('/api/auth/login').send({ identifier, password: 'secret123' }).expect(200);
      expect(res.body.user.name).toBe('Both');
    }
    await request(app).post('/api/auth/login').send({ identifier: '9876543210', password: 'wrong1234' }).expect(401);
  });

  it('still requires a company email when the admin restricts domains', async () => {
    await SettingsModel.updateOne({}, { $set: { 'queueConfiguration.allowedEmailDomains': ['company.com'] } }, { upsert: true });
    await request(app).post('/api/auth/register').send({ name: 'Phone One', phone: '9876543210', password: 'secret123' }).expect(400);
  });

  it('replaces the old all-documents email index', async () => {
    await UserModel.collection.dropIndex('email_unique_if_set');
    await UserModel.collection.createIndex({ email: 1 }, { unique: true });
    await migrateEmployeeIdIndex();
    await UserModel.createIndexes();
    const names = (await UserModel.collection.indexes()).map((i) => i.name);
    expect(names).not.toContain('email_1');
    expect(names).toContain('email_unique_if_set');
  });
});

describe('POST /api/auth/login', () => {
  it('logs in with email; older accounts can still use their employee ID', async () => {
    await request(app).post('/api/auth/register').send(validPlayer(1));
    await request(app).post('/api/auth/login').send({ identifier: 'Player1@Company.com', password: 'secret123' }).expect(200);
    await UserModel.updateOne({ email: 'player1@company.com' }, { employeeId: 'EMP-1' });
    const res = await request(app).post('/api/auth/login').send({ identifier: 'emp-1', password: 'secret123' }).expect(200);
    expect(res.body.user.employeeId).toBe('EMP-1');
  });

  it('returns the same error for wrong password and unknown user', async () => {
    await request(app).post('/api/auth/register').send(validPlayer(1));
    const wrong = await request(app).post('/api/auth/login').send({ identifier: 'player1@company.com', password: 'nope1234' }).expect(401);
    const unknown = await request(app).post('/api/auth/login').send({ identifier: 'ghost', password: 'nope1234' }).expect(401);
    expect(wrong.body.error).toEqual(unknown.body.error);
  });

  it('blocks suspended accounts', async () => {
    await request(app).post('/api/auth/register').send(validPlayer(1));
    await UserModel.updateOne({ email: 'player1@company.com' }, { accountStatus: 'SUSPENDED' });
    await request(app).post('/api/auth/login').send({ identifier: 'player1@company.com', password: 'secret123' }).expect(403);
  });
});

describe('protected routes and roles', () => {
  it('GET /me requires a valid token', async () => {
    await request(app).get('/api/auth/me').expect(401);
    await request(app).get('/api/auth/me').set('Authorization', 'Bearer garbage').expect(401);
    const reg = await request(app).post('/api/auth/register').send(validPlayer(1));
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${reg.body.accessToken}`).expect(200);
    expect(me.body.user.email).toBe('player1@company.com');
  });

  it('rejects tokens signed with another secret', async () => {
    const reg = await request(app).post('/api/auth/register').send(validPlayer(1));
    const other = makeApp({
      jwt: { accessSecret: 'x'.repeat(40), refreshSecret: 'y'.repeat(40), accessTtl: '15m', refreshTtlDays: 7 },
    });
    await request(other.app).get('/api/auth/me').set('Authorization', `Bearer ${reg.body.accessToken}`).expect(401);
  });

  it('admin route: player gets 403, admin gets 200; role is read from DB, not the token', async () => {
    const reg = await request(app).post('/api/auth/register').send(validPlayer(1));
    const auth = { Authorization: `Bearer ${reg.body.accessToken}` };
    await request(app).get('/api/admin/ping').set(auth).expect(403);

    await UserModel.updateOne({ email: 'player1@company.com' }, { role: 'ADMIN' });
    await request(app).get('/api/admin/ping').set(auth).expect(200);
  });

  it('suspending a user locks out an already-issued access token', async () => {
    const reg = await request(app).post('/api/auth/register').send(validPlayer(1));
    await UserModel.updateOne({ email: 'player1@company.com' }, { accountStatus: 'SUSPENDED' });
    await request(app).get('/api/auth/me').set('Authorization', `Bearer ${reg.body.accessToken}`).expect(403);
  });
});

describe('refresh and logout', () => {
  it('refresh cookie issues a new access token', async () => {
    const reg = await request(app).post('/api/auth/register').send(validPlayer(1));
    const res = await request(app).post('/api/auth/refresh').set('Cookie', refreshCookie(reg)).expect(200);
    expect(typeof res.body.accessToken).toBe('string');
    expect(res.body.user.email).toBe('player1@company.com');
  });

  it('refresh without cookie → 401', async () => {
    await request(app).post('/api/auth/refresh').expect(401);
  });

  it('logout-all revokes existing refresh tokens', async () => {
    const reg = await request(app).post('/api/auth/register').send(validPlayer(1));
    const cookie = refreshCookie(reg);
    await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${reg.body.accessToken}`).expect(204);
    await request(app).post('/api/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('logout clears the cookie', async () => {
    const res = await request(app).post('/api/auth/logout').expect(204);
    expect((res.headers['set-cookie'] as unknown as string[]).join(';')).toMatch(/tt_refresh=;/);
  });
});

describe('security basics', () => {
  it('sets secure headers and hides x-powered-by', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('rate-limits repeated login attempts', async () => {
    const limited = makeApp({ rateLimit: { enabled: true, authWindowMs: 60_000, authMax: 3 } }).app;
    for (let i = 0; i < 3; i++) {
      await request(limited).post('/api/auth/login').send({ identifier: 'ghost', password: 'x' }).expect(401);
    }
    const res = await request(limited).post('/api/auth/login').send({ identifier: 'ghost', password: 'x' }).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });

  it('malformed JSON → 400, unknown route → 404', async () => {
    await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{bad').expect(400);
    await request(app).get('/api/nope').expect(404);
  });
});
