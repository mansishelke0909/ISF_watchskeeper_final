# UI redesign progress

Reference: the user's three attached screenshots. Preserve existing routes, data, calculations, permissions, report print layouts and offline behavior. OCIMF and operational OPA90 remain pending validation. The earlier provenance workflow is incomplete and must not be represented as complete.

- [ ] Shared sidebar, topbar, controls, cards and responsive light/dark styling.
- [ ] Dashboard: live configuration summary, data-driven statistics, schedule and navigation.
- [ ] Regulatory Profiles: reference-inspired layout while preserving existing multi-regime and audit behavior.
- [ ] Vessel Schedule: timeline, period table and validation-pending status.
- [ ] Verify all changed controls and Administrator/Crew navigation on localhost.
- [ ] Capture desktop and responsive screenshots and test light/dark themes.
- [ ] Run regulatory, integration and independent regression checks.

Dashboard update: a last-completed-ship-day rate now uses only applicable assessments with complete 22-day recorded history and matching seafarer/master month hashes; events and overlays not covered by those signatures remain pending. `tests/dashboard-metrics.js`, `tests/dashboard-data-browser.js`, `tests/dashboard-status-browser.js`, and `tests/dashboard-refresh-browser.js` verify eligibility, counts, trend, latest N/C records and refresh. The 2026-11-28 backup diagnosis is read-only and cannot establish the state of live browser storage.

Latest dashboard checkpoint: 77/77 regulatory and 18/18 integration tests passed. A four-crew synthetic fixture checked a 50% rate (1 compliant / 1 non-compliant), one not-applicable and one pending, the latest five N/C records and trend. The 2026-11-28 exported snapshot contained 10 onboard, 10 without a recorded current day, 9 unknown live-state readings and 5 crew with data-quality flags; it is not live storage. The 22-day signature requirement is a conservative dashboard evidence gate, not a regulatory rule or a replacement for the unfinished provenance workflow. Desktop, tablet and 390-pixel viewport width checks passed; a dark-theme layout check also passed.
