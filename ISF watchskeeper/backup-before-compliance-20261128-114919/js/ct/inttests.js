/* Navium CrewTime — integration acceptance tests INT-001 … INT-015 (NAV-TECH-API-001 v1.1 §16)
 * plus API convention checks. Each test runs in the isolated regulatory-test sandbox.
 */
(function () {
  'use strict';
  const CT = NV.CT;
  const T = [];
  const add = (id, title, expected, opts, run) => T.push({ id, title, expected, opts, run });
  const GW = { 'X-Service': 'gateway' };
  let k = 0;
  const ev = (iso, intent, extra = {}) => ({ deviceCode: 'NAV-BRG-01', deviceEpoch: 1, deviceEventKey: String(++k), crewExternalId: 'T001', credentialType: 'FINGERPRINT', declaredIntent: intent, authenticationResult: 'SUCCESS', eventUtc: iso, clockDriftSeconds: 0, ...extra });
  const post = (body, headers = GW) => NV.api.request('POST', '/api/v1/biometric/events', { body, headers });
  const confirm = (r) => { const p = CT.data().proc[r.data.eventId]; if (p?.pendingConfirm) CT.resolve(r.data.eventId, p.interpreted); };
  const O = { now: '2026-03-06T00:00:00Z', config: (P) => { P.STCW.enabled = true; } };

  add('INT-001', 'Valid event accepted exactly once', '201, one raw event, state ACCEPTED', O, (h, ok) => {
    const r = post(ev('2026-03-05T08:00:00Z', 'WORK_START'));
    ok(r.status === 201 && r.data.processingState === 'ACCEPTED', `HTTP ${r.status}, ${r.data?.processingState}`);
    ok(CT.data().events.length === 1, 'one raw event stored');
    ok(r.requestId && r.correlationId, 'envelope carries requestId and correlationId');
  });
  add('INT-002', 'Duplicate replay does not create a duplicate session', 'Duplicate receipt only', O, (h, ok) => {
    const a = ev('2026-03-05T08:00:00Z', 'WORK_START'), b = ev('2026-03-05T12:00:00Z', 'WORK_END');
    post(a); post(b);
    const d = post(b);
    ok(d.status === 200 && d.data.duplicate, 'replay answered as duplicate');
    ok(CT.data().events.length === 2 && CT.sessions('c1').length === 1 && CT.data().dupReceipts.length === 1, 'two events, one session, one duplicate receipt');
  });
  add('INT-003', 'Cross-location scan does not end work', 'LOCATION_CHANGE, session stays open', O, (h, ok) => {
    post(ev('2026-03-05T08:00:00Z', 'WORK_START'));
    const r = post(ev('2026-03-05T09:00:00Z', 'WORK_START', { deviceCode: 'NAV-ECR-01' }));
    confirm(r);
    const s = CT.sessions('c1');
    ok(r.data.interpretedAction === 'LOCATION_CHANGE', `interpreted ${r.data.interpretedAction}`);
    ok(s.length === 1 && s[0].end === null && s[0].locations.length === 2, 'one open session with two locations');
  });
  add('INT-004', 'Unknown crew event retained and flagged', 'UNKNOWN_USER, crewExternalId kept, alert', O, (h, ok) => {
    const r = post(ev('2026-03-05T08:00:00Z', 'WORK_START', { crewExternalId: 'X-999' }));
    const e = CT.data().events[0];
    ok(r.data.processingState === 'UNKNOWN_USER', `state ${r.data.processingState}`);
    ok(e.crewExternalId === 'X-999' && !e.crewId, 'raw device user ID retained, no crew mapped');
    ok(CT.data().alerts.some((a) => /unknown or inactive/.test(a.msg)) && CT.sessions('c1').length === 0, 'administrator alert, no session');
  });
  add('INT-005', 'Out-of-order event held and reconciled', 'Held, then session 08:00–12:00', O, (h, ok) => {
    post(ev('2026-03-05T12:00:00Z', 'WORK_END'));
    const late = post(ev('2026-03-05T08:00:00Z', 'WORK_START'));
    ok(late.data.processingState === 'OUT_OF_ORDER_HELD', 'late event held');
    CT.reconcile('c1');
    const s = CT.sessions('c1');
    ok(s.length === 1 && s[0].end - s[0].start === 240, 'reconciled to one 4 h session');
  });
  add('INT-006', 'Offline event delivered after recovery without loss', 'Buffered scans delivered in order', O, (h, ok) => {
    const d = CT.device('NAV-BRG-01'); d.status = 'OFFLINE';
    const c = h.crew();
    CT.scan({ deviceCode: d.code, crew: c, intent: 'WORK_START', atIso: '2026-03-05T08:00:00Z' });
    CT.scan({ deviceCode: d.code, crew: c, intent: 'WORK_END', atIso: '2026-03-05T12:00:00Z' });
    ok(CT.data().events.length === 0 && d.pending.length === 2, 'two scans buffered on the terminal');
    d.status = 'ONLINE';
    const n = CT.flushDevice(d.code);
    ok(n === 2 && CT.data().events.length === 2 && CT.sessions('c1')[0]?.end - CT.sessions('c1')[0]?.start === 240, 'both delivered; session 08:00–12:00');
  });
  add('INT-007', 'Clock drift detected and surfaced', 'Drift flag and alert', O, (h, ok) => {
    const r = post(ev('2026-03-05T08:00:00Z', 'WORK_START', { clockDriftSeconds: 75 }));
    ok(CT.data().proc[r.data.eventId].drift, 'drift flag set');
    ok(CT.data().alerts.some((a) => /drift/.test(a.msg)), 'data-quality alert raised');
  });
  add('INT-008', 'Device disconnection appears on dashboard', 'Healthy count drops; alert raised', O, (h, ok) => {
    const before = CT.deviceHealth().healthy;
    CT.setDeviceStatus('NAV-ECR-01', 'OFFLINE');
    ok(CT.deviceHealth().healthy === before - 1, `healthy terminals ${before} → ${CT.deviceHealth().healthy}`);
    ok(CT.data().alerts.some((a) => /NAV-ECR-01/.test(a.msg) && /disconnected/.test(a.msg)), 'disconnection alert');
  });
  add('INT-009', 'Email queue retries after connectivity recovery', 'Queued while offline, sent after', O, (h, ok) => {
    const ct = CT.data(); ct.online = false;
    CT.raiseAlert({ key: 'T1', severity: 'ACTUAL_NC', crewId: 'c1', msg: 'test' });
    CT.processOutbox();
    ok(ct.outbox.length > 0 && ct.outbox.every((m) => m.status === 'QUEUED' && m.attempts === 1), 'queued, one failed attempt');
    ct.online = true; CT.processOutbox();
    ok(ct.outbox.every((m) => m.status === 'SENT'), 'sent after recovery');
  });
  add('INT-010', 'Cloud conflict cannot overwrite original record', 'CONFLICT, shore and vessel originals unchanged', O, (h, ok) => {
    post(ev('2026-03-05T08:00:00Z', 'WORK_START'));
    const ct = CT.data(); ct.online = true;
    CT.syncBatch();
    const first = ct.syncOutbox.find((x) => x.entityType === 'biometric_events');
    ok(first && first.status === 'ACKNOWLEDGED', 'event synchronised ashore');
    const key = `${first.entityType}|${first.entityId}|${first.entityVersion}`;
    const shoreHash = CT.shore().records[key].payloadHash;
    ct.syncOutbox.push({ ...first, id: 'sx-tamper', payloadHash: 'different', status: 'PENDING', attempts: 0 });
    const r = CT.syncBatch();
    ok(r.conflicts === 1 && CT.shore().records[key].payloadHash === shoreHash, 'conflict recorded; shore copy not overwritten');
    ok(CT.verifyChains().events.ok, 'vessel original intact');
  });
  add('INT-011', 'Declared WORK_END elsewhere ends work; WORK_START elsewhere is a location change', 'Location change after prompt; WORK_END at ECR closes', O, (h, ok) => {
    post(ev('2026-03-05T08:00:00Z', 'WORK_START'));
    const lc = post(ev('2026-03-05T09:00:00Z', 'WORK_START', { deviceCode: 'NAV-CCR-01' }));
    ok(lc.data.interpretedAction === 'LOCATION_CHANGE' && !!lc.data.confirm, 'location change with confirm prompt');
    confirm(lc);
    post(ev('2026-03-05T12:00:00Z', 'WORK_END', { deviceCode: 'NAV-ECR-01' }));
    const s = CT.sessions('c1');
    ok(s.length === 1 && s[0].end - s[0].start === 240, 'WORK_END at a different terminal closed the session');
  });
  add('INT-012', 'Fallback credential processed identically', 'Card + PIN session, labelled', O, (h, ok) => {
    post(ev('2026-03-05T08:00:00Z', 'WORK_START', { credentialType: 'CARD_PIN' }));
    post(ev('2026-03-05T12:00:00Z', 'WORK_END', { credentialType: 'CARD_PIN' }));
    const e = CT.data().events;
    ok(CT.sessions('c1').length === 1, 'session created');
    ok(e.every((x) => x.credentialType === 'CARD_PIN' && x.rawEventType === 'CARD_PIN_VERIFY'), 'labelled CARD_PIN');
  });
  add('INT-013', 'Signed package applied atomically; tampered package rejected', 'APPLIED; tampered REJECTED + security alert', O, (h, ok) => {
    const prof = NV.clone(CT.config().profiles); prof.MLC.enabled = true;
    const p = CT.publishPackage({ profiles: prof, effective: '2026-03-01', note: 'test' });
    CT.applyPackage(p.id, 'tester');
    ok(p.status === 'APPLIED' && CT.config().profiles.MLC.enabled && CT.config().packageVersion === p.version, `applied ${p.version}`);
    const prof2 = NV.clone(CT.config().profiles); prof2.US.enabled = true;
    const q = CT.publishPackage({ profiles: prof2, effective: '2026-03-02' });
    q.contents.profiles.MLC.enabled = false; // tampered after signing
    CT.applyPackage(q.id, 'tester');
    ok(q.status === 'REJECTED' && CT.config().profiles.MLC.enabled && !CT.config().profiles.US.enabled, 'tampered package rejected; configuration unchanged');
    ok(CT.data().alerts.some((a) => a.severity === 'SECURITY'), 'security alert raised');
  });
  add('INT-014', 'Raw events and audit are insert-only; alteration detected', 'Update/delete refused; chain break found', O, (h, ok) => {
    post(ev('2026-03-05T08:00:00Z', 'WORK_START'));
    const del = NV.api.request('DELETE', '/api/v1/biometric/events/' + CT.data().events[0].eventId);
    ok(del.status === 405, `DELETE refused (HTTP ${del.status})`);
    let threw = false;
    try { CT.data().events[0].eventUtc = '2026-03-05T07:00:00Z'; } catch (e) { threw = true; }
    ok(threw && CT.data().events[0].eventUtc === '2026-03-05T08:00:00Z', 'in-place update refused');
    CT.data().events[0] = { ...CT.data().events[0], eventUtc: '2026-03-05T07:00:00Z' }; // simulated edit of the stored data
    ok(!CT.verifyChains().events.ok, 'altered row detected by hash-chain verification');
  });
  add('INT-015', 'Sequence reset after firmware update is not a duplicate', 'New epoch → accepted', O, (h, ok) => {
    post({ ...ev('2026-03-05T08:00:00Z', 'WORK_START'), deviceEventKey: '1' });
    CT.newEpoch('NAV-BRG-01', 'firmware update');
    const r = post({ ...ev('2026-03-05T12:00:00Z', 'WORK_END'), deviceEventKey: '1', deviceEpoch: CT.device('NAV-BRG-01').epoch });
    ok(r.status === 201 && !r.data.duplicate, 'same event key in the new epoch accepted');
    ok(CT.sessions('c1')[0]?.end !== null, 'session closed');
  });
  add('API-01', 'Idempotency-Key: same body → original result, different body → 409', '§9', O, (h, ok) => {
    const body = { seafarerId: 'c1', startUtc: '2026-03-05T08:00:00Z', endUtc: '2026-03-05T09:00:00Z', explanation: 'Mooring stations' };
    const H = { 'Idempotency-Key': 'abc-1' };
    const a = NV.api.request('POST', '/api/v1/manual-entries', { body, headers: H });
    const b = NV.api.request('POST', '/api/v1/manual-entries', { body, headers: H });
    const c = NV.api.request('POST', '/api/v1/manual-entries', { body: { ...body, explanation: 'Different text' }, headers: H });
    ok(a.status === 201 && b.replayed && b.data.id === a.data.id && CT.data().manual.length === 1, 'replay returns the original record, nothing duplicated');
    ok(c.status === 409 && c.errors[0].code === 'IDEMPOTENCY_CONFLICT', 'different body → 409');
  });
  add('API-02', 'Service identity and validation errors', '401 without gateway identity; 400 with field', O, (h, ok) => {
    const a = post(ev('2026-03-05T08:00:00Z', 'WORK_START'), {});
    const b = post({ ...ev('2026-03-05T08:00:00Z', 'WORK_START'), eventUtc: '2026-03-05 08:00' });
    ok(a.status === 401, `no service identity → ${a.status}`);
    ok(b.status === 400 && b.errors[0].field === 'eventUtc', `bad timestamp → ${b.status} on ${b.errors[0]?.field}`);
  });
  add('API-03', 'Approver ≠ requester returns 403; cursor pagination', '§11', { ...O, role: 'master' }, (h, ok) => {
    const m = NV.api.request('POST', '/api/v1/manual-entries', { body: { seafarerId: 'c1', startUtc: '2026-03-05T08:00:00Z', endUtc: '2026-03-05T09:00:00Z', explanation: 'Mooring stations' } });
    const a = NV.api.request('POST', '/api/v1/approvals', { body: { list: 'manual', id: m.data.id, decision: 'APPROVED' } });
    ok(a.status === 403 && a.errors[0].code === 'SEGREGATION_OF_DUTIES', `own request → ${a.status}`);
    for (let i = 0; i < 5; i++) post(ev(`2026-03-05T0${i}:00:00Z`, 'NONE'));
    NV.auth.user = { username: 'tester', role: 'admin', approver: true };
    const p1 = NV.api.request('GET', '/api/v1/biometric/events?limit=2');
    const p2 = NV.api.request('GET', '/api/v1/biometric/events?limit=2&cursor=' + p1.nextCursor);
    ok(p1.data.items.length === 2 && p1.nextCursor && p2.data.items[0].eventId !== p1.data.items[0].eventId, 'cursor pages return the next items');
  });

  CT.INT_TESTS = T;
  CT.runIntTests = () => T.map((t) => {
    const checks = [];
    const ok = (cond, msg) => checks.push({ pass: !!cond, msg });
    const t0 = performance.now();
    let error = null;
    try { CT._sandbox(t.opts, (h) => t.run(h, ok)); } catch (e) { error = e.message; console.error(t.id, e); }
    return { id: t.id, title: t.title, expected: t.expected, pass: !error && checks.length > 0 && checks.every((c) => c.pass), checks, error, ms: Math.round(performance.now() - t0) };
  });
})();
