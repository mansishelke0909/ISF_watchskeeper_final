/* Navium — Dashboard */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;

  // Month signatures cover only the stored hours. Overlaid terminal sessions
  // and other event sources are excluded until their provenance can be verified.
  NV.dashboardVerifiedWindow = (crew, date, cache = new Map()) => {
    const CT = NV.CT, ct = CT.data(), end = CT.dayEnd(date), startDate = D.add(date, -21), start = CT.dayStart(startDate);
    if (end > CT.nowMin()) return false;
    for (const day of D.range(startDate, date)) {
      if (!store.onboard(crew, day) || !S.valid(store.day(crew.id, day)?.s)) return false;
      const ym = day.slice(0, 7), key = `${crew.id}|${ym}`;
      if (!cache.has(key)) { const sig = store.sig(crew.id, ym), hash = store.recordHash(crew.id, ym); cache.set(key, !!sig.master?.recordHash && sig.master.recordHash === hash && !!sig.seafarer?.recordHash && sig.seafarer.recordHash === hash); }
      if (!cache.get(key)) return false;
    }
    const overlaps = (a, b) => !Number.isFinite(a) || !Number.isFinite(b) || (a < end && b > start);
    if (CT.sessions(crew.id).some((s) => overlaps(s.start, s.end ?? CT.nowMin()))) return false;
    const interval = (x) => overlaps(CT.isoToMin(x.start), CT.isoToMin(x.end));
    if (ct.manual.some((x) => x.crewId === crew.id && x.status === 'APPROVED' && interval(x))) return false;
    if ([...ct.onCall, ...ct.callOuts].some((x) => x.crewId === crew.id && interval(x))) return false;
    if (ct.ops.some((o) => (o.participants || []).some((p) => p.crewId === crew.id && interval({start:p.start || o.start,end:p.end || o.end})))) return false;
    return true;
  };

  NV.dashboardDayStatus = (crew, date, r, cache = new Map()) => {
    const CT = NV.CT;
    if (!r || r.off) return 'NOT_APPLICABLE';
    if (CT.data().configHistory.some((h) => !h.effective || !h.before || !h.after || !Number.isFinite(CT.effectiveMin(h.effective)))) return 'PENDING';
    const start = CT.dayStart(date), end = CT.dayEnd(date);
    if (CT.data().configHistory.some((h) => { const t = CT.effectiveMin(h.effective); return t > start && t < end; })) return 'PENDING';
    const rules = CT.ruleSets(CT.configAt(end - 1));
    if (!rules.length) return 'PENDING';
    const applicability = rules.map((rule) => CT.applicability(rule, crew, date));
    if (applicability.some((x) => x.unknown)) return 'PENDING';
    if (!applicability.some((x) => x.ok)) return r.ncs.length ? 'PENDING' : 'NOT_APPLICABLE';
    if (r.dq || r.regulatoryPending || r.unknown > 0 || !NV.dashboardVerifiedWindow(crew, date, cache)) return 'PENDING';
    return r.ncs.length ? 'NON_COMPLIANT' : 'COMPLIANT';
  };

  let dashboardRefresh = null, reviewSelection = null;
  document.addEventListener('nv:saved', () => {
    if (!NV.auth?.user || !NV.seesAll() || !['', '#/dashboard'].includes(location.hash)) return;
    clearTimeout(dashboardRefresh);
    dashboardRefresh = setTimeout(() => { if (NV.auth?.user && NV.seesAll() && ['', '#/dashboard'].includes(location.hash)) NV.views.dashboard(); }, 150);
  });

  NV.views.dashboard = () => {
    const T = NV.CT.localDateOf(NV.CT.nowMin());
    const { y, m } = D.parts(T);
    const ms = D.monthStart(y, m);
    const crew = store.crewSorted();
    const onboard = crew.filter((c) => store.onboard(c, T));
    const wk = onboard.filter((c) => c.watchkeeper);
    const reg = NV.REGIMES[store.data.rules.active];
    NV.setTitle('Dashboard', `${store.data.vessel.name || 'Vessel'} · ${D.monthLabel(y, m)} overview`);

    // month-to-date compliance across the crew
    let days = 0, ncDays = 0, uncertainDays = 0;
    const recent = [];
    const perCrew = onboard.map((c) => {
      const s = NV.ncSummary(c, ms, T);
      days += s.days; ncDays += s.ncDays;
      uncertainDays += s.uncertainDays;
      for (const [date, r] of Object.entries(s.ev)) if (r.ncs.length) recent.push({ c, date, r });
      return { c, s, today: s.ev[T] };
    });
    // also look back 30 days for the recent NC feed
    const lookFrom = D.add(T, -30);
    if (lookFrom < ms) {
      for (const c of onboard) {
        const ev = NV.evaluate(c, lookFrom, D.add(ms, -1));
        for (const [date, r] of Object.entries(ev)) if (!r.off && r.ncs.length) recent.push({ c, date, r });
      }
    }
    recent.sort((a, b) => b.date.localeCompare(a.date));
    const ending = crew
      .map((c) => ({ c, t: store.termOn(c, T) }))
      .filter((x) => x.t && D.diff(T, x.t.to) <= 30)
      .sort((a, b) => a.t.to.localeCompare(b.t.to));
    const joining = crew.filter((c) => store.status(c) === 'upcoming');

    // compliance by department
    const depts = {};
    perCrew.forEach(({ c, s }) => {
      const dep = store.rank(c.rankId)?.dept || 'Other';
      depts[dep] = depts[dep] || { days: 0, nc: 0, uncertain: 0 };
      depts[dep].days += s.days; depts[dep].nc += s.ncDays;
      depts[dep].uncertain += s.uncertainDays;
    });

    const ct = NV.CT.data(), vessel = store.data.vessel, P = ct.config.profiles;
    const now = NV.CT.nowMin();
    const inUS = (vessel.usWaters || []).some((p) => p.active !== false && NV.CT.isoToMin(p.start) <= now && now < NV.CT.isoToMin(p.end));
    const defaultRegime = reviewSelection || (P.STCW.enabled ? 'STCW' : P.MLC.enabled ? (P.MLC.formulation === 'WORK_MAX' ? 'MLC_WORK' : 'MLC_REST') : P.CUSTOM?.enabled ? 'CUSTOM' : 'STCW');
    const overview = (label, value, ic, href, status = '') => `<a class="dash-config-item dash-config-link" href="${esc(href)}"><span class="dash-config-icon">${icon(ic)}</span><span><small>${esc(label)}</small><b>${esc(value)}</b>${status ? `<em>${esc(status)}</em>` : ''}</span></a>`;
    const trendFrom = D.add(T, -29), trendDates = D.range(trendFrom, T);
    const trendDays = trendDates.map((date) => ({ date, compliant: 0, noncompliant: 0, pending: 0, notApplicable: 0 }));
    const evidenceCache = new Map(), assessedCrew = [];
    for (const c of crew) {
      const ev = NV.evaluate(c, trendFrom, T);
      trendDays.forEach((point) => { const r = ev[point.date]; if (!r || r.off) return; const status = NV.dashboardDayStatus(c, point.date, r, evidenceCache); if (status === 'COMPLIANT') point.compliant++; else if (status === 'NON_COMPLIANT') point.noncompliant++; else if (status === 'NOT_APPLICABLE') point.notApplicable++; else point.pending++; if (point.date === D.add(T, -1)) assessedCrew.push({c,r,status}); });
    }
    const count = (status) => assessedCrew.filter((x) => x.status === status).length;
    const compliant = count('COMPLIANT'), noncompliant = count('NON_COMPLIANT'), pending = count('PENDING'), notApplicable = count('NOT_APPLICABLE');
    const verifiedTotal = compliant + noncompliant, pct = verifiedTotal ? Math.round(compliant * 1000 / verifiedTotal) / 10 : null;
    const rangeStart = NV.CT.dayStart(D.add(T, -6)), rangeEnd = NV.CT.dayEnd(T);
    const marks = (vessel.usWaters || []).filter((p) => p.active !== false && NV.CT.isoToMin(p.end) > rangeStart && NV.CT.isoToMin(p.start) < rangeEnd).map((p) => {
      const a = Math.max(rangeStart, NV.CT.isoToMin(p.start)), b = Math.min(rangeEnd, NV.CT.isoToMin(p.end));
      return `<span style="left:${((a-rangeStart)*100/(rangeEnd-rangeStart)).toFixed(3)}%;width:${((b-a)*100/(rangeEnd-rangeStart)).toFixed(3)}%" title="${esc(NV.CT.fmtLocal(a))} – ${esc(NV.CT.fmtLocal(b))}"></span>`;
    }).join('');
    const recentRecords = [...ct.ncs].filter((n) => n.start).sort((a,b) => String(b.detectedAt || b.start).localeCompare(String(a.detectedAt || a.start))).slice(0,5);

    // overtime: crew with overtime switched on; hours worked today above the basic hours for the day type
    const otCrewAll = onboard.filter((c) => c.overtimeEnabled);
    const otRows = otCrewAll.map((c) => { const sv = store.dayValue(c, T); const w = sv ? S.work(sv) : 0; return { c, ot: Math.max(0, w - (NV.dayType(c, T).basic || 0)) }; });
    const otToday = otRows.reduce((a, x) => a + x.ot, 0), otPeople = otRows.filter((x) => x.ot > 0).length;
    const otMonth = otCrewAll.reduce((a, c) => a + NV.overtimeMonth(c, y, m).rows.filter((r) => r.date <= T).reduce((b, r) => b + r.ot, 0), 0);
    const fh = (v) => (Math.round(v * 10) / 10).toString().replace(/\.0$/, '');

    // attendance today (check-in board)
    const attRows = onboard.map((c) => NV.att ? NV.att.status(store.att(c.id, T)) : 'none');
    const attIn = attRows.filter((x) => x === 'working' || x === 'break').length, attOut = attRows.filter((x) => x === 'out').length;
    const attNone = attRows.length - attIn - attOut, present = attIn + attOut;
    const openNC = ct.ncs.filter((x) => !['CLOSED', 'SUPERSEDED'].includes(x.status)).length;

    const root = NV.mount(`
      <div class="dash-clean">
      <div class="dash-kpis5 mb">
        ${kpi('onboard', 'users', 'blue', onboard.length, 'Crew on board', `${wk.length} watchkeepers`)}
        <a class="card kpi kpi-link" href="#/attendance" title="Open attendance"><div class="kpi-icon green">${icon('calendar')}</div><div><div class="kpi-val">${present}</div><div class="kpi-lbl">Present today</div><div class="kpi-foot">${attIn} checked in · ${attOut} out</div></div></a>
        <a class="card kpi kpi-link" href="#/overtime" title="Open overtime"><div class="kpi-icon amber">${icon('timer')}</div><div><div class="kpi-val">${fh(otToday)} hrs</div><div class="kpi-lbl">Overtime (today)</div><div class="kpi-foot">${otPeople} of ${otCrewAll.length} overtime crew</div></div></a>
        ${kpi('nc', 'alert', ncDays ? 'red' : 'green', ncDays, 'NC days this month', `${openNC} open N/C records`)}
        ${kpi('compliance', 'shieldCheck', noncompliant ? 'red' : 'green', compliant, 'Compliant crew', `${pending} pending`)}
      </div>

      <div class="dash-row">
        <section class="card dash-panel">
          <div class="card-h"><h3>Live compliance</h3><span class="sub">${esc(D.fmt(D.add(T, -1)))}</span><a href="#/compliance" class="small">View details →</a></div>
          <div class="dash-figs dash-tri">
            <div><span class="dash-fig-ic ok">${icon('check')}</span><b>${compliant}</b><small>Compliant</small></div>
            <div><span class="dash-fig-ic bad">${icon('alert')}</span><b>${noncompliant}</b><small>Non-compliant</small></div>
            <div><span class="dash-fig-ic warn">${icon('clock')}</span><b>${pending}</b><small>Pending / unverified</small></div>
          </div>
        </section>
        <section class="card dash-panel">
          <div class="card-h"><h3>Overtime</h3><span class="sub">${esc(D.fmt(T))}</span><a href="#/overtime" class="small">View details →</a></div>
          <div class="dash-figs dash-tri">
            <div><span class="dash-fig-ic">${icon('users')}</span><b>${otPeople}</b><small>Crew in overtime today</small></div>
            <div><span class="dash-fig-ic warn">${icon('timer')}</span><b>${fh(otToday)} hrs</b><small>Overtime today</small></div>
            <div><span class="dash-fig-ic ok">${icon('calendar')}</span><b>${fh(otMonth)} hrs</b><small>This month so far</small></div>
          </div>
        </section>
      </div>
      </div>`);

    root.addEventListener('click', (e) => {
      const card = e.target.closest('[data-kpi]');
      if (card) { NV.router.go({ onboard: '/crew', watch: '/crew', nc: '/ncs', compliance: '/compliance', ending: '/crew' }[card.dataset.kpi] || '/dashboard'); return; }
      const tr = e.target.closest('[data-go]');
      if (tr) location.hash = tr.dataset.go;
    });

    /* ---------- KPI detail lists ---------- */
    const statusOf = (c) => perCrew.find((p) => p.c.id === c.id)?.today;
    const person = (c) => `<div class="name-cell">${NV.avatar(c.name)}<div><b>${esc(c.name)}</b><div class="small faint">${esc(c.nationality || '')}</div></div></div>`;
    const compliantChip = (r) => (!r ? '<span class="chip warn">Data unavailable</span>' : r.ncs.length
      ? `<span class="chip danger" title="${esc(r.ncs.map((x) => x.msg).join('\n'))}">${icon('alert')}${r.ncs.length} NC</span>${r.regulatoryPending ? ' <span class="chip warn">Regulatory Validation Pending</span>' : r.dq ? ' <span class="chip warn">Data quality</span>' : ''}`
      : r.regulatoryPending ? '<span class="chip warn">Regulatory Validation Pending</span>' : r.dq || r.unknown > 0 ? '<span class="chip warn">Data quality</span>' : '<span class="chip ok">' + icon('check') + 'Compliant</span>');
    const table = (head, rows, empty) => (rows.length
      ? `<div class="table-wrap"><table class="tbl compact"><thead><tr>${head.map((h) => `<th${h.startsWith('>') ? ' class="right"' : ''}>${h.replace(/^>/, '')}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
      : `<div class="empty" style="padding:28px">${esc(empty)}</div>`);
    const section = (title, count, html) => `<div class="kpi-sec"><h4>${esc(title)} <span class="chip">${count}</span></h4>${html}</div>`;

    function openDetail(key) {
      let title = '', sub = '', body = '';
      if (key === 'onboard') {
        title = 'Crew on board';
        sub = `${onboard.length} of ${crew.length} crew members are on board today · ${esc(D.fmtLong(T))}`;
        body = table(['Crew member', 'Rank', 'Department', 'Joined', 'Signs off', '>Days on board', 'Role', 'Today'],
          onboard.map((c) => {
            const t = store.termOn(c, T);
            return `<tr class="clickable" data-go="#/crew/${c.id}">
              <td>${person(c)}</td><td>${esc(store.rankName(c.rankId))}</td><td>${esc(store.rank(c.rankId)?.dept || '—')}</td>
              <td class="nowrap">${esc(D.fmt(t.from))}</td><td class="nowrap">${esc(D.fmt(t.to))}</td>
              <td class="right mono">${D.diff(t.from, T) + 1}</td>
              <td>${c.watchkeeper ? '<span class="chip primary">Watchkeeper</span>' : '<span class="chip">Day worker</span>'}</td>
              <td>${compliantChip(statusOf(c))}</td></tr>`;
          }), 'Nobody is on board today.');
        const others = crew.filter((c) => !store.onboard(c, T));
        if (others.length) body += section('Not on board', others.length, table(['Crew member', 'Rank', 'Status', 'Next / last term'],
          others.map((c) => { const t = store.currentTerm(c); return `<tr class="clickable" data-go="#/crew/${c.id}"><td>${person(c)}</td><td>${esc(store.rankName(c.rankId))}</td><td>${NV.statusChip(store.status(c))}</td><td class="nowrap">${t ? esc(D.fmt(t.from)) + ' – ' + esc(D.fmt(t.to)) : '—'}</td></tr>`; }), ''));
      } else if (key === 'watch') {
        title = 'Watchkeepers';
        sub = `${wk.length} watchkeeper${wk.length === 1 ? '' : 's'} and ${onboard.length - wk.length} day worker${onboard.length - wk.length === 1 ? '' : 's'} on board today`;
        const row = (c, which) => {
          const s = store.dayValue(c, T);
          return `<tr class="clickable" data-go="#/hours/${c.id}?date=${T}"><td>${person(c)}</td><td>${esc(store.rankName(c.rankId))}</td>
            <td>${NV.miniBar(s)}</td><td class="small">${esc(S.rangesText(s, (x) => x === which))}</td>
            <td class="right mono">${NV.hrs(S.work(s))} h</td><td>${compliantChip(statusOf(c))}</td></tr>`;
        };
        body = section('Watchkeepers', wk.length, table(['Crew member', 'Rank', "Today's schedule", 'Watch periods', '>Work', 'Today'], wk.map((c) => row(c, '2')), 'No watchkeepers on board today.'))
          + section('Day workers', onboard.length - wk.length, table(['Crew member', 'Rank', "Today's schedule", 'Duty periods', '>Work', 'Today'], onboard.filter((c) => !c.watchkeeper).map((c) => row(c, '1')), 'No day workers on board today.'));
      } else if (key === 'nc') {
        const list = recent.filter((x) => x.date >= ms);
        title = 'Non-conformity days this month';
        sub = `${list.length} day${list.length === 1 ? '' : 's'} with non-conformities in ${D.monthLabel(y, m)} (1st to today) · ${esc(NV.regimeLabel())}`;
        body = table(['Date', 'Crew member', 'Rank', 'Non-conformity', '>Min rest 24h', '>Rest 7 days'],
          list.map(({ c, date, r }) => `<tr class="clickable" data-go="#/hours/${c.id}?date=${date}">
            <td class="nowrap"><b>${esc(D.fmt(date))}</b><div class="small faint">${D.DOW[D.dow(date)]}</div></td>
            <td><b>${esc(c.name)}</b></td><td>${esc(store.rankName(c.rankId))}</td>
            <td class="small" style="color:var(--danger)">${r.ncs.map((x) => esc(x.msg)).join('<br>')}</td>
            <td class="right mono">${NV.hrs(r.rest24)} h</td><td class="right mono">${NV.hrs(r.rest7)} h</td></tr>`),
          'No non-conformities found this month; incomplete or pending assessments require review.');
      } else if (key === 'compliance') {
        title = 'Verified crew assessments';
        sub = `${esc(D.fmt(D.add(T,-1)))} · ${pct === null ? 'No verified applicable assessments' : pct + '% of ' + verifiedTotal + ' verified applicable assessments compliant'} · ${pending} pending · ${notApplicable} not applicable`;
        body = table(['Crew member', 'Rank', 'Assessment', 'Findings'], assessedCrew.map(({c,r,status}) => `<tr class="clickable" data-go="#/hours/${c.id}?date=${D.add(T,-1)}"><td>${person(c)}</td><td>${esc(store.rankName(c.rankId))}</td><td><span class="chip ${status === 'COMPLIANT' ? 'ok' : status === 'NON_COMPLIANT' ? 'danger' : 'warn'}">${esc(status === 'NOT_APPLICABLE' ? 'Not applicable' : status === 'NON_COMPLIANT' ? 'Non-compliant' : status === 'COMPLIANT' ? 'Compliant' : 'Pending / unverified')}</span></td><td class="small">${r.ncs.map((n)=>esc(n.msg)).join('<br>') || '—'}</td></tr>`), 'No crew on board for the last completed ship day.');
      } else if (key === 'ending') {
        title = 'Contracts ending';
        sub = `${ending.length} contract${ending.length === 1 ? '' : 's'} end within 30 days${joining.length ? ` · ${joining.length} crew member${joining.length === 1 ? '' : 's'} joining` : ''}`;
        body = section('Signing off within 30 days', ending.length, table(['Crew member', 'Rank', 'Joined', 'Signs off', '>Days left', ''],
          ending.map(({ c, t }) => { const n = D.diff(T, t.to); return `<tr class="clickable" data-go="#/crew/${c.id}?tab=terms"><td>${person(c)}</td><td>${esc(store.rankName(c.rankId))}</td>
            <td class="nowrap">${esc(D.fmt(t.from))}</td><td class="nowrap"><b>${esc(D.fmt(t.to))}</b></td>
            <td class="right mono">${n}</td><td><span class="chip ${n <= 7 ? 'danger' : 'warn'}">${n === 0 ? 'Today' : n <= 7 ? 'This week' : 'Soon'}</span></td></tr>`; }),
          'No contracts end in the next 30 days.'))
          + section('Joining', joining.length, table(['Crew member', 'Rank', 'Joins', 'Until', '>Days until joining'],
            joining.map((c) => { const t = store.currentTerm(c); return `<tr class="clickable" data-go="#/crew/${c.id}?tab=terms"><td>${person(c)}</td><td>${esc(store.rankName(c.rankId))}</td>
              <td class="nowrap"><b>${esc(D.fmt(t.from))}</b></td><td class="nowrap">${esc(D.fmt(t.to))}</td><td class="right mono">${D.diff(T, t.from)}</td></tr>`; }),
            'Nobody is due to join.'));
      }
      const dlg = NV.modal({
        title, wide: true,
        body: `<p class="muted small" style="margin:-4px 0 14px">${sub}</p>${body}<p class="small faint" style="margin-top:12px">Click a row to open the record.</p>`,
        actions: [{ label: 'Close', cls: 'primary' }],
      });
      dlg.body.addEventListener('click', (e) => {
        const tr = e.target.closest('[data-go]');
        if (!tr) return;
        dlg.close();
        location.hash = tr.dataset.go;
      });
    }
  };

  function kpi(key, ic, color, val, label, foot) {
    return `<button type="button" class="card kpi kpi-link" data-kpi="${key}" title="Open ${esc(label.toLowerCase())}">
      <div class="kpi-icon ${color}">${icon(ic)}</div>
      <div><div class="kpi-val">${val}</div><div class="kpi-lbl">${esc(label)}</div><div class="kpi-foot">${esc(foot)}</div></div>
      <span class="kpi-go">${icon('chevR')}</span></button>`;
  }
})();
