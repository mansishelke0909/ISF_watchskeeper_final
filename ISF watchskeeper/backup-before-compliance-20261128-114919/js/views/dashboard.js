/* Navium — Dashboard */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;

  NV.views.dashboard = () => {
    const T = D.today();
    const { y, m } = D.parts(T);
    const ms = D.monthStart(y, m);
    const crew = store.crewSorted();
    const onboard = crew.filter((c) => store.onboard(c, T));
    const wk = onboard.filter((c) => c.watchkeeper);
    const reg = NV.REGIMES[store.data.rules.active];
    NV.setTitle('Dashboard', `${store.data.vessel.name || 'Vessel'} · ${D.monthLabel(y, m)} overview`);

    // month-to-date compliance across the crew
    let days = 0, ncDays = 0;
    const recent = [];
    const perCrew = onboard.map((c) => {
      const s = NV.ncSummary(c, ms, T);
      days += s.days; ncDays += s.ncDays;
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
    const pct = days ? Math.round(((days - ncDays) / days) * 1000) / 10 : 100;
    const ending = crew
      .map((c) => ({ c, t: store.termOn(c, T) }))
      .filter((x) => x.t && D.diff(T, x.t.to) <= 30)
      .sort((a, b) => a.t.to.localeCompare(b.t.to));
    const joining = crew.filter((c) => store.status(c) === 'upcoming');

    // compliance by department
    const depts = {};
    perCrew.forEach(({ c, s }) => {
      const dep = store.rank(c.rankId)?.dept || 'Other';
      depts[dep] = depts[dep] || { days: 0, nc: 0 };
      depts[dep].days += s.days; depts[dep].nc += s.ncDays;
    });

    const root = NV.mount(`
      <div class="grid g5 mb">
        ${kpi('onboard', 'users', 'blue', onboard.length, 'Crew on board', `${crew.length} on the crew list`)}
        ${kpi('watch', 'eye', 'teal', wk.length, 'Watchkeepers', `${onboard.length - wk.length} day workers`)}
        ${kpi('nc', 'alert', ncDays ? 'red' : 'green', ncDays, 'NC days this month', `${days} crew-days assessed`)}
        ${kpi('compliance', 'shieldCheck', pct >= 95 ? 'green' : 'amber', pct + '%', 'Compliance rate', 'Month to date')}
        ${kpi('ending', 'calendar', ending.length ? 'amber' : 'blue', ending.length, 'Contracts ending', 'Within 30 days')}
      </div>
      ${(() => {
        // CrewTime live status (UI-002)
        const CT = NV.CT, ct = CT.data();
        const st = onboard.map((c) => CT.currentStatus(c).overall);
        const n = (k) => st.filter((x) => x === k).length;
        const now = CT.nowMin();
        const states = { working: 0, resting: 0, oncall: 0, unknown: 0 };
        onboard.forEach((c) => { const tl = CT.timeline(c, now - 1, now + 1, { now: now + 2 }); const x = tl.st[1]; if (CT.stateAt(c.id, now).state === 'WORKING' || x === CT.STATE.WORK) states.working++; else if (x === CT.STATE.ONCALL) states.oncall++; else if (x === CT.STATE.UNKNOWN) states.unknown++; else states.resting++; });
        const openLong = onboard.filter((c) => CT.sessions(c.id).some((s) => s.end === null && now - s.start > ct.config.openSessionLimit)).length;
        const ambiguous = ct.events.filter((e) => ct.proc[e.eventId]?.state === 'AMBIGUOUS').length;
        const devOk = CT.deviceHealth().healthy;
        const syncQ = (ct.syncOutbox || []).filter((x) => x.status !== 'ACKNOWLEDGED').length;
        const tile = (href, val, lbl, cls) => `<a class="stat ${cls}" href="${href}" style="text-decoration:none;color:inherit"><div class="v">${val}</div><div class="l">${esc(lbl)}</div></a>`;
        return `<div class="card mb"><div class="card-h"><h3>${icon('shieldCheck')} CrewTime — live compliance</h3><span class="sub">${esc(NV.regimeLabel())}</span><a class="btn sm" href="#/compliance">Open matrix</a></div>
          <div class="card-b"><div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
            ${tile('#/compliance', n('ACTUAL_NC'), 'Actual N/C now', n('ACTUAL_NC') ? 'bad' : '')}
            ${tile('#/compliance', n('IMMINENT_NC') + n('POTENTIAL_NC'), 'Predicted breaches', n('IMMINENT_NC') ? 'bad' : '')}
            ${tile('#/compliance', n('DATA_QUALITY'), 'Data quality', '')}
            ${tile('#/ncs', ct.ncs.filter((x) => x.status !== 'CLOSED').length, 'Open N/C records', '')}
            ${tile('#/approvals', CT.pendingApprovals().length, 'Waiting for approval', '')}
            ${tile('#/alerts', ct.alerts.filter((a) => !a.ack).length, 'Unacknowledged alerts', '')}
            ${tile('#/obligations', ct.obligations.filter((o) => o.status === 'OPEN').length, 'Open rest obligations', '')}
            ${tile('#/obligations', ct.restPlans.filter((p) => p.status === 'APPROVED' && !p.delivered).length, 'Rest plans in progress', '')}
          </div>
          <div class="stats mt" style="grid-template-columns:repeat(auto-fit,minmax(110px,1fr))">
            ${tile('#/events?tab=sessions', states.working, 'Working now', '')}${tile('#/compliance', states.resting, 'Resting', '')}${tile('#/records?tab=oncall', states.oncall, 'On call', '')}${tile('#/compliance', states.unknown, 'Unknown', states.unknown ? 'bad' : '')}
            ${tile('#/events', ambiguous, 'Missing / ambiguous scans', ambiguous ? 'bad' : '')}${tile('#/events?tab=sessions', openLong, 'Open sessions over limit', openLong ? 'bad' : '')}
            ${tile('#/events?tab=devices', devOk + ' / ' + ct.devices.length, 'Terminals healthy', devOk < ct.devices.length ? 'bad' : '')}${tile('#/health', syncQ, 'Waiting to sync', '')}
          </div>
          <p class="small muted mt">Rule package <span class="mono">${esc(ct.config.packageVersion)}</span> · ${ct.online ? 'ship–shore link up' : '<b>offline</b> — changes queued'}</p></div></div>`;
      })()}

      <div class="grid lay-main-side">
        <div class="card">
          <div class="card-h"><h3>Today's crew status</h3><span class="sub">${esc(D.fmtLong(T))}</span>
            <a class="btn sm" href="#/hours">${icon('clock')}Enter hours</a></div>
          <div class="card-b tight table-wrap">
            ${onboard.length ? `<table class="tbl compact">
              <thead><tr><th>Crew</th><th>Rank</th><th>Today's schedule</th><th class="right">Work</th><th class="right">Rest (24h)</th><th class="right">Rest (7d)</th><th>Status</th></tr></thead>
              <tbody>${perCrew.map(({ c, today: r }) => {
                const s = store.dayValue(c, T);
                return `<tr class="clickable" data-go="#/hours/${c.id}?date=${T}">
                  <td><div class="name-cell">${NV.avatar(c.name)}<div><b>${esc(c.name)}</b>${c.watchkeeper ? '<div class="small faint">Watchkeeper</div>' : ''}</div></div></td>
                  <td>${esc(store.rankName(c.rankId))}</td>
                  <td>${NV.miniBar(s)}</td>
                  <td class="right mono">${NV.hrs(r.work)} h</td>
                  <td class="right mono">${NV.hrs(r.rest24)} h</td>
                  <td class="right mono">${NV.hrs(r.rest7)} h</td>
                  <td>${r.ncs.length ? `<span class="chip danger" title="${esc(r.ncs.map((x) => x.msg).join('\n'))}">${icon('alert')}${r.ncs.length} NC</span>` : '<span class="chip ok">' + icon('check') + 'Compliant</span>'}</td>
                </tr>`;
              }).join('')}</tbody></table>` : NV.emptyState('users', 'No crew on board', 'Add crew members and service terms to begin recording hours.', '<a class="btn primary admin-only" href="#/crew/new">' + icon('plus') + 'Add crew</a>')}
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-h"><h3>Active regime${NV.selectedRegimes().length > 1 ? 's' : ''}</h3><a class="btn xs" href="#/admin/rules">Change</a></div>
            <div class="card-b">
              <div class="row" style="gap:12px;align-items:flex-start">
                <div class="kpi-icon blue" style="width:40px;height:40px;border-radius:10px;display:grid;place-items:center;background:var(--primary-soft);color:var(--primary)">${icon('shield')}</div>
                <div>${NV.selectedRegimes().map((k, i) => `<div${i ? ' style="margin-top:10px"' : ''}><b>${esc(NV.REGIMES[k].name)}</b>${i ? ' <span class="chip info" style="height:20px;font-size:11px">Second</span>' : ''}<p class="small muted" style="margin-top:3px">${esc(NV.REGIMES[k].rule)}</p></div>`).join('')}</div>
              </div>
            </div>
          </div>
          <div class="card">
            <div class="card-h"><h3>Compliance by department</h3><span class="sub">MTD</span></div>
            <div class="card-b">
              ${Object.keys(depts).length ? Object.entries(depts).map(([dep, v]) => {
                const p = v.days ? Math.round(((v.days - v.nc) / v.days) * 100) : 100;
                const col = p >= 95 ? 'var(--ok)' : p >= 85 ? 'var(--warn)' : 'var(--danger)';
                return `<div class="hbar"><span>${esc(dep)}</span><div class="track"><span style="width:${p}%;background:${col}"></span></div><b class="right mono">${p}%</b></div>`;
              }).join('') : '<p class="muted small">No data yet.</p>'}
            </div>
          </div>
        </div>
      </div>

      <div class="grid g2 mt">
        <div class="card">
          <div class="card-h"><h3>Recent non-conformities</h3><span class="sub">Last 30 days</span>
            <a class="btn xs" href="#/reports?type=nc">Full report</a></div>
          <div class="card-b tight table-wrap">
            ${recent.length ? `<table class="tbl compact"><tbody>${recent.slice(0, 8).map(({ c, date, r }) => `
              <tr class="clickable" data-go="#/hours/${c.id}?date=${date}">
                <td class="nowrap"><b>${esc(D.fmt(date))}</b><div class="small faint">${D.DOW[D.dow(date)]}${date > T ? ' · planned' : ''}</div></td>
                <td><b>${esc(c.name)}</b><div class="small faint">${esc(store.rankName(c.rankId))}</div></td>
                <td class="small" style="color:var(--danger)">${r.ncs.map((x) => esc(x.msg)).join('<br>')}</td>
              </tr>`).join('')}</tbody></table>` : NV.emptyState('shieldCheck', 'No non-conformities', 'All recorded hours comply with the active regime.')}
          </div>
        </div>
        <div class="card">
          <div class="card-h"><h3>Crew changes</h3><span class="sub">Sign-offs within 30 days &amp; joiners</span></div>
          <div class="card-b tight table-wrap">
            ${ending.length || joining.length ? `<table class="tbl compact"><tbody>
              ${ending.map(({ c, t }) => { const n = D.diff(T, t.to); return `<tr class="clickable" data-go="#/crew/${c.id}">
                <td><div class="name-cell">${NV.avatar(c.name)}<div><b>${esc(c.name)}</b><div class="small faint">${esc(store.rankName(c.rankId))}</div></div></div></td>
                <td class="nowrap">Signs off ${esc(D.fmt(t.to))}</td>
                <td class="right"><span class="chip ${n <= 7 ? 'danger' : 'warn'}">${n === 0 ? 'Today' : 'in ' + n + ' d'}</span></td></tr>`; }).join('')}
              ${joining.map((c) => { const t = store.currentTerm(c); return `<tr class="clickable" data-go="#/crew/${c.id}">
                <td><div class="name-cell">${NV.avatar(c.name)}<div><b>${esc(c.name)}</b><div class="small faint">${esc(store.rankName(c.rankId))}</div></div></div></td>
                <td class="nowrap">Joins ${esc(D.fmt(t.from))}</td>
                <td class="right"><span class="chip info">in ${D.diff(T, t.from)} d</span></td></tr>`; }).join('')}
            </tbody></table>` : NV.emptyState('calendar', 'No crew changes', 'No sign-offs or joiners in the next 30 days.')}
          </div>
        </div>
      </div>`);

    root.addEventListener('click', (e) => {
      const card = e.target.closest('[data-kpi]');
      if (card) { openDetail(card.dataset.kpi); return; }
      const tr = e.target.closest('[data-go]');
      if (tr) location.hash = tr.dataset.go;
    });

    /* ---------- KPI detail lists ---------- */
    const statusOf = (c) => perCrew.find((p) => p.c.id === c.id)?.today;
    const person = (c) => `<div class="name-cell">${NV.avatar(c.name)}<div><b>${esc(c.name)}</b><div class="small faint">${esc(c.nationality || '')}</div></div></div>`;
    const compliantChip = (r) => (r && r.ncs.length
      ? `<span class="chip danger" title="${esc(r.ncs.map((x) => x.msg).join('\n'))}">${icon('alert')}${r.ncs.length} NC</span>`
      : '<span class="chip ok">' + icon('check') + 'Compliant</span>');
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
          'No non-conformities this month — every recorded day complies.');
      } else if (key === 'compliance') {
        title = 'Compliance rate by crew member';
        sub = `${pct}% of ${days} crew-days comply month to date · ${esc(NV.regimeLabel())}`;
        const rows = perCrew.map(({ c, s }) => ({ c, s, p: s.days ? Math.round(((s.days - s.ncDays) / s.days) * 1000) / 10 : 100 }))
          .sort((a, b) => a.p - b.p || a.c.name.localeCompare(b.c.name));
        body = table(['Crew member', 'Rank', '>Days assessed', '>NC days', 'Compliance', 'Most frequent issue'],
          rows.map(({ c, s, p }) => {
            const col = p >= 95 ? 'var(--ok)' : p >= 85 ? 'var(--warn)' : 'var(--danger)';
            const top = Object.entries(s.byCode).sort((a, b) => b[1] - a[1])[0];
            return `<tr class="clickable" data-go="#/hours/${c.id}"><td>${person(c)}</td><td>${esc(store.rankName(c.rankId))}</td>
              <td class="right mono">${s.days}</td><td class="right mono">${s.ncDays}</td>
              <td style="min-width:170px"><div class="row" style="flex-wrap:nowrap;gap:8px"><div class="progress" style="flex:1"><span style="width:${p}%;background:${col}"></span></div><b class="mono" style="width:48px;text-align:right">${p}%</b></div></td>
              <td class="small">${top ? `${esc(NV.NC_SHORT[top[0]])} (${top[1]}×)` : '<span class="faint">—</span>'}</td></tr>`;
          }), 'No crew on board this month.');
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
    return `<button type="button" class="card kpi kpi-link" data-kpi="${key}" aria-haspopup="dialog" title="Show ${esc(label.toLowerCase())}">
      <div class="kpi-icon ${color}">${icon(ic)}</div>
      <div><div class="kpi-val">${val}</div><div class="kpi-lbl">${esc(label)}</div><div class="kpi-foot">${esc(foot)}</div></div>
      <span class="kpi-go">${icon('chevR')}</span></button>`;
  }
})();
