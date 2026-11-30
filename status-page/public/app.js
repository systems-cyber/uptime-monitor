// Website status dashboard. Everything from the server is inserted as text, never as HTML.
(() => {
  const REFRESH_MS = 60_000;
  const STALE_MIN = 15;
  const $ = (id) => document.getElementById(id);
  const state = { data: null, filter: 'all', query: '', open: new Set(), timer: null };

  // ---------- small helpers ----------
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child);
    return node;
  }
  const minutesSince = (iso) => (Date.now() - Date.parse(iso)) / 60000;
  function ago(iso) {
    const m = Math.round(minutesSince(iso));
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.floor(h / 24);
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }
  function duration(min) {
    if (min < 1) return 'under a minute';
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h < 24) return m ? `${h} h ${m} min` : `${h} h`;
    const d = Math.floor(h / 24);
    return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
  }
  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  const dateTimeFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const at = (iso) => dateTimeFmt.format(new Date(iso));
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const span = (start, end) => (sameDay(start, end) ? `${at(start)} – ${timeFmt.format(new Date(end))}` : `${at(start)} – ${at(end)}`);
  function pct(value) {
    if (value === null || value === undefined) return '—';
    if (value >= 100) return '100%';
    return `${(Math.floor(value * 100) / 100).toFixed(2)}%`;
  }
  const safeUrl = (url) => (/^https?:\/\//i.test(url) ? url : null);
  const hostOf = (url) => { try { return new URL(url).host; } catch { return url; } };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // ---------- data ----------
  async function load({ quiet } = {}) {
    let res;
    try {
      res = await fetch('/api/status', { cache: 'no-store', credentials: 'same-origin' });
    } catch {
      if (!quiet) showLogin('Could not reach the server. Check your connection and try again.');
      return;
    }
    if (res.status === 401) {
      const body = await res.json().catch(() => ({}));
      showLogin(body.passwordConfigured === false ? 'The password has not been set up yet.' : null);
      return;
    }
    if (!res.ok) {
      if (!quiet) showLogin(`The server returned an error (${res.status}). Try again in a minute.`);
      return;
    }
    state.data = await res.json();
    showDashboard();
    render();
  }

  function schedule() {
    clearInterval(state.timer);
    state.timer = setInterval(() => load({ quiet: true }), REFRESH_MS);
  }

  // ---------- screens ----------
  function showLogin(message) {
    clearInterval(state.timer);
    $('boot').hidden = true;
    $('dashboard').hidden = true;
    $('login').hidden = false;
    const error = $('login-error');
    error.hidden = !message;
    error.textContent = message ?? '';
    $('password').focus();
    $('password').select();
  }

  function showDashboard() {
    $('boot').hidden = true;
    $('login').hidden = true;
    $('dashboard').hidden = false;
    schedule();
  }

  // ---------- rendering ----------
  function render() {
    const data = state.data;
    if (!data) return;
    $('updated').textContent = `Updated ${timeFmt.format(new Date())}`;
    renderSummary(data);
    for (const node of document.querySelectorAll('[data-count]')) node.textContent = data.counts?.[node.dataset.count] ?? 0;
    renderSites(data);
    renderIncidents(data);
    renderFooter(data);
  }

  function renderSummary(data) {
    const box = $('summary');
    box.replaceChildren();
    if (data.empty) {
      box.className = 'summary is-empty';
      box.append(el('div', { class: 'summary-icon', 'aria-hidden': 'true' }), el('div', {},
        el('h1', { text: 'Waiting for the first check' }),
        el('p', { text: 'Results appear here after the next check, within 5 minutes.' })));
      return;
    }
    const { counts } = data;
    let tone = 'up';
    let headline = `All ${plural(counts.total, 'website')} are up`;
    if (counts.down) {
      tone = 'down';
      headline = `${plural(counts.down, 'website')} down`;
      if (counts.failing) headline += `, ${counts.failing} having issues`;
    } else if (counts.failing) {
      tone = 'failing';
      headline = `${plural(counts.failing, 'website')} having issues`;
    }
    box.className = `summary is-${tone}`;
    const lastAt = data.lastRun?.at;
    const sub = lastAt
      ? `Last checked ${ago(lastAt)} (${timeFmt.format(new Date(lastAt))}). Checked every 5 minutes from the US and Australia.`
      : 'No checks yet.';
    const text = el('div', {}, el('h1', { text: headline }), el('p', { text: sub }));
    if (lastAt && minutesSince(lastAt) > STALE_MIN) {
      const m = Math.round(minutesSince(lastAt));
      text.append(el('div', {
        class: `stale${m > 60 ? ' is-bad' : ''}`,
        role: 'alert',
        text: `No check has arrived for ${duration(m)}. Monitoring may have stopped, so the statuses below could be out of date.`,
      }));
    }
    box.append(el('div', { class: 'summary-icon', 'aria-hidden': 'true' }), text);
  }

  function stateLine(site) {
    if (site.status === 'down') {
      const since = site.failingSince ? `Down for ${duration(Math.round(minutesSince(site.failingSince)))}` : 'Down';
      return site.problem ? `${since} · ${site.problem}` : since;
    }
    if (site.status === 'failing') {
      const since = site.failingSince ? `Issue for ${duration(Math.round(minutesSince(site.failingSince)))}` : 'Having issues';
      return site.problem ? `${since} · ${site.problem}` : since;
    }
    const ms = site.auMs ?? site.usMs;
    return ms ? `Up · ${ms} ms` : 'Up';
  }

  function lastDownText(site) {
    if (!site.lastDown) return { text: 'None recorded', ongoing: false };
    if (!site.lastDown.end) return { text: `Ongoing · ${duration(site.lastDown.minutes)}`, ongoing: true };
    return { text: `${ago(site.lastDown.end)} · ${duration(site.lastDown.minutes)}`, ongoing: false };
  }

  function blocksFor(site) {
    const labels = ['Up', 'Issues (not down yet)', 'Down'];
    const now = Date.now();
    const size = 30 * 60 * 1000;
    const words = { 0: 'up', 1: 'issues', 2: 'down' };
    const bad = site.blocks.filter((b) => b === 2).length;
    const issues = site.blocks.filter((b) => b === 1).length;
    const summary = bad ? `down in ${bad} of 48 half-hours` : issues ? `issues in ${issues} of 48 half-hours` : 'no downtime';
    return el('span', { class: 'blocks', role: 'img', 'aria-label': `Last 24 hours: ${summary}` },
      site.blocks.map((b, i) => {
        const from = new Date(now - (48 - i) * size);
        const to = new Date(now - (47 - i) * size);
        const title = `${timeFmt.format(from)}–${timeFmt.format(to)}: ${b === null ? 'no checks' : labels[b]}`;
        return el('i', { class: b === null ? null : `b${b}`, title, 'data-state': b === null ? 'none' : words[b] });
      }));
  }

  function fact(label, value, cls) {
    if (value === null || value === undefined || value === '') return [];
    return [el('dt', { text: label }), el('dd', { class: cls, text: value })];
  }

  function details(site, incidents) {
    const statusText = site.status === 'down'
      ? `Down${site.failingSince ? ` since ${at(site.failingSince)}` : ''}`
      : site.status === 'failing'
        ? `Having issues since ${site.failingSince ? at(site.failingSince) : 'the last check'} (counts as down after 15 minutes)`
        : 'Up';
    const speed = [site.auMs ? `${site.auMs} ms from Australia${site.auWhere ? ` (${site.auWhere})` : ''}` : null,
      site.usMs ? `${site.usMs} ms from the US` : null].filter(Boolean).join(' · ');
    const ssl = site.certDays === null || site.certDays === undefined ? null
      : site.certDays < 0 ? 'Expired' : `${plural(site.certDays, 'day')} left`;
    const facts = el('dl', { class: 'facts' },
      fact('Status', statusText, site.status === 'down' ? 'down-text' : site.status === 'failing' ? 'warn-text' : null),
      fact('Problem', site.problem),
      fact('More detail', site.detail),
      fact('Checked from the US', site.checks?.github),
      fact('Checked from Australia', site.checks?.australia),
      fact('Public DNS', site.checks?.dns),
      fact('Response time', speed),
      fact('SSL certificate', ssl, site.certDays !== null && site.certDays <= 14 ? 'warn-text' : null),
      fact('Note', site.note),
      fact('Downtime (30 days)', site.downtimes30d ? plural(site.downtimes30d, 'time') : 'None'),
      fact('Brief issues (24 h)', site.issues24h ? `${plural(site.issues24h, 'check')} failed, not long enough to count as down` : null),
      fact('Last checked', site.lastChecked ? `${at(site.lastChecked)} (${ago(site.lastChecked)})` : null));
    const links = el('div', { class: 'details-links' });
    const url = safeUrl(site.url);
    if (url) links.append(el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: `Open ${hostOf(url)} ↗` }));
    const mine = incidents.filter((i) => i.site === site.id).slice(0, 5);
    const history = mine.length
      ? el('ul', { class: 'mini-incidents' }, mine.map((i) => el('li', {},
        el('b', { text: i.end ? `Down for ${duration(i.minutes)}` : `Down now, ${duration(i.minutes)} so far` }),
        ` · ${i.end ? span(i.start, i.end) : `since ${at(i.start)}`}${i.problem ? ` · ${i.problem}` : ''}`)))
      : null;
    return el('div', { class: 'site-details', id: `details-${site.id}`, hidden: !state.open.has(site.id) }, facts, links, history);
  }

  function renderSites(data) {
    const list = $('site-list');
    list.replaceChildren();
    if (data.empty) {
      $('no-match').hidden = false;
      $('no-match').textContent = 'No results yet.';
      return;
    }
    const q = state.query.trim().toLowerCase();
    const shown = data.sites.filter((s) =>
      (state.filter === 'all' || s.status === state.filter) &&
      (!q || s.name.toLowerCase().includes(q) || s.url.toLowerCase().includes(q)));
    $('no-match').hidden = shown.length > 0;
    $('no-match').textContent = 'No websites match.';
    for (const site of shown) {
      const open = state.open.has(site.id);
      const last = lastDownText(site);
      const row = el('button', {
        class: 'site-row', type: 'button', 'aria-expanded': String(open), 'aria-controls': `details-${site.id}`,
        onclick: () => {
          if (state.open.has(site.id)) state.open.delete(site.id); else state.open.add(site.id);
          const expanded = state.open.has(site.id);
          row.setAttribute('aria-expanded', String(expanded));
          row.nextElementSibling.hidden = !expanded;
        },
      },
      el('span', { class: 'site-main' },
        el('span', { class: 'dot', 'aria-hidden': 'true' }),
        el('span', { class: 'site-text' },
          el('span', { class: 'site-name', text: site.name }),
          el('span', { class: 'site-state', text: stateLine(site) }))),
      blocksFor(site),
      el('span', { class: 'uptime', 'aria-label': `Uptime: ${pct(site.uptime.day)} in 24 hours, ${pct(site.uptime.week)} in 7 days, ${pct(site.uptime.month)} in 30 days` },
        el('b', { text: pct(site.uptime.day) }), ` · ${pct(site.uptime.week)} · ${pct(site.uptime.month)}`),
      el('span', { class: `lastdown${last.ongoing ? ' is-ongoing' : ''}`, text: last.text }),
      el('span', { class: 'chev', 'aria-hidden': 'true', text: '›' }));
      list.append(el('li', { class: `site is-${site.status}` }, row, details(site, data.incidents)));
    }
  }

  function renderIncidents(data) {
    const list = $('incident-list');
    list.replaceChildren();
    const items = data.incidents ?? [];
    if (!items.length) {
      list.append(el('li', { class: 'empty-note', text: data.empty ? 'No results yet.' : 'No downtime recorded in the last 30 days.' }));
      return;
    }
    for (const i of items) {
      list.append(el('li', { class: 'incident' },
        el('span', { class: 'incident-name', text: i.name }),
        el('span', {}, el('span', { class: `badge${i.end ? '' : ' is-ongoing'}`, text: i.end ? `Down ${duration(i.minutes)}` : `Ongoing · ${duration(i.minutes)}` })),
        el('span', { class: 'incident-when', text: i.end ? span(i.start, i.end) : `Since ${at(i.start)}` }),
        el('span', { class: 'incident-why', text: i.problem ?? '' })));
    }
  }

  function renderFooter(data) {
    const footer = $('footer');
    footer.replaceChildren(
      el('div', { class: 'legend' },
        el('span', {}, el('i', { class: 'b0' }), 'Up'),
        el('span', {}, el('i', { class: 'b1' }), 'Issues, not down yet'),
        el('span', {}, el('i', { class: 'b2' }), 'Down'),
        el('span', {}, el('i'), 'No checks')),
      el('p', { text: 'Each website is checked every 5 minutes from GitHub (US) and from home and office internet connections in Australia. A website counts as down only after failing every check for 15 minutes. That is also when the alert email is sent. Shorter problems show as issues.' }),
      data.since ? el('p', { text: `History since ${dateFmt.format(new Date(data.since))}. Uptime covers that period until 30 days have passed.` }) : null);
  }

  // ---------- events ----------
  $('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('login-button');
    button.disabled = true;
    button.textContent = 'Signing in…';
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: $('password').value }),
        credentials: 'same-origin',
      });
      if (res.ok) {
        $('password').value = '';
        await load();
      } else {
        const body = await res.json().catch(() => ({}));
        showLogin(body.error ?? 'Could not sign in.');
      }
    } catch {
      showLogin('Could not reach the server. Check your connection and try again.');
    } finally {
      button.disabled = false;
      button.textContent = 'Sign in';
    }
  });

  $('logout').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    state.data = null;
    showLogin(null);
  });

  $('refresh').addEventListener('click', () => load());

  $('filters').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-filter]');
    if (!button) return;
    state.filter = button.dataset.filter;
    for (const b of document.querySelectorAll('#filters button')) b.setAttribute('aria-pressed', String(b === button));
    renderSites(state.data);
  });

  $('search').addEventListener('input', (event) => {
    state.query = event.target.value;
    if (state.data) renderSites(state.data);
  });

  // Keep "x min ago" fresh between refreshes, and refresh straight away when the tab comes back.
  setInterval(() => { if (state.data && !$('dashboard').hidden) render(); }, 30_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !$('dashboard').hidden) load({ quiet: true });
  });

  load();
})();
