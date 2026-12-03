/* Navium — Crew Listing & Crew editor */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;

  const listState = { q: '', rank: '', status: 'active', sort: 'rank', dir: 1 };

  /* ======================================================================
     CREW LISTING
     ====================================================================== */
  /** parse and validate a crew CSV (SRC-011); nothing is changed unless every row is valid */
  NV.importCrewCSV = (text) => {
    const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    const parse = (l) => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
    const head = parse(lines[0] || '').map((h) => h.toLowerCase());
    const col = (n) => head.indexOf(n);
    const errors = [], add = [], upd = [];
    ['payroll_no', 'name', 'rank', 'sign_on', 'sign_off'].forEach((n) => { if (col(n) < 0) errors.push(`Missing column “${n}”`); });
    if (errors.length) return { errors, add, upd };
    const seen = new Set();
    lines.slice(1).forEach((l, i) => {
      const v = parse(l), row = i + 2;
      const g = (n) => (col(n) >= 0 ? v[col(n)] || '' : '');
      const pn = g('payroll_no'), rank = store.data.ranks.find((r) => r.name.toLowerCase() === g('rank').toLowerCase());
      if (!pn) errors.push(`Row ${row}: payroll number is required`);
      if (seen.has(pn.toLowerCase())) errors.push(`Row ${row}: payroll number ${pn} appears twice`); seen.add(pn.toLowerCase());
      if (!g('name')) errors.push(`Row ${row}: name is required`);
      if (!rank) errors.push(`Row ${row}: unknown rank “${g('rank')}”`);
      if (!D.valid(g('sign_on')) || !D.valid(g('sign_off')) || g('sign_off') < g('sign_on')) errors.push(`Row ${row}: sign-on / sign-off must be valid dates (YYYY-MM-DD), sign-off not before sign-on`);
      if (g('date_of_birth') && !D.valid(g('date_of_birth'))) errors.push(`Row ${row}: date of birth must be YYYY-MM-DD`);
      const data = { payrollNo: pn, name: g('name').toUpperCase(), rankId: rank?.id, nationality: g('nationality'), dob: g('date_of_birth') || null, watchkeeper: /^y/i.test(g('watchkeeper')), designatedDuties: /^y/i.test(g('designated_duties')), from: g('sign_on'), to: g('sign_off') };
      const ex = store.data.crew.find((c) => (c.payrollNo || '').toLowerCase() === pn.toLowerCase());
      (ex ? upd : add).push({ ex, data });
    });
    const apply = () => {
      add.forEach(({ data: d }) => store.data.crew.push({ id: NV.uid('cr'), name: d.name, rankId: d.rankId, nationality: d.nationality, payrollNo: d.payrollNo, dob: d.dob, comments: '', watchkeeper: d.watchkeeper, designatedDuties: d.designatedDuties, overtimeEnabled: false, overtime: { basicWd: 8, basicSat: 4, basicSun: 0, basicHol: 0, fixedOT: 85, rate: 0, currency: '$', holidayListId: '' }, schedule: '', terms: [{ id: NV.uid('tm'), from: d.from, to: d.to }] }));
      upd.forEach(({ ex, data: d }) => { const before = { rankId: ex.rankId, watchkeeper: !!ex.watchkeeper, designatedDuties: !!ex.designatedDuties }; Object.assign(ex, { name: d.name, rankId: d.rankId, nationality: d.nationality || ex.nationality, dob: d.dob || ex.dob, watchkeeper: d.watchkeeper, designatedDuties: d.designatedDuties }); NV.CT.recordRole(ex, before, D.today(), 'Crew list import'); if (!ex.terms.some((t) => t.from === d.from)) ex.terms.push({ id: NV.uid('tm'), from: d.from, to: d.to }); });
      NV.CT.audit('CREW_LIST_IMPORTED', 'seafarers', '', { added: add.length, updated: upd.length });
    };
    return { errors, add, upd, apply };
  };
  NV.views.crewList = () => {
    NV.setTitle('Crew Listing', 'Manage crew members, service terms and default schedules');
    const T = D.today();
    const { y, m } = D.parts(T);
    const root = NV.mount(`
      <div class="toolbar">
        <a class="btn primary admin-only" href="#/crew/new">${icon('plus')}Add crew member</a>
        <button class="btn admin-only" data-act="rank">${icon('award')}Add rank</button>
        <button class="btn" data-act="export">${icon('download')}Export CSV</button>
        <button class="btn admin-only" data-act="import">${icon('upload')}Import CSV</button><input type="file" accept=".csv,text/csv" data-imp hidden>
        <span class="sep"></span>
        <div class="input-icon" style="width:260px">${icon('search')}<input type="search" placeholder="Search name, payroll no…" data-f="q" value="${esc(listState.q)}"></div>
        <select data-f="rank" style="width:180px">${NV.options(store.ranksSorted(), listState.rank, { blank: 'All ranks' })}</select>
        <select data-f="status" style="width:170px">
          ${[['active', 'On board & joining'], ['onboard', 'On board'], ['upcoming', 'Joining'], ['signedoff', 'Signed off'], ['all', 'Show all crew']].map(([v, l]) => `<option value="${v}" ${listState.status === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <span class="spacer"></span>
        <span class="muted small" data-count></span>
      </div>
      <div class="card"><div class="card-b tight table-wrap" data-table></div></div>`);

    const draw = () => {
      let rows = store.data.crew.map((c) => {
        const st = store.status(c);
        const t = store.currentTerm(c);
        const ncs = st === 'onboard' ? NV.ncSummary(c, D.monthStart(y, m), T).ncDays : 0;
        return { c, st, t, ncs, rank: store.rank(c.rankId) };
      });
      const q = listState.q.trim().toLowerCase();
      if (q) rows = rows.filter((r) => (r.c.name + ' ' + r.c.payrollNo + ' ' + (r.c.nationality || '')).toLowerCase().includes(q));
      if (listState.rank) rows = rows.filter((r) => r.c.rankId === listState.rank);
      if (listState.status === 'active') rows = rows.filter((r) => r.st !== 'signedoff');
      else if (listState.status !== 'all') rows = rows.filter((r) => r.st === listState.status);
      const key = {
        name: (r) => r.c.name, rank: (r) => r.rank?.order ?? 999, from: (r) => r.t?.from || '', to: (r) => r.t?.to || '',
        ncs: (r) => r.ncs, status: (r) => r.st,
      }[listState.sort];
      rows.sort((a, b) => { const x = key(a), z = key(b); return (x < z ? -1 : x > z ? 1 : 0) * listState.dir || a.c.name.localeCompare(b.c.name); });

      root.querySelector('[data-count]').textContent = `${rows.length} crew member${rows.length === 1 ? '' : 's'}`;
      const th = (k, l, cls = '') => `<th class="sortable ${cls}" data-sort="${k}">${l}${listState.sort === k ? (listState.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
      root.querySelector('[data-table]').innerHTML = rows.length ? `<table class="tbl">
        <thead><tr>${th('name', 'Name')}${th('rank', 'Position / Rank')}<th>Payroll no</th>${th('from', 'Start date')}${th('to', 'End date')}<th class="center">WK</th><th class="center">OT</th><th>Credential</th><th>Now</th>${th('status', 'Status')}${th('ncs', 'NCs (MTD)', 'right')}<th></th></tr></thead>
        <tbody>${rows.map(({ c, st, t, ncs, rank }) => `
          <tr class="clickable" data-id="${c.id}">
            <td><div class="name-cell">${NV.avatar(c.name)}<div><b>${esc(c.name)}</b><div class="small faint">${esc(c.nationality || '')}${(NV.ageOn(c, T) ?? 99) < 18 ? ' · <span class="chip warn" style="height:18px;font-size:11px">Under 18</span>' : ''}</div></div></div></td>
            <td>${esc(rank?.name || '—')}<div class="small faint">${esc(rank?.dept || '')}</div></td>
            <td class="mono">${esc(c.payrollNo || '—')}</td>
            <td class="nowrap">${esc(D.fmt(t?.from))}</td>
            <td class="nowrap">${esc(D.fmt(t?.to))}</td>
            <td class="center">${c.watchkeeper ? `<span style="color:var(--ok)">${icon('check')}</span>` : '<span class="faint">—</span>'}</td>
            <td class="center">${c.overtimeEnabled ? `<span style="color:var(--ok)">${icon('check')}</span>` : '<span class="faint">—</span>'}</td>
            <td class="small">${esc(NV.CT.credentialLabel(c))}</td>
            <td class="small">${st !== 'onboard' ? '<span class="faint">—</span>' : NV.CT.stateAt(c.id, NV.CT.nowMin()).state === 'WORKING' ? '<span class="chip primary sm">working</span>' : '<span class="chip sm">resting</span>'}</td>
            <td>${NV.statusChip(st)}</td>
            <td class="right">${st === 'onboard' ? (ncs ? `<span class="chip danger">${ncs}</span>` : '<span class="chip ok">0</span>') : '<span class="faint">—</span>'}</td>
            <td class="actions">
              <button class="icon-btn sm" data-act="hours" title="Enter work/rest hours">${icon('clock')}</button>
              <button class="icon-btn sm" data-act="edit" title="View / edit crew">${icon('edit')}</button>
              <button class="icon-btn sm danger admin-only" data-act="del" title="Delete crew">${icon('trash')}</button>
            </td>
          </tr>`).join('')}</tbody></table>`
        : NV.emptyState('users', 'No crew found', store.data.crew.length ? 'Try changing the search or filters.' : 'Add the first crew member to get started.', `<a class="btn primary admin-only" href="#/crew/new">${icon('plus')}Add crew member</a>`);
    };
    draw();

    root.addEventListener('input', (e) => {
      const f = e.target.dataset.f;
      if (f) { listState[f] = e.target.value; draw(); }
    });

    root.querySelector('[data-imp]').onchange = async (ev) => {
      const f = ev.target.files[0]; ev.target.value = '';
      if (!f) return;
      const res = NV.importCrewCSV(await f.text());
      if (res.errors.length) return NV.modal({ title: 'Import refused — fix the file and try again', wide: true, body: `<p class="muted">Nothing was imported. ${res.errors.length} problem(s):</p><ul class="small">${res.errors.slice(0, 40).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`, actions: [{ label: 'Close', cls: 'primary' }] });
      if (!(await NV.confirm(`Import <b>${res.add.length}</b> new and update <b>${res.upd.length}</b> existing crew member(s)?`, { ok: 'Import' }))) return;
      res.apply(); store.save(); NV.toast(`Crew list imported: ${res.add.length} added, ${res.upd.length} updated`); NV.views.crewList();
    };
    root.addEventListener('click', async (e) => {
      const th = e.target.closest('[data-sort]');
      if (th) { const k = th.dataset.sort; listState.dir = listState.sort === k ? -listState.dir : 1; listState.sort = k; draw(); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'rank') { NV.rankModal(null, () => NV.views.crewList()); return; }
      if (act === 'export') {
        const rows = [['payroll_no', 'name', 'rank', 'nationality', 'date_of_birth', 'sign_on', 'sign_off', 'watchkeeper', 'designated_duties', 'credential']];
        store.crewSorted().forEach((c) => { const t = store.currentTerm(c); rows.push([c.payrollNo || '', c.name, store.rankName(c.rankId), c.nationality || '', c.dob || '', t?.from || '', t?.to || '', c.watchkeeper ? 'Y' : 'N', c.designatedDuties ? 'Y' : 'N', NV.CT.credentialLabel(c)]); });
        return NV.download(`crew-list-${D.today()}.csv`, NV.toCSV(rows), 'text/csv');
      }
      if (act === 'import') return root.querySelector('[data-imp]').click();
      const tr = e.target.closest('tr[data-id]');
      if (!tr) return;
      const c = store.crew(tr.dataset.id);
      if (act === 'del') {
        if (store.hasStatutoryRecords(c.id)) return NV.toast(`${c.name} has statutory records (hours, terminal events or N/Cs) that must be kept. End the service term to sign them off instead.`, 'error', 6000);
        const n = Object.keys(store.data.hours[c.id] || {}).length;
        if (await NV.confirm(`Delete <b>${esc(c.name)}</b>${n ? ` and ${n} recorded day${n === 1 ? '' : 's'} of hours` : ''}? This cannot be undone.`, { ok: 'Delete', danger: true, title: 'Delete crew member' })) {
          store.data.crew = store.data.crew.filter((x) => x.id !== c.id);
          delete store.data.hours[c.id]; store.data.users = store.data.users.filter((u) => u.crewId !== c.id); delete store.data.attendance[c.id];
          delete store.data.signoff[c.id];
          store.save();
          NV.toast(`${c.name} deleted`);
          draw();
        }
      } else if (act === 'hours') location.hash = '#/hours/' + c.id;
      else location.hash = '#/crew/' + c.id;
    });
  };

  /* ======================================================================
     CREW EDITOR  (Crew Details · Service Terms · Overtime · Individual
     Schedule · Official IMO/ILO Schedule)
     ====================================================================== */
  NV.views.crewEdit = (id, query = {}) => {
    const existing = id ? store.crew(id) : null;
    if (id && !existing) { NV.router.go('/crew', true); NV.toast('Crew member not found', 'error'); return; }
    const T = D.today();
    const firstRank = store.ranksSorted()[0];
    const c = existing ? NV.clone(existing) : {
      id: NV.uid('cr'), name: '', rankId: firstRank?.id || '', nationality: '', payrollNo: '', comments: '',
      watchkeeper: false, overtimeEnabled: false, schedule: '', dob: '',
      overtime: { basicWd: 8, basicSat: 4, basicSun: 0, basicHol: 0, fixedOT: 85, rate: 0, currency: '$', holidayListId: '' },
      terms: [{ id: NV.uid('tm'), from: T, to: D.add(T, 180) }],
    };
    let tab = query.tab || 'details';
    let dirty = false;
    const snapshot = JSON.stringify(c);
    const markDirty = () => { dirty = JSON.stringify(c) !== snapshot; saveBtn.classList.toggle('is-dirty', dirty); };
    NV.guard = () => (dirty ? 'You have unsaved changes to this crew member. Leave without saving?' : null);

    NV.setTitle(existing ? existing.name : 'Add New Crew Member', existing ? `${store.rankName(existing.rankId)} · Crew details & default schedule` : 'Add new crew details & configure default schedule');

    const root = NV.mount(`
      <div class="toolbar">
        <a class="btn ghost" href="#/crew">${icon('back')}Back</a>
        <span class="sep"></span>
        <button class="btn primary admin-only" data-act="save">${icon('save')}Save crew</button>
        <button class="btn admin-only" data-act="rank">${icon('award')}Add rank</button>
        <a class="btn admin-only" href="#/admin/holidays">${icon('calendar')}Holiday lists</a>
        <button class="btn admin-only" data-act="loadrank">${icon('refresh')}Load rank schedule</button>
        <span class="spacer"></span>
        ${existing ? `<a class="btn" href="#/hours/${c.id}">${icon('clock')}Work / rest hours</a>
          <button class="btn danger admin-only" data-act="del">${icon('trash')}Delete</button>` : ''}
      </div>
      <div class="card">
        <div class="tabs" data-tabs></div>
        <div class="card-b" data-body data-ro></div>
      </div>`);
    const saveBtn = root.querySelector('[data-act=save]');
    const tabsEl = root.querySelector('[data-tabs]');
    const body = root.querySelector('[data-body]');

    const TABS = [
      ['details', 'Crew Details', 'user'],
      ['terms', 'Service Terms', 'calendar'],
      ['overtime', 'Overtime', 'dollar'],
      ['schedule', 'Individual Schedule', 'clock'],
      ['official', 'Official IMO/ILO Schedule', 'table'],
    ];
    const drawTabs = () => {
      tabsEl.innerHTML = TABS.map(([k, l, ic]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}" ${k === 'overtime' && !c.overtimeEnabled ? 'disabled title="Enable overtime on the Crew Details tab"' : ''}>${icon(ic)}${l}</button>`).join('');
    };
    const draw = () => { drawTabs(); body.innerHTML = ''; ({ details, terms, overtime, schedule, official })[tab](); };

    /* ---------- tab: details ---------- */
    function details() {
      body.innerHTML = `<div class="form-grid" style="max-width:860px">
        <div class="field"><label>Full name *</label><input type="text" data-k="name" value="${esc(c.name)}" placeholder="e.g. DE JESUS ARUN" maxlength="80"><span class="err" data-err="name"></span></div>
        <div class="field"><label>Position / Rank *</label>
          <div class="row" style="flex-wrap:nowrap"><select data-k="rankId">${NV.options(store.ranksSorted(), c.rankId, { blank: 'Select rank…' })}</select>
          <button class="icon-btn admin-only" data-act="rank" title="Add rank" type="button">${icon('plus')}</button></div><span class="err" data-err="rankId"></span></div>
        <div class="field"><label>Payroll no</label><input type="text" data-k="payrollNo" value="${esc(c.payrollNo)}" maxlength="30"></div>
        <div class="field"><label>Nationality</label><input type="text" data-k="nationality" value="${esc(c.nationality)}" maxlength="40"></div>
        <div class="field"><label>Date of birth</label><input type="date" data-k="dob" value="${esc(c.dob || '')}" max="${T}">
          <span class="hint">${(NV.ageOn(c, T) ?? 99) < 18 ? `<b style="color:var(--warn)">Under 18 (age ${NV.ageOn(c, T)})</b> — MLC young-seafarer limits apply: max 8 h work a day, 40 h a week, no night work 00:00–05:00.` : 'Used for the MLC young-seafarer checks (under 18).'}</span></div>
        <div class="field full"><label>Comments</label><textarea data-k="comments" maxlength="500">${esc(c.comments)}</textarea></div>
        <div class="field full">
          <div class="row" style="gap:28px">
            <label class="switch"><input type="checkbox" data-k="watchkeeper" ${c.watchkeeper ? 'checked' : ''}><span class="track"></span>Watchkeeper</label>
            <label class="switch"><input type="checkbox" data-k="overtimeEnabled" ${c.overtimeEnabled ? 'checked' : ''}><span class="track"></span>Overtime enabled</label>
          </div>
          <span class="hint">Watchkeepers are officers in charge of a watch or ratings forming part of a watch. Enabling overtime unlocks the Overtime tab and overtime reports.</span>
        </div>
        ${existing ? '' : `<div class="field full"><div class="banner info">${icon('info')}<span>The first service term defaults to today for 180 days — adjust it on the <b>Service Terms</b> tab. The default schedule is taken from the selected rank unless an individual schedule is set.</span></div></div>`}
      </div>`;
    }

    /* ---------- tab: terms ---------- */
    function terms() {
      c.terms.sort((a, b) => a.from.localeCompare(b.from));
      body.innerHTML = `<div style="max-width:860px">
        <p class="muted mb">A crew member can have several service terms (contracts). Hours are only recorded and assessed on days within a service term.</p>
        <table class="tbl"><thead><tr><th>#</th><th>Sign-on (from)</th><th>Sign-off (to)</th><th class="right">Days</th><th>Status</th><th></th></tr></thead>
        <tbody>${c.terms.map((t, i) => {
          const st = t.from <= T && T <= t.to ? '<span class="chip ok">Current</span>' : t.from > T ? '<span class="chip info">Future</span>' : '<span class="chip">Completed</span>';
          return `<tr data-term="${i}"><td>${i + 1}</td>
            <td><input type="date" data-tk="from" value="${t.from}" class="input-sm"></td>
            <td><input type="date" data-tk="to" value="${t.to}" class="input-sm"></td>
            <td class="right mono">${D.valid(t.from) && D.valid(t.to) ? D.diff(t.from, t.to) + 1 : '—'}</td>
            <td>${st}</td>
            <td class="actions"><button class="icon-btn sm danger admin-only" data-act="delterm" title="Remove term" ${c.terms.length < 2 ? 'disabled' : ''}>${icon('trash')}</button></td></tr>`;
        }).join('')}</tbody></table>
        <div class="row mt"><button class="btn admin-only" data-act="addterm">${icon('plus')}Add service term</button><span class="err small" data-err="terms" style="color:var(--danger)"></span></div>
      </div>`;
    }

    /* ---------- tab: overtime ---------- */
    function overtime() {
      const o = c.overtime;
      const num = (k, step = 0.5) => `<input type="number" step="${step}" min="0" max="${k === 'fixedOT' ? 400 : k === 'rate' ? 100000 : 24}" data-ok="${k}" value="${o[k]}" class="input-sm right">`;
      body.innerHTML = `<div style="max-width:900px" class="stack">
        <div class="banner info">${icon('info')}<span>Navium generates monthly overtime summary reports from the values below. Hours worked above the basic-rate hours for the day count as overtime; overtime above the monthly fixed overtime is paid at the hourly rate. Fixed overtime is pro-rated for part months.</span></div>
        <table class="tbl" style="max-width:720px"><thead><tr><th></th><th class="right">Week days</th><th class="right">Saturdays</th><th class="right">Sundays</th><th class="right">Holidays</th></tr></thead>
          <tbody><tr><td><b>Hours paid at basic wage rate (per day)</b></td><td>${num('basicWd')}</td><td>${num('basicSat')}</td><td>${num('basicSun')}</td><td>${num('basicHol')}</td></tr></tbody></table>
        <div class="form-grid" style="max-width:720px">
          <div class="field"><label>Monthly fixed overtime hours</label>${num('fixedOT')}<span class="hint">Overtime hours that are part of the wage</span></div>
          <div class="field"><label>Hourly overtime rate</label>${num('rate', 0.01)}</div>
          <div class="field"><label>Currency</label><input type="text" data-ok="currency" value="${esc(o.currency)}" maxlength="5" class="input-sm"></div>
          <div class="field"><label>Holiday list</label><select data-ok="holidayListId" class="input-sm">${NV.options(store.data.holidayLists, o.holidayListId, { blank: 'None' })}</select>
            <span class="hint">Hours worked on days in the list are treated as overtime when they exceed the "Holidays" basic threshold.</span></div>
        </div>
        ${existing ? previewOT() : ''}
      </div>`;
    }
    function previewOT() {
      const { y, m } = D.parts(T);
      const r = NV.overtimeMonth(Object.assign({}, existing, { overtime: c.overtime, terms: c.terms }), y, m);
      return `<div class="card" style="max-width:720px;box-shadow:none"><div class="card-h"><h3>Preview — ${D.monthLabel(y, m)}</h3><span class="sub">using saved hours</span></div>
        <div class="card-b"><div class="stats">
          <div class="stat"><div class="v">${NV.hrs(r.worked)}</div><div class="l">Hours worked</div></div>
          <div class="stat"><div class="v">${NV.hrs(r.overtime)}</div><div class="l">Overtime hours</div></div>
          <div class="stat"><div class="v">${NV.hrs(r.billable)}</div><div class="l">Above fixed (${NV.hrs(r.fixed)})</div></div>
          <div class="stat"><div class="v">${esc(NV.money(r.amount, r.currency))}</div><div class="l">Overtime pay</div></div>
        </div></div></div>`;
    }

    /* ---------- tab: individual schedule ---------- */
    function schedule() {
      const rank = store.rank(c.rankId);
      const custom = !!c.schedule;
      body.innerHTML = `<div class="stack" style="max-width:1100px">
        <div class="row">
          <label class="switch"><input type="checkbox" data-custom ${custom ? 'checked' : ''}><span class="track"></span>Use an individual schedule for this crew member</label>
        </div>
        <p class="muted">${custom ? 'This schedule is used as the default for every day on board that has not been altered.' : `Currently using the <b>${esc(rank?.name || 'rank')}</b> default schedule. Switch on to customise.`}</p>
        <div data-ed></div>
      </div>`;
      NV.scheduleEditor(body.querySelector('[data-ed]'), {
        value: custom ? c.schedule : rank?.schedule || S.empty,
        readOnly: !custom || !NV.canEdit(),
        presets: custom ? [{ label: 'Load rank schedule', value: () => rank?.schedule }] : [],
        onChange: (v) => { c.schedule = v; markDirty(); },
      });
      body.querySelector('[data-custom]').onchange = (e) => {
        c.schedule = e.target.checked ? rank?.schedule || S.empty : '';
        markDirty(); schedule();
      };
    }

    /* ---------- tab: official schedule ---------- */
    function official() {
      const rank = store.rank(c.rankId);
      const sea = c.schedule || rank?.schedule || S.empty;
      const port = rank?.portSchedule || sea;
      const v = store.data.vessel;
      body.innerHTML = `<div class="stack" style="max-width:1100px">
        <p class="muted">Table of shipboard working arrangements (IMO/ILO format) for this crew member. Sea schedule is the ${c.schedule ? 'individual' : 'rank'} schedule; port schedule comes from the rank.</p>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th rowspan="2">Position / Rank</th><th colspan="2" class="center">Scheduled daily work hours at sea</th><th colspan="2" class="center">Scheduled daily work hours in port</th><th colspan="2" class="center">Total daily rest hours</th></tr>
          <tr><th>Watchkeeping</th><th>Non-watchkeeping duties</th><th>Watchkeeping</th><th>Non-watchkeeping duties</th><th class="right">At sea</th><th class="right">In port</th></tr></thead>
          <tbody><tr><td><b>${esc(rank?.name || '—')}</b><div class="small faint">${esc(c.name || '')}</div></td>
            <td>${S.rangesText(sea, (x) => x === '2')}</td><td>${S.rangesText(sea, (x) => x === '1')}</td>
            <td>${S.rangesText(port, (x) => x === '2')}</td><td>${S.rangesText(port, (x) => x === '1')}</td>
            <td class="right mono">${NV.hrs(S.rest(sea))}</td><td class="right mono">${NV.hrs(S.rest(port))}</td></tr></tbody></table></div>
        <div class="grid g2">
          <div><div class="label mb">At sea</div><div data-sea></div></div>
          <div><div class="label mb">In port</div><div data-port></div></div>
        </div>
        <p class="small faint">Vessel: ${esc(v.name)} · Flag: ${esc(v.flag)} · IMO: ${esc(v.imo)}. Printable versions are available under Reports → Rank Schedule.</p>
      </div>`;
      NV.hourBar(body.querySelector('[data-sea]'), { value: sea, readOnly: true, small: true });
      NV.hourBar(body.querySelector('[data-port]'), { value: port, readOnly: true, small: true });
    }

    /* ---------- validation & save ---------- */
    function validate() {
      const errs = {};
      if (!c.name.trim()) errs.name = 'Name is required';
      else if (store.data.crew.some((x) => x.id !== c.id && x.name.trim().toLowerCase() === c.name.trim().toLowerCase())) errs.name = 'A crew member with this name already exists';
      if (!store.rank(c.rankId)) errs.rankId = 'Select a rank';
      const ts = [...c.terms].sort((a, b) => a.from.localeCompare(b.from));
      for (let i = 0; i < ts.length; i++) {
        if (!D.valid(ts[i].from) || !D.valid(ts[i].to)) { errs.terms = 'Every service term needs valid dates'; break; }
        if (ts[i].from > ts[i].to) { errs.terms = `Term ${i + 1}: sign-off is before sign-on`; break; }
        if (i && ts[i].from <= ts[i - 1].to) { errs.terms = `Terms ${i} and ${i + 1} overlap`; break; }
      }
      const o = c.overtime;
      if (c.overtimeEnabled && ['basicWd', 'basicSat', 'basicSun', 'basicHol'].some((k) => !(o[k] >= 0 && o[k] <= 24))) errs.ot = 'Basic hours must be between 0 and 24';
      return errs;
    }
    function save() {
      c.name = c.name.trim().toUpperCase().replace(/\s+/g, ' ');
      const errs = validate();
      if (Object.keys(errs).length) {
        const firstTab = errs.name || errs.rankId ? 'details' : errs.terms ? 'terms' : 'overtime';
        if (tab !== firstTab) { tab = firstTab; draw(); }
        NV.$$('[data-err]', root).forEach((el) => (el.textContent = errs[el.dataset.err] || ''));
        NV.toast(Object.values(errs)[0], 'error');
        return;
      }
      // remove hours that now fall outside every term
      if (existing) {
        const map = store.data.hours[c.id] || {};
        const orphan = Object.keys(map).filter((d) => !store.onboard(c, d));
        orphan.forEach((d) => delete map[d]);
      }
      const idx = store.data.crew.findIndex((x) => x.id === c.id);
      const prev = idx >= 0 ? store.data.crew[idx] : null;
      if (prev) { c.roleHistory = prev.roleHistory; NV.CT.recordRole(c, { rankId: prev.rankId, watchkeeper: !!prev.watchkeeper, designatedDuties: !!prev.designatedDuties }, D.today(), 'Crew editor'); }
      if (idx >= 0) store.data.crew[idx] = c; else store.data.crew.push(c);
      store.save();
      dirty = false;
      NV.guard = null;
      NV.toast(`${c.name} saved`);
      if (!existing) NV.router.go('/crew/' + c.id + '?tab=' + tab, true);
      else NV.views.crewEdit(c.id, { tab });
    }

    /* ---------- events ---------- */
    root.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.k) {
        c[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
        if (t.dataset.k === 'overtimeEnabled') drawTabs();
      } else if (t.dataset.tk) {
        const i = +t.closest('[data-term]').dataset.term;
        c.terms[i][t.dataset.tk] = t.value;
      } else if (t.dataset.ok) {
        const k = t.dataset.ok;
        c.overtime[k] = ['currency', 'holidayListId'].includes(k) ? t.value : t.value === '' ? 0 : +t.value;
      } else return;
      markDirty();
    });
    root.addEventListener('change', (e) => { if (e.target.dataset.tk) terms(); });
    root.addEventListener('click', async (e) => {
      const tb = e.target.closest('[data-tab]');
      if (tb && !tb.disabled) { tab = tb.dataset.tab; draw(); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      if (act === 'save') save();
      else if (act === 'rank') NV.rankModal(null, (r) => { c.rankId = r.id; markDirty(); draw(); });
      else if (act === 'loadrank') {
        const rank = store.rank(c.rankId);
        if (!rank) return NV.toast('Select a rank first', 'warn');
        c.schedule = '';
        markDirty(); tab = 'schedule'; draw();
        NV.toast(`Default schedule reset to ${rank.name}`);
      } else if (act === 'addterm') {
        const last = [...c.terms].sort((a, b) => b.to.localeCompare(a.to))[0];
        const from = last ? D.add(last.to, 60) : T;
        c.terms.push({ id: NV.uid('tm'), from, to: D.add(from, 180) });
        markDirty(); terms();
      } else if (act === 'delterm') {
        const i = +e.target.closest('[data-term]').dataset.term;
        if (await NV.confirm('Remove this service term? Hours recorded in it will be deleted when you save.', { danger: true, ok: 'Remove' })) { c.terms.splice(i, 1); markDirty(); terms(); }
      } else if (act === 'del') {
        if (store.hasStatutoryRecords(c.id)) return NV.toast(`${existing.name} has statutory records (hours, terminal events or N/Cs) that must be kept. End the service term to sign them off instead.`, 'error', 6000);
        if (await NV.confirm(`Delete <b>${esc(existing.name)}</b> and all recorded hours? This cannot be undone.`, { ok: 'Delete', danger: true })) {
          store.data.crew = store.data.crew.filter((x) => x.id !== c.id);
          delete store.data.hours[c.id]; delete store.data.signoff[c.id]; store.data.users = store.data.users.filter((u) => u.crewId !== c.id); delete store.data.attendance[c.id];
          store.save(); NV.guard = null; dirty = false;
          NV.toast('Crew member deleted'); location.hash = '#/crew';
        }
      }
    });
    root.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } });
    draw();
  };
})();
