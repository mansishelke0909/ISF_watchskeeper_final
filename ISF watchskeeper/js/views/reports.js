/* Navium — Reports */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;

  const TYPES = [
    { k: 'hours', cat: 'CrewTime reports', name: 'Record of Hours of Rest', desc: 'IMO/ILO record per seafarer, per month — shaded half-hours, rest in any 24 h / 7 days, signatures', icon: 'clock' },
    { k: 'nc', cat: 'CrewTime reports', name: 'Potential Non-Conformities - Detailed', desc: 'Every non-conformity with date, name / rank and comment; future days in italics', icon: 'alert' },
    { k: 'ncsum', cat: 'CrewTime reports', name: 'Non-Conformities Summary', desc: 'Work on days with findings, watchkeepers and others', icon: 'chart' },
    { k: 'listing', cat: 'Crew reports', name: 'Hours Record Listing', desc: 'Monthly totals of work and rest per crew member', icon: 'list' },
    { k: 'rank', cat: 'Schedule reports', name: 'Rank Schedule', desc: 'Table of shipboard working arrangements', icon: 'table' },
    { k: 'blank', cat: 'Schedule reports', name: 'Blank Rank Schedule', desc: 'Blank working arrangements form for manual completion', icon: 'file' },
    { k: 'ot', cat: 'CrewTime reports', name: 'Individual Monthly Overtime / Rest Record', desc: 'Shaded half-hours with normal, worked and overtime hours, rest, overtime pay and signatures', icon: 'dollar' },
    { k: 'otsum', cat: 'CrewTime reports', name: 'Crew Overtime Summary', desc: 'Total, fixed, excess, holiday and total overtime per seafarer, with C/O and Master signatures', icon: 'chart' },
    { k: 'att', cat: 'Attendance', name: 'Attendance Register', desc: 'Check-in, breaks and check-out per crew member, per month', icon: 'clipboard' },
  ];
  const T0 = D.parts(D.today());
  const st = { type: 'hours', sy: T0.y, sm: T0.m, ey: T0.y, em: T0.m, sel: null, q: '', rank: '', group: false, all: false };

  NV.views.reports = (params, query = {}) => {
    NV.setTitle('Reports', 'Generate, print and export official records');
    if (query.type && TYPES.some((t) => t.k === query.type)) st.type = query.type;
    if (query.y !== undefined && query.m !== undefined) { st.sy = st.ey = +query.y; st.sm = st.em = +query.m; }
    if (query.crew && store.crew(query.crew) && NV.canSee(query.crew)) { st.sel = new Set([query.crew]); st.all = true; }

    const solo = !NV.seesAll();
    if (solo && NV.auth.user.crewId) { st.sel = new Set([NV.auth.user.crewId]); st.all = true; }
    // crew see only the reports about their own record
    const meCrew = solo ? store.crew(NV.auth.user.crewId) : null;
    const shownTypes = solo ? TYPES.filter((t) => ['hours', 'nc', 'att'].includes(t.k) || (t.k === 'ot' && meCrew?.overtimeEnabled)) : TYPES;
    if (!shownTypes.some((t) => t.k === st.type)) st.type = shownTypes[0]?.k || 'hours';
    const root = NV.mount(`
      <div class="card mb"><div class="card-h"><h3>1. Choose a report</h3></div>
        <div class="card-b"><div class="report-types" data-types></div></div></div>
      <div class="grid ${solo ? 'rp-solo' : 'lay-main-aside'}">
        <div class="card" ${solo ? 'hidden' : ''}>
          <div class="card-h"><h3>2. Select crew</h3><span class="sub" data-selcount></span></div>
          <div class="toolbar" style="margin:0;border:0;border-bottom:1px solid var(--border);border-radius:0;box-shadow:none">
            <div class="input-icon" style="width:220px">${icon('search')}<input type="search" placeholder="Name" data-q value="${esc(st.q)}"></div>
            <select data-rank style="width:170px">${NV.options(store.ranksSorted(), st.rank, { blank: 'All ranks' })}</select>
            <label class="check small"><input type="checkbox" data-group ${st.group ? 'checked' : ''}>Group by rank</label>
            <label class="check small"><input type="checkbox" data-all ${st.all ? 'checked' : ''}>Show all crew</label>
          </div>
          <div class="table-wrap" data-crew style="max-height:520px;overflow:auto"></div>
        </div>
        <div class="card sticky-aside">
          <div class="card-h"><h3>${solo ? '2' : '3'}. Report dates</h3></div>
          <div class="card-b stack" style="gap:14px">
            <div class="field"><label>Start</label><div class="row" style="flex-wrap:nowrap"><select data-sm>${NV.monthOptions(st.sm)}</select><select data-sy style="width:96px">${NV.yearOptions(st.sy)}</select></div></div>
            <div class="field"><label>End</label><div class="row" style="flex-wrap:nowrap"><select data-em>${NV.monthOptions(st.em)}</select><select data-ey style="width:96px">${NV.yearOptions(st.ey)}</select></div></div>
            <div class="row" style="gap:6px">
              <button class="btn xs" data-preset="this">This month</button><button class="btn xs" data-preset="last">Last month</button><button class="btn xs" data-preset="q">Last 3 months</button>
            </div>
            <div class="small muted" data-hint></div>
            <button class="btn primary" data-gen style="height:42px">${icon('eye')}Generate report</button>
          </div>
        </div>
      </div>`);
    const $ = (s) => root.querySelector(s);

    const range = () => ({ from: D.monthStart(st.sy, st.sm), to: D.monthEnd(st.ey, st.em) });
    const visibleCrew = () => {
      const { from, to } = range();
      let list = store.crewSorted();
      if (!st.all) list = list.filter((c) => store.overlapsPeriod(c, from, to));
      if (st.rank) list = list.filter((c) => c.rankId === st.rank);
      if (st.q.trim()) list = list.filter((c) => c.name.toLowerCase().includes(st.q.trim().toLowerCase()));
      if (st.group) list.sort((a, b) => (store.rank(a.rankId)?.order ?? 999) - (store.rank(b.rankId)?.order ?? 999) || a.name.localeCompare(b.name));
      return list;
    };

    function drawTypes() {
      $('[data-types]').innerHTML = shownTypes.map((t) => `<button class="rtype ${st.type === t.k ? 'on' : ''}" data-type="${t.k}">
        <span class="ri">${icon(t.icon)}</span><span><span class="cat">${t.cat}</span><b>${t.name}</b><small>${t.desc}</small></span></button>`).join('');
      const hints = {
        hours: 'One page per seafarer per month on board (IMO/ILO format).', nc: 'Every non-conforming day in the period; future days appear in italics.',
        ncsum: 'One page per month; one row per seafarer, split into watchkeepers and others.', listing: 'One row per crew member per month.',
        rank: 'Uses the current schedules — dates are not used.', blank: 'Dates are not used.',
        ot: 'One page per seafarer per month on board.', otsum: 'One page per month; one row per seafarer on board.',
        att: 'One page per crew member per month with attendance records.',
      };
      $('[data-hint]').innerHTML = icon('info') + ' ' + hints[st.type];
    }
    function drawCrew() {
      const list = visibleCrew();
      if (!st.sel) st.sel = new Set(list.map((c) => c.id));
      const { from, to } = range();
      const allOn = list.length && list.every((c) => st.sel.has(c.id));
      let lastRank = null;
      $('[data-crew]').innerHTML = list.length ? `<table class="tbl compact">
        <thead><tr><th style="width:40px"><input type="checkbox" data-checkall ${allOn ? 'checked' : ''} aria-label="Select all"></th><th>Name</th><th>Rank</th><th>Start date</th><th>End date</th><th class="center">WK</th><th class="center">OT</th></tr></thead>
        <tbody>${list.map((c) => {
          const t = (c.terms || []).find((x) => x.from <= to && x.to >= from) || store.currentTerm(c);
          let grp = '';
          if (st.group && c.rankId !== lastRank) { lastRank = c.rankId; grp = `<tr><td colspan="7" style="background:var(--surface-3);font-weight:700;font-size:12px">${esc(store.rankName(c.rankId))}</td></tr>`; }
          return grp + `<tr class="clickable" data-cid="${c.id}"><td><input type="checkbox" ${st.sel.has(c.id) ? 'checked' : ''} aria-label="Select ${esc(c.name)}"></td>
            <td><b>${esc(c.name)}</b></td><td>${esc(store.rankName(c.rankId))}</td>
            <td class="nowrap">${esc(D.fmt(t?.from))}</td><td class="nowrap">${esc(D.fmt(t?.to))}</td>
            <td class="center">${c.watchkeeper ? icon('check') : ''}</td><td class="center">${c.overtimeEnabled ? icon('check') : ''}</td></tr>`;
        }).join('')}</tbody></table>` : `<div class="empty"><p>No crew on board in the selected period. Tick <b>Show all crew</b> to see everyone.</p></div>`;
      const n = list.filter((c) => st.sel.has(c.id)).length;
      $('[data-selcount]').textContent = `${n} of ${list.length} selected`;
    }
    const redraw = () => { drawTypes(); drawCrew(); };

    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-type]');
      if (t) { st.type = t.dataset.type; drawTypes(); return; }
      if (e.target.matches('[data-checkall]')) {
        const list = visibleCrew();
        list.forEach((c) => (e.target.checked ? st.sel.add(c.id) : st.sel.delete(c.id)));
        drawCrew(); return;
      }
      const tr = e.target.closest('[data-cid]');
      if (tr) { const id = tr.dataset.cid; st.sel.has(id) ? st.sel.delete(id) : st.sel.add(id); drawCrew(); return; }
      const p = e.target.closest('[data-preset]');
      if (p) {
        const T = D.parts(D.today());
        let s = { y: T.y, m: T.m }, en = { y: T.y, m: T.m };
        const back = (o, k) => { let y = o.y, m = o.m - k; while (m < 0) { m += 12; y--; } return { y, m }; };
        if (p.dataset.preset === 'last') s = en = back(T, 1);
        if (p.dataset.preset === 'q') { s = back(T, 2); }
        Object.assign(st, { sy: s.y, sm: s.m, ey: en.y, em: en.m });
        ['sy', 'sm', 'ey', 'em'].forEach((k) => ($(`[data-${k}]`).value = st[k]));
        drawCrew(); return;
      }
      if (e.target.closest('[data-gen]')) generate();
    });
    root.addEventListener('input', (e) => {
      const d = e.target.dataset;
      if ('q' in d) st.q = e.target.value;
      else if ('rank' in d) st.rank = e.target.value;
      else if ('group' in d) st.group = e.target.checked;
      else if ('all' in d) st.all = e.target.checked;
      else for (const k of ['sy', 'sm', 'ey', 'em']) if (k in d) st[k] = +e.target.value;
      if (!('checkall' in d) && e.target.type !== 'checkbox' || 'group' in d || 'all' in d) drawCrew();
    });

    function generate() {
      if (st.sy * 12 + st.sm > st.ey * 12 + st.em) return NV.toast('The start month must be before the end month', 'error');
      const months = D.monthsBetween(st.sy, st.sm, st.ey, st.em);
      if (months.length > 24) return NV.toast('Please choose a period of 24 months or less', 'error');
      const ids = visibleCrew().filter((c) => st.sel.has(c.id)).map((c) => c.id);
      if (!ids.length && st.type !== 'blank') return NV.toast('Select at least one crew member', 'error');
      const crew = ids.map(store.crew);
      const rep = BUILD[st.type](crew, months, st.group);
      NV.openReport(rep);
    }

    redraw();
    if (query.crew && store.crew(query.crew)) setTimeout(generate, 50);
  };

  /* ======================================================================
     REPORT BUILDERS → { title, file, orientation, pages:[html], csv:[[...]] }
     ====================================================================== */
  const V = () => store.data.vessel;
  const regName = () => NV.regimeLabel();
  const periodLabel = (months) => months.length === 1 ? D.monthLabel(months[0].y, months[0].m) : `${D.monthLabel(months[0].y, months[0].m)} – ${D.monthLabel(months.at(-1).y, months.at(-1).m)}`;
  const header = (title, sub, extra = []) => `<div class="rp-head"><img class="rp-logo" src="assets/logo.png" alt="Navium"><h2>${esc(title)}</h2><div class="rp-sub">${esc(sub)}</div></div>
    <div class="rp-meta">
      <div><b>Vessel:</b> ${esc(V().name)}</div><div><b>IMO no:</b> ${esc(V().imo)}</div><div><b>Flag:</b> ${esc(V().flag)}</div><div><b>Call sign:</b> ${esc(V().callSign)}</div>
      ${extra.map(([k, v]) => `<div><b>${esc(k)}:</b> ${esc(v)}</div>`).join('')}
    </div>`;
  const monthsOnboard = (c, months) => months.filter(({ y, m }) => store.overlapsPeriod(c, D.monthStart(y, m), D.monthEnd(y, m)));
  const groupRows = (crew, group, cols, rowFn) => {
    let last = null, out = '';
    for (const c of crew) {
      if (group && c.rankId !== last) { last = c.rankId; out += `<tr class="grp"><td colspan="${cols}">${esc(store.rankName(c.rankId))}</td></tr>`; }
      out += rowFn(c);
    }
    return out;
  };
  const noData = (txt) => `<div class="rp-empty">${esc(txt)}</div>`;

  const BUILD = {
    hours: (crew, months) => NV.ISF.hoursOfRest(crew, months),
    nc: (crew, months) => NV.ISF.ncDetailed(crew, months),
    ncsum: (crew, months) => NV.ISF.ncSummary(crew, months),
    ot: (crew, months) => NV.ISF.otRestRecord(crew, months),
    otsum: (crew, months) => NV.ISF.otSummary(crew, months),
    att(crew, months) { return NV.attendanceReport(crew, months, header, noData); },
    hoursOld(crew, months) {
      const pages = [], csv = [['Name', 'Rank', 'Date', 'Work hrs', 'Rest hrs', 'Min rest any 24h', 'Rest 7 days', 'Watchkeeping', 'Other duties', 'Comment', 'Non-conformities', 'Exception', 'Excepted breaches']];
      const R = store.data.report;
      for (const c of crew) {
        for (const { y, m } of monthsOnboard(c, months)) {
          const ev = NV.evaluateMonth(c, y, m);
          let rows = '', tw = 0, tr = 0, nc = 0, xc = 0;
          for (const d of D.range(D.monthStart(y, m), D.monthEnd(y, m))) {
            const r = ev[d];
            const s = store.dayValue(c, d);
            const dl = `${+d.slice(8)} ${D.DOW[D.dow(d)]}`;
            if (r.off) { rows += `<tr><td class="c">${dl}</td><td colspan="48" class="c" style="color:#888">Not on board</td><td></td><td></td><td></td><td></td></tr>`; continue; }
            tw += r.work; tr += r.rest; if (r.ncs.length) nc++; if (r.excepted?.length) xc++;
            const cm = store.day(c.id, d)?.c || '';
            const exNote = r.excepted?.length ? `<div class="exc-flag">Excepted — ${esc(NV.EXCEPTIONS[r.exception].label)}: ${r.excepted.map((x) => esc(x.msg)).join('; ')}</div>` : r.exception === 'callout' ? '<div class="exc-flag">Call-out — compensatory rest required</div>' : '';
            const redNote = r.reduced ? '<div class="exc-flag">Reduced rest (STCW A-VIII/1 para 4)</div>' : '';
            rows += `<tr ${r.ncs.length ? 'class="bad"' : r.excepted?.length ? 'class="exc"' : ''}><td class="c nowrap">${dl}</td>${Array.from(s).map((x) => `<td class="h ${x === '2' ? 'w' : x === '1' ? 'd' : ''}"></td>`).join('')}
              <td class="num">${NV.hrs(r.rest24)}</td><td class="num">${NV.hrs(r.rest7)}</td><td class="num">${NV.hrs(r.work)}</td>
              <td>${esc(cm)}${r.ncs.length ? `<div class="nc-flag">${r.ncs.map((x) => esc(x.msg)).join('<br>')}</div>` : ''}${exNote}${redNote}</td></tr>`;
            csv.push([c.name, store.rankName(c.rankId), d, r.work, r.rest, r.rest24, r.rest7, S.rangesText(s, (x) => x === '2'), S.rangesText(s, (x) => x === '1'), cm, r.ncs.map((x) => x.msg).join('; '), r.exception ? NV.EXCEPTIONS[r.exception].label : '', r.excepted?.map((x) => x.msg).join('; ') || '']);
          }
          pages.push(`${header(R.title, `Seafarer hours of rest — ${D.monthLabel(y, m)}`, [
            ['Seafarer', c.name], ['Position / rank', store.rankName(c.rankId)], ['Watchkeeper', c.watchkeeper ? 'Yes' : 'No'], ['Regime', regName()],
            ['Date of birth', c.dob ? D.fmt(c.dob) + ((NV.ageOn(c, D.monthEnd(y, m)) ?? 99) < 18 ? ' (under 18 — MLC young seafarer)' : '') : '—'], ['Payroll no', c.payrollNo || '—'], ['', ''], ['', ''],
          ])}
            <table class="hr-grid"><thead><tr><th rowspan="2" style="width:48px">Date</th>${Array.from({ length: 24 }, (_, h) => `<th colspan="2" class="hh">${h}</th>`).join('')}<th rowspan="2" style="width:52px">Rest in any 24h</th><th rowspan="2" style="width:52px">Rest in 7 days</th><th rowspan="2" style="width:40px">Work hrs</th><th rowspan="2">Comments</th></tr>
            <tr>${Array.from({ length: 48 }, () => '<th class="hh" style="height:0;padding:0"></th>').join('')}</tr></thead>
            <tbody>${rows}<tr class="tot"><td class="c">Total</td><td colspan="48">${nc ? `<span class="nc-flag">${nc} day(s) with non-conformities</span>` : 'No non-conformities'}${xc ? ` · <span class="exc-flag" style="display:inline">${xc} excepted day(s) (emergency / drill / operational — STCW A-VIII/1 para 3)</span>` : ''}</td><td></td><td></td><td class="num">${NV.hrs(tw)}</td><td>Rest: ${NV.hrs(tr)} hrs</td></tr></tbody></table>
            <div class="rp-note">Shaded cells = hours of work (dark: watchkeeping, teal: other duties). White = rest. Limits applied: ${esc(regName())}.</div>
            <div class="rp-note">${esc(R.footer)}</div>
            ${(() => { const sg = store.sig(c.id, `${y}-${String(m + 1).padStart(2, '0')}`); const e = (x) => `signed electronically by @${esc(x.by)} on ${esc(D.fmt(x.at.slice(0, 10)))}`; return `<div class="sig"><div>${esc(R.sig1)} — ${sg.master ? e(sg.master) : 'name &amp; signature'}</div><div>${esc(R.sig2)} — ${sg.seafarer ? e(sg.seafarer) : 'signature'}</div></div>`; })()}`);
        }
      }
      return { title: 'Hours Record', file: 'hours-record', orientation: 'landscape', pages: pages.length ? pages : [header('Hours Record', periodLabel(months)) + noData('No selected crew member was on board during this period.')], csv };
    },

    ncOld(crew, months, group) {
      const from = D.monthStart(months[0].y, months[0].m), to = D.monthEnd(months.at(-1).y, months.at(-1).m);
      const csv = [['Name', 'Rank', 'Date', 'Status', 'Non-conformity', 'Min rest any 24h', 'Rest 7 days', 'Work hrs', 'Comment']];
      let total = 0, excTotal = 0;
      const body = groupRows(crew, group, 7, (c) => {
        const ev = NV.evaluate(c, from, to);
        return Object.entries(ev).filter(([, r]) => !r.off && (r.ncs.length || r.excepted?.length)).map(([d, r]) => {
          const isExc = !r.ncs.length;
          if (isExc) excTotal++; else total++;
          const list = isExc ? r.excepted : r.ncs;
          const status = isExc ? `Excepted — ${NV.EXCEPTIONS[r.exception].label}` : 'Non-conformity';
          const cm = store.day(c.id, d)?.c || '';
          csv.push([c.name, store.rankName(c.rankId), d, status, list.map((x) => x.msg).join('; '), r.rest24, r.rest7, r.work, cm]);
          return `<tr ${isExc ? 'class="exc"' : ''}><td>${esc(c.name)}</td><td>${esc(store.rankName(c.rankId))}</td><td class="nowrap">${esc(D.fmt(d))}</td><td class="${isExc ? 'exc-flag' : 'nc-flag'}">${isExc ? `<b>${esc(status)}</b><br>` : ''}${list.map((x) => esc(x.msg)).join('<br>')}</td><td class="num">${NV.hrs(r.rest24)}</td><td class="num">${NV.hrs(r.rest7)}</td><td>${esc(cm)}</td></tr>`;
        }).join('');
      });
      return {
        title: 'Non-Conformities', file: 'non-conformities', orientation: 'landscape', csv,
        pages: [`${header('Non-Conformities Report', periodLabel(months), [['Regime', regName()], ['Crew', crew.length], ['NC days', total], ['Excepted days', excTotal]])}
          ${total || excTotal ? `<table><thead><tr><th>Name</th><th>Rank</th><th>Date</th><th>Non-conformity</th><th>Min rest 24h</th><th>Rest 7 days</th><th>Comment</th></tr></thead><tbody>${body}</tbody></table>
          <div class="rp-note">Excepted days are emergencies, drills or overriding operational conditions (STCW A-VIII/1 para 3, MLC A2.3 para 14). They are recorded but not counted as non-conformities; adequate rest must be provided afterwards.</div>` : noData('No non-conformities for the selected crew in this period.')}`],
      };
    },

    ncsumOld(crew, months, group) {
      const from = D.monthStart(months[0].y, months[0].m), to = D.monthEnd(months.at(-1).y, months.at(-1).m);
      const sums = crew.map((c) => NV.ncSummary(c, from, to));
      const used = new Set(sums.flatMap((x) => Object.keys(x.byCode)));
      const codes = Object.keys(NV.NC_SHORT).filter((k) => used.has(k) || ['R24', 'R7', 'PER', 'LONG', 'INT'].includes(k));
      const csv = [['Name', 'Rank', 'Days on board', 'NC days', 'Excepted days', 'Compliance %', ...codes.map((k) => NV.NC_SHORT[k])]];
      let tDays = 0, tNc = 0, tExc = 0;
      const tot = {};
      const body = groupRows(crew, group, 6 + codes.length, (c) => {
        const s = sums[crew.indexOf(c)];
        tDays += s.days; tNc += s.ncDays; tExc += s.exceptedDays;
        codes.forEach((k) => (tot[k] = (tot[k] || 0) + (s.byCode[k] || 0)));
        const pct = s.days ? Math.round(((s.days - s.ncDays) / s.days) * 1000) / 10 : '—';
        csv.push([c.name, store.rankName(c.rankId), s.days, s.ncDays, s.exceptedDays, pct, ...codes.map((k) => s.byCode[k] || 0)]);
        return `<tr ${s.ncDays ? 'class="bad"' : ''}><td>${esc(c.name)}</td><td>${esc(store.rankName(c.rankId))}</td><td class="num">${s.days}</td><td class="num">${s.ncDays}</td><td class="num">${s.exceptedDays || ''}</td><td class="num">${pct}${s.days ? '%' : ''}</td>${codes.map((k) => `<td class="num">${s.byCode[k] || ''}</td>`).join('')}</tr>`;
      });
      return {
        title: 'NC Summary', file: 'nc-summary', orientation: 'landscape', csv,
        pages: [`${header('Non-Conformity Summary', periodLabel(months), [['Regime', regName()], ['Crew', crew.length], ['Crew-days', tDays], ['Overall compliance', tDays ? Math.round(((tDays - tNc) / tDays) * 1000) / 10 + '%' : '—']])}
          <table><thead><tr><th>Name</th><th>Rank</th><th>Days on board</th><th>NC days</th><th>Excepted days</th><th>Compliance</th>${codes.map((k) => `<th title="${esc(NV.NC_TEXT[k])}">${NV.NC_SHORT[k]}</th>`).join('')}</tr></thead>
          <tbody>${body}<tr class="tot"><td colspan="2">Total</td><td class="num">${tDays}</td><td class="num">${tNc}</td><td class="num">${tExc || ''}</td><td></td>${codes.map((k) => `<td class="num">${tot[k] || ''}</td>`).join('')}</tr></tbody></table>
          <div class="rp-note">${codes.map((k) => `<b>${NV.NC_SHORT[k]}</b>: ${esc(NV.NC_TEXT[k].replace(/\{lim\}/, 'limit').replace(/ \(\{val\} hrs\)/, ''))}`).join(' · ')}</div>`],
      };
    },

    listing(crew, months, group) {
      const csv = [['Name', 'Rank', 'Month', 'Days on board', 'Total work', 'Total rest', 'Avg work/day', 'Max work day', 'Min rest any 24h', 'NC days', 'Signed off', 'Assessment']];
      const body = groupRows(crew, group, 12, (c) => monthsOnboard(c, months).map(({ y, m }) => {
        const ev = Object.values(NV.evaluateMonth(c, y, m)).filter((r) => !r.off);
        const tw = ev.reduce((a, r) => a + r.work, 0), tr = ev.reduce((a, r) => a + r.rest, 0);
        const mx = Math.max(0, ...ev.map((r) => r.work)), mn = Math.min(24, ...ev.map((r) => r.rest24));
        const nc = ev.filter((r) => r.ncs.length).length;
        const incomplete = ev.some((r) => r.unknown > 0 || r.dq || r.regulatoryPending) || D.monthEnd(y, m) >= NV.CT.localDateOf(NV.CT.nowMin());
        const lk = store.isLocked(c.id, D.monthStart(y, m));
        const rank = NV.ISF.rankDuring(c, D.monthStart(y, m), D.monthEnd(y, m)).replace(/^\d+\.\s*/, '');
        csv.push([c.name, rank, D.monthLabel(y, m), ev.length, incomplete ? '' : tw, incomplete ? '' : tr, incomplete ? '' : ev.length ? NV.hrs(tw / ev.length) : 0, incomplete ? '' : mx, incomplete ? '' : mn, nc, lk ? 'Yes' : 'No', incomplete ? 'Incomplete or pending' : 'Assessed']);
        return `<tr ${nc ? 'class="bad"' : ''}><td>${esc(c.name)}</td><td>${esc(rank)}</td><td>${D.monthLabel(y, m)}</td><td class="num">${ev.length}</td><td class="num">${incomplete ? '—' : NV.hrs(tw)}</td><td class="num">${incomplete ? '—' : NV.hrs(tr)}</td><td class="num">${incomplete ? '—' : ev.length ? NV.hrs(tw / ev.length) : '—'}</td><td class="num">${incomplete ? '—' : NV.hrs(mx)}</td><td class="num">${incomplete ? '—' : NV.hrs(mn)}</td><td class="num">${nc}</td><td class="c">${lk ? 'Yes' : '—'}</td><td>${incomplete ? 'Incomplete or pending' : 'Assessed'}</td></tr>`;
      }).join(''));
      return {
        title: 'Hours Record Listing', file: 'hours-listing', orientation: 'landscape', csv,
        pages: [`${header('Hours Record Listing', periodLabel(months), [['Profiles during period', NV.ISF.regimeDuring(D.monthStart(months[0].y, months[0].m), D.monthEnd(months.at(-1).y, months.at(-1).m))], ['Crew', crew.length], ['Generated', D.fmt(D.today())], ['', '']])}
          <table><thead><tr><th>Name</th><th>Rank</th><th>Month</th><th>Days on board</th><th>Total work</th><th>Total rest</th><th>Avg work / day</th><th>Max work day</th><th>Min rest any 24h</th><th>NC days</th><th>Signed off</th><th>Assessment</th></tr></thead><tbody>${body || '<tr><td colspan="12" class="c">No data</td></tr>'}</tbody></table>`],
      };
    },

    rank(crew, months, group) {
      const csv = [['Position / Rank', 'Name', 'Sea watchkeeping', 'Sea other duties', 'Port watchkeeping', 'Port other duties', 'Rest at sea', 'Rest in port']];
      const P = NV.rules();
      const body = groupRows(crew, false, 8, (c) => {
        const sea = store.defaultSchedule(c), port = store.portSchedule(c);
        const cells = [S.rangesText(sea, (x) => x === '2'), S.rangesText(sea, (x) => x === '1'), S.rangesText(port, (x) => x === '2'), S.rangesText(port, (x) => x === '1')];
        csv.push([store.rankName(c.rankId), c.name, ...cells, S.rest(sea), S.rest(port)]);
        return `<tr><td><b>${esc(store.rankName(c.rankId))}</b><br>${esc(c.name)}</td>${cells.map((x) => `<td>${esc(x)}</td>`).join('')}<td class="num">${NV.hrs(S.rest(sea))}</td><td class="num">${NV.hrs(S.rest(port))}</td><td>${c.watchkeeper ? 'Watchkeeper' : ''}</td></tr>`;
      });
      return { title: 'Rank Schedule', file: 'rank-schedule', orientation: 'landscape', csv, pages: [rankPage(body, P)] };
    },

    blank(crew) {
      const names = crew.length ? crew.map((c) => store.rankName(c.rankId)) : store.ranksSorted().map((r) => r.name);
      const body = [...names, '', '', '', ''].map((n) => `<tr style="height:30px"><td><b>${esc(n)}</b></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>`).join('');
      return { title: 'Blank Rank Schedule', file: 'blank-rank-schedule', orientation: 'landscape', csv: [['Position / Rank'], ...names.map((n) => [n])], pages: [rankPage(body, NV.rules())] };
    },

    otOld(crew, months) {
      const pages = [], csv = [['Name', 'Rank', 'Date', 'Day type', 'Holiday', 'Hours worked', 'Basic hours', 'Overtime']];
      const eligible = crew.filter((c) => c.overtimeEnabled);
      for (const c of eligible) {
        for (const { y, m } of monthsOnboard(c, months)) {
          const r = NV.overtimeMonth(c, y, m);
          r.rows.forEach((x) => csv.push([c.name, store.rankName(c.rankId), x.date, x.type, x.holiday, x.worked, x.basic, x.ot]));
          pages.push(`${header('Overtime Record', D.monthLabel(y, m), [['Seafarer', c.name], ['Rank', store.rankName(c.rankId)], ['Payroll no', c.payrollNo || '—'], ['Hourly rate', NV.money(r.rate, r.currency)]])}
            <table><thead><tr><th>Date</th><th>Day</th><th>Day type</th><th>Hours worked</th><th>Basic hours</th><th>Overtime</th></tr></thead><tbody>
            ${r.rows.map((x) => `<tr><td class="nowrap">${esc(D.fmt(x.date))}</td><td class="c">${D.DOW[D.dow(x.date)]}</td><td>${esc(x.type)}${x.holiday ? ' — ' + esc(x.holiday) : ''}</td><td class="num">${NV.hrs(x.worked)}</td><td class="num">${NV.hrs(x.basic)}</td><td class="num">${x.ot ? NV.hrs(x.ot) : ''}</td></tr>`).join('')}
            <tr class="tot"><td colspan="3">Totals (${r.days} days on board)</td><td class="num">${NV.hrs(r.worked)}</td><td class="num">${NV.hrs(r.basicTotal)}</td><td class="num">${NV.hrs(r.overtime)}</td></tr>
            </tbody></table>
            <table style="width:50%;margin-top:10px;margin-left:auto"><tbody>
              <tr><td>Total overtime hours</td><td class="num">${NV.hrs(r.overtime)}</td></tr>
              <tr><td>Less fixed overtime (pro-rated ${r.days}/${D.daysIn(y, m)} days)</td><td class="num">${NV.hrs(r.fixed)}</td></tr>
              <tr><td>Overtime payable</td><td class="num">${NV.hrs(r.billable)}</td></tr>
              <tr><td>Hourly rate</td><td class="num">${esc(NV.money(r.rate, r.currency))}</td></tr>
              <tr class="tot"><td>Overtime amount</td><td class="num">${esc(NV.money(r.amount, r.currency))}</td></tr>
              <tr><td>Public holidays worked</td><td class="num">${r.holidaysWorked}</td></tr>
              <tr><td>Sundays (weekly rest day) worked</td><td class="num">${r.sundaysWorked}</td></tr>
            </tbody></table>
            <div class="rp-note">MLC: work performed on the weekly rest day or on public holidays is compensated by overtime or a day off in lieu.</div>
            <div class="sig"><div>Master — signature</div><div>Seafarer — signature</div></div>`);
        }
      }
      const skipped = crew.length - eligible.length;
      return {
        title: 'Overtime', file: 'overtime', orientation: 'portrait', csv,
        pages: pages.length ? pages : [header('Overtime Record', periodLabel(months)) + noData(skipped ? 'None of the selected crew have overtime enabled (Crew Details → Overtime enabled).' : 'No data for this period.')],
      };
    },

    otsumOld(crew, months, group) {
      const eligible = crew.filter((c) => c.overtimeEnabled);
      const csv = [['Name', 'Rank', 'Month', 'Days', 'Hours worked', 'Overtime hrs', 'Fixed OT', 'Payable OT', 'Rate', 'Currency', 'Amount']];
      const totals = {};
      const body = groupRows(eligible, group, 10, (c) => monthsOnboard(c, months).map(({ y, m }) => {
        const r = NV.overtimeMonth(c, y, m);
        totals[r.currency] = (totals[r.currency] || 0) + r.amount;
        csv.push([c.name, store.rankName(c.rankId), D.monthLabel(y, m), r.days, r.worked, r.overtime, r.fixed, r.billable, r.rate, r.currency, Math.round(r.amount * 100) / 100]);
        return `<tr><td>${esc(c.name)}</td><td>${esc(store.rankName(c.rankId))}</td><td>${D.monthLabel(y, m)}</td><td class="num">${r.days}</td><td class="num">${NV.hrs(r.worked)}</td><td class="num">${NV.hrs(r.overtime)}</td><td class="num">${NV.hrs(r.fixed)}</td><td class="num">${NV.hrs(r.billable)}</td><td class="num">${esc(NV.money(r.rate, r.currency))}</td><td class="num"><b>${esc(NV.money(r.amount, r.currency))}</b></td></tr>`;
      }).join(''));
      return {
        title: 'Overtime Summary', file: 'overtime-summary', orientation: 'landscape', csv,
        pages: [`${header('Overtime Summary', periodLabel(months), [['Crew with overtime', eligible.length], ['Generated', D.fmt(D.today())], ['', ''], ['', '']])}
          ${eligible.length ? `<table><thead><tr><th>Name</th><th>Rank</th><th>Month</th><th>Days</th><th>Hours worked</th><th>Overtime</th><th>Fixed OT</th><th>Payable OT</th><th>Rate</th><th>Amount</th></tr></thead>
          <tbody>${body}${Object.entries(totals).map(([cur, v]) => `<tr class="tot"><td colspan="9">Total (${esc(cur)})</td><td class="num">${esc(NV.money(v, cur))}</td></tr>`).join('')}</tbody></table>` : noData('None of the selected crew have overtime enabled.')}`],
      };
    },
  };

  function rankPage(body, P) {
    const lim = [P.minRest24 && `minimum ${P.minRest24} hrs rest in any 24 hrs`, P.minRest7d && `${P.minRest7d} hrs rest in any 7 days`, P.maxWork24 && `maximum ${P.maxWork24} hrs work in any 24 hrs`, P.maxWork7d && `${P.maxWork7d} hrs work in any 7 days`].filter(Boolean).join(', ');
    return `${header('Table of Shipboard Working Arrangements', 'Format in accordance with the IMO/ILO Guidelines for the development of tables of seafarers’ shipboard working arrangements', [['Port of registry', V().port], ['Company', V().company], ['Latest update', D.fmt(D.today())], ['Regime', regName()]])}
      <table><thead>
        <tr><th rowspan="2">Position / Rank</th><th colspan="2">Scheduled daily work hours at sea</th><th colspan="2">Scheduled daily work hours in port</th><th colspan="2">Total daily rest hours</th><th rowspan="2">Comments</th></tr>
        <tr><th>Watchkeeping (from – to)</th><th>Non-watchkeeping duties (from – to)</th><th>Watchkeeping (from – to)</th><th>Non-watchkeeping duties (from – to)</th><th>At sea</th><th>In port</th></tr>
      </thead><tbody>${body}</tbody></table>
      <div class="rp-note">The applicable national requirements and collective agreements: ${esc(lim || 'as configured')}. ${P.manila ? 'STCW Manila exceptions require an approved, applicable exception.' : ''} ${P.opa ? 'OPA 90: Regulatory Validation Pending.' : ''}</div>
      <div class="sig"><div>Master — signature</div><div>Date</div></div>`;
  }

  /* ======================================================================
     REPORT VIEWER
     ====================================================================== */
  NV.openReport = (rep) => {
    const pr = NV.$('#print-root');
    pr.innerHTML = `<div class="rv-bar">
        <button class="btn sm" data-rv="close">${icon('back')}Close</button>
        <h3>${esc(rep.title)} <span style="opacity:.6;font-weight:500;font-size:13px">· ${rep.pages.length} page${rep.pages.length === 1 ? '' : 's'}</span></h3>
        <button class="btn sm" data-rv="csv" ${rep.csv.length > 1 ? '' : 'disabled'}>${icon('download')}Export CSV</button>
        <button class="btn sm primary" data-rv="print">${icon('printer')}Print / Save PDF</button>
      </div>
      <div class="rv-pages">${rep.pages.map((p, i) => `<div class="page ${rep.orientation === 'portrait' ? 'portrait' : ''} ${rep.isf ? 'isf' : ''}">${rep.isf ? p.split('{{N}}').join(i + 1).split('{{T}}').join(rep.pages.length) : `${p}<div class="nv-foot"><span></span><span>Page ${i + 1} of ${rep.pages.length}</span></div>`}</div>`).join('')}</div>`;
    pr.hidden = false;
    document.body.style.overflow = 'hidden';
    let style = document.getElementById('nv-page-style');
    if (!style) { style = document.createElement('style'); style.id = 'nv-page-style'; document.head.appendChild(style); }
    style.textContent = `@media print { @page { size: A4 ${rep.orientation}; margin: 8mm; } }`;
    const close = () => { pr.hidden = true; pr.innerHTML = ''; document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    pr.querySelector('[data-rv=close]').onclick = close;
    pr.querySelector('[data-rv=csv]').onclick = () => {
      NV.download(`navium-${rep.file}-${D.today()}.csv`, '﻿' + NV.toCSV(rep.csv), 'text/csv;charset=utf-8');
      NV.toast('CSV exported');
    };
    pr.querySelector('[data-rv=print]').onclick = () => {
      document.body.classList.add('printing');
      const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      window.print();
      setTimeout(done, 1000);
    };
  };
})();
