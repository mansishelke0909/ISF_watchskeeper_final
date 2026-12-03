/* Navium CrewTime — the five official report forms, laid out like the ISF Watchkeeper print-outs:
 *   1. Potential Non-Conformities – Detailed        (landscape)
 *   2. Non-Conformities Summary                      (portrait)
 *   3. Individual Monthly Overtime / Rest Record     (landscape, one page per seafarer-month)
 *   4. Record of Hours of Rest (IMO/ILO format)      (landscape, one page per seafarer-month)
 *   5. Crew Overtime Summary                         (landscape, one page per month)
 * All figures come from the CrewTime engine (NV.evaluate), so they match the dashboard and compliance screens.
 * Page footers carry {{N}} / {{T}} placeholders that the report viewer replaces with "Page N of T".
 */
(function () {
  'use strict';
  const { D, esc, store } = NV;
  const CT = NV.CT;

  /* ------------------------------------------------------------ helpers */
  const V = () => store.data.vessel;
  const pad = (n) => String(n).padStart(2, '0');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dmy = (d) => (d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '');
  const dMonYY = (d) => `${d.slice(8, 10)}-${MON[+d.slice(5, 7) - 1]}-${d.slice(2, 4)}`;
  const monShort = (y, m) => `${MON[m]} ${y}`;
  const monLong = (y, m) => D.monthLabel(y, m);
  const n1 = (x) => (Math.round((x || 0) * 10) / 10).toFixed(1);
  const n2 = (x) => (Math.round((x || 0) * 100) / 100).toFixed(2);
  const thou = (x, dp = 1) => (Math.round((x || 0) * 10 ** dp) / 10 ** dp).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const hrsInt = (x) => { const v = Math.round((x || 0) * 10) / 10; const s = Number.isInteger(v) ? String(Math.abs(v)) : Math.abs(v).toFixed(1); return v < 0 ? `(${s})` : s; };
  const stamp = () => { const t = new Date(); return `${pad(t.getDate())}-${pad(t.getMonth() + 1)}-${t.getFullYear()} at ${pad(t.getHours())}:${pad(t.getMinutes())}`; };
  /** rank as on the ISF forms: "15. AB 1" — the rank's position in the rank list, then its name */
  const rankLabel = (c) => { const r = store.rank(c.rankId); return r ? `${pad((r.order ?? 0) + 1)}. ${r.name}` : '—'; };
  const regimeDuring = (from, to) => {
    const start = CT.dayStart(from), end = CT.dayEnd(to), times = [start];
    const history = CT.data().configHistory || [];
    for (const h of history) { const t = h.effective ? CT.effectiveMin(h.effective) : NaN; if (Number.isFinite(t) && t > start && t < end) times.push(t); }
    const names = new Set();
    if (history.some((h) => !h.before || !h.after || !h.effective || !Number.isFinite(CT.effectiveMin(h.effective)))) names.add('Historical configuration incomplete');
    for (const t of times) for (const rs of CT.ruleSets(CT.configAt(t))) names.add(rs.id === 'US_TANKER_WORK' ? 'US tanker — Regulatory Validation Pending' : rs.name);
    return [...names].join(' + ') || 'No profile selected';
  };
  const masterName = () => {
    const u = store.data.users.find((x) => x.role === 'master' && x.active);
    const fromUser = u ? (store.crew(u.crewId)?.name || u.name) : '';
    return (V().master || fromUser || '').trim() ? `${(V().master || fromUser).toUpperCase()} (MASTER)` : '';
  };
  const shipBlock = (labels = ['Name of ship', 'IMO number', 'Flag of ship']) => `<div class="isf-kv">
      <span>${labels[0]}:</span><b class="v">${esc(V().name || '')}</b>
      <span>${labels[1]}:</span><b class="v">${esc(V().imo || '')}</b>
      <span>${labels[2]}:</span><b class="v">${esc(V().flag || '')}</b></div>`;
  const logo = () => `<img class="isf-logo" src="assets/logo.png" alt="${esc(V().company || 'Company')} logo">`;
  const foot = (left = '') => `<div class="isf-foot"><span>${left}</span><span>Report generated on: ${esc(stamp())}</span><span>Page {{N}} of {{T}}</span></div>`;
  const monthsOnboard = (c, months) => months.filter(({ y, m }) => store.overlapsPeriod(c, D.monthStart(y, m), D.monthEnd(y, m)));
  const dutyDuring = (c, from, to) => {
    const duties = new Set(D.range(from, to).filter((d) => store.onboard(c, d)).map((d) => { const r = CT.roleOn(c, d); return r.unknown ? 'UNKNOWN' : r.watchkeeper ? 'YES' : 'NO'; }));
    return duties.has('UNKNOWN') ? 'UNKNOWN' : duties.size > 1 ? 'VARIES' : [...duties][0] || '—';
  };
  const rankDuring = (c, from, to) => {
    const ranks = new Set(D.range(from, to).filter((d) => store.onboard(c, d)).map((d) => { const r = CT.roleOn(c, d); return r.unknown ? '' : r.rankId || c.rankId || ''; }));
    if (ranks.has('')) return 'Unknown';
    if (ranks.size > 1) return 'Varies during period';
    const r = store.rank([...ranks][0]);
    return r ? `${pad((r.order ?? 0) + 1)}. ${r.name}` : 'Unknown';
  };
  const rankOn = (c, date) => { const role = CT.roleOn(c, date); if (role.unknown) return 'Unknown'; const rank = store.rank(role.rankId || c.rankId); return rank ? `${pad((rank.order ?? 0) + 1)}. ${rank.name}` : 'Unknown'; };
  const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out.length ? out : [[]]; };

  /** 48 half-hour cells for a ship's day, shaded where most of the half hour is work (from the minute timeline) */
  function halfHourCells(crew, date, tl) {
    if (!store.onboard(crew, date)) return null;
    const ds = CT.dayStart(date), de = CT.dayEnd(date), len = de - ds;
    const cells = [];
    for (let i = 0; i < 48; i++) {
      const a = ds + Math.round((i * len) / 48), b = ds + Math.round(((i + 1) * len) / 48);
      let w = 0, unknown = 0;
      for (let t = a; t < b; t++) { if (tl.st[t - tl.fromMin] === CT.STATE.WORK) w++; if (tl.st[t - tl.fromMin] === CT.STATE.UNKNOWN || (tl.fl[t - tl.fromMin] & CT.FLAG.F_PLANNED)) unknown++; }
      cells.push(unknown ? null : w === 0 ? false : w === b - a ? true : 'mixed');
    }
    return cells;
  }
  function monthData(crew, y, m) {
    const from = D.monthStart(y, m), to = D.monthEnd(y, m);
    const ev = NV.evaluate(crew, from, to);
    const tl = CT.timeline(crew, CT.dayStart(from), CT.dayEnd(to));
    return D.range(from, to).map((d) => ({ d, r: ev[d], cells: halfHourCells(crew, d, tl), comment: store.day(crew.id, d)?.c || '' }));
  }
  const gridHead = (lastLabel = true) => `${Array.from({ length: 24 }, (_, h) => `<th colspan="2" class="hh">${pad(h)}</th>`).join('')}${lastLabel ? '' : ''}`;
  const gridCells = (cells) => (cells ? cells.map((on, i) => `<td class="g${on === true ? ' on' : ''}${i % 2 ? ' hr' : ''}"${on === null ? ' title="Unknown or planned"' : on === 'mixed' ? ' title="Work and rest in this interval"' : ''}>${on === null ? '?' : on === 'mixed' ? '~' : ''}</td>`).join('') : '<td colspan="48" class="g off"></td>');
  const gridFoot = () => `${Array.from({ length: 24 }, (_, h) => `<td colspan="2" class="hh">${pad(h)}</td>`).join('')}`;

  /** overtime for a seafarer-month, from engine work hours (normal hours from the crew's overtime settings) */
  function otMonth(crew, y, m) {
    const rows = monthData(crew, y, m);
    const ot = crew.overtime || {};
    let normal = 0, worked = 0, overtime = 0, holidayOT = 0, days = 0, incomplete = false;
    const out = rows.map((x) => {
      if (!x.r || x.r.off) return { ...x, onboard: false };
      days++;
      const incompleteDay = x.cells?.includes(null) || x.r.unknown > 0;
      if (incompleteDay) incomplete = true;
      const t = NV.dayType(crew, x.d);
      const w = x.r.work || 0;
      const o = Math.max(0, w - t.basic);
      normal += t.basic; worked += w; overtime += o;
      if (t.type === 'Holiday') holidayOT += o;
      return { ...x, onboard: true, incompleteDay, basic: t.basic, worked: w, ot: o, holiday: t.type === 'Holiday' ? t.name || 'Holiday' : '' };
    });
    const dim = D.daysIn(y, m);
    const fixed = Math.round((+ot.fixedOT || 0) * (days / dim) * 100) / 100;
    const weekendComp = 0; // not used on this vessel: shown as "-"
    const adjusted = overtime + weekendComp;
    const payable = Math.max(0, Math.round((adjusted - fixed) * 100) / 100);
    const rate = +ot.rate || 0;
    return { rows: out, days, normal, worked, overtime, holidayOT, regularOT: overtime - holidayOT, fixed, weekendComp, adjusted, payable, rate, currency: ot.currency || '$', amount: payable * rate, incomplete };
  }

  /* ============================================================ 1. Potential Non-Conformities – Detailed */
  function ncDetailed(crew, months) {
    const from = D.monthStart(months[0].y, months[0].m), to = D.monthEnd(months.at(-1).y, months.at(-1).m);
    const T = D.today();
    const rows = [], csv = [['Date', 'Name', 'Rank', 'Non-conformity', 'Comment', 'Potential (future)']];
    for (const c of crew) {
      const ev = NV.evaluate(c, from, to);
      for (const [d, r] of Object.entries(ev)) {
        if (r.off) continue;
        if (r.regulatoryPending || r.dq || r.unknown > 0) {
          const note = r.regulatoryPending ? 'Regulatory Validation Pending' : 'Insufficient verified work/rest data';
          rows.push({ d, c, future: d > T, text: [note], cm: store.day(c.id, d)?.c || '' });
          csv.push([d, c.name, rankOn(c, d), note, store.day(c.id, d)?.c || '', d > T ? 'Yes' : 'No']);
        }
        if (!r.ncs?.length) continue;
        const future = d > T || r.ncs.every((x) => x.predicted);
        const cm = store.day(c.id, d)?.c || '';
        rows.push({ d, c, future, text: r.ncs.map((x) => x.msg), cm });
        csv.push([d, c.name, rankOn(c, d), r.ncs.map((x) => x.msg).join('; '), cm, future ? 'Yes' : 'No']);
      }
      for (const n of CT.data().ncs.filter((x) => x.crewId === c.id && ['REVIEW_REQUIRED', 'REVIEWED'].includes(x.reconciliation?.status) && x.start && CT.localDateOf(CT.isoToMin(x.start)) >= from && CT.localDateOf(CT.isoToMin(x.start)) <= to)) {
        const d = CT.localDateOf(CT.isoToMin(n.start)), note = n.reconciliation.status === 'REVIEW_REQUIRED' ? `Recalculation review required: ${n.ref} — ${n.reconciliation.reason || 'review the original finding'}` : `Recalculation reviewed: ${n.ref} — ${n.reconciliation.decision || ''}; ${n.reconciliation.note || ''}`;
        rows.push({ d, c, future: false, text: [note], cm: '' });
        csv.push([d, c.name, rankOn(c, d), note, '', 'No']);
      }
    }
    rows.sort((a, b) => a.d.localeCompare(b.d) || a.c.name.localeCompare(b.c.name));
    const period = months.length === 1 ? monShort(months[0].y, months[0].m) : `${monShort(months[0].y, months[0].m)} – ${monShort(months.at(-1).y, months.at(-1).m)}`;
    // Split long printable descriptions into bounded continuation rows before
    // assigning page numbers. The CSV above retains the complete original row.
    const splitText = (s) => { const chars = Array.from(s || ''); const parts = []; for (let i = 0; i < chars.length; i += 120) parts.push(chars.slice(i, i + 120).join('')); return parts.length ? parts : ['']; };
    const printable = rows.flatMap((row) => {
      const desc = splitText(row.text.join('\n')), comment = splitText(row.cm);
      return Array.from({ length: Math.max(desc.length, comment.length) }, (_, i) => ({ ...row, text: [desc[i] || ''], cm: comment[i] || '', continuation: i > 0 }));
    });
    const pages = chunk(printable, 8).map((part) => `
      <div class="isf-head"><div class="isf-title">${logo()}<h1>Potential Non-Conformities - Detailed</h1><b>Navium CrewTime</b><span>${esc(period)}</span><span>${esc(regimeDuring(from, to))}</span></div>${shipBlock()}</div>
      <table class="isf-tbl"><thead><tr class="band"><th colspan="4"></th></tr><tr><th style="width:9%">Date</th><th style="width:21%">Name / Rank</th><th style="width:40%">Non-conformity description</th><th>Comment</th></tr></thead>
      <tbody>${part.length ? part.map((x) => `<tr class="${x.future ? 'fut' : ''}"><td class="c nowrap">${esc(dmy(x.d))}</td><td>${esc(x.c.name)}<br><span class="sm">${esc(rankOn(x.c, x.d))}${x.continuation ? ' (continued)' : ''}</span></td><td style="white-space:pre-wrap;overflow-wrap:anywhere">${x.text.map(esc).join('<br>')}</td><td style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(x.cm)}</td></tr>`).join('') : '<tr><td colspan="4" class="none">No non-conformities were detected.</td></tr>'}</tbody></table>
      ${foot('Lines in italics represent potential non-conformities for future days')}`);
    return { title: 'Potential Non-Conformities - Detailed', file: 'potential-nc-detailed', orientation: 'landscape', isf: true, csv, pages };
  }

  /* ============================================================ 2. Non-Conformities Summary */
  function ncSummary(crew, months) {
    const csv = [['Rank', 'Seafarer', 'Group', 'Total hours worked', 'Work hours on days with findings', '% work on days with findings']];
    const pagesOut = [];
    for (const { y, m } of months) {
      const from = D.monthStart(y, m), to = D.monthEnd(y, m);
      const list = crew.filter((c) => store.overlapsPeriod(c, from, to));
      const tot = { w: [0, 0], n: [0, 0], uncertain: [false, false] };
      const rows = list.map((c) => {
        const ev = Object.entries(NV.evaluate(c, from, to)).filter(([, r]) => !r.off);
        const groups = [{ worked: 0, nc: 0, uncertain: false, days: 0 }, { worked: 0, nc: 0, uncertain: false, days: 0 }];
        for (const [date, r] of ev) {
          const duty = CT.roleOn(c, date);
          if (duty.unknown) { groups.forEach((g) => { g.uncertain = true; }); continue; }
          const g = groups[duty.watchkeeper ? 0 : 1]; g.days++; g.worked += r.work || 0; if (r.ncs?.length) g.nc += r.work || 0;
          if (r.dq || r.regulatoryPending || r.unknown > 0 || date >= CT.localDateOf(CT.nowMin())) g.uncertain = true;
        }
        if (CT.data().ncs.some((n) => n.crewId === c.id && n.reconciliation?.status === 'REVIEW_REQUIRED' && n.start && CT.localDateOf(CT.isoToMin(n.start)) >= from && CT.localDateOf(CT.isoToMin(n.start)) <= to)) groups.forEach((g) => { g.uncertain = true; });
        groups.forEach((g, i) => { tot.w[i] += g.worked; tot.n[i] += g.nc; if (g.uncertain) tot.uncertain[i] = true; if (g.days || g.uncertain) csv.push([rankDuring(c, from, to), c.name, i ? 'Others' : 'Watchkeepers', g.uncertain ? '' : n1(g.worked), g.uncertain ? '' : n1(g.nc), g.uncertain ? 'Pending / data quality' : g.worked ? n1((g.nc / g.worked) * 100) + '%' : '0.0%']); });
        const pct = (a, b) => (a ? n1((b / a) * 100) : '0.0') + '%';
        return `<tr><td>${esc(rankDuring(c, from, to))}</td><td class="clip">${esc(c.name)}</td>${groups.map((g) => `<td class="num">${g.uncertain ? '—' : thou(g.worked)}</td><td class="num">${g.uncertain ? '—' : thou(g.nc)}</td><td class="num">${g.uncertain ? 'Pending' : pct(g.worked, g.nc)}</td>`).join('')}</tr>`;
      });
      const pct = (a, b) => (a ? n1((b / a) * 100) : '0.0') + '%';
      const head = `<div class="isf-head"><div class="isf-title">${logo()}<h1>Non-Conformities Summary</h1><b>Navium CrewTime</b><span>${esc(monLong(y, m))}</span><span>${esc(regimeDuring(from, to))}</span></div>${shipBlock()}</div>`;
      const thead = `<thead><tr class="band"><th colspan="2"></th><th colspan="3">Watchkeepers</th><th colspan="3">Others</th></tr>
        <tr><th style="width:20%">Ranks</th><th style="width:26%">Seafarer Name</th><th>Total Hours Worked</th><th>Work on days with findings</th><th>% of work *</th><th>Total Hours Worked</th><th>Work on days with findings</th><th>% of work *</th></tr></thead>`;
      const parts = chunk(rows, 32);
      parts.forEach((part, i) => {
        const last = i === parts.length - 1;
        pagesOut.push(`${head}<table class="isf-tbl">${thead}<tbody>${part.join('') || '<tr><td colspan="8" class="none">No seafarers on board in this month.</td></tr>'}
          ${last ? `<tr class="tot"><td colspan="2" class="c">Total</td><td class="num">${tot.uncertain[0] ? '—' : thou(tot.w[0])}</td><td class="num">${tot.uncertain[0] ? '—' : thou(tot.n[0])}</td><td class="num">${tot.uncertain[0] ? 'Pending' : pct(tot.w[0], tot.n[0])}</td><td class="num">${tot.uncertain[1] ? '—' : thou(tot.w[1])}</td><td class="num">${tot.uncertain[1] ? '—' : thou(tot.n[1])}</td><td class="num">${tot.uncertain[1] ? 'Pending' : pct(tot.w[1], tot.n[1])}</td></tr>` : ''}</tbody></table>
          ${last ? '<p class="isf-note">* Work on a day with a finding is counted for the whole day; this is not the duration of the breach.</p>' : ''}${foot()}`);
      });
    }
    return { title: 'Non-Conformities Summary', file: 'nc-summary', orientation: 'portrait', isf: true, csv, pages: pagesOut };
  }

  /* ============================================================ 3. Individual Monthly Overtime / Rest Record */
  function otRestRecord(crew, months) {
    const pages = [], csv = [['Name', 'Rank', 'Date', 'Normal working hours', 'Total hours worked', 'Overtime hours', 'Comments', 'Rest in any 24h', 'Rest in any 7 days']];
    for (const c of crew) {
      for (const { y, m } of monthsOnboard(c, months)) {
        const o = otMonth(c, y, m);
        const term = (c.terms || []).find((t) => t.from <= D.monthEnd(y, m) && t.to >= D.monthStart(y, m)) || store.currentTerm(c);
        const body = o.rows.map((x) => {
          const dow = D.DOW[D.dow(x.d)];
          if (!x.onboard) return `<tr class="offb"><td>${dow}</td><td class="c">${x.d.slice(8)}</td>${gridCells(null)}<td></td><td></td><td></td><td></td><td></td><td></td></tr>`;
          csv.push([c.name, rankOn(c, x.d), x.d, n2(x.basic), x.incompleteDay ? '' : n2(x.worked), x.incompleteDay ? '' : n2(x.ot), x.incompleteDay ? `${x.comment} [incomplete or planned]`.trim() : x.comment, x.r.dq ? '' : n1(x.r.rest24), x.r.dq ? '' : n1(x.r.rest7)]);
          return `<tr><td>${dow}</td><td class="c">${x.d.slice(8)}</td>${gridCells(x.cells)}<td class="num">${n2(x.basic)}</td><td class="num">${x.incompleteDay ? '—' : n2(x.worked)}</td><td class="num">${x.incompleteDay ? '—' : n2(x.ot)}</td><td class="cm">${esc(x.comment)}${x.incompleteDay ? ' <b>Incomplete or planned</b>' : ''}${x.holiday ? `${x.comment ? ', ' : ''}<i>${esc(x.holiday)}</i>` : ''}</td><td class="num">${x.r.dq ? '—' : n1(x.r.rest24)}</td><td class="num">${x.r.dq ? '—' : n1(x.r.rest7)}</td></tr>`;
        }).join('');
        pages.push(`
          <div class="isf-head ot"><div class="isf-title">${logo()}<h1 class="light">Individual Monthly Overtime / Rest Record</h1><span>Navium CrewTime</span><b class="big">${esc(monLong(y, m))}</b></div>
            <div class="isf-kv"><span>Name:</span><b class="v">${esc(c.name)}</b><span>Rank:</span><b class="v">${esc(rankDuring(c, D.monthStart(y, m), D.monthEnd(y, m)))}</b><span>Payroll No:</span><b class="v">${esc(c.payrollNo || '')}</b></div>
            <div class="isf-kv"><span>Active from/to:</span><b class="v">${esc(dmy(term?.from))} - ${esc(term && term.to >= D.today() ? '' : dmy(term?.to))}</b><span>Vessel:</span><b class="v">${esc(V().name || '')}</b><span>Watchkeeper:</span><b class="v">${dutyDuring(c, D.monthStart(y, m), D.monthEnd(y, m))}</b></div></div>
          <table class="isf-tbl isf-grid fixed"><colgroup><col style="width:28px"><col style="width:26px">${'<col>'.repeat(48)}<col style="width:44px"><col style="width:42px"><col style="width:44px"><col style="width:23%"><col style="width:48px"><col style="width:48px"></colgroup><thead>
            <tr><th colspan="2" rowspan="2" class="nob"></th><th colspan="48" class="shade-cap">Periods of work are shaded</th><th rowspan="2" class="w52">Normal Working Hours</th><th rowspan="2" class="w46">Total Hours Worked</th><th rowspan="2" class="w46">Overtime Hours</th><th rowspan="2">Comments</th><th colspan="2">Hours of Rest</th></tr>
            <tr><th colspan="48" class="nob"></th><th class="w52">in any 24h period</th><th class="w52">in any 7 day period</th></tr>
            <tr><th class="w30">DOW</th><th class="w30">Date</th>${gridHead()}<th colspan="6" class="nob"></th></tr></thead>
            <tbody>${body}
            <tr class="tot"><td colspan="2"></td>${gridFoot()}<td class="num">${n1(o.normal)}</td><td class="num">${o.incomplete ? '—' : n1(o.worked)}</td><td class="num">${o.incomplete ? '—' : n1(o.overtime)}</td><td>${o.incomplete ? 'Incomplete or planned records' : ''}</td><td></td><td></td></tr></tbody></table>
          <div class="isf-ot-bottom">
            <table class="isf-sum"><tbody>
              <tr><th>Currency:</th><td>${esc(o.currency)}</td></tr>
              <tr><th>Total Overtime Hours:</th><td>${o.incomplete ? '—' : n2(o.overtime)}</td></tr>
              <tr><th>Weekend Compensation:</th><td>-</td></tr>
              <tr><th>Adjusted Total Overtime Hours:</th><td>${o.incomplete ? '—' : n2(o.adjusted)}</td></tr>
              <tr><th>Fixed Overtime Hours:</th><td>${n2(o.fixed)}</td></tr>
              <tr><th>Payable Overtime Hours:</th><td>${o.incomplete ? '—' : n2(o.payable)}</td></tr>
              <tr><th>Hourly Rate:</th><td>${n2(o.rate)}</td></tr>
              <tr><th>Total:</th><td>${o.incomplete ? '—' : n2(o.amount)}</td></tr></tbody></table>
            <div class="isf-signs">
              <div><b>Name of Master or person authorized by master to sign this record:</b><span class="line">${esc(masterName())}</span></div>
              <div><b>Signature of master or authorized person:</b><span class="line"></span></div>
              <div><b>Signature of the seafarer:</b><span class="line"></span></div>
            </div></div>
          ${foot('? = unknown or planned; ~ = mixed work and rest')}`);
      }
    }
    return { title: 'Individual Monthly Overtime / Rest Record', file: 'overtime-rest-record', orientation: 'landscape', isf: true, csv, pages: pages.length ? pages : [noData('Individual Monthly Overtime / Rest Record', 'No selected seafarer was on board during this period.')] };
  }

  /* ============================================================ 4. Record of Hours of Rest (IMO/ILO format) */
  const seal = (txt) => `<img class="isf-seal" src="assets/${txt.toLowerCase()}-emblem.jpg" alt="${txt} emblem">`;
  function hoursOfRest(crew, months) {
    const pages = [], csv = [['Name', 'Rank', 'Date', 'Hours of work in 24h', 'Hours of rest in 24h', 'Comments', 'Rest in any 24h', 'Rest in any 7 days', 'Assessment status']];
    for (const c of crew) {
      for (const { y, m } of monthsOnboard(c, months)) {
        const rows = monthData(c, y, m);
        const law = regimeDuring(D.monthStart(y, m), D.monthEnd(y, m));
        const incomplete = rows.some((x) => !x.r.off && (x.cells?.includes(null) || x.r.unknown > 0));
        let tw = 0, tr = 0;
        const body = rows.map((x) => {
          if (!x.r || x.r.off) return `<tr class="offb"><td class="nowrap">${esc(dMonYY(x.d))}</td>${gridCells(null)}<td></td><td></td><td></td><td></td><td></td></tr>`;
          tw += x.r.work; tr += x.r.rest;
          const incompleteDay = x.cells?.includes(null) || x.r.unknown > 0;
          const status = x.r.regulatoryPending ? 'Regulatory Validation Pending' : incompleteDay || x.r.dq ? 'Insufficient verified data or planned time' : x.r.ncs.length ? 'Non-conformity' : 'Assessed';
          const unknown = x.r.dq || incompleteDay;
          csv.push([c.name, rankOn(c, x.d), x.d, incompleteDay ? '' : n1(x.r.work), incompleteDay ? '' : n1(x.r.rest), x.comment, unknown ? '' : n1(x.r.rest24), unknown ? '' : n1(x.r.rest7), status]);
          return `<tr><td class="nowrap">${esc(dMonYY(x.d))}</td>${gridCells(x.cells)}<td class="num">${incompleteDay ? '—' : n1(x.r.work)}</td><td class="num">${incompleteDay ? '—' : n1(x.r.rest)}</td><td class="cm">${esc(x.comment)}${status !== 'Assessed' ? `<div>${esc(status)}</div>` : ''}</td><td class="num c">${unknown ? '—' : n1(x.r.rest24)}</td><td class="num c">${unknown ? '—' : n1(x.r.rest7)}</td></tr>`;
        }).join('');
        pages.push(`
          <div class="isf-head hor">${seal('ILO')}
            <div class="isf-title">${logo()}<h1>RECORD OF HOURS OF REST</h1><span>${esc(monShort(y, m))}</span><span>${esc(law)}</span></div>
            ${shipBlock(['Name of ship', 'IMO No', 'Flag'])}
            <div class="isf-kv"><span>Seafarer (Full Name):</span><b class="v">${esc(c.name)}</b><span>Position (Rank):</span><b class="v">${esc(rankDuring(c, D.monthStart(y, m), D.monthEnd(y, m)))}</b><span>Watchkeeper:</span><b class="v">${dutyDuring(c, D.monthStart(y, m), D.monthEnd(y, m))}</b></div>
            ${seal('IMO')}</div>
          <table class="isf-tbl isf-grid fixed"><colgroup><col style="width:54px">${'<col>'.repeat(48)}<col style="width:42px"><col style="width:42px"><col style="width:23%"><col style="width:60px"><col style="width:60px"></colgroup><thead>
            <tr><th colspan="1" class="mon">${esc(monShort(y, m))}</th><th colspan="48" class="shade-cap r">Periods of work are shaded</th><th class="w46" rowspan="2">Hours of work in 24h period</th><th class="w46" rowspan="2">Hours of rest in 24h period</th><th rowspan="3">Comments</th><th colspan="2">NOT TO BE COMPLETED BY THE SEAFARER</th></tr>
            <tr><th rowspan="2" class="w58">Date</th><th colspan="48" class="nob"></th><th rowspan="2" class="w64">Hours of rest in any 24h period</th><th rowspan="2" class="w64">Hours of rest in any 7d period</th></tr>
            <tr>${gridHead()}<th colspan="2" class="nob"></th></tr></thead>
            <tbody>${body}
            <tr class="tot"><td></td>${gridFoot()}<td class="num">${incomplete ? '—' : n1(tw)}</td><td class="num">${incomplete ? '—' : n1(tr)}</td><td>${incomplete ? 'Incomplete or planned records' : ''}</td><td></td><td></td></tr></tbody></table>
          <div class="isf-law"><b>Configured profiles during this reporting period (not a determination of applicable national law or agreements):</b><i>${esc(law)}</i></div>
          <div class="isf-agree">${esc((store.data.report.footer || 'I agree that this record is an accurate reflection of the hours of work or rest of the seafarer concerned.').toUpperCase())}</div>
          <div class="isf-hor-signs">
            <div><span class="line">${esc(masterName())}</span><b>Name of master or person authorized by master to sign this record</b></div>
            <div><span class="line"></span><b>Signature of master or authorized person</b></div>
            <div><span class="line"></span><b>Signature of seafarer</b></div>
          </div>
          <div class="isf-copy"><b>A copy of this record is to be given to the seafarer. This form is subject to examination and endorsement under procedures established by:</b><div><span class="line">${esc((V().flag || '').toUpperCase())}</span><b>(name of competent authority)</b></div></div>
          ${foot('? = unknown or planned; ~ = mixed work and rest')}`);
      }
    }
    return { title: 'Record of Hours of Rest', file: 'record-of-hours-of-rest', orientation: 'landscape', isf: true, csv, pages: pages.length ? pages : [noData('Record of Hours of Rest', 'No selected seafarer was on board during this period.')] };
  }

  /* ============================================================ 5. Crew Overtime Summary */
  function otSummary(crew, months) {
    const pages = [], csv = [['Month', 'No.', 'Name', 'Position', 'Pay No.', 'Total hours', 'Weekend compensation', 'Fixed overtime', 'Excess overtime', 'Holiday', 'Total overtime']];
    for (const { y, m } of months) {
      const from = D.monthStart(y, m), to = D.monthEnd(y, m);
      const list = crew.filter((c) => store.overlapsPeriod(c, from, to));
      let total = 0, incomplete = false;
      const rows = list.map((c, i) => {
        const o = otMonth(c, y, m);
        if (o.incomplete) incomplete = true;
        const excess = o.regularOT - o.fixed;
        total += o.payable;
        csv.push([monLong(y, m), i + 1, c.name, rankDuring(c, from, to), c.payrollNo || '', o.incomplete ? '' : hrsInt(o.regularOT), '-', hrsInt(o.fixed), o.incomplete ? '' : hrsInt(excess), o.incomplete ? '' : hrsInt(o.holidayOT), o.incomplete ? 'Incomplete or planned' : hrsInt(o.payable)]);
        return `<tr><td class="c">${i + 1}</td><td>${esc(c.name)}${o.incomplete ? '<br><span class="sm">Incomplete or planned</span>' : ''}</td><td class="c">${esc(rankDuring(c, from, to))}</td><td class="c">${esc(c.payrollNo || '')}</td><td class="num">${o.incomplete ? '—' : hrsInt(o.regularOT) + ' Hrs.'}</td><td class="num">- Hrs.</td><td class="num">${hrsInt(o.fixed)} Hrs.</td><td class="num">${o.incomplete ? '—' : hrsInt(excess) + ' Hrs.'}</td><td class="num">${o.incomplete ? '—' : hrsInt(o.holidayOT) + ' Hrs.'}</td><td class="num">${o.incomplete ? '—' : hrsInt(o.payable) + ' Hrs.'}</td></tr>`;
      }).join('');
      pages.push(`
        <div class="isf-ots-head">${logo()}<h1>Crew Overtime Summary</h1><b>${esc(monLong(y, m))}</b></div>
        <div class="isf-ots-ship"><span>Name of ship:</span><b class="v">${esc(V().name || '')}</b><span>Flag of ship:</span><b class="v">${esc(V().flag || '')}</b><span>IMO number:</span><b class="v">${esc(V().imo || '')}</b>
          <span></span><span></span><span></span><span></span><span>OT Month End Date:</span><b class="v">${D.daysIn(y, m)}</b></div>
        <table class="isf-tbl"><thead><tr><th style="width:4%">No.</th><th style="width:22%">Name</th><th style="width:14%">Position</th><th style="width:10%">Pay No.</th><th>Total Hours</th><th>Weekend Compensation</th><th>Fixed Overtime</th><th>Excess Overtime</th><th>Holiday</th><th>Total Overtime</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="10" class="none">No seafarers on board in this month.</td></tr>'}</tbody></table>
        <div class="isf-ots-total"><span>TOTAL:</span><b>${incomplete ? 'Incomplete records' : hrsInt(total)}</b></div>
        <div class="isf-remarks"><span>Remarks:</span><span class="line"></span></div><div class="isf-rule"></div>
        <div class="isf-ots-signs"><div><b>Signature of C/Of:</b><span class="line"></span></div><div><b>Signature of Master:</b><span class="line"></span></div></div>
        ${foot()}`);
    }
    return { title: 'Crew Overtime Summary', file: 'crew-overtime-summary', orientation: 'landscape', isf: true, csv, pages };
  }

  function noData(title, txt) {
    return `<div class="isf-head"><div class="isf-title">${logo()}<h1>${esc(title)}</h1><b>Navium CrewTime</b></div>${shipBlock()}</div><p class="none">${esc(txt)}</p>${foot()}`;
  }

  NV.ISF = { ncDetailed, ncSummary, otRestRecord, hoursOfRest, otSummary, rankLabel, rankDuring, regimeDuring };
})();
