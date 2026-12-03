/* Navium CrewTime — compliance & control screens
 *   UI-015 Compliance matrix · UI-016/018 Alerts & email · UI-019/020 N/C register · UI-021 Exceptions
 *   UI-033 Master's suspension · UI-023 Obligations & rest plans · UI-024 Approvals · UI-028 Audit log
 *   UI-013 Regulatory profiles · REG test runner
 */
(function () {
  'use strict';
  const { D, esc, icon, store } = NV;
  const CT = NV.CT;
  const U = NV.ctui;
  const PROFILES = ['STCW', 'MLC', 'US', 'CUSTOM'];

  /* ------------------------------------------------------------ periodic synchronisation */
  let lastSync = 0, lastNCInputs = null, historyQueue = [], historyRunning = false, historyLoaded = false, savingHistoryQueue = false;
  const saveHistoryQueue = () => {
    if (savingHistoryQueue) return false;
    savingHistoryQueue = true;
    try { CT.data().ncRecalcQueue = historyQueue.map((x) => ({ ...x })); const ok = CT.save(); if (!ok) NV.toast('Could not persist the historical recalculation queue', 'error', 5000); return ok; }
    finally { savingHistoryQueue = false; }
  };
  const queueHistory = (ranges) => {
    let added = false;
    for (const r of ranges) if (!historyQueue.some((x) => x.fromDate === r.fromDate && x.toDate === r.toDate)) { historyQueue.push(r); added = true; }
    if (added && !saveHistoryQueue()) return;
    if (historyRunning || !historyQueue.length || !NV.can('edit')) return;
    historyRunning = true;
    const next = () => {
      if (!NV.auth?.user || !NV.can('edit') || !historyQueue.length) { historyRunning = false; return; }
      const range = historyQueue[0];
      try { const run = CT.sync({ historical: true, ...range }); historyQueue.shift(); if (!saveHistoryQueue()) { historyQueue.unshift(range); CT.data().ncRecalcQueue = historyQueue.map((x) => ({ ...x })); historyRunning = false; return; } if (run.boundaryWarnings?.length) NV.toast('Some historical N/C findings need a wider review range', 'warn', 5000); }
      catch (e) { historyRunning = false; NV.toast('Historical N/C recalculation paused: ' + e.message, 'error', 5000); return; }
      setTimeout(next, 0);
    };
    setTimeout(next, 0);
  };
  CT.syncNow = (force = false) => {
    if (!force && Date.now() - lastSync < 60000) return;
    lastSync = Date.now();
    if (!historyLoaded) { historyQueue = Array.isArray(CT.data().ncRecalcQueue) ? CT.data().ncRecalcQueue.map((x) => ({ ...x })) : []; historyLoaded = true; }
    if (!lastNCInputs) lastNCInputs = CT.captureNCInputs();
    queueHistory([]);
    try { CT.sync(); if (CT.syncBatch) CT.syncBatch(); CT.save(); } catch (e) { console.warn('CrewTime sync failed', e); }
  };
  let lastInputWatermark = null, syncQueued = false;
  document.addEventListener('nv:saved', () => {
    if (!NV.auth?.user || savingHistoryQueue) return;
    const current = CT.captureNCInputs();
    const ranges = CT.changedNCRanges(lastNCInputs, current, CT.localDateOf(CT.nowMin()));
    lastNCInputs = current;
    queueHistory(ranges);
    const watermark = CT.inputWatermark();
    if (watermark === lastInputWatermark || syncQueued) return;
    lastInputWatermark = watermark;
    syncQueued = true;
    setTimeout(() => { try { CT.syncNow(true); lastInputWatermark = CT.inputWatermark(); } finally { syncQueued = false; } }, 0);
  });
  setInterval(() => { if (NV.auth?.user) CT.syncNow(); }, 60000);

  /* ------------------------------------------------------------ timeline graphic */
  CT.timelineHtml = (crew, fromDate, toDate, marks = []) => {
    const a = CT.assess(crew, fromDate, toDate);
    const { tl } = a;
    const now = tl.now;
    const rows = [];
    for (const date of D.range(fromDate, toDate)) {
      const ds = CT.dayStart(date), de = CT.dayEnd(date);
      const len = de - ds;
      if (!store.onboard(crew, date)) { rows.push(`<div class="ctl-row"><div class="d">${esc(D.fmt(date))}</div><div class="ctl-bar"><i class="grid"></i></div><div class="v faint">off</div></div>`); continue; }
      const segs = [];
      let cur = null, work = 0;
      for (let m = ds; m < de; m++) {
        const i = m - tl.fromMin;
        const s = tl.st[i], f = tl.fl[i];
        if (s === CT.STATE.WORK) work++;
        const cls = s === CT.STATE.WORK ? 'w' + (f & CT.FLAG.F_EMERG ? ' em' : f & CT.FLAG.F_DRILL ? ' dr' : '') : s === CT.STATE.UNKNOWN ? 'u' : s === CT.STATE.ONCALL ? 'oc' : 'r';
        const k = cls + (f & CT.FLAG.F_PLANNED ? ' pl' : '');
        if (cur && cur.k === k) cur.n++; else { cur = { k, n: 1, s: m }; segs.push(cur); }
      }
      const nowMark = now >= ds && now < de ? `<i class="now" style="left:${((now - ds) / len) * 100}%" title="Now"></i>` : '';
      const mk = marks.filter((t) => t >= ds && t < de).map((t) => `<i class="mk" style="left:${((t - ds) / len) * 100}%" title="Breach ${esc(CT.fmtLocal(t))}"></i>`).join('');
      rows.push(`<div class="ctl-row"><div class="d ${date === D.today() ? 'today' : ''}">${esc(D.fmt(date))}${len !== 1440 ? ` <span class="chip info sm" title="Ship’s clock change">${CT.fmtDur(len)}</span>` : ''}</div>
        <div class="ctl-bar">${segs.map((s) => `<span class="${s.k}" style="width:${(s.n / len) * 100}%" title="${esc(CT.fmtTime(s.s))}–${esc(CT.fmtTime(s.s + s.n))} ${{ w: 'work', r: 'rest', u: 'unknown', oc: 'on-call (rest)' }[s.k.split(' ')[0]]}${s.k.includes('pl') ? ' (planned)' : ''}"></span>`).join('')}<i class="grid"></i>${nowMark}${mk}</div>
        <div class="v">${Math.floor(work / 60)}:${String(work % 60).padStart(2, '0')} hr</div></div>`);
    }
    // hour scale like the hours editor: 00 … 23, one column per hour; the bars carry a 30-minute grid
    const hourScale = `<div class="ctl-axis ctl-hours"><div></div><div class="hrs">${Array.from({ length: 24 }, (_, h) => `<span>${String(h).padStart(2, '0')}</span>`).join('')}</div><div class="right">work</div></div>`;
    return `<div class="ctl">${hourScale}${rows.join('')}</div>
      <div class="legend-row mt"><span><i style="background:var(--primary)"></i>Work</span><span><i style="background:color-mix(in srgb,var(--ok) 22%,transparent)"></i>Rest</span><span><i style="background:var(--warn)"></i>Drill</span><span><i style="background:var(--danger)"></i>Emergency</span><span><i style="background:color-mix(in srgb,var(--oncall) 40%,transparent)"></i>On-call</span><span><i style="background:repeating-linear-gradient(45deg,var(--dq-soft) 0 3px,var(--dq) 3px 5px)"></i>Unknown</span><span><i style="background:repeating-linear-gradient(45deg,var(--planned) 0 3px,transparent 3px 6px)"></i>Planned</span><span><i style="background:var(--danger);width:3px"></i>Breach / now</span></div>`;
  };

  /* ------------------------------------------------------------ UI-015 compliance matrix */
  NV.views.compliance = () => {
    NV.setTitle('Compliance', 'Independent results per regulatory profile — actual, predicted and data quality');
    CT.syncNow();
    const cfg = CT.config();
    const prof = PROFILES.filter((k) => cfg.profiles[k].enabled);
    const crew = U.onboard();
    const rows = crew.map((c) => ({ c, s: CT.currentStatus(c) }));
    const count = (st) => rows.filter((r) => r.s.overall === st).length;
    const expand = !!NV.prefs.get().ctExpand;
    const root = NV.mount(`
      <div class="grid g5 mb">${[['ACTUAL_NC', 'Actual N/C', 'red', 'alert'], ['IMMINENT_NC', 'Imminent', 'red', 'clock'], ['POTENTIAL_NC', 'Predicted', 'amber', 'chart'], ['DATA_QUALITY', 'Data quality', 'blue', 'info'], ['COMPLIANT', 'Compliant', 'green', 'shieldCheck']].map(([k, l, c, ic]) => `<div class="card kpi"><div class="kpi-icon ${c}">${icon(ic)}</div><div><div class="kpi-val">${count(k) + (k === 'COMPLIANT' ? count('ATTENTION') : 0)}</div><div class="kpi-lbl">${esc(l)}</div></div></div>`).join('')}</div>
      <div class="card"><div class="card-h"><h3>Crew on board — ${esc(NV.regimeLabel())}</h3><div class="row" style="gap:8px"><label class="check small"><input type="checkbox" data-expand ${NV.prefs.get().ctExpand ? 'checked' : ''}><span>Show rule sets</span></label><button class="btn sm" data-sync>${icon('refresh')}Recalculate</button><a class="btn sm sysadmin-only" href="#/admin/rules">${icon('sliders')}Profiles</a></div></div>
        <div class="card-b tight table-wrap"><table class="tbl mx"><thead><tr><th>Crew member</th><th>Overall</th>${expand ? CT.ruleSets().map((r) => `<th class="center small" title="${esc(r.name)}">${esc(r.short)}<div class="faint" style="font-weight:400">${esc(r.id)}</div></th>`).join('') : prof.map((p) => `<th class="center">${esc(CT.PROFILE_NAMES[p])}</th>`).join('')}<th class="right">Min. rest 24 h (last 7 d)</th><th>Earliest predicted breach</th></tr></thead><tbody>
        ${rows.map(({ c, s }) => {
          const pred = s.assessment.ruleSets.filter((r) => r.applicable && r.st.earliest).sort((x, y) => x.st.earliest - y.st.earliest)[0];
          const T = D.today();
          const ev = NV.evaluate(c, D.add(T, -6), T);
          const minRest = Math.min(...Object.values(ev).filter((x) => !x.off).map((x) => x.rest24));
          return `<tr class="clickable" data-go="#/compliance/${c.id}"><td><div class="name-cell">${NV.avatar(c.name)}<div><b>${esc(c.name)}</b><div class="small faint">${esc(store.rankName(c.rankId))}${c.watchkeeper ? ' · watchkeeper' : ''}</div></div></div></td>
            <td>${CT.statusChip(s.overall)}</td>${expand ? s.assessment.ruleSets.map((r) => `<td class="st">${CT.statusChip(r.st.status, r.applicable ? '' : r.reason)}</td>`).join('') : prof.map((p) => `<td class="st">${CT.statusChip(s.profiles[p] || 'NOT_APPLICABLE')}</td>`).join('')}
            <td class="right mono ${minRest < 10 ? 'danger' : ''}">${isFinite(minRest) ? NV.hrs(minRest) + ' h' : '—'}</td>
            <td class="small">${pred ? `${esc(CT.fmtLocal(pred.st.earliest))}<div class="faint">${esc(pred.rs.short)} · ${esc(pred.st.predicted[0].code)}</div>` : '<span class="faint">—</span>'}</td></tr>`;
        }).join('') || `<tr><td colspan="9">${U.empty('users', 'Nobody on board', '')}</td></tr>`}
        </tbody></table></div></div>
      <div class="card mt all-only"><div class="card-h"><h3>Calculation runs</h3><span class="sub">engine version and input watermark make each result reproducible</span></div><div class="card-b tight table-wrap">${CT.data().runs.length ? `<table class="tbl"><thead><tr><th>As of</th><th>Engine</th><th>Rule version</th><th>Input watermark</th><th class="right">Results</th><th class="right">N/C</th></tr></thead><tbody>${[...CT.data().runs].reverse().slice(0, 8).map((r) => `<tr><td class="small nowrap">${esc(CT.fmtLocal(CT.isoToMin(r.asOf)))}</td><td class="small">${esc(r.engineVersion)}</td><td class="hash">${esc(r.ruleVersion)}</td><td class="hash">${esc(r.inputWatermark)}</td><td class="right">${r.results.length}</td><td class="right">${r.results.filter((x) => x.status === 'ACTUAL_NC').length}</td></tr>`).join('')}</tbody></table>` : U.empty('chart', 'No runs yet', '')}</div></div>
      <p class="small faint mt">Rolling windows are evaluated to the minute at every breakpoint (SRC-131). Unknown time is never treated as rest; it gives DATA QUALITY instead (SRC-134). Predictions use the planned schedule and records for the next ${cfg.horizon / 60} hours.</p>`);
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-expand]')) { NV.prefs.set('ctExpand', e.target.closest('[data-expand]').checked); return NV.router.resolve(true); }
      if (e.target.closest('[data-sync]')) { CT.syncNow(true); NV.toast('Compliance recalculated'); return NV.router.resolve(true); }
      const tr = e.target.closest('[data-go]'); if (tr) location.hash = tr.dataset.go;
    });
  };

  NV.views.complianceCrew = (p) => {
    const crew = store.crew(p.id);
    if (!crew) return NV.router.go('/compliance', true);
    NV.setTitle(crew.name, `${store.rankName(crew.rankId)} — compliance by regulatory profile`);
    const T = D.today();
    const s = CT.currentStatus(crew);
    const a = s.assessment;
    const marks = a.ruleSets.filter((r) => r.applicable).flatMap((r) => [...(r.st.actual || []), ...(r.st.predicted || [])].map((e) => e.t1 + a.tl.fromMin));
    const ct = CT.data();
    const ncs = ct.ncs.filter((n) => n.crewId === crew.id).slice(-6).reverse();
    const obl = ct.obligations.filter((o) => o.crewId === crew.id && !['DELIVERED', 'CLOSED'].includes(o.status));
    const finding = (e, kind) => `<div class="find"><span class="chip sm ${kind === 'actual' ? 'danger' : kind === 'pred' ? 'warn' : 'dq'}">${kind === 'actual' ? 'actual' : kind === 'pred' ? 'predicted' : 'data'}</span><div><div>${esc(kind === 'dq' ? CT.RULE_TEXT[e.code](e) : CT.episodeText(e.rsObj, e))}</div><div class="when">${kind === 'dq' ? '' : 'from '}${esc(CT.fmtLocal((e.t1 ?? (e.t - a.tl.fromMin)) + a.tl.fromMin))}${e.tEnd && e.tEnd !== e.t1 ? ' until ' + esc(CT.fmtLocal(e.tEnd + a.tl.fromMin)) : ''}</div>${kind !== 'dq' && e.thr !== undefined ? `<div class="when">window ${e.W === 1440 ? '24 h' : e.W === 4320 ? '72 h' : e.W === 10080 ? '7 days' : '—'} · measured ${['REST_SPLIT_COUNT', 'EXC_MAX_DAYS_PER_7D'].includes(e.code) ? e.measured : CT.fmtDur(e.measured)} · limit ${['REST_SPLIT_COUNT', 'EXC_MAX_DAYS_PER_7D'].includes(e.code) ? e.thr : CT.fmtDur(e.thr)}${e.exempt ? ` · ${e.exempt} min drill/emergency exempt` : ''} · ${esc(CT.ENGINE_VERSION.split(' (')[0])}</div>` : ''}</div></div>`;
    const root = NV.mount(`
      <div class="toolbar"><a class="btn" href="#/compliance">${icon('back')}All crew</a><a class="btn" href="#/hours/${crew.id}">${icon('clock')}Hours record</a><a class="btn" href="#/events?crew=${crew.id}">${icon('list')}Events</a><span class="spacer"></span>Overall ${CT.statusChip(s.overall)}</div>
      <div class="card mb"><div class="card-h"><h3>Timeline — last 7 days and next 3 days</h3><span class="small faint">ship’s time ${esc(CT.fmtOffset(CT.offsetAt(CT.nowMin())))}</span></div><div class="card-b">${CT.timelineHtml(crew, D.add(T, -7), D.add(T, 3), marks)}</div></div>
      <div class="grid g3 mb">
        <div class="card"><div class="card-h"><h3>Regulatory applicability</h3></div><div class="card-b tight table-wrap"><table class="tbl compact"><tbody>${a.ruleSets.map((r) => `<tr><td class="small"><b>${esc(r.rs.name)}</b>${r.applicable ? '' : `<div class="faint">${esc(r.reason)}</div>`}</td><td>${r.applicable ? '<span class="chip ok sm">applies</span>' : '<span class="chip st-not_applicable sm">not applicable</span>'}</td></tr>`).join('')}</tbody></table>
          <p class="small faint" style="padding:8px 14px">${crew.priorImported ? 'Prior records imported on joining.' : 'No prior records imported — the first 7 days after joining can show Data quality.'}</p></div></div>
        <div class="card"><div class="card-h"><h3>Credential & consent</h3>${NV.can('edit') ? `<button class="btn xs" data-enrol>${icon('user')}Enrol</button>` : ''}</div><div class="card-b small stack" style="gap:6px">
          ${(() => { const cr = CT.credential(crew); const cs = ct.consents.filter((x) => x.crewId === crew.id).at(-1); return `<div><b>${esc(CT.credentialLabel(crew))}</b>${cr.fingers ? ` · ${cr.fingers.map(esc).join(', ')}` : ''}${cr.quality ? ` · quality ${cr.quality}` : ''}</div>
            <div class="muted">${cr.enrolledAt ? 'Enrolled ' + esc(CT.fmtLocal(CT.isoToMin(cr.enrolledAt))) : 'Demo enrolment (no record)'}${cr.distributedTo ? ' · on ' + cr.distributedTo.map(esc).join(', ') : ''}${cr.cardNo ? ' · card ' + esc(cr.cardNo) : ''}</div>
            <div>Privacy notice: ${cs ? `<span class="chip ${cs.decision === 'ACCEPTED' && !cs.withdrawnAt ? 'ok' : 'warn'} sm">${cs.withdrawnAt ? 'withdrawn' : esc(cs.decision.toLowerCase())}</span> ${esc(cs.noticeVersion)}` : '<span class="chip sm">not recorded</span>'}</div>
            ${cs && cs.decision === 'ACCEPTED' && !cs.withdrawnAt && NV.can('edit') ? '<button class="btn xs" data-withdraw>Record consent withdrawal</button>' : ''}`; })()}
          <p class="faint">No fingerprint image or template is stored by Navium.</p></div></div>
        <div class="card"><div class="card-h"><h3>Acknowledgements</h3></div><div class="card-b tight table-wrap">${(() => { const sg = Object.entries(store.data.signatures[crew.id] || {}).sort().reverse().slice(0, 4); const ds = ct.acks.filter((x) => x.crewId === crew.id); return (sg.length ? `<table class="tbl compact"><tbody>${sg.map(([ym, s]) => `<tr><td class="small"><b>${esc(ym)}</b></td><td class="small">${s.seafarer ? `seafarer ✓ <span class="hash">${esc((s.seafarer.recordHash || '').slice(0, 8))}</span>` : 'seafarer —'}</td><td class="small">${s.master ? 'Master ✓' : 'Master —'}</td></tr>`).join('')}</tbody></table>` : '<p class="small muted" style="padding:10px 14px">No signed months.</p>') + (ds.length ? `<p class="small" style="padding:6px 14px">${ds.length} discrepanc${ds.length === 1 ? 'y' : 'ies'} raised · ${ds.filter((x) => x.status === 'PENDING').length} open</p>` : ''); })()}</div></div>
      </div>
      <div class="grid g2 mb">${a.ruleSets.map((r) => {
        const st = r.st;
        const items = r.applicable ? [
          ...(st.status === 'REGULATORY_VALIDATION_PENDING' ? [`<div class="banner warn">${esc(r.reason)}</div>`] : []),
          ...(st.actual || []).map((e) => finding({ ...e, rsObj: r.rs }, 'actual')),
          ...(st.predicted || []).slice(0, 5).map((e) => finding({ ...e, rsObj: r.rs }, 'pred')),
          ...(st.dq || []).slice(0, 3).map((e) => finding({ ...e, t1: e.t - a.tl.fromMin }, 'dq')),
        ] : [];
        return `<div class="rs-card"><h4><span>${esc(r.rs.name)}</span>${CT.statusChip(st.status)}</h4><div class="src">${esc(r.rs.source)}</div>
          ${r.applicable ? `<div class="small muted mb">${r.rs.rules.map((x) => esc(CT.RULE_TEXT[x.code]({ thr: x.thr, measured: 0 }).replace(/ \(.*\)$/, '').replace('Less than', 'min.').replace('More than', 'max.'))).join(' · ')}${r.rs.split ? ' · max 2 rest periods, one ≥ 6 h, interval ≤ 14 h' : ''}${r.rs.drill === 'COUNT_BUT_EXEMPT' ? ' · drills/emergencies exempt' : ''}</div>
            ${items.join('') || `<div class="nc-ok">${icon('shieldCheck')}No findings${st.margin !== undefined && isFinite(st.margin) ? ` — smallest margin ${CT.fmtDur(st.margin)}` : ''}</div>`}`
          : `<p class="small muted">${icon('info')} Not applicable: ${esc(r.reason)}</p>`}</div>`;
      }).join('')}</div>
      <div class="grid g2">
        <div class="card"><div class="card-h"><h3>Non-conformities</h3><a class="btn xs" href="#/ncs">Register</a></div><div class="card-b tight table-wrap">${ncs.length ? `<table class="tbl"><tbody>${ncs.map((n) => `<tr><td class="mono small">${esc(n.ref)}</td><td class="small">${esc(n.text)}</td><td>${U.statusChip(n.status)}</td></tr>`).join('')}</tbody></table>` : U.empty('shieldCheck', 'No N/C records', '')}</div></div>
        <div class="card"><div class="card-h"><h3>Planned vs actual (last 7 days)</h3></div><div class="card-b tight table-wrap">${(() => { const sched = store.defaultSchedule(crew); const rows = D.range(D.add(T, -7), D.add(T, -1)).filter((d) => store.onboard(crew, d)).map((d) => { const pl = NV.S.work(store.dayValue(crew, d) || sched) * 60; const ds = CT.dayStart(d), de = CT.dayEnd(d); let w = 0; for (let m = ds; m < de; m++) if (a.tl.st[m - a.tl.fromMin] === CT.STATE.WORK) w++; return { d, pl, w }; }); return rows.length ? `<table class="tbl compact"><thead><tr><th>Day</th><th class="right">Planned</th><th class="right">Actual</th><th class="right">Difference</th></tr></thead><tbody>${rows.map((x) => `<tr><td class="small">${esc(D.fmt(x.d))}</td><td class="right mono small">${CT.fmtDur(Math.round(x.pl))}</td><td class="right mono small">${CT.fmtDur(x.w)}</td><td class="right mono small" style="color:${x.w - x.pl > 59 ? 'var(--danger)' : 'inherit'}">${x.w >= x.pl ? '+' : '−'}${CT.fmtDur(Math.abs(Math.round(x.w - x.pl)))}</td></tr>`).join('')}</tbody></table>` : '<p class="small muted" style="padding:12px">No days on board.</p>'; })()}</div></div>
        <div class="card"><div class="card-h"><h3>Rank & duty history</h3><span class="sub">effective-dated</span></div><div class="card-b tight table-wrap">${(crew.roleHistory || []).length ? `<table class="tbl"><thead><tr><th>From</th><th>To</th><th>Rank</th><th>Watchkeeper</th><th>Designated duties</th></tr></thead><tbody>${[...crew.roleHistory].reverse().map((r) => `<tr><td class="small nowrap">${esc(D.fmt(r.from))}</td><td class="small nowrap">${r.to ? esc(D.fmt(r.to)) : '<span class="chip ok sm">current</span>'}</td><td class="small">${esc(store.rankName(r.rankId))}</td><td>${r.watchkeeper ? 'Yes' : 'No'}</td><td>${r.designatedDuties ? 'Yes' : 'No'}</td></tr>`).join('')}</tbody></table>` : `<p class="small muted" style="padding:12px 16px">${esc(store.rankName(crew.rankId))} · ${crew.watchkeeper ? 'watchkeeper' : 'day worker'}${crew.designatedDuties ? ' · designated duties' : ''} — no changes recorded.</p>`}</div></div>
        <div class="card"><div class="card-h"><h3>Open obligations</h3><a class="btn xs" href="#/obligations">Rest planning</a></div><div class="card-b tight table-wrap">${obl.length ? `<table class="tbl"><tbody>${obl.map((o) => `<tr><td class="mono small">${esc(o.ref)}</td><td class="small">${esc(CT.OBLIGATION_TYPES[o.type])}<div class="faint">${esc(o.note)}</div></td><td>${U.statusChip(o.status)}</td></tr>`).join('')}</tbody></table>` : U.empty('check', 'Nothing outstanding', '')}</div></div>
      </div>`);
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-enrol]')) return CT.enrolModal(crew.id, () => setTimeout(() => NV.router.resolve(true), 50));
      if (e.target.closest('[data-withdraw]')) NV.confirm('Record that the seafarer withdrew consent? Fingerprint templates are revoked on every terminal and a card + PIN is issued. Hours records are kept.', { ok: 'Record withdrawal' }).then((ok) => { if (ok) { U.act(() => CT.withdrawConsent(crew.id), 'Consent withdrawn — card + PIN issued'); NV.router.resolve(true); } });
    });
  };

  /* ------------------------------------------------------------ UI-016 / UI-018 alerts & email */
  NV.views.alerts = (p, q) => {
    NV.setTitle('Alerts', 'Predicted and actual non-conformities, data quality — with email notification');
    CT.syncNow();
    const ct = CT.data();
    let tab = q.tab || 'alerts', sev = '', showAck = false;
    const root = NV.mount(`<div class="card"><div class="tabs" data-tabs></div><div class="card-b" data-body></div></div>`);
    const body = root.querySelector('[data-body]');
    if (!NV.seesAll()) { tab = 'alerts'; NV.setTitle('My Alerts', 'Alerts about your own hours of rest'); }
    U.tabs(root, [['alerts', NV.seesAll() ? 'Alerts' : 'My alerts', 'alert'], ...(NV.seesAll() ? [['email', 'Email outbox', 'file'], ['recipients', 'Email & alert settings', 'sliders']] : [])], tab, (t) => { tab = t; draw(); });
    const sevChip = (s) => ({ ACTUAL_NC: '<span class="chip solid-chip">Actual N/C</span>', IMMINENT_NC: '<span class="chip danger">Imminent</span>', POTENTIAL_NC: '<span class="chip warn">Potential</span>', DATA_QUALITY: '<span class="chip dq">Data quality</span>', SECURITY: '<span class="chip solid-chip">Security</span>' }[s] || esc(s));
    const T = {
      alerts() {
        let list = U.mine([...ct.alerts].reverse(), (a) => [a.crewId]);
        if (sev) list = list.filter((a) => a.severity === sev);
        if (!showAck) list = list.filter((a) => !a.ack);
        body.innerHTML = `<div class="toolbar"><select data-sev style="width:200px"><option value="">All severities</option>${['ACTUAL_NC', 'IMMINENT_NC', 'POTENTIAL_NC', 'DATA_QUALITY', 'SECURITY'].map((s) => `<option value="${s}" ${s === sev ? 'selected' : ''}>${s.replace('_', ' ')}</option>`).join('')}</select>
          <label class="check small"><input type="checkbox" data-showack ${showAck ? 'checked' : ''}>Show acknowledged</label><span class="spacer"></span><button class="btn sm" data-sync>${icon('refresh')}Check now</button></div>
          ${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Raised</th><th>Severity</th><th>Message</th><th>Recommended action</th><th></th></tr></thead><tbody>${list.slice(0, 300).map((a) => `<tr data-id="${a.id}"><td class="nowrap small">${U.when(a.at)}</td><td>${sevChip(a.severity)}</td><td class="small">${a.crewId ? `<a href="#/compliance/${a.crewId}">${esc(a.msg)}</a>` : esc(a.msg)}</td><td class="small muted">${esc(a.recommended)}</td><td class="nowrap">${a.ack ? `<span class="small faint">✓ ${esc(a.ack.by)}</span>` : `<button class="btn xs" data-ack>Acknowledge</button>`}</td></tr>`).join('')}</tbody></table></div>` : U.empty('check', 'No alerts', 'Alerts are raised when a breach is predicted, imminent or actual, or the data is incomplete.')}`;
      },
      email() {
        const list = [...ct.outbox].reverse();
        body.innerHTML = `<div class="toolbar"><span>Ship–shore link: <b>${ct.online ? '<span class="dot-st on"></span>Connected' : '<span class="dot-st off"></span>No connectivity'}</b></span>
          ${NV.can('edit') ? `<button class="btn sm" data-net>${ct.online ? 'Simulate loss of connectivity' : 'Restore connectivity'}</button>` : ''}<button class="btn sm" data-send>${icon('refresh')}Process queue</button><span class="spacer"></span><span class="small muted">${list.filter((m) => m.status === 'QUEUED').length} queued · ${list.filter((m) => m.status === 'FAILED').length} failed</span></div>
          <div class="banner info mb">${icon('info')}<span>Email is simulated: messages are queued and “sent” when the link is up. Without connectivity they are retried and dead-lettered after 5 attempts; the alert on board is never lost (SRC-066).</span></div>
          ${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Queued</th><th>To</th><th>Subject</th><th>Attempts</th><th>Status</th></tr></thead><tbody>${list.slice(0, 300).map((m) => `<tr><td class="small nowrap">${U.when(m.queuedAt)}</td><td class="small">${esc(m.to)}</td><td class="small">${esc(m.subject)}</td><td class="right">${m.attempts}</td><td>${U.statusChip(m.status)}${m.error ? `<div class="small faint">${esc(m.error)}</div>` : m.sentAt ? `<div class="small faint">${U.when(m.sentAt)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : U.empty('file', 'Outbox empty', '')}`;
      },
      recipients() {
        const sevs = ['ACTUAL_NC', 'IMMINENT_NC', 'POTENTIAL_NC', 'DATA_QUALITY', 'SECURITY'];
        const sm = (ct.smtp = ct.smtp || { host: 'smtp.navium.shore', port: 587, tls: 'STARTTLS', from: 'crewtime@navium-spirit.vessel', user: 'crewtime', passwordSet: false, escalationMin: 60 });
        const ed = NV.can('edit') ? '' : 'disabled';
        const smtpHtml = `<div class="card mt"><div class="card-h"><h3>Email server (SMTP)</h3><span class="sub">simulated in the browser edition</span></div><div class="card-b"><div class="form-grid">
          <div class="field"><label>Host</label><input type="text" data-sm="host" value="${esc(sm.host)}" ${ed}></div><div class="field"><label>Port</label><input type="number" data-sm="port" value="${sm.port}" ${ed}></div>
          <div class="field"><label>Security</label><select data-sm="tls" ${ed}>${['STARTTLS', 'TLS', 'None'].map((x) => `<option ${x === sm.tls ? 'selected' : ''}>${x}</option>`).join('')}</select></div><div class="field"><label>From address</label><input type="email" data-sm="from" value="${esc(sm.from)}" ${ed}></div>
          <div class="field"><label>User name</label><input type="text" data-sm="user" value="${esc(sm.user)}" ${ed}></div><div class="field"><label>Password</label><input type="password" data-smpw placeholder="${sm.passwordSet ? 'stored — not displayed' : 'not set'}" autocomplete="new-password" ${ed}><span class="hint">Never displayed after saving</span></div>
          <div class="field"><label>Escalate unacknowledged IMMINENT / ACTUAL after (min)</label><input type="number" data-sm="escalationMin" value="${sm.escalationMin}" ${ed}></div>
          <div class="field"><label>Attention margin / imminent lead</label><input type="text" disabled value="${CT.config().attentionMargin} min / ${CT.config().imminentLead} min"><span class="hint">Set in Regulatory Profiles</span></div></div>
          ${NV.can('edit') ? `<div class="row mt" style="gap:8px"><button class="btn sm primary" data-smsave>${icon('save')}Save</button><button class="btn sm" data-smtest>Send test email</button></div>` : ''}
          <p class="small muted mt">Duplicate alerts are suppressed by key; undelivered email is retried and dead-lettered after 5 attempts.</p></div></div>`;
        body.innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr><th>Email</th>${sevs.map((s) => `<th class="center small">${s.replace('_', ' ')}</th>`).join('')}<th></th></tr></thead><tbody>
          ${ct.recipients.map((r, i) => `<tr data-i="${i}"><td>${esc(r.email)}</td>${sevs.map((s) => `<td class="center"><input type="checkbox" data-sv="${s}" ${r.severities.includes(s) ? 'checked' : ''} ${NV.can('edit') ? '' : 'disabled'}></td>`).join('')}<td>${NV.can('edit') ? `<button class="icon-btn sm danger" data-rm>${icon('trash')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
          ${NV.can('edit') ? `<div class="toolbar mt"><input type="email" data-new placeholder="name@company.com" style="width:260px"><button class="btn sm" data-addr>${icon('plus')}Add recipient</button></div>` : ''}${smtpHtml}`;
      },
    };
    const draw = () => T[tab]();
    draw();
    root.addEventListener('change', (e) => {
      if (e.target.matches('[data-sev]')) { sev = e.target.value; draw(); }
      if (e.target.matches('[data-showack]')) { showAck = e.target.checked; draw(); }
      const sv = e.target.closest('[data-sv]');
      if (sv) { const r = ct.recipients[+e.target.closest('tr').dataset.i]; r.severities = sv.checked ? [...new Set([...r.severities, sv.dataset.sv])] : r.severities.filter((x) => x !== sv.dataset.sv); U.act(() => CT.audit('RECIPIENT_CHANGED', 'recipients', r.email, { severities: r.severities })); }
    });
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-smsave]')) {
        const sm = ct.smtp;
        root.querySelectorAll('[data-sm]').forEach((x) => (sm[x.dataset.sm] = x.type === 'number' ? Math.max(0, +x.value || 0) : x.value.trim()));
        const pw = root.querySelector('[data-smpw]').value;
        if (pw) { sm.passwordSet = true; sm.passwordRef = 'vault:' + NV.sha256(pw).slice(0, 8); }
        U.act(() => CT.audit('SMTP_SETTINGS_CHANGED', 'email_settings', '', { host: sm.host, port: sm.port, tls: sm.tls, passwordChanged: !!pw }), 'Email settings saved'); return draw();
      }
      if (e.target.closest('[data-smtest]')) {
        ct.recipients.forEach((r) => ct.outbox.push({ id: CT.uid('em'), alertId: null, to: r.email, subject: `[${store.data.vessel.name}] Test email from Navium CrewTime`, queuedAt: new Date().toISOString(), status: 'QUEUED', attempts: 0, sentAt: null, error: '' }));
        let r; U.act(() => (r = CT.processOutbox())); NV.toast(`Test email: ${r.sent} sent, ${r.failed} not delivered`); return;
      }
      if (e.target.closest('[data-sync]')) { CT.syncNow(true); return draw(); }
      if (e.target.closest('[data-ack]')) { U.act(() => CT.ackAlert(e.target.closest('tr').dataset.id)); return draw(); }
      if (e.target.closest('[data-net]')) { ct.online = !ct.online; U.act(() => CT.audit('CONNECTIVITY_CHANGED', 'outbox', '', { online: ct.online })); return draw(); }
      if (e.target.closest('[data-send]')) { let r; U.act(() => (r = CT.processOutbox())); NV.toast(`${r.sent} sent, ${r.failed} not delivered`); return draw(); }
      if (e.target.closest('[data-rm]')) { const i = +e.target.closest('tr').dataset.i; const [r] = ct.recipients.splice(i, 1); U.act(() => CT.audit('RECIPIENT_REMOVED', 'recipients', r.email, {})); return draw(); }
      if (e.target.closest('[data-addr]')) {
        const v = U.val(root, '[data-new]');
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return NV.toast('Enter a valid email address', 'error');
        ct.recipients.push({ email: v, severities: ['ACTUAL_NC'] }); U.act(() => CT.audit('RECIPIENT_ADDED', 'recipients', v, {}), 'Recipient added'); draw();
      }
    });
  };

  /* ------------------------------------------------------------ UI-019 / UI-020 N/C register */
  NV.views.ncs = () => {
    NV.setTitle('N/C Register', 'Non-conformities — preserved, with corrective action and compensatory rest');
    CT.syncNow();
    const ct = CT.data();
    let fStatus = 'open', fRs = '';
    let ntab = 'actual';
    const root = NV.mount(`<div class="card mb"><div class="tabs" data-tabs></div></div><div class="toolbar" data-tb><select data-fs style="width:180px"><option value="open">Open</option><option value="">All</option><option value="CLOSED">Closed</option><option value="SUPERSEDED">Superseded</option></select>
      <select data-frs style="width:220px"><option value="">All rule sets</option>${CT.ruleSets().map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select><span class="spacer"></span><button class="btn sm" data-csv>${icon('download')}CSV</button></div>
      ${ct.runs.some((r) => r.historical && r.boundaryWarnings?.length) ? '<div class="banner warn mb">A historical run encountered a finding whose start could not be established. Review the audit history and recalculate a wider period.</div>' : ''}
      ${ct.ncRecalcQueue?.length ? `<div class="banner info mb">Historical N/C recalculation has ${ct.ncRecalcQueue.length} period(s) pending.</div>` : ''}
      ${NV.can('edit') ? `<div class="card mb"><div class="card-b"><div class="row"><label>Historical start <input type="date" data-history-from value="${D.add(D.today(), -7)}"></label><label>End <input type="date" data-history-to value="${D.add(D.today(), -1)}"></label><button class="btn sm" data-history-run>Recalculate historical period</button></div><p class="small muted">Past periods only, up to 31 days. Existing findings and audit history are retained; uncertain matches require review.</p></div></div>` : ''}
      <div class="card" data-ta><div class="card-b tight table-wrap" data-t></div></div>
      <div class="card" data-tp hidden><div class="card-h"><h3>Predicted non-conformities</h3><span class="small faint">A prediction that disappears before its time is marked PREVENTED and kept (REG-016)</span></div><div class="card-b tight table-wrap" data-f></div></div>`);
    U.tabs(root, [['actual', 'Actual N/C', 'alert'], ['predicted', 'Predicted N/C', 'chart']], ntab, (t) => { ntab = t; root.querySelector('[data-ta]').hidden = t !== 'actual'; root.querySelector('[data-tb]').hidden = t !== 'actual'; root.querySelector('[data-tp]').hidden = t !== 'predicted'; });
    const draw = () => {
      let list = U.mine([...ct.ncs].reverse(), (n) => [n.crewId]);
      if (fStatus === 'open') list = list.filter((n) => !['CLOSED', 'SUPERSEDED'].includes(n.status)); else if (fStatus) list = list.filter((n) => n.status === fStatus);
      if (fRs) list = list.filter((n) => n.ruleSet === fRs);
      root.querySelector('[data-t]').innerHTML = list.length ? `<table class="tbl nc-tbl"><thead><tr><th>Ref</th><th>Crew</th><th>Profile / rule</th><th>Finding</th><th>Occurred</th><th>Refs</th><th>Owner</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>${list.map((n) => { const oa = (n.actions || []).find((x) => x.status === 'OPEN'); return `<tr data-id="${n.id}" class="clickable">
        <td class="mono small nowrap">${esc(n.ref)}</td><td>${esc(U.crewName(n.crewId))}</td><td class="small">${esc(n.profile || '')}<div class="faint mono">${esc(n.ruleSet)}/${esc(n.code)}</div></td><td class="small">${esc(n.text)}${n.reconciliation?.status === 'REVIEW_REQUIRED' ? '<div><span class="chip warn sm">Recalculation review required</span></div>' : ''}</td><td class="small nc-when">${U.span(n.start, n.end)}</td>
        <td class="small">${n.suspensionRef ? `<span class="chip info sm">${esc(n.suspensionRef)}</span>` : ''}${n.exceptionRef ? ` <span class="chip info sm">${esc(n.exceptionRef)}</span>` : ''}</td><td class="small">${oa ? esc(oa.owner) : '—'}</td><td class="small nowrap">${oa?.due ? esc(D.fmt(oa.due)) : '—'}</td><td>${U.statusChip(n.status)}</td><td>${icon('chevR')}</td></tr>`; }).join('')}</tbody></table>` : U.empty('shieldCheck', 'No non-conformities', 'Actual breaches are recorded here automatically.');
      const fc = U.mine([...ct.forecasts].reverse(), (f) => [f.crewId]).slice(0, 50);
      root.querySelector('[data-f]').innerHTML = fc.length ? `<table class="tbl"><thead><tr><th>Crew</th><th>Rule set</th><th>Predicted</th><th>Earliest</th><th>First seen</th><th>Status</th></tr></thead><tbody>${fc.map((f) => `<tr><td>${esc(U.crewName(f.crewId))}</td><td class="small mono">${esc(f.ruleSet)}<div class="faint">${esc(f.code)}</div></td><td class="small">${esc(f.text)}</td><td class="small nowrap">${U.when(f.earliest)}</td><td class="small nowrap">${U.when(f.firstSeen)}</td><td>${U.statusChip(f.status)}${f.ncRef ? ` <span class="small mono">${esc(f.ncRef)}</span>` : ''}</td></tr>`).join('')}</tbody></table>` : U.empty('chart', 'No predictions', '');
    };
    draw();
    root.addEventListener('change', (e) => { if (e.target.matches('[data-fs]')) { fStatus = e.target.value; draw(); } if (e.target.matches('[data-frs]')) { fRs = e.target.value; draw(); } });
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-history-run]')) {
        const fromDate = root.querySelector('[data-history-from]').value, toDate = root.querySelector('[data-history-to]').value;
        const run = U.act(() => CT.sync({ historical: true, fromDate, toDate }));
        if (run) { NV.toast(run.boundaryWarnings?.length ? 'Recalculated; some findings need a wider historical range' : 'Historical assessment recalculated', run.boundaryWarnings?.length ? 'warn' : 'ok'); draw(); }
        return;
      }
      if (e.target.closest('[data-csv]')) {
        const rows = [['ref', 'crew', 'ruleSet', 'rule', 'start', 'end', 'measured_min', 'threshold_min', 'status', 'reconciliation', 'review_decision', 'review_note', 'reviewer', 'reviewed_at', 'related_refs', 'revisions_json', 'review_history_json', 'suspension', 'exception', 'text']];
        ct.ncs.forEach((n) => rows.push([n.ref, U.crewName(n.crewId), n.ruleSet, n.code, n.start, n.end, n.measured, n.threshold, n.status, n.reconciliation?.status || '', n.reconciliation?.decision || '', n.reconciliation?.note || '', n.reconciliation?.by || '', n.reconciliation?.at || '', (n.reconciliation?.relatedIds || []).map((id) => ct.ncs.find((x) => x.id === id)?.ref || id).join('; '), JSON.stringify(n.revisions || []), JSON.stringify(n.reconciliationHistory || []), n.suspensionRef || '', n.exceptionRef || '', n.text]));
        return NV.download('nc-register.csv', NV.toCSV(rows), 'text/csv');
      }
      const tr = e.target.closest('tr[data-id]');
      if (tr) ncModal(tr.dataset.id, draw);
    });
  };
  function ncModal(id, done) {
    const ct = CT.data();
    const n = ct.ncs.find((x) => x.id === id);
    ncModal.ctx = { id, done };
    if (!ncModal.bound) {
      ncModal.bound = true;
      document.addEventListener('click', (ev) => {
        const btn = ev.target.closest('.modal [data-done]');
        if (!btn || !ncModal.ctx) return;
        const c = ncModal.ctx;
        U.act(() => CT.completeAction(c.id, btn.dataset.done), 'Action marked done');
        document.querySelector('.modal-back')?.remove();
        c.done(); setTimeout(() => ncModal(c.id, c.done), 0);
      }, true);
    }
    const ob = ct.obligations.find((o) => o.ncId === n.id);
    NV.modal({ title: `${n.ref} — ${U.crewName(n.crewId)}`, wide: true, body: `<div class="stack" style="gap:12px">
      <div class="banner danger">${icon('alert')}<span><b>${esc(n.text)}</b><br>${U.span(n.start, n.end)} · rule set ${esc(n.ruleSet)} / ${esc(n.code)} · detected ${U.when(n.detectedAt)}</span></div>
      <div class="row" style="gap:8px;flex-wrap:wrap">Status ${U.statusChip(n.status)}${n.suspensionRef ? `<span class="chip info">Master’s suspension ${esc(n.suspensionRef)}</span>` : ''}${n.exceptionRef ? `<span class="chip info">Exception ${esc(n.exceptionRef)}</span>` : ''}${ob ? `<span class="chip">${esc(ob.ref)} · ${esc(ob.status.toLowerCase())}</span>` : ''}</div>
      ${n.reconciliation?.status === 'REVIEW_REQUIRED' ? `<div class="banner warn">Recalculation review required: ${esc(n.reconciliation.reason || '')}. The original is retained in history.</div>${(n.reconciliation.candidates || []).length ? `<div><b>Proposed episodes</b><ul>${n.reconciliation.candidates.map((p) => `<li>${U.span(p.start, p.end)} · ${esc(p.text || '')}</li>`).join('')}</ul></div>` : ''}${NV.isAdmin() ? `<div class="field"><label>Review decision</label><select data-review-decision><option value="RETAIN">Retain original finding</option><option value="RELATED">Link related findings</option>${(n.reconciliation.candidates || []).length ? '<option value="RECORD_DISTINCT">Supersede original and record proposed episodes</option>' : ''}</select></div><div class="field"><label>Related findings (for linked decision)</label>${ct.ncs.filter((x) => x.id !== n.id && x.crewId === n.crewId && x.ruleSet === n.ruleSet && x.code === n.code).map((x) => `<label class="check"><input type="checkbox" data-review-related value="${esc(x.id)}"><span>${esc(x.ref)} · ${U.span(x.start, x.end)}</span></label>`).join('') || '<span class="small muted">No matching findings.</span>'}</div><div class="field"><label>Review note</label><textarea data-review-note rows="2"></textarea></div>` : ''}` : ''}
      <div><b>Corrective & preventive actions</b>${(n.actions || []).length ? `<table class="tbl compact mt"><thead><tr><th>Action</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead><tbody>${n.actions.map((a) => `<tr><td class="small">${esc(a.text)}<div class="faint">${esc(a.type || 'CORRECTIVE').toLowerCase()} · ${esc(a.by)}, ${U.when(a.at)}</div></td><td class="small">${esc(a.owner || a.by)}</td><td class="small nowrap">${a.due ? esc(D.fmt(a.due)) : '—'}</td><td>${a.status === 'DONE' ? `<span class="chip ok sm">done</span>` : a.id && n.status !== 'CLOSED' && NV.can('plan') ? `<button class="btn xs" data-done="${a.id}">Mark done</button>` : '<span class="chip warn sm">open</span>'}</td></tr>`).join('')}</tbody></table>` : '<p class="small faint">None recorded yet.</p>'}</div>
      ${n.status !== 'CLOSED' && NV.can('plan') ? `<div class="field"><label>Add action</label><textarea data-ca rows="2" placeholder="e.g. Watch rota revised; additional AB assigned to mooring stations"></textarea></div>
        <div class="form-grid"><div class="field"><label>Type</label><select data-cat><option value="CORRECTIVE">Corrective</option><option value="PREVENTIVE">Preventive</option></select></div>
          <div class="field"><label>Owner</label><select data-own>${store.data.users.filter((u) => u.active && u.role !== 'crew').map((u) => `<option value="${esc(u.username)}" ${u.username === NV.auth.user.username ? 'selected' : ''}>${esc(u.name)} (${esc(NV.auth.ROLE_LABEL[u.role])})</option>`).join('')}</select></div>
          <div class="field"><label>Due date</label><input type="date" data-due value="${D.add(D.today(), 7)}"></div></div>` : ''}
      <div class="field"><label>Root cause</label><input type="text" data-rcause value="${esc(n.rootCause || '')}" placeholder="e.g. Unplanned cargo operation; watch relief not arranged" ${n.status !== 'CLOSED' && NV.can('plan') ? '' : 'disabled'}></div>
      ${[...(n.reconciliationHistory || []), ...(n.reconciliation ? [n.reconciliation] : [])].length ? `<details><summary class="small"><b>Reconciliation history</b></summary><ul class="small">${[...(n.reconciliationHistory || []), n.reconciliation].filter(Boolean).map((x) => `<li>${esc(x.status || '')}${x.decision ? ' · ' + esc(x.decision) : ''}${x.by ? ' · ' + esc(x.by) : ''}${x.at ? ' · ' + U.when(x.at) : ''}${x.note ? ': ' + esc(x.note) : x.reason ? ': ' + esc(x.reason) : ''}${x.relatedIds?.length ? ' · related: ' + x.relatedIds.map((id) => esc(ct.ncs.find((v) => v.id === id)?.ref || id)).join(', ') : ''}</li>`).join('')}</ul></details>` : ''}
      <details><summary class="small"><b>Audit history</b> (${ct.audit.filter((x) => x.entityId === n.id || x.meta?.ref === n.ref).length})</summary><ul class="small">${ct.audit.filter((x) => x.entityId === n.id || x.meta?.ref === n.ref).map((x) => `<li>${esc(x.action)} — ${esc(x.actor)}, ${U.when(x.at)}</li>`).join('')}</ul></details>
      ${n.closeNote ? `<div class="banner ok">${icon('check')}<span>Closed by ${esc(n.closedBy)} — ${esc(n.closeNote)}. The finding stays in the register.</span></div>` : ''}</div>`,
    actions: [
      { label: 'Close', cls: 'ghost' },
      ...(n.reconciliation?.status === 'REVIEW_REQUIRED' && NV.isAdmin() ? [{ label: 'Record review', cls: 'primary', onClick: (b) => { if (!U.act(() => CT.resolveNCReview(n.id, { decision: U.val(b, '[data-review-decision]'), note: U.val(b, '[data-review-note]'), relatedIds: U.checked(b, '[data-review-related]:checked') }), 'Review recorded')) return false; done(); } }] : []),
      ...(n.status !== 'CLOSED' && NV.can('plan') ? [{ label: 'Request exception', icon: 'shield', onClick: () => { setTimeout(() => exceptionModal({ crewIds: [n.crewId], start: n.start, end: n.end, ncId: n.id }, done), 0); } },
        { label: 'Plan compensatory rest', icon: 'clock', onClick: () => { setTimeout(() => restPlanModal({ crewId: n.crewId, obligationId: ob?.id }, done), 0); } },
        { label: 'Save', cls: 'primary', icon: 'save', onClick: (b) => { const rc = U.val(b, '[data-rcause]'); if (rc !== (n.rootCause || '')) { n.rootCause = rc; U.act(() => CT.audit('NC_ROOT_CAUSE', 'ncs', n.id, { rootCause: rc })); } const t = U.val(b, '[data-ca]'); if (!t) { done(); return true; } if (!U.act(() => CT.addCorrectiveAction(n.id, t, { type: U.val(b, '[data-cat]'), owner: U.val(b, '[data-own]'), due: U.val(b, '[data-due]') }), 'Action recorded')) return false; done(); } }] : []),
      ...(n.status !== 'CLOSED' && NV.can('approve') ? [{ label: 'Close N/C', cls: 'primary', icon: 'check', onClick: (b) => { const t = U.val(b, '[data-ca]') || (n.actions || []).at(-1)?.text || ''; if (!U.act(() => CT.closeNC(n.id, t), 'N/C closed — original finding preserved')) return false; done(); } }] : []),
    ] });
  }

  /* ------------------------------------------------------------ UI-021 exceptions · UI-033 Master's suspension */
  function exceptionModal(pre = {}, done) {
    if (!U.need('plan', 'Requesting an exception')) return;
    const p9 = CT.config().profiles.STCW.para9.adopted;
    NV.modal({ title: 'Request exception', wide: true, body: `<div class="stack" style="gap:12px">
      <div class="field"><label>Exception type</label><select data-ty>${Object.entries(CT.EXCEPTION_TYPES).filter(([k]) => k !== 'EMERGENCY_DRILL_EXEMPT').map(([k, x]) => `<option value="${k}" ${k === 'STCW_FLAG_EXCEPTION' && !p9 ? 'disabled' : ''} ${k === (pre.type || 'OVERRIDING_OPERATIONAL') ? 'selected' : ''}>${esc(x.label)}${k === 'STCW_FLAG_EXCEPTION' && !p9 ? ' — not adopted in profile settings' : ''}</option>`).join('')}</select><span class="hint" data-note></span></div>
      <div class="form-grid"><div class="field"><label>From</label>${U.dt('data-s', pre.start || U.nowIso())}</div><div class="field"><label>To</label>${U.dt('data-e', pre.end || U.nowIso(1440))}</div></div>
      <div class="field"><label>Crew covered</label>${U.crewChecks('data-c', pre.crewIds || [])}</div>
      <div class="form-grid"><div class="field"><label>Legal basis *</label><textarea data-b rows="2" placeholder="Flag authorisation, agreement clause, STCW A-VIII/1 para …"></textarea></div><div class="field"><label>Circumstances</label><textarea data-ci rows="2" placeholder="What happened and why the limits could not be kept"></textarea></div>
        <div class="field"><label>Reference</label><input type="text" data-r placeholder="Flag circular / CBA clause / logbook ref."></div><div class="field"><label>Evidence reference</label><input type="text" data-ev placeholder="Deck log page, email, photo ref."></div>
        <div class="field"><label>Reason category</label><select data-rcat><option>Cargo operations</option><option>Port arrival / departure</option><option>Heavy weather</option><option>Machinery failure</option><option>Search and rescue</option><option>Other</option></select></div>
        <div class="field"><label>Requested treatment</label><input type="text" data-treat placeholder="e.g. 70 h weekly rest for 7 days"></div>
        <div class="field full"><label>Proposed compensatory rest</label><input type="text" data-prest placeholder="e.g. 12 h rest on arrival day"></div></div>
      <div class="banner info" data-scope></div>
      <div class="banner warn">${icon('alert')}<span>An exception never waives a breach automatically. It must be decided by an approver who did not raise it, and breaches stay visible with the reference (REG-020, SRC-080).</span></div></div>`,
    onMount: (b) => { const n = () => { const t = CT.EXCEPTION_TYPES[b.querySelector('[data-ty]').value]; b.querySelector('[data-note]').textContent = t.note; const sel = NV.selectedRegimes(); const not = sel.filter((p) => !t.profiles.includes(p)); const ap = store.data.users.filter((u) => u.active && (u.role === 'master' || u.approver) && u.username !== NV.auth.user.username).map((u) => u.name); b.querySelector('[data-scope]').innerHTML = `${icon('info')}<span><b>Required approver:</b> ${ap.length ? ap.map(esc).join(', ') : 'none available — another approver must be appointed'}.${not.length ? ` <b>Not covered:</b> this exception does not apply to ${not.map((p) => esc(CT.PROFILE_NAMES[p])).join(', ')} — those results stay as calculated.` : ''} Applies within its legal scope only; an administrator cannot waive the law.</span>`; }; n(); b.querySelector('[data-ty]').onchange = n; },
    actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Submit for approval', cls: 'primary', onClick: (b) => {
      if (!U.act(() => CT.requestException({ type: b.querySelector('[data-ty]').value, crewIds: U.checked(b, '[data-c]'), start: U.iso(b, '[data-s]'), end: U.iso(b, '[data-e]'), basis: U.val(b, '[data-b]'), reference: U.val(b, '[data-r]'), circumstances: U.val(b, '[data-ci]'), evidenceRef: U.val(b, '[data-ev]'), reasonCategory: U.val(b, '[data-rcat]'), treatment: U.val(b, '[data-treat]'), proposedRest: U.val(b, '[data-prest]'), ncId: pre.ncId }), 'Exception submitted — waiting for an approver')) return false;
      done && done();
    } }] });
  }
  NV.views.exceptions = (p, q) => {
    NV.setTitle('Exceptions & Suspension', 'Exceptions need approval; the Master’s suspension needs none but creates compensatory-rest obligations');
    const ct = CT.data();
    let tab = q.tab || 'exceptions';
    const root = NV.mount(`<div class="card"><div class="tabs" data-tabs></div><div class="card-b" data-body></div></div>`);
    const body = root.querySelector('[data-body]');
    U.tabs(root, [['exceptions', 'Exceptions', 'shield'], ['suspension', 'Master’s suspension', 'anchor']], tab, (t) => { tab = t; draw(); });
    const draw = () => {
      if (tab === 'exceptions') {
        const list = U.mine([...ct.exceptions].reverse(), (x) => x.crewIds || []);
        body.innerHTML = `<div class="toolbar">${NV.can('plan') ? `<button class="btn primary" data-new>${icon('plus')}Request exception</button>` : ''}<span class="spacer"></span></div>
          ${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Ref</th><th>Type</th><th>Crew</th><th>Period</th><th>Basis</th><th>Requested</th><th>Decision</th></tr></thead><tbody>${list.map((x) => `<tr><td class="mono small">${esc(x.ref)}</td><td class="small">${esc(CT.EXCEPTION_TYPES[x.type]?.label || x.type)}</td><td class="small">${x.crewIds.map((id) => esc(U.crewName(id))).join(', ')}</td><td class="small nowrap">${U.span(x.start, x.end)}</td><td class="small">${esc(x.basis || '')}${x.reference ? `<div class="faint">${esc(x.reference)}</div>` : ''}</td><td class="small">${esc(x.requestedBy || '')}</td><td>${U.statusChip(x.status)}${x.decidedBy ? `<div class="small faint">${esc(x.decidedBy)}${x.decisionReason ? ' — ' + esc(x.decisionReason) : ''}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : U.empty('shield', 'No exceptions', 'Exceptions are requested here or from an N/C record.')}`;
      } else {
        const list = U.mine([...ct.suspensions].reverse(), (x) => x.crewIds || []);
        body.innerHTML = `<div class="banner info mb">${icon('info')}<span>MLC A2.3 para 14 / STCW VIII/1: the Master may suspend the schedule of hours of rest for the immediate safety of the ship, persons on board or cargo, or to give assistance. No approval step applies; breaches are shown with the suspension reference and every person affected receives a compensatory-rest obligation (REG-046).</span></div>
          <div class="toolbar">${NV.can('master') ? `<button class="btn danger" data-susp>${icon('alert')}Record Master’s suspension</button>` : '<span class="small muted">Only the Master can record a suspension.</span>'}</div>
          ${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Ref</th><th>Period</th><th>Reason</th><th>Crew</th><th>Status</th><th></th></tr></thead><tbody>${list.map((s) => `<tr data-id="${s.id}"><td class="mono small">${esc(s.ref)}</td><td class="small nowrap">${U.span(s.start, s.end)}</td><td class="small">${esc(s.reason)}${s.position ? `<div class="faint">${esc(s.position)}</div>` : ''}</td><td class="small">${s.crewIds.map((id) => esc(U.crewName(id))).join(', ')}</td><td>${U.statusChip(s.status)}</td><td>${s.status === 'ACTIVE' && NV.can('master') ? '<button class="btn xs" data-end>End now</button>' : ''}</td></tr>`).join('')}</tbody></table></div>` : U.empty('anchor', 'No suspensions recorded', '')}`;
      }
    };
    draw();
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-new]')) return exceptionModal({}, draw);
      if (e.target.closest('[data-end]')) { U.act(() => CT.endSuspension(e.target.closest('tr').dataset.id, U.nowIso()), 'Suspension ended'); return draw(); }
      if (e.target.closest('[data-susp]')) return NV.modal({ title: 'Record Master’s suspension', wide: true, body: `<div class="stack" style="gap:12px">
          <div class="form-grid"><div class="field"><label>Start</label>${U.dt('data-s', U.nowIso(-60))}</div><div class="field"><label>End (leave empty if still in force)</label><input type="datetime-local" data-e></div></div>
          <div class="field"><label>Emergency / safety reason *</label><textarea data-r rows="2" placeholder="Fire in engine room — all hands"></textarea></div>
          <div class="field"><label>Ship’s position</label><input type="text" data-pos placeholder="e.g. 01°16'N 103°50'E"></div>
          <div class="field"><label>Legal basis</label><input type="text" data-lb value="${esc(NV.selectedRegimes().map((p) => ({ STCW: 'STCW Reg. VIII/1 / A-VIII/1 para 3', MLC: 'MLC Standard A2.3 para 14', US: '46 USC 8104 (emergency)' }[p])).join('; '))}"></div>
          <div class="field"><label>Narrative</label><textarea data-nar rows="2" placeholder="Sequence of events, actions taken"></textarea></div>
          <div class="field"><label>Crew affected</label>${U.crewChecks('data-c')}</div></div>`,
        actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Record suspension', cls: 'danger', onClick: (b) => { if (!U.act(() => CT.recordSuspension({ crewIds: U.checked(b, '[data-c]'), start: U.iso(b, '[data-s]'), end: U.iso(b, '[data-e]'), reason: U.val(b, '[data-r]'), position: U.val(b, '[data-pos]'), legalBasis: U.val(b, '[data-lb]'), narrative: U.val(b, '[data-nar]') }), 'Suspension recorded — compensatory-rest obligations opened')) return false; draw(); } }] });
    });
  };

  /* ------------------------------------------------------------ UI-023 obligations & rest plans */
  function restPlanModal({ crewId, obligationId }, done) {
    if (!U.need('plan', 'Planning compensatory rest')) return;
    NV.modal({ title: 'Plan compensatory rest', wide: true, body: `<div class="stack" style="gap:12px">
      <div class="field"><label>Crew member</label>${U.crewSelect('data-c', crewId)}</div>
      <div class="form-grid"><div class="field"><label>Rest from</label>${U.dt('data-s', U.nowIso(60))}</div><div class="field"><label>Rest until</label>${U.dt('data-e', U.nowIso(60 + 600))}</div></div>
      <div class="field"><label>Note</label><input type="text" data-n placeholder="Relieved from 12–16 watch by 3rd Officer"></div>
      <div data-check></div></div>`,
    onMount: (b) => {
      const check = () => {
        const c = store.crew(U.val(b, '[data-c]')), s = U.iso(b, '[data-s]'), e = U.iso(b, '[data-e]');
        if (!c || !s || !e || CT.isoToMin(e) <= CT.isoToMin(s)) return;
        const r = CT.checkRestPlan(c, s, e);
        const cf = CT.plannedWorkIn(c, s, e);
        b.querySelector('[data-check]').innerHTML = (cf ? `<div class="banner warn mb">${icon('alert')}<span><b>Conflict:</b> ${CT.fmtDur(cf)} of planned watch, cargo, maintenance or duty falls inside this rest. Arrange relief before approval.</span></div>` : '') + (r.ok ? `<div class="banner ok">${icon('shieldCheck')}<span>This rest restores rolling compliance over the next ${CT.config().horizon / 60} h${r.before ? ` (removes ${r.before} predicted breach${r.before > 1 ? 'es' : ''})` : ''}.</span></div>`
          : `<div class="banner warn">${icon('alert')}<span>Not sufficient — ${r.after} predicted breach(es) remain (${esc([...new Set(r.remaining)].join(', '))}). You may still submit it; the warning is kept on the plan (REG-018).</span></div>`);
      };
      b.addEventListener('change', check); check();
    },
    actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Submit for approval', cls: 'primary', onClick: (b) => {
      if (!U.act(() => CT.proposeRestPlan({ crewId: U.val(b, '[data-c]'), start: U.iso(b, '[data-s]'), end: U.iso(b, '[data-e]'), obligationId, note: U.val(b, '[data-n]') }), 'Rest plan submitted for approval')) return false;
      done && done();
    } }] });
  }
  NV.views.obligations = () => {
    NV.setTitle('Rest Planning', 'Compensatory-rest obligations and rest plans');
    CT.syncNow();
    const ct = CT.data();
    const root = NV.mount(`<div class="card mb"><div class="card-h"><h3>Obligations</h3><span class="small faint">From call-outs, Master’s suspensions and non-conformities</span></div><div class="card-b tight table-wrap" data-o></div></div>
      <div class="card"><div class="card-h"><h3>Rest plans</h3>${NV.can('plan') ? `<button class="btn sm primary" data-plan>${icon('plus')}Plan rest</button>` : ''}</div><div class="card-b tight table-wrap" data-p></div></div>`);
    const draw = () => {
      const ob = U.mine([...ct.obligations].reverse(), (o) => [o.crewId]);
      root.querySelector('[data-o]').innerHTML = ob.length ? `<table class="tbl"><thead><tr><th>Ref</th><th>Crew</th><th>Type</th><th>Source</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>${ob.map((o) => `<tr data-id="${o.id}"><td class="mono small">${esc(o.ref)}</td><td>${esc(U.crewName(o.crewId))}</td><td class="small">${esc(CT.OBLIGATION_TYPES[o.type])}<div class="faint">${esc(o.note)}</div></td><td class="mono small">${esc(o.sourceRef || '')}</td><td class="small nowrap">${U.when(o.due)}</td><td>${U.statusChip(o.status)}</td><td>${o.status === 'OPEN' && NV.can('plan') ? '<button class="btn xs" data-pl>Plan rest</button>' : ''}</td></tr>`).join('')}</tbody></table>` : U.empty('check', 'No obligations', '');
      const pl = U.mine([...ct.restPlans].reverse(), (p) => [p.crewId]);
      root.querySelector('[data-p]').innerHTML = pl.length ? `<table class="tbl"><thead><tr><th>Ref</th><th>Crew</th><th>Rest period</th><th>Check</th><th>Status</th></tr></thead><tbody>${pl.map((p) => `<tr><td class="mono small">${esc(p.ref)}</td><td>${esc(U.crewName(p.crewId))}</td><td class="small nowrap">${U.span(p.start, p.end)}${p.note ? `<div class="faint">${esc(p.note)}</div>` : ''}</td><td class="small">${p.warning ? `<span class="chip warn">warning</span> ${esc(p.warning)}` : '<span class="chip ok">restores compliance</span>'}</td><td>${U.statusChip(p.status)}${p.delivered ? `<div class="small faint">${p.deliveredWork ? `interrupted (${p.deliveredWork} min work)` : 'delivered'}</div>` : ''}</td></tr>`).join('')}</tbody></table>` : U.empty('clock', 'No rest plans', '');
    };
    draw();
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-plan]')) return restPlanModal({}, draw);
      if (e.target.closest('[data-pl]')) { const o = ct.obligations.find((x) => x.id === e.target.closest('tr').dataset.id); return restPlanModal({ crewId: o.crewId, obligationId: o.id }, draw); }
    });
  };

  /* ------------------------------------------------------------ UI-024 approvals */
  NV.views.approvals = () => {
    NV.setTitle('Approvals', 'Requests waiting for a decision — the requester can never approve their own request');
    const root = NV.mount(`<div class="card"><div class="card-b tight table-wrap" data-t></div></div>`);
    const me = NV.auth.user.username;
    const draw = () => {
      const rows = CT.pendingApprovals();
      root.querySelector('[data-t]').innerHTML = rows.length ? `<table class="tbl"><thead><tr><th>Request</th><th>Crew</th><th>Details</th><th>Reason</th><th>Requested by</th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr data-i="${i}"><td><b class="small">${esc(r.kind)}</b><div class="mono small faint">${esc(r.item.ref || '')}</div></td><td class="small">${r.crewIds.map((id) => esc(U.crewName(id))).join(', ') || '—'}</td><td class="small">${esc(r.summary)}</td><td class="small">${esc(r.reason || '')}</td><td class="small">${esc(r.item.requestedBy)}${r.item.requestedBy === me ? ' <span class="chip sm">you</span>' : ''}<div class="faint">${U.when(r.item.requestedAt)}</div></td>
        <td class="nowrap">${!NV.can('approve') ? '<span class="small faint">Approver only</span>' : r.item.requestedBy === me ? '<span class="small muted">You raised this request –<br>another approver is required</span>' : `<button class="btn xs primary" data-dec="APPROVED">${r.list === 'acks' ? 'Resolve' : 'Approve'}</button> <button class="btn xs" data-dec="REJECTED">Reject</button>`}</td></tr>`).join('')}</tbody></table>` : U.empty('check', 'Nothing waiting', 'Manual entries, corrections, exceptions and rest plans appear here.');
      root._rows = rows;
    };
    draw();
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dec]');
      if (!b) return;
      const r = root._rows[+e.target.closest('tr').dataset.i];
      const dec = b.dataset.dec;
      NV.modal({ title: `${dec === 'APPROVED' ? 'Approve' : 'Reject'} — ${r.kind}`, body: `<p class="muted">${esc(r.summary)}</p><div class="field"><label>Reason${dec === 'REJECTED' ? ' *' : ''}</label><textarea data-r rows="2"></textarea></div>`,
        actions: [{ label: 'Cancel', cls: 'ghost' }, { label: dec === 'APPROVED' ? 'Approve' : 'Reject', cls: dec === 'APPROVED' ? 'primary' : 'danger', onClick: (m) => {
          const why = U.val(m, '[data-r]');
          if (dec === 'REJECTED' && why.length < 3) { NV.toast('Give a reason for rejecting', 'error'); return false; }
          let err = null;
          try { CT.approve(r.list, r.item.id, dec, why); } catch (ex) { err = ex.message; }
          CT.save();
          if (err) { NV.toast(err, 'error', 5000); return; }
          NV.toast(dec === 'APPROVED' ? 'Approved' : 'Rejected'); CT.syncNow(true); draw();
        } }] });
    });
  };

  /* ------------------------------------------------------------ UI-028 audit log */
  NV.views.audit = () => {
    NV.setTitle('Audit Log', 'Append-only, hash-chained record of every action');
    const ct = CT.data();
    let q = '';
    const root = NV.mount(`<div class="toolbar"><div class="input-icon" style="width:280px">${icon('search')}<input type="search" data-q placeholder="Search action, actor, entity…"></div><button class="btn" data-verify>${icon('shieldCheck')}Verify hash chains</button><span class="spacer"></span><button class="btn sm" data-csv>${icon('download')}CSV</button></div>
      <div data-res></div><div class="card"><div class="card-b tight table-wrap" data-t></div></div>`);
    const draw = () => {
      let list = [...ct.audit].reverse();
      if (q) list = list.filter((a) => `${a.action} ${a.actor} ${a.entity} ${a.entityId} ${JSON.stringify(a.meta)}`.toLowerCase().includes(q));
      root.querySelector('[data-t]').innerHTML = list.length ? `<table class="tbl"><thead><tr><th>#</th><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th><th>Correlation</th><th>Hash</th></tr></thead><tbody>${list.slice(0, 400).map((a) => `<tr><td class="mono small">${a.seq}</td><td class="small nowrap">${U.when(a.at)}</td><td class="small">${esc(a.actor)}</td><td class="small"><b>${esc(a.action)}</b></td><td class="small">${esc(a.entity)}<div class="faint mono">${esc(String(a.entityId).slice(0, 18))}</div></td><td class="small muted" style="max-width:340px">${esc(JSON.stringify(a.meta)).slice(0, 220)}</td><td class="hash">${esc((a.correlationId || '').slice(-8))}</td><td class="hash" title="${esc(a.hash)}">${esc(a.hash.slice(0, 10))}…</td></tr>`).join('')}</tbody></table>` : U.empty('list', 'No entries', '');
    };
    draw();
    root.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value.trim().toLowerCase(); draw(); } });
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-verify]')) {
        const r = CT.verifyChains();
        const line = (n, x) => `${x.ok ? icon('check') : icon('alert')} <b>${n}</b>: ${x.rows} rows — ${x.ok ? 'chain intact' : `chain broken at row ${x.brokenAt}`}`;
        root.querySelector('[data-res]').innerHTML = `<div class="banner ${r.audit.ok && r.events.ok ? 'ok' : 'danger'} mb"><span>${line('Audit log', r.audit)}<br>${line('Raw terminal events', r.events)}</span></div>`;
      }
      if (e.target.closest('[data-csv]')) {
        const rows = [['seq', 'at', 'actor', 'action', 'entity', 'entityId', 'meta', 'prev', 'hash']];
        ct.audit.forEach((a) => rows.push([a.seq, a.at, a.actor, a.action, a.entity, a.entityId, JSON.stringify(a.meta), a.prev, a.hash]));
        NV.download('audit-log.csv', NV.toCSV(rows), 'text/csv');
      }
    });
  };

  /* ------------------------------------------------------------ regulatory test runner */
  NV.views.regtests = () => {
    NV.setTitle('Regulatory & Integration Tests', 'REG-001 … REG-055 (NAV-TECH-REG-001) and INT-001 … INT-015 (NAV-TECH-API-001)');
    const root = NV.mount(`<div class="banner info mb">${icon('info')}<span>Each case runs in an isolated sandbox with its own vessel, crew, configuration and frozen clock — your data is not changed.</span></div>
      <div class="toolbar"><button class="btn primary" data-run>${icon('play')}Run all ${CT.REG_TESTS.length + (CT.INT_TESTS || []).length} tests</button><span class="spacer"></span><span data-sum class="small muted"></span></div>
      <div class="card"><div class="card-b tight table-wrap" data-t>${U.empty('play', 'Not run yet', 'Press “Run all tests”.')}</div></div>`);
    root.addEventListener('click', (e) => {
      if (!e.target.closest('[data-run]')) return;
      root.querySelector('[data-t]').innerHTML = '<p class="small muted" style="padding:16px">Running…</p>';
      setTimeout(() => {
        const res = [...CT.runRegTests(), ...(CT.runIntTests ? CT.runIntTests() : [])];
        const pass = res.filter((r) => r.pass).length;
        root.querySelector('[data-sum]').innerHTML = `<b style="color:var(--${pass === res.length ? 'ok' : 'danger'})">${pass} / ${res.length} passed</b> · ${res.reduce((s, r) => s + r.ms, 0)} ms`;
        root.querySelector('[data-t]').innerHTML = `<table class="tbl reg-res"><thead><tr><th>Case</th><th>Scenario</th><th>Expected</th><th>Result</th></tr></thead><tbody>${res.map((r) => `<tr><td class="mono nowrap"><b>${esc(r.id)}</b></td><td><b class="small">${esc(r.title)}</b><div class="checks">${r.checks.map((c) => `<div class="${c.pass ? '' : 'bad'}">${c.pass ? '✓' : '✗'} ${esc(c.msg)}</div>`).join('')}${r.error ? `<div class="bad">Error: ${esc(r.error)}</div>` : ''}</div></td><td class="small muted">${esc(r.expected)}</td><td>${r.pass ? '<span class="chip ok">Pass</span>' : '<span class="chip danger">Fail</span>'}</td></tr>`).join('')}</tbody></table>`;
      }, 30);
    });
  };
})();
