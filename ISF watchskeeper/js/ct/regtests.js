/* Navium CrewTime — executable regulatory test cases REG-001…REG-055 (NAV-TECH-REG-001 v1.1 §10)
 * Each case runs in an isolated sandbox (own vessel, crew, configuration and frozen clock); live data is untouched.
 */
(function () {
  'use strict';
  const { D, S, store } = NV;
  const CT = NV.CT;

  /* ------------------------------------------------------------ sandbox */
  function sandbox(opts, fn) {
    const saved = { data: store.data, save: store.save, clock: CT.clockOverride, user: NV.auth ? NV.auth.user : undefined };
    const cfgMut = opts.config;
    store.data = {
      vessel: { name: 'TEST VESSEL', type: opts.tanker ? 'Oil tanker' : 'Bulk carrier', flag: 'Test', imo: '0000000', isTanker: !!opts.tanker, beyondBoundary: opts.beyondBoundary !== false, utcOffset: opts.utcOffset ?? 0 },
      ranks: [{ id: 'r1', name: 'Able Seaman', order: 1, schedule: opts.schedule || S.empty, watchkeeper: true }],
      crew: [{ id: 'c1', name: 'TEST SEAFARER', rankId: 'r1', payrollNo: 'T001', watchkeeper: opts.watchkeeper !== false, designatedDuties: false, dob: '1990-01-01', terms: [{ from: opts.join || '2026-01-01', to: '2026-12-31' }] }],
      hours: {}, signoff: {}, signatures: {}, attendance: {}, holidays: [], rules: { active: 'stcw2010' }, users: [],
    };
    store.save = () => { store.version++; return true; };
    if (NV.auth) NV.auth.user = { username: opts.user || 'tester', role: opts.role || 'master', approver: true, name: 'Tester' };
    store.version++;
    const ct = CT.data();
    ct.config = CT.defaultConfig();
    if (cfgMut) cfgMut(ct.config.profiles, ct.config);
    CT.clockOverride = CT.isoToMin(opts.now || '2026-04-01T00:00:00Z');
    try { return fn(helpers()); }
    finally {
      store.data = saved.data; store.save = saved.save; CT.clockOverride = saved.clock;
      if (NV.auth) NV.auth.user = saved.user;
      store.version++;
    }
  }

  const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  function helpers() {
    const crew = () => store.crew('c1');
    const h = {
      crew,
      /** approved manual work on a date (ship's time = UTC in tests unless offset given); to may be 24:00 */
      work(date, from, to, flags = {}) {
        const s = CT.localToUtc(date, hm(from)), e = CT.localToUtc(date, hm(to));
        CT.data().manual.push({ id: CT.uid('me'), crewId: 'c1', start: CT.minToIso(s), end: CT.minToIso(e), status: 'APPROVED', kind: 'WORK', reason: 'test', ...flags });
        store.version++;
      },
      daily(from, to, ...ranges) { for (const d of D.range(from, to)) for (const [a, b] of ranges) h.work(d, a, b); },
      record(date, ranges, x = '') { // daily record in the hours editor (verified record / plan)
        const a = Array(48).fill('0');
        for (const [f, t] of ranges) for (let i = hm(f) / 30; i < hm(t) / 30; i++) a[i] = '1';
        store.data.hours.c1 = store.data.hours.c1 || {};
        store.data.hours.c1[date] = { s: a.join(''), c: '', x };
        store.version++;
      },
      drill(date, from, to, type = 'DRILL') {
        CT.data().ops.push({ id: CT.uid('op'), type, start: CT.minToIso(CT.localToUtc(date, hm(from))), end: CT.minToIso(CT.localToUtc(date, hm(to))), participants: [{ crewId: 'c1' }] });
        store.version++;
      },
      now(isoStr) { CT.clockOverride = CT.isoToMin(isoStr); store.version++; },
      assess(from, to) {
        const a = CT.assess(crew(), from, to, { now: CT.clockOverride, researchUS: true });
        const out = {};
        for (const r of a.ruleSets) {
          const eps = r.ev ? r.ev.episodes : [];
          const actual = eps.filter((e) => !e.predicted && e.t2 >= a.fromIdx && e.t1 <= a.toIdx);
          r.tlFrom = a.tl.fromMin;
          out[r.rs.id] = { applicable: r.applicable, reason: r.reason, status: r.st.status, st: r.st, codes: new Set(actual.map((e) => e.code)), actual, predicted: eps.filter((e) => e.predicted), dq: r.ev ? r.ev.dq : [], raw: r };
        }
        out._a = a;
        return out;
      },
    };
    return h;
  }
  const codes = (r) => [...r.codes].join(', ') || 'none';

  /* ------------------------------------------------------------ cases */
  const STCW = (P) => { P.STCW.enabled = true; P.MLC.enabled = false; P.US.enabled = false; };
  const W = '2026-03-01', W2 = '2026-03-14'; // standard scenario period

  const T = [];
  const add = (id, title, expected, opts, run) => T.push({ id, title, expected, opts, run });

  add('REG-001', '10h rest in rolling 24h', 'Compliant at boundary (600 min)', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['10:00', '24:00']);
    const r = h.assess(W, '2026-03-10').STCW_REST;
    ok(!r.codes.has('REST_MIN_24H'), `REST_MIN_24H not raised (found: ${codes(r)})`);
  });
  add('REG-002', 'Below 10h rest', 'Non-compliant at 599 min', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['09:59', '24:00']);
    const r = h.assess(W, '2026-03-10').STCW_REST;
    ok(r.codes.has('REST_MIN_24H'), 'REST_MIN_24H raised');
    ok(r.actual.find((e) => e.code === 'REST_MIN_24H')?.measured === 599, 'measured rest 599 min');
  });
  add('REG-003', '77h rest in rolling 7d', 'Compliant at boundary (4620 min)', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['11:00', '24:00']);
    const r = h.assess(W, '2026-03-10').STCW_REST;
    ok(!r.codes.has('REST_MIN_7D'), `REST_MIN_7D not raised (found: ${codes(r)})`);
  });
  add('REG-004', 'Below 77h rest', 'Non-compliant at 4619 min', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', '2026-03-04', ['11:00', '24:00']);
    h.work('2026-03-05', '10:59', '24:00');
    h.daily('2026-03-06', W2, ['11:00', '24:00']);
    const r = h.assess(W, '2026-03-10').STCW_REST;
    ok(r.codes.has('REST_MIN_7D'), 'REST_MIN_7D raised');
    ok(r.actual.find((e) => e.code === 'REST_MIN_7D')?.measured === 4619, 'measured rest 4619 min');
  });
  add('REG-005', 'Split rest – two periods', 'Compliant (6h + 10h, interval 4h)', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['00:00', '04:00'], ['10:00', '14:00']);
    const r = h.assess(W, '2026-03-10').STCW_REST;
    ok(r.codes.size === 0, `no findings (found: ${codes(r)})`);
  });
  add('REG-006', 'Split rest – three periods', 'REST_SPLIT_COUNT', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['00:00', '04:00'], ['06:00', '08:00'], ['10:00', '14:00']);
    ok(h.assess(W, '2026-03-10').STCW_REST.codes.has('REST_SPLIT_COUNT'), 'REST_SPLIT_COUNT raised');
  });
  add('REG-007', 'No 6h block', 'REST_BLOCK_MIN', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['00:00', '06:30'], ['12:00', '18:30']);
    const r = h.assess(W, '2026-03-10').STCW_REST;
    ok(r.codes.has('REST_BLOCK_MIN'), 'REST_BLOCK_MIN raised');
    ok(!r.codes.has('REST_SPLIT_COUNT'), 'two periods, so no split-count finding');
  });
  add('REG-008', '14h interval boundary', 'Compliant at 840 min', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['10:00', '24:00']);
    ok(!h.assess(W, '2026-03-10').STCW_REST.codes.has('REST_GAP_MAX'), 'REST_GAP_MAX not raised');
  });
  add('REG-009', 'Interval above 14h', 'REST_GAP_MAX at 841 min', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['10:00', '24:00']);
    h.work('2026-03-05', '09:59', '10:00');
    const r = h.assess(W, '2026-03-10').STCW_REST;
    ok(r.codes.has('REST_GAP_MAX'), 'REST_GAP_MAX raised');
  });
  add('REG-010', 'Rolling 24h straddles midnight', 'Detected although calendar days look compliant', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', '2026-03-04', ['12:00', '24:00']);
    h.work('2026-03-05', '14:00', '24:00');
    h.work('2026-03-06', '00:00', '06:00');
    h.daily('2026-03-07', W2, ['12:00', '24:00']);
    const ev = NV.evaluate(h.crew(), '2026-03-05', '2026-03-06');
    ok(ev['2026-03-05'].rest >= 10 && ev['2026-03-06'].rest >= 10, `calendar rest ${ev['2026-03-05'].rest} h / ${ev['2026-03-06'].rest} h — both ≥ 10`);
    ok(h.assess(W, '2026-03-10').STCW_REST.codes.has('REST_MIN_24H'), 'rolling REST_MIN_24H detected (06:00–06:00 has 8 h rest)');
  });
  add('REG-011', 'Rolling 7d straddles week boundary', 'Detected although calendar weeks look compliant', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['12:00', '24:00']);           // normal days: 12 h rest
    for (const d of ['2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09']) h.work(d, '10:00', '12:00'); // heavy days: 10 h rest
    const ev = NV.evaluate(h.crew(), '2026-03-02', '2026-03-15');
    const wk = (a, b) => D.range(a, b).reduce((s, d) => s + ev[d].rest, 0);
    ok(wk('2026-03-02', '2026-03-08') >= 77 && wk('2026-03-09', '2026-03-15') >= 77, `calendar weeks ${wk('2026-03-02', '2026-03-08')} h / ${wk('2026-03-09', '2026-03-15')} h — both ≥ 77`);
    ok(h.assess(W, W2).STCW_REST.codes.has('REST_MIN_7D'), 'rolling REST_MIN_7D detected (76 h)');
  });
  add('REG-012', 'Manual work interrupts rest', 'Rest split and recalculated', { config: STCW, schedule: '1'.repeat(8) + '0'.repeat(16) + '1'.repeat(8) + '0'.repeat(16) }, (h, ok) => {
    ok(h.assess(W, '2026-03-10').STCW_REST.codes.size === 0, 'schedule 00–04 / 12–16 compliant before the entry');
    h.work('2026-03-05', '06:00', '08:00');
    const r = h.assess(W, '2026-03-10').STCW_REST;
    ok(r.codes.has('REST_SPLIT_COUNT'), 'after manual work 06–08 the rest is in 3 periods → REST_SPLIT_COUNT');
  });
  add('REG-013', 'Drill interrupts rest (3 profiles)', 'Work in all profiles; MLC/STCW assess; US tanker exempts', { tanker: true, config: (P) => { P.MLC.enabled = true; P.STCW.enabled = true; P.US.enabled = true; } }, (h, ok) => {
    h.daily('2026-02-10', W2, ['09:00', '24:00']);
    h.drill('2026-03-05', '05:00', '06:00');
    const r = h.assess(W, '2026-03-10');
    const ev = NV.evaluate(h.crew(), '2026-03-05', '2026-03-05')['2026-03-05'];
    ok(ev.work === 16, `drill shown as work on the record (${ev.work} h)`);
    ok(r.MLC_REST_MIN.codes.has('REST_MIN_24H'), 'MLC assesses the breach');
    ok(r.STCW_REST.codes.has('REST_MIN_24H'), 'STCW assesses the breach');
    ok(!r.US_TANKER_WORK.codes.has('WORK_MAX_24H'), 'US tanker: drill time exempt from the breach decision');
  });
  add('REG-014', 'Unknown time gap', 'DATA_QUALITY, not assumed rest', { config: (P, c) => { STCW(P); c.scheduleAsActual = false; }, now: '2026-03-10T00:00:00Z' }, (h, ok) => {
    for (const d of D.range('2026-02-10', '2026-03-09')) if (d !== '2026-03-05') h.work(d, '12:00', '24:00');
    const r = h.assess(W, '2026-03-09').STCW_REST;
    ok(!r.codes.has('REST_MIN_24H'), 'no actual rest finding is concluded from unknown time');
    ok(r.status === 'DATA_QUALITY', `status DATA_QUALITY (got ${r.status})`);
  });
  add('REG-015', 'Planned duty risk', 'Prediction with earliest time and rule', { config: STCW, now: '2026-03-05T06:00:00Z' }, (h, ok) => {
    h.daily('2026-02-10', '2026-03-05', ['12:00', '24:00']);
    for (const d of D.range('2026-03-05', '2026-03-09')) h.record(d, [['12:00', '24:00']]);
    h.record('2026-03-06', [['02:00', '24:00']]);
    const r = h.assess('2026-03-05', '2026-03-05').STCW_REST;
    ok(['POTENTIAL_NC', 'IMMINENT_NC'].includes(r.status), `status ${r.status}`);
    ok(r.st.earliest > CT.clockOverride, `earliest breach ${r.st.earliest ? CT.fmtLocal(r.st.earliest) : '—'}`);
    ok(r.st.predicted[0]?.code, `rule ${r.st.predicted[0]?.code}`);
  });
  add('REG-016', 'Revised schedule prevents risk', 'Prediction PREVENTED, history kept', { config: STCW, now: '2026-03-05T06:00:00Z' }, (h, ok) => {
    h.daily('2026-02-10', '2026-03-05', ['12:00', '24:00']);
    for (const d of D.range('2026-03-05', '2026-03-09')) h.record(d, [['12:00', '24:00']]);
    h.record('2026-03-06', [['02:00', '24:00']]);
    CT.sync();
    const fc = CT.data().forecasts.find((f) => f.crewId === 'c1');
    ok(fc && fc.status === 'ACTIVE', 'prediction recorded');
    h.record('2026-03-06', [['12:00', '24:00']]);
    CT.sync();
    ok(fc.status === 'PREVENTED', `after the revision the prediction is ${fc?.status}`);
    ok(CT.data().forecasts.includes(fc), 'prediction history retained');
  });
  add('REG-017', 'Actual breach', 'Actual N/C created and preserved', { config: STCW, now: '2026-03-06T00:00:00Z' }, (h, ok) => {
    h.daily('2026-02-10', '2026-03-03', ['12:00', '24:00']);
    h.daily('2026-03-04', '2026-03-05', ['04:00', '24:00']);
    const r = h.assess('2026-03-05', '2026-03-05').STCW_REST;
    ok(r.status === 'ACTUAL_NC', `status ACTUAL_NC (got ${r.status})`);
    CT.sync();
    const n = CT.data().ncs.length;
    ok(n > 0, `${n} N/C record(s) created`);
    CT.data().manual = []; store.version++; CT.sync();
    ok(CT.data().ncs.length === n, 'N/C records preserved after the data changes');
  });
  const planCase = (adequate) => (h, ok) => {
    h.daily('2026-02-10', '2026-03-05', ['12:00', '24:00']);
    for (const d of D.range('2026-03-05', '2026-03-09')) h.record(d, [['12:00', '24:00']]);
    h.record('2026-03-06', [['02:00', '24:00']]);
    const p = adequate ? ['2026-03-06T00:00:00Z', '2026-03-06T12:00:00Z'] : ['2026-03-06T10:00:00Z', '2026-03-06T12:00:00Z'];
    const c = CT.checkRestPlan(h.crew(), ...p);
    ok(c.before > 0, `predicted breaches before the plan: ${c.before}`);
    if (adequate) ok(c.ok, `plan restores rolling compliance (remaining ${c.after})`);
    else ok(!c.ok, `plan rejected / warning retained (remaining ${c.after}: ${[...new Set(c.remaining)].join(', ')})`);
    const rp = CT.proposeRestPlan({ crewId: 'c1', start: p[0], end: p[1], note: 'test' });
    ok(adequate ? !rp.warning : !!rp.warning, adequate ? 'no warning on the plan' : 'warning stored on the plan');
  };
  add('REG-018', 'Compensatory rest insufficient', 'Plan rejected or warning retained', { config: STCW, now: '2026-03-05T06:00:00Z' }, planCase(false));
  add('REG-019', 'Compensatory rest adequate', 'Corrective action may close; original N/C remains', { config: STCW, now: '2026-03-05T06:00:00Z' }, (h, ok) => {
    planCase(true)(h, ok);
    CT.data().ncs.push({ id: 'nc1', ref: 'NC-T-1', status: 'OPEN', crewId: 'c1', actions: [] });
    NV.auth.user = { username: 'approver2', role: 'master', approver: true };
    CT.closeNC('nc1', 'Compensatory rest delivered');
    ok(CT.data().ncs.find((n) => n.id === 'nc1')?.status === 'CLOSED', 'N/C closed and still present in the register');
  });
  add('REG-020', 'Emergency exception request', 'Pending approval; no automatic waiver', { config: STCW, now: '2026-03-06T00:00:00Z' }, (h, ok) => {
    h.daily('2026-02-10', '2026-03-05', ['04:00', '24:00']);
    const x = CT.requestException({ type: 'OVERRIDING_OPERATIONAL', crewIds: ['c1'], start: '2026-03-05T00:00:00Z', end: '2026-03-06T00:00:00Z', basis: 'Heavy weather — vessel safety' });
    ok(x.status === 'PENDING', 'exception PENDING');
    ok(h.assess('2026-03-05', '2026-03-05').STCW_REST.status === 'ACTUAL_NC', 'breach still shown (no automatic waiver)');
  });
  add('REG-021', 'MLC agreement does not satisfy STCW', 'STCW calculated independently', { config: (P) => { P.MLC.enabled = true; P.MLC.agreement = { enabled: true, reference: 'CBA-TEST', restMin24: 540, restMin7d: 3780, workMax24: 900, workMax7d: 4500 }; P.STCW.enabled = true; } }, (h, ok) => {
    h.daily('2026-02-10', W2, ['09:30', '24:00']); // 570 min rest
    const r = h.assess(W, '2026-03-10');
    ok(!r.MLC_REST_MIN.codes.has('REST_MIN_24H'), 'MLC compliant under the collective agreement (9 h)');
    ok(r.STCW_REST.codes.has('REST_MIN_24H'), 'STCW still non-compliant (10 h)');
  });
  add('REG-022', 'Multiple profiles', 'Separate results displayed', { config: (P) => { P.MLC.enabled = true; P.STCW.enabled = true; }, watchkeeper: false }, (h, ok) => {
    h.daily('2026-02-10', W2, ['09:30', '24:00']);
    const r = h.assess(W, '2026-03-10');
    ok(r.MLC_REST_MIN.applicable && r.MLC_REST_MIN.codes.has('REST_MIN_24H'), 'MLC result: non-compliant');
    ok(!r.STCW_REST.applicable, `STCW result: NOT_APPLICABLE — ${r.STCW_REST.reason}`);
  });
  add('REG-023', 'All profiles selected', 'Independent results per profile and US rule set', { tanker: true, config: (P) => { P.MLC.enabled = true; P.STCW.enabled = true; P.US.enabled = true; } }, (h, ok) => {
    h.daily('2026-02-10', W2, ['12:00', '24:00']);
    const r = h.assess(W, '2026-03-10');
    ok(['MLC_REST_MIN', 'STCW_REST', 'US_TANKER_WORK', 'US_STCW_REST'].every((k) => r[k]?.applicable), 'four independent rule-set results');
  });
  add('REG-024', 'Crew not within US scope', 'US result NOT_APPLICABLE with reason', { tanker: true, watchkeeper: false, config: (P) => { P.US.enabled = true; } }, (h, ok) => {
    const r = h.assess(W, '2026-03-10');
    ok(r.US_STCW_REST.status === 'NOT_APPLICABLE', `US STCW rest rule NOT_APPLICABLE — ${r.US_STCW_REST.reason}`);
  });
  add('REG-025', 'Rule effective-date change', 'Earlier windows use the prior version', { config: (P) => { P.MLC.enabled = true; P.STCW.enabled = false; } }, (h, ok) => {
    h.daily('2026-02-10', W2, ['09:30', '24:00']); // 570 min rest
    CT.changeConfig((c) => { c.profiles.MLC.agreement = { enabled: true, reference: 'CBA-2026', restMin24: 540, restMin7d: 3780, workMax24: 900, workMax7d: 4500 }; }, 'New collective agreement', '2026-03-08');
    const a = h.assess('2026-03-05', '2026-03-06').MLC_REST_MIN, b = h.assess('2026-03-10', '2026-03-12').MLC_REST_MIN;
    ok(a.codes.has('REST_MIN_24H'), 'before 8 Mar: 10 h rule applies → non-compliant');
    ok(!b.codes.has('REST_MIN_24H'), 'from 9 Mar: 9 h agreement applies → compliant');
  });
  add('REG-026', 'Ship time-zone change', 'No lost/duplicated time; local display changes', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['10:00', '24:00']);
    CT.addClockChange({ utc: '2026-03-05T02:00:00Z', after: 60, reason: 'Advance 1 hr' });
    const ev = NV.evaluate(h.crew(), '2026-03-05', '2026-03-05')['2026-03-05'];
    ok(ev.dayLength === 23, `ship's day 5 Mar is ${ev.dayLength} h`);
    ok(!h.assess(W, '2026-03-10').STCW_REST.codes.has('REST_MIN_24H'), 'elapsed rest unchanged (no breach introduced)');
    ok(CT.fmtTime(CT.isoToMin('2026-03-05T12:00:00Z')) === '13:00', 'local display 12:00 UTC → 13:00 ship’s time');
  });
  const pay = (key, iso, intent, extra = {}) => ({ deviceCode: 'NAV-BRG-01', deviceEpoch: 1, deviceEventKey: key, crewExternalId: 'T001', credentialType: 'FINGERPRINT', declaredIntent: intent, eventUtc: iso, clockDriftSeconds: 0, ...extra });
  add('REG-027', 'Duplicate biometric event', 'No duplicate session or minutes', { config: STCW }, (h, ok) => {
    CT.ingest(pay(1, '2026-03-05T08:00:00Z', 'WORK_START'));
    CT.ingest(pay(2, '2026-03-05T12:00:00Z', 'WORK_END'));
    const d = CT.ingest(pay(2, '2026-03-05T12:00:00Z', 'WORK_END'));
    ok(d.duplicate, 'replay recognised as duplicate');
    ok(CT.data().events.length === 2 && CT.data().dupReceipts.length === 1, 'one raw event kept, receipt logged');
    const s = CT.sessions('c1');
    ok(s.length === 1 && s[0].end - s[0].start === 240, 'one session of 240 min');
  });
  add('REG-028', 'Out-of-order event', 'Reconciled and recalculated; audit retained', { config: STCW }, (h, ok) => {
    CT.ingest(pay(2, '2026-03-05T12:00:00Z', 'WORK_END'));
    const late = CT.ingest(pay(1, '2026-03-05T08:00:00Z', 'WORK_START'));
    ok(late.proc.state === 'OUT_OF_ORDER_HELD', 'late event held');
    CT.reconcile('c1');
    const s = CT.sessions('c1');
    ok(s.length === 1 && s[0].end - s[0].start === 240, 'after reconciliation: session 08:00–12:00');
    ok(CT.data().audit.some((a) => a.action === 'EVENT_RECONCILED'), 'reconciliation audited');
  });
  add('REG-029', 'Terminal clock drift', 'DATA_QUALITY flag; source and drift preserved', { config: STCW }, (h, ok) => {
    const r = CT.ingest(pay(1, '2026-03-05T08:00:00Z', 'WORK_START', { clockDriftSeconds: 95 }));
    ok(r.proc.drift, 'drift flagged');
    ok(r.event.clockDriftSeconds === 95 && r.event.eventUtc === '2026-03-05T08:00:00Z', 'source time and measured drift preserved');
    ok(CT.data().alerts.some((a) => a.severity === 'DATA_QUALITY' && /drift/.test(a.msg)), 'DATA_QUALITY alert raised');
  });
  add('REG-030', 'Schedule vs actual', 'Actual data used; forecast uses identified plan', { config: STCW, schedule: '1'.repeat(8) + '0'.repeat(16) + '1'.repeat(8) + '0'.repeat(16), now: '2026-03-06T00:00:00Z' }, (h, ok) => {
    CT.ingest(pay(1, '2026-03-05T08:00:00Z', 'WORK_START')); CT.ingest(pay(2, '2026-03-05T20:00:00Z', 'WORK_END'));
    const ev = NV.evaluate(h.crew(), '2026-03-05', '2026-03-06');
    ok(ev['2026-03-05'].work === 12, `5 Mar uses the scanned 08–20 (${ev['2026-03-05'].work} h), not the 8 h schedule`);
    const a = CT.assess(h.crew(), '2026-03-06', '2026-03-06', { now: CT.clockOverride });
    const i = CT.isoToMin('2026-03-06T01:00:00Z') - a.tl.fromMin;
    ok(a.tl.fl[i] & CT.FLAG.F_PLANNED, 'future minutes flagged as PLANNED');
  });
  const MLCW = (P) => { P.MLC.enabled = true; P.MLC.formulation = 'WORK_MAX'; P.STCW.enabled = false; };
  add('REG-031', 'MLC max work 24h boundary', 'Compliant at 840 min', { config: MLCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['10:00', '24:00']);
    ok(!h.assess(W, '2026-03-10').MLC_WORK_MAX.codes.has('WORK_MAX_24H'), 'WORK_MAX_24H not raised');
  });
  add('REG-032', 'MLC max work 24h exceeded', 'WORK_MAX_24H at 841 min', { config: MLCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['10:00', '24:00']); h.work('2026-03-05', '09:59', '10:00');
    const r = h.assess(W, '2026-03-10').MLC_WORK_MAX;
    ok(r.codes.has('WORK_MAX_24H') && r.actual.find((e) => e.code === 'WORK_MAX_24H').measured === 841, 'WORK_MAX_24H at 841 min');
  });
  add('REG-033', 'MLC max work 7d', '4320 compliant, 4321 non-compliant', { config: MLCW }, (h, ok) => {
    for (const d of D.range('2026-02-10', W2)) if (D.diff('2026-02-10', d) % 7 !== 6) h.work(d, '12:00', '24:00');
    ok(!h.assess(W, '2026-03-10').MLC_WORK_MAX.codes.has('WORK_MAX_7D'), '4320 min: compliant');
    h.work('2026-03-05', '11:59', '12:00');
    ok(h.assess(W, '2026-03-10').MLC_WORK_MAX.codes.has('WORK_MAX_7D'), '4321 min: WORK_MAX_7D');
  });
  add('REG-034', 'Formulations not cumulative', 'MLC uses WORK_MAX only; STCW assesses rest', { config: (P) => { P.MLC.enabled = true; P.MLC.formulation = 'WORK_MAX'; P.STCW.enabled = true; } }, (h, ok) => {
    h.daily('2026-02-10', W2, ['09:50', '24:00']);
    const r = h.assess(W, '2026-03-10');
    ok(!r.MLC_REST_MIN && [...r.MLC_WORK_MAX.codes].every((c) => c.startsWith('WORK')), `MLC codes: ${codes(r.MLC_WORK_MAX)}`);
    ok(r.STCW_REST.codes.has('REST_MIN_24H'), 'STCW assesses rest (590 min)');
  });
  const US = (P) => { P.US.enabled = true; P.STCW.enabled = false; };
  add('REG-035', 'US tanker 15h/24h boundary', 'Compliant at 900 min', { tanker: true, config: US }, (h, ok) => {
    h.daily('2026-02-10', W2, ['09:00', '24:00']);
    ok(!h.assess(W, '2026-03-10').US_TANKER_WORK.codes.has('WORK_MAX_24H'), 'WORK_MAX_24H not raised');
  });
  add('REG-036', 'US tanker 15h/24h exceeded', 'US_TANKER_WORK_MAX_24H at 901', { tanker: true, config: US }, (h, ok) => {
    h.daily('2026-02-10', W2, ['09:00', '24:00']); h.work('2026-03-05', '08:59', '09:00');
    ok(h.assess(W, '2026-03-10').US_TANKER_WORK.codes.has('WORK_MAX_24H'), 'WORK_MAX_24H raised');
  });
  add('REG-037', 'US tanker 36h/72h boundary', 'Compliant at 2160 min', { tanker: true, config: US }, (h, ok) => {
    h.daily('2026-02-10', W2, ['12:00', '24:00']);
    const r = h.assess(W, '2026-03-10').US_TANKER_WORK;
    ok(!r.codes.has('WORK_MAX_72H') && !r.codes.has('WORK_MAX_24H'), `no findings (found: ${codes(r)})`);
  });
  add('REG-038', 'US tanker 36h/72h exceeded', 'WORK_MAX_72H; earliest instant identified', { tanker: true, config: US }, (h, ok) => {
    h.daily('2026-02-10', W2, ['12:00', '24:00']); h.work('2026-03-05', '11:59', '12:00');
    const r = h.assess(W, '2026-03-10').US_TANKER_WORK;
    const e = r.actual.find((x) => x.code === 'WORK_MAX_72H');
    ok(!!e, 'WORK_MAX_72H raised');
    ok(e && e.t1 + r.raw.tlFrom === CT.isoToMin('2026-03-05T12:00:00Z'), `earliest instant ${e ? CT.fmtLocal(e.t1 + r.raw.tlFrom) : '—'}`);
  });
  add('REG-039', 'US tanker drill exclusion', 'US compliant; time on record; MLC/STCW normal', { tanker: true, config: (P) => { P.US.enabled = true; P.MLC.enabled = true; P.STCW.enabled = true; } }, (h, ok) => {
    for (const d of D.range('2026-02-10', W2)) h.work(d, d === '2026-03-05' ? '09:00' : '14:00', '24:00'); // 10 h/day, 15 h on 5 Mar
    h.drill('2026-03-05', '06:00', '07:00');
    const r = h.assess(W, '2026-03-10');
    ok(r.US_TANKER_WORK.codes.size === 0, `US tanker compliant: 960 min incl. 60 min drill, drill exempt (found: ${codes(r.US_TANKER_WORK)})`);
    const ev39 = NV.evaluate(h.crew(), '2026-03-05', '2026-03-05')['2026-03-05'];
    ok(ev39.work === 16, `drill time shown on the record (${ev39.work} h work)`);
    ok(r.MLC_REST_MIN.codes.has('REST_MIN_24H') && r.STCW_REST.codes.has('REST_MIN_24H'), 'MLC and STCW assess normally (8 h rest)');
  });
  add('REG-040', 'US tanker rule on non-tanker', 'NOT_APPLICABLE', { tanker: false, config: US }, (h, ok) => {
    const r = h.assess(W, '2026-03-10').US_TANKER_WORK;
    ok(r.status === 'NOT_APPLICABLE', `NOT_APPLICABLE — ${r.reason}`);
  });
  const P9 = (P) => { P.STCW.enabled = true; P.STCW.para9 = { adopted: true, flagRef: 'Flag circular TEST-9' }; P.MLC.enabled = true; };
  const flagEx = (s, e) => CT.data().exceptions.push({ id: CT.uid('ex'), ref: 'EX-T', type: 'STCW_FLAG_EXCEPTION', crewIds: ['c1'], start: s, end: e, status: 'APPROVED' });
  add('REG-041', 'STCW para 9 weekly 70h', 'STCW compliant under exception; MLC unchanged', { config: P9 }, (h, ok) => {
    h.daily('2026-02-10', W2, ['10:00', '24:00']);
    flagEx('2026-03-01T00:00:00Z', '2026-03-08T00:00:00Z');
    const r = h.assess('2026-03-03', '2026-03-07');
    ok(!r.STCW_REST.codes.has('REST_MIN_7D'), 'STCW: 4200 min accepted under the exception');
    ok(r.MLC_REST_MIN.codes.has('REST_MIN_7D'), 'MLC still requires 77 h');
  });
  add('REG-042', 'STCW para 9 third week', 'EXC_MAX_CONSEC_WEEKS', { config: P9 }, (h, ok) => {
    h.daily('2026-02-10', '2026-03-25', ['12:00', '24:00']);
    flagEx('2026-03-01T00:00:00Z', '2026-03-20T00:00:00Z');
    ok(h.assess(W, '2026-03-20').STCW_REST.codes.has('EXC_MAX_CONSEC_WEEKS'), 'EXC_MAX_CONSEC_WEEKS raised');
  });
  add('REG-043', 'STCW para 9 spacing', 'EXC_SPACING_FACTOR', { config: P9 }, (h, ok) => {
    h.daily('2026-02-10', '2026-03-25', ['12:00', '24:00']);
    flagEx('2026-03-01T00:00:00Z', '2026-03-08T00:00:00Z');
    flagEx('2026-03-15T00:00:00Z', '2026-03-18T00:00:00Z');
    ok(h.assess(W, '2026-03-20').STCW_REST.codes.has('EXC_SPACING_FACTOR'), 'EXC_SPACING_FACTOR raised (7 d gap < 2 × 7 d)');
  });
  // para 9 day: work 06–10, 12–16, 18–24 → rest periods 2 h + 2 h + 8 h; other days work 08–16
  const splitDay = (h, d, third = ['18:00', '24:00'], second = ['12:00', '16:00']) => { h.work(d, '06:00', '10:00'); h.work(d, ...second); h.work(d, ...third); };
  const normalDays = (h, skip) => { for (const d of D.range('2026-02-10', W2)) if (!skip.includes(d)) h.work(d, '08:00', '16:00'); };
  add('REG-044', 'STCW para 9 three periods', '3 periods compliant; 45-min period non-compliant', { config: P9 }, (h, ok) => {
    normalDays(h, ['2026-03-05']); splitDay(h, '2026-03-05');
    flagEx('2026-03-01T00:00:00Z', '2026-03-08T00:00:00Z');
    const r = h.assess('2026-03-04', '2026-03-07').STCW_REST;
    ok(r.codes.size === 0, `three periods (2 h, 2 h, 8 h) compliant under the exception (found: ${codes(r)})`);
    return sandbox({ config: P9 }, (h2) => {
      normalDays(h2, ['2026-03-05']); splitDay(h2, '2026-03-05', ['18:00', '24:00'], ['12:00', '17:15']);
      flagEx('2026-03-01T00:00:00Z', '2026-03-08T00:00:00Z');
      const r2 = h2.assess('2026-03-04', '2026-03-07').STCW_REST;
      ok(r2.codes.size > 0, `45-min period: non-compliant (${codes(r2)})`);
    });
  });
  add('REG-045', 'STCW para 9 days per week', 'EXC_MAX_DAYS_PER_7D', { config: P9 }, (h, ok) => {
    const days = ['2026-03-03', '2026-03-05', '2026-03-07'];
    normalDays(h, days); days.forEach((d) => splitDay(h, d));
    flagEx('2026-03-01T00:00:00Z', '2026-03-09T00:00:00Z');
    const r = h.assess(W, '2026-03-09').STCW_REST;
    ok(r.codes.has('EXC_MAX_DAYS_PER_7D'), `EXC_MAX_DAYS_PER_7D raised (found: ${codes(r)})`);
  });
  add('REG-046', "Master's suspension", 'Breach shown with reference; obligation; no approval', { config: STCW, now: '2026-03-06T00:00:00Z' }, (h, ok) => {
    h.daily('2026-02-10', '2026-03-05', ['12:00', '24:00']);
    h.work('2026-03-05', '03:00', '06:00');
    const s = CT.recordSuspension({ crewIds: ['c1'], start: '2026-03-05T03:00:00Z', end: '2026-03-05T06:00:00Z', reason: 'Fire in engine room — all hands' });
    ok(s.status === 'ENDED' && !('approvedBy' in s), 'recorded without an approval step');
    CT.sync();
    const nc = CT.data().ncs.find((n) => n.crewId === 'c1');
    ok(nc && nc.suspensionRef === s.ref, `breach shown with suspension reference ${nc?.suspensionRef}`);
    ok(CT.data().obligations.some((o) => o.type === 'MASTER_SUSPENSION_COMP_REST'), 'compensatory-rest obligation created');
  });
  add('REG-047', 'Call-out compensatory rest', 'Call-out is work; CALLOUT_COMP_REST obligation', { config: (P) => { P.MLC.enabled = true; P.STCW.enabled = false; } }, (h, ok) => {
    h.daily('2026-02-10', W2, ['08:00', '17:00']);
    CT.recordOnCall({ crewId: 'c1', start: '2026-03-04T17:00:00Z', end: '2026-03-05T08:00:00Z' });
    CT.recordCallOut({ crewId: 'c1', start: '2026-03-05T02:00:00Z', end: '2026-03-05T03:00:00Z', reason: 'Main engine alarm' });
    ok(NV.evaluate(h.crew(), '2026-03-05', '2026-03-05')['2026-03-05'].work === 10, 'call-out counted as work (10 h on 5 Mar)');
    ok(CT.data().obligations.some((o) => o.type === 'CALLOUT_COMP_REST' && o.status === 'OPEN'), 'CALLOUT_COMP_REST obligation created and tracked');
  });
  add('REG-048', 'Short break is not rest', '30-min break treated as work', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['06:00', '13:00'], ['13:30', '20:30']); // 9.5 h rest + 30-min break
    const r = h.assess(W, '2026-03-10').STCW_REST;
    ok(r.codes.has('REST_MIN_24H') && r.actual.find((e) => e.code === 'REST_MIN_24H').measured === 570, 'rest totals exclude the break (570 min)');
    ok(!r.codes.has('REST_SPLIT_COUNT'), 'break not counted as a rest period');
  });
  add('REG-049', 'Joining – first 7 days', '7-day rules DATA_QUALITY until 7 days of record', { join: '2026-03-01', config: (P, c) => { STCW(P); c.scheduleAsActual = false; }, now: '2026-03-05T00:00:00Z' }, (h, ok) => {
    h.daily('2026-03-01', '2026-03-12', ['12:00', '24:00']);
    const r = h.assess('2026-03-02', '2026-03-04').STCW_REST;
    ok(r.status === 'DATA_QUALITY' && r.dq.some((d) => d.rule === 'REST_MIN_7D'), `first days: ${r.status}`);
    h.now('2026-03-12T00:00:00Z');
    const r2 = h.assess('2026-03-09', '2026-03-11').STCW_REST;
    ok(!r2.dq.some((d) => d.rule === 'REST_MIN_7D' && d.t >= CT.dayStart('2026-03-09')), 'after 7 days of record: no 7-day data-quality finding');
  });
  add('REG-050', 'Open session > limit', 'DATA_QUALITY alert at 16h; not auto-closed', { config: STCW, now: '2026-03-06T01:00:00Z' }, (h, ok) => {
    CT.ingest(pay(1, '2026-03-05T08:00:00Z', 'WORK_START'));
    const a = CT.assess(h.crew(), '2026-03-05', '2026-03-05', { now: CT.clockOverride });
    ok(a.tl.dq.some((d) => d.code === 'DQ_OPEN_SESSION' && d.t === CT.isoToMin('2026-03-06T00:00:00Z')), 'DQ at 16 h (00:00)');
    ok(CT.sessions('c1')[0].end === null, 'session still open (not auto-closed)');
  });
  add('REG-051', '30-minute clock change', 'Elapsed rest unchanged; 23.5h day annotated', { config: STCW }, (h, ok) => {
    h.daily('2026-02-10', W2, ['10:00', '24:00']);
    CT.addClockChange({ utc: '2026-03-05T02:00:00Z', after: 30, reason: 'Advance 30 min' });
    const ev = NV.evaluate(h.crew(), '2026-03-05', '2026-03-05')['2026-03-05'];
    ok(ev.dayLength === 23.5, `day length ${ev.dayLength} h`);
    const d = CT.shipDays(CT.isoToMin('2026-03-04T00:00:00Z'), CT.isoToMin('2026-03-07T00:00:00Z')).find((x) => x.date === '2026-03-05');
    ok(d && d.changes.length === 1, 'clock change annotated on the day');
    ok(!h.assess(W, '2026-03-10').STCW_REST.codes.has('REST_MIN_24H'), 'elapsed rest unchanged');
  });
  add('REG-052', 'Date line – day repeated', 'Two records for the same date; no duplicated time', { config: STCW, utcOffset: 720 }, (h, ok) => {
    CT.addClockChange({ utc: '2026-03-05T12:00:00Z', after: -720, reason: 'Date line eastbound' });
    const s = CT.isoToMin('2026-03-03T12:00:00Z'), e = CT.isoToMin('2026-03-08T12:00:00Z');
    const days = CT.shipDays(s, e);
    const rep = days.filter((d) => d.date === '2026-03-05');
    ok(rep.length === 2 && rep.every((d) => d.minutes === 1440), `5 Mar appears ${rep.length}× (each 24 h)`);
    ok(days.reduce((a, d) => a + d.minutes, 0) === e - s, 'sum of day lengths equals elapsed time');
  });
  add('REG-053', 'Date line – day omitted', 'No record for the omitted date', { config: STCW, utcOffset: -720 }, (h, ok) => {
    h.daily('2026-02-10', W2, ['10:00', '24:00']);
    CT.addClockChange({ utc: '2026-03-05T12:00:00Z', after: 720, reason: 'Date line westbound' });
    const s = CT.isoToMin('2026-03-03T12:00:00Z'), e = CT.isoToMin('2026-03-08T12:00:00Z');
    const days = CT.shipDays(s, e);
    ok(!days.some((d) => d.date === '2026-03-05'), `omitted date absent (${days.map((d) => d.date.slice(5)).join(', ')})`);
    ok(days.reduce((a, d) => a + d.minutes, 0) === e - s, 'rolling time unaffected');
  });
  add('REG-054', 'Rounding at seconds', '08:00:59 → 08:00, 18:00:01 → 18:00; 600 min', { config: STCW }, (h, ok) => {
    CT.ingest(pay(1, '2026-03-05T08:00:59Z', 'WORK_START'));
    CT.ingest(pay(2, '2026-03-05T18:00:01Z', 'WORK_END'));
    const s = CT.sessions('c1')[0];
    ok(s && s.end - s.start === 600, `session ${s ? s.end - s.start : '—'} min`);
    ok(CT.data().events[0].eventUtc === '2026-03-05T08:00:59Z', 'original timestamps retained');
  });
  add('REG-055', 'Segregation of duties', 'Approval refused; audit entry', { config: STCW, role: 'admin' }, (h, ok) => {
    const c = CT.requestCorrection({ entityType: 'MANUAL', entityId: 'x', corrected: { start: '2026-03-05T08:00:00Z' }, reason: 'Wrong start time' });
    let refused = false;
    try { CT.decide('corrections', c.id, 'APPROVED', 'ok'); } catch (e) { refused = true; }
    ok(refused && c.status === 'PENDING', 'approval refused for the requester');
    ok(CT.data().audit.some((a) => a.action === 'APPROVAL_REFUSED' && a.entityId === c.id), 'audit entry created');
  });

  add('REG-056', 'Effective date uses ship time', 'A date-only effective date begins at ship-local midnight', { utcOffset: 330 }, (h, ok) => {
    const expected = CT.isoToMin('2026-03-07T18:30:00Z');
    ok(CT.effectiveMin('2026-03-08') === expected, 'date-only effective time is midnight at UTC+05:30');
    ok(CT.effectiveMin('2026-03-08T00:00:00Z') === CT.isoToMin('2026-03-08T00:00:00Z'), 'explicit UTC timestamp remains unchanged');
  });
  add('REG-057', 'Unrecorded time is unknown', 'A schedule and an isolated work entry do not establish rest', { config: STCW, now: '2026-03-10T00:00:00Z' }, (h, ok) => {
    h.work('2026-03-05', '08:00', '12:00');
    const from = CT.dayStart('2026-03-05'), to = CT.dayEnd('2026-03-05');
    const tl = CT.timeline(h.crew(), from, to, { now: CT.clockOverride });
    ok(tl.st[7 * 60] === CT.STATE.UNKNOWN, 'time before the entry remains unknown');
    ok(tl.st[9 * 60] === CT.STATE.WORK, 'approved work interval is work');
    ok(tl.st[13 * 60] === CT.STATE.UNKNOWN, 'time after the entry remains unknown');
    const r = h.assess('2026-03-05', '2026-03-05').STCW_REST;
    ok(r.dq.some((d) => d.rule === 'REST_MIN_24H'), 'incomplete window reports data quality');
    ok(!r.codes.has('REST_MIN_24H'), 'unknown time alone is not a confirmed breach');
  });

  add('REG-058', 'US transition alternatives remain unapproved', 'Compare full-window and US-only work across entry and exit', {}, (h, ok) => {
    const r = CT.previewUSWindow([[0, 300], [250, 500]], [[200, 400]], 600, 600);
    ok(r.wholeWindow === 500, 'overlapping work is counted once across the entire window');
    ok(r.insideWaters === 200, 'only the overlap with US waters is counted by the alternative');
    ok(r.status === 'REGULATORY_VALIDATION_PENDING', 'neither result is an approved compliance decision');
    const outside = CT.previewUSWindow([[0, 100]], [[200, 300]], 500, 200);
    ok(outside.wholeWindow === 0 && outside.insideWaters === 0, 'work outside the rolling window is excluded');
  });
  add('REG-059', 'Operational US tanker result remains pending', 'No tanker compliance finding until location interpretation is validated', { tanker: true, config: US }, (h, ok) => {
    const a = CT.assess(h.crew(), '2026-03-01', '2026-03-01', { now: CT.clockOverride });
    const result = a.ruleSets.find((r) => r.rs.id === 'US_TANKER_WORK');
    ok(result?.st.status === 'REGULATORY_VALIDATION_PENDING', 'operational result is regulatory validation pending');
    ok(result?.ev.episodes.length === 0 && result?.st.actual.length === 0, 'no unvalidated tanker findings are emitted');
  });
  add('REG-060', 'Custom threshold safeguards', 'Weak stored values cannot weaken baseline limits', { config: (P) => { P.CUSTOM = { enabled: true, minRest24: 300, minRest7d: 4200, maxWork24: 900, maxWork7d: 5000 }; } }, (h, ok) => {
    const rs = CT.ruleSets().find((r) => r.id === 'CUSTOM_REST_WORK');
    const thresholds = Object.fromEntries(rs.rules.map((r) => [r.code, r.thr]));
    ok(thresholds.REST_MIN_24H === 600 && thresholds.REST_MIN_7D === 4620, 'minimum rest limits cannot fall below the baseline');
    ok(thresholds.WORK_MAX_24H === 840 && thresholds.WORK_MAX_7D === 4320, 'maximum work limits cannot exceed the baseline');
  });
  add('REG-061', 'USA-waters schedule correction and history', 'Reject overlaps and retain a complete audit trail', { role: 'admin' }, (h, ok) => {
    const first = CT.changeUSWaters({ start: '2026-03-01T00:00:00Z', end: '2026-03-02T00:00:00Z', reason: 'Entry recorded' });
    let rejected = false;
    try { CT.changeUSWaters({ start: '2026-03-01T12:00:00Z', end: '2026-03-03T00:00:00Z', reason: 'Overlap test' }); } catch { rejected = true; }
    ok(rejected && CT.data().audit.length === 1, 'overlapping entry is rejected without changing audit history');
    const corrected = CT.changeUSWaters({ id: first.id, start: '2026-03-01T01:00:00Z', end: '2026-03-02T00:00:00Z', reason: 'Correct entry time' });
    ok(first.active === false && corrected.replaces === first.id && corrected.active, 'correction retains and links the prior period');
    CT.changeUSWaters({ id: corrected.id, reason: 'Remove duplicate', remove: true });
    ok(corrected.active === false && CT.data().audit.length === 3, 'removal preserves period and audit history');
    let invalid = false; try { CT.changeUSWaters({ start: 'invalid', end: 'invalid', reason: 'Invalid test' }); } catch { invalid = true; }
    ok(invalid, 'invalid timestamps are rejected');
    NV.auth.user.role = 'crew'; let denied = false;
    try { CT.changeUSWaters({ start: '2026-03-04T00:00:00Z', end: '2026-03-05T00:00:00Z', reason: 'Permission test' }); } catch { denied = true; }
    ok(denied && CT.data().audit.length === 3, 'crew cannot change the vessel schedule');
  });
  add('REG-062', 'Pending and incomplete data in daily results', 'No confirmed compliance for an unvalidated tanker profile or unknown time', { tanker: true, config: US, now: '2026-03-06T00:00:00Z' }, (h, ok) => {
    h.record('2026-03-05', [['08:00', '16:00']]);
    const pending = NV.evaluate(h.crew(), '2026-03-05', '2026-03-05', null, { now: CT.clockOverride })['2026-03-05'];
    ok(pending.regulatoryPending && pending.dq, 'US tanker uncertainty is carried into daily output');
    delete store.data.hours.c1['2026-03-05']; store.version++;
    CT.config().profiles.US.enabled = false; CT.config().profiles.STCW.enabled = true;
    const incomplete = NV.evaluate(h.crew(), '2026-03-05', '2026-03-05', null, { now: CT.clockOverride })['2026-03-05'];
    ok(incomplete.unknown === 24 && incomplete.dq, 'missing records remain unknown and flagged');
  });

  add('REG-063', 'Historical status retains past findings', 'A breach in a requested period older than seven days remains an actual N/C', { config: STCW, now: '2026-04-01T00:00:00Z' }, (h, ok) => {
    for (const date of D.range('2026-02-10', '2026-03-10')) h.record(date, [['09:00', '24:00']]);
    const result = h.assess('2026-03-01', '2026-03-05').STCW_REST;
    ok(result.codes.has('REST_MIN_24H'), 'historical daily-rest breach is detected');
    ok(result.status === 'ACTUAL_NC', `historical status remains actual N/C (got ${result.status})`);
  });
  add('REG-064', 'Rule change between timeline transitions', 'Threshold changes are evaluated at their exact effective minute', {}, (h, ok) => {
    const tl = { n: 3000, fromMin: 0, now: 3000, st: new Uint8Array(3000).fill(CT.STATE.WORK), fl: new Uint8Array(3000), dq: [] };
    const rs = { id: 'TEST', q: 0, drill: 'COUNT_AND_ASSESS', split: null, rules: [{ code: 'WORK_MAX_24H', kind: 'work', W: 1440, thr: 1440 }] };
    const result = CT.evalRuleSet(tl, rs, { evalFrom: 1440, evalTo: 2500, now: 3000, configEdges: [2000], thrAt: (_rs, _code, t) => t < 2000 ? 1440 : 600 });
    ok(result.episodes.length === 1 && result.episodes[0].t1 === 2000, 'the stricter threshold takes effect exactly at minute 2000');
  });
  add('REG-065', 'Recalculation preserves N/C revisions', 'An updated measurement retains the previous value and audit entry', { config: STCW, now: '2026-03-06T00:00:00Z' }, (h, ok) => {
    const start = CT.isoToMin('2026-03-05T00:00:00Z'), id = 'nc-test';
    CT.data().ncs.push({ id, ref: 'NC-TEST', key: `c1|STCW_REST|REST_MIN_24H|${start}`, crewId: 'c1', ruleSet: 'STCW_REST', code: 'REST_MIN_24H', start: CT.minToIso(start), end: CT.minToIso(start + 5), measured: 500, status: 'OPEN' });
    const savedAssess = CT.assess;
    CT.assess = () => ({ tl: { fromMin: start, dq: [] }, ruleSets: [{ applicable: true, rs: { id: 'STCW_REST', profile: 'STCW' }, st: { status: 'ACTUAL_NC', actual: [{ t1: 0, t2: 10, code: 'REST_MIN_24H', measured: 480 }], predicted: [] } }] });
    try { CT.sync(); } finally { CT.assess = savedAssess; }
    const n = CT.data().ncs.find((x) => x.id === id);
    ok(n.measured === 480 && n.revisions?.[0]?.previousMeasured === 500, 'previous and updated measurements are retained');
    ok(CT.data().audit.some((a) => a.action === 'NC_RECALCULATED' && a.entityId === id), 'revision is recorded in the audit chain');
  });
  add('REG-066', 'Historical profile selection', 'A subsequently disabled profile remains available for an earlier date', { config: STCW, now: '2026-04-01T00:00:00Z' }, (h, ok) => {
    for (const date of D.range('2026-02-10', '2026-03-10')) h.record(date, [['09:00', '24:00']]);
    CT.changeConfig((c) => { c.profiles.STCW.enabled = false; c.profiles.MLC.enabled = true; }, 'Profile changed', '2026-03-08');
    const prior = h.assess('2026-03-01', '2026-03-05');
    const after = h.assess('2026-03-09', '2026-03-10');
    ok(prior.STCW_REST?.codes.has('REST_MIN_24H'), 'earlier date retains the STCW finding');
    ok(!after.STCW_REST && !!after.MLC_REST_MIN, 'later date uses the changed profile');
  });
  add('REG-067', 'Non-reproduced finding is reviewed, not deleted', 'Retain the finding and audit review after a reliable recalculation', { config: STCW, now: '2026-03-06T00:00:00Z' }, (h, ok) => {
    const start = CT.isoToMin('2026-03-05T00:00:00Z');
    const n = { id: 'review-test', ref: 'NC-REVIEW', key: `c1|STCW_REST|REST_MIN_24H|${start}`, crewId: 'c1', ruleSet: 'STCW_REST', code: 'REST_MIN_24H', start: CT.minToIso(start), end: CT.minToIso(start + 5), status: 'OPEN' };
    CT.data().ncs.push(n);
    const savedAssess = CT.assess;
    CT.assess = () => ({ tl: { fromMin: start, dq: [] }, ruleSets: [{ applicable: true, rs: { id: 'STCW_REST', profile: 'STCW' }, st: { status: 'DATA_QUALITY', dq: [{ code: 'DQ_UNKNOWN' }], actual: [], predicted: [] } }] });
    try {
      CT.sync(); ok(!n.reconciliation, 'incomplete assessment does not mark the finding for review');
      CT.assess = () => ({ tl: { fromMin: start, dq: [] }, ruleSets: [{ applicable: true, rs: { id: 'STCW_REST', profile: 'STCW' }, st: { status: 'COMPLIANT', dq: [], actual: [], predicted: [] } }] });
      CT.sync(); CT.sync();
    } finally { CT.assess = savedAssess; }
    ok(n.status === 'OPEN' && n.reconciliation?.status === 'REVIEW_REQUIRED', 'finding remains open and requires review');
    ok(CT.data().audit.filter((a) => a.action === 'NC_REVIEW_REQUIRED' && a.entityId === n.id).length === 1, 'one review event is retained without duplicates');
  });
  add('REG-068', 'Multiple historical profile changes', 'Findings follow the profile active on each date', { config: STCW, now: '2026-04-01T00:00:00Z' }, (h, ok) => {
    for (const date of D.range('2026-02-10', '2026-03-14')) h.record(date, [['09:00', '24:00']]);
    CT.changeConfig((c) => { c.profiles.STCW.enabled = false; c.profiles.MLC.enabled = true; c.profiles.MLC.formulation = 'WORK_MAX'; }, 'Use work profile', '2026-03-05');
    CT.changeConfig((c) => { c.profiles.STCW.enabled = true; c.profiles.MLC.enabled = false; }, 'Return to STCW', '2026-03-08');
    const r = NV.evaluate(h.crew(), '2026-03-03', '2026-03-10', null, { now: CT.clockOverride });
    ok(r['2026-03-04'].ncs.some((n) => n.rs === 'STCW_REST'), 'STCW applies before the first change');
    ok(r['2026-03-06'].ncs.some((n) => n.rs === 'MLC_WORK_MAX'), 'MLC work applies between changes');
    ok(!r['2026-03-06'].ncs.some((n) => n.rs === 'STCW_REST'), 'disabled STCW does not create findings between changes');
    ok(r['2026-03-09'].ncs.some((n) => n.rs === 'STCW_REST'), 'STCW applies after the second change');
  });
  add('REG-069', 'Historical crew duty changes', 'STCW follows effective-dated watchkeeper duties', { config: STCW, now: '2026-04-01T00:00:00Z' }, (h, ok) => {
    for (const date of D.range('2026-02-10', '2026-03-14')) h.record(date, [['09:00', '24:00']]);
    h.crew().roleHistory = [{ from: '2026-01-01', to: '2026-03-04', watchkeeper: true }, { from: '2026-03-05', to: '2026-03-07', watchkeeper: false }, { from: '2026-03-08', to: null, watchkeeper: true }];
    const r = NV.evaluate(h.crew(), '2026-03-03', '2026-03-10', null, { now: CT.clockOverride });
    ok(r['2026-03-04'].ncs.some((n) => n.rs === 'STCW_REST'), 'watchkeeping period is assessed');
    ok(!r['2026-03-06'].ncs.some((n) => n.rs === 'STCW_REST'), 'non-designated period is not assessed under STCW');
    ok(r['2026-03-09'].ncs.some((n) => n.rs === 'STCW_REST'), 'STCW resumes when watchkeeping resumes');
  });
  add('REG-070', '72-hour and seven-day windows cross rule change', 'Windows retain earlier work and apply the new threshold at its effective minute', {}, (h, ok) => {
    const n = 12000, tl = { n, fromMin: 0, now: n, st: new Uint8Array(n).fill(CT.STATE.WORK), fl: new Uint8Array(n), dq: [] };
    const rs = { id: 'TEST', q: 0, drill: 'COUNT_AND_ASSESS', split: null, rules: [{ code: 'WORK_MAX_72H', kind: 'work', W: 4320, thr: 4320 }, { code: 'WORK_MAX_7D', kind: 'work', W: 10080, thr: 10080 }] };
    const ev = CT.evalRuleSet(tl, rs, { evalFrom: 10080, evalTo: 11500, now: n, configEdges: [11000], thrAt: (_id, code, t) => t < 11000 ? (code === 'WORK_MAX_72H' ? 4320 : 10080) : (code === 'WORK_MAX_72H' ? 2160 : 4320) });
    ok(ev.episodes.some((e) => e.code === 'WORK_MAX_72H' && e.t1 === 11000 && e.measured === 4320), '72-hour window includes pre-change work');
    ok(ev.episodes.some((e) => e.code === 'WORK_MAX_7D' && e.t1 === 11000 && e.measured === 10080), 'seven-day window includes pre-change work');
  });
  add('REG-071', 'Midday profile change and unknown records', 'An effective timestamp splits the day; missing records stay unknown', { config: STCW, now: '2026-04-01T00:00:00Z' }, (h, ok) => {
    for (const date of D.range('2026-02-10', '2026-03-04')) h.record(date, [['09:00', '24:00']]);
    h.record('2026-03-05', [['09:00', '24:00']]);
    CT.changeConfig((c) => { c.profiles.STCW.enabled = false; c.profiles.MLC.enabled = true; c.profiles.MLC.formulation = 'WORK_MAX'; }, 'Midday profile change', '2026-03-05T12:00:00Z');
    const a = CT.assess(h.crew(), '2026-03-05', '2026-03-05', { now: CT.clockOverride });
    const boundary = CT.isoToMin('2026-03-05T12:00:00Z') - a.tl.fromMin;
    const s = a.ruleSets.find((r) => r.rs.id === 'STCW_REST'), m = a.ruleSets.find((r) => r.rs.id === 'MLC_WORK_MAX');
    ok(s?.intervals.some((iv) => iv[1] === boundary) && m?.intervals.some((iv) => iv[0] === boundary), 'profiles switch at 12:00 UTC');
    delete store.data.hours.c1['2026-03-05']; store.version++;
    const day = NV.evaluate(h.crew(), '2026-03-05', '2026-03-05', null, { now: CT.clockOverride })['2026-03-05'];
    ok(day.unknown === 24 && day.dq, 'the unrecorded day remains unknown after a profile change');
  });
  add('REG-072', 'Manila split days across a configuration change', 'The seven-day exception count does not reset at a configuration boundary', { config: P9 }, (h, ok) => {
    const days = ['2026-03-03', '2026-03-05', '2026-03-07'];
    for (const date of D.range('2026-02-10', W2)) h.record(date, []);
    normalDays(h, days); days.forEach((d) => splitDay(h, d));
    flagEx('2026-03-01T00:00:00Z', '2026-03-09T00:00:00Z');
    CT.changeConfig((c) => { c.attentionMargin = 90; }, 'Update warning margin', '2026-03-06');
    ok(h.assess(W, '2026-03-09').STCW_REST.codes.has('EXC_MAX_DAYS_PER_7D'), 'three split days are detected across the change');
  });
  add('REG-073', 'Missing historical duty period', 'A gap in recorded duties is data quality, not assumed non-applicability', { config: STCW, now: '2026-04-01T00:00:00Z' }, (h, ok) => {
    for (const date of D.range('2026-02-10', '2026-03-14')) h.record(date, [['08:00', '16:00']]);
    h.crew().roleHistory = [{ from: '2026-01-01', to: '2026-03-04', watchkeeper: true }, { from: '2026-03-08', to: null, watchkeeper: true }];
    const day = NV.evaluate(h.crew(), '2026-03-05', '2026-03-07', null, { now: CT.clockOverride });
    ok(Object.values(day).every((r) => r.dq), 'each day with a duty-history gap is marked data quality');
  });
  add('REG-074', 'Unchanged rule across a configuration boundary', 'A continuing breach is not duplicated by an unrelated configuration change', { config: STCW, now: '2026-04-01T00:00:00Z' }, (h, ok) => {
    for (const date of D.range('2026-02-10', '2026-03-14')) h.record(date, [['00:00', '24:00']]);
    const before = h.assess('2026-03-01', '2026-03-10').STCW_REST.actual.filter((e) => e.code === 'REST_MIN_24H');
    CT.changeConfig((c) => { c.attentionMargin = 90; }, 'Change warning margin', '2026-03-06');
    const after = h.assess('2026-03-01', '2026-03-10').STCW_REST.actual.filter((e) => e.code === 'REST_MIN_24H');
    ok(before.length === 1 && after.length === 1, 'one continuous breach remains one episode');
  });
  add('REG-075', 'Out-of-order effective dates', 'A backdated change must not activate a later change early', { config: STCW }, (h, ok) => {
    CT.changeConfig((c) => { c.profiles.STCW.enabled = false; }, 'Later effective change', '2026-03-10');
    CT.changeConfig((c) => { c.profiles.US.enabled = true; }, 'Backdated change', '2026-03-05');
    const before = CT.configAt(CT.dayStart('2026-03-04'));
    const middle = CT.configAt(CT.dayStart('2026-03-06'));
    const after = CT.configAt(CT.dayStart('2026-03-11'));
    ok(before.profiles.STCW.enabled && !before.profiles.US.enabled, 'neither change applies before its effective date');
    ok(middle.profiles.STCW.enabled && middle.profiles.US.enabled, 'the backdated change applies without the later change');
    ok(!after.profiles.STCW.enabled && after.profiles.US.enabled, 'both changes apply after their effective dates');
  });
  add('REG-076', 'Crew duty date uses ship-local midnight', 'Duty changes follow vessel time rather than UTC midnight', { config: STCW, utcOffset: 330, now: '2026-04-01T00:00:00Z' }, (h, ok) => {
    for (const date of D.range('2026-02-10', '2026-03-14')) h.record(date, [['09:00', '24:00']]);
    h.crew().roleHistory = [{ from: '2026-01-01', to: '2026-03-05', watchkeeper: true }, { from: '2026-03-06', to: null, watchkeeper: false }];
    const a = CT.assess(h.crew(), '2026-03-05', '2026-03-06', { now: CT.clockOverride });
    const stcw = a.ruleSets.find((r) => r.rs.id === 'STCW_REST');
    const cutoff = CT.isoToMin('2026-03-05T18:30:00Z') - a.tl.fromMin;
    ok(stcw?.intervals.some((iv) => iv[1] === cutoff), 'watchkeeping applicability ends at ship-local midnight');
  });
  add('REG-077', 'Incomplete configuration history', 'Unreconstructable rule history must not be reported as compliant', { config: STCW, now: '2026-04-01T00:00:00Z' }, (h, ok) => {
    for (const date of D.range('2026-02-10', '2026-03-14')) h.record(date, [['08:00', '16:00']]);
    CT.data().configHistory.push({ effective: '2026-03-05', before: CT.defaultConfig() });
    const a = CT.assess(h.crew(), '2026-03-05', '2026-03-05', { now: CT.clockOverride });
    ok(a.incompleteConfigHistory && a.ruleSets.find((r) => r.rs.id === 'STCW_REST').st.status === 'DATA_QUALITY', 'missing configuration snapshot marks assessment as data quality');
    ok(NV.evaluate(h.crew(), '2026-03-05', '2026-03-05', null, { now: CT.clockOverride })['2026-03-05'].dq, 'daily results retain the data-quality warning');
  });

  /* ------------------------------------------------------------ runner */
  CT.REG_TESTS = T;
  CT._sandbox = sandbox;
  CT.runRegTests = (filter) => T.filter((t) => !filter || filter.includes(t.id)).map((t) => {
    const checks = [];
    const ok = (cond, msg) => { if (msg) checks.push({ pass: !!cond, msg }); };
    const t0 = performance.now();
    let error = null;
    try { sandbox(t.opts, (h) => {
      // These scenarios specify work intervals against a verified rest record.
      // A work entry alone does not prove that all remaining time was rest.
      const completeRecordCases = ['REG-002', 'REG-004', 'REG-006', 'REG-007', 'REG-009', 'REG-010', 'REG-011', 'REG-016', 'REG-045', 'REG-048', 'REG-049'];
      if (completeRecordCases.includes(t.id)) {
        const first = t.id === 'REG-049' ? '2026-03-01' : '2026-02-10';
        for (const date of D.range(first, '2026-03-15')) h.record(date, []);
      }
      if (t.id === 'REG-012') {
        for (const date of D.range('2026-02-10', '2026-03-15')) h.record(date, [['00:00', '04:00'], ['12:00', '16:00']]);
      }
      t.run(h, ok);
    }); } catch (e) { error = e.message; console.error(t.id, e); }
    const pass = !error && checks.length > 0 && checks.every((c) => c.pass);
    return { id: t.id, title: t.title, expected: t.expected, pass, checks, error, ms: Math.round(performance.now() - t0) };
  });
})();
