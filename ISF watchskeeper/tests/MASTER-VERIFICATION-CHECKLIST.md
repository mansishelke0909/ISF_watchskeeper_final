# Master verification checklist

Started 2026-11-30. Use isolated test data only. Do not modify the attendance module, production storage, backups or system settings. Do not use the Windows Runtime PDF renderer. OCIMF and OPA90 remain pending independent regulatory validation.

- [x] Review ISF.docx. Prior numerical scores and the 17 requirement names are available in the conversation; no original audit report file was found in the project.
- [ ] Reports: source-to-report and standalone CSV field verification; PDF pagination and visual checks.
- [ ] Historical compliance: rolling windows, effective times, duty and profile changes, unknown data.
- [ ] N/C: automatic historical reconciliation, boundaries, duplicates, splits, merges, review and history.
- [ ] Permissions: administrator and crew routes, actions and exports; document localStorage limitations.
- [ ] Fresh offline startup, essential flows, refresh and restart with isolated browser data.
- [x] Isolated backup/restore field-by-field integrity.
- [x] Run all regulatory, integration and independent regression tests; add tests for fixes.
- [x] Audit all 17 original requirements and calculate the requested score with explicit evidence.

## Checkpoint

Previous session: regulatory 77/77 and integration 18/18 passed; historical, N/C and reporting regression scripts passed. A detailed N/C long-description pagination defect was fixed and an isolated 49-page PDF produced 49 numbered pages. Main report source comparisons and standalone export field comparisons remain incomplete. Windows Runtime PDF rendering crashed and must not be used. Chrome PDF viewer and installed pdftotext are available alternatives.

2026-11-30 document review: the reference describes STCW applicability, Manila exceptions and flag-state permission, ILO rest and work formulations, OCIMF, custom thresholds, and manually marked USA-water periods. It does not resolve the OPA90 transition-window interpretation. The original audit report itself was not found by a project filename/text search; the user-provided 17 requirement names and 1/0.5/0 scoring method remain available.

Standalone export checkpoint: `node tests/standalone-export-verification.js` compared and reopened all fields of isolated Crew List (12), Attendance (50), Event Journal (22), N/C Register (4), Audit Log (46) and Personal Hours (30 days) CSVs. Personal Hours assessment fields were compared with the shared dashboard engine rather than an independent regulatory implementation. The test covers closed attendance records and the selected demo month; it does not establish behavior for every possible record.

Report source checkpoint: `node tests/report-source-browser.js` runs all nine report builders from an in-memory, two-crew March fixture with a profile and duty transition. It checks independently computed 8/16 daily work/rest, 248/496 monthly totals, duty-group totals, daily and monthly overtime, schedule rest, attendance duration, and a pending reconciliation note. PDF and CSV contents still need broader historical, long-text and edge-case coverage; this is not full report certification.

Hours Listing previously displayed the current rank and profile even for historical periods. It now uses ranks and configured profiles during the reported period, and marks incomplete configuration history; the two-crew browser fixture tests the rank and profile transitions.

Dashboard checkpoint: an isolated browser test found that the current-day table displayed numerical hours even when the assessment was incomplete and hid pending validation when another profile had a finding. The table now suppresses uncertain values and shows both statuses. `node tests/dashboard-status-browser.js` checks the combined case.

Backup checkpoint: `tests/isolated-backup-verification.js` writes and reopens an isolated JSON export, deliberately changes isolated fields, restores, and compares every restored and immediately persisted field. This passed. A separate non-atomic follow-up comparison saw a background assessment append a run; later state is therefore not expected to be byte-identical to the export.

Backup UI checkpoint: `tests/ui-backup-restore.js` exercised the actual export button, file input and restore confirmation in a separate disposable profile, then compared all fields in vessel, crew, hours, attendance and users against the exported snapshot. The separate isolated atomic test compares every top-level field immediately after restore. Subsequent background assessment records may change normally.

Permissions checkpoint: with an isolated Crew session, router navigation to audit, N/C, records, vessel schedule and user administration redirected to the dashboard; other-crew profile, hours and compliance routes redirected to the signed-in member; other-crew timesheet API returned 403. This is not exhaustive action testing or security against browser-storage access.

Expanded route checkpoint: `node tests/routes-browser.js` opens all 34 registered routes using Administrator and Crew roles in the isolated browser. No routed error screen appeared. Crew access to administrative and register routes redirected, while permitted personal routes opened; this tests route-level behavior, not every action or adversarial localStorage access.

Event Journal permission defect fixed: the Crew journal no longer displays a global duplicate-receipt count or a reconcile action, and a synthetic unauthorized click is rejected. `node tests/event-journal-permissions.js` verified the restricted UI and handler with isolated events. This does not add or change device integration.

Historical recalculation defects fixed: changed multi-day work and operation records now queue through the later of the old and new end dates plus seven days; USA-water additions and corrections are included in change snapshots; and vessel tanker, boundary and UTC-offset applicability changes queue earlier history. Independent reconciliation tests cover extensions, shortening, location edits and vessel changes. This does not activate unvalidated OPA90 decisions.

Hours record integrity fixes: saving an existing explicit entry no longer deletes it merely because its slots match the default schedule; importing from another crew member skips days without a recorded source rather than substituting the source's default schedule. `tests/hours-record-integrity.js` and `tests/hours-import-browser.js` verify those cases. A missing day whose explicitly saved slots exactly match the default still cannot be distinguished from a plan, and bulk copying recorded hours does not prove the recipient's actual hours. The timeline also overlays interpreted terminal sessions as work. A provenance/verification workflow and migration policy for legacy records and terminal events remain unresolved; do not label those records independently verified without evidence.

