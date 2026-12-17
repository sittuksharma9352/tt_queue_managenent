import { createHmac, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import type { QrMode } from '../models/Settings.js';

/**
 * QR tokens are HMAC-signed, so they cannot be forged.
 * - Rotating: `r.<window>.<sig>`, valid for the current and previous time window. Shown on the
 *   public display (proves the scanner is physically near the table).
 * - Static:   `s.<version>.<sig>`, printed once; admins can invalidate all copies by bumping
 *   the version.
 */

function sign(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url').slice(0, 32);
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function currentWindow(now: Date, rotationSeconds: number): number {
  return Math.floor(now.getTime() / 1000 / rotationSeconds);
}

export function createRotatingToken(secret: string, tableId: string, now: Date, rotationSeconds: number) {
  const window = currentWindow(now, rotationSeconds);
  return {
    token: `r.${window}.${sign(secret, `rot:${tableId}:${window}`)}`,
    expiresAt: new Date((window + 1) * rotationSeconds * 1000),
  };
}

export function createStaticToken(secret: string, tableId: string, version: number): string {
  return `s.${version}.${sign(secret, `static:${tableId}:${version}`)}`;
}

export interface QrVerifyOptions {
  secret: string;
  tableId: string;
  mode: QrMode;
  now: Date;
  rotationSeconds: number;
  staticVersion: number;
}

export type QrVerifyResult = { ok: true; kind: 'ROTATING' | 'STATIC' } | { ok: false; reason: 'MALFORMED' | 'EXPIRED' | 'INVALID' | 'MODE_DISABLED' };

export function verifyQrToken(token: string, o: QrVerifyOptions): QrVerifyResult {
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'MALFORMED' };
  const [kind, numStr, sig] = parts as [string, string, string];
  const num = Number(numStr);
  if (!Number.isSafeInteger(num) || num < 0) return { ok: false, reason: 'MALFORMED' };

  if (kind === 'r') {
    if (o.mode === 'STATIC') return { ok: false, reason: 'MODE_DISABLED' };
    if (!safeEqual(sig, sign(o.secret, `rot:${o.tableId}:${num}`))) return { ok: false, reason: 'INVALID' };
    const current = currentWindow(o.now, o.rotationSeconds);
    // Accept the previous window too, so a scan right at the rollover still works.
    if (num !== current && num !== current - 1) return { ok: false, reason: 'EXPIRED' };
    return { ok: true, kind: 'ROTATING' };
  }
  if (kind === 's') {
    if (o.mode === 'ROTATING') return { ok: false, reason: 'MODE_DISABLED' };
    if (!safeEqual(sig, sign(o.secret, `static:${o.tableId}:${num}`))) return { ok: false, reason: 'INVALID' };
    if (num !== o.staticVersion) return { ok: false, reason: 'EXPIRED' };
    return { ok: true, kind: 'STATIC' };
  }
  return { ok: false, reason: 'MALFORMED' };
}

export function buildScanUrl(scanBaseUrl: string, token: string): string {
  const url = new URL(scanBaseUrl);
  url.searchParams.set('t', token);
  return url.toString();
}

export async function qrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, { errorCorrectionLevel: 'M', margin: 2, width: 512, color: { dark: '#14532d', light: '#ffffff' } });
}
