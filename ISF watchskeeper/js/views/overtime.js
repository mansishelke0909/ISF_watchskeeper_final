/* Navium — Overtime: today and month-to-date overtime per crew member */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;
  const st = { y: null, m: null };
  const fh = (v) => (Math.round(v * 10) / 10).toString().replace(/\.0$/, '');

  NV.views.overtime = () => {
    const T = D.today();
    if (st.y === null) ({ y: st.y, m: st.m } = D.parts(T));
    NV.setTitle('Overtime', 'Hours worked above the basic hours for each day');

    const render = () => {
      const { y, m } = st;
      const isCur = D.parts(T).y === y && D.parts(T).m === m;
      const last = isCur ? T : D.monthEnd(y, m);
      const crew = store.crewSorted().filter((c) => c.overtimeEnabled && (store.onboard(c, T) || NV.overtimeMonth(c, y, m).days));
      const rows = crew.map((c) => {
        const r = NV.overtimeMonth(c, y, m);
        const upto = r.rows.filter((x) => x.date <= last);
        const sv = store.dayValue(c, T);
        const today = isCur && sv ? Math.max(0, S.work(sv) - (NV.dayType(c, T).basic || 0)) : 0;
        return { c, today, worked: upto.reduce((a, x) => a + x.worked, 0), ot: upto.reduce((a, x) => a + x.ot, 0), days: upto.filter((x) => x.ot > 0).length };
      });
      const tot = (k) => rows.reduce((a, x) => a + x[k], 0);
      return `
        <div class="dash-kpis5 ot-kpis3 mb">
          <div class="card kpi"><div class="kpi-icon amber">${icon('timer')}</div><div><div class="kpi-val">${fh(tot('today'))} hrs</div><div class="kpi-lbl">Overtime today</div><div class="kpi-foot">${rows.filter((x) => x.today > 0).length} crew in overtime</div></div></div>
          <div class="card kpi"><div class="kpi-icon blue">${icon('calendar')}</div><div><div class="kpi-val">${fh(tot('ot'))} hrs</div><div class="kpi-lbl">Overtime this month so far</div><div class="kpi-foot">${esc(D.monthLabel(y, m))}</div></div></div>
          <div class="card kpi"><div class="kpi-icon teal">${icon('users')}</div><div><div class="kpi-val">${rows.length}</div><div class="kpi-lbl">Overtime crew</div><div class="kpi-foot">overtime switched on</div></div></div>
        </div>
        <div class="card">
          <div class="card-h"><h3>${icon('clock')} Overtime by crew member</h3>
            <button class="icon-btn sm" data-mnav="-1" aria-label="Previous month">${icon('chevL')}</button>
            <b style="min-width:130px;text-align:center">${esc(D.monthLabel(y, m))}</b>
            <button class="icon-btn sm" data-mnav="1" aria-label="Next month">${icon('chevR')}</button>
            <a class="btn sm" href="#/reports?type=otsum" title="Fixed and payable overtime">${icon('file')}Overtime report</a></div>
          <div class="card-b tight table-wrap">${rows.length ? `<table class="tbl compact">
            <thead><tr><th>Crew member</th><th>Rank</th><th class="right">Today</th><th class="right">Worked (month so far)</th><th class="right">Overtime (month so far)</th><th class="right">Days with overtime</th></tr></thead>
            <tbody>${rows.map(({ c, today, worked, ot, days }) => `<tr class="clickable" data-go="#/hours/${c.id}">
              <td><div class="name-cell">${NV.avatar(c.name)}<b>${esc(c.name)}</b></div></td>
              <td>${esc(store.rankName(c.rankId))}</td>
              <td class="right mono">${today > 0 ? `<span class="chip warn">${fh(today)} h</span>` : '—'}</td>
              <td class="right mono">${fh(worked)} h</td>
              <td class="right mono"><b>${fh(ot)} h</b></td>
              <td class="right mono">${days}</td></tr>`).join('')}</tbody></table>`
            : NV.emptyState('clock', 'No overtime crew', 'Switch overtime on in a crew member’s profile to track it here.')}</div>
        </div>`;
    };

    const root = NV.mount('<div data-ot></div>');
    const draw = () => { root.querySelector('[data-ot]').innerHTML = render(); };
    draw();
    root.addEventListener('click', (e) => {
      const nav = e.target.closest('[data-mnav]');
      if (nav) { st.m += +nav.dataset.mnav; if (st.m < 1) { st.m = 12; st.y--; } if (st.m > 12) { st.m = 1; st.y++; } draw(); return; }
      const tr = e.target.closest('[data-go]');
      if (tr) location.hash = tr.dataset.go;
    });
  };
})();
