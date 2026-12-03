/* Navium CrewTime — API boundary, two-way sync and configuration packages (NAV-TECH-API-001 v1.1)
 *
 * Browser edition: the /api/v1 endpoints run in-process (NV.api.request) with the contract of §9–§11:
 * JSON envelope with requestId / correlationId, Idempotency-Key on creating POSTs (same key + same body →
 * original result, different body → 409), cursor pagination, ISO 8601 UTC times, structured errors.
 * Service identities (gateway / sync) are simulated with an X-Service header in place of mutual TLS.
 */
(function () {
  'use strict';
  const { D, store } = NV;
  const CT = NV.CT;

  /* ------------------------------------------------------------ append-only enforcement (INT-014) */
  CT.freezeRows = () => {
    const ct = CT.data();
    ct.events.forEach((e) => Object.isFrozen(e) || Object.freeze(e));
    ct.audit.forEach((a) => { if (!Object.isFrozen(a)) { Object.freeze(a.meta); Object.freeze(a); } });
  };

  /* ------------------------------------------------------------ device health (INT-008, UI-002) */
  CT.deviceHealth = () => { const d = CT.data().devices; return { total: d.length, healthy: d.filter((x) => x.status === "ONLINE" && Math.abs(x.driftSec) <= CT.DRIFT_TOLERANCE).length }; };
  CT.setDeviceStatus = (code, status) => {
    const d = CT.device(code); if (!d) throw new Error("Unknown device");
    const was = d.status; d.status = status;
    CT.audit("DEVICE_" + status, "biometric_devices", code, { from: was });
    if (status === "OFFLINE") CT.raiseAlert({ key: "DEVOFF|" + code + "|" + Date.now(), severity: "DATA_QUALITY", crewId: null, msg: "Terminal " + code + " (" + d.name + ") is disconnected — scans are buffered on the device", recommended: "Check the terminal network link and power" });
    return d;
  };

  /** terminal tamper switch / malfunction report (SRC-018) */
  CT.deviceTamper = (code, kind = 'TAMPER') => {
    const d = CT.device(code); if (!d) throw new Error('Unknown device');
    d.lastTamper = { at: new Date().toISOString(), kind };
    CT.audit('DEVICE_' + kind, 'biometric_devices', code, {});
    CT.raiseAlert({ key: `TAMPER|${code}|${Date.now()}`, severity: kind === 'TAMPER' ? 'SECURITY' : 'DATA_QUALITY', crewId: null, msg: `Terminal ${code} (${d.name}) reported ${kind === 'TAMPER' ? 'a tamper event (case opened)' : 'a malfunction'}`, recommended: 'Inspect the terminal; compare its events with the journal' });
  };

  /* ------------------------------------------------------------ vessel → shore outbox (§14.1) */
  const SYNC_ENTITIES = new Set(['biometric_events', 'manual', 'ncs', 'corrections', 'exceptions', 'suspensions', 'restPlans', 'obligations', 'on_call', 'call_outs', 'operations', 'clock', 'regulatory_profiles', 'crew_acknowledgements', 'crew_assignment_roles', 'credentials', 'biometric_consents']);
  CT.outboxAdd = (row) => {
    if (!SYNC_ENTITIES.has(row.entity)) return;
    const ct = CT.data();
    const version = ct.syncOutbox.filter((x) => x.entityId === row.entityId && x.entityType === row.entity).length + 1;
    ct.syncOutbox.push({ id: CT.uid('sx'), vesselId: row.vesselId, entityType: row.entity, entityId: row.entityId, entityVersion: version, operation: row.action, eventTime: row.at, payloadHash: row.hash, createdAt: row.at, attempts: 0, status: 'PENDING', lastError: '', acknowledgedAt: null });
    if (ct.syncOutbox.length > 2000) ct.syncOutbox.splice(0, ct.syncOutbox.length - 2000);
  };
  // every audited write is also queued for the shore (outbox pattern)
  const audit0 = CT.audit;
  CT.audit = (...args) => { const row = audit0(...args); Object.freeze(row.meta); Object.freeze(row); try { CT.outboxAdd(row); } catch (e) { console.warn(e); } return row; };

  /** shore store (simulated cloud). Statutory records are append-only ashore too: a second copy with a different
   *  payload hash is a CONFLICT for reconciliation, never last-write-wins (INT-010). */
  CT.shore = () => { const ct = CT.data(); ct.shoreStore = ct.shoreStore || { records: {}, conflicts: [] }; return ct.shoreStore; };
  CT.syncBatch = () => {
    const ct = CT.data();
    const res = { sent: 0, accepted: 0, conflicts: 0, offline: !ct.online };
    if (!ct.online) { ct.syncOutbox.filter((x) => x.status === 'PENDING').forEach((x) => { x.attempts++; x.lastError = 'No connectivity — will retry'; }); return res; }
    const shore = CT.shore();
    for (const x of ct.syncOutbox.filter((y) => y.status === 'PENDING').slice(0, 500)) {
      res.sent++; x.attempts++;
      const key = `${x.entityType}|${x.entityId}|${x.entityVersion}`;
      const have = shore.records[key];
      if (have && have.payloadHash !== x.payloadHash) {
        x.status = 'CONFLICT'; x.lastError = 'Shore holds a different version — sent to reconciliation';
        shore.conflicts.push({ key, vessel: x.payloadHash, shore: have.payloadHash, at: new Date().toISOString() }); res.conflicts++;
        continue;
      }
      shore.records[key] = { payloadHash: x.payloadHash, receivedAt: new Date().toISOString() };
      x.status = 'ACKNOWLEDGED'; x.acknowledgedAt = new Date().toISOString(); x.lastError = ''; res.accepted++;
    }
    return res;
  };

  /* ------------------------------------------------------------ shore → vessel configuration packages (§14.2, UI-034) */
  // shore signing key (simulated HSM). The vessel holds only the verification secret in this simulation.
  const SHORE_KEY = 'navium-shore-signing-key-sim-2026';
  const canonJSON = (o) => JSON.stringify(o, Object.keys(o).sort());
  CT.signPackage = (pkg) => NV.sha256(SHORE_KEY + '|' + pkg.version + '|' + pkg.contentsHash);
  CT.verifyPackage = (pkg) => NV.sha256(JSON.stringify(pkg.contents)) === pkg.contentsHash && CT.signPackage(pkg) === pkg.signature;
  /** shore publishes a signed package to the vessel (shore user simulated) */
  CT.publishPackage = ({ profiles, recipients, effective, note }) => {
    const ct = CT.data();
    const n = ct.packages.length + 1;
    const contents = { profiles, recipients: recipients || null, effective, note: note || '' };
    const pkg = { id: CT.uid('pk'), version: `RP-${new Date().getUTCFullYear()}.${String(n).padStart(3, '0')}`, contents, contentsHash: NV.sha256(JSON.stringify(contents)), createdBy: CT.user().username + ' (shore)', createdAt: new Date().toISOString(), status: 'RECEIVED', receivedAt: new Date().toISOString(), appliedAt: null, error: '' };
    pkg.signature = CT.signPackage(pkg);
    ct.packages.push(pkg);
    CT.audit('CONFIG_PACKAGE_RECEIVED', 'config_packages', pkg.id, { version: pkg.version });
    return pkg;
  };
  /** vessel applies a package atomically after verifying the signature; tampered packages are rejected and alerted (INT-013) */
  CT.applyPackage = (id, ackBy) => {
    const ct = CT.data();
    const pkg = ct.packages.find((p) => p.id === id);
    if (!pkg) throw new Error('Package not found');
    if (pkg.status === 'APPLIED') throw new Error('Package already applied');
    if (!CT.verifyPackage(pkg)) {
      pkg.status = 'REJECTED'; pkg.error = 'Signature verification failed — package not applied';
      CT.audit('CONFIG_PACKAGE_REJECTED', 'config_packages', id, { version: pkg.version });
      CT.raiseAlert({ key: `PKG|${id}`, severity: 'SECURITY', crewId: null, msg: `Configuration package ${pkg.version} failed signature verification and was rejected`, recommended: 'Contact the shore office; do not apply manually' });
      return pkg;
    }
    const before = NV.clone(ct.config);
    try {
      const next = NV.clone(ct.config);
      next.profiles = NV.clone(pkg.contents.profiles);
      next.packageVersion = pkg.version; next.packageReceived = pkg.receivedAt; next.source = 'SHORE_PACKAGE';
      if (!['STCW', 'MLC', 'US'].some((k) => next.profiles[k]?.enabled)) throw new Error('Package selects no profile');
      ct.config = next; // atomic swap
      if (pkg.contents.recipients) ct.recipients = NV.clone(pkg.contents.recipients);
      ct.configHistory.push({ at: new Date().toISOString(), by: ackBy || CT.user().username, reason: `Configuration package ${pkg.version} applied${pkg.contents.note ? ' — ' + pkg.contents.note : ''}`, effective: pkg.contents.effective, before, after: NV.clone(ct.config), package: pkg.version });
      pkg.status = 'APPLIED'; pkg.appliedAt = new Date().toISOString(); pkg.ackBy = ackBy || CT.user().username;
      CT.audit('CONFIG_PACKAGE_APPLIED', 'config_packages', id, { version: pkg.version, effective: pkg.contents.effective });
    } catch (e) {
      ct.config = before; pkg.status = 'ERROR'; pkg.error = e.message;
      CT.audit('CONFIG_PACKAGE_ERROR', 'config_packages', id, { error: e.message });
    }
    return pkg;
  };

  /* ------------------------------------------------------------ the /api/v1 router (§9–§11) */
  const ROUTES = [];
  const route = (method, pattern, perm, handler, opts = {}) => ROUTES.push({ method, re: new RegExp('^/api/v1' + pattern.replace(/\{(\w+)\}/g, '(?<$1>[^/?]+)') + '$'), perm, handler, ...opts });
  class ApiError extends Error { constructor(status, code, message, field) { super(message); this.status = status; this.code = code; this.field = field; } }
  const need = (cond, status, code, message, field) => { if (!cond) throw new ApiError(status, code, message, field); };
  const page = (list, q) => {
    const limit = Math.min(200, Math.max(1, +q.limit || 50));
    const start = q.cursor ? +atob(q.cursor) : 0;
    const items = list.slice(start, start + limit);
    return { data: { items, total: list.length }, nextCursor: start + limit < list.length ? btoa(String(start + limit)) : null };
  };
  const PERMS = {
    any: () => !!NV.auth?.user,
    admin: () => NV.can('edit'),
    plan: () => NV.can('plan'),
    approve: () => NV.can('approve'),
    master: () => NV.can('master'),
    technical: () => NV.isAdmin(),
    gateway: (h) => h['X-Service'] === 'gateway',
    sync: (h) => h['X-Service'] === 'sync',
  };
  const iso = (v, field) => { need(typeof v === 'string' && /Z$/.test(v) && !isNaN(Date.parse(v)), 400, 'INVALID_TIMESTAMP', `${field} must be ISO 8601 UTC ending in Z`, field); return v; };
  const reqd = (b, fields) => fields.forEach((f) => need(b[f] !== undefined && b[f] !== null && b[f] !== '', 400, 'REQUIRED', `${f} is required`, f));

  NV.api = {
    routes: ROUTES,
    /** call an endpoint: NV.api.request('POST', '/api/v1/...', { body, headers }) → envelope */
    request(method, path, { body = null, headers = {} } = {}) {
      const requestId = CT.uid('req');
      const [p, qs] = path.split('?');
      const query = Object.fromEntries(new URLSearchParams(qs || ''));
      const rt = ROUTES.find((r) => r.method === method && r.re.test(p));
      const env = (status, data, errors, extra = {}) => ({ requestId, correlationId: CT._corr || requestId, status, data: data ?? null, errors: errors || [], ...extra });
      if (!rt) return env(ROUTES.some((r) => r.re.test(p)) ? 405 : 404, null, [{ code: ROUTES.some((r) => r.re.test(p)) ? 'METHOD_NOT_ALLOWED' : 'NOT_FOUND', message: `${method} ${p}` }]);
      if (!PERMS[rt.perm](headers)) return env(rt.perm === 'gateway' || rt.perm === 'sync' ? 401 : 403, null, [{ code: rt.perm === 'gateway' || rt.perm === 'sync' ? 'SERVICE_AUTH_REQUIRED' : 'FORBIDDEN', message: `Requires ${rt.perm} permission` }]);
      const ct = CT.data();
      ct.idem = ct.idem || {};
      const key = headers['Idempotency-Key'];
      const bodyHash = NV.sha256(JSON.stringify(body || {}));
      if (method === 'POST' && key) {
        const prev = ct.idem[`${p}|${key}`];
        if (prev) return prev.bodyHash === bodyHash ? { ...prev.response, replayed: true } : env(409, null, [{ code: 'IDEMPOTENCY_CONFLICT', message: 'Same Idempotency-Key with a different body' }]);
      }
      let out;
      try {
        out = CT.correlate(() => {
          const r = rt.handler({ body: body || {}, query, params: rt.re.exec(p).groups || {}, headers });
          return env(r.status || 200, r.data, null, r.nextCursor !== undefined ? { nextCursor: r.nextCursor } : {});
        });
        if (method !== 'GET') CT.save();
      } catch (e) {
        out = e instanceof ApiError ? env(e.status, null, [{ code: e.code, field: e.field, message: e.message }]) : env(/approver|raised this request/i.test(e.message) ? 403 : 422, null, [{ code: /approver|raised this request/i.test(e.message) ? 'SEGREGATION_OF_DUTIES' : 'BUSINESS_RULE', message: e.message }]);
        if (method !== 'GET') CT.save();
      }
      // event-driven recalculation (§5): never allowed to fail the request
      if (rt.recalc && out.status < 300 && CT.syncNow) { try { CT.syncNow(true); } catch (e) { console.warn(e); } }
      if (method === 'POST' && key && out.status < 300) { ct.idem[`${p}|${key}`] = { bodyHash, response: out }; const ks = Object.keys(ct.idem); if (ks.length > 500) delete ct.idem[ks[0]]; }
      ct.apiLog = ct.apiLog || [];
      ct.apiLog.push({ at: new Date().toISOString(), method, path: p, status: out.status, requestId, actor: headers['X-Service'] || CT.user().username });
      if (ct.apiLog.length > 300) ct.apiLog.splice(0, ct.apiLog.length - 300);
      return out;
    },
  };

  /* ---- biometric gateway ---- */
  route('POST', '/biometric/events', 'gateway', ({ body: b }) => {
    reqd(b, ['deviceCode', 'deviceEpoch', 'deviceEventKey', 'crewExternalId', 'credentialType', 'eventUtc', 'authenticationResult']);
    need(['FINGERPRINT', 'CARD_PIN', 'FACE'].includes(b.credentialType), 400, 'INVALID_ENUM', 'credentialType must be FINGERPRINT, CARD_PIN or FACE', 'credentialType');
    need(!b.declaredIntent || ['WORK_START', 'WORK_END', 'NONE'].includes(b.declaredIntent), 400, 'INVALID_ENUM', 'declaredIntent must be WORK_START, WORK_END or NONE', 'declaredIntent');
    iso(b.eventUtc, 'eventUtc');
    const dev = CT.device(b.deviceCode);
    need(dev, 422, 'UNKNOWN_DEVICE', 'Device is not registered', 'deviceCode');
    need(dev.status !== 'DISABLED', 422, 'DEVICE_DISABLED', 'Device is disabled', 'deviceCode');
    need(!b.deviceSerial || b.deviceSerial === dev.serial, 422, 'DEVICE_SERIAL_MISMATCH', 'Device serial does not match the registry', 'deviceSerial');
    const r = CT.ingest({ ...b, authResult: b.authenticationResult });
    return { status: r.duplicate ? 200 : 201, data: { eventId: r.event.eventId, duplicate: !!r.duplicate, processingState: r.proc?.state, interpretedAction: r.proc?.interpreted || null, confirm: r.interpretation?.confirm || r.interpretation?.prompt || null } };
  }, { recalc: true });
  route('GET', '/biometric/events', 'technical', ({ query }) => { const ct = CT.data(); const list = ct.events.filter((e) => !query.seafarerId || e.crewId === query.seafarerId).map((e) => ({ ...e, processing: ct.proc[e.eventId] || null })); return page(list, query); });
  route('DELETE', '/biometric/events/{id}', 'any', () => { throw new ApiError(405, 'APPEND_ONLY', 'biometric_events is insert-only; use a correction request'); });
  route('PUT', '/biometric/events/{id}', 'any', () => { throw new ApiError(405, 'APPEND_ONLY', 'biometric_events is insert-only; use a correction request'); });
  route('DELETE', '/audit/{id}', 'any', () => { throw new ApiError(405, 'APPEND_ONLY', 'audit_logs is insert-only'); });
  route('GET', '/biometric/devices', 'technical', ({ query }) => page(CT.data().devices, query));
  route('POST', '/biometric/devices', 'admin', ({ body }) => ({ status: 201, data: CT.registerDevice(body) }));
  route('POST', '/biometric/devices/{id}/heartbeat', 'gateway', ({ params, body }) => { const d = CT.device(params.id); need(d, 404, 'NOT_FOUND', 'Unknown device'); d.lastHeartbeat = new Date().toISOString(); if (typeof body.clockDriftSeconds === 'number') d.driftSec = body.clockDriftSeconds; if (typeof body.bufferedEvents === 'number') d.buffer = body.bufferedEvents; return { data: { ok: true } }; });
  route('POST', '/biometric/enrolments', 'admin', ({ body: b }) => {
    reqd(b, ['seafarerId', 'consentDecision']);
    need(store.crew(b.seafarerId), 404, 'NOT_FOUND', 'Unknown seafarer', 'seafarerId');
    const cs = CT.recordConsent(b.seafarerId, b.consentDecision);
    if (b.consentDecision === 'ACCEPTED' && b.credentialType !== 'CARD_PIN') { CT.enrolFingerprint(b.seafarerId, b.fingers || ['Right index'], b.quality || 90, cs.id); return { status: 201, data: { consentId: cs.id, credential: 'FINGERPRINT' } }; }
    CT.issueFallback(b.seafarerId, b.consentDecision === 'DECLINED' ? 'Declined biometric processing' : 'Fallback requested');
    return { status: 201, data: { consentId: cs.id, credential: 'CARD_PIN' } };
  });
  route('DELETE', '/biometric/credentials/{id}', 'admin', ({ params }) => { need(store.crew(params.id), 404, 'NOT_FOUND', 'Unknown seafarer'); CT.withdrawConsent(params.id); return { data: { revoked: true, retainedAs: 'REVOKED' } }; });

  /* ---- seafarers, assignments, records ---- */
  route('GET', '/seafarers/{id}', 'any', ({ params }) => { const c = store.crew(params.id); need(c, 404, 'NOT_FOUND', 'Unknown seafarer'); need(NV.canSee(c.id), 403, 'FORBIDDEN', 'Own record only'); const { overtime, ...pub } = c; return { data: { ...pub, credential: { type: CT.credential(c).type, enrolled: CT.credential(c).enrolled } } }; });
  route('GET', '/workrest/{id}', 'any', ({ params, query }) => { const c = store.crew(params.id); need(c, 404, 'NOT_FOUND', 'Unknown seafarer'); need(NV.canSee(c.id), 403, 'FORBIDDEN', 'Own data only'); return page(CT.sessions(c.id).map((s) => ({ startUtc: CT.minToIso(s.start), endUtc: s.end === null ? null : CT.minToIso(s.end), locations: s.locations.map((l) => l.location), startEventId: s.startEvent, endEventId: s.endEvent })), query); });
  route('POST', '/manual-entries', 'plan', ({ body: b }) => { reqd(b, ['seafarerId', 'startUtc', 'endUtc', 'explanation']); iso(b.startUtc, 'startUtc'); iso(b.endUtc, 'endUtc'); return { status: 201, data: CT.addManual({ crewId: b.seafarerId, start: b.startUtc, end: b.endUtc, reason: b.explanation, reasonCode: b.reasonCode, activity: b.activity, location: b.location, evidence: b.evidence }) }; }, { recalc: true });
  route('POST', '/on-call-periods', 'plan', ({ body: b }) => { reqd(b, ['seafarerId', 'startUtc', 'endUtc']); return { status: 201, data: CT.recordOnCall({ crewId: b.seafarerId, start: iso(b.startUtc, 'startUtc'), end: iso(b.endUtc, 'endUtc'), note: b.note }) }; }, { recalc: true });
  route('POST', '/call-outs', 'plan', ({ body: b }) => { reqd(b, ['seafarerId', 'startUtc', 'endUtc']); return { status: 201, data: CT.recordCallOut({ crewId: b.seafarerId, start: iso(b.startUtc, 'startUtc'), end: iso(b.endUtc, 'endUtc'), reason: b.reason, alarmRef: b.alarmRef }) }; }, { recalc: true });
  route('POST', '/operational-events', 'plan', ({ body: b }) => { reqd(b, ['eventType', 'startUtc', 'endUtc', 'participants']); need(['DRILL', 'EMERGENCY', 'OPERATION'].includes(b.eventType), 400, 'INVALID_ENUM', 'eventType', 'eventType'); return { status: 201, data: CT.recordOp({ type: b.eventType, start: iso(b.startUtc, 'startUtc'), end: iso(b.endUtc, 'endUtc'), description: b.description, participants: b.participants }) }; }, { recalc: true });
  route('POST', '/clock-changes', 'admin', ({ body: b }) => { reqd(b, ['effectiveUtc', 'offsetAfterMinutes']); return { status: 201, data: CT.addClockChange({ utc: iso(b.effectiveUtc, 'effectiveUtc'), after: +b.offsetAfterMinutes, reason: b.reason }) }; }, { recalc: true });

  /* ---- predictions & compliance ---- */
  route('POST', '/predictions/simulate', 'plan', ({ body: b }) => {
    reqd(b, ['seafarerId', 'date', 'slots']);
    const c = store.crew(b.seafarerId); need(c, 404, 'NOT_FOUND', 'Unknown seafarer');
    need(NV.S.valid(b.slots), 400, 'INVALID_SLOTS', 'slots must be 48 characters of 0/1/2', 'slots');
    const ev = NV.evaluate(c, D.add(b.date, -1), D.add(b.date, 2), { [b.date]: { s: b.slots } });
    return { data: Object.entries(ev).map(([date, r]) => ({ date, findings: (r.ncs || []).map((n) => ({ ruleSet: n.rs, rule: n.rule, text: n.msg, predicted: !!n.predicted })) })) };
  });
  route('GET', '/predictions', 'admin', ({ query }) => page([...CT.data().forecasts].reverse(), query));
  route('GET', '/compliance/results', 'any', ({ query }) => {
    const list = U_onboard().filter((c) => !query.seafarerId || c.id === query.seafarerId).filter((c) => NV.canSee(c.id));
    return page(list.flatMap((c) => CT.currentStatus(c).assessment.ruleSets.map((r) => ({ seafarerId: c.id, profile: r.rs.profile, ruleSet: r.rs.id, status: r.st.status, reason: r.applicable ? null : r.reason, engineVersion: CT.ENGINE_VERSION }))), query);
  });
  route('POST', '/compliance/recalculate', 'admin', () => { CT.sync(); CT.audit('COMPLIANCE_RECALCULATED', 'compliance_runs', '', { forced: true }); return { status: 202, data: { runId: CT.data().runs.at(-1)?.id } }; });
  route('GET', '/regulatory/profiles', 'any', () => ({ data: { packageVersion: CT.config().packageVersion, profiles: CT.config().profiles, ruleSets: CT.ruleSets().map((r) => ({ id: r.id, profile: r.profile, source: r.source, drill: r.drill, rules: r.rules.map((x) => ({ code: x.code, windowMinutes: x.W, thresholdMinutes: x.thr })) })) } }));
  route('POST', '/regulatory/rule-versions', 'admin', () => { throw new ApiError(403, 'SHORE_ONLY', 'Rule versions are created ashore and arrive in a signed configuration package'); });

  /* ---- workflows ---- */
  route('POST', '/nonconformities', 'admin', () => { CT.sync(); return { status: 202, data: { note: 'N/C records are created by the compliance engine from actual records' } }; });
  route('POST', '/exceptions', 'plan', ({ body: b }) => { reqd(b, ['exceptionType', 'seafarerIds', 'startUtc', 'endUtc', 'legalBasis']); need(b.exceptionType !== 'MASTER_SUSPENSION', 400, 'USE_MASTER_SUSPENSIONS', 'Use /master-suspensions'); return { status: 201, data: CT.requestException({ type: b.exceptionType, crewIds: b.seafarerIds, start: iso(b.startUtc, 'startUtc'), end: iso(b.endUtc, 'endUtc'), basis: b.legalBasis, reference: b.reference, circumstances: b.circumstances, evidenceRef: b.evidenceRef, ncId: b.ncId }) }; });
  route('POST', '/master-suspensions', 'master', ({ body: b }) => { reqd(b, ['seafarerIds', 'startUtc', 'reason']); return { status: 201, data: CT.recordSuspension({ crewIds: b.seafarerIds, start: iso(b.startUtc, 'startUtc'), end: b.endUtc ? iso(b.endUtc, 'endUtc') : null, reason: b.reason, legalBasis: b.legalBasis, narrative: b.narrative }) }; }, { recalc: true });
  route('POST', '/corrections', 'plan', ({ body: b }) => { reqd(b, ['entityType', 'entityId', 'corrected', 'reason']); return { status: 201, data: CT.requestCorrection({ entityType: b.entityType, entityId: b.entityId, corrected: b.corrected, reason: b.reason }) }; });
  route('POST', '/rest-plans', 'plan', ({ body: b }) => { reqd(b, ['seafarerId', 'startUtc', 'endUtc']); return { status: 201, data: CT.proposeRestPlan({ crewId: b.seafarerId, start: iso(b.startUtc, 'startUtc'), end: iso(b.endUtc, 'endUtc'), obligationId: b.obligationId, note: b.note }) }; });
  route('POST', '/approvals', 'approve', ({ body: b }) => { reqd(b, ['list', 'id', 'decision']); need(['APPROVED', 'REJECTED'].includes(b.decision), 400, 'INVALID_ENUM', 'decision', 'decision'); return { data: CT.approve(b.list, b.id, b.decision, b.reason) }; }, { recalc: true });
  route('POST', '/acknowledgements', 'any', ({ body: b }) => { reqd(b, ['seafarerId', 'date', 'text']); return { status: 201, data: CT.raiseDiscrepancy({ crewId: b.seafarerId, date: b.date, text: b.text }) }; });
  route('POST', '/notifications/{id}/acknowledge', 'any', ({ params }) => { need(CT.data().alerts.some((a) => a.id === params.id), 404, 'NOT_FOUND', 'Unknown notification'); CT.ackAlert(params.id); return { data: { acknowledged: true } }; });
  route('GET', '/timesheets', 'any', ({ query }) => { reqd(query, ['seafarerId', 'month']); const c = store.crew(query.seafarerId); need(c, 404, 'NOT_FOUND', 'Unknown seafarer'); need(NV.canSee(c.id), 403, 'FORBIDDEN', 'Own record only'); const [y, m] = query.month.split('-').map(Number); const ev = NV.evaluateMonth(c, y, m - 1); const today = CT.localDateOf(CT.nowMin()); return { data: { seafarer: c.name, month: query.month, recordHash: store.recordHash(c.id, query.month), days: Object.entries(ev).map(([date, r]) => { const incomplete = r.off || r.unknown > 0 || date >= today; return { date, slots: store.day(c.id, date)?.s || null, workMinutes: incomplete ? null : Math.round(r.work * 60), restMinutes: incomplete ? null : Math.round(r.rest * 60), dayMinutes: r.off ? null : Math.round(r.dayLength * 60), status: r.off ? 'NOT_ONBOARD' : r.regulatoryPending ? 'REGULATORY_VALIDATION_PENDING' : incomplete || r.dq ? 'DATA_QUALITY' : r.ncs.length ? 'NON_CONFORMITY' : 'ASSESSED', findings: (r.ncs || []).map((n) => n.msg) }; }) } }; });
  route('GET', '/audit', 'technical', ({ query }) => { const p = page([...CT.data().audit].reverse(), query); return { data: { verification: CT.verifyChains(), items: p.data.items }, nextCursor: p.nextCursor }; });

  /* ---- sync ---- */
  route('POST', '/sync/batches', 'sync', () => ({ status: 202, data: CT.syncBatch() }));
  route('GET', '/sync/config-packages', 'sync', ({ query }) => page(CT.data().packages.map(({ contents, ...p }) => p), query));
  route('POST', '/sync/config-packages/{id}/receipt', 'sync', ({ params }) => { const p = CT.data().packages.find((x) => x.id === params.id); need(p, 404, 'NOT_FOUND', 'Unknown package'); return { data: { id: p.id, version: p.version, status: p.status, receivedAt: p.receivedAt, appliedAt: p.appliedAt, error: p.error } }; });

  function U_onboard() { return store.crewSorted().filter((c) => store.onboard(c, D.today())); }
})();
