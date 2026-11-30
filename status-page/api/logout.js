import { clearedCookie } from '../lib/session.js';

export function POST() {
  return new Response(null, { status: 204, headers: { 'set-cookie': clearedCookie(), 'cache-control': 'no-store' } });
}
