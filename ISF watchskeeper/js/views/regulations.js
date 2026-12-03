/* Navium — Regulations guide: STCW A-VIII/1, ILO MLC 2006 and the US rules, mapped to how Navium CrewTime applies them */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;
  const CT = NV.CT;

  const yes = (t) => `<span class="how">${icon('check')}${t}</span>`;
  const part = (t) => `<span class="how warn">${icon('info')}${t}</span>`;
  const na = (t) => `<span class="how na">${icon('x')}${t}</span>`;
  const link = (href, t) => `<a href="${href}">${t}</a>`;
  const hrs = (min) => (min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`);

  NV.views.regulations = () => {
    NV.setTitle('Regulations Guide', 'STCW, ILO MLC 2006 and the US rules — and how Navium applies them');
    const cfg = CT.config();
    const P = cfg.profiles;
    const sets = CT.ruleSets();
    const v = store.data.vessel;
    const T = D.today();
    const onboard = store.crewSorted().filter((c) => store.onboard(c, T));
    const young = onboard.filter((c) => (NV.ageOn(c, T) ?? 99) < 18);
    const on = (k) => P[k].enabled;
    const state = (k) => (on(k) ? '<span class="chip ok">Selected</span>' : '<span class="chip">Not selected</span>');
    const rsRows = (rs) => {
      const t = { REST_MIN_24H: 'min. rest in any 24 h', REST_MIN_7D: 'min. rest in any 7 days', WORK_MAX_24H: 'max. work in any 24 h', WORK_MAX_72H: 'max. work in any 72 h', WORK_MAX_7D: 'max. work in any 7 days' };
      const l = rs.rules.map((r) => `${hrs(r.thr)} ${t[r.code]}`);
      if (rs.split) l.push(`rest in at most ${rs.split.max} periods${rs.para9 ? ' (3 under para 9)' : ''}, one ≥ ${hrs(rs.split.block)}`, `interval between rest periods ≤ ${hrs(rs.split.gap)}`);
      return l;
    };
    const applies = (rs) => onboard.filter((c) => CT.applicability(rs, c).ok).length;

    const root = NV.mount(`
      <div class="banner info mb">${icon('info')}<span>Hours of work and rest requirements of the <b>STCW Convention</b> (Reg. VIII/1, Code A-VIII/1), the <b>Maritime Labour Convention 2006</b> (Reg. 2.3, which incorporates ILO C180) and the <b>US rules</b> for tankers and US-flag vessels. Profiles selected on this vessel: <b>${esc(NV.regimeLabel())}</b> — ${link('#/admin/rules', 'change in Regulatory Profiles')}.</span></div>
      <div class="toc mb">${[['inforce', 'Rule sets in force'], ['compare', 'MLC vs STCW'], ['stcw', 'STCW A-VIII/1'], ['mlc', 'MLC 2006'], ['us', 'US rules'], ['exc', 'Exceptions & suspension'], ['calc', 'How Navium calculates'], ['young', 'Young seafarers & records'], ['example', 'Worked example']].map(([id, t]) => `<a class="chip" href="javascript:void 0" data-to="${id}">${t}</a>`).join('')}</div>

      <div class="card mb guide-sec" id="g-inforce">
        <div class="card-h"><h3>${icon('shieldCheck')} Rule sets in force on ${esc(v.name || 'this vessel')}</h3><span class="sub">each calculated independently</span></div>
        <div class="card-b tight table-wrap">${sets.length ? `<table class="tbl reg-table"><thead><tr><th>Rule set</th><th>Limits</th><th>Drills & emergencies</th><th class="right">Crew covered</th></tr></thead><tbody>${sets.map((rs) => `<tr>
          <td><b>${esc(rs.name)}</b><div class="reg-ref">${esc(rs.source)}</div></td>
          <td class="small">${rsRows(rs).map(esc).join('<br>')}</td>
          <td class="small">${rs.drill === 'COUNT_BUT_EXEMPT' ? '<span class="chip info">counted, exempt from breach</span>' : '<span class="chip">counted and assessed</span>'}</td>
          <td class="right"><b>${applies(rs)}</b> / ${onboard.length}</td></tr>`).join('')}</tbody></table>` : NV.emptyState('shield', 'No profile selected', 'Choose profiles under Regulatory Profiles.')}</div>
      </div>

      <div class="card mb guide-sec" id="g-compare">
        <div class="card-h"><h3>${icon('table')} MLC vs STCW — scope and interaction</h3><span class="sub">Source: ICS guidelines on the STCW Convention</span></div>
        <div class="card-b tight table-wrap"><table class="tbl reg-table">
          <thead><tr><th style="width:140px">Scope</th><th>MLC 2006 / ILO C180</th><th>STCW (as amended)</th><th style="width:250px">In Navium</th></tr></thead>
          <tbody>
            <tr><td><b>Applies to</b></td><td>All seafarers</td><td>Watchkeepers and those with designated safety, security and pollution-prevention duties</td><td>${yes('Each profile has its own scope')}<div class="reg-ref">Watchkeeper / designated duties — ${link('#/admin/rules', 'Profiles')}</div></td></tr>
            <tr><td><b>Limits in 24 h</b></td><td>Max 14 h work <i>or</i> min 10 h rest</td><td>Min 10 h rest</td><td>${yes('Every rolling 24-h window, to the minute')}</td></tr>
            <tr><td><b>Limits in 7 days</b></td><td>Max 72 h work <i>or</i> min 77 h rest</td><td>Min 77 h rest</td><td>${yes('Every rolling 7-day window')}</td></tr>
            <tr><td><b>Rest periods</b></td><td colspan="2">Not more than 2 periods, one of at least 6 h; interval between consecutive rest periods not more than 14 h</td><td>${yes('Split-rest, 6-h block and interval checks')}<div class="reg-ref">Overnight rest is never cut at midnight</div></td></tr>
            <tr><td><b>Calculation</b></td><td>Flag chooses hours of <i>work</i> or hours of <i>rest</i></td><td>Hours of rest only</td><td>${yes('MLC formulation setting')}<div class="reg-ref">Not cumulative</div></td></tr>
            <tr><td><b>Exceptions</b></td><td>Collective agreements (A2.3 para 13)</td><td>Flag State exceptions (A-VIII/1 para 9)</td><td>${yes('Exception requests with approval')}<div class="reg-ref">${link('#/exceptions', 'Exceptions & Suspension')}</div></td></tr>
            <tr><td><b>Emergencies</b></td><td colspan="2">The Master may suspend the schedule for the immediate safety of the ship, persons on board or cargo, or to assist others; adequate rest afterwards</td><td>${yes('Master’s suspension + compensatory-rest obligation')}</td></tr>
            <tr><td><b>Drills</b></td><td colspan="2">Musters and drills conducted so as to minimise disturbance of rest</td><td>${yes('Recorded as work')}<div class="reg-ref">${link('#/records?tab=ops', 'Work Records → Drills')}</div></td></tr>
            <tr><td><b>On call</b></td><td>Adequate compensatory rest if rest is disturbed by call-outs (A2.3 para 14)</td><td>—</td><td>${yes('Call-out = work + obligation')}<div class="reg-ref">${link('#/records?tab=oncall', 'Work Records → On-call')}</div></td></tr>
            <tr><td><b>Young seafarers</b></td><td>Limits for seafarers under 18</td><td>—</td><td>${yes('8 h / day, 40 h / week, no night work')}</td></tr>
            <tr><td><b>Schedules</b></td><td colspan="2">Table of shipboard working arrangements posted, at sea and in port</td><td>${yes('Rank Schedule report')}<div class="reg-ref">${link('#/reports', 'Reports')}</div></td></tr>
            <tr><td><b>Records</b></td><td colspan="2">Daily records of hours, signed by the Master and the seafarer, copy to the seafarer</td><td>${yes('Hours Record + signatures')}</td></tr>
            <tr><td><b>Fatigue</b></td><td colspan="2">Fatigue to be taken into account</td><td>${yes('Predicted breaches and alerts')}<div class="reg-ref">${link('#/alerts', 'Alerts')}</div></td></tr>
          </tbody></table></div>
      </div>

      <div class="reg-grid mb">
        <div class="card guide-sec" id="g-stcw"><div class="card-h"><h3>${icon('shield')} STCW Code — Section A-VIII/1</h3>${state('STCW')}</div><div class="card-b tight table-wrap"><table class="tbl compact reg-table"><tbody>
          <tr><td>2.1</td><td>Minimum <b>10 hours rest in any 24 hours</b> and <b>77 hours in any 7 days</b>.</td><td>${yes('Rolling windows')}</td></tr>
          <tr><td>3</td><td>Rest in <b>no more than 2 periods</b>, one of at least <b>6 hours</b>; interval between consecutive periods <b>≤ 14 hours</b>.</td><td>${yes('Split rest')}</td></tr>
          <tr><td>4–5</td><td>Watch schedules posted; records of daily rest maintained.</td><td>${yes('Reports')}</td></tr>
          <tr><td>7</td><td>Musters and drills conducted to <b>minimise disturbance</b> of rest.</td><td>${yes('Drill = work')}</td></tr>
          <tr><td>9</td><td>Flag exceptions: weekly rest <b>≥ 70 h</b>, daily rest in up to <b>3 periods</b> (one ≥ 6 h, others ≥ 1 h), on <b>≤ 2 days in 7</b>, for <b>≤ 2 consecutive weeks</b>, with at least <b>twice the duration</b> between exception periods.</td><td>${P.STCW.para9.adopted ? yes('Adopted') + `<div class="reg-ref">${esc(P.STCW.para9.flagRef)}</div>` : part('Not adopted — ' + link('#/admin/rules', 'Profiles'))}</td></tr>
          <tr><td>VIII/1</td><td>The Master may suspend the requirements in an emergency; adequate rest afterwards.</td><td>${yes('Master’s suspension')}</td></tr>
          <tr><td>STCW 95</td><td>Reduction of daily rest to 6 h for 2 days (para 4) was <b>replaced</b> by the 2010 Manila amendments.</td><td>${na('Not applied')}</td></tr>
        </tbody></table></div></div>

        <div class="card guide-sec" id="g-mlc"><div class="card-h"><h3>${icon('users')} ILO MLC 2006 — Standard A2.3</h3>${state('MLC')}</div><div class="card-b tight table-wrap"><table class="tbl compact reg-table"><tbody>
          <tr><td>5</td><td>Either max <b>14 h work in 24 h and 72 h in 7 days</b>, or min <b>10 h rest in 24 h and 77 h in 7 days</b> — chosen by the flag State.</td><td>${on('MLC') ? yes(P.MLC.formulation === 'WORK_MAX' ? 'Maximum work' : 'Minimum rest') : part('Profile off')}</td></tr>
          <tr><td>6</td><td>Rest in <b>not more than 2 periods</b>, one ≥ <b>6 h</b>; interval <b>≤ 14 h</b>.</td><td>${yes('Split rest (rest formulation)')}</td></tr>
          <tr><td>7</td><td>Musters and drills to <b>minimise disturbance</b> of rest.</td><td>${yes('Drill = work')}</td></tr>
          <tr><td>8</td><td>On call: <b>compensatory rest</b> if normal rest is disturbed by call-outs.</td><td>${yes('Obligation')}</td></tr>
          <tr><td>13</td><td>Exceptions by <b>collective agreement</b> — applies to MLC only.</td><td>${P.MLC.agreement.enabled ? yes('Agreement') + `<div class="reg-ref">${esc(P.MLC.agreement.reference)}</div>` : part('None set')}</td></tr>
          <tr><td>14</td><td>Master’s right to require work for the safety of the ship; compensatory rest afterwards.</td><td>${yes('Master’s suspension')}</td></tr>
          <tr><td>2.3</td><td>Normal working day of <b>8 hours</b>, one rest day per week and rest on public holidays.</td><td>${yes('Overtime, holiday lists')}</td></tr>
        </tbody></table></div></div>
      </div>

      <div class="card mb guide-sec" id="g-us"><div class="card-h"><h3>${icon('ship')} US rules (replaces the earlier “OPA 90” option)</h3>${state('US')}</div><div class="card-b">
        <div class="reg-grid">
          <div class="stack" style="gap:8px"><b>Tanker work-hour limit — 46 USC 8104 / 46 CFR 15.710</b>
            <p class="small">Licensed officers and crew on tankers: <b>no more than 15 hours of work in any 24 hours</b> and <b>no more than 36 hours in any 72 hours</b>. Time spent in drills and emergencies is recorded but does not count towards the breach decision.</p>
            <div>${!on('US') || !P.US.tanker.enabled ? part('Not selected') : v.isTanker ? yes('Applied — vessel is a tanker') : na('Selected, but this vessel is not designated as a tanker')}</div></div>
          <div class="stack" style="gap:8px"><b>US STCW rest rule — 46 CFR 15.1111</b>
            <p class="small">Watchkeepers and designated-duty personnel on vessels operating beyond the boundary line: <b>10 hours rest in 24 hours</b> and <b>77 hours in 7 days</b>, in no more than 2 periods, one of at least 6 hours.</p>
            <div>${!on('US') || !P.US.stcwRest.enabled ? part('Not selected') : v.beyondBoundary !== false ? yes('Applied — beyond the boundary line') : na('Selected, but the vessel operates inside the boundary line')}</div></div>
        </div>
        <p class="small muted mt">${esc(P.US.scopeNote)}. The 36-hours-in-72 limit can be breached even when MLC and STCW are met, so select the US profile when trading to the US. Vessel type and boundary line are set on the ${link('#/admin/vessel', 'Vessel')} page.</p>
      </div></div>

      <div class="card mb guide-sec" id="g-exc"><div class="card-h"><h3>${icon('alert')} Exceptions and the Master’s suspension</h3>${link('#/exceptions', 'Open')}</div><div class="card-b tight table-wrap"><table class="tbl compact reg-table">
        <thead><tr><th>Type</th><th>Applies to</th><th>How Navium handles it</th></tr></thead><tbody>
        ${Object.entries(CT.EXCEPTION_TYPES).map(([k, x]) => `<tr><td><b>${esc(x.label)}</b></td><td class="small">${x.profiles.map((p) => esc(CT.PROFILE_NAMES[p])).join(', ')}</td><td class="small">${esc(x.note)} <span class="chip warn sm">needs approval</span></td></tr>`).join('')}
        <tr><td><b>Master’s suspension</b></td><td class="small">All profiles</td><td class="small">Recorded by the Master only, with no approval step. Breaches remain visible with the suspension reference, and every person affected gets a <b>compensatory-rest obligation</b>.</td></tr>
        </tbody></table>
        <p class="small muted" style="padding:12px 16px">No exception waives a breach automatically, and the person who requests an exception can never approve it.</p></div></div>

      <div class="card mb guide-sec" id="g-calc"><div class="card-h"><h3>${icon('clock')} How Navium calculates</h3></div><div class="card-b">
        <div class="reg-grid">
          <ul class="small" style="margin:0;padding-left:18px;line-height:1.75">
            <li>Time is handled in <b>whole minutes of elapsed UTC time</b>, so ship’s clock changes never lose or add time.</li>
            <li>The record of each person comes from the daily hours record, terminal scans, the rank schedule (if no scans), manual entries, drills and call-outs; future time uses the plan.</li>
            <li><b>Rolling windows</b> are checked at every change between work and rest, so a breach is found at the minute it starts.</li>
            <li>Breaks shorter than <b>${cfg.profiles.STCW.restQualifyMin} min</b> count as work.</li>
            <li><b>Unknown time is never treated as rest</b> — it gives “Data quality”.</li>
            <li>Plans are checked <b>${hrs(cfg.horizon)}</b> ahead to predict breaches.</li>
          </ul>
          <table class="tbl compact st-def"><tbody>
            <tr><td>${CT.statusChip('ACTUAL_NC')}</td><td class="small">A limit was broken in the last 7 days</td></tr>
            <tr><td>${CT.statusChip('IMMINENT_NC')}</td><td class="small">The plan breaks a limit within ${hrs(cfg.imminentLead)}</td></tr>
            <tr><td>${CT.statusChip('POTENTIAL_NC')}</td><td class="small">The plan breaks a limit within ${hrs(cfg.horizon)}</td></tr>
            <tr><td>${CT.statusChip('DATA_QUALITY')}</td><td class="small">Missing data could change the result</td></tr>
            <tr><td>${CT.statusChip('ATTENTION')}</td><td class="small">Within ${hrs(cfg.attentionMargin)} of a limit</td></tr>
            <tr><td>${CT.statusChip('COMPLIANT')}</td><td class="small">All applicable limits met</td></tr>
            <tr><td>${CT.statusChip('NOT_APPLICABLE')}</td><td class="small">The rule set does not cover this person or vessel</td></tr>
          </tbody></table>
        </div></div></div>

      <div class="reg-grid mb guide-sec" id="g-young">
        <div class="card"><div class="card-h"><h3>${icon('user')} Young seafarers (under 18) — MLC</h3><span class="sub">${young.length} on board</span></div><div class="card-b stack" style="gap:10px">
          <table class="tbl compact"><tbody>
            <tr><td>Work in a day</td><td><b>max 8 hours</b></td><td>${yes('Checked')}</td></tr>
            <tr><td>Work in 7 days</td><td><b>max 40 hours</b></td><td>${yes('Checked')}</td></tr>
            <tr><td>Night work</td><td><b>none between 00:00 and 05:00</b></td><td>${yes('Checked')}</td></tr>
          </tbody></table>
          <p class="small muted">Age comes from the date of birth (Crew editor). Applied in addition to the selected profiles.</p>
          ${young.length ? `<div class="row">${young.map((c) => `<a class="chip warn" href="#/hours/${c.id}">${esc(c.name)} · ${NV.ageOn(c, T)}</a>`).join('')}</div>` : ''}
        </div></div>
        <div class="card"><div class="card-h"><h3>${icon('edit')} Records and signatures</h3></div><div class="card-b stack" style="gap:10px">
          <p>Records of hours of work and rest must be kept for every seafarer and <b>signed by the Master and the seafarer</b>, who receives a copy.</p>
          <ul class="small" style="margin:0;padding-left:18px;line-height:1.7">
            <li>The seafarer signs their month in <b>My Hours → Sign my record</b>.</li>
            <li>The Master signs by <b>signing off</b> the month, which also locks it.</li>
            <li>If a day changes after the seafarer signed, the signature is withdrawn.</li>
            <li>Terminal scans and every change are kept in the hash-chained ${link('#/audit', 'Audit Log')}.</li>
          </ul>
        </div></div>
      </div>

      <div class="card guide-sec" id="g-example">
        <div class="card-h"><h3>${icon('clock')} Worked example — 4-on / 8-off watchkeeper</h3><span class="sub">calculated live with the selected profiles</span>
          <select data-scn style="width:320px;max-width:100%;margin-left:auto">
            <option value="normal">Day 2: normal watches 04–08 and 16–20</option>
            <option value="extra">Day 2: extra work 11–12 and 21–23</option>
            <option value="arrival">Day 2: port arrival 00–04 and cargo work 10–16</option>
            <option value="drill">Day 2: drill 10:00–11:00</option>
            <option value="break">Day 2: 30-minute gap 08:00–08:30, then work to 12:00</option>
          </select></div>
        <div class="card-b" data-example></div>
      </div>`);

    root.addEventListener('click', (e) => {
      const a = e.target.closest('[data-to]');
      if (a) root.querySelector('#g-' + a.dataset.to)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    /* ---------- live worked example (evaluated as past, recorded days) ---------- */
    const base = S.make([[4, 8, 2], [16, 20, 2]]);
    const demoCrew = { id: '__example__', name: 'Example watchkeeper', rankId: '', schedule: base, watchkeeper: true, designatedDuties: true, terms: [{ id: 'x', from: '2000-01-01', to: '2100-12-31' }], overtime: {} };
    const days = ['2025-03-04', '2025-03-05', '2025-03-06'];
    const SCN = {
      normal: { s: base, note: 'Rest 20:00–04:00 and 08:00–16:00: two periods of 8 h, 16 h rest a day — compliant under every profile.' },
      extra: { s: S.make([[4, 8, 2], [11, 12, 1], [16, 20, 2], [21, 23, 1]]), note: 'The extra work splits rest into more than two periods, and the effect carries into day 3 through the rolling windows.' },
      arrival: { s: S.make([[0, 4, 1], [4, 8, 2], [10, 16, 1], [16, 20, 2]]), note: 'Port arrival 00–04 and cargo work 10–16: in the 24 hours ending 20:00 on day 2 there are only 6 h of rest, below the 10 h minimum.' },
      drill: { s: S.make([[4, 8, 2], [10, 11, 1], [16, 20, 2]]), x: 'drill', note: 'Drill time is work: under STCW and MLC it splits the rest into three periods. Under the US tanker rule it would be exempt from the breach decision.' },
      break: { s: S.make([[4, 8, 2], [8.5, 12, 1], [16, 20, 2]]), note: `The 30-minute gap is shorter than ${cfg.profiles.STCW.restQualifyMin} min, so it counts as work — not as a rest period.` },
    };
    const drawExample = (key) => {
      const sc = SCN[key];
      const ov = {};
      for (const d of D.range(D.add(days[0], -9), days[2])) ov[d] = { s: base };
      ov[days[1]] = { s: sc.s, x: sc.x || '' };
      const ev = NV.evaluate(demoCrew, days[0], days[2], ov, { now: CT.dayEnd(days[2]) + 60 });
      root.querySelector('[data-example]').innerHTML = `<div class="table-wrap"><table class="tbl compact">
        <thead><tr><th>Day</th><th>00 ─ 24 h</th><th class="right">Work</th><th class="right">Min. rest in 24 h</th><th class="right">Rest in 7 days</th><th>Result</th></tr></thead>
        <tbody>${days.map((d, i) => {
          const res = ev[d];
          const s = i === 1 ? sc.s : base;
          return `<tr><td><b>Day ${i + 1}</b></td><td>${NV.miniBar(s)}</td><td class="right mono">${NV.hrs(res.work)} h</td><td class="right mono ${res.rest24 < 10 ? 'danger' : ''}">${NV.hrs(res.rest24)} h</td><td class="right mono">${NV.hrs(res.rest7)} h</td>
            <td>${res.ncs.length ? res.ncs.map((x) => `<div class="small" style="color:var(--danger)">• ${esc(x.msg)}</div>`).join('') : res.regulatoryPending ? '<span class="chip warn">Regulatory Validation Pending</span>' : res.dq ? '<span class="chip warn">Insufficient verified data</span>' : '<span class="chip ok">Compliant</span>'}</td></tr>`;
        }).join('')}</tbody></table></div>
        <div class="banner info mt">${icon('info')}<span>${esc(sc.note)}</span></div>
        <p class="small muted" style="margin-top:10px">Dark blocks: watchkeeping; light blocks: other work. Findings are named by the profile they break (${esc(NV.regimeLabel(true))}).</p>`;
    };
    drawExample('normal');
    root.querySelector('[data-scn]').addEventListener('change', (e) => drawExample(e.target.value));
  };
})();