N/C UI checkpoint: `node tests/nc-review-browser.js` exercised the Administrator register, opened an isolated review-required finding, recorded a retain decision, and verified that its OPEN status, prior review state, previous measurement and audit entry were preserved. Split/merge and boundary behavior are covered by independent engine tests; broader end-to-end review decisions remain open.

Regression checkpoint: after the fixes, all 77 regulatory and 18 integration tests passed, as did independent historical, N/C reconciliation, report, two-crew browser, N/C review and Event Journal permission tests. Rerun the affected suites after further code changes.

Latest regression checkpoint: 77/77 regulatory and 18/18 integration passed after the record-preservation changes. The hours-record integrity and missing-source import checks, two-crew report fixture, dashboard status, Event Journal permission, N/C review, 34-route browser checks, historical and reconciliation regression suites all passed. The standalone export suite passed for its isolated fixture and the isolated backup UI/atomic restore and schedule workflows passed separately.

Critical provenance limitation: historical records have no consistently enforced proof that copied work/rest entries represent the individual crew member's actual, confirmed record. Existing legacy entries and interpreted terminal sessions cannot be reliably classified from the information available here. A safe end-to-end fix needs a defined verification/provenance and legacy-migration policy, plus independent verification that no existing production record is lost or misclassified. Treat completion and compliance claims as pending until that is resolved.

Offline checkpoint: a cache-disabled localhost reload with non-local requests blocked loaded the Administrator session and mounted the dashboard, hours, reports and vessel schedule; a compliance evaluation ran. The Google Fonts stylesheet request was blocked and fallback fonts were used. This is not a physical network-disconnection or browser-restart test, nor does mounting alone verify every module operation.

Additional fresh-profile restart checkpoint: a new disposable Chrome profile was started at `about:blank`, non-local requests were intercepted and failed before navigating to localhost, and Administrator login, an assessment, Hours of Rest report generation, schedule display and persistence of an isolated vessel marker succeeded. The same disposable browser was closed and restarted with its profile, non-local requests were again blocked before navigation, and the marker and 12 demo crew records were retained. Google Fonts failed as expected. This is simulated request blocking rather than a physical network disconnection; full offline CRUD and all modules remain unverified.

Vessel schedule UI checkpoint: `tests/vessel-schedule-browser.js` on the separate disposable profile exercised timeline entry, invalid exit and overlapping period rejection, correction, removal confirmation, audit history and the Regulatory Validation Pending banner. It does not validate an OPA90 outcome.

## Provisional 17-requirement audit (software evidence, not legal approval)

The 1/0.5/0 method is applied conservatively: 1 requires complete implementation and verification; 0.5 means some implemented functionality has supporting evidence but remains incomplete or insufficiently verified; 0 means the requested operational feature is disabled or unverified. The original audit report was not found, so identical item-level classification with earlier scores cannot be established.

| Requirement | Points | Evidence and remaining limitation |
| --- | ---: | --- |
| IMO STCW 2010 | 0.5 | Engine and regulatory tests exist; exhaustive end-to-end applicability coverage remains incomplete. |
| Manila exceptions | 0.5 | Configuration and engine paths exist; flag-state and agreement scenarios require further software verification. |
| ILO Rest | 0.5 | Rest rule set and tests exist; exhaustive end-to-end coverage remains incomplete. |
| ILO Work | 0.5 | Work rule set and tests exist; complete applicability testing remains open. |
| OCIMF | 0 | Operational regime is pending regulatory validation. |
| Customised regime | 0.5 | Additional stricter thresholds and guards exist; complete configuration and reporting verification remain open. |
| OPA90 applicability | 0 | Operational location-aware determination remains pending expert validation. |
| OPA90 15-hour limit | 0 | Research calculation exists; operational result remains disabled pending validation. |
| OPA90 36-hour limit | 0 | Research calculation exists; operational result remains disabled pending validation. |
| Vessel schedule and USA marking | 0.5 | Manual periods and history exist; exhaustive UI and recalculation verification remains open. |
| Automatic recalculation | 0.5 | Change detection and reconciliation tests exist; all triggers and historical ranges are not verified end-to-end. |
| Regime activation | 0.5 | Profile configuration and effective history exist; all activation paths are not verified end-to-end. |
| Flag restrictions and exceptions | 0.5 | Configuration exists; applicable flag-state rules and documentary evidence require expert review. |
| Crew applicability | 0.5 | Historical duty paths and tests exist; exhaustive crew-specific scenarios remain open. |
| Work and rest calculations | 0.5 | Boundary and historical tests pass; independent complete system verification remains open. |
| N/C detection and reporting | 0.5 | Reconciliation tests and report paths exist; full historical and browser workflow remains open. |
| Administrative rules configuration | 0.5 | Rule and profile screens exist; exhaustive permission and interaction testing remains open. |

Provisional score: 13 partial requirements × 0.5 = 6.5 / 17 = **38.2%**. This is an evidence-conservative reassessment, not a measured functional regression relative to the previously quoted 41.2% and 47.1%; the earlier item-level audit was unavailable and operational pending rules now score zero under the explicit criteria.
