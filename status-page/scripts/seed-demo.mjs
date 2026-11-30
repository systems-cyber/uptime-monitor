// Writes 7 days of made-up history for 20 demo sites to .local/demo.json, for previewing the design.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyRun, cleanRun } from '../lib/history.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const names = ['Coastal Solar', 'Harbour Roofing', 'Bayside Electrical', 'Summit Batteries', 'Northside Plumbing', 'Redgum Builders',
  'Sunline Energy', 'Ironbark Legal', 'Peakview Advisory', 'Tidewater Pools', 'Greenleaf Landscapes', 'Cedar Design',
  'Lakeshore Dental', 'Granite Industries', 'Bluegum Trucks', 'Riverbend Accounting', 'Westfield Glass', 'Saltbush Cafe',
  'Ridgeline Fencing', 'Kestrel Logistics'];
const MIN = 60_000;
const now = Date.now();
const start = now - 7 * 24 * 60 * MIN;
// [site index, starts (minutes ago), lasts (minutes)]: failures of 15+ minutes become downtime.
const outages = [[2, 2 * 1440 + 200, 25], [6, 1440 + 300, 50], [11, 40, 999], [4, 7, 999], [8, 600, 10], [14, 4 * 1440, 95]];
const rand = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const r = rand(42);

let data = null;
for (let t = start; t <= now; t += 5 * MIN) {
  const sites = names.map((name, i) => {
    const out = outages.find(([s, ago, len]) => s === i && t >= now - ago * MIN && t < now - ago * MIN + len * MIN);
    const failingSince = out ? new Date(now - out[1] * MIN).toISOString() : null;
    const failingFor = out ? (t - (now - out[1] * MIN)) / MIN : 0;
    const status = !out ? 'up' : failingFor >= 15 ? 'down' : 'failing';
    const slug = name.toLowerCase().replace(/[^a-z]+/g, '');
    const ms = Math.round(150 + r() * 900);
    return {
      id: `demo${String(i).padStart(2, '0')}`,
      name: `${slug}.com.au`,
      url: `https://${slug}.example`,
      status,
      problem: out ? (i === 11 ? 'HTTP 503' : i === 4 ? 'No response within 15s' : 'Database connection error') : null,
      detail: out && i === 11 ? 'Page title: "Service Unavailable"' : null,
      failingSince,
      checks: out
        ? { github: i === 4 ? 'No response within 15s' : 'HTTP 503', australia: 'HTTP 503 (Brisbane, Aussie Fibre and Sydney, Superloop)', dns: 'OK' }
        : { github: `HTTP 200 in ${ms + 1800} ms`, australia: `HTTP 200 in ${ms} ms (Brisbane, Aussie Fibre)`, dns: 'OK' },
      usMs: out ? null : ms + 1800,
      auMs: out ? null : ms,
      auWhere: 'Brisbane, Aussie Fibre',
      certDays: i === 16 ? 9 : 30 + ((i * 17) % 60),
      note: i === 9 && !out ? 'The US check was shown a bot check, but the site works from Australia, so it counts as up.' : null,
    };
  });
  ({ data } = applyRun(data, cleanRun({ checkedAt: new Date(t).toISOString(), runUrl: 'https://github.com/systems-cyber/uptime-monitor/actions', sites })));
}
mkdirSync(path.join(root, '.local'), { recursive: true });
writeFileSync(path.join(root, '.local', 'demo.json'), JSON.stringify(data));
console.log(`Demo data: ${Object.keys(data.sites).length} sites, ${data.incidents.length} downtimes`);
