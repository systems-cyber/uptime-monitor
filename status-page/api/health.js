// Public and safe to share: when the last check arrived and how many sites it covered.
// No site names. Useful for confirming the monitor is still running.
import { load } from '../lib/store.js';
import { json } from '../lib/http.js';

export async function GET() {
  const data = await load();
  const at = data?.lastRun?.at ?? null;
  return json({
    ok: true,
    lastCheck: at,
    minutesSinceLastCheck: at ? Math.round((Date.now() - Date.parse(at)) / 60000) : null,
    sites: data ? Object.keys(data.sites).length : 0,
  });
}
