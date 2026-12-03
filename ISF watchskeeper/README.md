# Navium Crew & Watchkeeper Management System

A modern web application for recording seafarers' hours of work and rest, checking
compliance with IMO STCW and ILO MLC 2006, calculating overtime and producing official
records. It covers the workflow of traditional ISF Watchkeeper software with a
modern, easier-to-use interface.

## Running it

No installation or build step is needed.

* **Option 1:** double-click `index.html` to open it in Chrome or Edge.
* **Option 2:** run the bundled server (Node.js 18 or later):
  ```
  node server.js
  ```
  then open http://localhost:5180

On first launch, a demo vessel (MV NAVIUM SPIRIT) with 12 crew members is loaded.
Use **Options & Backup** to load the demo data again or to start with empty data.

Data is saved automatically in the browser (localStorage). Use **Options & Backup → Export
backup** regularly. The backup is a single JSON file that can be restored on any computer.

## Signing in

The sign-in page has three tabs: **Administrator**, **Officer** and **Crew member**.

| Role | Can do |
|---|---|
| **Administrator** | Everything: view and change crew, hours, profiles, ranks, holidays and vessel details, backups, and manage **User Accounts** |
| **Master** (Officer tab) | Everything an administrator can do except user accounts, plus **approver** for CrewTime requests and the only role that can record a **Master's suspension** |
| **Department head** (Officer tab) | View everything; plan work: manual entries, drills and emergencies, on-call and call-outs, compensatory-rest plans, exception requests |
| **Shore superintendent** (Officer tab) | View-only oversight of every screen, including the audit log |
| **Crew member (employee)** | View the dashboard, crew information, hours of rest for everyone and all reports. **Cannot change anything** except recording their **own attendance**, scanning at the **Terminal Simulator** as themselves, and their own password. **My Hours** opens their own record |

Any account except crew can also be marked **Approver**. A request can never be approved by the person who raised it (segregation of duties).

**Who sees whose data.** Only the **Administrator** and the **Master** see every crew member. Every other account
(crew member, department head, shore superintendent) sees **only its own record**: it opens on **My Dashboard**
(status, work and rest today and this week, timeline, compliance per regime, predicted breaches, alerts, rest owed,
attendance, monthly signatures, discrepancies), and every list, report, calendar and API response is limited to
that person. Their menu has only **Dashboard, My Profile, My Hours, Attendance, Reports and Terminal Simulator**
(the dashboard also links to their own compliance detail, scans and alerts). Every other page — including
regulations, profiles, ranks, vessel settings and options — and any other person's record redirects back to
their own pages.

Initial accounts (no password change is forced at sign-in; each user can change it from the user menu). A wrong username or password shows a message to contact the administrator:

* Administrator: username `admin`, password `Admin@123`
* Crew members: username = their payroll number in lower case (e.g. `nv-1061`), password `Crew@123`
* Officers (Officer tab): `master` (Master, approver), `chiefeng` (department head), `shore` (shore superintendent), password `Officer@123`

Administrators can add users, link a login to a crew record, reset passwords, disable or
delete accounts, and create logins for every crew member who doesn't have one
(**Admin → User Accounts**). The app always keeps at least one active administrator.

Passwords are salted and hashed before they are stored. Sign-in is paused for 30 seconds after
5 failed attempts. Sessions end when the browser tab closes, or after 7 days if
"Keep me signed in" is ticked.

> **Security note:** Navium runs entirely in the browser, so access control is enforced in the app
> (hidden and disabled controls, plus a data layer that refuses any change from a non-admin account).
> This stops crew members from changing records through the app. It is not a substitute for a
> server-side login if the data must be protected from someone with full access to the
> computer and its browser storage.

## Modules

