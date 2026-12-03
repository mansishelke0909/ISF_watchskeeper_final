/* Navium Crew & Watchkeeper — core utilities, router, UI primitives */
(function () {
  'use strict';
  const NV = (window.NV = { views: {} });

  /* ---------- basic helpers ---------- */
  NV.esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  NV.uid = (p = 'id') => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  NV.$ = (s, r = document) => r.querySelector(s);
  NV.$$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  NV.clone = (o) => JSON.parse(JSON.stringify(o));
  NV.num = (v, d = 1) => {
    const n = Number(v);
    if (!isFinite(n)) return '—';
    return (Math.round(n * 10 ** d) / 10 ** d).toFixed(d).replace(/\.0+$/, '');
  };
  NV.hrs = (v) => NV.num(v, 1);
  NV.money = (v, cur = '$') => cur + ' ' + (Math.round(v * 100) / 100).toFixed(2);
  NV.initials = (name) =>
    String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  NV.colorFor = (str) => {
    const palette = ['#0e5aa7', '#0d9488', '#7c3aed', '#c2410c', '#be185d', '#15803d', '#1d4ed8', '#a16207'];
    let h = 0;
    for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return palette[h % palette.length];
  };

  /* ---------- icons ---------- */
  const ICONS = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M9 2h6"/><path d="M12 2v3"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    shieldCheck: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/>',
    award: '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    anchor: '<circle cx="12" cy="5" r="3"/><line x1="12" y1="22" x2="12" y2="8"/><path d="M5 12H2a10 10 0 0 0 20 0h-3"/>',
    ship: '<path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/><path d="M12 10v4"/><path d="M12 2v3"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
    printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    chevL: '<polyline points="15 18 9 12 15 6"/>',
    chevR: '<polyline points="9 18 15 12 9 6"/>',
    chevU: '<polyline points="18 15 12 9 6 15"/>',
    chevD: '<polyline points="6 9 12 15 18 9"/>',
    back: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    clipboard: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/>',
    refresh: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v2.5M12 20v2.5M4.2 4.2l1.8 1.8M18 18l1.8 1.8M1.5 12H4M20 12h2.5M4.2 19.8L6 18M18 6l1.8-1.8"/>',
    menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    chart: '<line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/>',
    dollar: '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    table: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    import: '<path d="M4 14v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6"/><polyline points="8 10 12 14 16 10"/><line x1="12" y1="2" x2="12" y2="14"/>',
    eraser: '<path d="M20 20H7L3 16l10-10 7 7-3.5 3.5"/><line x1="6" y1="11" x2="13" y2="18"/>',
  };
  NV.icon = (name, cls = '') =>
    `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  NV.hydrateIcons = (root = document) => {
    NV.$$('[data-icon]', root).forEach((el) => {
      if (!el.firstChild) el.innerHTML = NV.icon(el.dataset.icon);
    });
  };

  /* ---------- dates (YYYY-MM-DD strings, UTC arithmetic) ---------- */
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const pad = (n) => String(n).padStart(2, '0');
  const D = (NV.D = {
    MONTHS, DOW,
    toUTC(s) { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); },
    fromUTC(t) { return new Date(t).toISOString().slice(0, 10); },
    add(s, n) { return D.fromUTC(D.toUTC(s) + n * 86400000); },
    diff(a, b) { return Math.round((D.toUTC(b) - D.toUTC(a)) / 86400000); },
    today() { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`; },
    dow(s) { return new Date(D.toUTC(s)).getUTCDay(); },
    ymd(y, m, d) { return `${y}-${pad(m + 1)}-${pad(d)}`; },
    parts(s) { const [y, m, d] = s.split('-').map(Number); return { y, m: m - 1, d }; },
    daysIn(y, m) { return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); },
    monthStart(y, m) { return D.ymd(y, m, 1); },
    monthEnd(y, m) { return D.ymd(y, m, D.daysIn(y, m)); },
    range(a, b) { const out = []; for (let s = a; s <= b; s = D.add(s, 1)) out.push(s); return out; },
    valid(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(D.toUTC(s)); },
    fmt(s) { if (!s) return '—'; const p = D.parts(s); return `${pad(p.d)} ${MONTHS[p.m].slice(0, 3)} ${p.y}`; },
    fmtLong(s) { if (!s) return '—'; const p = D.parts(s); return `${DOW[D.dow(s)]}, ${p.d} ${MONTHS[p.m]} ${p.y}`; },
    monthLabel(y, m) { return `${MONTHS[m]} ${y}`; },
    monthsBetween(y1, m1, y2, m2) {
      const out = [];
      let y = y1, m = m1;
      while (y < y2 || (y === y2 && m <= m2)) { out.push({ y, m }); m++; if (m > 11) { m = 0; y++; } }
      return out;
    },
  });

  /* ---------- 48-slot day strings: '0' rest, '1' duty, '2' watch ---------- */
  const S = (NV.S = {
    N: 48,
    empty: '0'.repeat(48),
    /** ranges: [[startHour, endHour, type]] with half-hour precision */
    make(ranges) {
      const a = Array(48).fill('0');
      for (const [f, t, ch] of ranges) for (let i = Math.round(f * 2); i < Math.round(t * 2); i++) a[i] = String(ch);
      return a.join('');
    },
    work(s) { let n = 0; for (const c of s || '') if (c !== '0') n++; return n / 2; },
    rest(s) { return 24 - S.work(s); },
    time(i) { return `${pad(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`; },
    /** contiguous runs matching predicate → [[start,end)] slot indexes */
    runs(s, pred) {
      const out = [];
      let st = -1;
      for (let i = 0; i <= 48; i++) {
        const hit = i < 48 && pred(s[i]);
        if (hit && st < 0) st = i;
        if (!hit && st >= 0) { out.push([st, i]); st = -1; }
      }
      return out;
    },
    rangesText(s, pred) {
      const r = S.runs(s, pred);
      return r.length ? r.map(([a, b]) => `${S.time(a)}–${S.time(b)}`).join(', ') : '—';
    },
    valid(s) { return typeof s === 'string' && /^[012]{48}$/.test(s); },
  });

  /* ---------- toast ---------- */
  NV.toast = (msg, type = 'ok', ms = 2800) => {
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = NV.icon(type === 'ok' ? 'check' : type === 'error' ? 'alert' : 'info') + `<span>${NV.esc(msg)}</span>`;
    NV.$('#toast-root').appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, ms);
  };

  /* ---------- modal ---------- */
  NV.modal = ({ title, body = '', actions = [], wide = false, onMount, dismissable = true }) => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
      <div class="modal-h"><h3>${NV.esc(title)}</h3><button class="icon-btn sm" data-x aria-label="Close">${NV.icon('x')}</button></div>
      <div class="modal-b">${body}</div>
      ${actions.length ? `<div class="modal-f">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-a="${i}">${a.icon ? NV.icon(a.icon) : ''}${NV.esc(a.label)}</button>`).join('')}</div>` : ''}
    </div>`;
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape' && dismissable) close(); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', (e) => { if (e.target === back && dismissable) close(); });
    back.querySelector('[data-x]').onclick = close;
    back.querySelectorAll('[data-a]').forEach((b) => {
      b.onclick = async () => {
        const a = actions[+b.dataset.a];
        if (!a.onClick) return close();
        const r = await a.onClick(back.querySelector('.modal-b'), close);
        if (r !== false) close();
      };
    });
    NV.$('#modal-root').appendChild(back);
    const body_ = back.querySelector('.modal-b');
    if (onMount) onMount(body_, close);
    const first = body_.querySelector('input:not([type=checkbox]),select,textarea');
    if (first) setTimeout(() => first.focus(), 30);
    return { el: back, body: body_, close };
  };

  NV.confirm = (message, { title = 'Please confirm', ok = 'Confirm', danger = false } = {}) =>
    new Promise((resolve) => {
      let done = false;
      const m = NV.modal({
        title,
        body: `<p>${message}</p>`,
        actions: [
          { label: 'Cancel', cls: 'ghost', onClick: () => { done = true; resolve(false); } },
          { label: ok, cls: danger ? 'danger solid' : 'primary', onClick: () => { done = true; resolve(true); } },
        ],
      });
      const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!done) resolve(false); } });
      obs.observe(NV.$('#modal-root'), { childList: true });
    });

  /** three-way choice: resolves 'save' | 'discard' | null */
  NV.unsavedPrompt = (what) =>
    new Promise((resolve) => {
      let done = false;
      const m = NV.modal({
        title: 'Unsaved changes',
        body: `<p>You have unsaved changes to <b>${NV.esc(what)}</b>. What would you like to do?</p>`,
        actions: [
          { label: 'Cancel', cls: 'ghost', onClick: () => { done = true; resolve(null); } },
          { label: 'Discard', cls: 'danger', onClick: () => { done = true; resolve('discard'); } },
          { label: 'Save', cls: 'primary', icon: 'save', onClick: () => { done = true; resolve('save'); } },
        ],
      });
      const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!done) resolve(null); } });
      obs.observe(NV.$('#modal-root'), { childList: true });
    });

  /* ---------- download helpers ---------- */
  NV.download = (filename, content, mime = 'text/plain') => {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };
  NV.toCSV = (rows) =>
    rows.map((r) => r.map((v) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(',')).join('\r\n');

  /* ---------- page shell ---------- */
  NV.setTitle = (title, sub = '') => {
    NV.$('#pageTitle').textContent = title;
    NV.$('#pageSub').textContent = sub;
    document.title = `${title} · Navium Watchkeeper`;
  };
  /** Replace the view with a fresh root element so listeners die with the old view */
  NV.mount = (html = '') => {
    const view = NV.$('#view');
    const root = document.createElement('div');
    root.className = 'view-root';
    root.innerHTML = html;
    view.replaceChildren(root);
    window.scrollTo(0, 0);
    return root;
  };

  /* ---------- router ---------- */
  const routes = [];
  NV.guard = null; // function returning a message when the current view has unsaved changes
  NV.router = {
    current: null,
    add(pattern, nav, handler) {
      const keys = [];
      const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/?]+)'; }) + '$');
      routes.push({ re, keys, nav, handler });
    },
    go(hash, replace = false) {
      if (replace) { history.replaceState(null, '', '#' + hash); NV.router.resolve(true); }
      else location.hash = hash;
    },
    resolve(force = false) {
      const full = location.hash.slice(1) || '/dashboard';
      if (!force && full === NV.router.current) return;
      if (NV.guard && NV.router.current !== null) {
        const msg = NV.guard();
        if (msg && !window.confirm(msg)) { history.replaceState(null, '', '#' + NV.router.current); return; }
      }
      NV.guard = null;
      const [path, qs] = full.split('?');
      const query = Object.fromEntries(new URLSearchParams(qs || ''));
      for (const r of routes) {
        const m = path.match(r.re);
        if (!m) continue;
        const params = {};
        r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
        NV.router.current = full;
        const own = NV.auth?.user?.crewId && path === '/hours/' + NV.auth.user.crewId;
        NV.$$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === (own ? 'myhours' : r.nav)));
        NV.$$('#nav details.nav-group').forEach((g) => { if (g.querySelector('a.active')) g.open = true; });
        NV.$('#app').classList.remove('nav-open');
        const redirect = NV.routeGuard ? NV.routeGuard(path, r.nav, params) : null;
        if (redirect) { NV.router.go(redirect, true); return; }
        try { r.handler(params, query); }
        catch (err) {
          console.error(err);
          NV.mount(`<div class="card"><div class="empty"><div class="empty-icon">${NV.icon('alert')}</div><h3>Something went wrong</h3><p>${NV.esc(err.message)}</p></div></div>`);
        }
        return;
      }
      NV.router.go('/dashboard', true);
    },
  };
  window.addEventListener('beforeunload', (e) => {
    if (NV.guard && NV.guard()) { e.preventDefault(); e.returnValue = ''; }
  });
})();
