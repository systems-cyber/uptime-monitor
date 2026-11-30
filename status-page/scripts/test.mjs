// Local end-to-end tests: starts the dev server and checks sign-in, who may send results,
// and how downtime and uptime are worked out. Run: node scripts/test.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSigner, serverEnv } from './test-kit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(path.join(tmpdir(), 'uptime-status-test-'));
const PORT = 3917;
const BASE = `http://localhost:${PORT}`;
const PASSWORD = 'local-test-only'; // test value for this local server
const token = makeSigner(`${dir}/jwks.json`);
const server = spawn(process.execPath, ['scripts/dev-server.mjs'], {
  cwd: root,
  env: { ...process.env, ...serverEnv(PORT, dir), DASHBOARD_PASSWORD: PASSWORD },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((resolve) => server.stdout.once('data', resolve));

let failures = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const post = (p, body, headers = {}) =>
  fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

const T0 = Date.now() - 2 * 60 * 60 * 1000; // two hours ago
const iso = (minutes) => new Date(T0 + minutes * 60000).toISOString();
const site = (id, status, extra = {}) => ({
  id, name: `${id}.example`, url: `https://${id}.example`, status,
  checks: { github: 'HTTP 200 in 300 ms', australia: 'HTTP 200 in 90 ms (Brisbane, Test ISP)', dns: 'OK' },
  usMs: 300, auMs: 90, auWhere: 'Brisbane, Test ISP', certDays: 60, ...extra,
});
const run = (minutes, sites) => ({ checkedAt: iso(minutes), runUrl: 'https://github.com/x/y/actions/runs/1', sites });

try {
  // Sign-in
  check('status needs sign-in', (await fetch(`${BASE}/api/status`)).status === 401);
  check('wrong password refused', (await post('/api/login', { password: 'nope' })).status === 401);
  const login = await post('/api/login', { password: PASSWORD });
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  check('right password signs in', login.status === 204 && Boolean(cookie));
  check('cookie is HttpOnly and Secure', /HttpOnly/.test(login.headers.get('set-cookie')) && /Secure/.test(login.headers.get('set-cookie')));
  const view = async () => (await fetch(`${BASE}/api/status`, { headers: { cookie } })).json();
  check('empty state before any check', (await view()).empty === true);
  check('forged cookie refused', (await fetch(`${BASE}/api/status`, { headers: { cookie: 'uptime_session=9999999999999.forged' } })).status === 401);

  // Who may send results
  const body = run(0, [site('alpha', 'up'), site('bravo', 'up')]);
  const ingest = (t, b = body) => post('/api/ingest', b, t ? { authorization: `Bearer ${t}` } : {});
  check('results without a token refused', (await ingest(null)).status === 401);
  check('token from another repo refused', (await ingest(token({ repository: 'someone/else' }))).status === 401);
  check('token from another branch refused', (await ingest(token({ ref: 'refs/heads/feature' }))).status === 401);
  check('token from another workflow refused', (await ingest(token({ workflow_ref: 'systems-cyber/uptime-monitor/.github/workflows/other.yml@refs/heads/main' }))).status === 401);
  check('expired token refused', (await ingest(token({ exp: Math.floor(Date.now() / 1000) - 3600 }))).status === 401);
  check('token for another audience refused', (await ingest(token({ aud: 'something-else' }))).status === 401);
  const good = token();
  const tampered = `${good.slice(0, good.lastIndexOf('.'))}.${'A'.repeat(20)}`;
  check('tampered signature refused', (await ingest(tampered)).status === 401);
  check('bad data refused', (await ingest(token(), { checkedAt: 'x', sites: [] })).status === 400);
  const first = await ingest(token());
  check('valid results accepted', first.status === 200, `HTTP ${first.status}`);
  check('repeat of the same run ignored', (await (await ingest(token())).json()).applied === false);

  // A downtime: bravo starts failing at +5, is confirmed down at +20, recovers at +40.
  const runs = [
    [5, 'failing'], [10, 'failing'], [15, 'failing'], [20, 'down'], [25, 'down'], [30, 'down'], [35, 'down'], [40, 'up'],
  ];
  for (const [m, status] of runs) {
    const extra = status === 'up' ? {} : { failingSince: iso(5), problem: 'HTTP 500', detail: '<script>alert(1)</script>' };
    await ingest(token(), run(m, [site('alpha', 'up'), site('bravo', status, extra)]));
  }
  let v = await view();
  const bravo = v.sites.find((s) => s.id === 'bravo');
  check('one downtime recorded', v.incidents.length === 1);
  check('downtime dated from first failure', v.incidents[0]?.start === iso(5));
  check('downtime ended at recovery', v.incidents[0]?.end === iso(40));
  check('downtime length is 35 min', v.incidents[0]?.minutes === 35, `${v.incidents[0]?.minutes} min`);
  check('last downtime shown for the site', bravo.lastDown?.minutes === 35);
  check('uptime below 100% for the site', bravo.uptime.day < 100 && bravo.uptime.day > 50, bravo.uptime.day?.toFixed(2));
  check('other site still 100%', v.sites.find((s) => s.id === 'alpha').uptime.day === 100);
  check('failed checks before a downtime count as part of it, not as brief issues', bravo.issues24h === 0);
  // Each half-hour block shows the worst state in it, so the issue checks here sit under the red block.
  check('24-hour bar shows the downtime', bravo.blocks.includes(2) && bravo.blocks.filter((b) => b !== null).length >= 1);

  // A 10-minute blip on alpha: shown as brief issues, never as downtime.
  await ingest(token(), run(41, [site('alpha', 'failing', { failingSince: iso(41), problem: 'HTTP 502' }), site('bravo', 'up')]));
  await ingest(token(), run(43, [site('alpha', 'failing', { failingSince: iso(41), problem: 'HTTP 502' }), site('bravo', 'up')]));
  await ingest(token(), run(44, [site('alpha', 'up'), site('bravo', 'up')]));
  v = await view();
  const alpha = v.sites.find((s) => s.id === 'alpha');
  check('a short blip counts as brief issues', alpha.issues24h === 2);
  check('a short blip is not downtime', alpha.uptime.day === 100 && !alpha.lastDown && v.incidents.length === 1);

  // Currently down site sorts first; detail text kept as plain text for the page to escape.
  await ingest(token(), run(45, [site('alpha', 'up'), site('bravo', 'down', { failingSince: iso(45), problem: 'HTTP 503', detail: '<b>x</b>' })]));
  v = await view();
  check('down site listed first', v.sites[0].id === 'bravo' && v.counts.down === 1);
  check('ongoing downtime shown', v.incidents[0].end === null);
  check('detail stored as text', v.sites[0].detail === '<b>x</b>');

  // A site removed from the list disappears and its open downtime is closed.
  await ingest(token(), run(50, [site('alpha', 'up')]));
  v = await view();
  check('removed site dropped', v.sites.length === 1 && v.counts.total === 1);
  check('its open downtime closed', v.incidents.every((i) => i.end));

  // Public health check shows no names.
  const health = await (await fetch(`${BASE}/api/health`)).json();
  check('health shows last check and count', health.lastCheck === iso(50) && health.sites === 1);
  check('health shows no site names', !JSON.stringify(health).includes('example'));
  check('stored data has no session secrets', !readFileSync(`${dir}/data.json`, 'utf8').includes(PASSWORD));

  // Sign out
  const out = await post('/api/logout', {});
  check('sign out clears the cookie', /Max-Age=0/.test(out.headers.get('set-cookie') ?? ''));
} finally {
  server.kill();
}
console.log(`\n${failures ? `${failures} FAILED` : 'All passed'}`);
process.exitCode = failures ? 1 : 0;
