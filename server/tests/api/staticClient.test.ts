import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { makeApp } from '../support/testApp.js';

// A fake built client: index.html + one hashed asset.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-client-'));
fs.mkdirSync(path.join(dir, 'assets'));
fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>TT Arena</title><div id="root"></div>');
fs.writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
fs.writeFileSync(path.join(dir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('single-origin deployment (SERVE_CLIENT_DIR)', () => {
  const { app } = makeApp({ clientDir: dir });

  it('serves index.html for the root and for client-side routes', async () => {
    for (const route of ['/', '/queue', '/admin/settings', '/display?key=x']) {
      const res = await request(app).get(route).set('Accept', 'text/html').expect(200);
      expect(res.text).toContain('<div id="root">');
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });

  it('caches hashed assets for a year and other files not at all', async () => {
    const asset = await request(app).get('/assets/index-abc123.js').expect(200);
    expect(asset.headers['cache-control']).toContain('immutable');
    const icon = await request(app).get('/favicon.svg').expect(200);
    expect(icon.headers['cache-control']).toBe('no-cache');
  });

  it('keeps API 404s as JSON and never serves the SPA for /api', async () => {
    const res = await request(app).get('/api/nope').set('Accept', 'text/html').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('sends security headers: CSP allowing data: QR images, camera only for self', async () => {
    const res = await request(app).get('/').set('Accept', 'text/html');
    expect(res.headers['content-security-policy']).toContain("img-src 'self' data:");
    expect(res.headers['permissions-policy']).toContain('camera=(self)');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('refuses to start when the folder has no index.html', () => {
    expect(() => makeApp({ clientDir: path.join(dir, 'missing') })).toThrow(/index\.html/);
  });
});
