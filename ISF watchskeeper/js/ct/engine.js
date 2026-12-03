/* Navium CrewTime — regulatory compliance engine (NAV-TECH-REG-001 v1.1)
 *
 *  • Minute precision; timestamps truncated to the minute; integer minutes throughout (§5.5)
 *  • Half-open windows [t − W, t) evaluated exactly at breakpoints B = {τ, τ + W} (§5.2, SRC-131)
 *  • Short breaks below REST_QUALIFY_MIN are work (§5.3, SRC-132)
 *  • Unknown time is never rest → DATA_QUALITY (§5.4, SRC-134)
 *  • Each profile / rule set evaluated independently with its own applicability (SRC-050)
 *  • Drill / emergency treatment per rule set: COUNT_AND_ASSESS or COUNT_BUT_EXEMPT (§5.8, SRC-140)
 *  • STCW para 9 exceptions as parameters (§4.2, SRC-141); MLC collective agreement (SRC-142)
 *  • Prediction from the planned layer within the horizon (§6) and the harmonised status model (§8)
 */
(function () {
  'use strict';
  const { D, S, store } = NV;
  const CT = NV.CT;

  // timeline states and flags
  const REST = 0, WORK = 1, UNKNOWN = 2, ONCALL = 3;
  const F_DRILL = 1, F_EMERG = 2, F_PLANNED = 4, F_SUSP = 8, F_OPEX = 16, F_SCHED = 32, F_CALLOUT = 64;
  CT.STATE = { REST, WORK, UNKNOWN, ONCALL };
  CT.FLAG = { F_DRILL, F_EMERG, F_PLANNED, F_SUSP, F_OPEX, F_SCHED, F_CALLOUT };
  const W24 = 1440, W72 = 4320, W7D = 10080;

  /** Research-only alternatives for a rolling window ending inside US waters.
   * Both work and location intervals are half-open UTC-minute pairs. No method
   * is selected for operational compliance without regulatory validation.
   */
  CT.previewUSWindow = (work, waters, end, length) => {
    const start = end - length;
    const total = { wholeWindow: 0, insideWaters: 0 };
    for (let minute = start; minute < end; minute++) {
      if (!work.some(([a, b]) => a <= minute && minute < b)) continue;
      total.wholeWindow++;
      if (waters.some(([a, b]) => a <= minute && minute < b)) total.insideWaters++;
    }
    return { ...total, status: 'REGULATORY_VALIDATION_PENDING' };
  };

  /* ------------------------------------------------------------ statuses (§8) */
  CT.STATUS = {
    COMPLIANT: { label: 'Compliant', cls: 'ok', level: 1 },
    ATTENTION: { label: 'Attention', cls: 'info', level: 2 },
    POTENTIAL_NC: { label: 'Potential N/C', cls: 'warn', level: 3 },
    IMMINENT_NC: { label: 'Imminent N/C', cls: 'danger', level: 4 },
    ACTUAL_NC: { label: 'Actual N/C', cls: 'danger solid-chip', level: 5 },
    DATA_QUALITY: { label: 'Data quality', cls: 'dq', level: 0 },
    REGULATORY_VALIDATION_PENDING: { label: 'Regulatory Validation Pending', cls: 'warn', level: 0 },
    NOT_APPLICABLE: { label: 'Not applicable', cls: '', level: -1 },
  };
  CT.statusChip = (s, extra = '') => {
    const d = CT.STATUS[s] || { label: s, cls: '' };
    return `<span class="chip st-${s.toLowerCase()} ${d.cls}" title="${NV.esc(extra || s)}">${NV.esc(d.label)}</span>`;
  };
  const ORDER = ['ACTUAL_NC', 'IMMINENT_NC', 'POTENTIAL_NC', 'REGULATORY_VALIDATION_PENDING', 'DATA_QUALITY', 'ATTENTION', 'COMPLIANT', 'NOT_APPLICABLE'];
  CT.worst = (list) => ORDER.find((s) => list.includes(s)) || 'COMPLIANT';

  /* ------------------------------------------------------------ rule sets (§3, §4) */
  CT.RULE_TEXT = {
    REST_MIN_24H: (e) => `Less than ${e.thr / 60} hrs rest in a rolling 24 hr period (${CT.fmtDur(e.measured)})`,
    REST_MIN_7D: (e) => `Less than ${e.thr / 60} hrs rest in a rolling 7 day period (${CT.fmtDur(e.measured)})`,
    REST_SPLIT_COUNT: (e) => `Rest divided into ${e.measured} periods in 24 hrs (max ${e.thr})`,
    REST_BLOCK_MIN: (e) => `No rest period of at least ${e.thr / 60} hrs in 24 hrs (longest ${CT.fmtDur(e.measured)})`,
    REST_GAP_MAX: (e) => `Interval between rest periods ${CT.fmtDur(e.measured)} (max ${e.thr / 60} hrs)`,
    WORK_MAX_24H: (e) => `More than ${e.thr / 60} hrs work in a rolling 24 hr period (${CT.fmtDur(e.measured)})`,
    WORK_MAX_72H: (e) => `More than ${e.thr / 60} hrs work in a rolling 72 hr period (${CT.fmtDur(e.measured)})`,
    WORK_MAX_7D: (e) => `More than ${e.thr / 60} hrs work in a rolling 7 day period (${CT.fmtDur(e.measured)})`,
    EXC_SPLIT_MIN_OTHER: () => 'Para 9 split: a non-principal rest period is shorter than 1 hr',
    EXC_MAX_DAYS_PER_7D: (e) => `Para 9 split rest used on ${e.measured} days in 7 (max 2)`,
    EXC_MAX_CONSEC_WEEKS: () => 'Para 9 weekly exception would run beyond 2 consecutive weeks',
    EXC_SPACING_FACTOR: () => 'Para 9 exception started before twice the previous exception duration had elapsed',
    DQ_UNKNOWN: () => 'Unknown time in the window prevents a reliable conclusion',
    DQ_OPEN_SESSION: (e) => `Work session open for ${CT.fmtDur(e.measured)} without an end scan`,
  };
  CT.ruleSets = (cfg = CT.config()) => {
    const P = cfg.profiles, out = [];
    if (P.MLC.enabled) {
      const ag = P.MLC.agreement.enabled ? P.MLC.agreement : null;
      const agTag = ag ? ` · collective agreement ${ag.reference || '(unnamed)'}` : '';
      if (P.MLC.formulation === 'REST_MIN') {
        out.push({ id: 'MLC_REST_MIN', profile: 'MLC', name: 'ILO MLC — minimum hours of rest', short: 'MLC', source: 'MLC 2006 Reg. 2.3, Standard A2.3 paras 5(b), 6' + agTag, q: P.MLC.restQualifyMin, drill: P.MLC.drill,
          rules: [{ code: 'REST_MIN_24H', kind: 'rest', W: W24, thr: ag ? +ag.restMin24 : 600 }, { code: 'REST_MIN_7D', kind: 'rest', W: W7D, thr: ag ? +ag.restMin7d : 4620 }],
          split: { max: 2, block: 360, gap: 840 } });
      } else {
        out.push({ id: 'MLC_WORK_MAX', profile: 'MLC', name: 'ILO MLC — maximum hours of work', short: 'MLC', source: 'MLC 2006 Reg. 2.3, Standard A2.3 para 5(a)' + agTag, q: P.MLC.restQualifyMin, drill: P.MLC.drill,
          rules: [{ code: 'WORK_MAX_24H', kind: 'work', W: W24, thr: ag ? +ag.workMax24 : 840 }, { code: 'WORK_MAX_7D', kind: 'work', W: W7D, thr: ag ? +ag.workMax7d : 4320 }], split: null });
      }
    }
    if (P.STCW.enabled) {
      out.push({ id: 'STCW_REST', profile: 'STCW', name: 'STCW (as amended) — hours of rest', short: 'STCW', source: 'STCW Reg. VIII/1; Code A-VIII/1 paras 2–3' + (P.STCW.para9.adopted ? ' · para 9 adopted (' + (P.STCW.para9.flagRef || 'flag ref. required') + ')' : ''),
        q: P.STCW.restQualifyMin, drill: P.STCW.drill, para9: !!P.STCW.para9.adopted,
        rules: [{ code: 'REST_MIN_24H', kind: 'rest', W: W24, thr: 600 }, { code: 'REST_MIN_7D', kind: 'rest', W: W7D, thr: 4620 }], split: { max: 2, block: 360, gap: 840 } });
    }
    if (P.CUSTOM?.enabled) {
      const c = P.CUSTOM;
      // Clamp at the statutory baseline even if stored settings were altered externally.
      const finite = (value, fallback) => Number.isFinite(+value) ? +value : fallback;
      out.push({ id: 'CUSTOM_REST_WORK', profile: 'CUSTOM', name: 'Customised — minimum rest and maximum work', short: 'Custom', source: 'User-defined limits; statutory baseline remains applicable', q: 60, drill: 'COUNT_AND_ASSESS',
        rules: [{ code: 'REST_MIN_24H', kind: 'rest', W: W24, thr: Math.max(600, finite(c.minRest24, 600)) }, { code: 'REST_MIN_7D', kind: 'rest', W: W7D, thr: Math.max(4620, finite(c.minRest7d, 4620)) }, { code: 'WORK_MAX_24H', kind: 'work', W: W24, thr: Math.max(0, Math.min(840, finite(c.maxWork24, 840))) }, { code: 'WORK_MAX_7D', kind: 'work', W: W7D, thr: Math.max(0, Math.min(4320, finite(c.maxWork7d, 4320))) }], split: { max: 2, block: 360, gap: 840 } });
    }
    if (P.US.enabled) {
      if (P.US.tanker.enabled) out.push({ id: 'US_TANKER_WORK', profile: 'US', name: 'US tanker work-hour limit', short: 'US tanker', source: '46 USC 8104 (tanker provision) / 46 CFR 15.710', q: P.US.restQualifyMin, drill: P.US.tanker.drill,
        rules: [{ code: 'WORK_MAX_24H', kind: 'work', W: W24, thr: 900 }, { code: 'WORK_MAX_72H', kind: 'work', W: W72, thr: 2160 }], split: null });
      if (P.US.stcwRest.enabled) out.push({ id: 'US_STCW_REST', profile: 'US', name: 'US STCW rest rule', short: 'US rest', source: '46 CFR 15.1111', q: P.US.restQualifyMin, drill: P.US.stcwRest.drill,
        rules: [{ code: 'REST_MIN_24H', kind: 'rest', W: W24, thr: 600 }, { code: 'REST_MIN_7D', kind: 'rest', W: W7D, thr: 4620 }], split: { max: 2, block: 360, gap: 840 } });
    }
    return out;
  };
  CT.PROFILE_NAMES = { MLC: 'ILO MLC 2006', STCW: 'STCW (as amended)', US: 'US profile', CUSTOM: 'Customised' };

  /** applicability of a rule set to a crew member (SRC-009, SRC-051, REG-024, REG-040) */
  CT.applicability = (rs, crew, date) => {
    const o = crew.applicability?.[rs.id];
    if (o && o.applicable === false && (!o.from || !date || o.from <= date) && (!o.to || !date || date <= o.to)) return { ok: false, reason: o.reason || 'Excluded by approved applicability record' };
    const v = store.data.vessel;
    const role = CT.roleOn ? CT.roleOn(crew, date) : crew;
    if (role.unknown && (rs.id === 'STCW_REST' || rs.id === 'US_STCW_REST')) return { ok: false, unknown: true, reason: 'Crew duty history is missing for this date' };
    const stcwCovered = role.watchkeeper || role.designatedDuties;
    if (rs.id === 'STCW_REST' && !stcwCovered) return { ok: false, reason: 'Not a watchkeeper and no designated safety, security or pollution-prevention duties' };
    if (rs.id === 'US_TANKER_WORK' && !v.isTanker) return { ok: false, reason: 'Vessel is not designated as a tanker' };
    if (rs.id === 'US_STCW_REST') {
      if (!stcwCovered) return { ok: false, reason: 'Not a watchkeeper or designated-duty person' };
      if (!v.beyondBoundary) return { ok: false, reason: 'Vessel does not operate beyond the boundary line' };
    }
    return { ok: true, reason: '' };
  };

  /* ------------------------------------------------------------ timeline (§5.1) */
  /**
   * Continuous per-minute timeline of a crew member over UTC minutes [fromMin, toMin).
   * opts: { now, overrides: { date: slots | {s, x} } }
   */
  CT.timeline = (crew, fromMin, toMin, opts = {}) => {
    const ct = CT.data(), cfg = ct.config;
    const now = opts.now ?? CT.nowMin();
    const n = Math.max(0, toMin - fromMin);
    const st = new Uint8Array(n).fill(UNKNOWN), fl = new Uint8Array(n);
    const dq = [];
    const sched = store.defaultSchedule(crew);
    const sessions = CT.sessions(crew.id);
    const manual = ct.manual.filter((m) => m.crewId === crew.id && m.status === 'APPROVED');
    const manualCorr = CT.approvedCorrections('MANUAL');
    const ops = ct.ops.flatMap((o) => (o.participants || []).filter((p) => p.crewId === crew.id).map((p) => ({ type: o.type, s: CT.isoToMin(p.start || o.start), e: CT.isoToMin(p.end || o.end) })));
    const callOuts = ct.callOuts.filter((c) => c.crewId === crew.id).map((c) => ({ s: CT.isoToMin(c.start), e: CT.isoToMin(c.end) }));
    const onCall = ct.onCall.filter((c) => c.crewId === crew.id).map((c) => ({ s: CT.isoToMin(c.start), e: CT.isoToMin(c.end) }));
    const manualIv = manual.map((m) => { const c = manualCorr.get(m.id); return c?.void ? null : { s: CT.isoToMin(c?.start || m.start), e: CT.isoToMin(c?.end || m.end) }; }).filter(Boolean);
    const sessIv = sessions.map((s) => ({ s: s.start, e: s.end ?? Math.max(s.start, Math.min(now, toMin)) }));
    const clocks = CT.clockChanges().map((c) => CT.isoToMin(c.utc));

    // 1. base layer per ship's day
    let date = CT.localDateOf(fromMin);
    for (let guard = 0; guard < 400; guard++) {
      const ds = CT.dayStart(date), de = CT.dayEnd(date);
      if (ds >= toMin) break;
      const a = Math.max(ds, fromMin), b = Math.min(de, toMin);
      if (b > a) {
        const onboard = store.onboard(crew, date);
        if (onboard) {
          const ov = opts.overrides?.[date];
          const rec = ov !== undefined ? (typeof ov === 'string' ? { s: ov } : ov) : store.day(crew.id, date);
          // Unrecorded past time remains unknown; work events only establish their own intervals.
          const changeInDay = clocks.some((c) => c > ds && c < de);
          const offDs = CT.offsetAt(ds);
          for (let m = a; m < b; m++) {
            const i = m - fromMin;
            const lm = changeInDay ? (m - ds) + (CT.offsetAt(m) - offDs) : (m - ds);
            const slot = Math.min(47, Math.max(0, Math.floor(lm / 30)));
            const future = m >= now;
            if (rec && S.valid(rec.s)) {
              const w = rec.s[slot] !== '0';
              st[i] = w ? WORK : REST;
              if (w && rec.x === 'drill') fl[i] |= F_DRILL;
              if (w && rec.x === 'emergency') fl[i] |= F_EMERG;
              if (future) fl[i] |= F_PLANNED;
            } else if (future) {
              st[i] = sched[slot] !== '0' ? WORK : REST; fl[i] |= F_PLANNED;
            } else st[i] = UNKNOWN;
          }
        }
      }
      date = D.add(date, 1);
    }
    // 2. actual overlays (work)
    const paint = (s, e, flag = 0) => {
      for (let m = Math.max(s, fromMin); m < Math.min(e, toMin); m++) { const i = m - fromMin; st[i] = WORK; fl[i] = (fl[i] & ~F_PLANNED & ~F_SCHED) | flag; }
    };
    sessIv.forEach((iv) => paint(iv.s, iv.e));
    manualIv.forEach((iv) => paint(iv.s, iv.e));
    ops.forEach((o) => paint(o.s, o.e, o.type === 'DRILL' ? F_DRILL : o.type === 'EMERGENCY' ? F_EMERG : 0));
    callOuts.forEach((c) => paint(c.s, c.e, F_CALLOUT));
    if (opts.extraWork) opts.extraWork.forEach(([s, e]) => paint(s, e)); // preview of a proposed manual entry (UI-011)
    // on-call without call-out remains rest, shown as on-call
    onCall.forEach((c) => { for (let m = Math.max(c.s, fromMin); m < Math.min(c.e, toMin); m++) { const i = m - fromMin; if (st[i] === REST) st[i] = ONCALL; } });
    // approved compensatory-rest plans protect planned future minutes
    ct.restPlans.filter((p) => p.crewId === crew.id && p.status === 'APPROVED').forEach((p) => {
      for (let m = Math.max(CT.isoToMin(p.start), fromMin, now); m < Math.min(CT.isoToMin(p.end), toMin); m++) { const i = m - fromMin; if (fl[i] & F_PLANNED) st[i] = REST; }
    });
    if (opts.extraRest) opts.extraRest.forEach(([s, e]) => { for (let m = Math.max(s, fromMin, now); m < Math.min(e, toMin); m++) { const i = m - fromMin; if (fl[i] & F_PLANNED) st[i] = REST; } });
    // suspensions and approved overriding-operational exceptions mark minutes for annotation
    ct.suspensions.filter((x) => (x.crewIds || []).includes(crew.id)).forEach((x) => { for (let m = Math.max(CT.isoToMin(x.start), fromMin); m < Math.min(x.end ? CT.isoToMin(x.end) : now, toMin); m++) fl[m - fromMin] |= F_SUSP; });
    ct.exceptions.filter((x) => x.type === 'OVERRIDING_OPERATIONAL' && x.status === 'APPROVED' && (x.crewIds || []).includes(crew.id)).forEach((x) => { for (let m = Math.max(CT.isoToMin(x.start), fromMin); m < Math.min(CT.isoToMin(x.end), toMin); m++) fl[m - fromMin] |= F_OPEX; });
    // open sessions beyond the configured limit (§5.4, REG-050)
    sessions.filter((s) => s.end === null && now - s.start > cfg.openSessionLimit).forEach((s) => dq.push({ code: 'DQ_OPEN_SESSION', t: s.start + cfg.openSessionLimit, measured: now - s.start }));
    return { crewId: crew.id, fromMin, toMin, n, st, fl, now, dq };
  };

  /* ------------------------------------------------------------ evaluation (§5.2, §5.3) */
  function prepare(tl, rs) {
    const { n, st, fl } = tl;
    const q = rs.q || 0;
    const exemptOn = rs.drill === 'COUNT_BUT_EXEMPT';
    const work = new Uint8Array(n), unk = new Uint8Array(n), ex = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (st[i] === UNKNOWN) unk[i] = 1;
      else if (st[i] === WORK) { work[i] = 1; if (exemptOn && (fl[i] & (F_DRILL | F_EMERG))) ex[i] = 1; }
    }
    // short breaks below REST_QUALIFY_MIN count as work; qualifying rest runs
    const runs = [];
    for (let i = 0, s = -1; i <= n; i++) {
      const r = i < n && !work[i] && !unk[i];
      if (r && s < 0) s = i;
      if (!r && s >= 0) {
        const len = i - s;
        const boundary = s === 0 || i === n; // runs touching the timeline edge are kept (clipped later)
        if (len < q && !boundary) for (let k = s; k < i; k++) work[k] = 1;
        else runs.push([s, i]);
        s = -1;
      }
    }
    const PW = new Int32Array(n + 1), PU = new Int32Array(n + 1), PX = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) { PW[i + 1] = PW[i] + work[i]; PU[i + 1] = PU[i] + unk[i]; PX[i + 1] = PX[i] + ex[i]; }
    const trans = [0];
    for (let i = 1; i < n; i++) if (work[i] !== work[i - 1] || unk[i] !== unk[i - 1]) trans.push(i);
    trans.push(n);
    return { n, work, unk, ex, PW, PU, PX, runs, trans };
  }
  /** any minute in [a, b) carrying the flag — prefix sums per flag, built once per timeline */
  const flagIn = (tl, a, b, bit) => {
    tl.pf = tl.pf || {};
    let P = tl.pf[bit];
    if (!P) { P = tl.pf[bit] = new Int32Array(tl.n + 1); for (let i = 0; i < tl.n; i++) P[i + 1] = P[i] + (tl.fl[i] & bit ? 1 : 0); }
    const lo = Math.max(0, a), hi = Math.min(tl.n, b);
    return hi > lo && P[hi] - P[lo] > 0;
  };

  /** collapse consecutive breaching breakpoints into episodes */
  function episodes(points, lowerIsWorse = true) {
    const out = [];
    let cur = null;
    for (const p of points) {
      if (p.breach) {
        if (!cur) { cur = { ...p, t1: p.t, t2: p.t }; out.push(cur); }
        else {
          cur.t2 = p.t;
          if (lowerIsWorse ? p.measured < cur.measured : p.measured > cur.measured) Object.assign(cur, { measured: p.measured, t: p.t, exempt: p.exempt, thr: p.thr });
        }
      } else if (cur) { cur.tEnd = p.t; cur = null; } // breach lasts until the next compliant breakpoint
    }
    return out;
  }

  /**
   * Evaluate one rule set over a timeline.
   * ctx: { evalFrom, evalTo (timeline indices of window ends), now (UTC min), para9Windows: [[s,e]], exceptions }
   * returns { episodes, dq, minMargin, splitDays }
   */
  CT.evalRuleSet = (tl, rs, ctx) => {
    const pp = prepare(tl, rs);
    const { n, PW, PU, PX, runs, trans } = pp;
    const lo = Math.max(1, ctx.evalFrom), hi = Math.min(n, ctx.evalTo);
    const nowIdx = ctx.now - tl.fromMin;
    const horizonIdx = nowIdx + (ctx.horizon ?? 0);
    const p9 = ctx.para9Windows || [];
    const inP9 = (t) => p9.some(([s, e]) => t > s - tl.fromMin && t - 1 < e - tl.fromMin);
    const eps = [], dq = [];
    let minMargin = Infinity;
    const bps = (W, edges = true) => {
      const set = new Set([lo, hi]);
      for (const tau of trans) { if (tau >= lo && tau <= hi) set.add(tau); if (tau + W >= lo && tau + W <= hi) set.add(tau + W); }
      for (const t of ctx.configEdges || []) { if (t >= lo && t <= hi) set.add(t); if (t - 1 >= lo && t - 1 <= hi) set.add(t - 1); }
      return [...set].sort((a, b) => a - b);
    };
    const meta = (code, W, thr, t) => ({ rs: rs.id, code, W, thr, predicted: t > nowIdx, susp: flagIn(tl, t - W, t, F_SUSP), opex: flagIn(tl, t - W, t, F_OPEX) });

    // threshold rules (rest minimum / work maximum)
    for (const r of rs.rules) {
      const points = [];
      for (const t of bps(r.W)) {
        const a = t - r.W;
        if (a < 0) continue;
        const work = PW[t] - PW[a], unk = PU[t] - PU[a], exm = PX[t] - PX[a];
        const decisionWork = work - exm;
        let thr = ctx.thrAt ? (ctx.thrAt(rs.id, r.code, t + tl.fromMin) ?? r.thr) : r.thr;
        if (rs.para9 && r.code === 'REST_MIN_7D' && inP9(t)) thr = 4200;
        if (r.kind === 'rest') {
          const rest = r.W - work - unk;               // measured rest (exempt work shown as work)
          const decisionRest = r.W - decisionWork - unk; // exempt minutes do not reduce rest for the decision
          const knownBreach = decisionRest + unk < thr;
          const breach = decisionRest < thr && knownBreach;
          if (!breach && decisionRest < thr && unk > 0) dq.push({ code: 'DQ_UNKNOWN', rule: r.code, t: t + tl.fromMin, unk });
          if (unk === 0 && t >= nowIdx && t <= horizonIdx) minMargin = Math.min(minMargin, decisionRest - thr);
          points.push({ t, breach, measured: rest, exempt: exm, ...meta(r.code, r.W, thr, t) });
        } else {
          const breach = decisionWork > thr;
          if (!breach && decisionWork + unk > thr) dq.push({ code: 'DQ_UNKNOWN', rule: r.code, t: t + tl.fromMin, unk });
          if (unk === 0 && t >= nowIdx && t <= horizonIdx) minMargin = Math.min(minMargin, thr - decisionWork);
          points.push({ t, breach, measured: decisionWork, exempt: exm, ...meta(r.code, r.W, thr, t) });
        }
      }
      eps.push(...episodes(points, r.kind === 'rest'));
    }

    // split rest: count, longest block (24 h windows at breakpoints) and para 9 days
    const splitDays = new Set();
    if (rs.split) {
      const pts = { count: [], block: [], other: [] };
      // windows aligned to a transition at their start or end (B = {τ, τ + W}); fragments of a rest
      // period cut by an arbitrary window edge are not separate periods
      for (const t of bps(W24, false)) {
        const a = t - W24;
        if (a < 0) continue;
        const unk = PU[t] - PU[a];
        if (unk > 0) continue; // unknown time — covered by DATA_QUALITY on the threshold rules
        // parts: rest inside the window (clipped) — used for the longest-block rule;
        // whole: distinct rest periods lying entirely inside the window — used for the period count, so a
        // period cut by the window edge is not counted as an extra period (REG-005/006)
        const parts = [], whole = [];
        for (const [s, e] of runs) {
          const cs = Math.max(s, a), ce = Math.min(e, t);
          if (ce - cs >= Math.max(1, rs.q || 0)) { parts.push(ce - cs); if (s >= a && e <= t) whole.push(e - s); }
        }
        parts.sort((x, y) => y - x); whole.sort((x, y) => y - x);
        const p9 = rs.para9 && inP9(t);
        const maxP = p9 ? 3 : rs.split.max;
        const longest = parts[0] || 0;
        pts.count.push({ t, breach: whole.length > maxP, measured: whole.length, ...meta('REST_SPLIT_COUNT', W24, maxP, t) });
        pts.block.push({ t, breach: longest < rs.split.block, measured: longest, ...meta('REST_BLOCK_MIN', W24, rs.split.block, t) });
        if (p9 && whole.length === 3) {
          pts.other.push({ t, breach: whole.slice(1).some((x) => x < 60), measured: Math.min(...whole.slice(1)), ...meta('EXC_SPLIT_MIN_OTHER', W24, 60, t) });
          splitDays.add(CT.localDateOf(a + tl.fromMin));
        }
      }
      eps.push(...episodes(pts.count, false), ...episodes(pts.block), ...episodes(pts.other));
      // gap between consecutive qualifying rest periods (REST_GAP_MAX)
      const gapMax = rs.split.gap;
      for (let k = 0; k <= runs.length; k++) {
        const gs = k === 0 ? 0 : runs[k - 1][1];
        const ge = k < runs.length ? runs[k][0] : n;
        if (k === 0 && gs === 0 && runs.length && runs[0][0] === 0) continue;
        const len = ge - gs;
        if (len <= gapMax) continue;
        const tb = Math.max(gs + gapMax + 1, lo);
        if (tb > hi || tb > ge) continue;
        const unk = PU[Math.min(ge, n)] - PU[gs];
        if (unk > 0 || gs === 0) { if (gs !== 0) dq.push({ code: 'DQ_UNKNOWN', rule: 'REST_GAP_MAX', t: tb + tl.fromMin, unk }); continue; }
        eps.push({ t: tb, t1: tb, t2: Math.min(ge, hi), breach: true, measured: len, ...meta('REST_GAP_MAX', len, gapMax, tb) });
      }
      // para 9: split-rest days per rolling 7 days (EXC_MAX_DAYS_PER_7D)
      if (rs.para9 && splitDays.size > 2) {
        const days = [...splitDays].sort();
        for (let i = 2; i < days.length; i++) {
          if (D.diff(days[i - 2], days[i]) < 7) {
            const t = CT.dayEnd(days[i]) - tl.fromMin;
            eps.push({ t, t1: t, t2: t, breach: true, measured: 3, ...meta('EXC_MAX_DAYS_PER_7D', W7D, 2, t) });
          }
        }
      }
    }
    return { episodes: eps, dq, minMargin, splitDays };
  };

  /** para 9 exception records: consecutive-week and spacing checks (REG-042, REG-043) */
  CT.para9Checks = (crewId, tl) => {
    const list = CT.data().exceptions.filter((x) => x.type === 'STCW_FLAG_EXCEPTION' && x.status === 'APPROVED' && (x.crewIds || []).includes(crewId))
      .map((x) => ({ id: x.id, s: CT.isoToMin(x.start), e: CT.isoToMin(x.end) })).sort((a, b) => a.s - b.s);
    const eps = [];
    list.forEach((x, i) => {
      if (x.e - x.s > 2 * W7D) { const t = x.s + 2 * W7D + 1 - tl.fromMin; eps.push({ t, t1: t, t2: t, breach: true, measured: x.e - x.s, rs: 'STCW_REST', code: 'EXC_MAX_CONSEC_WEEKS', W: 0, thr: 2 * W7D, predicted: t > tl.now - tl.fromMin }); }
      if (i > 0) {
        const prev = list[i - 1];
        if (x.s - prev.e < 2 * (prev.e - prev.s)) { const t = x.s - tl.fromMin; eps.push({ t, t1: t, t2: t, breach: true, measured: x.s - prev.e, rs: 'STCW_REST', code: 'EXC_SPACING_FACTOR', W: 0, thr: 2 * (prev.e - prev.s), predicted: t > tl.now - tl.fromMin }); }
      }
    });
    return { windows: list.map((x) => [x.s, x.e]), eps };
  };

  /** status of one rule set from its evaluation (§8) */
  CT.statusFrom = (ev, tl, cfg, assessFromIdx) => {
    const nowIdx = tl.now - tl.fromMin;
    const horizonIdx = nowIdx + cfg.horizon;
    const actual = ev.episodes.filter((e) => e.t1 <= nowIdx && e.t2 >= assessFromIdx);
    const predicted = ev.episodes.filter((e) => e.t1 > nowIdx && e.t1 <= horizonIdx).sort((a, b) => a.t1 - b.t1);
    const dqRecent = [...ev.dq.filter((d) => d.t - tl.fromMin >= assessFromIdx && d.t - tl.fromMin <= horizonIdx), ...tl.dq];
    if (tl.st.subarray(Math.max(0, assessFromIdx), Math.min(tl.n, nowIdx)).includes(UNKNOWN)) dqRecent.push({ code: 'DQ_UNKNOWN', t: tl.now, unk: 1 });
    if (actual.length) return { status: 'ACTUAL_NC', actual, predicted, dq: dqRecent };
    if (predicted.length) {
      const lead = predicted[0].t1 - nowIdx;
      return { status: lead <= cfg.imminentLead ? 'IMMINENT_NC' : 'POTENTIAL_NC', actual, predicted, dq: dqRecent, earliest: predicted[0].t1 + tl.fromMin };
    }
    if (dqRecent.length) return { status: 'DATA_QUALITY', actual, predicted, dq: dqRecent };
    if (ev.minMargin < cfg.attentionMargin) return { status: 'ATTENTION', actual, predicted, dq: dqRecent, margin: ev.minMargin };
    return { status: 'COMPLIANT', actual, predicted, dq: dqRecent, margin: ev.minMargin };
  };

  /* ------------------------------------------------------------ assessment of a crew member */
  const cache = new Map();
  let cacheKeyVer = -1;
  /**
   * Assess a crew member for ship's dates [fromDate, toDate].
   * opts: { overrides, extraRest: [[s,e]], now }
   * returns { tl, ruleSets: [{ rs, applicable, reason, ev, st }], fromIdx, toIdx }
   */
  CT.assess = (crew, fromDate, toDate, opts = {}) => {
    // Select the profile configuration in force at the end of the requested day.
    const cfg = CT.configAt(CT.dayEnd(toDate) - 1);
    const now = opts.now ?? CT.nowMin();
    const bucket = Math.floor(now / 5);
    const key = `${crew.id}|${fromDate}|${toDate}|${bucket}`;
    const cacheable = !opts.overrides && !opts.extraRest && !opts.extraWork && !opts.researchUS && opts.now === undefined;
    if (cacheable) {
      if (cacheKeyVer !== store.version) { cache.clear(); cacheKeyVer = store.version; }
      if (cache.has(key)) return cache.get(key);
    }
    const evalFrom = CT.dayStart(fromDate);
    const dayEndTo = CT.dayEnd(toDate);
    const evalTo = dayEndTo < now ? dayEndTo : Math.max(dayEndTo, now + cfg.horizon);
    const fromMin = evalFrom - 15 * W24; // history for 7-day windows, gaps and para 9 weeks
    const tl = CT.timeline(crew, fromMin, evalTo + 1, { now, overrides: opts.overrides, extraRest: opts.extraRest, extraWork: opts.extraWork });
    const p9 = CT.para9Checks(crew.id, tl);
    const incompleteConfigHistory = CT.data().configHistory.some((h) => !h.effective || !h.before || !h.after || !Number.isFinite(CT.effectiveMin(h.effective)));
    const out = { tl, ruleSets: [], fromIdx: evalFrom - fromMin, toIdx: evalTo - fromMin, now, incompleteConfigHistory };
    const markIncompleteHistory = () => {
      if (!incompleteConfigHistory) return;
      for (const r of out.ruleSets.filter((x) => x.applicable && x.st.status !== 'REGULATORY_VALIDATION_PENDING')) {
        const d = { code: 'DQ_UNKNOWN', t: evalFrom + 1, unk: 1 };
        r.st.dq = [...(r.st.dq || []), d];
        if (['COMPLIANT', 'ATTENTION'].includes(r.st.status)) r.st.status = 'DATA_QUALITY';
      }
    };
    const thrAt = CT.thresholdResolver(fromMin, evalTo);
    const configEdges = CT.data().configHistory.filter((h) => h.effective).map((h) => CT.effectiveMin(h.effective) - fromMin).filter(Number.isFinite);
    const dutyEdges = (crew.roleHistory || []).flatMap((r) => [r.from, r.to ? D.add(r.to, 1) : null]).filter(Boolean).map((date) => CT.dayStart(date) - fromMin);
    const overrideEdges = Object.values(crew.applicability || {}).flatMap((o) => [o.from, o.to ? D.add(o.to, 1) : null]).filter(Boolean).map((date) => CT.dayStart(date) - fromMin);
    const startIdx = evalFrom - fromMin, endIdx = evalTo - fromMin;
    const boundaries = [...new Set([startIdx, endIdx + 1, ...configEdges, ...dutyEdges, ...overrideEdges].filter((x) => Number.isFinite(x) && x >= startIdx && x <= endIdx + 1))].sort((a, b) => a - b);
    if (boundaries.length > 2) {
      const groups = new Map();
      for (let i = 0; i < boundaries.length - 1; i++) {
        const lo = boundaries[i], hi = boundaries[i + 1] - 1;
        if (hi < lo) continue;
        const segmentCfg = CT.configAt(fromMin + lo), date = CT.localDateOf(fromMin + lo);
        for (const rs of CT.ruleSets(segmentCfg)) {
          const ap = CT.applicability(rs, crew, date);
          let g = groups.get(rs.id);
          if (!g) { g = { rs, applicable: false, reason: ap.reason || '', ev: { episodes: [], dq: [], minMargin: Infinity }, intervals: [], unknownIntervals: [], splitDays: new Set(), pending: false }; groups.set(rs.id, g); }
          if (ap.unknown) { g.applicable = true; g.intervals.push([lo, hi + 1]); g.unknownIntervals.push([lo, hi + 1]); g.ev.dq.push({ code: 'DQ_UNKNOWN', t: fromMin + lo + 1, unk: 1 }); continue; }
          if (!ap.ok) continue;
          g.applicable = true; g.intervals.push([lo, hi + 1]);
          if (rs.id === 'US_TANKER_WORK' && !opts.researchUS) { g.pending = true; g.reason = 'USA-waters applicability and rolling-window transition require regulatory validation.'; continue; }
          const ev = CT.evalRuleSet(tl, rs, { evalFrom: lo, evalTo: hi, now, horizon: segmentCfg.horizon, para9Windows: rs.para9 ? p9.windows : [], thrAt, configEdges });
          for (const e of ev.episodes) { if (e.tEnd === undefined && e.t2 >= hi) e.tEnd = hi + 1; }
          g.ev.episodes.push(...ev.episodes.filter((e) => e.code !== 'EXC_MAX_DAYS_PER_7D')); ev.splitDays.forEach((d) => g.splitDays.add(d)); g.ev.dq.push(...ev.dq); g.ev.minMargin = Math.min(g.ev.minMargin, ev.minMargin);
          if (rs.id === 'STCW_REST' && rs.para9) g.ev.episodes.push(...p9.eps.filter((e) => e.t >= lo && e.t <= hi));
        }
      }
      const assessFrom = dayEndTo < now ? startIdx : Math.max(startIdx, now - fromMin - W7D);
      for (const g of groups.values()) {
        if (!g.applicable) { out.ruleSets.push({ rs: g.rs, applicable: false, reason: g.reason, ev: null, st: { status: 'NOT_APPLICABLE' }, intervals: [] }); continue; }
        const merged = [];
        for (const e of g.ev.episodes.sort((a, b) => a.code.localeCompare(b.code) || a.t1 - b.t1)) {
          const previous = merged.at(-1);
          if (previous && previous.code === e.code && previous.tEnd !== undefined && e.t1 === previous.tEnd && previous.thr === e.thr && previous.predicted === e.predicted) {
            previous.t2 = Math.max(previous.t2, e.t2);
            previous.tEnd = e.tEnd;
            const lowerIsWorse = e.code.startsWith('REST_MIN') || e.code === 'REST_BLOCK_MIN';
            if (lowerIsWorse ? e.measured < previous.measured : e.measured > previous.measured) { previous.measured = e.measured; previous.t = e.t; }
          } else merged.push(e);
        }
        g.ev.episodes = merged;
        const splitDays = [...g.splitDays].sort();
        for (let i = 2; i < splitDays.length; i++) if (D.diff(splitDays[i - 2], splitDays[i]) < 7) {
          const t = CT.dayEnd(splitDays[i]) - fromMin;
          if (t >= startIdx && t <= endIdx) g.ev.episodes.push({ rs: g.rs.id, code: 'EXC_MAX_DAYS_PER_7D', W: W7D, thr: 2, measured: 3, t, t1: t, t2: t, breach: true, predicted: t > now - fromMin });
        }
        const st = g.pending ? { status: 'REGULATORY_VALIDATION_PENDING', actual: [], predicted: [], dq: [] } : CT.statusFrom(g.ev, tl, cfg, assessFrom);
        out.ruleSets.push({ rs: g.rs, applicable: true, reason: g.reason, ev: g.ev, st, intervals: g.intervals, unknownIntervals: g.unknownIntervals });
      }
      markIncompleteHistory();
      if (cacheable) cache.set(key, out);
      return out;
    }
    for (const rs of CT.ruleSets(cfg)) {
      const ap = CT.applicability(rs, crew, toDate);
      if (ap.unknown) {
        const dq = [{ code: 'DQ_UNKNOWN', t: evalFrom + 1, unk: 1 }];
        out.ruleSets.push({ rs, applicable: true, reason: ap.reason, ev: { episodes: [], dq, minMargin: Infinity }, st: { status: 'DATA_QUALITY', actual: [], predicted: [], dq }, unknownIntervals: [[startIdx, endIdx + 1]] });
        continue;
      }
      if (!ap.ok) { out.ruleSets.push({ rs, applicable: false, reason: ap.reason, ev: null, st: { status: 'NOT_APPLICABLE' } }); continue; }
      if (rs.id === 'US_TANKER_WORK' && !opts.researchUS) {
        const reason = 'USA-waters applicability and rolling-window transition require regulatory validation.';
        out.ruleSets.push({ rs, applicable: true, reason, ev: { episodes: [], dq: [], minMargin: Infinity }, st: { status: 'REGULATORY_VALIDATION_PENDING', actual: [], predicted: [], dq: [] } });
        continue;
      }
      const ev = CT.evalRuleSet(tl, rs, { evalFrom: evalFrom - fromMin, evalTo: evalTo - fromMin, now, horizon: cfg.horizon, para9Windows: rs.para9 ? p9.windows : [], thrAt, configEdges });
      if (rs.id === 'STCW_REST' && rs.para9) ev.episodes.push(...p9.eps.filter((e) => e.t >= evalFrom - fromMin && e.t <= evalTo - fromMin));
      const assessFrom = dayEndTo < now ? evalFrom - fromMin : Math.max(evalFrom - fromMin, now - fromMin - W7D);
      out.ruleSets.push({ rs, applicable: true, reason: '', ev, st: CT.statusFrom(ev, tl, cfg, assessFrom) });
    }
    markIncompleteHistory();
    if (cacheable) cache.set(key, out);
    return out;
  };

  /**
   * Rule versions by effective date (SRC-053, REG-025): windows ending before a change's effective date use the
   * configuration that applied then. Returns null when no change falls inside the evaluated period.
   */
  CT.configAt = (utcMin) => {
    const hist = CT.data().configHistory.map((h, i) => ({ h, i })).filter((x) => x.h.effective && x.h.before && x.h.after);
    if (!hist.length) return CT.config();
    const c = NV.clone(hist[0].h.before);
    const applyChanges = (target, before, after) => {
      for (const k of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
        const a = before?.[k], b = after?.[k];
        if (JSON.stringify(a) === JSON.stringify(b)) continue;
        if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
          if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) target[k] = {};
          applyChanges(target[k], a, b);
        } else if (b === undefined) delete target[k];
        else target[k] = NV.clone(b);
      }
    };
    hist.sort((a, b) => CT.effectiveMin(a.h.effective) - CT.effectiveMin(b.h.effective) || a.i - b.i);
    for (const { h } of hist) { if (CT.effectiveMin(h.effective) <= utcMin) applyChanges(c, h.before, h.after); }
    return c;
  };
  CT.effectiveMin = (eff) => (/^\d{4}-\d{2}-\d{2}$/.test(eff) ? CT.dayStart(eff) : CT.isoToMin(eff));
  CT.thresholdResolver = (fromMin, toMin) => {
    const hist = CT.data().configHistory.filter((h) => h.effective && CT.effectiveMin(h.effective) > fromMin);
    if (!hist.length) return null;
    const memo = new Map();
    return (rsId, code, utcMin) => {
      const c = CT.configAt(utcMin);
      if (!memo.has(c)) memo.set(c, CT.ruleSets(c));
      const rs = memo.get(c).find((x) => x.id === rsId);
      return rs?.rules.find((r) => r.code === code)?.thr ?? null;
    };
  };

  /** preview the compliance impact of proposed extra work (manual entry, UI-011) */
  CT.previewWork = (crew, startIso, endIso) => {
    const s = CT.isoToMin(startIso), e = CT.isoToMin(endIso);
    const from = CT.localDateOf(s), to = CT.localDateOf(Math.max(s, e - 1));
    const key = (a) => a.ruleSets.filter((r) => r.applicable).flatMap((r) => r.ev.episodes.filter((x) => x.t1 + a.tl.fromMin < e + 10080 && (x.tEnd ?? x.t2) + a.tl.fromMin > s).map((x) => r.rs.id + "|" + x.code));
    const base = CT.assess(crew, from, D.add(to, 1)), withW = CT.assess(crew, from, D.add(to, 1), { extraWork: [[s, e]] });
    const before = new Set(key(base));
    const added = withW.ruleSets.filter((r) => r.applicable).flatMap((r) => r.ev.episodes.filter((x) => !before.has(r.rs.id + "|" + x.code) && x.t1 + withW.tl.fromMin < e + 10080 && (x.tEnd ?? x.t2) + withW.tl.fromMin > s).map((x) => CT.episodeText(r.rs, x)));
    return { added: [...new Set(added)], minutes: e - s };
  };

  /** check a proposed compensatory-rest plan: does it remove every predicted breach in the horizon? (REG-018/019) */
  CT.checkRestPlan = (crew, startIso, endIso) => {
    const T = CT.localDateOf(CT.nowMin());
    const base = CT.assess(crew, T, T);
    const withPlan = CT.assess(crew, T, T, { extraRest: [[CT.isoToMin(startIso), CT.isoToMin(endIso)]] });
    const pred = (a) => a.ruleSets.filter((r) => r.applicable).flatMap((r) => r.st.predicted || []);
    const before = pred(base), after = pred(withPlan);
    return { ok: after.length === 0, before: before.length, after: after.length, remaining: after.map((e) => e.code) };
  };

  /**
   * Ship's days between two UTC minutes (SRC-135/136): maximal intervals with one ship's date.
   * A repeated date (eastbound date line) yields two records; an omitted date yields none (REG-052/053).
   */
  CT.shipDays = (fromUtc, toUtc) => {
    const cuts = new Set([fromUtc, toUtc]);
    const changes = CT.clockChanges().map((c) => ({ t: CT.isoToMin(c.utc), before: c.before, after: c.after }));
    let off = CT.offsetAt(fromUtc);
    // local midnights in each constant-offset segment
    const segs = [];
    let s = fromUtc;
    for (const c of changes) { if (c.t <= fromUtc || c.t >= toUtc) continue; segs.push([s, c.t]); s = c.t; cuts.add(c.t); }
    segs.push([s, toUtc]);
    for (const [a, b] of segs) {
      off = CT.offsetAt(a);
      for (let m = Math.ceil((a + off) / W24) * W24 - off; m < b; m += W24) cuts.add(m);
    }
    const pts = [...cuts].sort((x, y) => x - y);
    const days = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (b <= a) continue;
      const date = CT.localDateOf(a);
      const last = days[days.length - 1];
      const ch = changes.find((c) => c.t === a);
      const jumpBack = ch && ch.after - ch.before <= -720;
      if (last && last.date === date && last.end === a && !jumpBack) { last.end = b; last.minutes = b - last.start; if (ch) last.changes.push(ch); continue; }
      days.push({ date, start: a, end: b, minutes: b - a, changes: ch ? [ch] : [], occurrence: days.filter((d) => d.date === date).length + 1 });
    }
    return days;
  };

  /** overall current status per profile and overall (dashboard / compliance matrix) */
  CT.currentStatus = (crew) => {
    const T = D.today();
    const a = CT.assess(crew, D.add(T, -7), T);
    const byProfile = {};
    for (const r of a.ruleSets) (byProfile[r.rs.profile] = byProfile[r.rs.profile] || []).push(r);
    const prof = {};
    for (const [p, list] of Object.entries(byProfile)) prof[p] = list.every((x) => !x.applicable) ? 'NOT_APPLICABLE' : CT.worst(list.filter((x) => x.applicable).map((x) => x.st.status));
    const all = a.ruleSets.filter((x) => x.applicable).map((x) => x.st.status);
    return { assessment: a, profiles: prof, overall: all.length ? CT.worst(all) : 'NOT_APPLICABLE' };
  };

  /* ------------------------------------------------------------ day view adapter for existing screens */
  const CODE_MAP = { REST_MIN_24H: 'R24', REST_MIN_7D: 'R7', REST_SPLIT_COUNT: 'PER', REST_BLOCK_MIN: 'LONG', REST_GAP_MAX: 'INT', WORK_MAX_24H: 'W24', WORK_MAX_7D: 'W7', WORK_MAX_72H: 'O72' };
  CT.shortCode = (rsId, code) => (rsId === 'US_TANKER_WORK' && code === 'WORK_MAX_24H' ? 'O24' : CODE_MAP[code] || 'EXC');
  CT.episodeText = (rs, e) => {
    const f = CT.RULE_TEXT[e.code];
    let t = `${rs.short}: ${f ? f(e) : e.code}`;
    if (e.susp) t += ' — Master’s suspension';
    if (e.opex) t += ' — approved overriding-operational exception';
    if (e.exempt) t += ` (${e.exempt} min drill/emergency exempt)`;
    return t;
  };

  /**
   * Replacement for NV.evaluate: per ship's date results used by the calendar, hours editor, dashboard and reports.
   * { off, work, rest, unknown, rest24, rest7, work24, ncs:[{code,msg,predicted,rs}], dq, excepted:[], young, reduced }
   */
  NV.evaluate = (crew, from, to, overrides = null, opts = {}) => {
    const ov = overrides ? Object.fromEntries(Object.entries(overrides).map(([d, v]) => [d, typeof v === 'string' ? { s: v } : v])) : null;
    const a = CT.assess(crew, from, to, { ...(ov ? { overrides: ov } : {}), ...(opts.now !== undefined ? { now: opts.now } : {}) });
    const { tl } = a;
    const PWraw = new Int32Array(tl.n + 1), PUraw = new Int32Array(tl.n + 1);
    for (let i = 0; i < tl.n; i++) { PWraw[i + 1] = PWraw[i] + (tl.st[i] === WORK ? 1 : 0); PUraw[i + 1] = PUraw[i] + (tl.st[i] === UNKNOWN ? 1 : 0); }
    const out = {};
    for (const date of D.range(from, to)) {
      if (!store.onboard(crew, date)) { out[date] = { off: true, ncs: [], excepted: [] }; continue; }
      const ds = CT.dayStart(date) - tl.fromMin, de = CT.dayEnd(date) - tl.fromMin;
      const len = de - ds;
      const w = PWraw[de] - PWraw[ds], u = PUraw[de] - PUraw[ds];
      let minRest = Infinity, maxWork = 0;
      for (let t = ds + 1; t <= de; t++) {
        const a24 = t - W24; if (a24 < 0) continue;
        const ww = PWraw[t] - PWraw[a24], uu = PUraw[t] - PUraw[a24];
        minRest = Math.min(minRest, W24 - ww - uu); maxWork = Math.max(maxWork, ww);
      }
      const a7 = Math.max(0, de - W7D);
      const rest7 = W7D - (PWraw[de] - PWraw[a7]) - (PUraw[de] - PUraw[a7]);
      const ncs = [];
      let dq = u > 0 || a.incompleteConfigHistory, regulatoryPending = false;
      for (const r of a.ruleSets) {
        if (!r.applicable) continue;
        if (r.intervals && !r.intervals.some(([start, end]) => start <= de && end > ds + 1)) continue;
        if (r.unknownIntervals?.some(([start, end]) => start < de && end > ds)) dq = true;
        if (r.st.status === 'REGULATORY_VALIDATION_PENDING') { dq = true; regulatoryPending = true; }
        for (const e of r.ev.episodes) {
          if ((e.tEnd ?? e.t2 + 1) <= ds + 1 || e.t1 > de) continue;
          const code = CT.shortCode(r.rs.id, e.code);
          if (ncs.some((x) => x.code === code && x.rs === r.rs.id)) continue;
          ncs.push({ code, msg: CT.episodeText(r.rs, e), predicted: e.predicted, rs: r.rs.id, rule: e.code });
        }
        if (r.ev.dq.some((d) => d.t - tl.fromMin > ds && d.t - tl.fromMin <= de)) dq = true;
      }
      if (tl.dq.some((d) => d.t - tl.fromMin > ds && d.t - tl.fromMin <= de)) dq = true;
      // MLC young seafarers (under 18)
      const age = NV.ageOn(crew, date);
      const young = age !== null && age < 18;
      if (young) {
        if (w > 480) ncs.push({ code: 'Y8', msg: `MLC: young seafarer worked ${CT.fmtDur(w)} in a day (max 8 hrs)`, rs: 'MLC_YOUNG' });
        const w7 = PWraw[de] - PWraw[a7];
        if (w7 > 2400) ncs.push({ code: 'Y40', msg: `MLC: young seafarer worked ${CT.fmtDur(w7)} in 7 days (max 40 hrs)`, rs: 'MLC_YOUNG' });
        if (PWraw[Math.min(de, ds + 300)] - PWraw[ds] > 0) ncs.push({ code: 'YN', msg: 'MLC: young seafarer night work between 00:00 and 05:00', rs: 'MLC_YOUNG' });
      }
      out[date] = {
        off: false, work: w / 60, rest: (len - w - u) / 60, unknown: u / 60, dayLength: len / 60,
        rest24: (minRest === Infinity ? 24 : minRest / 60), work24: maxWork / 60, rest7: rest7 / 60,
        ncs, dq, regulatoryPending, excepted: [], young, reduced: false, exception: (ov && ov[date]?.x) || store.day(crew.id, date)?.x || '',
      };
    }
    return out;
  };
  NV.evaluateMonth = (crew, y, m, ov) => NV.evaluate(crew, D.monthStart(y, m), D.monthEnd(y, m), ov);

  /* ------------------------------------------------------------ regime labels for existing screens */
  NV.selectedRegimes = () => {
    const P = CT.config().profiles;
    return ['STCW', 'MLC', 'US', 'CUSTOM'].filter((k) => P[k]?.enabled);
  };
  NV.regimeLabel = (short = false) => {
    const P = CT.config().profiles;
    const names = [];
    if (P.STCW.enabled) names.push(short ? 'STCW' : 'STCW (as amended)');
    if (P.MLC.enabled) names.push(short ? `MLC ${P.MLC.formulation === 'WORK_MAX' ? 'work' : 'rest'}` : `ILO MLC (${P.MLC.formulation === 'WORK_MAX' ? 'maximum work' : 'minimum rest'})`);
    if (P.US.enabled) names.push(short ? 'US' : 'US profile');
    if (P.CUSTOM?.enabled) names.push(short ? 'Custom' : 'Customised');
    return names.join(' + ') || 'No profile selected';
  };
  NV.rules = () => {
    const sets = CT.ruleSets();
    const thr = (code) => sets.flatMap((s) => s.rules.filter((r) => r.code === code).map((r) => r.thr));
    const rest24 = thr('REST_MIN_24H'), rest7 = thr('REST_MIN_7D'), work24 = thr('WORK_MAX_24H'), work7 = thr('WORK_MAX_7D');
    return {
      minRest24: rest24.length ? Math.max(...rest24) / 60 : 0, minRest7d: rest7.length ? Math.max(...rest7) / 60 : 0,
      maxWork24: work24.length ? Math.min(...work24) / 60 : 0, maxWork7d: work7.length ? Math.min(...work7) / 60 : 0,
      maxPeriods: sets.some((s) => s.split) ? 2 : 0, minLong: sets.some((s) => s.split) ? 6 : 0, maxInterval: sets.some((s) => s.split) ? 14 : 0,
      manila: !!CT.config().profiles.STCW.para9.adopted && CT.config().profiles.STCW.enabled, opa: sets.some((s) => s.id === 'US_TANKER_WORK'), reduced: false,
    };
  };
  // profile descriptions used by the dashboard card
  Object.assign(NV.REGIMES, {
    STCW: { name: 'STCW (as amended)', short: 'STCW', rule: 'At least 10 hrs rest in any 24 hrs and 77 hrs in any 7 days, in no more than 2 periods (one of at least 6 hrs), interval between rest periods not more than 14 hrs. Applies to watchkeepers and designated-duty personnel.' },
    MLC: { name: 'ILO MLC 2006', short: 'MLC', rule: 'Flag formulation: minimum rest (10 hrs in 24, 77 in 7 days) or maximum work (14 hrs in 24, 72 in 7 days). Applies to all seafarers.' },
    US: { name: 'US profile', short: 'US', rule: 'US tanker work-hour limit (46 USC 8104 / 46 CFR 15.710: 15 hrs in 24, 36 hrs in 72, drills and emergencies exempt) and US STCW rest rule (46 CFR 15.1111), each within its own legal scope.' },
    CUSTOM: { name: 'Customised', short: 'Custom', rule: 'User-defined work and rest limits, subject to statutory minimum safeguards.' },
  });
  NV.NC_TEXT.EXC = 'STCW para 9 exception limit exceeded';
  NV.NC_SHORT.EXC = 'Para 9';
})();
