/* Navium CrewTime — further screens from NAV-TECH-UI-001 v1.1
 *   UI-006 Enrolment (privacy notice, consent, fingerprint or fallback credential)
 *   UI-014 Regulatory rule detail · UI-017 Schedule simulation · UI-026 Crew portal · UI-030 System health
 */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;
  const CT = NV.CT;
  const U = NV.ctui;
  const hrs = (min) => (min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`);

  /* ------------------------------------------------------------ credentials & consent (DB: credentials, biometric_consents) */
  CT.NOTICE_VERSION = 'PN-2026.1';
  CT.credentialLabel = (c) => {
    const cr = CT.credential(c);
    if (cr.type === 'FINGERPRINT') return cr.enrolled ? 'Fingerprint' : 'Not enrolled';
    if (cr.type === 'CARD_PIN') return 'Card + PIN';
    return cr.type;
  };
  CT.recordConsent = (crewId, decision) => {
    const ct = CT.data();
    const rec = { id: CT.uid('cs'), crewId, noticeVersion: CT.NOTICE_VERSION, basis: 'Consent (attendance purpose only)', decision, recordedAt: new Date().toISOString(), by: CT.user().username, withdrawnAt: null };
    ct.consents.push(rec);
    CT.audit('BIOMETRIC_CONSENT_RECORDED', 'biometric_consents', rec.id, { crewId, decision, notice: CT.NOTICE_VERSION });
    return rec;
  };
  CT.enrolFingerprint = (crewId, fingers, quality, consentId) => {
    const c = store.crew(crewId);
    c.credential = { type: 'FINGERPRINT', enrolled: true, fingers, quality, version: (c.credential?.version || 0) + 1, enrolledAt: new Date().toISOString(), consentId,
      templateRef: 'held in terminal secure storage (no template stored by Navium)', distributedTo: CT.data().devices.filter((d) => d.status !== 'DISABLED').map((d) => d.code), consent: 'ACCEPTED' };
    CT.audit('CREDENTIAL_ENROLLED', 'credentials', crewId, { type: 'FINGERPRINT', fingers, quality, terminals: c.credential.distributedTo });
  };
  CT.issueFallback = (crewId, why) => {
    const c = store.crew(crewId);
    const card = 'CARD-' + String(Math.floor(100000 + Math.random() * 899999));
    c.credential = { type: 'CARD_PIN', enrolled: true, cardRefHash: NV.sha256(card).slice(0, 16), cardNo: card, version: (c.credential?.version || 0) + 1, enrolledAt: new Date().toISOString(), reason: why, consent: why === 'Declined biometric processing' ? 'DECLINED' : c.credential?.consent || 'N/A' };
    CT.audit('CREDENTIAL_FALLBACK_ISSUED', 'credentials', crewId, { type: 'CARD_PIN', reason: why });
    return card;
  };
  CT.withdrawConsent = (crewId) => {
    const ct = CT.data();
    ct.consents.filter((x) => x.crewId === crewId && x.decision === 'ACCEPTED' && !x.withdrawnAt).forEach((x) => (x.withdrawnAt = new Date().toISOString()));
    CT.audit('BIOMETRIC_CONSENT_WITHDRAWN', 'biometric_consents', crewId, { templatesRevokedOn: ct.devices.map((d) => d.code) });
    return CT.issueFallback(crewId, 'Consent withdrawn — fingerprint templates revoked');
  };

  /* ------------------------------------------------------------ UI-006 enrolment wizard */
  CT.enrolModal = (crewId, done) => {
    if (!U.need('edit', 'Enrolment')) return;
    const c = store.crew(crewId);
    let step = 1, consent = null, tries = 0;
    const m = NV.modal({ title: `Enrolment — ${c.name}`, wide: true, body: '<div data-w></div>', actions: [{ label: 'Close', cls: 'ghost' }] });
    const host = () => document.querySelector('.modal [data-w]');
    const draw = () => {
      const h = host(); if (!h) return;
      if (step === 1) h.innerHTML = `<div class="stack" style="gap:12px">
        <div class="banner info">${icon('info')}<span><b>Step 1 of 2 — Biometric privacy notice</b> (version ${CT.NOTICE_VERSION})</span></div>
        <div class="card"><div class="card-b small" style="line-height:1.6">
          <p>Navium CrewTime uses your fingerprint <b>only to record when you start and end work</b>, so that your hours of rest can be checked under STCW and MLC.</p>
          <ul style="margin:6px 0;padding-left:18px"><li>The fingerprint template stays in the terminal’s secure storage. <b>No fingerprint image is ever stored.</b></li>
          <li>Only authorised officers can see your attendance events; every access is logged.</li>
          <li>The template is deleted when you sign off or withdraw consent. Your statutory hours records are kept as the law requires.</li>
          <li>You may <b>decline</b>. You will then use a card + PIN instead, with no disadvantage.</li></ul>
          <p class="muted">Legal basis: consent / legal obligation for records of hours (MLC A2.3 para 12, STCW A-VIII/1). Applicable law: India DPDP Act 2023, Singapore PDPA, EU GDPR where relevant.</p></div></div>
        <div class="row" style="gap:8px"><button class="btn primary" data-acc>${icon('check')}Seafarer accepts fingerprint use</button><button class="btn" data-dec>Seafarer declines — issue card + PIN</button></div></div>`;
      else if (step === 2) h.innerHTML = `<div class="stack" style="gap:12px">
        <div class="banner ok">${icon('check')}<span>Consent recorded (${esc(consent.id)}). <b>Step 2 of 2 — Fingerprint enrolment</b></span></div>
        <div class="field"><label>Fingers to enrol</label><div class="row" style="gap:10px;flex-wrap:wrap">${['Right index', 'Right middle', 'Left index', 'Left middle'].map((f, i) => `<label class="check"><input type="checkbox" data-f value="${f}" ${i < 2 ? 'checked' : ''}><span>${f}</span></label>`).join('')}</div></div>
        <div class="field"><label>Enrolment terminal</label><select data-dev>${CT.data().devices.map((d) => `<option>${esc(d.code)}</option>`).join('')}</select></div>
        <div data-res></div>
        <div class="row" style="gap:8px"><button class="btn primary" data-scan>${icon('user')}Start terminal enrolment</button>${tries ? '<button class="btn" data-fb>Use card + PIN instead</button>' : ''}</div>
        <p class="small muted">Quality below 70 must be repeated. After 3 failed attempts a fallback credential is issued.</p></div>`;
    };
    document.querySelector('.modal-back')?.addEventListener('click', (e) => {
      if (e.target.closest('[data-acc]')) { consent = CT.recordConsent(crewId, 'ACCEPTED'); CT.save(); step = 2; return draw(); }
      if (e.target.closest('[data-dec]')) { CT.recordConsent(crewId, 'DECLINED'); CT.issueFallback(crewId, 'Declined biometric processing'); CT.save(); NV.toast('Decision recorded — card + PIN issued; the PIN is handed over sealed'); document.querySelector('.modal-back')?.remove(); return done && done(); }
      if (e.target.closest('[data-fb]')) { CT.issueFallback(crewId, 'Enrolment quality failed'); CT.save(); NV.toast('Card + PIN issued'); document.querySelector('.modal-back')?.remove(); return done && done(); }
      if (e.target.closest('[data-scan]')) {
        const fingers = [...document.querySelectorAll('.modal [data-f]')].filter((x) => x.checked).map((x) => x.value);
        if (!fingers.length) return NV.toast('Select at least one finger', 'error');
        tries++;
        const q = tries === 1 && Math.random() < 0.3 ? 55 + Math.floor(Math.random() * 14) : 72 + Math.floor(Math.random() * 26);
        if (q < 70) {
          CT.audit('ENROLMENT_QUALITY_FAILED', 'credentials', crewId, { quality: q, attempt: tries });
          if (tries >= 3) { CT.issueFallback(crewId, 'Enrolment quality failed 3 times'); CT.save(); NV.toast('Quality failed 3 times — card + PIN issued', 'warn'); document.querySelector('.modal-back')?.remove(); return done && done(); }
          draw(); document.querySelector('.modal [data-res]').innerHTML = `<div class="banner warn">${icon('alert')}<span>Quality ${q} / 100 — below 70. Clean the sensor and try again (attempt ${tries} of 3).</span></div>`;
          return;
        }
        CT.enrolFingerprint(crewId, fingers, q, consent.id); CT.save();
        const cr = store.crew(crewId).credential;
        document.querySelector('.modal [data-res]').innerHTML = `<div class="banner ok">${icon('shieldCheck')}<span>Quality ${q} / 100 — enrolled. Template distributed to ${cr.distributedTo.map(esc).join(', ')}; receipt confirmed by each terminal.</span></div>`;
        document.querySelector('.modal [data-scan]').disabled = true;
        done && done();
      }
    });
    draw();
    return m;
  };

  /* ------------------------------------------------------------ UI-014 rule detail */
  CT.ruleDetail = (rsId) => {
    const rs = CT.ruleSets().find((x) => x.id === rsId);
    if (!rs) return;
    const hist = CT.data().configHistory.filter((h) => h.effective);
    const ver = NV.sha256(JSON.stringify(CT.config().profiles)).slice(0, 12);
    const W = { 1440: '24 h', 4320: '72 h', 10080: '7 days' };
    const rows = [...rs.rules.map((r) => [r.code, r.kind === 'rest' ? 'Minimum rest' : 'Maximum work', W[r.W] || r.W + ' min', `${r.thr} min (${hrs(r.thr)})`, r.kind === 'rest' ? '≥' : '≤']),
      ...(rs.split ? [['REST_SPLIT_COUNT', 'Rest periods', '24 h', `${rs.split.max}${rs.para9 ? ' (3 under para 9)' : ''}`, '≤'], ['REST_BLOCK_MIN', 'Longest rest period', '24 h', `${rs.split.block} min`, '≥'], ['REST_GAP_MAX', 'Interval between rest periods', '—', `${rs.split.gap} min`, '≤']] : []),
      ...(rs.para9 ? [['EXC_MAX_DAYS_PER_7D', 'Para 9 split-rest days', '7 days', '2', '≤'], ['EXC_MAX_CONSEC_WEEKS', 'Para 9 weekly exception', '—', '2 consecutive weeks', '≤'], ['EXC_SPACING_FACTOR', 'Spacing between exceptions', '—', '2 × duration', '≥']] : [])];
    NV.modal({ title: `Rule detail — ${rs.name}`, wide: true, body: `<div class="stack" style="gap:12px">
      <div class="grid g3"><div class="stat"><div class="l">Rule set</div><div class="v" style="font-size:15px">${esc(rs.id)}</div></div><div class="stat"><div class="l">Rule version</div><div class="v hash" style="font-size:14px">${esc(ver)}</div></div><div class="stat"><div class="l">Effective</div><div class="v" style="font-size:15px">${hist.length ? esc(D.fmt(hist.at(-1).effective)) : 'From installation'}</div></div></div>
      <p class="small"><b>Source:</b> ${esc(rs.source)}</p>
      <div class="table-wrap"><table class="tbl compact"><thead><tr><th>Rule code</th><th>Measures</th><th>Window</th><th>Threshold</th><th>Operator</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="mono small">${esc(r[0])}</td><td class="small">${esc(r[1])}</td><td class="small">${esc(r[2])}</td><td class="small"><b>${esc(r[3])}</b></td><td>${esc(r[4])}</td></tr>`).join('')}</tbody></table></div>
      <p class="small"><b>Applicability:</b> ${rs.profile === 'STCW' || rs.id === 'US_STCW_REST' ? 'watchkeepers and designated safety, security and pollution-prevention duties' : rs.id === 'US_TANKER_WORK' ? 'tanker vessels' : 'all seafarers'}${rs.id === 'US_STCW_REST' ? ', vessels beyond the boundary line' : ''}.
        <b>Drills & emergencies:</b> ${rs.drill === 'COUNT_BUT_EXEMPT' ? 'counted as work, exempt from the breach decision' : 'counted as work and assessed'}. <b>Short breaks</b> under ${rs.q} min count as work.</p>
      <p class="small muted">Windows are half-open [t − W, t) and evaluated at every breakpoint. A new version never rewrites earlier results: windows ending before an effective date use the earlier version. Legal sign-off: <i>pending — see SRC Annex B</i>.</p></div>`, actions: [{ label: 'Close', cls: 'primary' }] });
  };

  /* ------------------------------------------------------------ UI-017 schedule simulation */
  NV.views.simulate = (p, q) => {
    NV.setTitle('Schedule Simulation', 'Current plan vs proposed plan — projected compliance for every selected regime');
    const crewList = U.onboard();
    let crewId = q.crew || crewList[0]?.id;
    let date = q.date || D.add(D.today(), 1);
    let proposed = null;
    const root = NV.mount(`<div class="card mb"><div class="card-b"><div class="form-grid">
        <div class="field"><label>Crew member</label>${U.crewSelect('data-c', crewId, crewList)}</div>
        <div class="field"><label>Day to change</label><input type="date" data-d value="${date}" min="${D.today()}"></div></div>
        <p class="small muted mt">Paint the proposed day below. Nothing is saved until you choose “Save as plan” — planned work is never written as actual.</p></div></div>
      <div class="grid g2 mb"><div class="card"><div class="card-h"><h3>Current plan</h3></div><div class="card-b" data-cur></div></div>
        <div class="card"><div class="card-h"><h3>Proposed plan</h3></div><div class="card-b" data-ed></div></div></div>
      <div class="card"><div class="card-h"><h3>Projected compliance (day before → 2 days after)</h3><div class="row" style="gap:8px">${NV.can('plan') ? `<button class="btn sm primary" data-save>${icon('save')}Save as plan</button>` : ''}</div></div><div class="card-b" data-res></div></div>`);
    const crew = () => store.crew(crewId);
    const current = () => store.dayValue(crew(), date) || S.empty;
    const result = (ov) => {
      const ev = NV.evaluate(crew(), D.add(date, -1), D.add(date, 2), ov);
      return D.range(D.add(date, -1), D.add(date, 2)).map((d) => ({ d, r: ev[d] }));
    };
    const draw = () => {
      if (!crew()) return;
      proposed = proposed || current();
      root.querySelector('[data-cur]').innerHTML = `${NV.miniBar(current())}<p class="small muted mt">${esc(S.rangesText(current(), (c) => c !== '0') || 'no work')}</p>`;
      const cur = result(null), pro = result({ [date]: { s: proposed } });
      const cell = (x) => (x.r.off ? '<span class="faint">off</span>' : x.r.ncs.length ? x.r.ncs.map((n) => `<div class="small" style="color:var(--danger)">• ${esc(n.msg)}${n.predicted ? ' <span class="chip warn sm">predicted</span>' : ''}</div>`).join('') : '<span class="chip ok">Compliant</span>');
      const first = pro.find((x) => !x.r.off && x.r.ncs.length);
      root.querySelector('[data-res]').innerHTML = `${first ? `<div class="banner danger mb">${icon('alert')}<span>First predicted violation on <b>${esc(D.fmt(first.d))}</b>: ${esc(first.r.ncs[0].msg)}</span></div>` : `<div class="banner ok mb">${icon('shieldCheck')}<span>The proposed plan is compliant under ${esc(NV.regimeLabel())}.</span></div>`}
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Day</th><th>Current plan</th><th>Proposed plan</th></tr></thead><tbody>${pro.map((x, i) => `<tr><td class="nowrap"><b>${esc(D.fmt(x.d))}</b>${x.d === date ? ' <span class="chip info sm">changed</span>' : ''}</td><td>${cell(cur[i])}</td><td>${cell(x)}</td></tr>`).join('')}</tbody></table></div>`;
    };
    const mountEd = () => { proposed = null; draw(); NV.scheduleEditor(root.querySelector('[data-ed]'), { value: proposed, onChange: (v) => { proposed = v; draw(); } }); };
    mountEd();
    root.addEventListener('change', (e) => {
      if (e.target.matches('[data-c]')) { crewId = e.target.value; mountEd(); }
      if (e.target.matches('[data-d]') && D.valid(e.target.value)) { date = e.target.value; mountEd(); }
    });
    root.addEventListener('click', (e) => {
      if (!e.target.closest('[data-save]')) return;
      if (!store.onboard(crew(), date)) return NV.toast('Not on board on that day', 'error');
      store.setDay(crewId, date, proposed, 'Planned via schedule simulation');
      CT.audit('SCHEDULE_PLANNED', 'schedule_assignments', crewId, { date, plan: S.rangesText(proposed, (c) => c !== '0') });
      store.save({ system: true }); CT.syncNow(true);
      NV.toast('Plan saved — predictions recalculated');
      draw();
    });
  };

  /* ------------------------------------------------------------ UI-026 crew portal */
  CT.raiseDiscrepancy = ({ crewId, date, text }) => {
    const u = CT.user();
    if (u.crewId !== crewId && !NV.can('plan')) throw new Error('You can only raise a discrepancy on your own record');
    if ((text || '').trim().length < 5) throw new Error('Describe the discrepancy');
    const ct = CT.data();
    ct.seq.ds = (ct.seq.ds || 0) + 1;
    const x = { id: CT.uid('ds'), ref: `DS-${new Date().getUTCFullYear()}-${String(ct.seq.ds).padStart(4, '0')}`, type: 'DISCREPANCY', crewId, date, text, status: 'PENDING', requestedBy: u.username, requestedAt: new Date().toISOString() };
    ct.acks.push(x);
    CT.audit('DISCREPANCY_RAISED', 'crew_acknowledgements', x.id, { crewId, date });
    return x;
  };
  /** individual dashboard — every account that is not Administrator or Master lands here and sees only its own data */
  NV.views.portal = () => {
    const me = NV.auth.user;
    const crew = me.crewId ? store.crew(me.crewId) : null;
    NV.setTitle('My Dashboard', crew ? `${crew.name} · ${store.rankName(crew.rankId)}` : 'Your account');
    if (!crew) {
      return NV.mount(`<div class="card"><div class="card-b stack" style="gap:12px">
        ${NV.emptyState('user', 'No crew record linked to this account', 'Personal hours and compliance appear here once the Administrator links your login to your crew record (User Accounts).')}
        <div class="row" style="gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn" href="#/regulations">${icon('layers')}Regulations Guide</a><a class="btn" href="#/admin/rules">${icon('shield')}Regulatory Profiles</a></div></div></div>`);
    }
    const T = D.today();
    const ct = CT.data();
    const now = CT.nowMin();
    const s = CT.currentStatus(crew);
    const a = s.assessment;
    const ev = NV.evaluate(crew, D.add(T, -6), T);
    const today = ev[T] || {};
    const week = Object.values(ev).filter((x) => !x.off).reduce((t, x) => t + (x.work || 0), 0);
    const st = CT.stateAt(crew.id, now);
    const term = store.currentTerm(crew);
    const daysLeft = term && term.to >= T ? D.diff(T, term.to) : null;
    const ym = T.slice(0, 7), prevYm = D.add(ym + '-01', -1).slice(0, 7);
    const myNcs = ct.ncs.filter((n) => n.crewId === crew.id);
    const openNcs = myNcs.filter((n) => n.status !== 'CLOSED');
    const myAlerts = ct.alerts.filter((x) => x.crewId === crew.id && !x.ack).reverse().slice(0, 5);
    const myObl = ct.obligations.filter((o) => o.crewId === crew.id && !['DELIVERED', 'CLOSED'].includes(o.status));
    const myPlans = ct.restPlans.filter((p) => p.crewId === crew.id && p.status !== 'REJECTED' && !p.delivered);
    const mine = ct.acks.filter((x) => x.crewId === crew.id).reverse();
    const pred = a.ruleSets.filter((r) => r.applicable && r.st.earliest).sort((x, y) => x.st.earliest - y.st.earliest)[0];
    const att = store.att(crew.id, T) || store.openAtt(crew.id, T)?.rec || null;
    const attState = !att ? 'Not checked in' : att.out ? 'Checked out' : (att.breaks || []).some((b) => !b.end) ? 'On break' : 'Checked in';
    const tm = (iso) => (iso ? new Date(iso).toTimeString().slice(0, 5) : '—');
    /** hours (decimal) → "69:30 hr" — the engine works in whole minutes, so nothing is rounded away */
    const hm = (hours) => { const m = Math.max(0, Math.round((hours || 0) * 60)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} hr`; };
    const kpi = (ic, color, val, lbl, foot = '') => `<div class="card kpi"><div class="kpi-icon ${color}">${icon(ic)}</div><div><div class="kpi-val">${val}</div><div class="kpi-lbl">${esc(lbl)}</div>${foot ? `<div class="kpi-foot">${foot}</div>` : ''}</div></div>`;
    const sigRow = (m) => { const sg = store.sig(crew.id, m); return `<tr><td class="small"><b>${esc(D.monthLabel(+m.slice(0, 4), +m.slice(5, 7) - 1))}</b></td><td class="small">${sg.seafarer ? `<span class="chip ok sm">signed by you</span>` : `<span class="chip warn sm">not signed</span>`}</td><td class="small">${sg.master ? '<span class="chip ok sm">Master signed</span>' : '<span class="chip sm">awaiting Master</span>'}</td></tr>`; };

    const root = NV.mount(`
      <div class="card mb"><div class="card-b row" style="gap:16px;flex-wrap:wrap;align-items:center">
        ${NV.avatar(crew.name)}<div style="min-width:0"><h2 style="margin:0;font-size:20px">Hello, ${esc(crew.name.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()))}</h2>
        <div class="small muted">${esc(store.rankName(crew.rankId))}${crew.watchkeeper ? ' · watchkeeper' : ''} · ${esc(store.data.vessel.name || '')}${term ? ` · on board ${esc(D.fmt(term.from))} – ${esc(D.fmt(term.to))}${daysLeft !== null ? ` (${daysLeft} day${daysLeft === 1 ? '' : 's'} left)` : ''}` : ''}</div></div>
        <span class="spacer"></span><span class="small muted">Checked against ${esc(NV.regimeLabel())}</span> ${CT.statusChip(s.overall)}
      </div></div>

      <div class="kpi-row mb">
        ${kpi('clock', st.state === 'WORKING' ? 'blue' : 'teal', st.state === 'WORKING' ? 'Working' : 'Resting', 'Now (from terminal scans)', st.session ? `since ${esc(CT.fmtTime(st.session.start))} · ${esc(st.session.locations.at(-1)?.location || '')}` : '')}
        ${kpi('chart', 'blue', hm(today.work), 'Work today', `${hm(today.rest)} rest so far in the day`)}
        ${kpi('shieldCheck', (today.rest24 ?? 24) < 10 ? 'red' : 'green', hm(today.rest24 ?? 24), 'Least rest in any 24 h today', 'minimum 10:00 hr')}
        ${kpi('calendar', week > 72 ? 'amber' : 'teal', hm(week), 'Work in the last 7 days', `${hm(today.rest7)} rest in 7 days (min 77:00 hr)`)}
        ${kpi('alert', openNcs.length ? 'red' : 'green', openNcs.length, 'Open non-conformities', `${myNcs.length} recorded in total`)}
      </div>

      <div class="card mb"><div class="card-h"><h3>My last 7 days and next 3</h3><div class="row" style="gap:6px"><a class="btn sm" href="#/hours/${crew.id}">${icon('clock')}My hours record</a><a class="btn sm" href="#/events">${icon('list')}My scans</a></div></div><div class="card-b">${CT.timelineHtml(crew, D.add(T, -7), D.add(T, 3))}</div></div>

      <div class="grid g2 mb">
        <div class="card"><div class="card-h"><h3>My compliance</h3><a class="btn xs" href="#/compliance/${crew.id}">Details</a></div><div class="card-b tight table-wrap"><table class="tbl"><tbody>${a.ruleSets.map((r) => { const f = [...(r.st.actual || []), ...(r.st.predicted || [])][0]; return `<tr><td class="small"><b>${esc(r.rs.name)}</b>${r.applicable ? (f ? `<div style="color:var(--danger)">${esc(CT.episodeText(r.rs, f))}</div>` : '<div class="faint">no findings</div>') : `<div class="faint">${esc(r.reason)}</div>`}</td><td class="right">${CT.statusChip(r.st.status)}</td></tr>`; }).join('')}</tbody></table></div></div>
        <div class="card"><div class="card-h"><h3>Coming up</h3></div><div class="card-b stack" style="gap:10px">
          ${pred ? `<div class="banner danger">${icon('alert')}<span>Your plan breaks <b>${esc(pred.rs.short)}</b> at <b>${esc(CT.fmtLocal(pred.st.earliest))}</b> unless it changes. Tell your head of department.</span></div>` : `<div class="banner ok">${icon('shieldCheck')}<span>No breach predicted in the next ${CT.config().horizon / 60} hours.</span></div>`}
          ${[T, D.add(T, 1)].map((d) => `<div><div class="small muted">${d === T ? 'Today' : 'Tomorrow'} — ${esc(D.fmt(d))}</div>${NV.miniBar(store.dayValue(crew, d))}<div class="small faint">${esc(NV.S.rangesText(store.dayValue(crew, d) || '', (c) => c !== '0') || 'no work planned')}</div></div>`).join('')}
        </div></div>
      </div>

      <div class="mb">
        <div class="card"><div class="card-h"><h3>My alerts</h3><a class="btn xs" href="#/alerts">All my alerts</a></div><div class="card-b tight table-wrap">${myAlerts.length ? `<table class="tbl"><tbody>${myAlerts.map((x) => `<tr data-al="${x.id}"><td class="small">${esc(x.msg)}<div class="faint">${U.when(x.at)}</div></td><td class="nowrap"><button class="btn xs" data-ack>Acknowledge</button></td></tr>`).join('')}</tbody></table>` : U.empty('check', 'No open alerts', '')}</div></div>
      </div>

      <div class="grid g2 mb">
        <div class="card"><div class="card-h"><h3>Attendance today</h3><a class="btn xs" href="#/attendance">${icon('clipboard')}Time clock</a></div><div class="card-b"><div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <div class="stat"><div class="l">Status</div><div class="v" style="font-size:15px">${esc(attState)}</div></div>
          <div class="stat"><div class="l">Checked in</div><div class="v" style="font-size:15px">${tm(att?.in)}</div></div>
          <div class="stat"><div class="l">Checked out</div><div class="v" style="font-size:15px">${tm(att?.out)}</div></div></div></div></div>
        <div class="card"><div class="card-h"><h3>My monthly records</h3><a class="btn xs" href="#/hours/${crew.id}">Sign my record</a></div><div class="card-b tight table-wrap"><table class="tbl"><tbody>${sigRow(ym)}${sigRow(prevYm)}</tbody></table></div></div>
      </div>

      <div class="grid g2">
        <div class="card"><div class="card-h"><h3>Something wrong in my record?</h3></div><div class="card-b stack" style="gap:10px">
          <p class="small muted">Tell the Master here. You cannot change the statutory record yourself; an officer reviews your note and corrects the record if needed.</p>
          <div class="field"><label for="pdDate">Date</label><input type="date" id="pdDate" data-dd value="${T}" max="${T}"></div>
          <div class="field"><label for="pdText">What is wrong?</label><textarea id="pdText" data-dt rows="3" placeholder="e.g. I worked 13:00–15:00 on mooring stations but this is not shown"></textarea></div>
          <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" data-raise>${icon('alert')}Send to the Master</button>
          <button class="btn" data-dl>${icon('download')}Download my records (this month)</button></div></div></div>
        <div class="card"><div class="card-h"><h3>My discrepancies</h3></div><div class="card-b tight table-wrap">${mine.length ? `<table class="tbl"><tbody>${mine.map((x) => `<tr><td class="mono small">${esc(x.ref)}</td><td class="small">${esc(D.fmt(x.date))} — ${esc(x.text)}${x.decisionReason ? `<div class="faint">Reply: ${esc(x.decisionReason)}</div>` : ''}</td><td>${U.statusChip(x.status === 'APPROVED' ? 'RESOLVED' : x.status)}</td></tr>`).join('')}</tbody></table>` : U.empty('check', 'None raised', '')}</div></div>
      </div>`);
    root.addEventListener('click', (e) => {
      const al = e.target.closest('[data-ack]');
      if (al) { U.act(() => CT.ackAlert(al.closest('tr').dataset.al), 'Alert acknowledged'); NV.refreshChrome(); return NV.views.portal(); }
      if (e.target.closest('[data-dl]')) { const r = NV.api.request('GET', `/api/v1/timesheets?seafarerId=${crew.id}&month=${ym}`); if (r.status !== 200) return NV.toast(r.errors[0]?.message || 'Not available', 'error'); return NV.download(`my-hours-${ym}.csv`, NV.toCSV([['date', 'half-hour slots (0 rest, 1 work, 2 watch)', 'work_min', 'rest_min', 'day_min', 'findings'], ...r.data.days.map((d) => [d.date, d.slots || '', d.workMinutes, d.restMinutes, d.dayMinutes, d.findings.join('; ')]), [], ['record hash', r.data.recordHash]]), 'text/csv'); }
      if (!e.target.closest('[data-raise]')) return;
      if (U.act(() => CT.raiseDiscrepancy({ crewId: crew.id, date: U.val(root, '[data-dd]'), text: U.val(root, '[data-dt]') }), 'Discrepancy sent to the Master')) NV.views.portal();
    });
  };

  /* ------------------------------------------------------------ UI-030 system health */
  NV.views.health = () => {
    NV.setTitle('System Health', 'Application, storage, terminals, queues and integrity');
    const ct = CT.data();
    const chains = CT.verifyChains();
    const t = CT.nowMin();
    const browserDrift = Math.round((Date.now() / 60000 - t) * 60);
    const line = (ok, label, value, note = '') => `<tr><td>${ok === true ? '<span class="chip ok sm">OK</span>' : ok === false ? '<span class="chip danger sm">Check</span>' : '<span class="chip warn sm">Note</span>'}</td><td><b>${esc(label)}</b></td><td class="small">${value}</td><td class="small muted">${esc(note)}</td></tr>`;
    const queued = ct.outbox.filter((m) => m.status === 'QUEUED').length, failed = ct.outbox.filter((m) => m.status === 'FAILED').length;
    const syncQ = (ct.syncOutbox || []).filter((x) => x.status !== 'ACKNOWLEDGED').length;
    NV.mount(`<div class="card"><div class="card-b tight table-wrap"><table class="tbl"><thead><tr><th style="width:80px">State</th><th>Component</th><th>Value</th><th>Note</th></tr></thead><tbody>
      ${line(true, 'Application', 'Navium Crew & Watchkeeper — browser edition', 'Server, database and device adapters belong to the server edition')}
      ${line(true, 'Compliance engine', esc(CT.ENGINE_VERSION))}
      ${line(true, 'Rule package', esc(ct.config.packageVersion) + ` <span class="hash">${esc(NV.sha256(JSON.stringify(ct.config.profiles)).slice(0, 12))}</span>`)}
      ${line(store.sizeKB() < 4500, 'Local storage', `${store.sizeKB()} KB used`, 'Browser limit is about 5 MB — export and archive regularly')}
      ${line(chains.audit.ok && chains.events.ok && chains.corrections.ok, 'Hash chains', `audit ${chains.audit.ok ? 'intact' : 'BROKEN'} (${chains.audit.rows}) · events ${chains.events.ok ? 'intact' : 'BROKEN'} (${chains.events.rows}) · corrections ${chains.corrections.ok ? 'intact' : 'BROKEN'} (${chains.corrections.rows})`)}
      ${line(Math.abs(browserDrift) < 60, 'Clock', `ship’s time ${esc(CT.fmtTime(t))} ${esc(CT.fmtOffset(CT.offsetAt(t)))}`, 'Computer clock is the time source in the browser edition')}
      ${ct.devices.map((d) => line(d.status === 'ONLINE' && Math.abs(d.driftSec) <= CT.DRIFT_TOLERANCE, `Terminal ${d.code}`, `${esc(d.status)} · drift ${d.driftSec} s · buffered ${d.buffer || 0} · last event ${d.lastEvent ? esc(CT.fmtLocal(CT.isoToMin(d.lastEvent))) : '—'}`, `epoch ${d.epoch} · firmware ${d.firmware}`)).join('')}
      ${line(ct.online, 'Ship–shore link', ct.online ? 'Connected' : 'No connectivity')}
      ${line(!failed, 'Email queue', `${queued} queued · ${failed} failed`)}
      ${line(syncQ === 0 ? true : null, 'Sync outbox (vessel → shore)', `${syncQ} waiting`)}
      ${(() => { const f = ct.audit.filter((a) => a.action === 'LOGIN_FAILED' && Date.now() - Date.parse(a.at) < 86400000).length; const pr = ct.audit.filter((a) => /CONFIG|SUSPENSION|APPROVAL_REFUSED|PROFILES|DEVICE_TAMPER|CHAIN/.test(a.action) && Date.now() - Date.parse(a.at) < 86400000).length; return line(f < 5, 'Security monitoring (24 h)', `${f} failed sign-ins · ${pr} privileged / security actions`, 'Details in the Audit Log'); })()}
      ${line(true, 'Last backup', ct.backups.length ? esc(CT.fmtLocal(CT.isoToMin(ct.backups.at(-1).at))) : 'never', 'Options & Backup')}
      ${line(true, 'Last calculation', ct.runs.length ? esc(CT.fmtLocal(CT.isoToMin(ct.runs.at(-1).asOf))) : '—')}
      ${(() => { const ev = ct.events; const day = Date.now() - 86400000; const recent = ev.filter((e) => Date.parse(e.receivedAt) > day); const lat = recent.map((e) => Date.parse(e.receivedAt) - Date.parse(e.eventUtc)).filter((x) => x >= 0); return line(true, 'Event ingestion (24 h)', `${recent.length} events · ${ct.dupReceipts.length} duplicates · ${ev.filter((e) => e.authResult !== 'SUCCESS').length} failed authentications · ${ev.filter((e) => e.credentialType === 'CARD_PIN').length} fallback-credential scans${lat.length ? ` · median latency ${Math.round(lat.sort((a, b) => a - b)[Math.floor(lat.length / 2)] / 1000)} s` : ''}`); })()}
      ${line(!(ct.syncOutbox || []).some((x) => x.status === 'CONFLICT'), 'Sync backlog', `vessel → shore ${(ct.syncOutbox || []).filter((x) => x.status === 'PENDING').length} pending, ${(ct.syncOutbox || []).filter((x) => x.status === 'CONFLICT').length} conflicts · shore → vessel ${ct.packages.filter((x) => x.status === 'RECEIVED').length} packages waiting`)}
      ${line(true, 'API', `${(ct.apiLog || []).length} recent requests · ${(ct.apiLog || []).filter((x) => x.status >= 400).length} errors`, 'API Console (administrator)')}
      </tbody></table></div></div>`);
  };
})();
