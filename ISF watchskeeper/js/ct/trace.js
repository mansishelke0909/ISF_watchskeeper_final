/* Navium CrewTime — traceability of the v1.1 document package to this browser edition.
 * Status: MET · PARTIAL · NOT_MET · NA (needs the server/hardware edition — outside the chosen browser architecture)
 */
(function () {
  'use strict';
  const CT = NV.CT;
  const r = (id, req, status, where) => ({ id, req, status, where });

  CT.TRACE = {};

  /* ------------------------------------------------ 1. NAV-TECH-DB-001 Database design & ERD */
  CT.TRACE.db = {
    title: 'Database ERD & schema', ref: 'NAV-TECH-DB-001 v1.1',
    note: 'The browser edition keeps the logical model in local storage (one vessel per installation). Physical PostgreSQL items — DDL, grants, triggers, row-level security, migrations — need the server edition.',
    rows: [
      r('§2', 'Multi-tenant Company → Vessel → assignments', 'PARTIAL', 'One vessel per installation; company held as a vessel attribute; vessel id on events and audit rows'),
      r('§2', 'Onboard primary, cloud receives idempotent copies; signed config packages', 'PARTIAL', 'Vessel → shore sync outbox and signed configuration packages simulated (see API section)'),
      r('§2 / 5.1', 'Append-only events and audit with hash chain', 'MET', 'biometric events, audit log and corrections are hash-chained; Audit Log → Verify; chain checked on every recalculation'),
      r('§2', 'UTC timestamp plus vessel-local time and offset', 'MET', 'Raw events keep eventUtc, localTime and utcOffsetMinutes as captured facts'),
      r('§2', 'Rule version and applicability stored with every result', 'MET', 'Calculation runs store engine version, rule version and input watermark; N/C records carry runId and ruleVersion'),
      r('§2', 'Planned schedules, actual sessions, on-call, predictions and N/C kept separate', 'MET', 'Separate lists: hours/schedules, events → sessions, onCall, forecasts, ncs'),
      r('§2', 'Never store raw fingerprint images', 'MET', 'Only a credential type and enrolment flag are stored; no biometric data'),
      r('§2 / 6', 'Statutory durations as integer minutes', 'MET', 'Engine works on integer UTC minutes'),
      r('companies', 'Company master', 'PARTIAL', 'vessel.company text field'),
      r('vessels', 'Vessel master incl. is_tanker, trading area', 'MET', 'Vessel page: tanker, beyond boundary line, base ship’s time'),
      r('ship_clock_changes', 'Clock changes incl. DAY_REPEATED / DAY_OMITTED, ordered_by', 'MET', 'Work Records → Ship’s time'),
      r('seafarers / crew_assignments', 'Person separated from sign-on periods; prior records imported flag', 'MET', 'Crew record + service terms (assignments); priorImported flag honoured by the engine'),
      r('crew_assignment_roles', 'Effective-dated rank, watchkeeping, designated duties', 'MET', 'roleHistory; applicability uses the role in force on the date; shown on the crew compliance page'),
      r('ranks / departments', 'Rank and department masters', 'MET', 'Ranks & Schedules'),
      r('users / roles / user_roles', 'Identities, roles, approver permission', 'PARTIAL', 'Admin, Master, department head, shore, crew + approver flag; no MFA / IdP (server edition)'),
      r('onboard_admin_appointments', 'Administrator appointment history', 'PARTIAL', 'Account changes are in the audit log; no separate appointment register'),
      r('biometric_devices', 'Terminal registry incl. epoch and status', 'MET', 'Event Journal → Terminals'),
      r('credentials / biometric_consents', 'Credential references and consent evidence', 'PARTIAL', 'Fallback card + PIN; consent register added under the API/UI work'),
      r('biometric_events', 'Immutable raw events with all v1.1 columns', 'MET', 'All columns incl. epoch, declared intent, drift, payload hash, gateway version, row hash'),
      r('event_processing', 'Mutable processing state separate from the raw row', 'MET', 'ct.proc keyed by event id'),
      r('work_rest_sessions / session_locations', 'Derived sessions with location changes; no overlapping WORK', 'MET', 'Derived from accepted events by the state machine, so sessions cannot overlap'),
      r('manual_entries', 'Manual records with reason and approval', 'MET', 'Work Records → Manual entries; Approvals'),
      r('on_call_periods / call_outs', 'On-call and call-outs with obligation link', 'MET', 'Work Records → On-call & call-outs'),
      r('work_schedules / schedule_assignments', 'Planned schedules with revisions', 'PARTIAL', 'Rank schedules + daily records as the plan; no schedule revision numbers'),
      r('operational_events (+crew)', 'Drills / emergencies with participation times', 'MET', 'Work Records → Drills & emergencies'),
      r('regulatory_profiles / rule_sets / rule_versions / rules', 'Profile → rule set → versioned rules', 'MET', 'CT.ruleSets; versions by effective date in the change history'),
      r('vessel_regulatory_profiles', 'Selected profiles, MLC formulation, effective date, reason', 'MET', 'Regulatory Profiles (reason + effective date required)'),
      r('seafarer_regulatory_applicability', 'Person-specific scope with reason', 'PARTIAL', 'Watchkeeper / designated duties per person; engine honours exclusion records; no approval screen for exclusions'),
      r('collective_agreements', 'MLC A2.3 para 13 provisions', 'MET', 'MLC profile → collective agreement'),
      r('compliance_runs / results', 'Run metadata and rule-level outcomes', 'MET', 'Compliance → Calculation runs'),
      r('prediction_runs / results', 'Forecast runs and outcomes', 'MET', 'Forecasts carry runId; N/C Register → Predictions'),
      r('nonconformities / nc_actions', 'N/C register; actions with owner, due date, status', 'MET', 'N/C Register'),
      r('exception_requests', 'All five exception types, rule sets, legal basis, circumstances, evidence', 'MET', 'Exceptions & Suspension'),
      r('comp_rest_obligations / rest plans', 'Obligations and simulated rest plans', 'MET', 'Rest Planning'),
      r('record_corrections', 'Append-only corrections with original value; approver ≠ requester', 'MET', 'Original value kept; hash-chained; segregation enforced'),
      r('crew_acknowledgements', 'Acknowledgement with record hash and method', 'MET', 'Monthly signatures store method, response and record hash'),
      r('master_approvals', 'Approval decisions', 'MET', 'Approvals inbox; decision stored on each request'),
      r('notifications / email_logs', 'Alerts with dedup key; email log with retries', 'MET', 'Alerts → Email outbox'),
      r('audit_logs', 'Append-only audit with vessel, correlation id, hash chain', 'MET', 'Audit Log'),
      r('sync_outbox / config_packages / receipts', 'Vessel → shore queue; shore → vessel packages', 'PARTIAL', 'Simulated in the browser edition (see API section)'),
      r('retention_policies / backup_logs', 'Retention matrix and backup history', 'MET', 'Options & Backup'),
      r('§5.2', 'Idempotency key (device, epoch, event key)', 'MET', 'Duplicate receipts; REG-027'),
      r('§5.2', 'No cascade delete of statutory records; soft deactivation', 'MET', 'Crew with records cannot be deleted — end the service term instead'),
      r('§5.2', 'Segregation of duties enforced', 'MET', 'CT.decide refuses requester = approver; REG-055'),
      r('§6–7', 'PostgreSQL DDL, grants, triggers, RLS, migrations, encrypted backups', 'NA', 'Server edition'),
    ],
  };
})();
