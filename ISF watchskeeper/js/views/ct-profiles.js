/* Navium CrewTime — UI-013 Regulatory profiles
 * One card per profile; settings appear only when they apply; the limits in force are shown live from the
 * draft; every change needs a reason and an effective date and is kept in a history (SRC-050…053).
 */
(function () {
  'use strict';
  const { D, esc, icon, store } = NV;
  const CT = NV.CT;
  const PROFILES = ['STCW', 'MLC', 'US'];
  const hrs = (min) => (min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`);
  const DRILL = { COUNT_AND_ASSESS: 'Counted as work and assessed', COUNT_BUT_EXEMPT: 'Counted as work, exempt from the breach decision' };

  /** readable limits of one rule set */
  const limitsOf = (rs) => {
    const t = { REST_MIN_24H: 'Minimum rest in any 24 h', REST_MIN_7D: 'Minimum rest in any 7 days', WORK_MAX_24H: 'Maximum work in any 24 h', WORK_MAX_72H: 'Maximum work in any 72 h', WORK_MAX_7D: 'Maximum work in any 7 days' };
    const rows = rs.rules.map((r) => [t[r.code] || r.code, hrs(r.thr)]);
    if (rs.split) rows.push(['Rest periods in 24 h', `at most ${rs.split.max}${rs.para9 ? ' (3 under para 9)' : ''}, one of at least ${hrs(rs.split.block)}`], ['Interval between rest periods', `at most ${hrs(rs.split.gap)}`]);
    if (rs.para9) rows.push(['Weekly rest under para 9', 'may be 70 h, max 2 split days in 7, max 2 consecutive weeks']);
    rows.push(['Drills & emergencies', DRILL[rs.drill]], ['Breaks shorter than', `${rs.q} min count as work`]);
    return rows;
  };
  /** list of changed settings between two configurations */
  const diff = (a, b, p = '') => {
    const out = [];
    for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
      if (['packageVersion', 'packageReceived'].includes(k)) continue;
      const x = a?.[k], y = b?.[k], path = p ? `${p}.${k}` : k;
      if (x && y && typeof x === 'object' && typeof y === 'object') out.push(...diff(x, y, path));
      else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`${path.replace(/^profiles\./, '')}: ${JSON.stringify(x)} → ${JSON.stringify(y)}`);
    }
    return out;
  };

  NV.views.rules = (params, query = {}) => {
    NV.setTitle('Regulatory Profiles', 'Configure regulatory regimes, exceptions and vessel-specific rules');
    const ct = CT.data();
    const fromShore = ct.config.source === 'SHORE_PACKAGE';
    const ed = NV.can('edit') && !fromShore;
    const saved = NV.clone(ct.config);
    let draft = NV.clone(ct.config);
    let focusedProfile = ['STCW','MLC_REST','MLC_WORK','OCIMF','CUSTOM','US'].includes(query.focus) ? query.focus : 'STCW';
    const dis = ed ? '' : 'disabled';
    const v = store.data.vessel;

    const root = NV.mount(`
      ${fromShore ? `<div class="banner warn mb">${icon('lock')}<span>These profiles were distributed from shore in package <b>${esc(ct.config.packageVersion)}</b> and are <b>read-only onboard</b>. Changes come in a new signed package — see <a href="#/packages">Configuration & Sync</a>.</span></div>` : ''}
      ${ed ? '' : `<div class="banner info mb">${icon('lock')}<span><b>View only</b> — the Administrator or Master changes these settings.</span></div>`}
      <div class="card mb"><div class="card-h"><h3>${icon('shieldCheck')} Select regimes</h3><span class="sub" data-sum></span></div>
        <div class="card-b">
          <div class="rg-tiles" data-tiles></div>
          <div class="row mt" style="gap:8px;flex-wrap:wrap;align-items:center"><span class="small muted">Rule sets that will be calculated:</span><span class="row" style="gap:6px;flex-wrap:wrap" data-chips></span></div>
        </div></div>
      <div class="stack" style="gap:16px" data-profiles></div>
      ${ed ? `<div class="card mt pf-save" data-savebar><div class="card-b">
        <div class="row" style="gap:10px;align-items:center;margin-bottom:12px"><b data-dirty>No unsaved changes</b><span class="small muted" data-changes></span></div>
        <div class="pf-save-grid"><div class="field"><label>Reason for change *</label><input type="text" data-reason placeholder="e.g. Flag adopted STCW para 9 exceptions — circular ref. 7-052-1"></div>
          <div class="field"><label>Effective from</label><input type="date" data-eff value="${D.today()}"><span class="hint">Earlier rolling windows retain previous rules</span></div>
        <button class="btn primary" data-save disabled>${icon('save')}Save changes</button><button class="btn ghost" data-undo disabled>Reset</button></div></div></div>` : ''}
      <details class="card mt pf-more" data-ro><summary class="card-h"><h3>${icon('sliders')} Calculation & status settings</h3><span class="sub">apply to every profile</span></summary><div class="card-b" data-calc></div></details>
      <details class="card mt pf-more"><summary class="card-h"><h3>${icon('users')} Crew applicability</h3><span class="sub">who each rule applies to</span></summary><div class="card-b tight table-wrap" data-app></div></details>
      <details class="card mt pf-more"><summary class="card-h"><h3>${icon('list')} Change history</h3></summary><div class="card-b tight table-wrap" data-hist></div></details>`);

    const isDirty = () => JSON.stringify(draft) !== JSON.stringify(saved);
    NV.guard = () => (isDirty() ? 'Regulatory profile changes are not saved. Leave anyway?' : null);

    const sw = (k, on, label) => `<label class="switch"><input type="checkbox" data-k="${k}" ${on ? 'checked' : ''} ${dis}><span class="track"></span>${label}</label>`;
    const chk = (k, on, label) => `<label class="check"><input type="checkbox" data-k="${k}" ${on ? 'checked' : ''} ${dis}><span>${label}</span></label>`;
    const drillSel = (k, val) => `<div class="field"><label>Drills & emergencies</label><select data-k="${k}" ${dis}>${Object.entries(DRILL).map(([x, l]) => `<option value="${x}" ${x === val ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
    const num = (k, val, label, hint = '') => `<div class="field"><label>${label}</label><input type="number" min="0" step="1" data-k="${k}" value="${val}" ${dis}><span class="hint">${hint || '= ' + hrs(+val || 0)}</span></div>`;
    const limitsTable = (rs) => !rs ? '' : `<table class="tbl compact pf-limits"><tbody>${limitsOf(rs).map(([a, b]) => `<tr><td>${esc(a)}</td><td><b>${esc(b)}</b></td></tr>`).join('')}</tbody></table><div class="right"><button type="button" class="btn xs ghost" data-rule="${rs.id}">${icon('info')}Rule detail</button></div>`;

    /* ---------- regime picker (two at once) ---------- */
    const REG = {
      STCW: { name: 'IMO STCW 2010', sub: 'Watchkeepers & designated duties', ic: 'shield' },
      MLC_REST: { name: 'ILO Rest (MLC)', sub: 'Rest-hour based compliance', ic: 'users' },
      MLC_WORK: { name: 'ILO Work (MLC)', sub: 'Work-hour based compliance', ic: 'users' },
      OCIMF: { name: 'OCIMF', sub: 'Regulatory Validation Pending', ic: 'anchor' },
      CUSTOM: { name: 'Customised', sub: 'Stricter minimum rest and maximum work', ic: 'sliders' },
      US: { name: 'OPA90', sub: 'US tanker work-hour limits', ic: 'ship' },
    };
    const COMBOS = [['STCW', 'MLC_REST'], ['STCW', 'MLC_WORK'], ['STCW', 'US'], ['MLC_REST', 'US']];
    const regOn = (k, P = draft.profiles) => (k === 'STCW' ? P.STCW.enabled : k === 'US' ? P.US.enabled : k === 'CUSTOM' ? P.CUSTOM.enabled : P.MLC.enabled && P.MLC.formulation === (k === 'MLC_REST' ? 'REST_MIN' : 'WORK_MAX'));
    const setReg = (k, val) => {
      const P = draft.profiles;
      if (k === 'STCW') P.STCW.enabled = val;
      else if (k === 'CUSTOM') P.CUSTOM.enabled = val;
      else if (k === 'US') { P.US.enabled = val; if (val && !P.US.tanker.enabled && !P.US.stcwRest.enabled) P.US.tanker.enabled = P.US.stcwRest.enabled = true; }
      else if (val) { P.MLC.enabled = true; P.MLC.formulation = k === 'MLC_REST' ? 'REST_MIN' : 'WORK_MAX'; }
      else P.MLC.enabled = false;
    };
    const selected = () => Object.keys(REG).filter((k) => k !== 'OCIMF' && regOn(k));
    const regLabel = (keys) => keys.map((k) => REG[k].name).join(' + ');
    const drawPicker = () => {
      const sel = selected();
      root.querySelector('[data-tiles]').innerHTML = Object.entries(REG).filter(([k]) => !['OCIMF', 'US'].includes(k) || regOn(k) || k === focusedProfile).map(([k, r]) => {
        const on = sel.includes(k), focus = k === focusedProfile;
        const badge = ['US','OCIMF'].includes(k) ? '<span class="chip warn sm">Regulatory Validation Pending</span>' : `<span class="chip ${on ? 'ok' : ''} sm">${on ? 'Enabled' : 'Disabled'}</span>`;
        return `<button type="button" class="rg-tile ${focus ? 'on' : ''}" data-reg="${k}" aria-pressed="${focus}">
          <span class="rg-ic">${icon(r.ic)}</span><span class="rg-t"><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></span>
          ${badge}</button>`;
      }).join('');
    };

    const drawProfiles = () => {
      drawPicker();
      const P = draft.profiles;
      const sets = CT.ruleSets(draft);
      const rs = (id) => sets.find((x) => x.id === id);
      const card = (key, title, scope, body, extra = '') => `<div class="card pf ${P[key].enabled ? '' : 'pf-off'}" data-ro>
        <div class="card-h"><h3>${sw(`profiles.${key}.enabled`, P[key].enabled, esc(title))}</h3><span class="sub">${scope}</span>${extra}</div>
        ${P[key].enabled || key === 'STCW' ? `<div class="card-b">${!P[key].enabled ? '<p class="small muted">This profile is disabled; changes to its settings do not activate it.</p>' : ''}${body}</div>` : `<div class="card-b small muted">Not selected — switch on to calculate this profile.</div>`}</div>`;

      const stcw = card('STCW', 'STCW (as amended)', 'Reg. VIII/1 · Code A-VIII/1 — watchkeepers and designated safety, security and pollution-prevention duties', `
        <div class="pf-grid">
          <div>${limitsTable(rs('STCW_REST'))}</div>
          <div class="stack" style="gap:12px">
            ${chk('profiles.STCW.para9.adopted', P.STCW.para9.adopted, 'The flag State has adopted the <b>para 9 exceptions</b>')}
            ${P.STCW.para9.adopted ? `<div class="field"><label>Flag reference *</label><input type="text" data-k="profiles.STCW.para9.flagRef" value="${esc(P.STCW.para9.flagRef)}" placeholder="e.g. Marine Notice 7-052-1" ${dis}><span class="hint">Para 9 limits apply only inside an approved STCW flag exception (Exceptions page).</span></div>` : '<p class="small muted">Without para 9, rest is always at least 77 h in 7 days, in at most 2 periods.</p>'}
            ${drillSel('profiles.STCW.drill', P.STCW.drill)}
          </div></div>`);

      const ag = P.MLC.agreement, rest = P.MLC.formulation === 'REST_MIN';
      const mlc = card('MLC', 'ILO MLC 2006', 'Reg. 2.3 · Standard A2.3 — all seafarers', `
        <div class="pf-grid">
          <div>${limitsTable(rs(rest ? 'MLC_REST_MIN' : 'MLC_WORK_MAX'))}</div>
          <div class="stack" style="gap:12px">
            <div class="field"><label>Flag formulation</label>
              <div class="segmented pf-seg">${[['REST_MIN', 'Minimum hours of rest'], ['WORK_MAX', 'Maximum hours of work']].map(([x, l]) => `<button type="button" data-seg="profiles.MLC.formulation" data-val="${x}" class="${P.MLC.formulation === x ? 'on' : ''}" ${dis}>${l}</button>`).join('')}</div>
              <span class="hint">The flag State uses one formulation or the other — they are not cumulative.</span></div>
            ${chk('profiles.MLC.agreement.enabled', ag.enabled, 'Limits set by a <b>collective agreement</b> (A2.3 para 13)')}
            ${ag.enabled ? `<div class="form-grid">
              <div class="field full"><label>Agreement reference *</label><input type="text" data-k="profiles.MLC.agreement.reference" value="${esc(ag.reference)}" placeholder="e.g. ITF IBF CBA 2024 art. 7" ${dis}></div>
              ${rest ? num('profiles.MLC.agreement.restMin24', ag.restMin24, 'Minimum rest in 24 h (min)') + num('profiles.MLC.agreement.restMin7d', ag.restMin7d, 'Minimum rest in 7 days (min)')
                : num('profiles.MLC.agreement.workMax24', ag.workMax24, 'Maximum work in 24 h (min)') + num('profiles.MLC.agreement.workMax7d', ag.workMax7d, 'Maximum work in 7 days (min)')}
              <p class="small muted full">The agreement applies to the MLC profile only; STCW is still calculated with its own limits.</p></div>` : ''}
            ${drillSel('profiles.MLC.drill', P.MLC.drill)}
          </div></div>`);

      const usT = rs('US_TANKER_WORK'), usR = rs('US_STCW_REST');
      const us = card('US', 'US profile', esc(P.US.scopeNote), `
        <div class="banner warn mb">${icon('alert')}<span>The US profile applies specific US statutory and regulatory limits within their legal scope; OPA 90 is not a general work/rest formula.</span></div>
        <div class="row mb" style="gap:6px;flex-wrap:wrap"><span class="small muted">Vessel scope:</span>${v.isTanker ? '<span class="chip info sm">tanker</span>' : '<span class="chip sm">not a tanker</span>'}${v.beyondBoundary !== false ? '<span class="chip info sm">beyond the boundary line</span>' : '<span class="chip sm">inside the boundary line</span>'}<a class="small" href="#/admin/vessel">change on the Vessel page</a></div>
        <div class="pf-grid">
          <div class="stack" style="gap:10px">
            <label class="check"><input type="checkbox" data-k="profiles.US.tanker.enabled" ${P.US.tanker.enabled ? 'checked' : ''} ${!P.US.tanker.enabled || !ed ? 'disabled' : ''}><span><b>Tanker work-hour setting</b> — regulatory validation pending</span></label>
            ${usT ? limitsTable(usT) + drillSel('profiles.US.tanker.drill', P.US.tanker.drill) : ''}
            ${usT && !v.isTanker ? '<p class="small muted">Not applied: this vessel is not designated as a tanker.</p>' : ''}
          </div>
          <div class="stack" style="gap:10px">
            ${chk('profiles.US.stcwRest.enabled', P.US.stcwRest.enabled, '<b>US STCW rest rule</b> — 46 CFR 15.1111')}
            ${usR ? limitsTable(usR) + drillSel('profiles.US.stcwRest.drill', P.US.stcwRest.drill) : ''}
            ${usR && v.beyondBoundary === false ? '<p class="small muted">Not applied: the vessel operates inside the boundary line.</p>' : ''}
          </div></div>`);

      const custom = card('CUSTOM', 'Customised', 'Stricter limits, checked in addition to the selected statutory rules', `<div class="form-grid">${num('profiles.CUSTOM.minRest24', P.CUSTOM.minRest24, 'Minimum rest in 24 h (minutes)', 'At least 600')}${num('profiles.CUSTOM.minRest7d', P.CUSTOM.minRest7d, 'Minimum rest in 7 days (minutes)', 'At least 4620')}${num('profiles.CUSTOM.maxWork24', P.CUSTOM.maxWork24, 'Maximum work in 24 h (minutes)', 'At most 840')}${num('profiles.CUSTOM.maxWork7d', P.CUSTOM.maxWork7d, 'Maximum work in 7 days (minutes)', 'At most 4320')}</div>${limitsTable(rs('CUSTOM_REST_WORK'))}`);
      const preview = NV.clone(draft); preview.profiles.US.enabled = true; preview.profiles.US.tanker.enabled = true;
      const tankerRule = CT.ruleSets(preview).find(x => x.id === 'US_TANKER_WORK');
      const opa = `<section class="card pf opa-profile"><div class="card-h"><h3>${icon('ship')} OPA90 — Configuration</h3><span class="chip warn">Regulatory Validation Pending</span><span class="chip ${v.isTanker ? 'info' : ''}">${v.isTanker ? 'Tanker vessel' : 'Not Applicable: vessel not marked as tanker'}</span></div><div class="card-b"><div class="opa-grid"><div><h4>Applicability and vessel scope</h4><p class="small muted">Tanker vessel and manually recorded USA-waters periods are relevant to the proposed assessment. Applicability and the treatment of rolling windows across location changes require expert validation.</p><a class="btn sm" href="#/admin/vessel-schedule">${icon('calendar')}Vessel Schedule</a></div><div><h4>Work-hour limits under review</h4>${limitsTable(tankerRule)}<p class="small muted">These configured reference limits do not constitute an operational compliance result.</p></div><div><h4>Related settings</h4><p class="small muted">The US profile is independent of the IMO, MLC and Customised profiles. Unknown location is not treated as confirmed outside USA waters.</p>${!P.US.enabled && P.US.tanker.enabled && ed ? `<label class="check"><input type="checkbox" data-k="profiles.US.tanker.enabled" checked><span>Keep the existing tanker setting selected (pending validation)</span></label><p class="small muted">Clear this setting to enable the separate US STCW rest profile.</p>` : ''}<button type="button" class="btn sm" data-opa-confirm>Review activation</button></div></div></div></section>${us}`;
      const ocimf = `<section class="card pf"><div class="card-h"><h3>${icon('anchor')} OCIMF — Configuration</h3><span class="chip warn">Regulatory Validation Pending</span></div><div class="card-b"><p class="small muted">OCIMF requirements and their treatment of findings require independent validation. Activation and operational compliance decisions remain unavailable.</p></div></section>`;
      const mlcInfo = `<div class="banner info">Reviewing ${focusedProfile === 'MLC_WORK' ? 'ILO Work' : 'ILO Rest'}. The MLC profile uses one formulation at a time; use its formulation controls to change the active setting.</div>`;
      root.querySelector('[data-profiles]').innerHTML = focusedProfile === 'STCW' ? stcw : focusedProfile === 'CUSTOM' ? custom : focusedProfile === 'US' ? opa : focusedProfile === 'OCIMF' ? ocimf : mlcInfo + mlc;

      // summary chips (from the draft)
      root.querySelector('[data-chips]').innerHTML = sets.length ? sets.map((s) => `<span class="chip ${s.profile === 'STCW' ? 'primary' : s.profile === 'MLC' ? 'ok' : 'info'}" title="${esc(s.source)}">${esc(s.name)}</span>`).join('') : '<span class="chip danger">No rule set selected</span>';
      const sel = selected();
      root.querySelector('[data-sum]').innerHTML = `<b>${sel.length} regime${sel.length === 1 ? '' : 's'} selected</b>${sel.length ? ' — ' + esc(regLabel(sel)) : ''}${isDirty() ? ' · <span class="chip warn sm">not saved</span>' : ''}`;
    };

    const drawCalc = () => {
      root.querySelector('[data-calc]').innerHTML = `<div class="form-grid">
        ${num('restQ', draft.profiles.STCW.restQualifyMin, 'Short-break threshold (min)', 'Breaks shorter than this count as work')}
        ${num('attentionMargin', draft.attentionMargin, 'Attention margin (min)', 'Status ATTENTION when this close to a limit')}
        ${num('imminentLead', draft.imminentLead, 'Imminent warning (min)', `A predicted breach within ${hrs(draft.imminentLead)} is IMMINENT`)}
        ${num('horizon', draft.horizon, 'Prediction horizon (min)', `Plans are checked ${hrs(draft.horizon)} ahead`)}
        ${num('openSessionLimit', draft.openSessionLimit, 'Open work session limit (min)', `Data-quality alert after ${hrs(draft.openSessionLimit)} without WORK END`)}
        <div class="field"><label>Unrecorded past time</label><span class="hint">Treated as unknown; schedules and scans do not establish a complete work and rest record.</span></div>
      </div>`;
    };

    const drawState = () => {
      if (!ed) return;
      const d = isDirty();
      const ch = diff(saved, draft);
      root.querySelector('[data-dirty]').innerHTML = d ? `<span class="chip warn">${ch.length} unsaved change${ch.length === 1 ? '' : 's'}</span>` : 'No unsaved changes';
      root.querySelector('[data-changes]').textContent = ch.slice(0, 4).join(' · ') + (ch.length > 4 ? ' …' : '');
      root.querySelector('[data-save]').disabled = !d;
      root.querySelector('[data-undo]').disabled = !d;
      root.querySelector('[data-savebar]').classList.toggle('pf-dirty', d);
    };

    const drawApp = () => {
      const sets = CT.ruleSets(saved);
      const list = store.crewSorted().filter((c) => store.onboard(c, D.today()));
      root.querySelector('[data-app]').innerHTML = `<table class="tbl"><thead><tr><th>Crew on board</th><th class="center">Watchkeeper</th><th class="center">Designated duties</th>${sets.map((s) => `<th class="center small" title="${esc(s.name)}">${esc(s.short)}</th>`).join('')}</tr></thead><tbody>${list.map((c) => `<tr data-c="${c.id}"><td><b>${esc(c.name)}</b> <span class="small faint">${esc(store.rankName(c.rankId))}</span></td>
        <td class="center"><input type="checkbox" data-f="watchkeeper" ${c.watchkeeper ? 'checked' : ''} ${dis}></td><td class="center"><input type="checkbox" data-f="designatedDuties" ${c.designatedDuties ? 'checked' : ''} ${dis}></td>
        ${sets.map((s) => { const a = CT.applicability(s, c); return `<td class="center">${a.ok ? '<span class="chip ok sm">applies</span>' : `<span class="chip st-not_applicable sm" title="${esc(a.reason)}">n/a</span>`}</td>`; }).join('')}</tr>`).join('')}</tbody></table>
        <p class="small faint" style="padding:10px 16px">Hover “n/a” to see why. The Master, bosun or engineers with safety, security or pollution-prevention duties should be marked <b>Designated duties</b> so STCW applies to them.</p>`;
    };
    const drawHist = () => {
      const h = [...ct.configHistory].reverse();
      root.querySelector('[data-hist]').innerHTML = h.length ? `<table class="tbl"><thead><tr><th>Saved</th><th>By</th><th>Effective</th><th>Reason</th><th>Changes</th></tr></thead><tbody>${h.map((x) => `<tr><td class="small nowrap">${esc(CT.fmtLocal(CT.isoToMin(x.at)))}</td><td class="small">${esc(x.by)}</td><td class="small nowrap">${esc(x.effective ? D.fmt(x.effective) : '—')}</td><td class="small">${esc(x.reason)}</td><td class="small muted">${diff(x.before, x.after).map(esc).join('<br>') || '—'}</td></tr>`).join('')}</tbody></table>` : NV.emptyState('list', 'No changes yet', 'Saved changes are listed here with their reason and effective date.');
    };
    const drawAll = () => { drawProfiles(); drawCalc(); drawState(); };
    drawAll(); drawApp(); drawHist();
    if (query.focus === 'STCW' && query.section === 'manila') requestAnimationFrame(() => {
      const target = root.querySelector('[data-k="profiles.STCW.para9.adopted"]') || root.querySelector('[data-profiles] .pf');
      target?.scrollIntoView({ block: 'center' });
    });

    const set = (path, val) => { const ks = path.split('.'); let o = draft; ks.slice(0, -1).forEach((k) => (o = o[k])); o[ks.at(-1)] = val; };
    root.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.f) {
        const c = store.crew(t.closest('tr').dataset.c);
        const before = { rankId: c.rankId, watchkeeper: !!c.watchkeeper, designatedDuties: !!c.designatedDuties };
        c[t.dataset.f] = t.checked;
        CT.recordRole(c, before, D.today(), 'Regulatory profiles — crew applicability');
        store.save(); CT.syncNow(true); drawApp();
        return NV.toast(`${c.name}: ${t.dataset.f === 'watchkeeper' ? 'watchkeeper' : 'designated duties'} ${t.checked ? 'on' : 'off'}`);
      }
      const k = t.dataset.k;
      if (!k) return;
      let val = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Math.max(0, Math.round(+t.value || 0)) : t.value;
      if (val === true && ((k === 'profiles.US.tanker.enabled' && !saved.profiles.US.tanker.enabled) || (k === 'profiles.US.enabled' && !saved.profiles.US.enabled && draft.profiles.US.tanker.enabled))) { drawAll(); NV.toast('OPA90 activation is unavailable until regulatory validation is complete', 'warn'); return; }
      if (k === 'profiles.MLC.enabled' && val && ['MLC_REST','MLC_WORK'].includes(focusedProfile)) draft.profiles.MLC.formulation = focusedProfile === 'MLC_WORK' ? 'WORK_MAX' : 'REST_MIN';
      if (k === 'scheduleAsActual') val = val === 'true';
      if (k === 'restQ') PROFILES.forEach((p) => (draft.profiles[p].restQualifyMin = val));
      else set(k, val);
      const keepFocus = t.type === 'number' || t.type === 'text';
      if (keepFocus) { drawState(); drawProfiles(); } else drawAll();
    });
    root.addEventListener('input', (e) => { if (e.target.matches('[data-reason]')) delete e.target.dataset.auto; if (e.target.dataset.k && e.target.type === 'text') { set(e.target.dataset.k, e.target.value); drawState(); } });
    const suggestReason = () => {
      const r = root.querySelector('[data-reason]');
      if (r && (!r.value.trim() || r.dataset.auto)) { r.value = `Regime selection: ${regLabel(selected()) || 'none'}`; r.dataset.auto = '1'; }
    };
    root.addEventListener('click', (e) => {
      const rl = e.target.closest('[data-rule]');
      if (rl) return CT.ruleDetail(rl.dataset.rule);
      if (e.target.closest('[data-opa-confirm]')) return NV.modal({ title: 'OPA90 activation — Regulatory Validation Pending', body: '<p>OPA90 applicability, vessel scope and rolling-window transition rules must be independently validated before activation for operational decisions.</p><p>Review vessel details and recorded USA-waters periods. No rule will be activated by this confirmation.</p>', actions: [{ label: 'I understand', cls: 'primary' }] });
      const tile = e.target.closest('[data-reg]');
      if (tile) { focusedProfile = tile.dataset.reg; return drawAll(); }
      const combo = e.target.closest('[data-combo]');
      if (combo && ed) {
        const keys = combo.dataset.combo.split(',');
        ['STCW', 'US', 'MLC_REST'].forEach((k) => setReg(k, false));
        keys.forEach((k) => setReg(k, true));
        suggestReason(); drawAll();
        return NV.toast(`${regLabel(keys)} selected — press Save changes`);
      }
      const seg = e.target.closest('[data-seg]');
      if (seg && ed) { set(seg.dataset.seg, seg.dataset.val); return drawAll(); }
      if (e.target.closest('[data-undo]')) { draft = NV.clone(saved); NV.toast('Changes discarded'); return drawAll(); }
      if (!e.target.closest('[data-save]')) return;
      const reason = root.querySelector('[data-reason]').value.trim(), eff = root.querySelector('[data-eff]').value;
      const P = draft.profiles;
      if (![...PROFILES, 'CUSTOM'].some((p) => P[p].enabled)) return NV.toast('Select at least one profile', 'error');
      if (P.CUSTOM.enabled && (P.CUSTOM.minRest24 < 600 || P.CUSTOM.minRest24 > 1440 || P.CUSTOM.minRest7d < 4620 || P.CUSTOM.minRest7d > 10080 || P.CUSTOM.maxWork24 < 0 || P.CUSTOM.maxWork24 > 840 || P.CUSTOM.maxWork7d < 0 || P.CUSTOM.maxWork7d > 4320)) return NV.toast('Custom limits must stay within the statutory baseline and their window lengths', 'error');
      if (P.US.enabled && !P.US.tanker.enabled && !P.US.stcwRest.enabled) return NV.toast('Select at least one US rule set, or switch the US profile off', 'error');
      if (P.STCW.enabled && P.STCW.para9.adopted && !P.STCW.para9.flagRef.trim()) return NV.toast('Enter the flag reference for the para 9 exceptions', 'error');
      if (P.MLC.enabled && P.MLC.agreement.enabled && !P.MLC.agreement.reference.trim()) return NV.toast('Enter the collective agreement reference', 'error');
      if (reason.length < 5) { root.querySelector('[data-reason]').focus(); return NV.toast('Enter the reason for the change', 'error'); }
      if (!D.valid(eff)) return NV.toast('Choose the effective date', 'error');
      try { CT.changeConfig((c) => Object.assign(c, NV.clone(draft)), reason, eff); CT.save(); }
      catch (err) { return NV.toast(err.message, 'error'); }
      NV.guard = null;
      CT.syncNow(true);
      NV.refreshChrome();
      NV.toast('Regulatory profiles saved');
      NV.router.resolve(true);
    });
  };
})();
