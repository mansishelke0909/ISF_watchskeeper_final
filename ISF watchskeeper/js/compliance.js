/* Navium — hours of rest/work compliance engine & overtime calculator
 *
 * Time is modelled as half-hour slots. For every day being assessed we
 * examine each rolling window that ENDS inside that day:
 *   • every 24h window (48 positions) → total rest / total work
 *   • every 7-day window              → total rest / total work
 *   • 24h windows that end at a rest↔work change → how the
 *     rest is split (max periods, one long period)
 *   • every continuous work stretch ending that day → interval between rests
 */
(function () {
  'use strict';
  const { D, S } = NV;

  const REGIMES = (NV.REGIMES = {
    stcw2010: {
      name: 'IMO STCW 2010', short: 'STCW 2010',
      intro: 'The 2010 STCW Manila amendments entered into force from the 1st January 2012.',
      scope: 'STCW 2010 applies to all persons who are assigned duty as officer in charge of a watch or as a rating forming part of a watch (watchkeepers) and those whose duties involve designated safety, prevention of pollution and security duties.',
      rule: 'The minimum of 10 hours rest in any 24 hour period may be divided into no more than 2 periods, one of which shall be at least 6 hours in length, and the interval between consecutive periods of rest shall not exceed 14 hours.',
      p: { minRest24: 10, minRest7d: 77, maxPeriods: 2, minLong: 6, maxInterval: 14, maxWork24: 0, maxWork7d: 0 },
      manila: true, opa: false,
    },
    stcw95: {
      name: 'IMO STCW 95', short: 'STCW 95',
      intro: 'The original STCW 95 Code, Section A-VIII/1 (superseded by STCW 2010 but still selectable for legacy flag requirements).',
      scope: 'Applies to all officers in charge of a watch and ratings forming part of a watch.',
      rule: 'A minimum of 10 hours of rest in any 24 hour period, which may be divided into no more than 2 periods, one of which shall be at least 6 hours. A minimum of 70 hours rest in any 7 day period.',
      p: { minRest24: 10, minRest7d: 70, maxPeriods: 2, minLong: 6, maxInterval: 0, maxWork24: 0, maxWork7d: 0 },
      manila: false, opa: false, reduced: true,
    },
    iloFlex: {
      name: 'ILO Rest (flexible) (MLC)', short: 'ILO Rest flex',
      intro: 'Maritime Labour Convention 2006, Regulation 2.3 — limits on both hours of work and hours of rest.',
      scope: 'Applies to all seafarers. Both the hours of rest limits and the maximum hours of work limits are checked.',
      rule: 'Minimum 10 hours rest in any 24 hours and 77 hours in any 7 days, in no more than 2 periods (one at least 6 hours, interval max 14 hours). Additionally, work shall not exceed 14 hours in any 24 hours or 72 hours in any 7 days.',
      p: { minRest24: 10, minRest7d: 77, maxPeriods: 2, minLong: 6, maxInterval: 14, maxWork24: 14, maxWork7d: 72 },
      manila: false, opa: false,
    },
    iloRest: {
      name: 'ILO Rest (MLC)', short: 'ILO Rest',
      intro: 'Maritime Labour Convention 2006, Standard A2.3 paragraph 5(b) — minimum hours of rest.',
      scope: 'Applies to all seafarers.',
      rule: 'Minimum hours of rest shall not be less than 10 hours in any 24 hour period and 77 hours in any 7 day period. Hours of rest may be divided into no more than 2 periods, one of which shall be at least 6 hours in length, and the interval between consecutive periods of rest shall not exceed 14 hours.',
      p: { minRest24: 10, minRest7d: 77, maxPeriods: 2, minLong: 6, maxInterval: 14, maxWork24: 0, maxWork7d: 0 },
      manila: false, opa: false,
    },
    iloWork: {
      name: 'ILO Work (MLC)', short: 'ILO Work',
      intro: 'Maritime Labour Convention 2006, Standard A2.3 paragraph 5(a) — maximum hours of work.',
      scope: 'Applies to all seafarers where the flag State has opted for maximum hours of work.',
      rule: 'Maximum hours of work shall not exceed 14 hours in any 24 hour period and 72 hours in any 7 day period.',
      p: { minRest24: 0, minRest7d: 0, maxPeriods: 0, minLong: 0, maxInterval: 0, maxWork24: 14, maxWork7d: 72 },
      manila: false, opa: false,
    },
    opa90: {
      name: 'OPA 90 (US waters)', short: 'OPA 90',
      intro: 'US Oil Pollution Act 1990 (46 USC 8104) work-hour limits for vessels trading to US waters. Normally selected as the second regime together with STCW or MLC.',
      scope: 'Applies to licensed officers and crew while the vessel trades in US waters. Treated as a flag State interpretation.',
      rule: 'No more than 15 hours of work in any 24 hour period and no more than 36 hours of work in any 72 hour period. The 36-hours-in-72 limit can be breached even when ILO/MLC requirements are met.',
      p: { minRest24: 0, minRest7d: 0, maxPeriods: 0, minLong: 0, maxInterval: 0, maxWork24: 0, maxWork7d: 0 },
      manila: false, opa: true, reduced: false, fixed: [['Maximum hours of work in any 24 hour period', '15 hrs'], ['Maximum hours of work in any 72 hour period', '36 hrs']],
    },
    custom: {
      name: 'Customised', short: 'Custom',
      intro: 'A user-defined regime for company or flag State specific requirements.',
      scope: 'Edit the limits below. Set any value to 0 to disable that check. Changes are saved immediately.',
      rule: 'All limits are configurable.',
      p: null, manila: true, opa: false, reduced: true,
    },
  });

  /**
   * Day exceptions. STCW A-VIII/1 para 3 and MLC Standard A2.3 para 14: the rest requirements need
   * not be maintained in an emergency, a drill or other overriding operational conditions — breaches
   * on such days are recorded as "excepted" and not counted. A call-out of a seafarer on call is NOT
   * exempt; MLC requires adequate compensatory rest instead.
   */
  NV.EXCEPTIONS = {
    emergency: { label: 'Emergency', exempt: true, ref: 'STCW A-VIII/1 para 3 · MLC A2.3 para 14' },
    drill: { label: 'Drill / muster', exempt: true, ref: 'STCW A-VIII/1 para 3 · MLC A2.3 para 7' },
    operational: { label: 'Overriding operational conditions', exempt: true, ref: 'STCW A-VIII/1 para 3' },
    callout: { label: 'Call-out (on call)', exempt: false, ref: 'MLC A2.3 para 9 — compensatory rest required' },
  };

  /** Age in whole years on a date (null when no date of birth) */
  NV.ageOn = (crew, date) => {
    if (!crew?.dob || !D.valid(crew.dob)) return null;
    const b = D.parts(crew.dob), t = D.parts(date);
    return t.y - b.y - (t.m < b.m || (t.m === b.m && t.d < b.d) ? 1 : 0);
  };

  NV.PARAM_LABELS = [
    ['minRest24', 'Minimum total rest in any 24 hour period', 'hrs'],
    ['minRest7d', 'Minimum hours rest in each 7 day period', 'hrs'],
    ['maxPeriods', 'Maximum number of rest periods in 24 hours', ''],
    ['minLong', 'Minimum continuous rest in any 24 hour period', 'hrs'],
    ['maxInterval', 'Maximum interval between consecutive rest periods', 'hrs'],
    ['maxWork24', 'Maximum hours of work in any 24 hour period', 'hrs'],
    ['maxWork7d', 'Maximum hours of work in any 7 day period', 'hrs'],
  ];

  /** Parameters of a regime (custom resolved from settings) */
  NV.regimeParams = (key) => (key === 'custom' ? { ...NV.store.data.rules.custom } : { ...REGIMES[key].p });

  /**
   * Selected regimes: the primary regime and an optional second one (e.g. STCW 2010 + ILO Work,
   * or STCW 2010 + OPA 90). Every day is assessed against each selected regime.
   */
  NV.selectedRegimes = () => {
    const r = NV.store.data.rules;
    const keys = [r.active in REGIMES ? r.active : 'stcw2010'];
    if (r.second && r.second in REGIMES && r.second !== keys[0]) keys.push(r.second);
    return keys;
  };
  /** "IMO STCW 2010 + OPA 90 (US waters)" (or short names) */
  NV.regimeLabel = (short = false) => NV.selectedRegimes().map((k) => REGIMES[k][short ? 'short' : 'name']).join(' + ');

  /**
   * Display limits: the strictest value of each limit across the selected regimes (used to
   * highlight figures); the compliance check itself evaluates every regime separately.
   */
  NV.rules = () => {
    const all = NV.selectedRegimes().map(NV.rulesFor);
    if (all.length === 1) return all[0];
    const nz = (k, fn) => { const v = all.map((p) => p[k]).filter((x) => x); return v.length ? fn(...v) : 0; };
    return {
      minRest24: nz('minRest24', Math.max), minRest7d: nz('minRest7d', Math.max), maxPeriods: nz('maxPeriods', Math.min),
      minLong: nz('minLong', Math.max), maxInterval: nz('maxInterval', Math.min), maxWork24: nz('maxWork24', Math.min), maxWork7d: nz('maxWork7d', Math.min),
      minPeriodLen: nz('minPeriodLen', Math.min), manila: all.some((p) => p.manila), opa: all.some((p) => p.opa), reduced: all.some((p) => p.reduced),
    };
  };

  /** Effective rule set of one regime + its enabled modifiers */
  NV.rulesFor = (key) => {
    const r = NV.store.data.rules;
    const reg = REGIMES[key] || REGIMES.stcw2010;
    const p = NV.regimeParams(key in REGIMES ? key : 'stcw2010');
    p.minPeriodLen = 0; // smallest rest period (hrs) that counts towards the split rule
    p.manila = !!(r.manila && reg.manila);
    p.opa = !!reg.opa; // OPA 90: 15 h work in 24 h, 36 h in 72 h
    // STCW A-VIII/1 para 4 (STCW 95): daily rest may be reduced to not less than 6 consecutive
    // hours for no more than 2 days, provided at least 70 hours rest in each 7-day period.
    p.reduced = !!(r.reduced && reg.reduced && p.minRest24);
    if (p.reduced && p.minRest7d) p.minRest7d = Math.min(p.minRest7d, 70);
    if (p.manila) {
      // STCW A-VIII/1 para 9 exceptions: weekly rest may be reduced to 70 hrs and the
      // daily rest may be split into up to 3 periods (one ≥6 hrs, others ≥1 hr)
      if (p.minRest7d) p.minRest7d = Math.min(p.minRest7d, 70);
      if (p.maxPeriods) p.maxPeriods = Math.max(p.maxPeriods, 3);
      p.minPeriodLen = 1;
    }
    return p;
  };

  NV.NC_TEXT = {
    R24: 'Less than {lim} hrs rest in a 24 hr period ({val} hrs)',
    R7: 'Less than {lim} hrs rest in a 7 day period ({val} hrs)',
    PER: 'Minimum rest not achieved within {lim} rest periods',
    LONG: 'No single rest period of at least {lim} hrs in a 24 hr period',
    INT: 'Interval between rest periods exceeds {lim} hrs ({val} hrs)',
    W24: 'More than {lim} hrs work in a 24 hr period ({val} hrs)',
    W7: 'More than {lim} hrs work in a 7 day period ({val} hrs)',
    O24: 'OPA 90: more than 15 hrs work in a 24 hr period ({val} hrs)',
    O72: 'OPA 90: more than 36 hrs work in a 72 hr period ({val} hrs)',
    RED: 'Reduced rest (min 6 consecutive hrs) used for more than 2 consecutive days',
    Y8: 'Young seafarer (under 18): more than 8 hrs work in a day ({val} hrs)',
    Y40: 'Young seafarer (under 18): more than 40 hrs work in 7 days ({val} hrs)',
    YN: 'Young seafarer (under 18): night work between 00:00 and 05:00',
  };
  NV.NC_SHORT = { R24: 'Rest 24h', R7: 'Rest 7d', PER: 'Split rest', LONG: '6h period', INT: 'Interval', W24: 'Work 24h', W7: 'Work 7d', O24: 'OPA 24h', O72: 'OPA 72h', RED: 'Reduced >2d', Y8: 'Young 8h', Y40: 'Young 40h', YN: 'Young night' };
  const ncText = (code, lim, val) => NV.NC_TEXT[code].replace('{lim}', NV.hrs(lim)).replace('{val}', NV.hrs(val));

  /* ---------- cached evaluation ---------- */
  const cache = new Map();
  let cacheVer = -1;

  /**
   * Evaluate a crew member for every day in [from, to].
   * overrides: { 'YYYY-MM-DD': slots | {s, x} } – unsaved edits to include (bypasses cache)
   * returns { [date]: { off, work, rest, rest24, rest7, work24, ncs:[{code,msg}] } }
   */
  NV.evaluate = (crew, from, to, overrides = null) => {
    const key = crew.id + '|' + from + '|' + to + '|' + JSON.stringify(NV.store.data.rules);
    if (!overrides) {
      if (cacheVer !== NV.store.version) { cache.clear(); cacheVer = NV.store.version; }
      if (cache.has(key)) return cache.get(key);
    }
    const keys = NV.selectedRegimes();
    const results = keys.map((k) => compute(crew, from, to, overrides || {}, NV.rulesFor(k)));
    const res = results.length === 1 ? results[0] : mergeRegimes(results, keys);
    if (!overrides) cache.set(key, res);
    return res;
  };

  /**
   * Combine the assessments of two regimes: a breach of either regime is a non-conformity.
   * Each message is prefixed with the regime(s) it breaches; the same breach in both regimes
   * is listed once ("STCW 2010 + ILO Work: …"). Young-seafarer breaches are MLC rules.
   */
  function mergeRegimes(results, keys) {
    const out = {};
    const combine = (date, field) => {
      const m = new Map();
      results.forEach((res, i) => (res[date][field] || []).forEach((x) => {
        const tag = x.code[0] === 'Y' ? 'MLC' : REGIMES[keys[i]].short;
        if (m.has(x.code)) { const e = m.get(x.code); if (!e.regimes.includes(tag)) e.regimes.push(tag); }
        else m.set(x.code, { ...x, regimes: [tag] });
      }));
      return [...m.values()].map((x) => {
        const tag = x.regimes.join(' + ');
        return { code: x.code, msg: x.msg.startsWith(tag + ':') ? x.msg : `${tag}: ${x.msg}`, regimes: x.regimes };
      });
    };
    for (const date of Object.keys(results[0])) {
      const base = { ...results[0][date] };
      if (!base.off) {
        base.ncs = combine(date, 'ncs');
        base.excepted = combine(date, 'excepted');
        base.reduced = results.some((r) => r[date].reduced);
      }
      out[date] = base;
    }
    return out;
  }

  /**
   * overrides: { date: slots } or { date: { s: slots, x: exceptionCode } } — unsaved edits.
   * P: rules of one regime (NV.rulesFor).
   */
  function compute(crew, from, to, overrides, P) {
    const PRE = 7; // days of history required for 7-day windows
    const start = D.add(from, -PRE);
    const days = D.range(start, D.add(to, 1)); // +1 so a work stretch spanning midnight is measured fully
    const n = days.length * 48;
    const work = new Uint8Array(n);
    const ovS = (d) => (overrides[d] === undefined ? undefined : typeof overrides[d] === 'string' ? overrides[d] : overrides[d].s);
    const exceptionOf = (d) => {
      if (overrides[d] !== undefined && typeof overrides[d] === 'object') return overrides[d].x || '';
      return NV.store.day(crew.id, d)?.x || '';
    };
    days.forEach((d, i) => {
      let s = NV.store.dayValue(crew, d);
      if (ovS(d) !== undefined && s !== null) s = ovS(d);
      if (!s) return;
      for (let k = 0; k < 48; k++) if (s[k] !== '0') work[i * 48 + k] = 1;
    });
    const pre = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + work[i];
    const W = (a, b) => pre[b] - pre[Math.max(0, a)];
    /** rest periods (hours) inside window [a, b) */
    const restRuns = (a, b) => {
      const runs = [];
      for (let i = a, st = -1; i <= b; i++) {
        const r = i < b && !work[i];
        if (r && st < 0) st = i;
        if (!r && st >= 0) { runs.push((i - st) / 2); st = -1; }
      }
      return runs;
    };

    // continuous work runs [a,b)
    const workRuns = [];
    for (let i = 0, st = -1; i <= n; i++) {
      const w = i < n && work[i];
      if (w && st < 0) st = i;
      if (!w && st >= 0) { workRuns.push([st, i]); st = -1; }
    }

    const out = {};
    const nDays = D.diff(from, to) + 1;
    const reducedDay = {}; // k -> used the STCW para 4 reduction
    // start 2 days early so the "no more than 2 days" reduction rule knows the previous days
    for (let k = -2; k < nDays; k++) {
      const date = D.add(from, k);
      const di = PRE + k;
      const ds = di * 48, de = ds + 48;
      if (!NV.store.onboard(crew, date)) { if (k >= 0) out[date] = { off: true, ncs: [] }; continue; }

      const wDay = W(ds, de) / 2;
      let minR24 = 99, minB = de, maxW24 = 0, minR7 = 999, maxW7 = 0, maxW72 = 0;
      for (let b = ds + 1; b <= de; b++) {
        const w24 = W(b - 48, b);
        if (48 - w24 < minR24) { minR24 = 48 - w24; minB = b; }
        maxW24 = Math.max(maxW24, w24);
        const w7 = W(b - 336, b);
        minR7 = Math.min(minR7, 336 - w7);
        maxW7 = Math.max(maxW7, w7);
        maxW72 = Math.max(maxW72, W(b - 144, b));
      }
      const ncs = [];
      const add = (code, lim, val) => { if (!ncs.some((x) => x.code === code)) ncs.push({ code, msg: ncText(code, lim, val) }); };

      let reduced = false;
      if (P.minRest24 && minR24 / 2 < P.minRest24) {
        // STCW para 4: rest may be reduced to not less than 6 consecutive hours, for at most 2 days
        const longest = Math.max(0, ...restRuns(minB - 48, minB));
        if (P.reduced && longest >= 6) {
          reduced = true;
          if (reducedDay[k - 1] && reducedDay[k - 2]) add('RED', 2, 0);
        } else add('R24', P.minRest24, minR24 / 2);
      }
      reducedDay[k] = reduced;
      if (k < 0) continue;

      if (P.minRest7d && minR7 / 2 < P.minRest7d) add('R7', P.minRest7d, minR7 / 2);
      if (P.maxWork24 && maxW24 / 2 > P.maxWork24) add('W24', P.maxWork24, maxW24 / 2);
      if (P.maxWork7d && maxW7 / 2 > P.maxWork7d) add('W7', P.maxWork7d, maxW7 / 2);
      if (P.opa) {
        if (maxW24 / 2 > 15) add('O24', 15, maxW24 / 2);
        if (maxW72 / 2 > 36) add('O72', 36, maxW72 / 2);
      }

      // split-rest checks on windows ending at a real work↔rest change: a window cut at an
      // arbitrary point (e.g. midnight inside an overnight rest) would split one rest period in two.
      if ((P.maxPeriods || P.minLong) && P.minRest24 && !reduced) {
        for (let b = ds + 1; b <= de && b < n; b++) {
          if (work[b - 1] === work[b]) continue;
          const runs = restRuns(b - 48, b);
          const total = runs.reduce((x, y) => x + y, 0);
          if (total < P.minRest24) continue; // already reported as R24
          const counted = runs.filter((r) => r >= (P.minPeriodLen || 0)).sort((x, y) => y - x);
          if (P.maxPeriods) {
            const best = counted.slice(0, P.maxPeriods).reduce((x, y) => x + y, 0);
            if (best < P.minRest24) add('PER', P.maxPeriods, best);
          }
          if (P.minLong && (counted[0] || 0) < P.minLong) add('LONG', P.minLong, counted[0] || 0);
        }
      }
      if (P.maxInterval) {
        for (const [a, b] of workRuns) {
          if (b > ds && b <= de && (b - a) / 2 > P.maxInterval) add('INT', P.maxInterval, (b - a) / 2);
        }
      }

      // MLC young seafarers (under 18): max 8 h a day, 40 h a week, no night work (00:00–05:00)
      const age = NV.ageOn(crew, date);
      const young = age !== null && age < 18;
      if (young) {
        if (wDay > 8) add('Y8', 8, wDay);
        const w7d = W(de - 336, de) / 2;
        if (w7d > 40) add('Y40', 40, w7d);
        if (W(ds, ds + 10) > 0) add('YN', 0, 0);
      }

      const x = exceptionOf(date);
      const exc = NV.EXCEPTIONS[x];
      const res = { off: false, work: wDay, rest: 24 - wDay, rest24: minR24 / 2, work24: maxW24 / 2, rest7: (336 - W(de - 336, de)) / 2, ncs, reduced, young, exception: exc ? x : '', excepted: [] };
      if (exc && exc.exempt && ncs.length) { res.excepted = ncs; res.ncs = []; }
      out[date] = res;
    }
    return out;
  }

  /** Convenience: evaluate a whole calendar month */
  NV.evaluateMonth = (crew, y, m, overrides) => NV.evaluate(crew, D.monthStart(y, m), D.monthEnd(y, m), overrides);

  /** Count non-conformities for a crew across a range */
  NV.ncSummary = (crew, from, to) => {
    const ev = NV.evaluate(crew, from, to);
    let days = 0, ncDays = 0, exceptedDays = 0, uncertainDays = 0;
    const byCode = {};
    for (const [date, r] of Object.entries(ev)) {
      if (r.off) continue;
      days++;
      if (r.ncs.length) ncDays++;
      if (r.excepted?.length) exceptedDays++;
      if (r.dq || r.regulatoryPending || r.unknown > 0) uncertainDays++;
      r.ncs.forEach((x) => (byCode[x.code] = (byCode[x.code] || 0) + 1));
    }
    return { days, ncDays, exceptedDays, uncertainDays, byCode, ev };
  };

  /* ======================================================================
     OVERTIME
     ====================================================================== */
  NV.dayType = (crew, date) => {
    const ot = crew.overtime || {};
    const hol = ot.holidayListId ? NV.store.holidayOn(ot.holidayListId, date) : null;
    if (hol) return { type: 'Holiday', name: hol.name, basic: +ot.basicHol || 0 };
    const w = D.dow(date);
    if (w === 6) return { type: 'Saturday', basic: +ot.basicSat || 0 };
    if (w === 0) return { type: 'Sunday', basic: +ot.basicSun || 0 };
    return { type: 'Weekday', basic: +ot.basicWd || 0 };
  };

  /** Overtime for one calendar month. Fixed overtime is pro-rated by days on board. */
  NV.overtimeMonth = (crew, y, m) => {
    const ot = crew.overtime || {};
    const rows = [];
    let worked = 0, overtime = 0, basicTotal = 0;
    for (const date of D.range(D.monthStart(y, m), D.monthEnd(y, m))) {
      const s = NV.store.dayValue(crew, date);
      if (s === null) continue;
      const t = NV.dayType(crew, date);
      const w = S.work(s);
      const o = Math.max(0, w - t.basic);
      worked += w; overtime += o; basicTotal += Math.min(w, t.basic);
      rows.push({ date, type: t.type, holiday: t.name || '', worked: w, basic: t.basic, ot: o });
    }
    const dim = D.daysIn(y, m);
    const fixed = Math.round((+ot.fixedOT || 0) * (rows.length / dim) * 10) / 10;
    const billable = Math.max(0, Math.round((overtime - fixed) * 10) / 10);
    const rate = +ot.rate || 0;
    // MLC: work on the weekly rest day or a public holiday is compensated by overtime or a day off in lieu
    const holidaysWorked = rows.filter((r) => r.type === 'Holiday' && r.worked > 0).length;
    const sundaysWorked = rows.filter((r) => r.type === 'Sunday' && r.worked > 0).length;
    return { rows, days: rows.length, worked, basicTotal, overtime, fixed, billable, rate, currency: ot.currency || '$', amount: billable * rate, holidaysWorked, sundaysWorked };
  };
})();
