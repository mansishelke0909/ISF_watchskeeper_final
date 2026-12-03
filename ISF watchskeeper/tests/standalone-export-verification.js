'use strict';
// Run against the disposable localhost browser profile used for report testing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
function csv(text) {
  const rows = []; let row = [], value = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') { value += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (!quoted && c === ',') { row.push(value); value = ''; }
    else if (!quoted && c === '\n') { row.push(value.replace(/\r$/, '')); rows.push(row); row = []; value = ''; }
    else value += c;
  }
  if (value || row.length) { row.push(value.replace(/\r$/, '')); rows.push(row); }
  return rows;
}
const clean = (a) => a.map((v) => v == null ? '' : String(v));
(async () => {
  const pages = await (await fetch('http://127.0.0.1:9333/json')).json();
  const page = pages.find((p) => p.type === 'page' && p.url.startsWith('http://127.0.0.1:8000/'));
  assert.ok(page, 'Disposable admin browser on localhost is required');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0; const pending = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const evaluate = (expression) => new Promise((resolve, reject) => {
    const n = ++id; pending.set(n, (m) => m.result?.exceptionDetails ? reject(Error(m.result.exceptionDetails.text)) : resolve(m.result.result.value));
    ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
  });
  const capture = await evaluate(`(() => {
    if (!NV.isAdmin()) throw Error('Disposable Administrator session required');
    const clone = x => JSON.parse(JSON.stringify(x));
    let output; NV.download = (name, data) => { output = {name, data}; };
    const result = {};
    for (const [name, view, selector] of [['crew','crewList','[data-act="export"]'],['attendance','attendance','[data-csv]'],['events','events','[data-csv]'],['ncs','ncs','[data-csv]'],['audit','audit','[data-csv]']]) {
      output = null; NV.views[view]({}, {});
      const snapshot = clone({data: NV.store.data, ct: NV.CT.data(), today: NV.D.today(), crewOrder: NV.store.crewSorted().map(c=>c.id)});
      document.querySelector(selector).click(); if (!output) throw Error('No '+name+' CSV');
      result[name] = {output, snapshot};
    }
    const admin = NV.auth.user;
    try {
      const crewUser = NV.store.data.users.find(u => u.role === 'crew' && u.crewId);
      if (!crewUser) throw Error('No isolated Crew fixture');
      NV.auth.user = crewUser; NV.views.portal(); output = null;
      const today = NV.CT.localDateOf(NV.CT.nowMin()), ym = today.slice(0,7), [y,m] = ym.split('-').map(Number), c = NV.store.crew(crewUser.crewId);
      const snapshot = clone({crew:c, hours: NV.store.data.hours[c.id] || {}, evaluation: NV.evaluateMonth(c,y,m-1), today, ym, hash:NV.store.recordHash(c.id,ym)});
      document.querySelector('[data-dl]').click(); if (!output) throw Error('No Personal Hours CSV');
      result.personal = {output, snapshot};
    } finally { NV.auth.user = admin; }
    return result;
  })()`);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'navium-csv-verify-'));
  const records = (name) => { const item = capture[name]; const file = path.join(out, item.output.name); fs.writeFileSync(file, item.output.data, 'utf8'); assert.equal(fs.readFileSync(file, 'utf8'), item.output.data, name + ' reopening'); return csv(item.output.data).slice(1); };
  const crewName = (data, id) => data.crew.find((c) => c.id === id)?.name || id || '';
  const { data, ct } = capture.events.snapshot;
  const expectedEvents = ct.events.map((e) => clean([e.eventId, e.eventUtc, e.deviceCode, e.crewId ? crewName(data, e.crewId) : e.crewExternalId, e.credentialType, e.declaredIntent, ct.proc[e.eventId]?.interpreted || '', ct.proc[e.eventId]?.state || '', e.clockDriftSeconds, e.rowHash]));
  assert.deepEqual(records('events'), expectedEvents, 'event journal fields and row order');
  const audit = capture.audit.snapshot.ct.audit;
  assert.deepEqual(records('audit'), audit.map((a) => clean([a.seq, a.at, a.actor, a.action, a.entity, a.entityId, JSON.stringify(a.meta), a.prev, a.hash])), 'audit fields and chain values');
  const ncSnap = capture.ncs.snapshot;
  const ncs = ncSnap.ct.ncs.map((n) => clean([n.ref, crewName(ncSnap.data, n.crewId), n.ruleSet, n.code, n.start, n.end, n.measured, n.threshold, n.status, n.reconciliation?.status || '', n.reconciliation?.decision || '', n.reconciliation?.note || '', n.reconciliation?.by || '', n.reconciliation?.at || '', (n.reconciliation?.relatedIds || []).map((id) => ncSnap.ct.ncs.find((x) => x.id === id)?.ref || id).join('; '), JSON.stringify(n.revisions || []), JSON.stringify(n.reconciliationHistory || []), n.suspensionRef || '', n.exceptionRef || '', n.text]));
  assert.deepEqual(records('ncs'), ncs, 'N/C fields, review history and revisions');
  const attendance = capture.attendance.snapshot;
  const expectedAttendance = [];
  const hhmm = (s) => { if (!s) return ''; const d = new Date(s); return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':'); };
  const hrs = (ms) => (Math.round(ms / 36000) / 100).toFixed(2);
  for (const id of attendance.crewOrder) {
    const c = attendance.data.crew.find((x) => x.id === id), rank = attendance.data.ranks.find((x) => x.id === c.rankId)?.name || '—';
    for (const [date, a] of Object.entries(attendance.data.attendance[id] || {}).sort()) {
      if (date.slice(0, 7) !== attendance.today.slice(0, 7)) continue;
      assert.ok(a.out && a.breaks.every((b) => b.end), 'fixture must contain only closed attendance records');
      const breakMs = a.breaks.reduce((sum, b) => sum + Math.max(0, Date.parse(b.end) - Date.parse(b.start)), 0);
      const workMs = Math.max(0, Date.parse(a.out) - Date.parse(a.in) - breakMs);
      expectedAttendance.push(clean([c.name, rank, date, hhmm(a.in), hhmm(a.out), a.breaks.map((b) => hhmm(b.start) + '-' + hhmm(b.end)).join(' '), hrs(breakMs), hrs(workMs), 'out', a.by || '', a.note || '']));
    }
  }
  assert.deepEqual(records('attendance'), expectedAttendance, 'attendance fields and independently calculated durations');
  const crewRows = records('crew');
  assert.equal(crewRows.length, capture.crew.snapshot.crewOrder.length, 'crew row count');
  for (const [index, id] of capture.crew.snapshot.crewOrder.entries()) {
    const d = capture.crew.snapshot.data, c = d.crew.find((x) => x.id === id), row = crewRows[index];
    assert.deepEqual(row.slice(0, 5), clean([c.payrollNo || '', c.name, d.ranks.find((r) => r.id === c.rankId)?.name || '—', c.nationality || '', c.dob || '']), 'crew identity fields');
    assert.deepEqual(row.slice(7, 9), [c.watchkeeper ? 'Y' : 'N', c.designatedDuties ? 'Y' : 'N'], 'crew applicability fields');
    const terms = [...(c.terms || [])].sort((a,b) => a.from.localeCompare(b.from));
    const today = capture.crew.snapshot.today;
    const term = terms.find((t) => t.from <= today && today <= t.to) || terms.find((t) => t.from > today) || terms.at(-1);
    const cred = c.credential || { type: 'FINGERPRINT', enrolled: true };
    const credential = cred.type === 'FINGERPRINT' ? cred.enrolled ? 'Fingerprint' : 'Not enrolled' : cred.type === 'CARD_PIN' ? 'Card + PIN' : cred.type;
    assert.deepEqual(row.slice(5, 7), [term?.from || '', term?.to || ''], 'crew service term');
    assert.equal(row[9], credential, 'crew credential label');
  }
  const personal = capture.personal.snapshot, personalRows = records('personal');
  const expectedDays = Object.entries(personal.evaluation).map(([date,r]) => {
    const incomplete = r.off || r.unknown > 0 || date >= personal.today;
    const status = r.off ? 'NOT_ONBOARD' : r.regulatoryPending ? 'REGULATORY_VALIDATION_PENDING' : incomplete || r.dq ? 'DATA_QUALITY' : r.ncs.length ? 'NON_CONFORMITY' : 'ASSESSED';
    return clean([date, personal.hours[date]?.s || '', incomplete ? '' : Math.round(r.work * 60), incomplete ? '' : Math.round(r.rest * 60), r.off ? '' : Math.round(r.dayLength * 60), status, r.ncs.map((n) => n.msg).join('; ')]);
  });
  assert.deepEqual(personalRows.slice(0, expectedDays.length), expectedDays, 'personal hours fields match recorded slots and dashboard evaluation');
  assert.deepEqual(personalRows.at(-1), ['record hash', personal.hash], 'personal hours record hash');
  console.log(JSON.stringify({ outputDirectory: out, verified: { events: expectedEvents.length, audit: audit.length, ncs: ncs.length, attendance: expectedAttendance.length, crew: crewRows.length, personalDays: expectedDays.length }, limitations: ['Personal Hours compliance status and findings are cross-checked against the shared engine, not independently calculated here'] }, null, 2));
  ws.close();
})().catch((e) => { console.error(e); process.exitCode = 1; });
