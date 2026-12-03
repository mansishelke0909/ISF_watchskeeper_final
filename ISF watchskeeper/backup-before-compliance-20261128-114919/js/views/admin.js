/* Navium — Admin: compliance rules, ranks, holiday lists, vessel & report info */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;

  /* ======================================================================
     RULES
     ====================================================================== */
  let viewRegime = null;
  const PRESETS = [
    ['stcw2010', 'iloWork', 'STCW 2010 + ILO Work (MLC)'],
    ['stcw2010', 'iloRest', 'STCW 2010 + ILO Rest (MLC)'],
    ['stcw2010', 'opa90', 'STCW 2010 + OPA 90'],
    ['iloFlex', 'opa90', 'ILO Rest (flexible) + OPA 90'],
  ];
  NV.views.rules = () => {
    const rules = store.data.rules;
    viewRegime = viewRegime || rules.active;
    NV.setTitle('Manage Rules Used to Check Compliance', 'Select up to two regimes; every day is checked against both');
    const root = NV.mount(`
      <div class="card mb">
        <div class="card-h"><h3>${icon('shieldCheck')} Active regimes</h3><span class="sub" data-label></span></div>
        <div class="card-b stack" style="gap:14px" data-ro>
          <div class="grid g3" style="gap:14px;align-items:end">
            <div class="field"><label>Primary regime</label><select data-sel="active">${Object.entries(NV.REGIMES).map(([k, r]) => `<option value="${k}">${esc(r.name)}</option>`).join('')}</select></div>
            <div class="field"><label>Second regime <span class="faint" style="font-weight:500">(optional)</span></label><select data-sel="second"></select></div>
            <div class="row admin-only"><button class="btn primary" data-apply>${icon('play')}Apply regimes</button></div>
          </div>
          <div class="row admin-only" style="gap:6px"><span class="small muted">Common combinations:</span>${PRESETS.map(([a, b, l], i) => `<button class="btn xs" data-preset="${i}">${esc(l)}</button>`).join('')}</div>
          <p class="small muted">With two regimes, a day is a non-conformity when it breaches <b>either</b> regime, and each breach names the regime it breaks (for example “OPA 90: more than 36 hrs work in a 72 hr period”). Typical uses: STCW for watchkeepers together with the MLC hours-of-work limits, or adding OPA 90 when trading to US waters.</p>
        </div>
      </div>
      <div class="regime-layout"><div class="regime-list" data-list></div><div data-detail data-ro></div></div>`);
    const selA = root.querySelector('[data-sel=active]'), selB = root.querySelector('[data-sel=second]');
    const fillSecond = (primary, current) => {
      selB.innerHTML = '<option value="">None</option>' + Object.entries(NV.REGIMES).filter(([k]) => k !== primary).map(([k, r]) => `<option value="${k}">${esc(r.name)}</option>`).join('');
      selB.value = current && current !== primary ? current : '';
    };

    const draw = () => {
      const keys = NV.selectedRegimes();
      root.querySelector('[data-label]').textContent = 'Currently: ' + NV.regimeLabel();
      selA.value = keys[0]; fillSecond(keys[0], keys[1] || '');
      root.querySelector('[data-list]').innerHTML = Object.entries(NV.REGIMES).map(([k, r]) => `<button data-reg="${k}" class="${k === viewRegime ? 'on' : ''}">${esc(r.name)}${k === keys[0] ? '<span class="chip ok">Primary</span>' : k === keys[1] ? '<span class="chip info">Second</span>' : ''}</button>`).join('');
      const r = NV.REGIMES[viewRegime];
      const p = NV.regimeParams(viewRegime);
      const editable = viewRegime === 'custom';
      const role = viewRegime === keys[0] ? 'primary' : viewRegime === keys[1] ? 'second' : '';
      const actions = role === 'primary' ? `<span class="chip ok">${icon('check')}Primary regime</span>`
        : role === 'second' ? `<span class="chip info">${icon('check')}Second regime</span><button class="btn sm admin-only" data-remove2>${icon('x')}Remove</button>`
          : `<button class="btn sm admin-only" data-make2>${icon('plus')}Add as second regime</button><button class="btn primary sm admin-only" data-activate>${icon('play')}Set as primary</button>`;
      root.querySelector('[data-detail]').innerHTML = `<div class="card">
        <div class="card-h"><h3>${esc(r.name)}</h3>${actions}</div>
        <div class="card-b stack">
          <div><b>${esc(r.intro)}</b><p class="muted" style="margin-top:6px">${esc(r.scope)}</p></div>
          <table class="tbl param-table" style="max-width:760px"><tbody>
            ${r.fixed ? r.fixed.map(([l, v]) => `<tr><td>${esc(l)}</td><td>${esc(v)}</td></tr>`).join('')
              : NV.PARAM_LABELS.map(([k, l, u]) => `<tr><td>${esc(l)}</td><td>${editable ? `<input type="number" min="0" max="${k.includes('7d') ? 168 : k === 'maxPeriods' ? 6 : 24}" step="${k === 'maxPeriods' ? 1 : 0.5}" data-p="${k}" value="${p[k]}"> ${u}` : p[k] ? `${p[k]} ${u}` : '<span class="faint">not checked</span>'}</td></tr>`).join('')}
          </tbody></table>
          <p class="muted">${esc(r.rule)}</p>
          ${r.manila || r.reduced ? `<div class="stack" style="gap:10px">
            ${r.manila ? `<label class="check"><input type="checkbox" data-mod="manila" ${rules.manila ? 'checked' : ''}>Allow Manila exceptions <span class="small faint">— weekly rest may be reduced to 70 hrs and daily rest split into up to 3 periods (STCW A-VIII/1.9)</span></label>` : ''}
            ${r.reduced ? `<label class="check"><input type="checkbox" data-mod="reduced" ${rules.reduced ? 'checked' : ''}>Allow reduced rest <span class="small faint">— STCW A-VIII/1 para 4: daily rest may be reduced to not less than 6 consecutive hours for no more than 2 days, with at least 70 hrs rest in 7 days</span></label>` : ''}
          </div>` : ''}
          <div class="banner info">${icon('info')}<span>Whatever the regimes, Navium also applies the MLC <b>young seafarer</b> limits to crew under 18, treats days marked <b>Emergency</b>, <b>Drill</b> or <b>Overriding operational conditions</b> as excepted, and reminds you of <b>compensatory rest</b> after call-outs. See the <a href="#/regulations">Regulations guide</a>.</span></div>
          <details><summary class="small" style="cursor:pointer;color:var(--primary);font-weight:600">How compliance is assessed</summary>
            <div class="small muted" style="margin-top:8px;line-height:1.6">
              Hours are recorded in half-hour blocks. For every day on board, Navium checks every rolling 24-hour, 72-hour and 7-day window ending in that day,
              so rest that spans midnight is assessed correctly. The split-rest rule (number of periods and one long period) is checked on 24-hour windows that end at each change between work and rest (so an overnight rest is never split at midnight),
              and every continuous stretch of work is compared with the maximum interval between rest periods. Days before joining are counted as rest.
              When two regimes are selected the day is assessed against each regime separately and the breaches are combined.
            </div></details>
        </div></div>`;
    };
    draw();

    const apply = async (a, b, ask = true) => {
      if (b === a) b = '';
      const label = [NV.REGIMES[a].name, b ? NV.REGIMES[b].name : ''].filter(Boolean).join(' + ');
      if (ask && !(await NV.confirm(`Use <b>${esc(label)}</b>? All hours will be re-assessed${b ? ' against both regimes' : ''}.`, { ok: 'Apply' }))) { draw(); return; }
      rules.active = a; rules.second = b || ''; store.save();
      NV.toast(`${label} applied`);
      draw();
    };
    selA.addEventListener('change', () => fillSecond(selA.value, selB.value));
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-reg]');
      if (b) { viewRegime = b.dataset.reg; draw(); return; }
      const keys = NV.selectedRegimes();
      if (e.target.closest('[data-apply]')) return apply(selA.value, selB.value);
      const pr = e.target.closest('[data-preset]');
      if (pr) { const [a, s2] = PRESETS[+pr.dataset.preset]; return apply(a, s2); }
      if (e.target.closest('[data-activate]')) return apply(viewRegime, keys[1] === viewRegime ? '' : keys[1] || '');
      if (e.target.closest('[data-make2]')) return apply(keys[0], viewRegime);
      if (e.target.closest('[data-remove2]')) return apply(keys[0], '');
    });
    root.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.mod) { rules[t.dataset.mod] = t.checked; store.save(); NV.toast('Rule setting saved'); }
      if (t.dataset.p) {
        const v = Math.max(0, +t.value || 0);
        rules.custom[t.dataset.p] = t.dataset.p === 'maxPeriods' ? Math.round(v) : v;
        store.save(); NV.toast('Customised regime updated');
      }
    });
  };

  /* ======================================================================
     RANKS
     ====================================================================== */
  NV.rankModal = (rank, onSaved) => {
    const isNew = !rank;
    const r = rank ? NV.clone(rank) : { id: NV.uid('rk'), name: '', dept: 'Deck', order: store.data.ranks.length, schedule: S.make([[8, 12, 1], [13, 17, 1]]), portSchedule: S.make([[8, 12, 1], [13, 17, 1]]) };
    let which = 'schedule';
    const m = NV.modal({
      title: isNew ? 'Add rank' : 'Edit rank — ' + rank.name, wide: true,
      body: `<div class="stack">
        <div class="form-grid">
          <div class="field"><label>Rank name *</label><input type="text" data-n value="${esc(r.name)}" maxlength="40" placeholder="e.g. 3rd Officer"></div>
          <div class="field"><label>Department</label><select data-d>${['Deck', 'Engine', 'Catering', 'Other'].map((x) => `<option ${x === r.dept ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        </div>
        <div class="tabs" style="padding:0"><button type="button" data-w="schedule" class="on">${icon('ship')}At sea (default)</button><button type="button" data-w="portSchedule">${icon('anchor')}In port</button></div>
        <div data-ed></div>
        <p class="small faint">The sea schedule is the default daily schedule for every crew member with this rank (unless they have an individual schedule). Click and drag to paint.</p>
      </div>`,
      actions: [{ label: 'Cancel', cls: 'ghost' }, {
        label: isNew ? 'Add rank' : 'Save rank', cls: 'primary', icon: 'save', onClick: (b) => {
          r.name = b.querySelector('[data-n]').value.trim();
          r.dept = b.querySelector('[data-d]').value;
          if (!r.name) { NV.toast('Enter a rank name', 'error'); return false; }
          if (store.data.ranks.some((x) => x.id !== r.id && x.name.toLowerCase() === r.name.toLowerCase())) { NV.toast('That rank already exists', 'error'); return false; }
          const i = store.data.ranks.findIndex((x) => x.id === r.id);
          if (i >= 0) store.data.ranks[i] = r; else store.data.ranks.push(r);
          store.save(); NV.toast(`Rank ${r.name} saved`);
          onSaved && onSaved(r);
        },
      }],
    });
    const mount = () => NV.scheduleEditor(m.body.querySelector('[data-ed]'), {
      value: r[which],
      presets: which === 'portSchedule' ? [{ label: 'Copy sea schedule', value: () => r.schedule }] : [],
      onChange: (v) => (r[which] = v),
    });
    mount();
    m.body.querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => {
      which = b.dataset.w;
      m.body.querySelectorAll('[data-w]').forEach((x) => x.classList.toggle('on', x === b));
      mount();
    }));
  };

  NV.views.ranks = () => {
    NV.setTitle('Ranks & Default Schedules', 'Positions on board and their default daily working arrangements');
    const root = NV.mount(`<div class="toolbar"><button class="btn primary admin-only" data-add>${icon('plus')}Add rank</button><span class="spacer"></span><span class="small muted">Use the arrows to set the order used in lists and reports.</span></div>
      <div class="card"><div class="card-b tight table-wrap" data-t></div></div>`);
    const draw = () => {
      const ranks = store.ranksSorted();
      const used = (id) => store.data.crew.filter((c) => c.rankId === id).length;
      root.querySelector('[data-t]').innerHTML = ranks.length ? `<table class="tbl"><thead><tr><th style="width:70px" class="admin-only">Order</th><th>Rank</th><th>Department</th><th>Default schedule at sea</th><th class="right">Work</th><th class="right">Rest</th><th class="right">Crew</th><th></th></tr></thead><tbody>
        ${ranks.map((r, i) => `<tr data-id="${r.id}">
          <td class="admin-only"><button class="icon-btn sm" data-mv="-1" ${i ? '' : 'disabled'} aria-label="Move up">${icon('chevU')}</button><button class="icon-btn sm" data-mv="1" ${i < ranks.length - 1 ? '' : 'disabled'} aria-label="Move down">${icon('chevD')}</button></td>
          <td><b>${esc(r.name)}</b></td><td>${esc(r.dept)}</td><td>${NV.miniBar(r.schedule)}</td>
          <td class="right mono">${NV.hrs(S.work(r.schedule))}</td><td class="right mono">${NV.hrs(S.rest(r.schedule))}</td><td class="right">${used(r.id)}</td>
          <td class="actions admin-only"><button class="icon-btn sm" data-edit title="Edit">${icon('edit')}</button><button class="icon-btn sm danger" data-del title="Delete">${icon('trash')}</button></td></tr>`).join('')}
      </tbody></table>` : NV.emptyState('award', 'No ranks', 'Add ranks such as Master, Chief Officer and AB.');
    };
    draw();
    root.addEventListener('click', async (e) => {
      if (e.target.closest('[data-add]')) return NV.rankModal(null, draw);
      const tr = e.target.closest('tr[data-id]');
      if (!tr) return;
      const r = store.rank(tr.dataset.id);
      const mv = e.target.closest('[data-mv]');
      if (mv) {
        const ranks = store.ranksSorted();
        const i = ranks.indexOf(r), j = i + +mv.dataset.mv;
        [ranks[i], ranks[j]] = [ranks[j], ranks[i]];
        ranks.forEach((x, k) => (x.order = k));
        store.save(); draw();
      } else if (e.target.closest('[data-del]')) {
        const n = store.data.crew.filter((c) => c.rankId === r.id).length;
        if (n) return NV.toast(`${r.name} is assigned to ${n} crew member${n === 1 ? '' : 's'} — reassign them first`, 'error', 4000);
        if (await NV.confirm(`Delete the rank <b>${esc(r.name)}</b>?`, { danger: true, ok: 'Delete' })) {
          store.data.ranks = store.data.ranks.filter((x) => x.id !== r.id); store.save(); draw(); NV.toast('Rank deleted');
        }
      } else if (NV.canEdit()) NV.rankModal(r, draw);
    });
  };

  /* ======================================================================
     HOLIDAY LISTS
     ====================================================================== */
  let curList = null;
  NV.views.holidays = () => {
    NV.setTitle('Holiday Lists', 'Public holidays used for overtime calculations');
    const root = NV.mount(`<div class="toolbar"><button class="btn primary admin-only" data-addlist>${icon('plus')}Add holiday list</button></div>
      <div class="split"><div class="card"><div class="card-h"><h3>Lists</h3></div><div class="list-nav" data-lists></div></div><div data-detail data-ro></div></div>`);
    const draw = () => {
      const lists = store.data.holidayLists;
      if (!lists.some((l) => l.id === curList)) curList = lists[0]?.id || null;
      root.querySelector('[data-lists]').innerHTML = lists.length ? lists.map((l) => {
        const users = store.data.crew.filter((c) => c.overtime?.holidayListId === l.id).length;
        return `<button data-list="${l.id}" class="${l.id === curList ? 'on' : ''}"><span style="flex:1"><b>${esc(l.name)}</b><small>${l.dates.length} dates · ${users} crew</small></span>${icon('chevR')}</button>`;
      }).join('') : '<p class="muted small" style="padding:16px">No holiday lists yet.</p>';
      const l = store.holidayList(curList);
      const det = root.querySelector('[data-detail]');
      if (!l) { det.innerHTML = `<div class="card">${NV.emptyState('calendar', 'No list selected', 'Create a holiday list, then add dates to it.')}</div>`; return; }
      const dates = [...l.dates].sort((a, b) => a.date.localeCompare(b.date));
      det.innerHTML = `<div class="card">
        <div class="card-h"><input type="text" data-rename value="${esc(l.name)}" maxlength="50" style="max-width:320px;font-weight:700" aria-label="List name">
          <span class="spacer"></span><button class="btn sm danger admin-only" data-dellist>${icon('trash')}Delete list</button></div>
        <div class="card-b">
          <div class="row mb admin-only" style="align-items:flex-end">
            <div class="field" style="width:180px"><label>Date</label><input type="date" data-nd></div>
            <div class="field" style="flex:1;min-width:200px"><label>Holiday name</label><input type="text" data-nn maxlength="60" placeholder="e.g. Christmas Day"></div>
            <button class="btn primary" data-adddate>${icon('plus')}Add date</button>
          </div>
          ${dates.length ? `<table class="tbl compact"><thead><tr><th>Date</th><th>Day</th><th>Holiday</th><th></th></tr></thead><tbody>
            ${dates.map((d) => `<tr data-date="${d.date}"><td class="nowrap">${esc(D.fmt(d.date))}</td><td>${D.DOW[D.dow(d.date)]}</td><td>${esc(d.name)}</td><td class="actions admin-only"><button class="icon-btn sm danger" data-deldate aria-label="Remove">${icon('trash')}</button></td></tr>`).join('')}
          </tbody></table>` : '<p class="muted">No dates in this list yet.</p>'}
        </div></div>`;
    };
    draw();
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-list]');
      if (b) { curList = b.dataset.list; draw(); return; }
      if (e.target.closest('[data-addlist]')) {
        const l = { id: NV.uid('hl'), name: 'New holiday list', dates: [] };
        store.data.holidayLists.push(l); curList = l.id; store.save(); draw();
        root.querySelector('[data-rename]')?.select();
        return;
      }
      const l = store.holidayList(curList);
      if (!l) return;
      if (e.target.closest('[data-adddate]')) {
        const d = root.querySelector('[data-nd]').value, n = root.querySelector('[data-nn]').value.trim();
        if (!D.valid(d)) return NV.toast('Choose a date', 'error');
        if (!n) return NV.toast('Enter the holiday name', 'error');
        if (l.dates.some((x) => x.date === d)) return NV.toast('That date is already in the list', 'error');
        l.dates.push({ date: d, name: n }); store.save(); draw(); NV.toast('Holiday added');
      } else if (e.target.closest('[data-deldate]')) {
        const d = e.target.closest('[data-date]').dataset.date;
        l.dates = l.dates.filter((x) => x.date !== d); store.save(); draw();
      } else if (e.target.closest('[data-dellist]')) {
        const users = store.data.crew.filter((c) => c.overtime?.holidayListId === l.id);
        if (await NV.confirm(`Delete <b>${esc(l.name)}</b>?${users.length ? ` ${users.length} crew member(s) using it will be set to “None”.` : ''}`, { danger: true, ok: 'Delete' })) {
          users.forEach((c) => (c.overtime.holidayListId = ''));
          store.data.holidayLists = store.data.holidayLists.filter((x) => x.id !== l.id);
          store.save(); draw(); NV.toast('Holiday list deleted');
        }
      }
    });
    root.addEventListener('change', (e) => {
      if (e.target.dataset.rename !== undefined) {
        const l = store.holidayList(curList);
        const v = e.target.value.trim();
        if (!v) { e.target.value = l.name; return; }
        l.name = v; store.save(); draw(); NV.toast('List renamed');
      }
    });
    root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-nn]')) root.querySelector('[data-adddate]').click(); });
  };

  /* ======================================================================
     VESSEL & REPORT INFO
     ====================================================================== */
  NV.views.vessel = () => {
    NV.setTitle('Vessel & Report Info', 'Details printed on every official record');
    const v = NV.clone(store.data.vessel), rp = NV.clone(store.data.report);
    const f = (obj, k, label, ph = '', full = false) => `<div class="field ${full ? 'full' : ''}"><label>${label}</label><input type="text" data-o="${obj}" data-k="${k}" value="${esc((obj === 'v' ? v : rp)[k])}" placeholder="${esc(ph)}" maxlength="160"></div>`;
    const root = NV.mount(`<div class="grid g2" style="align-items:start" data-ro>
      <div class="card"><div class="card-h"><h3>${icon('ship')} Vessel details</h3></div><div class="card-b"><div class="form-grid">
        ${f('v', 'name', 'Vessel name *', 'MV …')}${f('v', 'imo', 'IMO number', '7 digits')}
        ${f('v', 'flag', 'Flag')}${f('v', 'callSign', 'Call sign')}
        ${f('v', 'port', 'Port of registry')}${f('v', 'type', 'Vessel type')}
        ${f('v', 'gt', 'Gross tonnage')}${f('v', 'master', 'Master')}
        ${f('v', 'company', 'Company / manager', '', true)}
      </div>
      <h4 class="mt mb">CrewTime scope</h4>
      <div class="stack" style="gap:10px">
        <label class="check"><input type="checkbox" data-b="isTanker" ${v.isTanker ? 'checked' : ''}>Tanker — the US tanker work-hour limit (46 USC 8104) can apply</label>
        <label class="check"><input type="checkbox" data-b="beyondBoundary" ${v.beyondBoundary !== false ? 'checked' : ''}>Operates beyond the boundary line — the US STCW rest rule (46 CFR 15.1111) can apply</label>
        <div class="field"><label>Base ship’s time (before recorded clock changes)</label><select data-b="utcOffset">${Array.from({ length: 57 }, (_, i) => (i - 28) * 30 - 0).filter((m) => m >= -720 && m <= 840).map((m) => `<option value="${m}" ${m === NV.CT.baseOffset() ? 'selected' : ''}>${NV.CT.fmtOffset(m)}</option>`).join('')}</select>
          <span class="hint">Day-to-day zone changes are recorded under Work Records → Ship’s time.</span></div>
      </div></div></div>
      <div class="card"><div class="card-h"><h3>${icon('file')} Report info</h3></div><div class="card-b"><div class="form-grid">
        ${f('r', 'title', 'Hours record title', '', true)}
        <div class="field full"><label>Declaration printed on the hours record</label><textarea data-o="r" data-k="footer" maxlength="400">${esc(rp.footer)}</textarea></div>
        ${f('r', 'sig1', 'Signature box 1')}${f('r', 'sig2', 'Signature box 2')}
      </div></div></div>
    </div>
    <div class="row mt admin-only"><button class="btn primary" data-save>${icon('save')}Save details</button><span class="small muted" data-msg></span></div>`);
    let dirty = false;
    NV.guard = () => (dirty ? 'Vessel details have unsaved changes. Leave anyway?' : null);
    root.addEventListener('change', (e) => {
      const t = e.target;
      if (!t.dataset.b) return;
      v[t.dataset.b] = t.type === 'checkbox' ? t.checked : +t.value;
      dirty = true; root.querySelector('[data-save]').classList.add('is-dirty');
    });
    root.addEventListener('input', (e) => {
      const t = e.target;
      if (!t.dataset.o) return;
      (t.dataset.o === 'v' ? v : rp)[t.dataset.k] = t.value;
      dirty = true; root.querySelector('[data-save]').classList.add('is-dirty');
    });
    root.querySelector('[data-save]').onclick = () => {
      if (!v.name.trim()) return NV.toast('Vessel name is required', 'error');
      if (v.imo && !/^\d{7}$/.test(v.imo.trim())) return NV.toast('IMO number must be 7 digits', 'error');
      const before = store.data.vessel;
      const scope = ['isTanker', 'beyondBoundary', 'utcOffset'].filter((k) => before[k] !== v[k]);
      store.data.vessel = NV.clone(v); store.data.report = NV.clone(rp);
      if (scope.length) NV.CT.audit('VESSEL_SCOPE_CHANGED', 'vessel', '', Object.fromEntries(scope.map((k) => [k, { from: before[k], to: v[k] }])));
      store.save();
      dirty = false; root.querySelector('[data-save]').classList.remove('is-dirty');
      NV.toast('Vessel & report info saved');
    };
  };
})();
