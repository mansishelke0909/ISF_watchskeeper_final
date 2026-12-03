/* Navium — Manage crew working hours (time entry) */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;

  const COMMENTS = ['Port arrival', 'Port departure', 'Pilotage', 'Cargo operations', 'Bunkering', 'Mooring / unmooring', 'Emergency drill', 'Abandon ship / fire drill', 'Emergency', 'Machinery breakdown', 'Heavy weather', 'Anchor watch', 'Shifting berth', 'Inspection / audit', 'Training'];

  NV.views.hours = (id, query = {}) => {
    const T = D.today();
    const all = store.crewSorted();
    if (!all.length) {
      NV.setTitle('Work / Rest Hours', 'Manage crew working hours');
      NV.mount(`<div class="card">${NV.emptyState('users', 'No crew members yet', 'Add a crew member with a service term before recording hours.', `<a class="btn primary admin-only" href="#/crew/new">${icon('plus')}Add crew member</a>`)}</div>`);
      return;
    }
    let crew = id ? store.crew(id) : null;
    if (!crew) {
      crew = all.find((c) => store.onboard(c, T)) || all[0];
      NV.router.go('/hours/' + crew.id + (query.date ? '?date=' + query.date : ''), true);
      return;
    }
    let date = D.valid(query.date) ? query.date : store.onboard(crew, T) ? T : store.currentTerm(crew)?.from || T;
    let { y, m } = D.parts(date);
    let draft = S.empty, comment = '', exc = '', dirty = false, bar = null, showAll = true;

    NV.setTitle(NV.seesAll() ? 'Manage Crew Working Hours' : 'My Hours', `${crew.name} · ${store.rankName(crew.rankId)}`);
    NV.guard = () => (dirty ? `Unsaved hours for ${crew.name} on ${D.fmt(date)} will be lost. Leave anyway?` : null);

    const root = NV.mount(`
      <div class="toolbar hours-bar" data-toolbar>
        <button class="btn primary admin-only" data-act="save" title="Save hours (Ctrl+S)">${icon('save')}Save hours</button>
        <span class="sep admin-only"></span>
        <button class="btn admin-only" data-act="copy" title="Copy this day">${icon('copy')}Copy</button>
        <button class="btn admin-only" data-act="paste" title="Paste copied day">${icon('clipboard')}Paste</button>
        <button class="btn admin-only" data-act="apply" title="Apply this day to a date range">${icon('layers')}Apply to dates…</button>
        <details class="more-menu admin-only"><summary class="btn">More ${icon('chevD')}</summary><div class="more-pop">
          <button class="btn ghost" data-act="recall" title="Discard unsaved changes">${icon('refresh')}Undo changes</button>
          <button class="btn ghost" data-act="default" title="Reset this day to the default schedule">${icon('eraser')}Reset day to default</button>
          <button class="btn ghost sysadmin-only" data-act="import" title="Import hours from another crew member">${icon('import')}Import hours…</button>
        </div></details>
        <span class="small muted crew-only">To correct your hours, use “Something wrong in my record?” on your dashboard or contact the administrator.</span>
        <span class="spacer"></span>
        <button class="btn admin-only" data-act="lock"></button>
        <a class="btn" data-act="report">${icon('printer')}Record of hours</a>
      </div>

      <div class="grid lay-side-main">
        <div class="stack">
          <div class="card"><div class="card-b">
            <div class="field" ${NV.seesAll() ? '' : 'style="display:none"'}><label>Crew member</label>
              <select data-crew>${all.map((c) => `<option value="${c.id}" ${c.id === crew.id ? 'selected' : ''}>${esc(c.name)} — ${esc(store.rankName(c.rankId))}${store.status(c) === 'signedoff' ? ' (signed off)' : ''}</option>`).join('')}</select>
            </div>
            <div class="small muted mt" data-terms></div>
            <div class="small muted" data-sigs></div>
          </div></div>
          <div class="card"><div class="card-b">
            <div class="cal-head">
              <select data-cm style="flex:1">${NV.monthOptions(m)}</select>
              <select data-cy style="width:92px">${NV.yearOptions(y)}</select>
              <button class="icon-btn" data-nav="-1" aria-label="Previous month">${icon('chevL')}</button>
              <button class="icon-btn" data-nav="1" aria-label="Next month">${icon('chevR')}</button>
            </div>
            <div class="cal" data-cal></div>
            <button class="btn sm mt" data-act="today" style="width:100%">Today</button>
            <details class="legend-fold"><summary class="small muted">Colour key</summary><div class="legend">
              <span><i style="background:var(--st-normal)"></i>Normal</span><span><i style="background:var(--st-future)"></i>Future</span>
              <span><i style="background:var(--st-altered)"></i>Altered</span><span><i style="background:var(--st-nc)"></i>Occurred N/C</span>
              <span><i style="background:var(--st-future-alt)"></i>Future altered</span><span><i style="background:var(--st-future-nc)"></i>Future N/C</span>
              <span><i style="background:var(--st-excepted)"></i>Excepted (emergency/drill)</span><span><i style="background:var(--surface-3);border:1px solid var(--border)"></i>Not on board</span>
              <span>${icon('lock')}Signed-off</span>
            </div></details>
          </div></div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-h">
              <button class="icon-btn sm" data-day="-1" aria-label="Previous day">${icon('chevL')}</button>
              <h3 data-dayhead style="flex:0 1 auto"></h3>
              <button class="icon-btn sm" data-day="1" aria-label="Next day">${icon('chevR')}</button>
              <span class="spacer"></span><span data-daychip></span>
            </div>
            <div class="card-b stack" style="gap:14px">
              <div data-banner></div>
              <div class="row admin-only">${NV.paintModeHTML()}<span class="spacer"></span>
                <button class="btn sm" data-act="sea">${icon('ship')}Sea schedule</button>
                <button class="btn sm" data-act="port">${icon('anchor')}Port schedule</button>
                <button class="btn sm ghost" data-act="rest">${icon('x')}All rest</button>
              </div>
              <div data-bar></div>
              <div class="small muted" data-ranges></div>
              <div class="stats" data-stats></div>
              <div class="grid g2" style="gap:14px">
                <div class="field"><label>Non-conformities</label><div data-ncs></div></div>
                <div class="field admin-only"><label for="hrsComment">Comments to appear on official record form</label>
                  <input type="text" id="hrsComment" data-comment list="nvComments" maxlength="120" placeholder="e.g. Port arrival">
                  <datalist id="nvComments">${COMMENTS.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
                  <label for="hrsExc" style="margin-top:8px">Exception <span class="faint small" style="font-weight:500">(STCW A-VIII/1 para 3 · MLC A2.3)</span></label>
                  <select id="hrsExc" data-exc>
                    <option value="">None</option>
                    ${Object.entries(NV.EXCEPTIONS).map(([k, e]) => `<option value="${k}">${esc(e.label)}${e.exempt ? '' : ' — not exempt'}</option>`).join('')}
                  </select>
                  <span class="hint admin-only">Click and drag on the bar to alter hours. Click a block of the same type to set it back to rest. Use ← → to move between days.</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="card mt" ${NV.seesAll() ? '' : 'hidden'}>
        <div class="card-h"><h3 data-monthhead></h3>
          <label class="check small"><input type="checkbox" data-showall checked>Show days not on board</label>
        </div>
        <div class="card-b tight table-wrap" data-month></div>
      </div>`);

    NV.bindPaintMode(root);
    const $ = (s) => root.querySelector(s);
    const commentEl = $('[data-comment]');
    const excEl = $('[data-exc]');

    /* ---------- state helpers ---------- */
    const onboard = () => store.onboard(crew, date);
    const locked = () => store.isLocked(crew.id, date);
    const readOnly = () => !onboard() || locked() || !NV.canEdit();
    const ym = () => `${y}-${String(m + 1).padStart(2, '0')}`;

    function loadDay() {
      const rec = store.day(crew.id, date);
      draft = store.dayValue(crew, date) || S.empty;
      comment = rec?.c || '';
      exc = rec?.x || '';
      dirty = false;
    }
    function syncUrl() {
      const h = `/hours/${crew.id}?date=${date}`;
      history.replaceState(null, '', '#' + h);
      NV.router.current = h;
    }
    function setDirty() {
      const rec = store.day(crew.id, date);
      const saved = store.dayValue(crew, date) || S.empty;
      dirty = draft !== saved || comment !== (rec?.c || '') || exc !== (rec?.x || '');
      refresh();
    }

    /* ---------- rendering ---------- */
    function evalMonth() {
      const ov = dirty ? { [date]: { s: draft, x: exc } } : null;
      return NV.evaluateMonth(crew, y, m, ov);
    }
    function evalSelected(ev) {
      if (ev[date]) return ev[date];
      return NV.evaluate(crew, date, date, dirty ? { [date]: { s: draft, x: exc } } : null)[date];
    }
    function status(d, r) {
      if (!r || r.off) return 'off';
      const fut = d > T;
      const alt = d === date && dirty ? draft !== store.defaultSchedule(crew) : store.isAltered(crew, d);
      if (r.ncs.length) return fut ? 'future-nc' : 'nc';
      if (r.excepted?.length) return 'excepted';
      if (fut) return alt ? 'future-altered' : 'future';
      return alt ? 'altered' : 'normal';
    }

    function renderCal(ev) {
      const first = D.monthStart(y, m);
      const lead = D.dow(first);
      const lockedMonth = store.isLocked(crew.id, first);
      let html = D.DOW.map((d) => `<div class="dow">${d}</div>`).join('');
      for (let i = 0; i < lead; i++) html += '<div></div>';
      for (const d of D.range(first, D.monthEnd(y, m))) {
        const st = status(d, ev[d]);
        const r = ev[d];
        const tip = st === 'off' ? 'Not on board' : `${NV.hrs(r.work)} h work · ${NV.hrs(r.rest)} h rest${r.ncs.length ? '\n' + r.ncs.map((x) => '• ' + x.msg).join('\n') : ''}`;
        html += `<button class="day ${st} ${d === date ? 'sel' : ''} ${d === T ? 'today' : ''}" data-date="${d}" title="${esc(D.fmt(d) + '\n' + tip)}">${+d.slice(8)}${lockedMonth && st !== 'off' ? `<span class="lk">${icon('lock')}</span>` : ''}</button>`;
      }
      $('[data-cal]').innerHTML = html;
      $('[data-cm]').value = m;
      if (![...$('[data-cy]').options].some((o) => +o.value === y)) $('[data-cy]').insertAdjacentHTML('beforeend', `<option value="${y}">${y}</option>`);
      $('[data-cy]').value = y;
    }

    function renderTerms() {
      const ts = [...crew.terms].sort((a, b) => b.from.localeCompare(a.from));
      $('[data-terms]').innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:6px"><b style="color:var(--text)">Service terms</b>${NV.statusChip(store.status(crew))}</div>` +
        ts.map((t) => `<div class="row" style="justify-content:space-between"><a href="#" data-goterm="${t.from}">${esc(D.fmt(t.from))} – ${esc(D.fmt(t.to))}</a><span class="faint">${D.diff(t.from, t.to) + 1} d</span></div>`).join('') +
        `<div class="row" style="margin-top:8px;gap:6px">${crew.watchkeeper ? '<span class="chip primary">Watchkeeper</span>' : '<span class="chip">Day worker</span>'}${crew.overtimeEnabled ? '<span class="chip info">Overtime</span>' : ''}${(NV.ageOn(crew, T) ?? 99) < 18 ? `<span class="chip warn" title="MLC young seafarer limits apply">Under 18 (${NV.ageOn(crew, T)})</span>` : ''}<a class="btn xs" href="#/crew/${crew.id}" style="margin-left:auto">${icon(NV.canEdit() ? "edit" : "eye")}${NV.canEdit() ? "Edit" : "Details"}</a></div>`;
    }

    /** Master / seafarer signatures of the displayed month (MLC & STCW: records signed by both) */
    function renderSigs() {
      const key = ym();
      const sg = store.sig(crew.id, key);
      const mine = NV.auth.user?.crewId === crew.id;
      const canSign = mine && !sg.seafarer && D.monthStart(y, m) <= T;
      const when = (x) => `${esc(D.fmt(x.at.slice(0, 10)))} · @${esc(x.by)}`;
      $('[data-sigs]').innerHTML = `<div class="row" style="justify-content:space-between;margin:12px 0 6px"><b style="color:var(--text)">Record ${D.MONTHS[m].slice(0, 3)} ${y} — signatures</b></div>
        <div class="sig-row">${icon('user')}<span>Seafarer</span>${sg.seafarer ? `<span class="chip ok">${icon('check')}Signed ${when(sg.seafarer)}</span>` : '<span class="chip">Not signed</span>'}</div>
        <div class="sig-row">${icon('shield')}<span>Master</span>${sg.master ? `<span class="chip ok">${icon('check')}Signed ${when(sg.master)}</span>` : store.isLocked(crew.id, D.monthStart(y, m)) ? '<span class="chip ok">Signed off</span>' : '<span class="chip">Not signed</span>'}</div>
        ${canSign ? `<button class="btn sm primary" data-act="sign" style="margin-top:8px;width:100%">${icon('edit')}Sign my record for ${D.MONTHS[m]}</button>` : ''}`;
    }

    function renderEditor(r) {
      $('[data-dayhead]').textContent = D.fmtLong(date);
      const term = store.termOn(crew, date);
      let banner = '';
      if (!term) banner = `<div class="banner warn">${icon('info')}<span>${esc(crew.name)} is <b>not on board</b> on this date — no hours are recorded. ${crew.terms.length ? 'Pick a highlighted day or a service term.' : ''}</span></div>`;
      else if (locked()) banner = `<div class="banner info">${icon('lock')}<span><b>${D.monthLabel(...ymParts(date))}</b> has been signed off and is read-only. Unlock the month to make changes.</span></div>`;
      else if (date > T) banner = `<div class="banner info">${icon('calendar')}<span>This is a <b>future</b> date — hours shown are the planned schedule.</span></div>`;
      $('[data-banner]').innerHTML = banner;

      const chip = !term ? '<span class="chip">Not on board</span>'
        : r.excepted?.length ? `<span class="chip excepted">${icon('shield')}Excepted — ${esc(NV.EXCEPTIONS[r.exception].label)}</span>`
        : r.ncs.length ? `<span class="chip danger">${icon('alert')}${r.ncs.length} non-conformit${r.ncs.length === 1 ? 'y' : 'ies'}</span>`
          : r.regulatoryPending ? '<span class="chip warn">Regulatory Validation Pending</span>' : r.dq ? '<span class="chip warn">Data quality</span>' : '<span class="chip ok">' + icon('check') + 'Compliant</span>';
      $('[data-daychip]').innerHTML = (dirty ? '<span class="chip warn" style="margin-right:6px">Unsaved</span>' : '') + chip;

      if (!bar) {
        bar = NV.hourBar($('[data-bar]'), {
          value: draft,
          readOnly: readOnly(),
          onPaint: (v) => { draft = v; renderRanges(); },
          onChange: (v) => { draft = v; setDirty(); },
        });
      } else { bar.set(draft); bar.setReadOnly(readOnly()); }
      NV.$$('[data-act=sea],[data-act=port],[data-act=rest]', root).forEach((b) => (b.disabled = readOnly()));
      NV.$$('[data-paintmode] button', root).forEach((b) => (b.disabled = readOnly()));
      commentEl.value = comment;
      commentEl.disabled = readOnly();
      excEl.value = exc;
      excEl.disabled = readOnly();
      renderRanges();

      const P = NV.rules();
      const st = (v, l, bad) => `<div class="stat ${bad ? 'bad' : ''}"><div class="v">${v}</div><div class="l">${l}</div></div>`;
      $('[data-stats]').innerHTML = term
        ? st(NV.hrs(S.work(draft)) + ' h', 'Work today', P.maxWork24 && r.work24 > P.maxWork24) +
          st(NV.hrs(S.rest(draft)) + ' h', 'Rest today', false) +
          st(NV.hrs(r.rest24) + ' h', 'Min. rest in any 24 h', P.minRest24 && r.rest24 < P.minRest24) +
          st(NV.hrs(r.rest7) + ' h', 'Rest in last 7 days', P.minRest7d && r.rest7 < P.minRest7d)
        : st('—', 'Work today') + st('—', 'Rest today') + st('—', 'Min. rest in any 24 h') + st('—', 'Rest in last 7 days');
      const notes = [];
      if (term && r.excepted?.length) notes.push(`<div class="nc-item exc">${icon('shield')}<span><b>Excepted — ${esc(NV.EXCEPTIONS[r.exception].label)}</b> (${esc(NV.EXCEPTIONS[r.exception].ref)}). Not counted as non-conformities:<br>${r.excepted.map((x) => '• ' + esc(x.msg)).join('<br>')}<br><i>Ensure the seafarer receives adequate rest afterwards.</i></span></div>`);
      if (term && r.exception === 'callout') notes.push(`<div class="nc-item info">${icon('info')}<span><b>Call-out while on call.</b> MLC A2.3: the seafarer shall have adequate compensatory rest if the normal rest period is disturbed.</span></div>`);
      if (term && r.reduced) notes.push(`<div class="nc-item info">${icon('info')}<span><b>Reduced rest used</b> (STCW A-VIII/1 para 4): at least 6 consecutive hours, allowed for no more than 2 days with 70 h rest in 7 days.</span></div>`);
      $('[data-ncs]').innerHTML = !term ? '<div class="muted small">—</div>'
        : (r.ncs.length ? `<div class="nc-list">${r.ncs.map((x) => `<div class="nc-item">${icon('alert')}<span>${esc(x.msg)}</span></div>`).join('')}</div>`
          : r.excepted?.length ? '' : r.regulatoryPending ? '<div class="banner warn">Regulatory Validation Pending</div>' : r.dq ? '<div class="banner warn">Insufficient verified data</div>' : `<div class="nc-ok">${icon('shieldCheck')}Complies with ${esc(NV.regimeLabel())}</div>`)
          + (notes.length ? `<div class="nc-list" style="margin-top:8px">${notes.join('')}</div>` : '');
    }
    function renderRanges() {
      $('[data-ranges]').innerHTML = onboard()
        ? `<span class="swatch s2"></span> <b>Watch:</b> ${S.rangesText(draft, (c) => c === '2')} &nbsp; <span class="swatch s1"></span> <b>Duties:</b> ${S.rangesText(draft, (c) => c === '1')} &nbsp;·&nbsp; Total work/rest: <b>${NV.hrs(S.work(draft))}</b> / <b>${NV.hrs(S.rest(draft))}</b>`
        : '';
    }

    function renderToolbar() {
      const ro = readOnly();
      const set = (a, dis) => { const b = root.querySelector(`[data-act=${a}]`); if (b) b.disabled = dis; };
      set('save', !dirty || ro);
      set('recall', !dirty);
      set('default', ro || (draft === store.defaultSchedule(crew) && !store.day(crew.id, date)));
      set('copy', !onboard());
      set('paste', ro || !NV.dayClip);
      set('apply', !onboard());
      set('import', false);
      $('[data-act=save]').classList.toggle('is-dirty', dirty);
      const lk = store.isLocked(crew.id, D.monthStart(y, m));
      const lb = $('[data-act=lock]');
      lb.innerHTML = lk ? `${icon('unlock')}Unlock ${D.MONTHS[m].slice(0, 3)}` : `${icon('lock')}Sign off ${D.MONTHS[m].slice(0, 3)}`;
      lb.title = lk ? 'Re-open this month for editing' : 'Sign off (lock) this month for this crew member';
      $('[data-act=report]').href = `#/reports?type=hours&crew=${crew.id}&y=${y}&m=${m}`;
    }

    function renderMonth(ev) {
      $('[data-monthhead]').innerHTML = `${D.monthLabel(y, m)} at a glance <span class="sub" style="margin-left:8px">click a row to open the day</span>`;
      const P = NV.rules();
      const rows = D.range(D.monthStart(y, m), D.monthEnd(y, m)).filter((d) => showAll || !ev[d].off);
      let tw = 0, tr = 0, nc = 0, n = 0;
      const body = rows.map((d) => {
        const r = ev[d];
        const s = d === date && dirty ? draft : store.dayValue(crew, d);
        const rec = store.day(crew.id, d);
        const c = d === date && dirty ? comment : rec?.c || '';
        if (!r.off) { tw += r.work; tr += r.rest; n++; if (r.ncs.length) nc++; }
        return `<tr class="clickable ${d === date ? 'selected' : ''}" data-date="${d}">
          <td class="nowrap"><b>${+d.slice(8)}</b> <span class="faint">${D.DOW[D.dow(d)]}</span></td>
          <td>${NV.miniBar(s)}</td>
          <td class="right mono">${r.off ? '' : NV.hrs(r.work)}</td>
          <td class="right mono">${r.off ? '' : NV.hrs(r.rest)}</td>
          <td class="right mono" ${!r.off && P.minRest24 && r.rest24 < P.minRest24 ? 'style="color:var(--danger);font-weight:700"' : ''}>${r.off ? '' : NV.hrs(r.rest24)}</td>
          <td class="right mono" ${!r.off && P.minRest7d && r.rest7 < P.minRest7d ? 'style="color:var(--danger);font-weight:700"' : ''}>${r.off ? '' : NV.hrs(r.rest7)}</td>
          <td class="small">${esc(c)}</td>
          <td>${r.off ? '' : r.ncs.length ? `<span class="chip danger" title="${esc(r.ncs.map((x) => x.msg).join('\n'))}">${r.ncs.map((x) => NV.NC_SHORT[x.code]).join(', ')}</span>` : r.regulatoryPending ? '<span class="chip warn">Regulatory Validation Pending</span>' : r.dq ? '<span class="chip warn">Data quality</span>' : r.excepted?.length ? `<span class="chip excepted" title="${esc(r.excepted.map((x) => x.msg).join('\n'))}">Excepted · ${esc(NV.EXCEPTIONS[r.exception].label)}</span>` : '<span class="chip ok">OK</span>'}${r.exception === 'callout' ? ' <span class="chip info">Call-out</span>' : ''}</td>
        </tr>`;
      }).join('');
      $('[data-month]').innerHTML = `<table class="tbl compact">
        <thead><tr><th>Day</th><th>00 ─ 24 h</th><th class="right">Work</th><th class="right">Rest</th><th class="right">Min rest 24h</th><th class="right">Rest 7 days</th><th>Comment</th><th>Compliance</th></tr></thead>
        <tbody>${body || `<tr><td colspan="8" class="center muted" style="padding:24px">Not on board during ${D.monthLabel(y, m)}</td></tr>`}</tbody>
        ${n ? `<tfoot><tr><td colspan="2"><b>${n} day${n === 1 ? '' : 's'} on board</b></td><td class="right mono"><b>${NV.hrs(tw)}</b></td><td class="right mono"><b>${NV.hrs(tr)}</b></td><td colspan="3"></td><td>${nc ? `<span class="chip danger">${nc} NC day${nc === 1 ? '' : 's'}</span>` : '<span class="chip ok">No NCs</span>'}</td></tr></tfoot>` : ''}
      </table>`;
    }

    function refresh() {
      const ev = evalMonth();
      const r = evalSelected(ev);
      renderCal(ev);
      renderEditor(r || { ncs: [] });
      renderToolbar();
      renderMonth(ev);
      renderSigs();
    }
    function ymParts(d) { const p = D.parts(d); return [p.y, p.m]; }

    /* ---------- actions ---------- */
    function save(silent) {
      if (readOnly()) return false;
      store.setDay(crew.id, date, draft, comment.trim(), exc);
      store.save();
      dirty = false;
      if (!silent) {
        const r = NV.evaluate(crew, date, date)[date];
        NV.toast(r.ncs.length ? `Saved — ${r.ncs.length} non-conformity recorded for ${D.fmt(date)}` : `Hours saved for ${D.fmt(date)}`, r.ncs.length ? 'warn' : 'ok');
      }
      refresh();
      return true;
    }
    async function goDay(d) {
      if (d === date) return;
      if (dirty) {
        const ans = await NV.unsavedPrompt(`${D.fmt(date)}`);
        if (!ans) return;
        if (ans === 'save') save(true);
      }
      date = d;
      ({ y, m } = D.parts(d));
      loadDay(); syncUrl(); refresh();
    }
    async function switchCrew(cid) {
      if (dirty) {
        const ans = await NV.unsavedPrompt(`${D.fmt(date)}`);
        if (!ans) { $('[data-crew]').value = crew.id; return; }
        if (ans === 'save') save(true);
      }
      dirty = false; NV.guard = null;
      const c = store.crew(cid);
      const d = store.onboard(c, date) ? date : store.onboard(c, T) ? T : store.currentTerm(c)?.from || date;
      location.hash = `#/hours/${cid}?date=${d}`;
    }

    function applyModal() {
      const dow = [1, 2, 3, 4, 5, 6, 0];
      NV.modal({
        title: 'Apply this day to other dates',
        body: `<div class="stack" style="gap:14px">
          <p class="muted">Copies the schedule of <b>${esc(D.fmt(date))}</b> (${NV.hrs(S.work(draft))} h work) to every selected day in the range. Days not on board or in signed-off months are skipped.</p>
          <div class="form-grid"><div class="field"><label>From</label><input type="date" data-f value="${D.add(date, 1)}"></div>
          <div class="field"><label>To</label><input type="date" data-t value="${D.add(date, 7)}"></div></div>
          <div class="field"><label>Days of week</label><div class="row">${dow.map((w) => `<label class="check"><input type="checkbox" data-w="${w}" checked>${D.DOW[w]}</label>`).join('')}</div></div>
          <label class="check"><input type="checkbox" data-cm>Also copy the comment “${esc(comment || '—')}”</label>
        </div>`,
        actions: [{ label: 'Cancel', cls: 'ghost' }, {
          label: 'Apply', cls: 'primary', icon: 'check', onClick: (b) => {
            const f = b.querySelector('[data-f]').value, t = b.querySelector('[data-t]').value;
            if (!D.valid(f) || !D.valid(t) || f > t) { NV.toast('Choose a valid date range', 'error'); return false; }
            if (D.diff(f, t) > 366) { NV.toast('Range is limited to one year', 'error'); return false; }
            const ws = NV.$$('[data-w]', b).filter((x) => x.checked).map((x) => +x.dataset.w);
            const withC = b.querySelector('[data-cm]').checked;
            let n = 0, skipped = 0;
            for (const d of D.range(f, t)) {
              if (!ws.includes(D.dow(d))) continue;
              if (!store.onboard(crew, d) || store.isLocked(crew.id, d)) { skipped++; continue; }
              const keepC = store.day(crew.id, d)?.c || '';
              store.setDay(crew.id, d, draft, withC ? comment : keepC); n++;
            }
            store.save();
            NV.toast(`Applied to ${n} day${n === 1 ? '' : 's'}${skipped ? `, ${skipped} skipped` : ''}`);
            refresh();
          },
        }],
      });
    }

    function importModal() {
      const others = all.filter((c) => c.id !== crew.id);
      if (!others.length) return NV.toast('No other crew members to import from', 'warn');
      NV.modal({
        title: 'Import hours',
        body: `<div class="stack" style="gap:14px">
          <p class="muted">Copy recorded hours from another crew member (e.g. watch partner) into <b>${esc(crew.name)}</b>. Only days where both are on board are imported; signed-off months are skipped.</p>
          <div class="field"><label>Import from</label><select data-src>${others.map((c) => `<option value="${c.id}">${esc(c.name)} — ${esc(store.rankName(c.rankId))}</option>`).join('')}</select></div>
          <div class="form-grid"><div class="field"><label>From</label><input type="date" data-f value="${D.monthStart(y, m)}"></div>
          <div class="field"><label>To</label><input type="date" data-t value="${D.monthEnd(y, m)}"></div></div>
          <label class="check"><input type="checkbox" data-cm checked>Include comments</label>
        </div>`,
        actions: [{ label: 'Cancel', cls: 'ghost' }, {
          label: 'Import', cls: 'primary', icon: 'import', onClick: (b) => {
            const src = store.crew(b.querySelector('[data-src]').value);
            const f = b.querySelector('[data-f]').value, t = b.querySelector('[data-t]').value;
            if (!D.valid(f) || !D.valid(t) || f > t) { NV.toast('Choose a valid date range', 'error'); return false; }
            const withC = b.querySelector('[data-cm]').checked;
            let n = 0;
            for (const d of D.range(f, t)) {
              // A default schedule is not a recorded work/rest day.
              const recorded = store.day(src.id, d);
              const s = recorded && S.valid(recorded.s) ? recorded.s : null;
              if (s === null || !store.onboard(crew, d) || store.isLocked(crew.id, d)) continue;
              store.setDay(crew.id, d, s, withC ? store.day(src.id, d)?.c || '' : store.day(crew.id, d)?.c || ''); n++;
            }
            store.save();
            loadDay();
            NV.toast(`Imported ${n} day${n === 1 ? '' : 's'} from ${src.name}`);
            refresh();
          },
        }],
      });
    }

    async function toggleLock() {
      const first = D.monthStart(y, m);
      const lk = store.isLocked(crew.id, first);
      if (!lk) {
        if (dirty) return NV.toast('Save or recall your changes first', 'warn');
        const ev = NV.evaluateMonth(crew, y, m);
        const nc = Object.values(ev).filter((r) => !r.off && r.ncs.length).length;
        const msg = `Sign off <b>${D.monthLabel(y, m)}</b> for <b>${esc(crew.name)}</b>? The month becomes read-only.${nc ? `<br><br><span style="color:var(--danger)">${nc} day${nc === 1 ? '' : 's'} with non-conformities will be signed off as recorded.</span>` : ''}`;
        if (!(await NV.confirm(msg, { ok: 'Sign off month', title: 'Sign off month' }))) return;
      } else if (!(await NV.confirm(`Unlock <b>${D.monthLabel(y, m)}</b> for editing?`, { ok: 'Unlock' }))) return;
      store.setLocked(crew.id, ym(), !lk);
      store.save();
      NV.toast(lk ? 'Month unlocked' : 'Month signed off');
      refresh();
    }

    /* ---------- events ---------- */
    root.addEventListener('click', async (e) => {
      const day = e.target.closest('[data-date]');
      if (day) { goDay(day.dataset.date); return; }
      const nav = e.target.closest('[data-nav]');
      if (nav) { m += +nav.dataset.nav; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } refresh(); return; }
      const dd = e.target.closest('[data-day]');
      if (dd) { goDay(D.add(date, +dd.dataset.day)); return; }
      const gt = e.target.closest('[data-goterm]');
      if (gt) { e.preventDefault(); goDay(gt.dataset.goterm); return; }
      const btn = e.target.closest('[data-act]');
      if (!btn || btn.disabled) return;
      const act = btn.dataset.act;
      btn.closest('details.more-menu')?.removeAttribute('open');
      if (act === 'save') save();
      else if (act === 'recall') { loadDay(); refresh(); NV.toast('Changes discarded'); }
      else if (act === 'default') {
        draft = store.defaultSchedule(crew); comment = ''; exc = '';
        store.clearDay(crew.id, date); store.save(); dirty = false; refresh();
        NV.toast('Day reset to the default schedule');
      }
      else if (act === 'sea') { draft = store.defaultSchedule(crew); setDirty(); }
      else if (act === 'port') { draft = store.portSchedule(crew); setDirty(); }
      else if (act === 'rest') { draft = S.empty; setDirty(); }
      else if (act === 'copy') { NV.dayClip = { s: draft, c: comment, from: date }; NV.toast(`Copied ${D.fmt(date)}`); renderToolbar(); }
      else if (act === 'paste') { draft = NV.dayClip.s; comment = NV.dayClip.c || comment; setDirty(); }
      else if (act === 'apply') applyModal();
      else if (act === 'import') importModal();
      else if (act === 'lock') toggleLock();
      else if (act === 'today') goDay(T);
      else if (act === 'sign') {
        const ev = NV.evaluateMonth(crew, y, m);
        const nc = Object.values(ev).filter((r) => !r.off && r.ncs.length).length;
        const ok = await NV.confirm(`Sign your record of hours of rest for <b>${D.monthLabel(y, m)}</b>?<br><br>By signing you confirm that the record is an accurate reflection of your hours of work and rest.${nc ? `<br><br><span style="color:var(--danger)">${nc} day${nc === 1 ? '' : 's'} in this month have non-conformities.</span>` : ''}<br><span class="small muted">If the record is changed later, your signature is withdrawn and you will be asked to sign again.</span>`, { ok: 'Sign record', title: 'Sign record of hours' });
        if (ok && store.signSeafarer(crew.id, ym())) { NV.toast(`${D.monthLabel(y, m)} signed`); refresh(); }
      }
    });
    excEl.addEventListener('change', () => { exc = excEl.value; setDirty(); });
    $('[data-cm]').onchange = (e) => { m = +e.target.value; refresh(); };
    $('[data-cy]').onchange = (e) => { y = +e.target.value; refresh(); };
    $('[data-crew]').onchange = (e) => switchCrew(e.target.value);
    $('[data-showall]').onchange = (e) => { showAll = e.target.checked; renderMonth(evalMonth()); };
    commentEl.addEventListener('input', () => {
      comment = commentEl.value;
      const rec = store.day(crew.id, date);
      const was = dirty;
      dirty = draft !== (store.dayValue(crew, date) || S.empty) || comment !== (rec?.c || '') || exc !== (rec?.x || '');
      if (was !== dirty) refresh(); else renderToolbar();
    });
    commentEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    const onKey = (e) => {
      if (!root.isConnected) { document.removeEventListener('keydown', onKey); return; }
      if (NV.$('#modal-root').children.length) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (dirty) save(); return; }
      if (/input|select|textarea/i.test(document.activeElement?.tagName || '')) return;
      if (e.key === 'ArrowLeft') goDay(D.add(date, -1));
      if (e.key === 'ArrowRight') goDay(D.add(date, 1));
    };
    document.addEventListener('keydown', onKey);

    loadDay();
    renderTerms();
    refresh();
  };
})();
