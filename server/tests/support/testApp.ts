import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, inject } from 'vitest';
import type { AppConfig } from '../../src/config/appConfig.js';
import { connectDatabase } from '../../src/config/db.js';
import { SettingsModel } from '../../src/models/Settings.js';
import { createApp } from '../../src/app.js';
import { createEngineDeps, type EngineDeps } from '../../src/services/engine/context.js';
import { EventBus, type AppEvent } from '../../src/realtime/events.js';

export function buildTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    isProduction: false,
    clientOrigins: ['http://localhost:5173'],
    jwt: {
      accessSecret: 'test-access-secret-that-is-long-enough-1234567890',
      refreshSecret: 'test-refresh-secret-that-is-long-enough-0987654321',
      accessTtl: '15m',
      refreshTtlDays: 7,
    },
    bcryptRounds: 4, // fast hashing in tests only
    qrSecret: 'test-qr-secret-that-is-long-enough-abcdefghijkl',
    tableId: 'main',
    trustProxy: 1,
    clientDir: null,
    cookie: { secure: false, sameSite: 'strict' },
    rateLimit: { enabled: false, authWindowMs: 60_000, authMax: 1000 },
    ...overrides,
  };
}

/** Connects this test file to its own fresh database and wipes it between tests. */
export function useTestDatabase(): void {
  beforeAll(async () => {
    await connectDatabase(inject('mongoUri'), `tt_test_${randomUUID().slice(0, 8)}`);
  });
  // Most engine tests walk through the check-in step, so auto-start is off unless a test turns it on.
  beforeEach(async () => {
    await SettingsModel.updateOne({ key: 'global' }, { $set: { 'queueConfiguration.autoStartMatches': false } }, { upsert: true });
  });
  afterEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
}

/** A controllable clock so tests can jump past check-in deadlines etc. */
export class TestClock {
  current = new Date('2026-12-17T05:00:00.000Z'); // 10:30 IST, well before the daily reset
  now = () => new Date(this.current);
  advance(seconds: number) {
    this.current = new Date(this.current.getTime() + seconds * 1000);
  }
}

export function makeApp(overrides: Partial<AppConfig> = {}, clock = new TestClock()) {
  const config = buildTestConfig(overrides);
  const events: AppEvent[] = [];
  const bus = new EventBus();
  bus.subscribe((e) => events.push(e));
  const deps: EngineDeps = createEngineDeps({ qrSecret: config.qrSecret, tableId: config.tableId, now: clock.now, events: bus });
  return { app: createApp(config, deps), config, deps, clock, events };
}

export const validPlayer = (n = 1) => ({
  name: `Player ${n}`,
  email: `player${n}@company.com`,
  password: 'secret123',
});