| Module | What it does |
|---|---|
| **Dashboard** | Crew on board, watchkeepers, NC days, compliance rate, contracts ending, today's status for each crew member, recent NCs, compliance by department, crew changes |
| **Crew Listing** | Search, filter by rank or status, sort; add, edit and delete crew; open their hours |
| **Crew editor** | Tabs for *Crew Details* (name, rank, payroll no., watchkeeper, overtime) · *Service Terms* (multiple contracts, overlap checks) · *Overtime* (basic hours for weekdays, Saturdays, Sundays and holidays; fixed OT; rate; currency; holiday list; live preview) · *Individual Schedule* · *Official IMO/ILO Schedule* |
| **Work / Rest Hours** | Calendar coloured by status (normal, altered, future, N/C, excepted, signed off); day **exception** (Emergency, Drill, Overriding operational conditions: breaches recorded as excepted per STCW A-VIII/1 para 3 / MLC A2.3; Call-out: compensatory-rest reminder); seafarer and Master **signatures** of the monthly record; click-and-drag 24-hour bar in half-hour steps, with watchkeeping, other-duty and rest types; live compliance check as you paint; comments; Save / Recall / Clear; sea or port schedule; Copy / Paste a day; *Apply to dates…*; *Import hours* from another crew member; month sign-off (lock); month-at-a-glance table; ← → keys to change day and Ctrl+S to save |
| **Attendance** | Crew members check in, start and end breaks, and check out from their own time clock with a live timer and monthly history. This is the only change a view-only crew account can make, and only to its own record. Administrators see a board for any day, clock crew in and out on their behalf, correct times, copy a shift into the work / rest hours, and export a month to CSV |
| **Reports** | Hours Record (official monthly record of rest), Non-Conformities, NC Summary, Hours Record Listing, Rank Schedule (table of shipboard working arrangements), Blank Rank Schedule, Overtime, Overtime Summary, Attendance Register. Each can be printed or saved as PDF and exported to CSV |
| **Regulatory Profiles** | CrewTime profiles **STCW**, **ILO MLC 2006** (minimum rest *or* maximum work, optional collective agreement) and **US** (tanker work-hour limit and US STCW rest rule), each calculated independently; STCW para 9 flag exceptions; drill/emergency treatment per rule set; short-break threshold, status thresholds and prediction horizon; crew applicability (watchkeeper, designated duties). Every change needs a reason and an **effective date**, and is kept in a history |
| **Compliance** (CrewTime) | Crew × profile status matrix (Actual / Imminent / Potential N/C, Data quality, Attention, Compliant, Not applicable) with the earliest predicted breach; per-crew page with a minute-level timeline of the last 7 and next 3 days and the findings of each rule set |
| **Terminal Simulator** | A simulated fingerprint terminal (bridge, cargo control room, engine control room) with **WORK START / WORK END** keys, card + PIN fallback, offline buffering and the gateway payload. Scans are interpreted against the crew member's state, never by blind toggling |
| **Event Journal** | Append-only raw events with hash chain, interpretation and state (accepted, ambiguous, held out of order, unknown user), duplicate receipts, reconciliation, supervisor resolution, correction requests; terminals (online/offline, clock drift); derived work sessions |
| **Work Records** | Manual entries (reason + approval), drills and emergencies, on-call periods and call-outs (call-out = work + compensatory-rest obligation), ship's clock changes including the date line |
| **Alerts** | Predicted, imminent and actual N/C and data-quality alerts with acknowledgement; simulated email outbox with retry while the ship–shore link is down; recipients by severity |
| **N/C Register** | Every actual breach is recorded and kept; corrective actions, exception requests, compensatory rest and closing; predictions marked PREVENTED when the plan is changed in time |
| **Exceptions & Suspension** | Exception requests (STCW flag exception, MLC collective agreement, drill/emergency, overriding operational) that need approval and never waive a breach automatically; **Master's suspension** with no approval step and compensatory-rest obligations |
| **Rest Planning** | Compensatory-rest obligations and rest plans; each plan is checked against the rolling rules before approval and marked delivered when the actual record shows the rest was taken |
| **Approvals** | One inbox for manual entries, corrections, exceptions and rest plans |
| **Audit Log** | Every action, SHA-256 hash-chained; **Verify hash chains** checks the audit log and the raw terminal events |
| **Regulatory & Integration Tests** | Runs the 55 regulatory test cases (REG-001 … REG-055), the 15 integration tests (INT-001 … INT-015) and 3 API-convention checks in an isolated sandbox |
| **Schedule Simulation** | Paint a proposed day and compare projected compliance with the current plan before saving it as the plan (UI-017) |
| **My CrewTime** | Crew portal: own status and timeline, raise a discrepancy, download own records (UI-026) |
| **Enrolment** | From a crew member’s compliance page: privacy notice and consent, fingerprint enrolment with quality check, or card + PIN fallback; consent withdrawal revokes templates (UI-006) |
| **Configuration & Sync** | Signed configuration packages from shore (verified and applied atomically; tampered packages rejected) and the vessel → shore sync outbox with conflict handling (UI-034) |
| **API Console** | (Administrator) Call the `/api/v1` endpoints of the API specification — idempotency keys, envelopes, pagination and error codes |
| **System Health** | Engine and package versions, storage, hash chains, terminals, queues, security monitoring and metrics (UI-030) |
| **Traceability** | All five documents of the CrewTime package mapped to the application — 286 items, each Met / Partly met / Server or hardware edition, with search and CSV |
| **Regulations Guide** | STCW A-VIII/1, MLC A2.3 and the US rules, the rule sets in force, exceptions and the Master’s suspension, how Navium calculates, with a live worked example |
| **Ranks & Schedules** | Ranks, departments and display order, with default sea and port schedules |
| **Holiday Lists** | Named lists of public holidays used for overtime |
| **Vessel & Report Info** | Vessel details and the wording printed on official records |
| **User Accounts** | (Administrator) add, edit, disable and delete logins; reset passwords; create logins for crew |
| **Options & Backup** | Light, dark or system theme; export and restore backups; reset data |

