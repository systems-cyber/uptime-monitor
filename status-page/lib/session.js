// Password login with a signed cookie that lasts 30 days. The password is the
// DASHBOARD_PASSWORD environment variable; changing it signs everyone out.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE = 'uptime_session';
const MAX_AGE_S = 30 * 24 * 60 * 60;

const sha256 = (value) => createHash('sha256').update(value).digest();

function signingKey() {
  const password = process.env.DASHBOARD_PASSWORD;
  if (!password) return null;
  return sha256(`uptime-status-session|${password}|${process.env.BLOB_READ_WRITE_TOKEN ?? ''}`);
}

const sign = (key, value) => createHmac('sha256', key).update(value).digest('base64url');

export const passwordConfigured = () => Boolean(process.env.DASHBOARD_PASSWORD);

export function checkPassword(input) {
  const password = process.env.DASHBOARD_PASSWORD;
  if (!password || typeof input !== 'string' || !input) return false;
  return timingSafeEqual(sha256(input), sha256(password));
}

export function sessionCookie() {
  const expires = String(Date.now() + MAX_AGE_S * 1000);
  return `${COOKIE}=${expires}.${sign(signingKey(), expires)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${MAX_AGE_S}`;
}

export const clearedCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export function isSignedIn(request) {
  const key = signingKey();
  if (!key) return false;
  const match = (request.headers.get('cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([\\w-]+)`));
  if (!match) return false;
  const [, expires, signature] = match;
  if (Number(expires) < Date.now()) return false;
  const expected = sign(key, expires);
  return signature.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
