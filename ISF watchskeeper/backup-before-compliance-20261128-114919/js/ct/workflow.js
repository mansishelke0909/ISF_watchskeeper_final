/* Navium CrewTime — operational workflows (records, exceptions, N/C register, obligations, alerts)
 *
 *   SRC-030…036  manual entries, corrections with reason and approval, original preserved
 *   SRC-037…039  drills / emergencies, on-call and call-outs (MLC A2.3 para 14)
 *   SRC-080…089  exceptions (no automatic waiver), Master's suspension (A2.3 para 14 / STCW VIII/1)
 *   SRC-090…099  N/C register, corrective action, compensatory rest, predictions PREVENTED
 *   SRC-135      ship's clock changes
 */
(function () {
  'use strict';
  const { D, store } = NV;
  const CT = NV.CT;
  const now = () => CT.nowMin();
  const iso = (m) => CT.minToIso(m);
  const who = () => CT.user().username;
  const need = (cond, msg) => { if (!cond) throw new Error(msg); };
  const validIv = (s, e) => { need(s && e, 'Start and end are required'); need(CT.isoToMin(e) > CT.isoToMin(s), 'End must be after start'); };
  const ref = (kind) => { const ct = CT.data(); ct.seq[kind] = (ct.seq[kind] || 0) + 1; return `${{ nc: 'NC', ex: 'EX', cr: 'CR', su: 'MS', ob: 'OB', rp: 'RP', mn: 'ME' }[kind]}-${new Date().getUTCFullYear()}-${String(ct.seq[kind]).padStart(4, '0')}`; };

  CT.EXCEPTION_TYPES = {
    STCW_FLAG_EXCEPTION: { label: 'STCW flag exception (A-VIII/1 para 9)', profiles: ['STCW'], note: 'Weekly rest may be reduced to 70 hrs and daily rest split into up to 3 periods, within the limits authorised by the flag State.' },
    MLC_COLLECTIVE_AGREEMENT: { label: 'MLC collective agreement (A2.3 para 13)', profiles: ['MLC'], note: 'Applies only to the MLC profile; STCW results remain independently calculated.' },
    EMERGENCY_DRILL_EXEMPT: { label: 'Emergency / drill exemption', profiles: ['MLC', 'STCW', 'US'], note: 'Documents drill or emergency time; whether time is exempt depends on each rule set.' },
    OVERRIDING_OPERATIONAL: { label: 'Overriding operational conditions', profiles: ['STCW', 'MLC'], note: 'Requires an approver decision. No automatic waiver — the breach remains visible with the reference.' },
  };
  CT.OBLIGATION_TYPES = {
    MASTER_SUSPENSION_COMP_REST: 'Compensatory rest after Master’s suspension',
    CALLOUT_COMP_REST: 'Compensatory rest after call-out',
    NC_CORRECTIVE_ACTION: 'Corrective action for non-conformity',
  };

  /* ---------------------------------------------------------------- manual entries (UI-011) */
  CT.addManual = ({ crewId, start, end, kind = 'WORK', reason, reasonCode, location, evidence, activity }) => {
    need(NV.can('plan'), 'Planning permission required');
    validIv(start, end);
    need((reason || '').trim().length >= 5, 'A reason of at least 5 characters is required');
    const m = { id: CT.uid('me'), ref: ref('mn'), crewId, kind, activity: activity || 'Other work', reasonCode: reasonCode || 'MISSED_SCAN', location: location || '', evidence: evidence || '', start, end, reason, status: 'PENDING', requestedBy: who(), requestedAt: new Date().toISOString() };
    CT.data().manual.push(m);
    CT.audit('MANUAL_ENTRY_REQUESTED', 'manual', m.id, { crewId, start, end, reason });
    return m;
  };

  /* ---------------------------------------------------------------- corrections (UI-008) — original never changed */
  CT.requestCorrection = ({ entityType, entityId, corrected, reason }) => {
    need((reason || '').trim().length >= 5, 'A reason is required for every correction');
    const ct = CT.data();
    // original value kept with the correction (record_corrections.original_value_json)
    const src = entityType === 'EVENT' ? ct.events.find((e) => e.eventId === entityId) : entityType === 'MANUAL' ? ct.manual.find((m) => m.id === entityId) : null;
    const original = src ? Object.fromEntries(Object.keys(corrected).filter((k) => k !== 'void').map((k) => [k, src[k] ?? null])) : null;
    const c = { id: CT.uid('cr'), ref: ref('cr'), entityType, entityId, original, corrected, reason, status: 'PENDING', requestedBy: who(), requestedAt: new Date().toISOString() };
    c.prevRowHash = [...ct.corrections].reverse().find((x) => x.rowHash)?.rowHash || 'GENESIS';
    c.rowHash = CT.correctionHash(c);
    ct.corrections.push(c);
    CT.audit('CORRECTION_REQUESTED', entityType, entityId, { ref: c.ref, corrected, reason });
    return c;
  };

  /* ---------------------------------------------------------------- drills & emergencies (UI-032) */
  CT.recordOp = ({ type, start, end, description, participants }) => {
    need(NV.can('plan'), 'Planning permission required');
    validIv(start, end);
    need(participants && participants.length, 'Select at least one participant');
    const o = { id: CT.uid('op'), type, start, end, description: description || '', participants: participants.map((crewId) => ({ crewId })), by: who(), at: new Date().toISOString() };
    CT.data().ops.push(o);
    CT.audit(`${type}_RECORDED`, 'operations', o.id, { start, end, participants: participants.length });
    return o;
  };

  /* ---------------------------------------------------------------- on-call & call-outs (MLC A2.3 para 14) */
  CT.recordOnCall = ({ crewId, start, end, note }) => {
    need(NV.can('plan'), 'Planning permission required');
    validIv(start, end);
    const o = { id: CT.uid('oc'), crewId, start, end, note: note || '', by: who(), at: new Date().toISOString() };
    CT.data().onCall.push(o);
    CT.audit('ON_CALL_RECORDED', 'on_call', o.id, { crewId, start, end });
    return o;
  };
  /** a call-out during rest counts as work and creates a compensatory-rest obligation (REG-047) */
  CT.recordCallOut = ({ crewId, start, end, reason, onCallId, alarmRef }) => {
    need(NV.can('plan'), 'Planning permission required');
    validIv(start, end);
    const crew = store.crew(crewId);
    const sched = crew ? store.defaultSchedule(crew) : '';
    const s0 = CT.isoToMin(start), e0 = CT.isoToMin(end);
    let restMin = 0; // minutes of the call-out that fell in scheduled rest
    for (let m = s0; m < e0; m++) { const lm = ((m + CT.offsetAt(m)) % 1440 + 1440) % 1440; if (sched && sched[Math.floor(lm / 30)] === '0') restMin++; }
    const oc = onCallId || CT.data().onCall.find((o) => o.crewId === crewId && CT.isoToMin(o.start) <= s0 && CT.isoToMin(o.end) >= e0)?.id || null;
    const c = { id: CT.uid('co'), crewId, start, end, reason: reason || '', alarmRef: alarmRef || '', onCallId: oc, disturbedRestMin: restMin, by: who(), at: new Date().toISOString() };
    CT.data().callOuts.push(c);
    const ob = CT.createObligation({ type: 'CALLOUT_COMP_REST', crewId, sourceRef: c.id, minutes: CT.isoToMin(end) - CT.isoToMin(start), note: `Call-out ${CT.fmtLocal(CT.isoToMin(start))}–${CT.fmtTime(CT.isoToMin(end))}: ${reason || ''}` });
    c.obligationId = ob.id;
    CT.audit('CALL_OUT_RECORDED', 'call_outs', c.id, { crewId, start, end, obligation: ob.ref });
    return c;
  };

  /* ---------------------------------------------------------------- Master's suspension (UI-033, REG-046) */
  CT.recordSuspension = ({ crewIds, start, end, reason, position, legalBasis, narrative }) => {
    need(NV.can('master'), 'Only the Master can suspend the hours-of-rest schedule');
    need(crewIds && crewIds.length, 'Select the crew members affected');
    need((reason || '').trim().length >= 5, 'State the emergency or safety reason');
    if (end) validIv(start, end);
    const s = { id: CT.uid('su'), ref: ref('su'), crewIds, start, end: end || null, reason, position: position || '', legalBasis: legalBasis || '', narrative: narrative || '', by: who(), at: new Date().toISOString(), status: end ? 'ENDED' : 'ACTIVE' };
    CT.data().suspensions.push(s);
    // no approval step — compensatory-rest obligation for every person affected
    s.obligations = crewIds.map((crewId) => CT.createObligation({ type: 'MASTER_SUSPENSION_COMP_REST', crewId, sourceRef: s.ref, note: `Master’s suspension ${s.ref}: ${reason}` }).id);
    CT.audit('MASTER_SUSPENSION_RECORDED', 'suspensions', s.id, { ref: s.ref, crew: crewIds.length, start, end, reason });
    return s;
  };
  CT.endSuspension = (id, end) => {
    need(NV.can('master'), 'Only the Master can end a suspension');
    const s = CT.data().suspensions.find((x) => x.id === id);
    need(s, 'Suspension not found');
    validIv(s.start, end);
    s.end = end; s.status = 'ENDED';
    CT.audit('MASTER_SUSPENSION_ENDED', 'suspensions', id, { end });
    return s;
  };

  /* ---------------------------------------------------------------- exceptions (UI-021) */
  CT.requestException = ({ type, crewIds, start, end, basis, reference, ncId, evidenceRef, circumstances, reasonCategory, treatment, proposedRest }) => {
    need(CT.EXCEPTION_TYPES[type], 'Unknown exception type');
    need(crewIds && crewIds.length, 'Select the crew members covered');
    validIv(start, end);
    need((basis || '').trim().length >= 5, 'State the supporting basis');
    if (type === 'STCW_FLAG_EXCEPTION') need(CT.config().profiles.STCW.para9.adopted, 'The STCW para 9 exception is not adopted in the regulatory profile settings');
    const ruleSetIds = CT.ruleSets().filter((r) => CT.EXCEPTION_TYPES[type].profiles.includes(r.profile)).map((r) => r.id);
    const x = { id: CT.uid('ex'), ref: ref('ex'), type, crewIds, ruleSetIds, start, end, basis, circumstances: circumstances || '', evidenceRef: evidenceRef || '', reasonCategory: reasonCategory || '', treatment: treatment || '', proposedRest: proposedRest || '', reference: reference || '', ncId: ncId || null, status: 'PENDING', requestedBy: who(), requestedAt: new Date().toISOString() };
    CT.data().exceptions.push(x);
    CT.audit('EXCEPTION_REQUESTED', 'exceptions', x.id, { ref: x.ref, type, crewIds, start, end });
    return x; // pending: no automatic waiver (REG-020)
  };

  /* ---------------------------------------------------------------- ship's time (UI-031) */
  CT.addClockChange = ({ utc, after, reason }) => {
    need(NV.can('edit'), 'Administrator or Master permission required');
    need(utc, 'Effective time required');
    const t = CT.isoToMin(utc);
    const before = CT.offsetAt(t - 1);
    need(after !== before, 'The new offset equals the current offset');
    need(Math.abs(after) <= 14 * 60, 'Offset must be within ±14 hrs');
    const ch = after - before;
    const c = { id: CT.uid('ck'), utc: iso(t), before, after, change: ch, reason: reason || '', dateLine: Math.abs(ch) >= 720, dateLineCrossing: ch <= -720 ? 'DAY_REPEATED' : ch >= 720 ? 'DAY_OMITTED' : 'NONE', orderedBy: who(), by: who(), at: new Date().toISOString() };
    CT.data().clock.push(c);
    store.version++;
    CT.audit('SHIP_CLOCK_CHANGED', 'clock', c.id, { utc: c.utc, before, after, reason });
    return c;
  };

  /* ---------------------------------------------------------------- obligations & compensatory rest (UI-023) */
  CT.createObligation = ({ type, crewId, sourceRef, minutes, note, ncId }) => {
    const ob = { id: CT.uid('ob'), ref: ref('ob'), type, crewId, sourceRef, ncId: ncId || null, minutes: minutes || null, note: note || '', status: 'OPEN', createdAt: new Date().toISOString(), due: iso(now() + 2880), planId: null };
    CT.data().obligations.push(ob);
    CT.audit('OBLIGATION_CREATED', 'obligations', ob.id, { ref: ob.ref, type, crewId, sourceRef });
    return ob;
  };
  /** propose rest; the plan is checked against the rolling rules before it can be approved (REG-018/019) */
  CT.proposeRestPlan = ({ crewId, start, end, obligationId, note }) => {
    need(NV.can('plan'), 'Planning permission required');
    validIv(start, end);
    const crew = store.crew(crewId);
    const check = CT.checkRestPlan(crew, start, end);
    check.conflictMin = CT.plannedWorkIn(crew, start, end);
    const p = { id: CT.uid('rp'), ref: ref('rp'), crewId, start, end, obligationId: obligationId || null, note: note || '', status: 'PENDING', check, warning: check.ok ? '' : `Proposed rest does not restore compliance — ${check.after} predicted breach(es) remain (${[...new Set(check.remaining)].join(', ')})`, requestedBy: who(), requestedAt: new Date().toISOString() };
    CT.data().restPlans.push(p);
    CT.audit('REST_PLAN_PROPOSED', 'rest_plans', p.id, { ref: p.ref, ok: check.ok, remaining: check.after });
    return p;
  };
  /** minutes of planned work (watch, cargo, maintenance, on-call duty) inside a proposed rest period (UI-023 conflict check) */
  CT.plannedWorkIn = (crew, start, end) => {
    const s = CT.isoToMin(start), e = CT.isoToMin(end);
    const tl = CT.timeline(crew, s, e);
    let n = 0; for (let i = 0; i < tl.n; i++) if (tl.st[i] === CT.STATE.WORK) n++;
    return n;
  };
  /** after approval the linked obligation becomes PLANNED; when the period has passed and the actual record shows rest, DELIVERED */
  CT.afterDecision = (list, item) => {
    const ct = CT.data();
    if (list === 'restPlans' && item.status === 'APPROVED' && item.obligationId) {
      const ob = ct.obligations.find((o) => o.id === item.obligationId);
      if (ob) { ob.status = 'PLANNED'; ob.planId = item.id; }
      const nc = ob?.ncId ? ct.ncs.find((n) => n.id === ob.ncId) : null;
      if (nc && nc.status !== 'CLOSED') nc.status = 'COMP_REST_PLANNED';
    }
    if (list === 'exceptions') {
      const nc = item.ncId ? ct.ncs.find((n) => n.id === item.ncId) : null;
      if (nc) { nc.status = item.status === 'APPROVED' ? 'EXCEPTION_APPROVED' : 'EXCEPTION_REJECTED'; nc.exceptionRef = item.ref; }
    }
    store.version++;
  };
  CT.approve = (list, id, decision, reason) => { const it = CT.decide(list, id, decision, reason); CT.afterDecision(list, it); return it; };

  /** delivery check: the actual timeline during an approved plan contains no work */
  CT.updateObligations = () => {
    const ct = CT.data(), t = now();
    for (const p of ct.restPlans.filter((x) => x.status === 'APPROVED' && !x.delivered && CT.isoToMin(x.end) <= t)) {
      const crew = store.crew(p.crewId);
      if (!crew) continue;
      const s = CT.isoToMin(p.start), e = CT.isoToMin(p.end);
      const tl = CT.timeline(crew, s, e);
      let work = 0; for (let i = 0; i < tl.n; i++) if (tl.st[i] === CT.STATE.WORK) work++;
      p.delivered = true; p.deliveredWork = work;
      const ob = ct.obligations.find((o) => o.id === p.obligationId);
      if (ob) ob.status = work === 0 ? 'DELIVERED' : 'OPEN';
      const nc = ob?.ncId ? ct.ncs.find((n) => n.id === ob.ncId) : null;
      if (nc && work === 0) nc.status = 'COMP_REST_DELIVERED';
      CT.audit(work === 0 ? 'COMP_REST_DELIVERED' : 'COMP_REST_INTERRUPTED', 'rest_plans', p.id, { work });
      if (work > 0) CT.raiseAlert({ key: `RPINT|${p.id}`, severity: 'POTENTIAL_NC', crewId: p.crewId, msg: `${store.crew(p.crewId)?.name}: compensatory rest ${p.ref} was interrupted by ${work} min of work — the obligation is open again`, recommended: 'Plan a new rest period' });
    }
  };
  /** close an N/C — the original finding stays in the register (REG-019) */
  CT.closeNC = (id, note) => {
    need(NV.can('approve'), 'Approver permission required');
    const nc = CT.data().ncs.find((n) => n.id === id);
    need(nc, 'N/C not found');
    need((note || '').trim().length >= 5, 'A closing note is required');
    nc.status = 'CLOSED'; nc.closedBy = who(); nc.closedAt = new Date().toISOString(); nc.closeNote = note;
    CT.audit('NC_CLOSED', 'ncs', id, { ref: nc.ref, note });
    return nc;
  };
  CT.addCorrectiveAction = (id, text, { owner, due, type } = {}) => {
    const nc = CT.data().ncs.find((n) => n.id === id);
    need(nc, 'N/C not found');
    need((text || '').trim().length >= 5, 'Describe the corrective action');
    nc.actions = nc.actions || [];
    nc.actions.push({ id: CT.uid('na'), at: new Date().toISOString(), by: who(), text, type: type || 'CORRECTIVE', owner: owner || who(), due: due || null, status: 'OPEN', completedAt: null });
    if (['OPEN', 'EXCEPTION_REJECTED'].includes(nc.status)) nc.status = 'CORRECTIVE_ACTION_PENDING';
    CT.audit('NC_ACTION_ADDED', 'ncs', id, { text });
  };

  CT.completeAction = (ncId, actionId) => {
    const nc = CT.data().ncs.find((n) => n.id === ncId);
    const a = nc?.actions?.find((x) => x.id === actionId);
    need(a, 'Action not found');
    a.status = 'DONE'; a.completedAt = new Date().toISOString(); a.completedBy = who();
    CT.audit('NC_ACTION_COMPLETED', 'nc_actions', actionId, { nc: nc.ref });
  };

  /* ---------------------------------------------------------------- N/C register, predictions & alerts */
  /**
   * Scan every crew member on board: actual episodes become N/C records (preserved, never deleted), predicted
   * episodes become forecasts; a forecast that disappears before its time is marked PREVENTED (REG-016).
   */
  /** reproducibility watermark of the calculation inputs (DB spec §5.2) */
  CT.inputWatermark = () => {
    const ct = CT.data();
    return NV.sha256(JSON.stringify([store.data.hours, ct.events.length, ct.events.at(-1)?.rowHash || '', ct.manual.map((m) => m.id + m.status), ct.ops.length, ct.onCall.length, ct.callOuts.length, ct.clock.length, ct.corrections.map((c) => c.id + c.status), ct.config])).slice(0, 16);
  };
  CT.sync = () => {
    const ct = CT.data(), t = now(), T = CT.localDateOf(t);
    const seen = new Set();
    // compliance run (compliance_runs): engine version + input watermark make results reproducible
    const run = { id: CT.uid('run'), asOf: iso(t), engineVersion: CT.ENGINE_VERSION, inputWatermark: CT.inputWatermark(), ruleVersion: NV.sha256(JSON.stringify(ct.config.profiles)).slice(0, 12), initiatedBy: who(), results: [] };
    const prevRun = ct.runs.at(-1);
    // scheduled hash-chain verification → security alert on a break (SRC-147)
    const chains = CT.verifyChains();
    for (const [name, r] of Object.entries(chains)) if (!r.ok) CT.raiseAlert({ key: `CHAIN|${name}|${r.brokenAt}`, severity: 'SECURITY', crewId: null, msg: `Hash chain broken in ${name} at row ${r.brokenAt} — possible tampering`, recommended: 'Inform the DPA / company security officer; restore from a verified backup' });
    for (const crew of store.data.crew.filter((c) => store.onboard(c, T))) {
      const a = CT.assess(crew, D.add(T, -7), T);
      for (const r of a.ruleSets) run.results.push({ crewId: crew.id, ruleSet: r.rs.id, status: r.st.status });
      for (const r of a.ruleSets.filter((x) => x.applicable)) {
        for (const e of r.st.actual || []) {
          const start = e.t1 + a.tl.fromMin;
          const key = `${crew.id}|${r.rs.id}|${e.code}|${start}`;
          let nc = ct.ncs.find((n) => n.key === key);
          const susp = e.susp ? ct.suspensions.find((s) => s.crewIds.includes(crew.id) && CT.isoToMin(s.start) <= start + 1440 && (!s.end || CT.isoToMin(s.end) >= start - 1440)) : null;
          const opx = e.opex ? ct.exceptions.find((x) => x.type === 'OVERRIDING_OPERATIONAL' && x.status === 'APPROVED' && x.crewIds.includes(crew.id)) : null;
          if (!nc) {
            nc = { id: CT.uid('nc'), ref: ref('nc'), key, crewId: crew.id, ruleSet: r.rs.id, profile: r.rs.profile, code: e.code, start: iso(start), end: iso(Math.min((e.tEnd ?? e.t2) + a.tl.fromMin, t)), measured: e.measured, threshold: e.thr, text: CT.episodeText(r.rs, e),
              status: 'OPEN', suspensionRef: susp?.ref || null, exceptionRef: opx?.ref || null, detectedAt: new Date().toISOString(), actions: [], originType: 'ACTUAL', runId: run.id, ruleVersion: run.ruleVersion };
            ct.ncs.push(nc);
            CT.audit('NC_DETECTED', 'ncs', nc.id, { ref: nc.ref, crewId: crew.id, rule: `${r.rs.id}/${e.code}` });
            const fc = ct.forecasts.find((f) => f.status === 'ACTIVE' && f.crewId === crew.id && f.ruleSet === r.rs.id && f.code === e.code);
            if (fc) { fc.status = 'MATERIALISED'; fc.ncRef = nc.ref; }
            CT.raiseAlert({ key: `NC|${key}`, severity: 'ACTUAL_NC', crewId: crew.id, ruleSet: r.rs.id, msg: `${crew.name}: ${nc.text}${susp ? ` (Master’s suspension ${susp.ref})` : ''}`, recommended: 'Record corrective action and plan compensatory rest' });
            if (!susp) nc.obligationId = CT.createObligation({ type: 'NC_CORRECTIVE_ACTION', crewId: crew.id, sourceRef: nc.ref, ncId: nc.id, note: nc.text }).id;
          } else if (nc.status !== 'CLOSED') { nc.end = iso(Math.min((e.tEnd ?? e.t2) + a.tl.fromMin, t)); nc.measured = e.measured; }
        }
        for (const e of r.st.predicted || []) {
          const earliest = e.t1 + a.tl.fromMin;
          const k = `${crew.id}|${r.rs.id}|${e.code}`;
          seen.add(k);
          let fc = ct.forecasts.find((f) => f.status === 'ACTIVE' && `${f.crewId}|${f.ruleSet}|${f.code}` === k);
          const lead = earliest - t;
          const sev = lead <= ct.config.imminentLead ? 'IMMINENT_NC' : 'POTENTIAL_NC';
          if (!fc) {
            fc = { id: CT.uid('fc'), runId: run.id, crewId: crew.id, ruleSet: r.rs.id, code: e.code, earliest: iso(earliest), measured: e.measured, threshold: e.thr, severity: sev, text: CT.episodeText(r.rs, e), status: 'ACTIVE', firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString() };
            ct.forecasts.push(fc);
            CT.audit('PREDICTION_RAISED', 'forecasts', fc.id, { crewId: crew.id, rule: `${r.rs.id}/${e.code}`, earliest: fc.earliest });
          } else Object.assign(fc, { earliest: iso(earliest), measured: e.measured, severity: sev, text: CT.episodeText(r.rs, e), lastSeen: new Date().toISOString() });
          CT.raiseAlert({ key: `PRED|${k}|${sev}|${fc.id}`, severity: sev, crewId: crew.id, ruleSet: r.rs.id, msg: `${crew.name}: ${fc.text} — earliest ${CT.fmtLocal(earliest)} (in ${CT.fmtDur(lead)})`, recommended: 'Revise the work plan or schedule rest before the earliest breach time' });
        }
      }
      // data quality: open sessions beyond the limit (REG-050)
      for (const d of a.tl.dq) CT.raiseAlert({ key: `DQ|${crew.id}|${d.code}|${d.t}`, severity: 'DATA_QUALITY', crewId: crew.id, msg: `${crew.name}: ${CT.RULE_TEXT[d.code](d)} — session not closed automatically` });
    }
    // predictions no longer present → PREVENTED (history retained)
    for (const f of ct.forecasts.filter((x) => x.status === 'ACTIVE')) {
      const k = `${f.crewId}|${f.ruleSet}|${f.code}`;
      if (!seen.has(k)) {
        f.status = CT.isoToMin(f.earliest) <= t ? 'LAPSED' : 'PREVENTED';
        f.closedAt = new Date().toISOString();
        if (f.status === 'PREVENTED') CT.audit('PREDICTION_PREVENTED', 'forecasts', f.id, { crewId: f.crewId, rule: `${f.ruleSet}/${f.code}` });
      }
    }
    CT.updateObligations();
    // escalation of unacknowledged IMMINENT / ACTUAL alerts (SRC-066)
    const esc = (ct.smtp?.escalationMin ?? 60) * 60000;
    for (const a of ct.alerts.filter((x) => !x.ack && !x.escalated && ['IMMINENT_NC', 'ACTUAL_NC', 'SECURITY'].includes(x.severity) && Date.now() - Date.parse(x.at) > esc)) {
      a.escalated = new Date().toISOString();
      ct.recipients.forEach((r) => ct.outbox.push({ id: CT.uid('em'), alertId: a.id, to: r.email, subject: `[${store.data.vessel.name}] ESCALATION — unacknowledged ${a.severity.replace('_', ' ')}`, queuedAt: a.escalated, status: 'QUEUED', attempts: 0, sentAt: null, error: '' }));
      CT.audit('ALERT_ESCALATED', 'notifications', a.id, { severity: a.severity });
    }
    CT.processOutbox();
    // keep a run only when inputs or results changed (or hourly), last 60 runs
    const sig = JSON.stringify(run.results);
    if (!prevRun || prevRun.inputWatermark !== run.inputWatermark || prevRun.sig !== sig || t - CT.isoToMin(prevRun.asOf) >= 60) {
      run.sig = sig; ct.runs.push(run); if (ct.runs.length > 60) ct.runs.splice(0, ct.runs.length - 60);
    }
  };
  CT.ackAlert = (id) => { const a = CT.data().alerts.find((x) => x.id === id); if (a && !a.ack) { a.ack = { by: who(), at: new Date().toISOString() }; CT.audit('ALERT_ACKNOWLEDGED', 'alerts', id, {}); } };

  /** everything waiting for an approver (UI-024) */
  CT.pendingApprovals = () => {
    const ct = CT.data();
    const rows = [];
    ct.manual.filter((x) => x.status === 'PENDING').forEach((x) => rows.push({ list: 'manual', item: x, kind: 'Manual entry', crewIds: [x.crewId], summary: `${x.kind.toLowerCase()} ${CT.fmtLocal(CT.isoToMin(x.start))} – ${CT.fmtLocal(CT.isoToMin(x.end))}`, reason: x.reason }));
    ct.corrections.filter((x) => x.status === 'PENDING').forEach((x) => rows.push({ list: 'corrections', item: x, kind: `Correction (${x.entityType.toLowerCase()})`, crewIds: [], summary: Object.entries(x.corrected).map(([k, v]) => `${k}: ${v === true ? 'void' : typeof v === 'string' && v.includes('T') ? CT.fmtLocal(CT.isoToMin(v)) : v}`).join(', '), reason: x.reason }));
    ct.exceptions.filter((x) => x.status === 'PENDING').forEach((x) => rows.push({ list: 'exceptions', item: x, kind: CT.EXCEPTION_TYPES[x.type].label, crewIds: x.crewIds, summary: `${CT.fmtLocal(CT.isoToMin(x.start))} – ${CT.fmtLocal(CT.isoToMin(x.end))}${x.reference ? ' · ' + x.reference : ''}`, reason: x.basis }));
    ct.acks.filter((x) => x.status === 'PENDING').forEach((x) => rows.push({ list: 'acks', item: x, kind: 'Crew discrepancy', crewIds: [x.crewId], summary: `${NV.D.fmt(x.date)}: ${x.text}`, reason: 'Raised by the seafarer in the crew portal' }));
    ct.restPlans.filter((x) => x.status === 'PENDING').forEach((x) => rows.push({ list: 'restPlans', item: x, kind: 'Compensatory rest plan', crewIds: [x.crewId], summary: `${CT.fmtLocal(CT.isoToMin(x.start))} – ${CT.fmtLocal(CT.isoToMin(x.end))}${x.warning ? ' ⚠ ' + x.warning : ' ✓ restores compliance'}`, reason: x.note }));
    return rows;
  };
})();
