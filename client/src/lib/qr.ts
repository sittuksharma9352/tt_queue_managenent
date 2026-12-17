/**
 * Pulls the TT Arena join token out of whatever a QR code contains: either the scan URL
 * (https://…/scan?t=<token>) or the bare token. Returns null for anything else.
 * The app never navigates to a scanned URL – it only takes the token and sends it to its own API,
 * where the signature and expiry are verified.
 */
const TOKEN_RE = /^[rs]\.\d{1,12}\.[A-Za-z0-9_-]{16,64}$/;

export function extractQrToken(raw: string): string | null {
  const text = raw.trim();
  if (TOKEN_RE.test(text)) return text;
  try {
    const url = new URL(text);
    const t = url.searchParams.get('t');
    if (url.pathname.replace(/\/$/, '').endsWith('/scan') && t && TOKEN_RE.test(t)) return t;
  } catch {
    /* not a URL */
  }
  return null;
}
