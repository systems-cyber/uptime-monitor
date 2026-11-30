// Adds one check run to the stored history, and turns the history into what the page shows.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SAMPLE_WINDOW_MS = DAY; // individual checks kept for the 24-hour bar
const DAILY_DAYS = 90; // daily totals kept for 90 days
const MAX_INCIDENTS = 300;
const CODES = { up: 0, failing: 1, down: 2 };

const text = (value, max = 300) => (typeof value === 'string' && value ? value.slice(0, max) : null);
const number = (value) => (Number.isFinite(value) ? Math.round(value) : null);
const isoOrNull = (value) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);

// Checks the shape of a run sent by the GitHub workflow and drops anything unexpected.
export function cleanRun(run) {
  const checkedAt = isoOrNull(run?.checkedAt);
  if (!checkedAt || !Array.isArray(run.sites) || run.sites.length === 0 || run.sites.length > 500) return null;
  const sites = [];
  for (const s of run.sites) {
    const url = text(s?.url, 500);
    if (!text(s?.id, 64) || !text(s?.name, 200) || !url || !/^https?:\/\//i.test(url) || !(s.status in CODES)) return null;
    sites.push({
      id: s.id.slice(0, 64),
      name: s.name.slice(0, 200),
      url,
      status: s.status,
      problem: text(s.problem),
      detail: text(s.detail),
      note: text(s.note),
      failingSince: isoOrNull(s.failingSince),
      checks: {
        github: text(s.checks?.github),
        australia: text(s.checks?.australia),
        dns: text(s.checks?.dns),
      },
      usMs: number(s.usMs),
      auMs: number(s.auMs),
      auWhere: text(s.auWhere, 100),
      certDays: number(s.certDays),
    });
  }
  return { checkedAt, runUrl: text(run.runUrl, 300), sites };
}

export function applyRun(data, run) {
  const t = Date.parse(run.checkedAt);
  data ??= { v: 1, since: run.checkedAt, lastRun: null, sites: {}, incidents: [] };
  if (data.lastRun && Date.parse(data.lastRun.at) >= t) return { data, applied: false }; // repeat or out of order

  const seen = new Set();
  run.sites.forEach((s, order) => {
    seen.add(s.id);
    const { id, ...fields } = s;
    const site = (data.sites[id] ??= { samples: [], daily: {} });
    Object.assign(site, fields, { order, lastChecked: run.checkedAt });

    const code = CODES[s.status];
    site.samples.push([Math.round(t / 1000), code, s.auMs ?? s.usMs]);
    site.samples = site.samples.filter(([seconds]) => seconds * 1000 > t - SAMPLE_WINDOW_MS);

    const day = run.checkedAt.slice(0, 10);
    const totals = (site.daily[day] ??= [0, 0, 0]); // checks, checks with issues, checks while down
    totals[0] += 1;
    if (code === 1) totals[1] += 1;
    if (code === 2) totals[2] += 1;
    const oldest = new Date(t - DAILY_DAYS * DAY).toISOString().slice(0, 10);
    for (const d of Object.keys(site.daily)) if (d < oldest) delete site.daily[d];

    // A downtime (incident) starts when the site is confirmed down, dated from when it first
    // started failing, and ends at the first check that finds it working again.
    const open = data.incidents.find((i) => i.site === id && !i.end);
    if (s.status === 'down' && !open) {
      data.incidents.push({ site: id, name: s.name, start: s.failingSince ?? run.checkedAt, end: null, problem: s.problem });
    } else if (s.status === 'down') {
      Object.assign(open, { name: s.name, problem: s.problem ?? open.problem });
    } else if (open) {
      open.end = run.checkedAt;
    }
  });

  for (const id of Object.keys(data.sites)) if (!seen.has(id)) delete data.sites[id]; // removed from the list
  for (const i of data.incidents) if (!i.end && !seen.has(i.site)) i.end = run.checkedAt;
  data.incidents = data.incidents.slice(-MAX_INCIDENTS);
  data.lastRun = { at: run.checkedAt, url: run.runUrl };
  return { data, applied: true };
}

function uptime(incidents, since, now, window) {
  const start = Math.max(now - window, since);
  const span = now - start;
  if (span <= 0) return null;
  let down = 0;
  for (const i of incidents) {
    const from = Math.max(Date.parse(i.start), start);
    const to = Math.min(i.end ? Date.parse(i.end) : now, now);
    if (to > from) down += to - from;
  }
  return Math.max(0, 100 * (1 - down / span));
}

// 48 half-hour blocks covering the last 24 hours: null = no check, 0 = up, 1 = issues, 2 = down.
function blocks(samples, now) {
  const size = HOUR / 2;
  const start = now - 48 * size;
  const out = Array(48).fill(null);
  for (const [seconds, code] of samples) {
    const i = Math.floor((seconds * 1000 - start) / size);
    if (i >= 0 && i < 48) out[i] = Math.max(out[i] ?? 0, code);
  }
  return out;
}

const minutesBetween = (start, end, now) => Math.max(0, Math.round(((end ? Date.parse(end) : now) - Date.parse(start)) / 60000));

export function buildView(data, now = Date.now()) {
  if (!data) return { empty: true, generatedAt: new Date(now).toISOString() };
  const since = Date.parse(data.since);
  const rank = { down: 0, failing: 1, up: 2 };

  const sites = Object.entries(data.sites)
    .map(([id, s]) => {
      const incidents = data.incidents.filter((i) => i.site === id);
      const last = incidents.at(-1);
      return {
        id,
        name: s.name,
        url: s.url,
        status: s.status,
        problem: s.problem,
        detail: s.detail,
        note: s.note,
        failingSince: s.failingSince,
        checks: s.checks,
        usMs: s.usMs,
        auMs: s.auMs,
        auWhere: s.auWhere,
        certDays: s.certDays,
        lastChecked: s.lastChecked,
        uptime: {
          day: uptime(incidents, since, now, DAY),
          week: uptime(incidents, since, now, 7 * DAY),
          month: uptime(incidents, since, now, 30 * DAY),
        },
        lastDown: last
          ? { start: last.start, end: last.end, minutes: minutesBetween(last.start, last.end, now), problem: last.problem }
          : null,
        downtimes30d: incidents.filter((i) => now - Date.parse(i.end ?? new Date(now).toISOString()) < 30 * DAY).length,
        // Failed checks that never became downtime (the lead-up to a downtime is part of it).
        // Check times are stored to the second, so allow a second either side.
        issues24h: s.samples.filter(([seconds, code]) => code === 1 && !incidents.some((i) =>
          seconds * 1000 >= Date.parse(i.start) - 1000 && seconds * 1000 <= (i.end ? Date.parse(i.end) : now) + 1000)).length,
        blocks: blocks(s.samples, now),
      };
    })
    .sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name));

  const counts = { total: sites.length, up: 0, failing: 0, down: 0 };
  for (const s of sites) counts[s.status] += 1;

  const incidents = data.incidents
    .filter((i) => now - Date.parse(i.end ?? new Date(now).toISOString()) < 30 * DAY)
    .slice(-60)
    .reverse()
    .map((i) => ({ ...i, minutes: minutesBetween(i.start, i.end, now), url: data.sites[i.site]?.url ?? null }));

  return { generatedAt: new Date(now).toISOString(), since: data.since, lastRun: data.lastRun, counts, sites, incidents };
}