## How compliance is assessed (CrewTime engine)

The CrewTime engine (`js/ct/engine.js`, specification NAV-TECH-REG-001 v1.1) works in whole minutes on
elapsed UTC time, so ship's clock changes never lose or duplicate time:

* **Timeline per crew member**, in order of priority: daily hours record → terminal work sessions →
  the rank schedule used as the actual record (or *unknown*, if configured) → manual entries, drills,
  emergencies and call-outs overlaid as work → on-call time (rest unless called out). Future minutes use
  the plan and are marked *planned*. Time before joining is *unknown*.
* **Rolling windows** are half-open and evaluated exactly at every breakpoint (each change of state and
  the same moment one window-length later), so a breach is found at the minute it starts.
* **Short breaks** below the threshold (default 60 min) count as work. **Unknown time is never rest**:
  if it could change the result, the status is DATA QUALITY.
* **Rule sets** are evaluated independently: STCW rest (10 h / 24 h, 77 h / 7 d, at most 2 periods with
  one of 6 h, interval ≤ 14 h; para 9 exceptions inside approved flag-exception windows), MLC minimum
  rest or maximum work (14 h / 24 h, 72 h / 7 d) with any collective agreement, US tanker work limit
  (15 h / 24 h, 36 h / 72 h, drills and emergencies exempt) and the US STCW rest rule. Each has its own
  applicability (watchkeeper / designated duties, tanker, boundary line).
* **Status**: actual N/C in the last 7 days → imminent (predicted within 6 h) → potential (within the
  72 h horizon) → data quality → attention (within 60 min of a limit) → compliant.
* MLC **young seafarer** limits are still shown on the daily record (8 h a day, 40 h a week, no night work).

The earlier slot-based checks in `js/compliance.js` are kept for overtime calculation. The section below describes them.

### Earlier day checks

Hours are stored as 48 half-hour slots per day. The older engine
(`js/compliance.js`) checks:

* every rolling **24-hour** and **7-day** window ending that day (minimum rest, maximum work);
* the **split-rest rule** (maximum number of rest periods, one of at least 6 hours), on 24-hour
  windows ending at each change between work and rest, so an overnight rest is never cut at midnight;
* the **interval between rest periods** (each continuous stretch of work);
* the **OPA 90** limits of 15 hours in 24 and 36 hours in 72, when OPA 90 is one of the selected regimes;
* optional **reduced rest** (STCW A-VIII/1 para 4): at least 6 consecutive hours, for no more than 2 consecutive days, with 70 hours in 7 days;
* the MLC **young seafarer** limits for crew under 18 (from their date of birth): at most 8 hours of work a day, 40 hours a week, no night work 00:00–05:00;
* days marked Emergency, Drill or Overriding operational conditions: their breaches are shown as **excepted** and not counted.

Overtime for each day is the hours worked above the basic hours for that type of day. Each month,
overtime above the fixed overtime is paid at the hourly rate. Fixed overtime is pro-rated for part months.

## Project structure

```
index.html            application shell
css/app.css           design system, light and dark themes, print styles
js/core.js            helpers, dates, icons, router, modals, toasts
js/auth.js            sign-in, roles, sessions, password hashing, read-only enforcement
js/store.js           data model, persistence, demo seed
js/compliance.js      regimes, earlier day checks, overtime calculator
js/ct/model.js        CrewTime data, roles, audit hash chain, terminal events and sessions
js/ct/engine.js       CrewTime minute-precision compliance engine and status model
js/ct/workflow.js     manual entries, drills, call-outs, exceptions, suspension, N/C register, obligations, alerts
js/ct/regtests.js     executable regulatory test cases REG-001 … REG-055
js/ct/demo.js         demo terminal scans, drill, call-out and pending request
js/ct/api.js          /api/v1 endpoints, vessel → shore outbox, signed configuration packages, append-only enforcement
js/ct/inttests.js     integration tests INT-001 … INT-015 and API convention checks
js/ct/trace*.js       traceability of the five CrewTime documents
js/components.js      24-hour bar, schedule editor, shared UI parts
js/views/*.js         one file per module (ct-*.js for the CrewTime screens)
server.js             optional zero-dependency static server
```

## CrewTime document package — how it was applied

The v1.1 package was worked through in this order: database ERD & schema → UI/UX screen specification →
API & biometric integration → regulatory calculation & testing → master SRC (the controlling document).
The **Traceability** page shows the result item by item. Items marked *Server / hardware edition* —
PostgreSQL DDL and grants, TLS and mutual TLS, OIDC / MFA, real fingerprint terminals and their
certification, multi-vessel fleet operation, encrypted scheduled backups, and the ISM / IACS UR E26/E27 and
DPIA documentation — cannot be delivered by a browser-only application; their behaviour is simulated where
it affects the workflows (terminals, gateway and sync identities, shore packages, SMTP).
