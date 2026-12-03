/* Navium CrewTime — operations screens
 *   UI-007 Terminal simulator · UI-005 Devices · UI-008 Event journal & corrections
 *   UI-011 Manual entries · UI-032 Drills, emergencies, on-call & call-outs · UI-031 Ship's time
 */
(function () {
  'use strict';
  const { D, esc, icon, store } = NV;
  const CT = NV.CT;

  /* ------------------------------------------------------------ shared UI helpers */
  const U = (NV.ctui = {});
  U.crewName = (id) => store.crew(id)?.name || '—';
  U.when = (iso) => (iso ? esc(CT.fmtLocal(CT.isoToMin(iso))) : '—');
  U.span = (s, e) => {
    if (!s) return '—';
    const a = CT.isoToMin(s), b = e ? CT.isoToMin(e) : null;
    if (b === null) return `${esc(CT.fmtLocal(a))} – <i>open</i>`;
    return `${esc(CT.fmtLocal(a))} – ${esc(CT.localDateOf(a) === CT.localDateOf(b) ? CT.fmtTime(b) : CT.fmtLocal(b))} <span class="faint">(${CT.fmtDur(b - a)})</span>`;
  };
  U.onboard = () => store.crewSorted().filter((c) => store.onboard(c, D.today()));
  /** keep only records that concern the signed-in individual (Administrator and Master see all) */
  U.mine = (list, ids) => (NV.seesAll() ? list : list.filter((x) => ids(x).filter(Boolean).includes(NV.auth.user.crewId)));
  U.crewSelect = (attr, selected, list = U.onboard()) => `<select ${attr}>${list.map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)} — ${esc(store.rankName(c.rankId))}</option>`).join('')}</select>`;
  U.crewChecks = (attr, selected = []) => `<div class="stack" style="gap:6px;max-height:220px;overflow:auto;border:1px solid var(--border);border-radius:10px;padding:10px">${U.onboard().map((c) => `<label class="check"><input type="checkbox" ${attr} value="${c.id}" ${selected.includes(c.id) ? 'checked' : ''}>${esc(c.name)} <span class="faint small">${esc(store.rankName(c.rankId))}</span></label>`).join('')}</div>`;
  U.dt = (attr, iso) => `<input type="datetime-local" ${attr} value="${esc(CT.isoToShipInput(iso))}">`;
  U.nowIso = (offMin = 0) => CT.minToIso(CT.nowMin() + offMin);
  U.val = (b, sel) => b.querySelector(sel)?.value?.trim() || '';
  U.iso = (b, sel) => CT.shipInputToIso(U.val(b, sel));
  U.checked = (b, sel) => [...b.querySelectorAll(sel)].filter((x) => x.checked).map((x) => x.value);
  /** run an action, save, report errors as toasts */
  U.act = (fn, okMsg) => {
    try { const r = fn(); CT.save(); if (okMsg) NV.toast(okMsg); return r ?? true; }
    catch (e) { NV.toast(e.message, 'error', 4500); return false; }
  };
  U.statusChip = (s) => {
    const map = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'danger', OPEN: 'danger', CLOSED: 'ok', ACTIVE: 'warn', ENDED: '', PLANNED: 'info', DELIVERED: 'ok', PREVENTED: 'ok', LAPSED: '', MATERIALISED: 'danger',
      CORRECTIVE_ACTION_PENDING: 'warn', COMP_REST_PLANNED: 'info', COMP_REST_DELIVERED: 'ok', EXCEPTION_APPROVED: 'info', EXCEPTION_REJECTED: 'danger', ACCEPTED: 'ok', AMBIGUOUS: 'warn', OUT_OF_ORDER_HELD: 'warn', UNKNOWN_USER: 'danger', REJECTED_AUTH: 'danger', QUEUED: 'warn', SENT: 'ok', FAILED: 'danger', RECORDED: 'info', RESOLVED: 'ok', ACKNOWLEDGED: 'ok', APPLIED: 'ok', RECEIVED: 'info', PUBLISHED: 'info' };
    return `<span class="chip ${map[s] ?? ''}">${esc(String(s).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()))}</span>`;
  };
  U.tabs = (root, tabs, current, onChange) => {
    const bar = root.querySelector('[data-tabs]');
    bar.innerHTML = tabs.map(([k, l, ic]) => `<button type="button" data-tab="${k}" class="${k === current ? 'on' : ''}">${ic ? icon(ic) : ''}${esc(l)}</button>`).join('');
    bar.onclick = (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; bar.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); onChange(b.dataset.tab); };
  };
  U.need = (perm, what) => { if (NV.can(perm)) return true; NV.toast(`${what} requires ${{ plan: 'planning (Administrator, Master or department head)', approve: 'approver', edit: 'Administrator or Master', master: 'Master' }[perm]} permission`, 'error'); return false; };
  U.empty = (ic, t, s) => NV.emptyState(ic, t, s);
  /** crew working at a UTC minute (for clock changes) */
  U.onDuty = (t) => {
    const list = U.onboard().filter((c) => { const tl = CT.timeline(c, t - 1, t + 1); return tl.st[1] === CT.STATE.WORK; });
    return list.length ? list.map((c) => esc(c.name)).join(', ') : '<span class="faint">nobody</span>';
  };

  /* ------------------------------------------------------------ UI-007 terminal simulator */
  NV.views.terminal = () => {
    NV.setTitle('Terminal Simulator', 'Biometric WORK START / WORK END scans with declared intent (simulated hardware)');
    const ct = CT.data();
    const me = NV.auth.user;
    const ownOnly = !NV.can('plan');
    let devCode = NV.prefs.get().ctDevice || ct.devices[0].code;
    let intent = 'NONE', pending = null, screen = null;
    const full = `
      <div class="banner info mb">${icon('info')}<span>This screen simulates a fingerprint terminal on board. Choose the terminal, press <b>WORK START</b> or <b>WORK END</b>, then place a finger on the reader. Each scan is sent to the gateway as an event (API spec §4), stored unchanged with a hash chain and interpreted against the crew member’s current state — never by blind toggling.</span></div>
      <div class="grid lay-main-side">
        <div class="stack">
          <div class="card"><div class="card-b">
            <div class="form-grid">
              <div class="field"><label>Terminal</label><select data-dev>${ct.devices.map((d) => `<option value="${esc(d.code)}" ${d.code === devCode ? 'selected' : ''}>${esc(d.code)} — ${esc(d.name)}</option>`).join('')}</select></div>
              <div class="field"><label>Person scanning</label>${ownOnly && me.crewId ? `<select data-who disabled><option value="${me.crewId}">${esc(U.crewName(me.crewId))}</option></select>` : `<select data-who><option value="">— unknown finger (no match) —</option>${U.onboard().map((c) => `<option value="${c.id}" ${c.id === me.crewId ? 'selected' : ''}>${esc(c.name)} — ${esc(store.rankName(c.rankId))}</option>`).join('')}</select>`}</div>
              <div class="field"><label>Credential</label><select data-cred><option value="FINGERPRINT">Fingerprint</option><option value="CARD_PIN">Card + PIN (fallback)</option></select></div>
              <div class="field"><label>Event time (ship’s time)</label>${U.dt('data-at', U.nowIso())}<span class="hint">Leave as now, or back-date to simulate a scan.</span></div>
            </div>
          </div></div>
          <div data-term></div>
        </div>
        <div class="stack">
          <div class="card"><div class="card-h"><h3>Gateway payload</h3><span class="small faint">API spec §4 normalised event</span></div><div class="card-b"><pre class="payload" data-payload>Scan to see the payload sent to Navium.</pre></div></div>
          <div class="card"><div class="card-h"><h3>Recent scans at this terminal</h3><a class="btn xs" href="#/events">${icon('list')}Event journal</a></div><div class="card-b tight table-wrap" data-recent></div></div>
        </div>
      </div>`;
    const simple = `
      <div class="term-simple">
        <div class="card mb"><div class="card-b term-pick">
          <div class="field" style="margin:0"><label>Terminal</label><select data-dev>${ct.devices.map((d) => `<option value="${esc(d.code)}" ${d.code === devCode ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
          <input type="hidden" data-who value="${esc(me.crewId || '')}"><input type="hidden" data-cred value="FINGERPRINT">
          <p class="small muted" style="margin:0">Press <b>WORK START</b> or <b>WORK END</b>, then scan your finger.</p>
        </div></div>
        <div data-term></div>
        <div class="card mt"><div class="card-h"><h3>My recent scans</h3></div><div class="card-b tight table-wrap" data-recent></div></div>
      </div>`;
    const solo = !!(ownOnly && me.crewId);
    if (solo) NV.setTitle('Terminal', 'Scan in when you start work and out when you finish');
    const root = NV.mount(solo ? simple : full);
    const dev = () => CT.device(devCode);
    const drawTerm = () => {
      const d = dev();
      const t = CT.nowMin();
      const sc = screen || { cls: '', text: d.status === 'ONLINE' ? 'Select WORK START or WORK END, then place your finger on the reader.' : 'Terminal OFFLINE — scans are buffered and sent when the link is restored.' };
      root.querySelector('[data-term]').innerHTML = `<div class="term">
        <div class="term-head"><span>${esc(d.code)} · ${esc(d.model)}</span><span><span class="dot-st ${d.status === 'ONLINE' ? 'on' : 'off'}"></span>${esc(d.status)}${d.buffer ? ` · ${d.buffer} buffered` : ''}</span></div>
        <div class="term-screen">
          <div class="loc">${esc(d.name.toUpperCase())} · ${esc(CT.fmtOffset(CT.offsetAt(t)))}</div>
          <div class="clk">${esc(CT.fmtTime(t))}</div>
          <div class="msg ${sc.cls}">${sc.html || esc(sc.text)}</div>
          ${pending ? `<div class="term-confirm">${pending.options.map((o, i) => `<button type="button" class="${i === 0 ? 'p' : ''}" data-opt="${o}">${esc(o.replace(/_/g, ' '))}</button>`).join('')}</div>` : ''}
        </div>
        <div class="term-keys">
          <button type="button" class="start ${intent === 'WORK_START' ? 'on' : ''}" data-intent="WORK_START">F1 · WORK START</button>
          <button type="button" class="end ${intent === 'WORK_END' ? 'on' : ''}" data-intent="WORK_END">F2 · WORK END</button>
        </div>
        <div class="term-scan"><button type="button" data-scan title="Place finger">${icon('user')}SCAN</button></div>
      </div>`;
    };
    const drawRecent = () => {
      const d = dev();
      const list = (solo ? ct.events.filter((e) => e.crewId === me.crewId) : ct.events.filter((e) => e.deviceId === d.id)).slice(-8).reverse();
      root.querySelector('[data-recent]').innerHTML = list.length ? `<table class="tbl"><thead><tr><th>Time</th>${solo ? '<th>Terminal</th>' : '<th>Crew</th>'}<th>Intent</th><th>Result</th></tr></thead><tbody>${list.map((e) => {
        const p = ct.proc[e.eventId] || {};
        return `<tr><td class="nowrap">${U.when(e.eventUtc)}</td><td>${solo ? esc(ct.devices.find((x) => x.id === e.deviceId)?.name || '') : e.crewId ? esc(U.crewName(e.crewId)) : `<span class="faint">${esc(e.crewExternalId)}</span>`}</td><td class="small">${esc(e.declaredIntent.replace(/_/g, ' '))}</td><td>${U.statusChip(p.state || '—')}${p.interpreted ? `<div class="small faint">${esc(p.interpreted.replace(/_/g, ' '))}</div>` : ''}</td></tr>`;
      }).join('')}</tbody></table>` : U.empty('clock', 'No scans yet', 'Scans from this terminal appear here.');
    };
    const draw = () => { drawTerm(); drawRecent(); };
    draw();
    const tick = setInterval(() => { if (!root.isConnected) return clearInterval(tick); if (!pending) drawTerm(); }, 15000);

    root.addEventListener('change', (e) => {
      if (e.target.matches('[data-dev]')) { devCode = e.target.value; NV.prefs.set('ctDevice', devCode); screen = null; pending = null; draw(); }
    });
    root.addEventListener('click', (e) => {
      const k = e.target.closest('[data-intent]');
      if (k) { intent = intent === k.dataset.intent ? 'NONE' : k.dataset.intent; screen = null; drawTerm(); return; }
      const opt = e.target.closest('[data-opt]');
      if (opt && pending) {
        const o = opt.dataset.opt;
        U.act(() => {
          if (o === 'CANCEL') { CT.resolve(pending.eventId, 'UNRESOLVED', 'Cancelled at terminal'); screen = { cls: 'warn', text: 'Cancelled — the scan is kept and flagged for supervisor review.' }; }
          else { CT.resolve(pending.eventId, o, 'Confirmed at terminal'); screen = { cls: o.startsWith('MISSING') || o === 'NO_CHANGE' ? 'warn' : 'ok', text: o === 'MISSING_START' ? 'Recorded for supervisor review: missing work start.' : o === 'NO_CHANGE' ? 'No change recorded. A data-quality note was raised.' : `${o.replace(/_/g, ' ')} recorded.` }; }
        });
        pending = null; intent = 'NONE'; draw(); return;
      }
      if (e.target.closest('[data-scan]')) {
        const who = root.querySelector('[data-who]').value;
        const crew = who ? store.crew(who) : null;
        const atIso = U.iso(root, '[data-at]') || U.nowIso();
        const cred = root.querySelector('[data-cred]').value;
        const res = U.act(() => CT.scan({ deviceCode: devCode, crew, credentialType: cred, intent, atIso }));
        if (!res) return;
        const payloadEl = root.querySelector('[data-payload]');
        if (payloadEl) payloadEl.textContent = JSON.stringify(res.payload || {
          deviceId: res.event.deviceCode, deviceEpoch: res.event.deviceEpoch, deviceEventKey: res.event.deviceEventKey, crewExternalId: res.event.crewExternalId,
          credentialType: res.event.credentialType, declaredIntent: res.event.declaredIntent, eventUtc: res.event.eventUtc, localTime: res.event.localTime,
          utcOffsetMinutes: res.event.utcOffsetMinutes, authResult: res.event.authResult, clockDriftSeconds: res.event.clockDriftSeconds, payloadHash: res.event.payloadHash,
        }, null, 2);
        if (res.buffered) screen = { cls: 'warn', text: 'Stored in terminal buffer (offline). It will be sent when the link is restored.' };
        else if (res.duplicate) screen = { cls: 'warn', text: 'Duplicate event — already received. No change.' };
        else if (res.proc.state === 'UNKNOWN_USER' || res.proc.state === 'REJECTED') screen = { cls: 'err', text: crew && cred === 'FINGERPRINT' && CT.credential(crew).type !== 'FINGERPRINT' ? 'No fingerprint enrolled for this person — use card + PIN. The attempt is logged.' : 'Not recognised. Try again or use card + PIN. The attempt is logged.' };
        else if (res.proc.state === 'OUT_OF_ORDER_HELD') screen = { cls: 'warn', text: 'Accepted — held for reconciliation (an event later in time already exists).' };
        else {
          const it = res.interpretation;
          const name = res.crew.name.split(' ')[0];
          if (it.ambiguous) { pending = { eventId: res.event.eventId, options: [...it.options, 'CANCEL'] }; screen = { cls: 'warn', text: `${name}: ${it.prompt}` }; }
          else if (it.confirm) { pending = { eventId: res.event.eventId, options: [it.action, ...(it.options || []).filter((x) => x !== it.action), 'CANCEL'] }; screen = { cls: 'warn', text: `${name}: ${it.confirm}` }; }
          else screen = { cls: 'ok', html: `${esc(res.crew.name)} · ${esc(store.rankName(res.crew.rankId))}<br>Declared: <b>${esc(res.event.declaredIntent.replace(/_/g, ' '))}</b> → Recorded: <b>${esc(it.action.replace(/_/g, ' '))}</b> at ${esc(CT.fmtTime(CT.isoToMin(res.event.eventUtc)))} ✓${res.proc.drift ? '<br>⚠ terminal clock drift flagged' : ''}` };
        }
        if (!pending) intent = 'NONE';
        CT.save();
        draw();
      }
    });
  };

  /* ------------------------------------------------------------ UI-005 / UI-008 event journal & devices */
  NV.views.events = (p, q) => {
    NV.setTitle('Event Journal', 'Raw terminal events (append-only), interpretation, corrections and devices');
    const ct = CT.data();
    let tab = q.tab || 'journal', fCrew = q.crew || '', fState = '';
    const root = NV.mount(`<div class="card"><div class="tabs" data-tabs></div><div class="card-b" data-body></div></div>`);
    const body = root.querySelector('[data-body]');
    if (!NV.seesAll() && tab === 'devices') tab = 'journal';
    if (!NV.seesAll()) NV.setTitle('My Scans', 'Your terminal scans and work sessions');
    U.tabs(root, [['journal', NV.seesAll() ? 'Event journal' : 'My scans', 'list'], ...(NV.seesAll() ? [['devices', 'Terminals', 'ship']] : []), ['sessions', NV.seesAll() ? 'Work sessions' : 'My work sessions', 'clock']], tab, (t) => { tab = t; draw(); });

    const journal = () => {
      let list = U.mine([...ct.events].reverse(), (e) => [e.crewId]);
      if (fCrew) list = list.filter((e) => e.crewId === fCrew);
      if (fState) list = list.filter((e) => (ct.proc[e.eventId]?.state || '') === fState);
      const corr = new Map(ct.corrections.filter((c) => c.entityType === 'EVENT').map((c) => [c.entityId, c]));
      const held = U.mine(ct.events, (e) => [e.crewId]).filter((e) => ct.proc[e.eventId]?.state === 'OUT_OF_ORDER_HELD');
      body.innerHTML = `<div class="toolbar">
          <select data-fc style="width:240px" ${NV.seesAll() ? '' : 'hidden'}><option value="">All crew</option>${store.crewSorted().map((c) => `<option value="${c.id}" ${c.id === fCrew ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
          <select data-fs style="width:200px"><option value="">All states</option>${['ACCEPTED', 'AMBIGUOUS', 'OUT_OF_ORDER_HELD', 'UNKNOWN_USER', 'REJECTED'].map((s) => `<option ${s === fState ? 'selected' : ''}>${s}</option>`).join('')}</select>
          ${held.length && NV.can('plan') ? `<button class="btn sm" data-recon>${icon('refresh')}Reconcile ${held.length} held event${held.length > 1 ? 's' : ''}</button>` : ''}
          <span class="spacer"></span><span class="small muted">${list.length} event(s)${NV.seesAll() ? ` · ${ct.dupReceipts.length} duplicate receipt(s)` : ''}</span>
          <button class="btn sm" data-csv>${icon('download')}CSV</button>
        </div>
        ${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Event UTC / ship’s time</th><th>Terminal</th><th>Crew</th><th>Device user ID</th><th>Credential</th><th>Auth</th><th>Intent</th><th>Interpreted</th><th>State</th><th>Hash</th><th></th></tr></thead><tbody>
        ${list.slice(0, 300).map((e) => {
          const pr = ct.proc[e.eventId] || {};
          const c = corr.get(e.eventId);
          return `<tr data-id="${e.eventId}">
            <td class="nowrap"><span class="mono small">${esc(e.eventUtc.slice(0, 19).replace('T', ' '))}Z</span><div class="small faint">${esc(e.localTime.replace('T', ' '))} (${esc(CT.fmtOffset(e.utcOffsetMinutes))})</div></td>
            <td class="nowrap">${esc(e.deviceCode)}<div class="small faint">${esc(e.location)}</div></td>
            <td>${e.crewId ? `<a href="#/compliance/${e.crewId}">${esc(U.crewName(e.crewId))}</a>` : `<span class="faint">${esc(e.crewExternalId)}</span>`}</td>
            <td class="mono small">${esc(e.crewExternalId)}</td>
            <td class="small">${esc(e.credentialType.replace('_', ' + '))}</td>
            <td>${e.authResult === 'SUCCESS' ? '<span class="chip ok sm">success</span>' : `<span class="chip danger sm">${esc(e.authResult.toLowerCase())}</span>`}</td>
            <td class="small">${esc(e.declaredIntent)}</td>
            <td class="small">${pr.interpreted ? esc(pr.interpreted.replace(/_/g, ' ')) : '—'}${pr.note ? `<div class="faint">${esc(pr.note)}</div>` : ''}</td>
            <td>${U.statusChip(pr.state || '—')}${pr.drift ? ' <span class="chip dq sm">drift</span>' : ''}${pr.outOfOrder ? ' <span class="chip sm">late</span>' : ''}${c ? ` <span class="chip sm ${c.status === 'APPROVED' ? 'info' : 'warn'}" title="${esc(c.reason)}">${esc(c.ref)} ${esc(c.status.toLowerCase())}</span>` : ''}</td>
            <td class="hash" title="${esc(e.rowHash)}">${esc(e.rowHash.slice(0, 10))}…</td>
            <td class="actions nowrap">${NV.isAdmin() ? `<button class="icon-btn sm" data-raw title="Raw payload (technical role)">${icon('file')}</button>` : ''}${pr.state === 'AMBIGUOUS' && NV.can('approve') ? `<button class="btn xs" data-resolve>Resolve</button>` : ''}${e.crewId && NV.can('plan') ? `<button class="icon-btn sm" data-corr title="Request correction">${icon('edit')}</button>` : ''}</td></tr>`;
        }).join('')}</tbody></table></div>` : U.empty('list', 'No events', 'Scans from the terminal simulator appear here, unchanged.')}
        <p class="small faint mt">Raw events are never edited. Corrections are separate records with a reason and approval; the original stays visible (SRC-031, SRC-124).</p>`;
    };
    const devices = () => {
      body.innerHTML = `${NV.can('edit') ? `<div class="toolbar"><button class="btn primary" data-reg>${icon('plus')}Register terminal</button></div>` : ''}<div class="table-wrap"><table class="tbl"><thead><tr><th>Terminal</th><th>Location</th><th>Model / serial</th><th>Firmware / epoch</th><th>Status</th><th>Clock drift</th><th>Last event</th><th>Buffered</th><th></th></tr></thead><tbody>
        ${ct.devices.map((d) => `<tr data-dev="${d.code}"><td><b>${esc(d.code)}</b><div class="small faint">${esc(d.name)}</div></td><td>${esc(d.location)}</td><td class="small">${esc(d.model)}<div class="faint">${esc(d.serial)} · ${esc(d.ip)}</div></td><td>${esc(d.firmware)}<div class="small faint">epoch ${d.epoch}</div></td>
          <td><span class="dot-st ${d.status === 'ONLINE' ? 'on' : 'off'}"></span>${esc(d.status)}${d.lastTest ? `<div class="small faint">test ${d.lastTest.ok ? d.lastTest.latencyMs + ' ms' : 'failed'}</div>` : ''}</td>
          <td class="mono ${Math.abs(d.driftSec) > CT.DRIFT_TOLERANCE ? 'danger' : ''}">${d.driftSec} s${Math.abs(d.driftSec) > CT.DRIFT_TOLERANCE ? ' <span class="chip dq sm">out of tolerance</span>' : ''}</td>
          <td class="nowrap">${U.when(d.lastEvent)}</td><td class="right">${d.buffer || 0}</td>
          <td class="actions nowrap">${NV.can('edit') ? `${d.status !== 'DISABLED' ? `<button class="btn xs" data-toggle>${d.status === 'ONLINE' ? 'Take offline' : 'Bring online'}</button> <button class="btn xs" data-test>Test</button> ` : ''}<button class="btn xs" data-dis>${d.status === 'DISABLED' ? 'Enable' : 'Disable'}</button> <button class="btn xs ghost" data-tamper title="Simulate a tamper (case opened) event">Tamper</button> <button class="icon-btn sm" data-epoch title="Firmware update / memory cleared — new epoch">${icon('refresh')}</button> <button class="icon-btn sm" data-drift title="Set clock drift">${icon('clock')}</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="small faint mt">Taking a terminal offline simulates a network loss: scans are buffered on the device and sent in order when it comes back (SRC-027). Drift beyond ${CT.DRIFT_TOLERANCE} s raises a data-quality flag (REG-029).</p>`;
    };
    const sessions = () => {
      const crewList = U.onboard();
      body.innerHTML = `<div class="toolbar"><select data-fc style="width:260px"><option value="">All crew</option>${crewList.map((c) => `<option value="${c.id}" ${c.id === fCrew ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Crew</th><th>Work session</th><th>Locations</th><th>Duration</th><th></th></tr></thead><tbody>
        ${crewList.filter((c) => !fCrew || c.id === fCrew).flatMap((c) => CT.sessions(c.id).map((s) => ({ c, s }))).sort((a, b) => b.s.start - a.s.start).slice(0, 200).map(({ c, s }) => `<tr class="clickable" data-sess="${c.id}|${s.start}"><td>${esc(c.name)}</td><td class="nowrap">${U.span(CT.minToIso(s.start), s.end !== null ? CT.minToIso(s.end) : null)}</td><td class="small">${s.locations.map((l) => esc(l.location)).join(' → ')}</td><td class="mono">${s.end !== null ? CT.fmtDur(s.end - s.start) : `<span class="chip warn">open ${CT.fmtDur(CT.nowMin() - s.start)}</span>`}</td><td>${icon('chevR')}</td></tr>`).join('') || `<tr><td colspan="5">${U.empty('clock', 'No work sessions', 'Sessions are derived from accepted WORK START / WORK END events.')}</td></tr>`}
        </tbody></table></div>`;
    };
    const draw = () => ({ journal, devices, sessions })[tab]();
    draw();

    root.addEventListener('change', (e) => {
      if (e.target.matches('[data-fc]')) { fCrew = e.target.value; draw(); }
      if (e.target.matches('[data-fs]')) { fState = e.target.value; draw(); }
    });
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-csv]')) {
        const rows = [['eventId', 'eventUtc', 'device', 'crew', 'credential', 'intent', 'interpreted', 'state', 'drift_s', 'rowHash']];
        U.mine(ct.events, (x) => [x.crewId])
          .filter((x) => (!fCrew || x.crewId === fCrew) && (!fState || (ct.proc[x.eventId]?.state || '') === fState))
          .forEach((x) => rows.push([x.eventId, x.eventUtc, x.deviceCode, x.crewId ? U.crewName(x.crewId) : x.crewExternalId, x.credentialType, x.declaredIntent, ct.proc[x.eventId]?.interpreted || '', ct.proc[x.eventId]?.state || '', x.clockDriftSeconds, x.rowHash]));
        return NV.download('event-journal.csv', NV.toCSV(rows), 'text/csv');
      }
      if (e.target.closest('[data-recon]')) {
        if (!NV.can('plan')) return NV.toast('Permission required to reconcile events', 'error');
        const ids = new Set(U.mine(ct.events, (x) => [x.crewId]).filter((x) => ct.proc[x.eventId]?.state === 'OUT_OF_ORDER_HELD').map((x) => x.crewId));
        let n = 0; U.act(() => ids.forEach((id) => (n += CT.reconcile(id))));
        NV.toast(`Reconciled — ${n} event(s) re-interpreted in time order`); return draw();
      }
      if (e.target.closest('[data-reg]')) return NV.modal({ title: 'Register terminal', body: `<div class="form-grid">
          <div class="field"><label>Device code *</label><input type="text" data-k="code" placeholder="NAV-GAL-01"></div><div class="field"><label>Location</label><select data-k="location">${['BRIDGE', 'CCR', 'ECR', 'GALLEY', 'GANGWAY', 'OTHER'].map((x) => `<option>${x}</option>`).join('')}</select></div>
          <div class="field"><label>Name</label><input type="text" data-k="name" placeholder="Gangway"></div><div class="field"><label>IP address</label><input type="text" data-k="ip" placeholder="10.10.20.14"></div></div>`,
        actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Register', cls: 'primary', onClick: (b) => { const v = Object.fromEntries([...b.querySelectorAll('[data-k]')].map((x) => [x.dataset.k, x.value.trim()])); v.code = v.code.toUpperCase(); if (!U.act(() => CT.registerDevice(v), 'Terminal registered')) return false; draw(); } }] });
      const sr = e.target.closest('tr[data-sess]');
      if (sr) return sessionModal(...sr.dataset.sess.split('|'));
      const tr = e.target.closest('tr[data-id]');
      if (tr && e.target.closest('[data-raw]')) { const ev = ct.events.find((x) => x.eventId === tr.dataset.id); return NV.modal({ title: 'Raw event (read-only)', wide: true, body: `<pre class="payload">${esc(JSON.stringify(ev, null, 2))}</pre><p class="small muted mt">Visible to the technical administrator only. Raw events cannot be edited or deleted.</p>`, actions: [{ label: 'Close', cls: 'primary' }] }); }
      if (tr && e.target.closest('[data-resolve]')) return resolveModal(tr.dataset.id, draw);
      if (tr && e.target.closest('[data-corr]')) return correctionModal(tr.dataset.id, draw);
      const dr = e.target.closest('tr[data-dev]');
      if (dr && e.target.closest('[data-toggle]')) {
        const d = CT.device(dr.dataset.dev);
        if (d.status === 'ONLINE') U.act(() => CT.setDeviceStatus(d.code, 'OFFLINE'), `${d.code} is offline — scans will be buffered`);
        else { let n = 0; U.act(() => { CT.setDeviceStatus(d.code, 'ONLINE'); n = CT.flushDevice(d.code); }); NV.toast(`${d.code} online — ${n} buffered scan(s) sent`); }
        return draw();
      }
      if (dr && e.target.closest('[data-test]')) { let r; U.act(() => (r = CT.testDevice(dr.dataset.dev))); NV.toast(r.ok ? `${dr.dataset.dev} responded in ${r.latencyMs} ms` : `${dr.dataset.dev} did not respond`, r.ok ? 'ok' : 'error'); return draw(); }
      if (dr && e.target.closest('[data-dis]')) { const d = CT.device(dr.dataset.dev); d.status = d.status === 'DISABLED' ? 'ONLINE' : 'DISABLED'; U.act(() => CT.audit(d.status === 'DISABLED' ? 'DEVICE_DISABLED' : 'DEVICE_ENABLED', 'biometric_devices', d.code, {}), `${d.code} ${d.status === 'DISABLED' ? 'disabled' : 'enabled'}`); return draw(); }
      if (dr && e.target.closest('[data-tamper]')) { U.act(() => CT.deviceTamper(dr.dataset.dev), 'Tamper event recorded — security alert raised'); return draw(); }
      if (dr && e.target.closest('[data-epoch]')) { U.act(() => CT.newEpoch(dr.dataset.dev, 'Firmware update / memory cleared'), 'New device epoch — event counters can restart without false duplicates'); return draw(); }
      if (dr && e.target.closest('[data-drift]')) {
        const d = CT.device(dr.dataset.dev);
        NV.modal({ title: `Clock drift — ${d.code}`, body: `<div class="field"><label>Measured drift (seconds, + fast / − slow)</label><input type="number" data-v value="${d.driftSec}" step="1"></div>`,
          actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Save', cls: 'primary', onClick: (b) => { d.driftSec = Math.round(+b.querySelector('[data-v]').value || 0); U.act(() => CT.audit('DEVICE_DRIFT_SET', 'devices', d.code, { drift: d.driftSec }), 'Drift updated'); draw(); } }] });
      }
    });
  };

  function sessionModal(crewId, start) {
    const sess = CT.sessions(crewId).find((x) => String(x.start) === String(start));
    if (!sess) return;
    const ct = CT.data();
    const ev = (id) => ct.events.find((x) => x.eventId === id);
    NV.modal({ title: `Work session — ${U.crewName(crewId)}`, wide: true, body: `<div class="stack" style="gap:12px">
      <div class="grid g3"><div class="stat"><div class="l">Start</div><div class="v" style="font-size:15px">${esc(CT.fmtLocal(sess.start))}</div></div><div class="stat"><div class="l">End</div><div class="v" style="font-size:15px">${sess.end !== null ? esc(CT.fmtLocal(sess.end)) : 'open'}</div></div><div class="stat"><div class="l">Duration</div><div class="v" style="font-size:15px">${CT.fmtDur((sess.end ?? CT.nowMin()) - sess.start)}</div></div></div>
      <table class="tbl compact"><thead><tr><th>Source event</th><th>Time</th><th>Terminal</th><th>Interpreted</th><th>Hash</th></tr></thead><tbody>${[sess.startEvent, ...sess.locations.slice(1).map((l) => l.eventId), sess.endEvent].filter(Boolean).map((id) => { const x = ev(id); return x ? `<tr><td class="mono small">${esc(id)}</td><td class="small">${U.when(x.eventUtc)}</td><td class="small">${esc(x.deviceCode)} · ${esc(x.location)}</td><td class="small">${esc((ct.proc[id]?.interpreted || '').replace(/_/g, ' '))}</td><td class="hash">${esc(x.rowHash.slice(0, 12))}…</td></tr>` : ''; }).join('')}</tbody></table>
      <p class="small muted">Locations: ${sess.locations.map((l) => esc(l.location)).join(' → ')} · Source: biometric terminal · Calculation: ${esc(CT.ENGINE_VERSION)}. To change a time, request a correction on the source event in the journal — the original is kept.</p></div>`, actions: [{ label: 'Close', cls: 'primary' }] });
  }
  function resolveModal(eventId, done) {
    const ct = CT.data();
    const e = ct.events.find((x) => x.eventId === eventId);
    NV.modal({ title: 'Resolve ambiguous scan', body: `<p class="muted">${esc(U.crewName(e.crewId))} · ${U.when(e.eventUtc)} at ${esc(e.deviceCode)} · declared ${esc(e.declaredIntent)}</p>
      <div class="field"><label>Interpret as</label><select data-a><option value="WORK_START">WORK START</option><option value="WORK_END">WORK END</option><option value="LOCATION_CHANGE">LOCATION CHANGE</option><option value="NO_CHANGE">Ignore (no change)</option></select></div>
      <div class="field"><label>Reason *</label><input type="text" data-r maxlength="200"></div>`,
    actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Resolve', cls: 'primary', onClick: (b) => {
      const r = U.val(b, '[data-r]');
      if (r.length < 5) { NV.toast('Enter a reason', 'error'); return false; }
      U.act(() => CT.resolve(eventId, b.querySelector('[data-a]').value, `Supervisor: ${r}`), 'Scan resolved'); done();
    } }] });
  }
  function correctionModal(eventId, done) {
    const e = CT.data().events.find((x) => x.eventId === eventId);
    NV.modal({ title: 'Request event correction', body: `<p class="muted">The raw event is never changed. An approved correction is applied in calculations and shown next to the original.</p>
      <div class="field"><label>Original time</label><input type="text" disabled value="${esc(CT.fmtLocal(CT.isoToMin(e.eventUtc)))}"></div>
      <label class="check"><input type="checkbox" data-void>Void this event (e.g. scanned by mistake)</label>
      <div class="field"><label>Corrected time (ship’s time)</label>${U.dt('data-t', e.eventUtc)}</div>
      <div class="field"><label>Reason *</label><textarea data-r rows="2"></textarea></div>`,
    actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Submit for approval', cls: 'primary', onClick: (b) => {
      const corrected = b.querySelector('[data-void]').checked ? { void: true } : { eventUtc: U.iso(b, '[data-t]') };
      const ok = U.act(() => CT.requestCorrection({ entityType: 'EVENT', entityId: eventId, corrected, reason: U.val(b, '[data-r]') }), 'Correction submitted — waiting for an approver');
      if (!ok) return false; done();
    } }] });
  }

  /* ------------------------------------------------------------ UI-011 / UI-032 / UI-031 records */
  NV.views.records = (p, q) => {
    NV.setTitle('Work Records', 'Manual entries, drills & emergencies, on-call & call-outs, ship’s time');
    const ct = CT.data();
    let tab = q.tab || 'manual';
    const root = NV.mount(`<div class="card"><div class="tabs" data-tabs></div><div class="card-b" data-body></div></div>`);
    const body = root.querySelector('[data-body]');
    U.tabs(root, [['manual', 'Manual entries', 'edit'], ['ops', 'Drills & emergencies', 'alert'], ['oncall', 'On-call & call-outs', 'clock'], ['clock', 'Ship’s time', 'ship']], tab, (t) => { tab = t; draw(); });
    const addBtn = (label, act, perm) => (NV.can(perm) ? `<button class="btn primary" data-add="${act}">${icon('plus')}${esc(label)}</button>` : '');

    const tabs = {
      manual() {
        const list = U.mine([...ct.manual].reverse(), (m) => [m.crewId]);
        body.innerHTML = `<div class="toolbar">${addBtn('Add manual entry', 'manual', 'plan')}<span class="spacer"></span><span class="small muted">Manual work fills gaps (e.g. a missed scan). Every entry needs a reason and an approver who did not raise it.</span></div>
          ${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Ref</th><th>Crew</th><th>Period</th><th>Reason</th><th>Requested</th><th>Status</th></tr></thead><tbody>${list.map((m) => `<tr><td class="mono small">${esc(m.ref || '—')}</td><td>${esc(U.crewName(m.crewId))}</td><td class="nowrap">${U.span(m.start, m.end)}</td><td class="small">${esc(m.reason)}</td><td class="small">${esc(m.requestedBy || '')}<div class="faint">${U.when(m.requestedAt)}</div></td><td>${U.statusChip(m.status)}${m.decidedBy ? `<div class="small faint">${esc(m.decidedBy)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : U.empty('edit', 'No manual entries', 'Add work that was not scanned at a terminal.')}`;
      },
      ops() {
        const list = U.mine([...ct.ops].reverse(), (o) => (o.participants || []).map((p) => p.crewId));
        body.innerHTML = `<div class="toolbar">${addBtn('Record drill', 'DRILL', 'plan')} ${addBtn('Record emergency', 'EMERGENCY', 'plan')}<span class="spacer"></span></div>
          <div class="banner info mb">${icon('info')}<span>Drill and emergency time is always recorded as <b>work</b>. MLC and STCW assess it normally; the US tanker rule set excludes it from the breach decision (COUNT_BUT_EXEMPT, REG-013 / REG-039).</span></div>
          ${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Type</th><th>Period</th><th>Description</th><th>Participants</th><th>Recorded by</th></tr></thead><tbody>${list.map((o) => `<tr><td><span class="chip ${o.type === 'EMERGENCY' ? 'danger' : 'warn'}">${esc(o.type.toLowerCase())}</span></td><td class="nowrap">${U.span(o.start, o.end)}</td><td class="small">${esc(o.description)}</td><td class="small">${o.participants.map((x) => esc(U.crewName(x.crewId))).join(', ')}</td><td class="small">${esc(o.by || '')}</td></tr>`).join('')}</tbody></table></div>` : U.empty('alert', 'No drills or emergencies', 'Record participation so it is counted as work.')}`;
      },
      oncall() {
        const oc = U.mine([...ct.onCall].reverse(), (o) => [o.crewId]), co = U.mine([...ct.callOuts].reverse(), (c) => [c.crewId]);
        body.innerHTML = `<div class="toolbar">${addBtn('Record on-call period', 'oncall', 'plan')} ${addBtn('Record call-out', 'callout', 'plan')}</div>
          <div class="banner info mb">${icon('info')}<span>MLC A2.3 para 14: on-call time is rest unless the person is called out. A call-out is work and creates a <b>compensatory-rest obligation</b> (REG-047).</span></div>
          <h4 class="mb">On-call periods</h4>${oc.length ? `<div class="table-wrap mb"><table class="tbl"><thead><tr><th>Crew</th><th>Period</th><th>Note</th></tr></thead><tbody>${oc.map((o) => `<tr><td>${esc(U.crewName(o.crewId))}</td><td>${U.span(o.start, o.end)}</td><td class="small">${esc(o.note)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small faint mb">None recorded.</p>'}
          <h4 class="mb">Call-outs</h4>${co.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Crew</th><th>Call-out</th><th>Reason / alarm</th><th>Rest disturbed</th><th>Obligation</th></tr></thead><tbody>${co.map((c) => { const ob = ct.obligations.find((o) => o.id === c.obligationId); return `<tr><td>${esc(U.crewName(c.crewId))}</td><td>${U.span(c.start, c.end)}</td><td class="small">${esc(c.reason)}${c.alarmRef ? `<div class="faint">alarm ${esc(c.alarmRef)}</div>` : ''}</td><td>${c.disturbedRestMin === undefined ? '—' : c.disturbedRestMin > 0 ? `<span class="chip warn sm">yes, ${CT.fmtDur(c.disturbedRestMin)}</span>` : '<span class="chip sm">no</span>'}</td><td>${ob ? `<a href="#/obligations">${esc(ob.ref)}</a> ${U.statusChip(ob.status)}` : '—'}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="small faint">None recorded.</p>'}`;
      },
      clock() {
        const v = store.data.vessel;
        const list = CT.clockChanges().slice().reverse();
        const t = CT.nowMin();
        body.innerHTML = `<div class="grid g3 mb">
            <div class="stat"><div class="l">Ship’s time now</div><div class="v">${esc(CT.fmtTime(t))}</div><div class="small faint">${esc(CT.fmtOffset(CT.offsetAt(t)))}</div></div>
            <div class="stat"><div class="l">Base offset</div><div class="v">${esc(CT.fmtOffset(CT.baseOffset()))}</div><div class="small faint">before the first recorded change</div></div>
            <div class="stat"><div class="l">Recorded changes</div><div class="v">${list.length}</div></div></div>
          <div class="toolbar">${addBtn('Record clock change', 'clock', 'edit')}<span class="spacer"></span></div>
          <div class="banner info mb">${icon('info')}<span>All calculations run on elapsed UTC minutes, so advancing or retarding the ship’s clock never loses or duplicates time (REG-026, REG-051). Crossing the date line can repeat or omit a ship’s date (REG-052, REG-053).</span></div>
          ${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Effective (UTC)</th><th>Ship’s time before → after</th><th>Before</th><th>After</th><th>Change</th><th>Reason</th><th>Ordered by</th><th>Crew on duty</th></tr></thead><tbody>${list.map((c) => `<tr><td class="mono nowrap">${esc(c.utc.slice(0, 16).replace('T', ' '))}</td><td class="small nowrap">${esc(new Date((CT.isoToMin(c.utc) + c.before) * CT.MIN).toISOString().slice(11, 16))} → ${esc(new Date((CT.isoToMin(c.utc) + c.after) * CT.MIN).toISOString().slice(11, 16))}</td><td>${esc(CT.fmtOffset(c.before))}</td><td>${esc(CT.fmtOffset(c.after))}</td><td>${c.change > 0 ? '+' : '−'}${CT.fmtDur(Math.abs(c.change))}${c.dateLine ? ` <span class="chip info sm">date line · ${c.dateLineCrossing === 'DAY_REPEATED' || c.change < 0 ? 'day repeated' : 'day omitted'}</span>` : ''}</td><td class="small">${esc(c.reason)}</td><td class="small">${esc(c.orderedBy || c.by)}</td><td class="small">${U.onDuty(CT.isoToMin(c.utc))}</td></tr>`).join('')}</tbody></table></div>` : U.empty('clock', 'No clock changes', 'Ship’s time follows the base offset.')}
          <p class="small faint mt">Vessel: ${esc(v.name)} · base offset can be changed on the Vessel page.</p>`;
      },
    };
    const draw = () => tabs[tab]();
    draw();

    root.addEventListener('click', (e) => {
      const a = e.target.closest('[data-add]')?.dataset.add;
      if (!a) return;
      if (a === 'manual') return NV.modal({ title: 'Add manual work entry', body: `<div class="stack" style="gap:12px">
          <div class="field"><label>Crew member</label>${U.crewSelect('data-c')}</div>
          <div class="form-grid"><div class="field"><label>Start (ship’s time)</label>${U.dt('data-s', U.nowIso(-120))}</div><div class="field"><label>End</label>${U.dt('data-e', U.nowIso(-60))}</div></div>
          <div class="form-grid"><div class="field"><label>Activity</label><select data-act2>${['Watchkeeping', 'Mooring / unmooring', 'Cargo operations', 'Maintenance', 'Bunkering', 'Port State / inspections', 'Other work'].map((x) => `<option>${x}</option>`).join('')}</select></div>
            <div class="field"><label>Location</label><input type="text" data-loc placeholder="e.g. Forecastle"></div>
            <div class="field"><label>Reason code</label><select data-rc><option value="MISSED_SCAN">Missed scan</option><option value="TERMINAL_UNAVAILABLE">Terminal unavailable</option><option value="WORK_AWAY_FROM_TERMINAL">Work away from terminal</option><option value="PAPER_RECORD">From paper record</option><option value="OTHER">Other</option></select></div>
            <div class="field"><label>Evidence</label><input type="text" data-evd placeholder="Deck log page, photo ref."></div></div>
          <div class="field"><label>Explanation *</label><textarea data-r rows="2" placeholder="e.g. Forgot to scan at end of mooring operation"></textarea></div>
          <div data-prev></div></div>`,
        onMount: (b) => { const pv = () => { const c = store.crew(U.val(b, '[data-c]')), s = U.iso(b, '[data-s]'), e = U.iso(b, '[data-e]'); if (!c || !s || !e || CT.isoToMin(e) <= CT.isoToMin(s)) return; const r = CT.previewWork(c, s, e); b.querySelector('[data-prev]').innerHTML = r.added.length ? `<div class="banner warn">${icon('alert')}<span><b>Impact on compliance:</b> this entry adds ${r.added.map(esc).join('; ')}</span></div>` : `<div class="banner ok">${icon('shieldCheck')}<span><b>Impact on compliance:</b> no new finding (${CT.fmtDur(r.minutes)} of work).</span></div>`; }; b.addEventListener('change', pv); pv(); },
        actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Submit for approval', cls: 'primary', onClick: (b) => { if (!U.act(() => CT.addManual({ crewId: U.val(b, '[data-c]'), start: U.iso(b, '[data-s]'), end: U.iso(b, '[data-e]'), reason: U.val(b, '[data-r]'), activity: U.val(b, '[data-act2]'), location: U.val(b, '[data-loc]'), reasonCode: U.val(b, '[data-rc]'), evidence: U.val(b, '[data-evd]') }), 'Manual entry submitted for approval')) return false; draw(); } }] });
      if (a === 'DRILL' || a === 'EMERGENCY') return NV.modal({ title: a === 'DRILL' ? 'Record drill' : 'Record emergency', wide: true, body: `<div class="stack" style="gap:12px">
          <div class="form-grid"><div class="field"><label>Start</label>${U.dt('data-s', U.nowIso(-60))}</div><div class="field"><label>End</label>${U.dt('data-e', U.nowIso())}</div></div>
          <div class="field"><label>Description</label><input type="text" data-d placeholder="${a === 'DRILL' ? 'Fire and abandon-ship drill' : 'Engine room fire'}"></div>
          <div class="field"><label>Participants</label>${U.crewChecks('data-p', U.onboard().map((c) => c.id))}</div></div>`,
        actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Record', cls: 'primary', onClick: (b) => { if (!U.act(() => CT.recordOp({ type: a, start: U.iso(b, '[data-s]'), end: U.iso(b, '[data-e]'), description: U.val(b, '[data-d]'), participants: U.checked(b, '[data-p]') }), `${a === 'DRILL' ? 'Drill' : 'Emergency'} recorded`)) return false; draw(); } }] });
      if (a === 'oncall') return NV.modal({ title: 'Record on-call period', body: `<div class="stack" style="gap:12px"><div class="field"><label>Crew member</label>${U.crewSelect('data-c')}</div>
          <div class="form-grid"><div class="field"><label>From</label>${U.dt('data-s', U.nowIso())}</div><div class="field"><label>To</label>${U.dt('data-e', U.nowIso(720))}</div></div>
          <div class="field"><label>Note</label><input type="text" data-n placeholder="UMS duty engineer"></div></div>`,
        actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Record', cls: 'primary', onClick: (b) => { if (!U.act(() => CT.recordOnCall({ crewId: U.val(b, '[data-c]'), start: U.iso(b, '[data-s]'), end: U.iso(b, '[data-e]'), note: U.val(b, '[data-n]') }), 'On-call period recorded')) return false; draw(); } }] });
      if (a === 'callout') return NV.modal({ title: 'Record call-out', body: `<div class="stack" style="gap:12px"><div class="field"><label>Crew member</label>${U.crewSelect('data-c')}</div>
          <div class="form-grid"><div class="field"><label>Start</label>${U.dt('data-s', U.nowIso(-90))}</div><div class="field"><label>End</label>${U.dt('data-e', U.nowIso(-30))}</div></div>
          <div class="form-grid"><div class="field"><label>Reason</label><input type="text" data-r placeholder="Engine room alarm"></div><div class="field"><label>Alarm reference</label><input type="text" data-al placeholder="e.g. AMS-2231 bilge high level"></div></div>
          <p class="small muted">The call-out is counted as work and a compensatory-rest obligation is opened. Navium shows whether it fell in scheduled rest.</p></div>`,
        actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Record call-out', cls: 'primary', onClick: (b) => { if (!U.act(() => CT.recordCallOut({ crewId: U.val(b, '[data-c]'), start: U.iso(b, '[data-s]'), end: U.iso(b, '[data-e]'), reason: U.val(b, '[data-r]'), alarmRef: U.val(b, '[data-al]') }), 'Call-out recorded — compensatory-rest obligation opened')) return false; draw(); } }] });
      if (a === 'clock') {
        const cur = CT.offsetAt(CT.nowMin());
        return NV.modal({ title: 'Record ship’s clock change', body: `<div class="stack" style="gap:12px">
          <div class="field"><label>Effective at (ship’s time before the change)</label>${U.dt('data-s', U.nowIso(60))}</div>
          <div class="form-grid"><div class="field"><label>Current offset</label><input type="text" disabled value="${esc(CT.fmtOffset(cur))}"></div>
            <div class="field"><label>Change</label><select data-ch>${[[-1440, '−24 h (date line, eastbound — date repeated)'], [-60, 'Retard 1 h'], [-30, 'Retard 30 min'], [30, 'Advance 30 min'], [60, 'Advance 1 h'], [1440, '+24 h (date line, westbound — date omitted)']].map(([v, l]) => `<option value="${v}" ${v === 60 ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
          <div class="field"><label>Reason</label><input type="text" data-r placeholder="Eastbound passage — zone change"></div></div>`,
        actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Record change', cls: 'primary', onClick: (b) => { if (!U.act(() => CT.addClockChange({ utc: U.iso(b, '[data-s]'), after: cur + +b.querySelector('[data-ch]').value, reason: U.val(b, '[data-r]') }), 'Clock change recorded')) return false; draw(); } }] });
      }
    });
  };
})();
