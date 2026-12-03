/* Navium CrewTime — traceability: UI/UX section and the traceability screen */
(function () {
  'use strict';
  const CT = NV.CT;
  const r = (id, req, status, where) => ({ id, req, status, where });

  /* ------------------------------------------------ 2. NAV-TECH-UI-001 UI/UX screen specification */
  CT.TRACE.ui = {
    title: 'UI/UX screen specification', ref: 'NAV-TECH-UI-001 v1.1',
    note: 'Every screen is in the browser edition; items that need a server, real hardware or a shore system are shown as simulated or as server edition.',
    rows: [
      r('§2', 'Global navigation by role', 'MET', 'Sidebar: Operations, CrewTime, Administration; crew see My CrewTime; role-based visibility'),
      r('§3', 'Vessel identity, ship’s time, UTC offset, rule-package version, offline / pending sync always visible', 'MET', 'Top bar: ship’s time, package + sync state, regimes; sidebar vessel name / IMO'),
      r('§3', 'Canonical status names with text, never colour alone', 'MET', 'CT.statusChip on every screen'),
      r('§3', 'Search, filters, sort, export', 'PARTIAL', 'Filters and CSV on journal, N/C, audit, traceability; long lists are capped instead of paginated'),
      r('UI-001', 'Login, lockout, audit of failed attempts', 'PARTIAL', 'Lockout after 5 failures; failed attempts audited; MFA needs the server edition'),
      r('UI-002', 'Vessel dashboard: states, statuses, risks, approvals, obligations, missing scans, open sessions, device health, sync, package', 'MET', 'Dashboard → CrewTime live compliance'),
      r('UI-003', 'Crew list with credential, enrolment, current state', 'PARTIAL', 'Credential and Now columns; transfer to another company vessel needs the multi-vessel edition'),
      r('UI-004', 'Crew profile: assignments with effective-dated roles, applicability with reasons, credentials & consent, N/C, acknowledgement', 'MET', 'Compliance → crew page, plus the Crew editor'),
      r('UI-005', 'Device registry: register, test, disable, diagnostics, epoch', 'MET', 'Event Journal → Terminals (simulated)'),
      r('UI-006', 'Enrolment with privacy notice, consent, quality, fallback credential', 'MET', 'Compliance → crew page → Enrol (simulated terminal)'),
      r('UI-007', 'Terminal: WORK START / WORK END keys, declared vs interpreted action, confirmation', 'MET', 'Terminal Simulator'),
      r('UI-008', 'Read-only event journal with all fields; raw payload for the technical role', 'MET', 'Event Journal'),
      r('UI-009', 'Work/rest calendar with on-call, unknown, drills, N/C, clock changes', 'PARTIAL', 'Hours calendar + minute timeline on the crew page; segments are not clickable'),
      r('UI-010', 'Session detail with source events, locations, calculation version', 'MET', 'Event Journal → Work sessions → click a session'),
      r('UI-011', 'Manual entry with activity, location, reason code, evidence, impact preview', 'MET', 'Work Records → Manual entries'),
      r('UI-012', 'Schedule planner with templates, on-call rosters, publish', 'PARTIAL', 'Rank schedules, future daily records and Schedule Simulation “Save as plan”; no draft / publish workflow'),
      r('UI-013', 'Profile settings: MLC formulation, para 9, short break, drill treatment, US warning, reason + effective date', 'MET', 'Regulatory Profiles'),
      r('UI-014', 'Rule detail', 'MET', 'Regulatory Profiles → Rule detail'),
      r('UI-015', 'Matrix expandable to rule sets; drill-down with window, measured, threshold, exempt minutes', 'MET', 'Compliance (Show rule sets) → crew page'),
      r('UI-016', 'Prediction centre', 'PARTIAL', 'N/C Register → Predicted N/C, and Alerts; no separate centre'),
      r('UI-017', 'Schedule simulation, current vs proposed', 'MET', 'Schedule Simulation'),
      r('UI-018', 'Email & alert settings: SMTP, test email, escalation, queue', 'MET', 'Alerts → Email & alert settings (simulated SMTP)'),
      r('UI-019', 'N/C register: predicted / actual tabs, owner, due date, export', 'MET', 'N/C Register'),
      r('UI-020', 'N/C detail: evidence, root cause, actions, references, audit history', 'MET', 'N/C Register → row'),
      r('UI-021', 'Exception request: type first, rule sets, legal basis, evidence, approver, scope warning', 'MET', 'Exceptions & Suspension'),
      r('UI-022', 'Correction request with the original value read-only', 'MET', 'Event Journal → correction'),
      r('UI-023', 'Compensatory rest planner with conflict check and simulation', 'MET', 'Rest Planning'),
      r('UI-024', 'Approval inbox; own requests visible but not approvable', 'MET', 'Approvals'),
      r('UI-025', 'IMO/ILO timesheet with clock changes, signatures, record hash', 'PARTIAL', 'Reports → Hours Record; signatures carry a record hash; clock changes shown on the timeline'),
      r('UI-026', 'Crew portal with acknowledgement and discrepancy', 'MET', 'My CrewTime (crew accounts)'),
      r('UI-027', 'Reports catalogue with generation log', 'PARTIAL', 'Reports; no generation log'),
      r('UI-028', 'Audit log with correlation ID and verify', 'MET', 'Audit Log'),
      r('UI-029', 'Backup & recovery', 'PARTIAL', 'Manual export with checksum log; no schedule or restore test'),
      r('UI-030', 'System health', 'MET', 'System Health'),
      r('UI-031', 'Ship’s clock changes: date-line type, ordered by, crew on duty', 'MET', 'Work Records → Ship’s time'),
      r('UI-032', 'On-call & call-outs: alarm reference, rest disturbance, obligation', 'MET', 'Work Records → On-call & call-outs'),
      r('UI-033', 'Master’s suspension: Master only, no approval, obligations', 'MET', 'Exceptions & Suspension'),
      r('UI-034', 'Configuration packages', 'PARTIAL', 'See the API section'),
      r('§8', 'UI acceptance checklist', 'MET', 'Checked during browser verification'),
    ],
  };

  /* ------------------------------------------------ 3. NAV-TECH-API-001 API & biometric integration */
  CT.TRACE.api = {
    title: 'API & biometric integration', ref: 'NAV-TECH-API-001 v1.1',
    note: 'The /api/v1 contract runs in-process in the browser edition; service identities are simulated. Physical terminals, TLS / mutual TLS, OIDC and vendor procurement need the server and hardware edition.',
    rows: [
      r('§2', 'Gateway isolates vendor SDK; durable inbox; core processor; automatic recalculation', 'PARTIAL', 'Simulated gateway → POST /biometric/events → CT.ingest; event-driven recalculation; no vendor SDK'),
      r('§3', 'Hardware procurement: accuracy, EMC IEC 60945, hazardous areas, liveness, UPS', 'NA', 'Procurement and proof-of-concept with a real terminal'),
      r('§3', 'Intent keys, programmable display, fallback credential', 'MET', 'Terminal Simulator: WORK START / WORK END, card + PIN, declared vs interpreted action'),
      r('§4', 'Normalised event contract (all v1.1 fields)', 'MET', 'Gateway payload; schema validated by the API (400 with field)'),
      r('§5', 'Ingestion sequence: validate, idempotency, crew mapping, insert-only, state engine, recalculation, outbox', 'MET', 'POST /api/v1/biometric/events'),
      r('§6', 'State transition table incl. ambiguous, unknown user, out-of-order, open-session limit', 'MET', 'CT.interpret / ingest / reconcile; REG-027…029, REG-050; INT-003, 004, 005, 011'),
      r('§7', 'Cross-location policy: location change by default, only WORK_END ends work', 'MET', 'INT-003, INT-011'),
      r('§8', 'Offline buffering, ordered replay, drift flag, receipt time never replaces event time', 'MET', 'Terminal offline buffer; INT-006, INT-007'),
      r('§9', 'Versioned URI, Idempotency-Key (409 on different body), cursor pagination, ISO UTC times', 'MET', 'NV.api; API-01, API-03'),
      r('§9', 'OIDC / OAuth tokens, mutual TLS service identities, ETag concurrency', 'NA', 'Server edition (simulated with X-Service header and role checks)'),
      r('§10', 'Endpoint catalogue (38 endpoints)', 'MET', 'API Console lists them; all implemented in-process'),
      r('§11', 'Envelope with requestId / correlationId, structured errors, status codes', 'MET', 'API-02; 401 / 403 / 404 / 405 / 409 / 422'),
      r('§12', 'Security: device serial / status validation, payload hash, no templates, replay protection, audit, package signature', 'PARTIAL', 'Validated in the API; TLS, secrets store, rate limiting and IACS UR E26/E27 documentation need the server edition'),
      r('§13', 'Email: queue, retry with backoff, dead letter + alert, idempotent key, delivery log', 'MET', 'Alerts → Email outbox; INT-009'),
      r('§14.1', 'Vessel → shore outbox, acknowledgements, conflicts never overwrite', 'MET', 'Configuration & Sync → Vessel → shore; INT-010'),
      r('§14.2', 'Shore → vessel signed packages, atomic apply, receipt, active version shown', 'MET', 'Configuration & Sync; top bar package version; INT-013'),
      r('§15', 'Observability: correlation IDs, metrics, health', 'MET', 'System Health; audit correlation IDs'),
      r('INT-001…015', 'Integration acceptance tests', 'MET', 'Regulatory & Integration Tests page — all pass'),
      r('§17', 'Vendor selection gate / proof of concept', 'NA', 'Hardware edition'),
    ],
  };

  /* ------------------------------------------------ 4. NAV-TECH-REG-001 regulatory calculation & testing */
  CT.TRACE.reg = {
    title: 'Regulatory calculation & testing', ref: 'NAV-TECH-REG-001 v1.1',
    note: 'The compliance engine follows the rule model and evaluation method exactly; all 55 test cases are executable in the app.',
    rows: [
      r('§3–4', 'Profiles and rule sets: STCW, MLC rest / work, US tanker work, US STCW rest; para 9; collective agreement', 'MET', 'js/ct/engine.js — CT.ruleSets'),
      r('§5.1', 'Continuous timeline from records, sessions, manual, operations, call-outs, on-call', 'MET', 'CT.timeline'),
      r('§5.2', 'Half-open windows evaluated at breakpoints {τ, τ + W}', 'MET', 'CT.evalRuleSet'),
      r('§5.3', 'Short breaks below REST_QUALIFY_MIN count as work; distinct rest periods', 'MET', 'REG-048, REG-005/006'),
      r('§5.4', 'Unknown time never rest → DATA_QUALITY; joining boundary; open sessions', 'MET', 'REG-014, REG-049, REG-050'),
      r('§5.5', 'Integer minutes; seconds truncated', 'MET', 'REG-054'),
      r('§5.6–5.7', 'Ship’s clock changes and date line', 'MET', 'REG-026, REG-051…053'),
      r('§5.8', 'Drill / emergency treatment per rule set', 'MET', 'REG-013, REG-039'),
      r('§6', 'Prediction from the plan within the horizon; earliest breach instant', 'MET', 'REG-015, REG-038'),
      r('§7', 'Exceptions never waive; Master’s suspension; compensatory rest', 'MET', 'REG-020, REG-046, REG-047, REG-018/019'),
      r('§8', 'Harmonised status model and workflow statuses', 'MET', 'CT.STATUS, N/C workflow'),
      r('§9', 'Rule versions by effective date; no rewriting of history', 'MET', 'REG-025'),
      r('REG-001…055', 'Executable regulatory test cases', 'MET', 'Regulatory & Integration Tests page — all pass'),
      r('Annex', 'Legal validation of parameters against flag-State implementation', 'NA', 'Open item for the legal reviewer (SRC Annex B)'),
    ],
  };

  /* ------------------------------------------------ traceability screen */
  NV.views.traceability = () => {
    NV.setTitle('Traceability', 'The v1.1 document package mapped to this application');
    const { esc, icon } = NV;
    const order = ['db', 'ui', 'api', 'reg', 'src'].filter((k) => CT.TRACE[k]);
    const cls = { MET: 'ok', PARTIAL: 'warn', NOT_MET: 'danger', NA: '' };
    const lbl = { MET: 'Met', PARTIAL: 'Partly met', NOT_MET: 'Not met', NA: 'Server / hardware edition' };
    let tab = order[0], f = '', q = '';
    const root = NV.mount(`<div class="grid g5 mb" data-sum></div><div class="card"><div class="tabs" data-tabs></div><div class="card-b">
      <div class="toolbar"><select data-f style="width:210px"><option value="">All statuses</option>${Object.entries(lbl).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
        <div class="input-icon" style="width:260px">${icon('search')}<input type="search" data-q placeholder="Search requirements…"></div><span class="spacer"></span><button class="btn sm" data-csv>${icon('download')}CSV</button></div>
      <p class="small muted" data-note></p><div class="table-wrap" data-t></div></div></div>`);
    const all = order.flatMap((k) => CT.TRACE[k].rows);
    root.querySelector('[data-sum]').innerHTML = Object.entries(lbl).map(([k, l]) => `<div class="card kpi"><div><div class="kpi-val">${all.filter((x) => x.status === k).length}</div><div class="kpi-lbl">${l}</div></div></div>`).join('') + `<div class="card kpi"><div><div class="kpi-val">${all.length}</div><div class="kpi-lbl">Items traced</div></div></div>`;
    NV.ctui.tabs(root, order.map((k, i) => [k, `${i + 1}. ${CT.TRACE[k].title}`]), tab, (t) => { tab = t; draw(); });
    const draw = () => {
      const d = CT.TRACE[tab];
      let rows = d.rows;
      if (f) rows = rows.filter((x) => x.status === f);
      if (q) rows = rows.filter((x) => (x.id + ' ' + x.req + ' ' + x.where).toLowerCase().includes(q));
      const n = (k) => d.rows.filter((x) => x.status === k).length;
      root.querySelector('[data-note]').innerHTML = `<b>${esc(d.ref)}</b> — ${n('MET')} met, ${n('PARTIAL')} partly met, ${n('NOT_MET')} not met, ${n('NA')} server / hardware edition. ${esc(d.note)}`;
      root.querySelector('[data-t]').innerHTML = rows.length ? `<table class="tbl"><thead><tr><th style="width:110px">Item</th><th>Requirement</th><th style="width:170px">Status</th><th>Where / note</th></tr></thead><tbody>${rows.map((x) => `<tr><td class="mono small">${esc(x.id)}</td><td class="small">${esc(x.req)}</td><td><span class="chip ${cls[x.status]} sm">${lbl[x.status]}</span></td><td class="small muted">${esc(x.where)}</td></tr>`).join('')}</tbody></table>` : NV.emptyState('search', 'Nothing matches', '');
    };
    draw();
    root.addEventListener('change', (e) => { if (e.target.matches('[data-f]')) { f = e.target.value; draw(); } });
    root.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value.trim().toLowerCase(); draw(); } });
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-csv]')) NV.download('crewtime-traceability.csv', NV.toCSV([['document', 'item', 'requirement', 'status', 'where'], ...order.flatMap((k) => CT.TRACE[k].rows.map((x) => [CT.TRACE[k].ref, x.id, x.req, x.status, x.where]))]), 'text/csv');
    });
  };
})();
