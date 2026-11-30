// What the dashboard shows. Requires signing in.
import { buildView } from '../lib/history.js';
import { isSignedIn, passwordConfigured } from '../lib/session.js';
import { load } from '../lib/store.js';
import { json } from '../lib/http.js';

export async function GET(request) {
  if (!isSignedIn(request)) return json({ error: 'Sign in required', passwordConfigured: passwordConfigured() }, 401);
  return json(buildView(await load()));
}
