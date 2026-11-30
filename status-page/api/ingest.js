// Receives each check run's results from the GitHub workflow.
import { verifyGitHubToken } from '../lib/oidc.js';
import { applyRun, cleanRun } from '../lib/history.js';
import { load, save } from '../lib/store.js';
import { json } from '../lib/http.js';

const MAX_BODY = 512 * 1024;

export async function POST(request) {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  try {
    await verifyGitHubToken(token);
  } catch (err) {
    return json({ error: `Not allowed: ${err.message}` }, 401);
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: 'Too large' }, 413);
  let run;
  try {
    run = cleanRun(JSON.parse(raw));
  } catch {
    run = null;
  }
  if (!run) return json({ error: 'Unexpected data' }, 400);

  const { data, applied } = applyRun(await load(), run);
  if (applied) await save(data);
  return json({ ok: true, applied, sites: run.sites.length });
}
