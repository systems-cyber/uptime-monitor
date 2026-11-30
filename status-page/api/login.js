import { checkPassword, passwordConfigured, sessionCookie } from '../lib/session.js';
import { json, sleep } from '../lib/http.js';

export async function POST(request) {
  if (!passwordConfigured()) {
    return json({ error: 'The password has not been set up yet. Add DASHBOARD_PASSWORD in Vercel, then redeploy.' }, 503);
  }
  let password;
  try {
    ({ password } = await request.json());
  } catch {
    password = null;
  }
  if (!checkPassword(password)) {
    await sleep(1200); // slows down guessing
    return json({ error: 'Wrong password.' }, 401);
  }
  return new Response(null, { status: 204, headers: { 'set-cookie': sessionCookie(), 'cache-control': 'no-store' } });
}
