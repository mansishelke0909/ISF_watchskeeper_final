/* Navium — Attendance: check-in, breaks and check-out
 *
 * Crew members (view-only accounts) may record their OWN attendance — the one change
 * their account is allowed to make. Administrators see everyone, can clock crew in/out
 * on their behalf, correct times, and copy an attendance record into the work-hours log.
 */
(function () {
  'use strict';
  const { D, S, esc, icon, store } = NV;
  const pad = (n) => String(n).padStart(2, '0');

  /* ---------- attendance helpers ---------- */
  const A = (NV.att = {
    status(rec) {
      if (!rec || !rec.in) return 'none';
      if (rec.out) return 'out';
      const b = (rec.breaks || []).at(-1);
      return b && !b.end ? 'break' : 'working';
    },
    breakMs(rec, until = Date.now()) {
      return (rec?.breaks || []).reduce((a, b) => a + Math.max(0, (b.end ? Date.parse(b.end) : until) - Date.parse(b.start)), 0);
    },
    workedMs(rec, now = Date.now()) {
      if (!rec?.in) return 0;
      const end = rec.out ? Date.parse(rec.out) : now;
      return Math.max(0, end - Date.parse(rec.in) - A.breakMs(rec, end));
    },
    time(iso, refDate) {
      if (!iso) return '—';
      const d = new Date(iso);
      const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      return `${pad(d.getHours())}:${pad(d.getMinutes())}${refDate && local !== refDate ? ' <span class="faint small">(+1)</span>' : ''}`;
    },
    dur(ms) { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)} h ${pad(m % 60)} m`; },
    hrs(ms) { return (Math.round(ms / 36e3) / 100).toFixed(2); },
    /** worked intervals [start, end] in ms (check-in → check-out minus breaks) */
    intervals(rec) {
      if (!rec?.in) return [];
      const end = rec.out ? Date.parse(rec.out) : Date.now();
      const brs = (rec.breaks || []).map((b) => [Date.parse(b.start), b.end ? Date.parse(b.end) : end]).sort((a, b) => a[0] - b[0]);
      const out = [];
      let cur = Date.parse(rec.in);
      for (const [bs, be] of brs) { if (bs > cur) out.push([cur, Math.min(bs, end)]); cur = Math.max(cur, be); }
      if (end > cur) out.push([cur, end]);
      return out;
    },
    /** convert a record into the 48 half-hour slots of a day ('1' = worked ≥ 15 min of the slot) */
    toSlots(date, rec) {
      const day0 = new Date(`${date}T00:00:00`).getTime();
      const iv = A.intervals(rec);
      let s = '';
      for (let i = 0; i < 48; i++) {
        const a = day0 + i * 18e5, b = a + 18e5;
        const ov = iv.reduce((t, [x, y]) => t + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
        s += ov >= 9e5 ? '1' : '0';
      }
      return s;
    },
    chip(st) {
      return {
        none: '<span class="chip"><span class="dot"></span>Not checked in</span>',
        working: '<span class="chip ok"><span class="dot"></span>Working</span>',
        break: '<span class="chip warn"><span class="dot"></span>On break</span>',
        out: '<span class="chip info"><span class="dot"></span>Checked out</span>',
      }[st];
    },
  });
  const nowISO = () => new Date().toISOString();
  const localISO = (date, hhmm) => new Date(`${date}T${hhmm}:00`).toISOString();
  const hhmm = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  /* ---------- punch actions (shared by the time clock and the admin board) ---------- */
  async function punch(crewId, action) {
    const T = D.today();
    const c = store.crew(crewId);
    const open = store.openAtt(crewId, T);
    const who = NV.auth.user.crewId === crewId ? 'self' : NV.auth.user.username;
    if (action === 'in') {
      if (open) return NV.toast('Already checked in', 'warn');
      if (store.att(crewId, T)?.out) return NV.toast('Already checked out today — an administrator can correct the record', 'warn');
      if (!store.onboard(c, T)) return NV.toast(`${c.name} is not on board today`, 'error');
      store.saveAtt(crewId, T, { in: nowISO(), out: null, breaks: [], note: '', by: who });
      NV.toast(`Checked in at ${hhmm(nowISO())}`);
      return;
    }
    if (!open) return NV.toast('Not checked in', 'warn');
    const rec = NV.clone(open.rec);
    const st = A.status(rec);
    if (action === 'break') {
      if (st !== 'working') return;
      rec.breaks.push({ start: nowISO(), end: null });
      store.saveAtt(crewId, open.date, rec);
      NV.toast('Break started');
    } else if (action === 'resume') {
      if (st !== 'break') return;
      rec.breaks.at(-1).end = nowISO();
      store.saveAtt(crewId, open.date, rec);
      NV.toast(`Back to work — break ${A.dur(Date.parse(rec.breaks.at(-1).end) - Date.parse(rec.breaks.at(-1).start))}`);
    } else if (action === 'out') {
      const ok = await NV.confirm(`Check out <b>${esc(c.name)}</b> now?<br><br>Checked in at <b>${A.time(rec.in)}</b> · worked <b>${A.dur(A.workedMs(rec))}</b> · breaks <b>${A.dur(A.breakMs(rec))}</b>${st === 'break' ? '<br><span class="small muted">The current break will be ended.</span>' : ''}`, { ok: 'Check out', title: 'Check out' });
      if (!ok) return;
      const t = nowISO();
      if (st === 'break') rec.breaks.at(-1).end = t;
      rec.out = t;
      store.saveAtt(crewId, open.date, rec);
      NV.toast(`Checked out at ${hhmm(t)} · ${A.dur(A.workedMs(rec))} worked`);
    }
  }

  /* ======================================================================
     VIEW
     ====================================================================== */
  const st = { date: null, hy: null, hm: null };

  NV.views.attendance = (params, query = {}) => {
    const T = D.today();
    const user = NV.auth.user;
    const me = user.crewId ? store.crew(user.crewId) : null;
    if (D.valid(query.date)) st.date = query.date;
    if (!st.date) st.date = T;
    if (st.hy === null) ({ y: st.hy, m: st.hm } = D.parts(T));
    NV.setTitle('Attendance', me ? `${me.name} · check in, breaks and check out` : 'Crew check-in, breaks and check-out');

    const root = NV.mount(`
      ${me ? `<div class="grid lay-side-main mb">
        <div class="card punch" data-punch></div>
        <div class="card"><div class="card-h"><h3 data-histhead></h3>
          <button class="icon-btn sm" data-hnav="-1" aria-label="Previous month">${icon('chevL')}</button>
          <button class="icon-btn sm" data-hnav="1" aria-label="Next month">${icon('chevR')}</button></div>
          <div class="card-b tight table-wrap" data-hist></div></div>
      </div>` : ''}
      <div class="card" ${me ? 'hidden' : ''}>
        <div class="card-h" style="flex-wrap:wrap">
          <h3>Crew attendance board</h3>
          <button class="icon-btn sm" data-dnav="-1" aria-label="Previous day">${icon('chevL')}</button>
          <input type="date" data-date value="${st.date}" class="input-sm" style="width:160px">
          <button class="icon-btn sm" data-dnav="1" aria-label="Next day">${icon('chevR')}</button>
          <button class="btn xs" data-today>Today</button>
          <button class="btn xs" data-csv>${icon('download')}Month CSV</button>
        </div>
        <div class="card-b" style="padding-bottom:0"><div class="att-sum" data-sum></div></div>
        <div class="card-b tight table-wrap" data-board></div>
      </div>
`);
    const $ = (s) => root.querySelector(s);

    /* ---------- my time clock ---------- */
    function renderPunch() {
      if (!me) return;
      const open = store.openAtt(me.id, T);
      const todayRec = store.att(me.id, T);
      const cur = open || (todayRec ? { date: T, rec: todayRec } : null);
      const rec = cur?.rec;
      const s = A.status(rec);
      const onboard = store.onboard(me, T);
      const btn = (act, cls, ic, label) => `<button class="btn lg ${cls}" data-punch-act="${act}">${icon(ic)}${label}</button>`;
      let actions = '';
      if (s === 'none') actions = onboard ? btn('in', 'primary', 'play', 'Check in') : `<div class="banner warn">${icon('info')}<span>You are not on board today, so attendance can't be recorded.</span></div>`;
      else if (s === 'working') actions = btn('break', 'warn-btn', 'clock', 'Start break') + btn('out', 'danger solid', 'back', 'Check out');
      else if (s === 'break') actions = btn('resume', 'primary', 'play', 'End break') + btn('out', 'danger solid', 'back', 'Check out');
      else actions = `<div class="banner ok">${icon('check')}<span>You checked out at <b>${A.time(rec.out)}</b>. Have a good rest!</span></div>`;

      const events = [];
      if (rec?.in) events.push(['in', 'Checked in', A.time(rec.in, cur.date)]);
      (rec?.breaks || []).forEach((b, i) => events.push(['break', `Break ${i + 1}`, `${A.time(b.start, cur.date)} – ${b.end ? A.time(b.end, cur.date) : '<b>now</b>'} <span class="faint">(${A.dur((b.end ? Date.parse(b.end) : Date.now()) - Date.parse(b.start))})</span>`]));
      if (rec?.out) events.push(['out', 'Checked out', A.time(rec.out, cur.date)]);

      $('[data-punch]').innerHTML = `
        <div class="card-h"><h3>My time clock</h3>${A.chip(s)}</div>
        <div class="card-b stack" style="gap:16px">
          <div class="punch-clock"><div data-clock>--:--:--</div><small>${esc(D.fmtLong(T))}</small></div>
          ${open && open.date !== T ? `<div class="banner info">${icon('info')}<span>Your shift started yesterday (${esc(D.fmt(open.date))}).</span></div>` : ''}
          <div class="punch-actions">${actions}</div>
          <div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr))">
            <div class="stat"><div class="v" data-live="worked">${rec ? A.dur(A.workedMs(rec)) : '0 h 00 m'}</div><div class="l">Worked</div></div>
            <div class="stat"><div class="v" data-live="break">${rec ? A.dur(A.breakMs(rec, rec.out ? Date.parse(rec.out) : Date.now())) : '0 h 00 m'}</div><div class="l">On break</div></div>
            <div class="stat"><div class="v">${rec?.in ? A.time(rec.in) : '—'}</div><div class="l">Checked in</div></div>
          </div>
          ${events.length ? `<ul class="timeline">${events.map(([k, l, t]) => `<li class="tl-${k}"><span>${esc(l)}</span><b>${t}</b></li>`).join('')}</ul>` : '<p class="muted small">No attendance recorded yet today.</p>'}
        </div>`;
      tick();
    }

    /* ---------- my month history ---------- */
    function renderHistory() {
      if (!me) return;
      const { hy: y, hm: m } = st;
      $('[data-histhead]').innerHTML = `My attendance — ${D.monthLabel(y, m)}`;
      const days = D.range(D.monthStart(y, m), D.monthEnd(y, m)).filter((d) => d <= T && (store.att(me.id, d) || store.onboard(me, d)));
      let tot = 0, present = 0;
      const rows = days.reverse().map((d) => {
        const r = store.att(me.id, d);
        const w = r ? A.workedMs(r) : 0;
        if (r?.in) { present++; tot += w; }
        return `<tr><td class="nowrap"><b>${+d.slice(8)}</b> <span class="faint">${D.DOW[D.dow(d)]}</span></td>
          <td class="mono">${r ? A.time(r.in, d) : '—'}</td><td class="mono">${r ? A.time(r.out, d) : '—'}</td>
          <td class="mono">${r?.breaks?.length ? `${r.breaks.length} · ${A.dur(A.breakMs(r, r.out ? Date.parse(r.out) : Date.now()))}` : '—'}</td>
          <td class="right mono">${r?.in ? A.dur(w) : ''}</td><td>${r ? A.chip(A.status(r)) : (d < T ? '<span class="chip">No record</span>' : A.chip('none'))}</td></tr>`;
      });
      $('[data-hist]').innerHTML = rows.length ? `<table class="tbl compact"><thead><tr><th>Day</th><th>In</th><th>Out</th><th>Breaks</th><th class="right">Worked</th><th>Status</th></tr></thead>
        <tbody>${rows.join('')}</tbody>
        <tfoot><tr><td colspan="4"><b>${present} day${present === 1 ? '' : 's'} attended</b></td><td class="right mono"><b>${A.dur(tot)}</b></td><td class="small muted">${present ? 'avg ' + A.dur(tot / present) : ''}</td></tr></tfoot></table>`
        : `<div class="empty" style="padding:28px">No attendance in ${D.monthLabel(y, m)}.</div>`;
    }

    /* ---------- crew board ---------- */
    function boardRows() {
      const date = st.date;
      return store.crewSorted()
        .filter((c) => store.onboard(c, date) || store.att(c.id, date))
        .map((c) => {
          const rec = store.att(c.id, date) || (date === T ? store.openAtt(c.id, T)?.rec : null);
          return { c, rec, s: A.status(rec) };
        });
    }
    function renderBoard() {
      const date = st.date;
      $('[data-date]').value = date;
      const rows = boardRows();
      const count = (k) => rows.filter((r) => r.s === k).length;
      const absent = date < T ? count('none') : 0;
      $('[data-sum]').innerHTML = `
        <span class="chip primary">${icon('users')}${rows.length} on board</span>
        <span class="chip ok">${count('working')} working</span>
        <span class="chip warn">${count('break')} on break</span>
        <span class="chip info">${count('out')} checked out</span>
        <span class="chip ${absent ? 'danger' : ''}">${count('none')} ${date < T ? 'no record' : 'not checked in'}</span>
        <span class="small muted" style="margin-left:auto">${esc(D.fmtLong(date))}</span>`;
      const admin = NV.isAdmin();
      const live = date === T;
      $('[data-board]').innerHTML = rows.length ? `<table class="tbl">
        <thead><tr><th>Crew member</th><th>Rank</th><th>Status</th><th>Check in</th><th>Breaks</th><th>Check out</th><th class="right">Worked</th>${admin ? '<th></th>' : ''}</tr></thead>
        <tbody>${rows.map(({ c, rec, s }) => {
          const next = s === 'none' ? ['in', 'Check in', 'play'] : s === 'working' ? ['break', 'Break', 'clock'] : s === 'break' ? ['resume', 'End break', 'play'] : null;
          return `<tr data-cid="${c.id}">
            <td><div class="name-cell">${NV.avatar(c.name)}<div><b>${esc(c.name)}</b>${c.id === user.crewId ? ' <span class="chip primary" style="height:20px;font-size:11px">You</span>' : ''}</div></div></td>
            <td>${esc(store.rankName(c.rankId))}</td>
            <td>${A.chip(s)}${rec?.by && rec.by !== 'self' ? `<div class="small faint">by @${esc(rec.by)}</div>` : ''}</td>
            <td class="mono">${rec ? A.time(rec.in, date) : '—'}</td>
            <td class="mono small">${rec?.breaks?.length ? rec.breaks.map((b) => `${A.time(b.start, date)}–${b.end ? A.time(b.end, date) : 'now'}`).join('<br>') : '—'}</td>
            <td class="mono">${rec ? A.time(rec.out, date) : '—'}</td>
            <td class="right mono nowrap" ${rec && !rec.out ? 'data-liverow' : ''}>${rec?.in ? A.dur(A.workedMs(rec)) : ''}</td>
            ${admin ? `<td class="actions nowrap">
              ${live && next && store.onboard(c, T) ? `<button class="btn xs" data-bact="${next[0]}">${icon(next[2])}${next[1]}</button>` : ''}
              ${live && (s === 'working' || s === 'break') ? `<button class="btn xs" data-bact="out">${icon('back')}Out</button>` : ''}
              <button class="icon-btn sm" data-bact="edit" title="Edit times (any date)" aria-label="Edit times">${icon('edit')}</button>
              ${rec?.in && rec.out ? `<button class="icon-btn sm" data-bact="hours" title="Copy to work / rest hours">${icon('clock')}</button>` : ''}
            </td>` : ''}
          </tr>`;
        }).join('')}</tbody></table>`
        : `<div class="empty" style="padding:32px">Nobody is on board on ${esc(D.fmt(date))}.</div>`;
    }

    /* ---------- calendar: click a day to edit it (with a reason) ---------- */
    function renderCal() {
      if (st.cy === undefined) ({ y: st.cy, m: st.cm } = D.parts(T));
      const list = me ? [me] : store.crewSorted();
      if (!list.length) { $('[data-cal]').innerHTML = '<div class="empty" style="padding:24px">No crew members.</div>'; return; }
      if (!st.ccrew || !list.some((c) => c.id === st.ccrew)) st.ccrew = list[0].id;
      const c = store.crew(st.ccrew);
      const sel = $('[data-calcrew]');
      if (sel) sel.innerHTML = list.map((x) => `<option value="${x.id}" ${x.id === c.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
      $('[data-calhead]').textContent = D.monthLabel(st.cy, st.cm);
      const first = D.monthStart(st.cy, st.cm), lead = (D.dow(first) + 6) % 7;
      const head = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="cal-h">${d}</div>`).join('');
      const cells = Array(lead).fill('<div class="cal-x"></div>');
      let present = 0, ms = 0;
      for (const d of D.range(first, D.monthEnd(st.cy, st.cm))) {
        const r = store.att(c.id, d), on = store.onboard(c, d), edited = r?.edits?.length;
        const can = d <= T && (on || r) && store.canPunch(c.id);
        const k = r?.in ? (r.out ? 'out' : 'work') : (on && d < T ? 'miss' : '');
        if (r?.in) { present++; ms += A.workedMs(r); }
        cells.push(`<button type="button" class="cal-day ${k} ${d === T ? 'today' : ''}" data-cal-date="${d}" ${can ? '' : 'disabled'} title="${esc(edited ? 'Edited — last reason: ' + r.edits.at(-1).reason : can ? 'Click to edit' : '')}">
          <span class="n">${+d.slice(8)}</span>${edited ? `<span class="ed" aria-label="edited">${icon('edit')}</span>` : ''}
          ${r?.in ? `<span class="t mono">${A.time(r.in, d)}–${r.out ? A.time(r.out, d) : '…'}</span><span class="w mono">${A.dur(A.workedMs(r))}</span>` : (k === 'miss' ? '<span class="t">No record</span>' : (can ? '<span class="t faint">+ add</span>' : ''))}</button>`);
      }
      $('[data-cal]').innerHTML = `<div class="att-cal">${head}${cells.join('')}</div>
        <div class="row small muted" style="gap:14px;margin-top:10px"><span><i class="cal-k out"></i>Checked out</span><span><i class="cal-k work"></i>Still working</span><span><i class="cal-k miss"></i>No record</span><span>${present} day${present === 1 ? '' : 's'} · ${A.dur(ms)} worked</span></div>`;
    }
    const refresh = () => { renderPunch(); renderHistory(); renderBoard(); };

    /* ---------- live clock ---------- */
    function tick() {
      if (!root.isConnected) return;
      const n = new Date();
      const clk = root.querySelector('[data-clock]');
      if (clk) clk.textContent = `${pad(n.getHours())}:${pad(n.getMinutes())}:${pad(n.getSeconds())}`;
      if (me) {
        const cur = store.openAtt(me.id, T);
        if (cur) {
          const w = root.querySelector('[data-live=worked]'), b = root.querySelector('[data-live=break]');
          if (w) w.textContent = A.dur(A.workedMs(cur.rec));
          if (b) b.textContent = A.dur(A.breakMs(cur.rec));
        }
      }
    }
    const timer = setInterval(() => {
      if (!root.isConnected) { clearInterval(timer); return; }
      tick();
      if (new Date().getSeconds() === 0) { renderBoard(); if (me && store.openAtt(me.id, T)) renderPunch(); }
    }, 1000);

    /* ---------- admin: edit a record ---------- */
    function editModal(c, date) {
      const rec = NV.clone(store.att(c.id, date) || { in: null, out: null, breaks: [], note: '' });
      const brRow = (b, i) => `<div class="row br-row" data-i="${i}" style="flex-wrap:nowrap">
          <input type="time" data-bs value="${hhmm(b.start)}" class="input-sm" style="width:130px" aria-label="Break start">
          <span class="muted">to</span>
          <input type="time" data-be value="${hhmm(b.end)}" class="input-sm" style="width:130px" aria-label="Break end">
          <button type="button" class="icon-btn sm danger" data-rmbr aria-label="Remove break">${icon('trash')}</button></div>`;
      const m = NV.modal({
        title: `Attendance — ${c.name}`,
        body: `<div class="stack" style="gap:14px">
          <div class="field"><label>Date</label><input type="date" data-edate value="${date}" max="${D.today()}" aria-label="Date to edit"><span class="hint">Pick any earlier day (for example yesterday) to add or correct its times.</span></div>
          <p class="muted small">${esc(D.fmtLong(date))} · ${esc(store.rankName(c.rankId))}${store.att(c.id, date) ? '' : ' · no record yet'}. A check-out earlier than the check-in is treated as the next day.</p>
          <div class="form-grid">
            <div class="field"><label>Check in</label><input type="time" data-in value="${hhmm(rec.in)}"></div>
            <div class="field"><label>Check out</label><input type="time" data-out value="${hhmm(rec.out)}"><span class="hint">Leave empty while still working</span></div>
          </div>
          <div class="field"><label>Breaks</label><div class="stack" style="gap:8px" data-brs>${rec.breaks.map(brRow).join('')}</div>
            <button type="button" class="btn sm" data-addbr style="align-self:flex-start;margin-top:6px">${icon('plus')}Add break</button></div>
          <div class="field"><label>Reason for change *</label><input type="text" data-reason maxlength="160" placeholder="e.g. Forgot to check out — confirmed with the Chief Officer"><span class="hint">Required. Kept with the record together with who changed it and the earlier times.</span></div>
          ${(rec.edits || []).length ? `<div class="small muted">Earlier changes: ${rec.edits.slice(-3).map((x) => `${esc(D.fmt(x.at.slice(0, 10)))} ${esc(x.by)} — ${esc(x.reason)}`).join(' · ')}</div>` : ''}
          <div class="field"><label>Note</label><input type="text" data-note value="${esc(rec.note || '')}" maxlength="120" placeholder="e.g. Corrected — forgot to check out"></div>
        </div>`,
        actions: [
          ...(store.att(c.id, date) ? [{ label: 'Delete record', cls: 'danger', icon: 'trash', onClick: async (b) => {
            const why = b.querySelector('[data-reason]').value.trim();
            if (why.length < 5) { NV.toast('Enter the reason for the change', 'error'); b.querySelector('[data-reason]').focus(); return false; }
            if (!(await NV.confirm(`Delete the attendance record of <b>${esc(c.name)}</b> for ${esc(D.fmt(date))}?`, { danger: true, ok: 'Delete' }))) return false;
            NV.CT?.audit?.('ATTENDANCE_DELETED', 'attendance', `${c.id}|${date}`, { crew: c.name, date, reason: why });
            store.saveAtt(c.id, date, null); NV.toast('Attendance record deleted'); refresh();
          } }] : []),
          { label: 'Cancel', cls: 'ghost' },
          { label: 'Save', cls: 'primary', icon: 'save', onClick: (b) => {
            const vin = b.querySelector('[data-in]').value, vout = b.querySelector('[data-out]').value;
            if (!vin) { NV.toast('Enter the check-in time', 'error'); return false; }
            const tIn = localISO(date, vin);
            const fix = (hm) => { if (!hm) return null; let t = localISO(date, hm); if (Date.parse(t) < Date.parse(tIn)) t = localISO(D.add(date, 1), hm); return t; };
            const tOut = fix(vout);
            if (tOut && Date.parse(tOut) - Date.parse(tIn) > 24 * 36e5) { NV.toast('A shift cannot be longer than 24 hours', 'error'); return false; }
            const breaks = [];
            for (const r of b.querySelectorAll('.br-row')) {
              const s0 = r.querySelector('[data-bs]').value, e0 = r.querySelector('[data-be]').value;
              if (!s0 && !e0) continue;
              if (!s0) { NV.toast('Every break needs a start time', 'error'); return false; }
              const bs = fix(s0), be = fix(e0);
              if (be && Date.parse(be) <= Date.parse(bs)) { NV.toast('A break must end after it starts', 'error'); return false; }
              if (tOut && (Date.parse(bs) > Date.parse(tOut) || (be && Date.parse(be) > Date.parse(tOut)))) { NV.toast('Breaks must be within the shift', 'error'); return false; }
              if (!be && tOut) { NV.toast('Enter the end of every break when the shift has a check-out', 'error'); return false; }
              breaks.push({ start: bs, end: be });
            }
            breaks.sort((x, y) => Date.parse(x.start) - Date.parse(y.start));
            const openBreaks = breaks.filter((x) => !x.end).length;
            if (openBreaks > 1 || (openBreaks === 1 && breaks.at(-1).end)) { NV.toast('Only the last break can still be open', 'error'); return false; }
            const why = b.querySelector('[data-reason]').value.trim();
            if (why.length < 5) { NV.toast('Enter the reason for the change', 'error'); b.querySelector('[data-reason]').focus(); return false; }
            const prev = store.att(c.id, date);
            const entry = { at: nowISO(), by: NV.auth.user.username, reason: why, before: prev ? { in: prev.in, out: prev.out, breaks: NV.clone(prev.breaks || []) } : null };
            NV.CT?.audit?.(prev ? 'ATTENDANCE_EDITED' : 'ATTENDANCE_ADDED', 'attendance', `${c.id}|${date}`, { crew: c.name, date, reason: why });
            store.saveAtt(c.id, date, { in: tIn, out: tOut, breaks, note: b.querySelector('[data-note]').value.trim(), by: NV.auth.user.username, edits: [...(prev?.edits || []), entry] });
            NV.toast('Attendance saved');
            refresh();
          } },
        ],
      });
      m.body.querySelector('[data-edate]').addEventListener('change', (e) => {
        const nd = e.target.value;
        if (!D.valid(nd) || nd === date) return;
        if (nd > D.today()) { NV.toast('You cannot enter attendance for a future day', 'error'); e.target.value = date; return; }
        if (!store.onboard(c, nd) && !store.att(c.id, nd)) { NV.toast(`${c.name} was not on board on ${D.fmt(nd)}`, 'error'); e.target.value = date; return; }
        m.close(); editModal(c, nd);
      });
      const list = m.body.querySelector('[data-brs]');
      m.body.querySelector('[data-addbr]').onclick = () => list.insertAdjacentHTML('beforeend', brRow({ start: null, end: null }, list.children.length));
      list.addEventListener('click', (e) => { if (e.target.closest('[data-rmbr]')) e.target.closest('.br-row').remove(); });
    }

    /* ---------- admin: copy attendance into work hours ---------- */
    async function toHours(c, date) {
      const rec = store.att(c.id, date);
      if (!store.onboard(c, date)) return NV.toast(`${c.name} is not on board on ${D.fmt(date)}`, 'error');
      if (store.isLocked(c.id, date)) return NV.toast('That month is signed off for this crew member — unlock it first', 'error');
      const slots = A.toSlots(date, rec);
      const old = store.dayValue(c, date);
      const ok = await NV.confirm(`Replace the work / rest hours of <b>${esc(c.name)}</b> on ${esc(D.fmt(date))} with the attendance times?
        <div class="stack" style="gap:6px;margin-top:12px"><div class="small muted">Current</div>${NV.miniBar(old)}<div class="small muted">From attendance (${NV.hrs(S.work(slots))} h work, rounded to half hours)</div>${NV.miniBar(slots)}</div>
        <p class="small muted" style="margin-top:10px">Only the part of the shift on this date is used.</p>`, { ok: 'Copy to hours', title: 'Copy to work / rest hours' });
      if (!ok) return;
      store.setDay(c.id, date, slots, store.day(c.id, date)?.c || 'From attendance');
      store.save();
      NV.toast('Work / rest hours updated from attendance');
    }

    /* ---------- CSV export for the month of the selected date ---------- */
    function exportCsv() {
      const { y, m } = D.parts(st.date);
      const rows = [['Crew member', 'Rank', 'Date', 'Check in', 'Check out', 'Breaks', 'Break hours', 'Worked hours', 'Status', 'Recorded by', 'Note']];
      for (const c of store.crewSorted()) {
        for (const d of D.range(D.monthStart(y, m), D.monthEnd(y, m))) {
          const r = store.att(c.id, d);
          if (!r) continue;
          rows.push([c.name, store.rankName(c.rankId), d, hhmm(r.in), hhmm(r.out), r.breaks.map((b) => `${hhmm(b.start)}-${hhmm(b.end)}`).join(' '),
            A.hrs(A.breakMs(r, r.out ? Date.parse(r.out) : Date.now())), A.hrs(A.workedMs(r)), A.status(r), r.by || '', r.note || '']);
        }
      }
      if (rows.length < 2) return NV.toast(`No attendance recorded in ${D.monthLabel(y, m)}`, 'warn');
      NV.download(`navium-attendance-${y}-${pad(m + 1)}.csv`, '﻿' + NV.toCSV(rows), 'text/csv;charset=utf-8');
      NV.toast('Attendance exported');
    }

    /* ---------- events ---------- */
    root.addEventListener('click', async (e) => {
      const pa = e.target.closest('[data-punch-act]');
      if (pa) { pa.disabled = true; await punch(me.id, pa.dataset.punchAct); refresh(); return; }
      const hn = e.target.closest('[data-hnav]');
      if (hn) { st.hm += +hn.dataset.hnav; if (st.hm < 0) { st.hm = 11; st.hy--; } if (st.hm > 11) { st.hm = 0; st.hy++; } renderHistory(); return; }
      const cn = e.target.closest('[data-cnav]');
      if (cn) { st.cm += +cn.dataset.cnav; if (st.cm < 0) { st.cm = 11; st.cy--; } if (st.cm > 11) { st.cm = 0; st.cy++; } renderCal(); return; }
      const cd = e.target.closest('[data-cal-date]');
      if (cd && !cd.disabled) { editModal(store.crew(st.ccrew), cd.dataset.calDate); return; }
      const dn = e.target.closest('[data-dnav]');
      if (dn) { st.date = D.add(st.date, +dn.dataset.dnav); renderBoard(); return; }
      if (e.target.closest('[data-today]')) { st.date = T; renderBoard(); return; }
      if (e.target.closest('[data-csv]')) { exportCsv(); return; }
      const ba = e.target.closest('[data-bact]');
      if (ba) {
        const c = store.crew(ba.closest('tr').dataset.cid);
        const act = ba.dataset.bact;
        if (act === 'edit') editModal(c, st.date);
        else if (act === 'hours') await toHours(c, st.date);
        else await punch(c.id, act);
        refresh();
      }
    });
    root.addEventListener('change', (e) => { if (e.target.matches('[data-calcrew]')) { st.ccrew = e.target.value; renderCal(); } });
    root.querySelector('[data-date]').addEventListener('change', (e) => { if (D.valid(e.target.value)) { st.date = e.target.value; renderBoard(); } });

    refresh();
  };

  /* ---------- report: Attendance Register (used by the Reports page) ---------- */
  NV.attendanceReport = (crew, months, header, noData) => {
    const pages = [];
    const csv = [['Name', 'Rank', 'Date', 'Check in', 'Check out', 'Breaks', 'Break hours', 'Worked hours', 'Note']];
    for (const c of crew) {
      for (const { y, m } of months) {
        const days = D.range(D.monthStart(y, m), D.monthEnd(y, m)).filter((d) => store.att(c.id, d));
        if (!days.length) continue;
        let tw = 0, tb = 0;
        const rows = days.map((d) => {
          const r = store.att(c.id, d);
          const w = A.workedMs(r), b = A.breakMs(r, r.out ? Date.parse(r.out) : Date.now());
          tw += w; tb += b;
          csv.push([c.name, store.rankName(c.rankId), d, hhmm(r.in), hhmm(r.out), r.breaks.map((x) => `${hhmm(x.start)}-${hhmm(x.end)}`).join(' '), A.hrs(b), A.hrs(w), r.note || '']);
          return `<tr><td class="nowrap">${esc(D.fmt(d))}</td><td class="c">${D.DOW[D.dow(d)]}</td><td class="c">${A.time(r.in, d)}</td>
            <td>${r.breaks.map((x) => `${A.time(x.start, d)}–${A.time(x.end, d)}`).join(', ') || '—'}</td><td class="c">${A.time(r.out, d)}</td>
            <td class="num">${A.hrs(b)}</td><td class="num">${A.hrs(w)}</td><td>${esc(r.note || '')}</td></tr>`;
        }).join('');
        pages.push(`${header('Attendance Register', D.monthLabel(y, m), [['Crew member', c.name], ['Rank', store.rankName(c.rankId)], ['Payroll no', c.payrollNo || '—'], ['Days attended', days.length]])}
          <table><thead><tr><th>Date</th><th>Day</th><th>Check in</th><th>Breaks</th><th>Check out</th><th>Break hrs</th><th>Worked hrs</th><th>Note</th></tr></thead>
          <tbody>${rows}<tr class="tot"><td colspan="5">Totals</td><td class="num">${A.hrs(tb)}</td><td class="num">${A.hrs(tw)}</td><td></td></tr></tbody></table>
          <div class="sig"><div>Master — signature</div><div>Crew member — signature</div></div>`);
      }
    }
    return { title: 'Attendance Register', file: 'attendance', orientation: 'portrait', csv, pages: pages.length ? pages : [header('Attendance Register', '') + noData('No attendance recorded for the selected crew in this period.')] };
  };
})();
