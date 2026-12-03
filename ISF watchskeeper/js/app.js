/* Navium — application bootstrap */
(function () {
  'use strict';
  const { $, D } = NV;

  NV.applyTheme = () => {
    const t = NV.prefs.get().theme || NV.store.data.settings.theme || 'light';
    const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('#themeBtn').innerHTML = NV.icon(dark ? 'sun' : 'moon');
  };

  NV.refreshChrome = () => {
    const P = NV.rules();
    const mods = [P.manila ? 'Manila' : '', P.reduced ? 'Reduced rest' : ''].filter(Boolean).join(', ');
    $('#regimeChip').innerHTML = NV.icon('shieldCheck') + NV.esc(NV.regimeLabel(true)) + (mods ? ' · ' + NV.esc(mods) : '');
    $('#regimeChip').title = 'Active compliance regime(s): ' + NV.regimeLabel();
    const v = NV.store.data.vessel;
    $('#sidebarFoot').innerHTML = `<strong>${NV.esc(v.name || 'Vessel not set')}</strong>${v.imo ? 'IMO ' + NV.esc(v.imo) : ''}${v.flag ? ' · ' + NV.esc(v.flag) : ''}`;
    $('#topDate').textContent = D.fmtLong(D.today());
    // ship's time, rule package and sync state (UI spec §3)
    const tm = NV.CT.nowMin();
    $('#shipTime').innerHTML = NV.icon('clock') + NV.esc(NV.CT.fmtTime(tm) + ' ' + NV.CT.fmtOffset(NV.CT.offsetAt(tm)));
    const sq = (NV.CT.data().syncOutbox || []).filter((x) => x.status !== 'ACKNOWLEDGED').length;
    $('#syncChip').className = 'chip all-only hide'; // rule package / API status hidden from the top bar
    $('#syncChip').innerHTML = NV.icon('database') + NV.esc(`${NV.CT.data().config.packageVersion}${NV.CT.data().online ? '' : ' · OFFLINE'}${sq ? ` · ${sq} to sync` : ''}`);
    if (!NV._tick) NV._tick = setInterval(() => { if (NV.auth?.user) $('#shipTime').innerHTML = NV.icon('clock') + NV.esc(NV.CT.fmtTime(NV.CT.nowMin()) + ' ' + NV.CT.fmtOffset(NV.CT.offsetAt(NV.CT.nowMin()))); }, 30000);
    // CrewTime badges: unacknowledged actual/imminent alerts and pending approvals
    const ct = NV.CT.data();
    const al = ct.alerts.filter((a) => !a.ack && ['ACTUAL_NC', 'IMMINENT_NC'].includes(a.severity) && (NV.seesAll() || (a.crewId && a.crewId === NV.auth.user?.crewId))).length;
    const ap = (NV.seesAll() || NV.can('approve')) ? NV.CT.pendingApprovals().length : 0;
    const b1 = $('#navAlerts'), b2 = $('#navApprovals');
    if (b1) { b1.textContent = al; b1.classList.toggle('hide', !al); }
    if (b2) { b2.textContent = ap; b2.classList.toggle('hide', !ap); }
  };

  function boot() {
    const how = NV.store.load();
    if (NV.CT.ensureDemo()) NV.store.save({ system: true });
    NV.CT.freezeRows();
    NV.hydrateIcons();
    NV.applyTheme();
    NV.refreshChrome();
    document.addEventListener('nv:saved', NV.refreshChrome);
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', NV.applyTheme);

    $('#themeBtn').onclick = () => {
      NV.prefs.set('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      NV.applyTheme();
    };
    // three-line button: opens the slide-in menu on narrow screens, collapses / expands the sidebar on wide screens
    const app = $('#app'), mb = $('#menuBtn'), narrow = () => window.matchMedia('(max-width: 980px)').matches;
    const syncMenu = () => {
      const open = narrow() ? app.classList.contains('nav-open') : !app.classList.contains('nav-collapsed');
      mb.setAttribute('aria-expanded', String(open));
      mb.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      mb.title = open ? 'Hide menu' : 'Show menu';
    };
    if (NV.prefs.get().navCollapsed) app.classList.add('nav-collapsed');
    mb.onclick = () => {
      if (narrow()) app.classList.toggle('nav-open');
      else { app.classList.toggle('nav-collapsed'); NV.prefs.set('navCollapsed', app.classList.contains('nav-collapsed')); }
      syncMenu();
    };
    $('#scrim').onclick = () => { app.classList.remove('nav-open'); syncMenu(); };
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && app.classList.contains('nav-open')) { app.classList.remove('nav-open'); syncMenu(); mb.focus(); } });
    window.matchMedia('(max-width: 980px)').addEventListener('change', () => { app.classList.remove('nav-open'); syncMenu(); });
    document.addEventListener('click', (e) => { if (narrow() && e.target.closest('#nav a')) { app.classList.remove('nav-open'); syncMenu(); } });
    // tooltips for the icon-only (collapsed) sidebar
    NV.$$('#nav a').forEach((a) => { if (!a.title) a.title = a.textContent.trim(); });
    syncMenu();

    const R = NV.router;
    const A = NV.adminOnly;
    // own-data guards: an individual is sent to their own record instead of someone else's
    const own = (base, fn) => (p, q) => {
      if (NV.canSee(p.id)) return fn(p, q);
      const me = NV.auth.user.crewId;
      if (me) { NV.toast('You can only see your own record', 'error'); return R.go(base + '/' + me, true); }
      NV.toast('This account has no crew record', 'error'); R.go('/dashboard', true);
    };
    const allOnly = (fn) => (p, q) => { if (NV.seesAll()) return fn(p, q); NV.toast('That page shows every crew member’s data — only the Administrator and the Master can open it', 'error'); R.go('/dashboard', true); };
    // minimal access for individuals: only their own dashboard, profile, hours, attendance, reports and the terminal
    // (plus their own compliance detail, scans and alerts, which the dashboard links to)
    const INDIVIDUAL = new Set(['dashboard', 'portal', 'crew', 'hours', 'myhours', 'attendance', 'reports', 'terminal', 'events', 'alerts', 'compliance']);
    NV.routeGuard = (path, nav, params) => {
      if (!NV.auth.user || NV.seesAll()) return null;
      const ok = (INDIVIDUAL.has(nav) && !(nav === 'compliance' && !params.id)) || (nav === 'approvals' && NV.can('approve')) || (['records', 'obligations'].includes(nav) && NV.can('plan'));
      if (ok) return null;
      if (nav === 'compliance' && NV.auth.user.crewId) return '/compliance/' + NV.auth.user.crewId;
      NV.toast('Your account can open only your own pages', 'error');
      return '/dashboard';
    };
    R.add('/dashboard', 'dashboard', (p, q) => (NV.seesAll() ? NV.views.dashboard(p, q) : NV.views.portal(p, q)));
    R.add('/crew', 'crew', (p, q) => (NV.seesAll() ? NV.views.crewList(p, q) : NV.auth.user.crewId ? R.go('/crew/' + NV.auth.user.crewId, true) : R.go('/dashboard', true)));
    R.add('/crew/new', 'crew', A(() => NV.views.crewEdit(null)));
    R.add('/crew/:id', 'crew', own('/crew', (p, q) => (NV.seesAll() ? NV.views.crewEdit(p.id, q) : NV.views.myProfile(p.id))));
    R.add('/hours', 'hours', (p, q) => (NV.seesAll() || NV.auth.user.crewId ? NV.views.hours(NV.seesAll() ? null : NV.auth.user.crewId, q) : R.go('/dashboard', true)));
    R.add('/hours/:id', 'hours', own('/hours', (p, q) => NV.views.hours(p.id, q)));
    R.add('/admin/users', 'users', NV.sysAdminOnly(NV.views.users));
    R.add('/attendance', 'attendance', (p, q) => NV.views.attendance(p, q));
    R.add('/reports', 'reports', NV.views.reports);
    R.add('/admin/rules', 'rules', NV.views.rules);
    R.add('/regulations', 'regulations', NV.views.regulations);
    R.add('/admin/ranks', 'ranks', NV.views.ranks);
    R.add('/admin/holidays', 'holidays', NV.views.holidays);
    R.add('/admin/vessel', 'vessel', NV.views.vessel);
    R.add('/admin/vessel-schedule', 'vessel-schedule', allOnly(NV.views.vesselSchedule));
    R.add('/options', 'options', NV.views.options);
    R.add('/compliance', 'compliance', NV.views.compliance);
    R.add('/compliance/:id', 'compliance', own('/compliance', NV.views.complianceCrew));
    R.add('/terminal', 'terminal', NV.views.terminal);
    R.add('/events', 'events', NV.views.events);
    R.add('/records', 'records', NV.views.records);
    R.add('/alerts', 'alerts', NV.views.alerts);
    R.add('/ncs', 'ncs', NV.views.ncs);
    R.add('/exceptions', 'exceptions', NV.views.exceptions);
    R.add('/obligations', 'obligations', NV.views.obligations);
    R.add('/approvals', 'approvals', (p, q) => { if (NV.seesAll() || NV.can('approve')) return NV.views.approvals(p, q); NV.toast('Approver permission required', 'error'); R.go('/dashboard', true); });
    R.add('/audit', 'audit', allOnly(NV.views.audit));
    R.add('/regtests', 'regtests', NV.views.regtests);
    R.add('/simulate', 'simulate', NV.views.simulate);
    R.add('/portal', 'portal', NV.views.portal);
    R.add('/health', 'health', allOnly(NV.views.health));
    R.add('/traceability', 'traceability', NV.views.traceability);
    R.add('/packages', 'packages', allOnly((p, q) => NV.views.packages(p, q)));
    // API console hidden from the interface (NV.views.apiConsole is kept for the server edition)
    R.add('/overtime', 'overtime', allOnly((p, q) => NV.views.overtime(p, q)));
    window.addEventListener('hashchange', () => { if (NV.auth.user) R.resolve(); });
    NV.auth.watchDom();

    const start = () => {
      R.current = null;
      NV.CT.syncNow(true);
      R.resolve(true);
      const u = NV.auth.user;
      NV.toast(`Welcome, ${u.name}`, 'ok', 3000);
    };
    const restored = NV.auth.restore();
    if (restored) NV.auth.begin(restored, start);
    else NV.auth.showLogin(start);
    if (how === 'seeded') console.info('Navium: demo data created');
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
