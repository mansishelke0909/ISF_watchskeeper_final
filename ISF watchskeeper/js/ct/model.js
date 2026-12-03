/* Navium CrewTime — data model, permissions, audit hash chain and biometric event processing
 *
 * Implements (browser edition, simulated hardware):
 *   SRC-020…028, 137, 138  terminal events, declared intent, fallback credential, duplicates, out-of-order
 *   SRC-124, 147           append-only audit log and raw events with SHA-256 hash chains
 *   SRC-144                segregation of duties (requester ≠ approver)
 * All times are stored as ISO UTC strings; calculations use integer UTC minutes.
 */
(function () {
  'use strict';
  const { D, store } = NV;
  const CT = (NV.CT = NV.CT || {});

  /* ---------------------------------------------------------------- time helpers */
  CT.MIN = 60000;
  CT.clockOverride = null; // tests can freeze "now"
  CT.nowMin = () => (CT.clockOverride !== null ? CT.clockOverride : Math.floor(Date.now() / CT.MIN));
  CT.isoToMin = (iso) => Math.floor(Date.parse(iso) / CT.MIN); // truncates seconds (REG-054)
  CT.minToIso = (m) => new Date(m * CT.MIN).toISOString();
  CT.baseOffset = () => {
    const v = store.data.vessel;
    if (typeof v.utcOffset !== 'number') v.utcOffset = -new Date().getTimezoneOffset();
    return v.utcOffset;
  };
  /** ship's UTC offset (minutes) in force at a UTC minute, from recorded clock changes (SRC-135) */
  CT.offsetAt = (utcMin) => {
    let off = CT.baseOffset();
    for (const c of CT.clockChanges()) { if (utcMin >= CT.isoToMin(c.utc)) off = c.after; else break; }
    return off;
  };
  CT.clockChanges = () => [...(store.data.ct?.clock || [])].sort((a, b) => a.utc.localeCompare(b.utc));
  /** UTC minute of a ship's local date + minute of day */
  CT.localToUtc = (date, minuteOfDay = 0) => {
    const local = D.toUTC(date) / CT.MIN + minuteOfDay;
    let off = CT.offsetAt(local - CT.baseOffset());
    off = CT.offsetAt(local - off);
    return local - off;
  };
  CT.dayStart = (date) => CT.localToUtc(date, 0);
  CT.dayEnd = (date) => CT.localToUtc(D.add(date, 1), 0);
  CT.localDateOf = (utcMin) => D.fromUTC((utcMin + CT.offsetAt(utcMin)) * CT.MIN);
  CT.fmtLocal = (utcMin) => {
    if (utcMin === null || utcMin === undefined) return '—';
    const off = CT.offsetAt(utcMin);
    const d = new Date((utcMin + off) * CT.MIN);
    return `${D.fmt(d.toISOString().slice(0, 10))} ${d.toISOString().slice(11, 16)}`;
  };
  CT.fmtTime = (utcMin) => new Date((utcMin + CT.offsetAt(utcMin)) * CT.MIN).toISOString().slice(11, 16);
  CT.fmtOffset = (off) => `UTC${off >= 0 ? '+' : '−'}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}:${String(Math.abs(off) % 60).padStart(2, '0')}`;
  CT.fmtDur = (min) => `${Math.floor(Math.abs(min) / 60)} h ${String(Math.abs(min) % 60).padStart(2, '0')} m`;
  /** ISO from a datetime-local input value interpreted in ship's time */
  CT.shipInputToIso = (v) => {
    if (!v) return null;
    const [date, time] = v.split('T');
    const [h, m] = time.split(':').map(Number);
    return CT.minToIso(CT.localToUtc(date, h * 60 + m));
  };
  CT.isoToShipInput = (iso) => {
    if (!iso) return '';
    const m = CT.isoToMin(iso);
    return new Date((m + CT.offsetAt(m)) * CT.MIN).toISOString().slice(0, 16);
  };

  /* ---------------------------------------------------------------- store */
  const LISTS = ['devices', 'events', 'dupReceipts', 'manual', 'ops', 'onCall', 'callOuts', 'clock', 'suspensions', 'exceptions', 'corrections', 'ncs', 'obligations', 'restPlans', 'alerts', 'outbox', 'audit', 'forecasts', 'configHistory', 'runs', 'backups', 'consents', 'syncOutbox', 'packages', 'acks'];
  CT.data = () => {
    const d = store.data;
    if (!d.ct) d.ct = {};
    const ct = d.ct;
    LISTS.forEach((k) => { if (!Array.isArray(ct[k])) ct[k] = []; });
    if (!ct.proc || typeof ct.proc !== 'object') ct.proc = {};
    if (!ct.config) ct.config = CT.configFromLegacy(d.rules || {});
    if (!ct.config.profiles.CUSTOM) ct.config.profiles.CUSTOM = { enabled: false, minRest24: 600, minRest7d: 4620, maxWork24: 840, maxWork7d: 4320 };
    if (!ct.devices.length) ct.devices = CT.defaultDevices();
    if (!ct.recipients) ct.recipients = [{ email: 'master@navium-spirit.vessel', severities: ['IMMINENT_NC', 'ACTUAL_NC'] }, { email: 'dpa@navium.shore', severities: ['ACTUAL_NC'] }];
    if (typeof ct.online !== 'boolean') ct.online = true;
    if (!Array.isArray(ct.retention) || !ct.retention.length) ct.retention = CT.defaultRetention();
    if (!ct.seq) ct.seq = { nc: 0, ex: 0, cr: 0 };
    const v = d.vessel;
    if (typeof v.isTanker !== 'boolean') v.isTanker = /tank/i.test(v.type || '');
    if (typeof v.beyondBoundary !== 'boolean') v.beyondBoundary = true;
    CT.baseOffset();
    return ct;
  };
  CT.uid = (p) => NV.uid(p);
  CT.ENGINE_VERSION = 'crewtime-engine 1.1.0 (NAV-TECH-REG-001 v1.1)';
  /** vessel identity carried on raw events and audit rows (DB spec: vessel_id on every operational record) */
  CT.vesselId = () => 'IMO' + (store.data.vessel.imo || '0000000');
  /** default retention matrix (DB spec §8; final periods are an open item — SRC Annex B) */
  CT.defaultRetention = () => [
    { category: 'Hours of work and rest records', period: '5 years after the record date', legalHold: false, basis: 'Flag / company requirement — to confirm' },
    { category: 'Raw terminal events and audit log', period: '5 years', legalHold: false, basis: 'Evidence for inspections and disputes' },
    { category: 'N/C register, exceptions and approvals', period: '5 years after closure', legalHold: false, basis: 'ISM records' },
    { category: 'Biometric templates', period: 'Until sign-off or consent withdrawal', legalHold: false, basis: 'Data minimisation (DPDP Act 2023 / PDPA / GDPR)' },
    { category: 'Email and notification logs', period: '2 years', legalHold: false, basis: 'Operational' },
  ];
  /** correlation ID shared by all audit rows written inside one user action */
  CT.correlate = (fn) => { const prev = CT._corr; CT._corr = CT.uid('cor'); try { return fn(); } finally { CT._corr = prev; } };
  CT.user = () => NV.auth?.user || { username: 'system', role: 'system', name: 'System' };

  /* ---------------------------------------------------------------- permissions */
  CT.ROLES = {
    admin: 'Onboard administrator', master: 'Master', dept_head: 'Department head', shore: 'Shore superintendent', crew: 'Crew member',
  };
  /** edit: statutory configuration and records · approve: decide requests · plan: schedules/manual entries · master: suspension */
  NV.can = (perm) => {
    const u = NV.auth?.user;
    if (!u) return false;
    switch (perm) {
      case 'edit': return u.role === 'admin' || u.role === 'master';
      case 'approve': return u.role === 'master' || !!u.approver;
      case 'plan': return ['admin', 'master', 'dept_head'].includes(u.role);
      case 'master': return u.role === 'master';
      case 'terminal': return u.role !== 'shore';
      default: return false;
    }
  };
  /** save CrewTime records (allowed for users with the needed permission, even if not full editors) */
  CT.save = () => store.save({ system: true });

  /** Append-only history for manually recorded US-waters periods. */
  CT.changeUSWaters = ({ id, start, end, reason, remove = false }) => {
    if (NV.auth?.user?.role !== 'admin') throw new Error('Administrator access required');
    if (!reason || reason.trim().length < 5) throw new Error('Enter a reason of at least five characters');
    const v = store.data.vessel, rows = Array.isArray(v.usWaters) ? v.usWaters : [];
    const old = id ? rows.find((p) => p.id === id && p.active !== false) : null;
    if (id && !old) throw new Error('The active period was not found');
    if (remove && !old) throw new Error('Select a period to remove');
    if (!remove) {
      const a = Date.parse(start), b = Date.parse(end);
      if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) throw new Error('Enter a valid entry and later exit');
      if (rows.some((p) => p.active !== false && p.id !== id && Date.parse(p.start) < b && Date.parse(p.end) > a)) throw new Error('USA-waters periods cannot overlap');
    }
    if (!Array.isArray(v.usWaters)) v.usWaters = rows;
    const timestamp = new Date().toISOString(), actor = NV.auth.user.username;
    if (old) { old.active = false; old.supersededAt = timestamp; old.supersededBy = actor; old.reason = reason.trim(); }
    const next = remove ? null : { id: CT.uid('waters'), start, end, active: true, by: actor, recordedAt: timestamp, replaces: old?.id || null, reason: reason.trim() };
    if (next) rows.push(next);
    CT.audit(remove ? 'US_WATERS_REMOVED' : old ? 'US_WATERS_CORRECTED' : 'US_WATERS_RECORDED', 'vessel_schedule', next?.id || old.id, { previousId: old?.id || '', previousStart: old?.start || '', previousEnd: old?.end || '', start: next?.start || '', end: next?.end || '', reason: reason.trim() });
    return next;
  };

  /* ---------------------------------------------------------------- audit log (SRC-124, SRC-147) */
  const canon = (o) => JSON.stringify(o, Object.keys(o).sort());
  CT.audit = (action, entity, entityId, meta = {}) => {
    const ct = CT.data();
    const prev = ct.audit.length ? ct.audit[ct.audit.length - 1].hash : 'GENESIS';
    const u = CT.user();
    const row = { seq: ct.audit.length + 1, at: new Date().toISOString(), vesselId: CT.vesselId(), correlationId: CT._corr || CT.uid('cor'), actor: u.username, action, entity, entityId: entityId || '', meta, prev };
    row.hash = NV.sha256(prev + '|' + canon({ ...row, meta: canon(meta) }));
    ct.audit.push(row);
    return row;
  };

  /** verify the audit and raw-event hash chains */
  CT.verifyChains = () => {
    const ct = CT.data();
    const out = { audit: { ok: true, rows: ct.audit.length, brokenAt: null }, events: { ok: true, rows: ct.events.length, brokenAt: null } };
    let prev = 'GENESIS';
    for (const r of ct.audit) {
      const { hash, ...rest } = r;
      const calc = NV.sha256(prev + '|' + canon({ ...rest, meta: canon(r.meta || {}) }));
      if (r.prev !== prev || calc !== hash) { out.audit = { ok: false, rows: ct.audit.length, brokenAt: r.seq }; break; }
      prev = hash;
    }
    out.corrections = { ok: true, rows: ct.corrections.length, brokenAt: null };
    prev = 'GENESIS';
    for (let i = 0; i < ct.corrections.length; i++) {
      const c = ct.corrections[i];
      if (!c.rowHash) { prev = 'GENESIS'; continue; } // created before v1.1 chaining
      if (c.prevRowHash !== prev || CT.correctionHash(c) !== c.rowHash) { out.corrections = { ok: false, rows: ct.corrections.length, brokenAt: i + 1 }; break; }
      prev = c.rowHash;
    }
    prev = 'GENESIS';
    for (let i = 0; i < ct.events.length; i++) {
      const e = ct.events[i];
      const { rowHash, ...rest } = e;
      if (e.prevRowHash !== prev || NV.sha256(prev + '|' + canon(rest)) !== rowHash) { out.events = { ok: false, rows: ct.events.length, brokenAt: i + 1 }; break; }
      prev = rowHash;
    }
    return out;
  };

  /** hash over the immutable part of a correction (record_corrections is append-only; status lives beside it) */
  CT.correctionHash = (c) => NV.sha256(c.prevRowHash + '|' + canon({ id: c.id, ref: c.ref, entityType: c.entityType, entityId: c.entityId, original: JSON.stringify(c.original || null), corrected: JSON.stringify(c.corrected), reason: c.reason, requestedBy: c.requestedBy, requestedAt: c.requestedAt }));

  /* ---------------------------------------------------------------- effective-dated rank & duty (crew_assignment_roles) */
  /** rank / watchkeeping / designated duties in force on a date */
  CT.roleOn = (crew, date = D.today()) => {
    const h = (crew.roleHistory || []).find((r) => r.from <= date && (!r.to || date <= r.to));
    return h || ((crew.roleHistory || []).length ? { unknown: true } : { rankId: crew.rankId, watchkeeper: !!crew.watchkeeper, designatedDuties: !!crew.designatedDuties });
  };
  /** record a change of rank or duty category from a date; the previous role is closed the day before */
  CT.recordRole = (crew, before, from = D.today(), reason = '') => {
    const now = { rankId: crew.rankId, watchkeeper: !!crew.watchkeeper, designatedDuties: !!crew.designatedDuties };
    if (before && before.rankId === now.rankId && before.watchkeeper === now.watchkeeper && before.designatedDuties === now.designatedDuties) return false;
    const h = (crew.roleHistory = crew.roleHistory || []);
    if (!h.length && before) h.push({ ...before, from: (crew.terms || []).map((t) => t.from).sort()[0] || '2000-01-01', to: null, by: 'migration' });
    const open = h.find((r) => !r.to);
    if (open) { if (open.from >= from) h.splice(h.indexOf(open), 1); else open.to = D.add(from, -1); }
    h.push({ ...now, from, to: null, by: CT.user().username, reason });
    CT.audit('CREW_ROLE_CHANGED', 'crew_assignment_roles', crew.id, { from, before: before || null, after: now, reason });
    return true;
  };

  /* ---------------------------------------------------------------- configuration (UI-013) */
  CT.defaultConfig = () => ({
    packageVersion: 'RP-2026.11-local', packageReceived: new Date().toISOString(),
    profiles: {
      MLC: { enabled: false, formulation: 'REST_MIN', restQualifyMin: 60, drill: 'COUNT_AND_ASSESS',
        agreement: { enabled: false, reference: '', restMin24: 600, restMin7d: 4620, workMax24: 840, workMax7d: 4320 } },
      STCW: { enabled: true, restQualifyMin: 60, drill: 'COUNT_AND_ASSESS', para9: { adopted: false, flagRef: '' } },
      CUSTOM: { enabled: false, minRest24: 600, minRest7d: 4620, maxWork24: 840, maxWork7d: 4320 },
      US: { enabled: false, restQualifyMin: 60, scopeNote: 'US-flag vessels only (to be confirmed by legal reviewer — OI-02)',
        tanker: { enabled: true, drill: 'COUNT_BUT_EXEMPT' }, stcwRest: { enabled: true, drill: 'COUNT_AND_ASSESS' } },
    },
    attentionMargin: 60, imminentLead: 360, horizon: 4320, openSessionLimit: 960, scheduleAsActual: true,
  });
  /** map the earlier regime settings onto CrewTime profiles (one-time migration) */
  CT.configFromLegacy = (r) => {
    const c = CT.defaultConfig();
    const keys = [r.active, r.second].filter(Boolean);
    if (keys.length) {
      c.profiles.STCW.enabled = keys.some((k) => k === 'stcw2010' || k === 'stcw95');
      if (keys.some((k) => ['iloRest', 'iloFlex', 'iloWork', 'custom'].includes(k))) {
        c.profiles.MLC.enabled = true;
        c.profiles.MLC.formulation = keys.includes('iloWork') ? 'WORK_MAX' : 'REST_MIN';
      }
      if (keys.includes('opa90') || r.opa90) c.profiles.US.enabled = true;
      if (r.manila || r.reduced) { c.profiles.STCW.para9.adopted = true; c.profiles.STCW.para9.flagRef = 'Migrated from earlier settings — confirm flag reference'; }
      if (!c.profiles.STCW.enabled && !c.profiles.MLC.enabled && !c.profiles.US.enabled) c.profiles.STCW.enabled = true;
    }
    return c;
  };
  CT.config = () => CT.data().config;
  /** change configuration with authority, reason and effective date (SRC-053); history retained */
  CT.changeConfig = (mutator, reason, effective) => {
    const ct = CT.data();
    const before = JSON.stringify(ct.config);
    mutator(ct.config);
    ct.configHistory.push({ at: new Date().toISOString(), by: CT.user().username, reason, effective, before: JSON.parse(before), after: NV.clone(ct.config) });
    CT.audit('CONFIG_CHANGED', 'regulatory_profiles', '', { reason, effective });
  };

  /* ---------------------------------------------------------------- devices (UI-005) */
  CT.defaultDevices = () => [
    { id: 'dev-brg', code: 'NAV-BRG-01', location: 'BRIDGE', name: 'Navigation Bridge', manufacturer: 'Simulated', model: 'FP-Terminal S1', serial: 'SIM-BRG-0001', ip: '10.10.20.11', firmware: '1.4.2', epoch: 1, seq: 0, status: 'ONLINE', driftSec: 1, lastEvent: null, buffer: 0 },
    { id: 'dev-ccr', code: 'NAV-CCR-01', location: 'CCR', name: 'Cargo Control Room', manufacturer: 'Simulated', model: 'FP-Terminal S1', serial: 'SIM-CCR-0001', ip: '10.10.20.12', firmware: '1.4.2', epoch: 1, seq: 0, status: 'ONLINE', driftSec: 0, lastEvent: null, buffer: 0 },
    { id: 'dev-ecr', code: 'NAV-ECR-01', location: 'ECR', name: 'Engine Control Room', manufacturer: 'Simulated', model: 'FP-Terminal S1', serial: 'SIM-ECR-0001', ip: '10.10.20.13', firmware: '1.4.2', epoch: 1, seq: 0, status: 'ONLINE', driftSec: 2, lastEvent: null, buffer: 0 },
  ];
  CT.DRIFT_TOLERANCE = 30; // seconds (API spec §7)
  CT.device = (code) => CT.data().devices.find((d) => d.code === code);

  /* ---------------------------------------------------------------- crew mapping & credentials */
  CT.crewByExternal = (ext) => store.data.crew.find((c) => (c.payrollNo || '').toLowerCase() === String(ext || '').toLowerCase());
  CT.credential = (c) => c.credential || { type: 'FINGERPRINT', consent: 'ACCEPTED', enrolled: true };

  /* ---------------------------------------------------------------- raw events (SRC-021…028, 137, 138) */
  /** current work state of a crew member at a UTC minute, from accepted events */
  CT.stateAt = (crewId, atMin, excludeId) => {
    const s = CT.sessions(crewId, excludeId);
    const open = s.find((x) => x.start <= atMin && (x.end === null || x.end > atMin));
    return open ? { state: 'WORKING', session: open } : { state: 'RESTING', session: null };
  };

  /**
   * Interpret a scan against declared intent and current state (API spec §6). Never blind-toggle.
   * returns { action, ambiguous, prompt, options }
   */
  CT.interpret = (crewId, intent, location, atMin, excludeId) => {
    const st = CT.stateAt(crewId, atMin, excludeId);
    const here = st.session ? (st.session.locations.at(-1)?.location === location) : false;
    if (st.state === 'RESTING') {
      if (intent === 'WORK_START') return { action: 'WORK_START' };
      if (intent === 'WORK_END') return { action: null, ambiguous: true, prompt: 'You are not recorded as working. Record a missing work start for the supervisor to review?', options: ['MISSING_START'] };
      return { action: 'WORK_START', confirm: 'No intent key pressed — record as WORK START?' };
    }
    if (intent === 'WORK_END') return { action: 'WORK_END' };
    if (intent === 'WORK_START') {
      if (here) return { action: null, ambiguous: true, prompt: 'You are already working at this location. No change recorded — a data-quality note is raised.', options: ['NO_CHANGE'] };
      return { action: 'LOCATION_CHANGE', confirm: `Recorded as location change to ${location} – confirm?`, options: ['LOCATION_CHANGE', 'WORK_END'] };
    }
    return here ? { action: 'WORK_END', confirm: 'Same terminal without intent — record as WORK END?' } : { action: 'LOCATION_CHANGE', confirm: 'Different terminal without intent — record as location change?' };
  };

  /**
   * Ingest one normalised event (API spec §4/§5). The raw event is appended immutably with a hash chain;
   * processing outcome is stored separately in ct.proc.
   */
  CT.ingest = (p) => {
    const ct = CT.data();
    const dev = CT.device(p.deviceCode);
    if (!dev) throw new Error('Unknown device');
    const key = `${dev.id}|${p.deviceEpoch}|${p.deviceEventKey}`;
    const dup = ct.events.find((e) => `${e.deviceId}|${e.deviceEpoch}|${e.deviceEventKey}` === key);
    if (dup) {
      ct.dupReceipts.push({ at: new Date().toISOString(), key, eventId: dup.eventId });
      CT.audit('EVENT_DUPLICATE_RECEIPT', 'biometric_events', dup.eventId, { key });
      return { duplicate: true, event: dup, proc: ct.proc[dup.eventId] };
    }
    const evMin = CT.isoToMin(p.eventUtc);
    const off = CT.offsetAt(evMin);
    const raw = {
      eventId: CT.uid('ev'), vesselId: CT.vesselId(), deviceId: dev.id, deviceCode: dev.code, deviceEpoch: p.deviceEpoch, deviceEventKey: String(p.deviceEventKey),
      crewExternalId: p.crewExternalId, credentialType: p.credentialType || 'FINGERPRINT', declaredIntent: p.declaredIntent || 'NONE',
      location: dev.location, eventUtc: p.eventUtc, localTime: new Date((evMin + off) * CT.MIN).toISOString().slice(0, 19), utcOffsetMinutes: off,
      authResult: p.authResult || 'SUCCESS', rawEventType: p.credentialType === 'CARD_PIN' ? 'CARD_PIN_VERIFY' : 'FINGERPRINT_VERIFY',
      clockDriftSeconds: p.clockDriftSeconds ?? dev.driftSec ?? 0, receivedAt: new Date().toISOString(), gatewayVersion: '1.1.0-sim',
    };
    const crew0 = raw.authResult === "SUCCESS" ? CT.crewByExternal(raw.crewExternalId) : null;
    raw.crewId = crew0 && store.onboard(crew0, CT.localDateOf(evMin)) ? crew0.id : null;
    raw.payloadHash = NV.sha256(JSON.stringify(p));
    raw.prevRowHash = ct.events.length ? ct.events[ct.events.length - 1].rowHash : 'GENESIS';
    raw.rowHash = NV.sha256(raw.prevRowHash + '|' + canon(raw));
    ct.events.push(raw);
    Object.freeze(raw); // insert-only (INT-014)
    store.version++;
    dev.lastEvent = raw.eventUtc;
    CT.audit('EVENT_RECEIVED', 'biometric_events', raw.eventId, { device: dev.code, intent: raw.declaredIntent, credential: raw.credentialType });

    // processing
    const pr = { state: 'ACCEPTED', interpreted: null, duplicate: false, outOfOrder: false, drift: Math.abs(raw.clockDriftSeconds) > CT.DRIFT_TOLERANCE, at: new Date().toISOString() };
    if (pr.drift) CT.raiseAlert({ key: `DRIFT|${raw.eventId}`, severity: 'DATA_QUALITY', crewId: raw.crewId, msg: `Terminal ${dev.code} clock drift ${raw.clockDriftSeconds} s exceeds tolerance (${CT.DRIFT_TOLERANCE} s) — source time and measured drift preserved` });
    const crew = raw.crewId ? crew0 : null;
    if (!crew) {
      pr.state = raw.authResult === 'SUCCESS' ? 'UNKNOWN_USER' : 'REJECTED';
      ct.proc[raw.eventId] = pr;
      CT.raiseAlert({ key: `UNKNOWN_USER|${raw.eventId}`, severity: 'DATA_QUALITY', crewId: null, msg: `Scan at ${dev.code} by unknown or inactive user “${raw.crewExternalId}” — event retained, no session created` });
      return { event: raw, proc: pr };
    }
    // out-of-order: older than an already received event of this crew member (SRC-138)
    const later = ct.events.filter((e) => e.crewId === crew.id && e.eventId !== raw.eventId && ct.proc[e.eventId] && !ct.proc[e.eventId].manual && CT.isoToMin(e.eventUtc) > evMin);
    if (later.length) {
      pr.state = 'OUT_OF_ORDER_HELD'; pr.outOfOrder = true;
      ct.proc[raw.eventId] = pr;
      CT.raiseAlert({ key: `OOO|${raw.eventId}`, severity: 'DATA_QUALITY', crewId: crew.id, msg: `Out-of-order event from ${dev.code} held for reconciliation` });
      return { event: raw, proc: pr, crew };
    }
    const it = CT.interpret(crew.id, raw.declaredIntent, raw.location, evMin, raw.eventId);
    pr.interpreted = it.action;
    if (it.ambiguous) pr.state = 'AMBIGUOUS';
    pr.pendingConfirm = !!it.confirm;
    ct.proc[raw.eventId] = pr;
    return { event: raw, proc: pr, crew, interpretation: it };
  };

  /** resolve a terminal prompt or a supervisor decision for an event */
  CT.resolve = (eventId, action, note) => {
    const ct = CT.data();
    const pr = ct.proc[eventId];
    if (!pr) return;
    const before = { ...pr };
    if (action === 'MISSING_START' || action === 'NO_CHANGE' || action === 'UNRESOLVED') {
      pr.state = 'AMBIGUOUS'; pr.interpreted = null; pr.note = note || action;
      const e = ct.events.find((x) => x.eventId === eventId);
      CT.raiseAlert({ key: `AMB|${eventId}`, severity: 'DATA_QUALITY', crewId: e?.crewId, msg: `Ambiguous scan at ${e?.deviceCode} (${action.replace('_', ' ').toLowerCase()}) — supervisor review required` });
    } else {
      pr.state = 'ACCEPTED'; pr.interpreted = action; pr.note = note || '';
    }
    pr.pendingConfirm = false;
    pr.manual = action !== pr.interpreted || !!note;
    store.version++;
    CT.audit('EVENT_INTERPRETED', 'event_processing', eventId, { from: before.interpreted, to: pr.interpreted, state: pr.state });
  };

  /**
   * Reconciliation (SRC-138, REG-028): from the earliest held event onwards, re-interpret this crew member's
   * events in event-time order. Raw events are never changed; decisions made by a supervisor are kept.
   */
  CT.reconcile = (crewId) => {
    const ct = CT.data();
    const held = ct.events.filter((e) => e.crewId === crewId && ct.proc[e.eventId]?.state === 'OUT_OF_ORDER_HELD');
    if (!held.length) return 0;
    const from = Math.min(...held.map((e) => CT.isoToMin(e.eventUtc)));
    const redo = ct.events.filter((e) => e.crewId === crewId && ct.proc[e.eventId] && !ct.proc[e.eventId].manual && CT.isoToMin(e.eventUtc) >= from && ['ACCEPTED', 'AMBIGUOUS', 'OUT_OF_ORDER_HELD'].includes(ct.proc[e.eventId].state))
      .sort((a, b) => a.eventUtc.localeCompare(b.eventUtc) || a.receivedAt.localeCompare(b.receivedAt));
    redo.forEach((e) => { ct.proc[e.eventId] = { ...ct.proc[e.eventId], state: 'RECONCILING', prev: ct.proc[e.eventId].interpreted }; });
    store.version++;
    redo.forEach((e) => {
      const it = CT.interpret(crewId, e.declaredIntent, e.location, CT.isoToMin(e.eventUtc), e.eventId);
      ct.proc[e.eventId] = { ...ct.proc[e.eventId], state: it.ambiguous ? 'AMBIGUOUS' : 'ACCEPTED', interpreted: it.action, outOfOrder: ct.proc[e.eventId].outOfOrder, reconciledAt: new Date().toISOString(), pendingConfirm: false };
      store.version++;
      CT.audit('EVENT_RECONCILED', 'event_processing', e.eventId, { interpreted: it.action, previously: ct.proc[e.eventId].prev || null });
    });
    return redo.length;
  };

  /* ---------------------------------------------------------------- derived sessions (cached) */
  let sessCache = { v: -1, map: new Map() };
  /** continuous work sessions of a crew member from accepted events (+ approved corrections) */
  CT.sessions = (crewId, excludeId) => {
    if (sessCache.v !== store.version || excludeId) { if (!excludeId) sessCache = { v: store.version, map: new Map() }; }
    if (!excludeId && sessCache.map.has(crewId)) return sessCache.map.get(crewId);
    const ct = CT.data();
    const corr = CT.approvedCorrections('EVENT');
    const evs = ct.events
      .filter((e) => e.crewId === crewId && e.eventId !== excludeId && ct.proc[e.eventId]?.state === 'ACCEPTED' && ct.proc[e.eventId]?.interpreted)
      .map((e) => {
        const c = corr.get(e.eventId);
        return c?.void ? null : { ...e, t: c?.eventUtc ? CT.isoToMin(c.eventUtc) : CT.isoToMin(e.eventUtc), act: ct.proc[e.eventId].interpreted };
      })
      .filter(Boolean)
      .sort((a, b) => a.t - b.t);
    const out = [];
    let cur = null;
    for (const e of evs) {
      if (e.act === 'WORK_START' && !cur) cur = { start: e.t, end: null, startEvent: e.eventId, endEvent: null, locations: [{ location: e.location, from: e.t, eventId: e.eventId }] };
      else if (e.act === 'LOCATION_CHANGE' && cur) cur.locations.push({ location: e.location, from: e.t, eventId: e.eventId });
      else if (e.act === 'WORK_END' && cur) { cur.end = e.t; cur.endEvent = e.eventId; out.push(cur); cur = null; }
    }
    if (cur) out.push(cur);
    if (!excludeId) sessCache.map.set(crewId, out);
    return out;
  };
  CT.approvedCorrections = (entityType) => {
    const m = new Map();
    for (const c of CT.data().corrections) if (c.status === 'APPROVED' && c.entityType === entityType) m.set(c.entityId, { ...(m.get(c.entityId) || {}), ...c.corrected });
    return m;
  };

  /* ---------------------------------------------------------------- approvals (SRC-144) */
  /** decide a request; refuses when the approver raised it (REG-055) */
  CT.decide = (list, id, decision, reason) => {
    const ct = CT.data();
    if (!['manual', 'corrections', 'exceptions', 'acks', 'restPlans'].includes(list) || !['APPROVED', 'REJECTED'].includes(decision)) throw new Error('Invalid approval request');
    const item = ct[list].find((x) => x.id === id);
    if (!item) throw new Error('Request not found');
    const u = CT.user();
    if (!NV.can('approve')) { CT.audit('APPROVAL_REFUSED', list, id, { reason: 'no approver permission' }); throw new Error('Approver permission required'); }
    if (item.status !== 'PENDING') throw new Error('Only pending requests can be decided');
    if (item.requestedBy === u.username) {
      CT.audit('APPROVAL_REFUSED', list, id, { reason: 'segregation of duties — requester cannot approve' });
      store.save({ system: true });
      throw new Error('You raised this request – another approver is required');
    }
    item.status = decision; item.decidedBy = u.username; item.decidedAt = new Date().toISOString(); item.decisionReason = reason || '';
    CT.audit(`${list.toUpperCase()}_${decision}`, list, id, { reason });
    return item;
  };

  /* ---------------------------------------------------------------- alerts & email (SRC-063…069) */
  CT.raiseAlert = ({ key, severity, crewId, msg, ruleSet, recommended }) => {
    const ct = CT.data();
    if (ct.alerts.some((a) => a.key === key)) return null; // duplicate suppression (SRC-068)
    const a = { id: CT.uid('al'), key, severity, crewId, ruleSet: ruleSet || '', msg, recommended: recommended || '', at: new Date().toISOString(), ack: null };
    ct.alerts.push(a);
    for (const r of ct.recipients) {
      if (!r.severities.includes(severity)) continue;
      const crew = crewId ? store.crew(crewId) : null;
      ct.outbox.push({ id: CT.uid('em'), alertId: a.id, to: r.email, subject: `[${store.data.vessel.name || 'Vessel'}] ${severity.replace('_', ' ')}${crew ? ' — ' + crew.name : ''}`, queuedAt: a.at, status: 'QUEUED', attempts: 0, sentAt: null, error: '' });
    }
    return a;
  };
  /** deliver the email queue (simulated SMTP). Offline: retry with attempts; dead-letter after 5 */
  CT.processOutbox = () => {
    const ct = CT.data();
    let sent = 0, failed = 0;
    const nowMs = Date.now();
    for (const m of ct.outbox) {
      if (m.status !== 'QUEUED') continue;
      if (m.nextAttemptAt && Date.parse(m.nextAttemptAt) > nowMs && !ct.online) continue; // back off while offline
      m.attempts++;
      if (ct.online) { m.status = 'SENT'; m.sentAt = new Date().toISOString(); m.error = ''; sent++; }
      else { m.error = 'No connectivity — will retry'; m.nextAttemptAt = new Date(nowMs + 60000 * 2 ** Math.min(m.attempts, 6)).toISOString(); if (m.attempts >= 5) { m.status = 'FAILED'; m.error = 'Dead-lettered after 5 attempts'; CT.raiseAlert({ key: `EMAILDLQ|${m.id}`, severity: 'DATA_QUALITY', crewId: null, msg: `Email to ${m.to} could not be delivered after 5 attempts (“${m.subject}”)`, recommended: 'Check the ship–shore link and SMTP settings' }); } failed++; }
    }
    return { sent, failed };
  };

  /* ---------------------------------------------------------------- terminal: simulate a scan */
  CT.scan = ({ deviceCode, crew, credentialType, intent, atIso }) => {
    const dev = CT.device(deviceCode);
    if (dev.status !== 'ONLINE') {
      dev.buffer = (dev.buffer || 0) + 1;
      dev.pending = dev.pending || [];
    }
    dev.seq = (dev.seq || 0) + 1;
    const payload = {
      deviceCode, deviceEpoch: dev.epoch, deviceEventKey: dev.seq, crewExternalId: crew ? crew.payrollNo : 'UNKNOWN',
      credentialType: credentialType || 'FINGERPRINT', declaredIntent: intent || 'NONE', authResult: !crew ? 'FAILED' : (credentialType || 'FINGERPRINT') === 'FINGERPRINT' && CT.credential(crew).type !== 'FINGERPRINT' ? 'FAILED' : 'SUCCESS',
      eventUtc: atIso || new Date().toISOString(), clockDriftSeconds: dev.driftSec || 0,
    };
    if (dev.status !== 'ONLINE') { dev.pending.push(payload); return { buffered: true, payload }; }
    return CT.ingest(payload);
  };
  /** register a terminal (UI-005) */
  CT.registerDevice = ({ code, location, name, ip, serial }) => {
    const ct = CT.data();
    if (!/^[A-Z0-9-]{3,20}$/.test(code || '')) throw new Error('Device code: 3–20 characters, A–Z, 0–9 and -');
    if (ct.devices.some((d) => d.code === code)) throw new Error('A terminal with this code already exists');
    const d = { id: CT.uid('dev'), code, location: location || 'OTHER', name: name || code, manufacturer: 'Simulated', model: 'FP-Terminal S1', serial: serial || 'SIM-' + code, ip: ip || '10.10.20.' + (20 + ct.devices.length), firmware: '1.4.2', sdk: 'sim-sdk 2.0', epoch: 1, seq: 0, status: 'ONLINE', driftSec: 0, lastEvent: null, buffer: 0, registeredAt: new Date().toISOString() };
    ct.devices.push(d);
    CT.audit('DEVICE_REGISTERED', 'biometric_devices', d.code, { location: d.location, ip: d.ip });
    return d;
  };
  /** firmware update / memory clear: the vendor counter can reset, so a new epoch avoids false duplicates (DB §5.2) */
  CT.newEpoch = (code, why) => { const d = CT.device(code); d.epoch++; d.seq = 0; CT.audit('DEVICE_EPOCH_CHANGED', 'biometric_devices', code, { epoch: d.epoch, reason: why }); };
  CT.testDevice = (code) => { const d = CT.device(code); const ok = d.status === 'ONLINE'; d.lastTest = { at: new Date().toISOString(), ok, latencyMs: ok ? 8 + Math.floor(Math.random() * 30) : null }; CT.audit('DEVICE_TESTED', 'biometric_devices', code, d.lastTest); return d.lastTest; };
  /** replay events buffered at a terminal while it was offline (SRC-027) */
  CT.flushDevice = (deviceCode) => {
    const dev = CT.device(deviceCode);
    const items = dev.pending || [];
    dev.pending = []; dev.buffer = 0;
    const res = items.sort((a, b) => a.eventUtc.localeCompare(b.eventUtc)).map((p) => {
      const r = CT.ingest(p);
      if (r.proc?.pendingConfirm) CT.resolve(r.event.eventId, r.interpretation.action);
      return r;
    });
    return res.length;
  };
})();
