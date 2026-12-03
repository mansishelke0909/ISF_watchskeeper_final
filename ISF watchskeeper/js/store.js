/* Navium — persistent data store (localStorage) + domain accessors + demo seed */
(function () {
  'use strict';
  const { D, S } = NV;
  const KEY = 'navium.watchkeeper.v1';
  const SCHEMA = 1;

  const store = (NV.store = { data: null, version: 0 });

  const DEFAULT_CUSTOM = { minRest24: 10, minRest7d: 77, maxPeriods: 2, minLong: 6, maxInterval: 14, maxWork24: 14, maxWork7d: 72 };

  store.blank = () => ({
    meta: { schema: SCHEMA, created: new Date().toISOString() },
    vessel: { name: '', imo: '', flag: '', callSign: '', port: '', company: '', master: '', type: '', gt: '' },
    report: {
      title: 'Record of Hours of Rest / Work',
      footer: 'I agree that this record is an accurate reflection of the hours of rest of the seafarer concerned.',
      sig1: 'Master or authorised person', sig2: 'Seafarer',
    },
    ranks: [],
    holidayLists: [],
    crew: [],
    hours: {},      // { crewId: { 'YYYY-MM-DD': { s: '48 chars', c: 'comment', x: 'exception code' } } }
    signoff: {},    // { crewId: ['YYYY-MM', ...] }  — months signed off (locked) by the Master
    signatures: {}, // { crewId: { 'YYYY-MM': { seafarer: { at, by }, master: { at, by } } } }
    attendance: {}, // { crewId: { 'YYYY-MM-DD': { in: ISO, out: ISO|null, breaks: [{ start, end }], note, by } } }
    rules: { active: 'stcw2010', second: '', opa90: false, manila: false, reduced: false, custom: { ...DEFAULT_CUSTOM } },
    settings: { theme: 'light' },
    users: [],      // login accounts — see js/auth.js
  });

  function migrate(d) {
    const b = store.blank();
    const out = Object.assign(b, d);
    out.vessel = Object.assign(b.vessel, d.vessel || {});
    out.report = Object.assign(store.blank().report, d.report || {});
    out.rules = Object.assign(store.blank().rules, d.rules || {});
    out.rules.custom = Object.assign({ ...DEFAULT_CUSTOM }, out.rules.custom || {});
    // older data: the "Allow OPA 90 clause" checkbox becomes OPA 90 as the second regime
    if (out.rules.opa90) { if (!out.rules.second && out.rules.active !== 'opa90') out.rules.second = 'opa90'; out.rules.opa90 = false; }
    out.settings = Object.assign({ theme: 'light' }, d.settings || {});
    out.hours = d.hours || {};
    out.signoff = d.signoff || {};
    out.attendance = d.attendance || {};
    out.signatures = d.signatures || {};
    out.users = Array.isArray(d.users) ? d.users : null; // null → default accounts are created on load
    out.meta.schema = SCHEMA;
    // CrewTime (v1.1): watch schedules that split rest into 3 periods every day are replaced by
    // equivalent 2-period patterns, so the demo vessel is compliant by default under the strict rules
    if (!out.meta.ct1) {
      const mk = S.make;
      const fix = [
        [mk([[4, 8, 2], [9, 11, 1], [16, 20, 2]]), mk([[4, 8, 2], [8, 10, 1], [16, 20, 2]])],
        [mk([[0, 4, 2], [10, 11, 1], [12, 16, 2]]), mk([[0, 4, 2], [10, 12, 1], [12, 16, 2]])],
        [mk([[8, 12, 2], [13, 15, 1], [20, 24, 2]]), mk([[8, 12, 2], [12, 14, 1], [20, 24, 2]])],
        [mk([[0, 4, 2], [8, 10, 1], [12, 16, 2]]), mk([[0, 4, 2], [10, 12, 1], [12, 16, 2]])],
        [mk([[4, 8, 2], [9, 10, 1], [16, 20, 2]]), mk([[4, 8, 2], [8, 9, 1], [16, 20, 2]])],
        [mk([[6, 10, 1], [11, 14, 1], [16, 19, 1]]), mk([[6, 10, 1], [10.5, 14, 1], [16, 19, 1]])],
      ];
      (out.ranks || []).forEach((r) => { for (const [o, n] of fix) { if (r.schedule === o) r.schedule = n; if (r.portSchedule === o) r.portSchedule = n; } });
      out.meta.ct1 = true;
    }
    return out;
  }

  /** make sure login accounts exist (older data / fresh seed) */
  function ensureUsers(keepAdmins = []) {
    if (Array.isArray(store.data.users) && store.data.users.some((u) => u.role === 'admin')) return false;
    store.data.users = NV.auth.defaultUsers(store.data.crew, keepAdmins);
    return true;
  }
  const persist = () => {
    try { localStorage.setItem(KEY, JSON.stringify(store.data)); return true; }
    catch (e) { NV.toast('Could not save data: ' + e.message, 'error', 5000); return false; }
  };

  store.load = () => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { store.data = migrate(JSON.parse(raw)); if (ensureUsers() | NV.auth.ensureOfficers()) persist(); return 'loaded'; }
    } catch (e) { console.warn('Load failed', e); }
    store.data = seed();
    ensureUsers();
    NV.auth.ensureOfficers();
    persist();
    return 'seeded';
  };
  /**
   * Persist the data. Only administrators may change information; for any other
   * signed-in user the write is refused, in-memory changes are rolled back from
   * storage and the current page is re-rendered.
   * opts.system — internal writes allowed for every user (own password, last sign-in).
   */
  store.save = (opts = {}) => {
    if (NV.auth?.user && !opts.system && !NV.canEdit()) {
      try { store.data = migrate(JSON.parse(localStorage.getItem(KEY))); } catch (e) { console.warn(e); }
      store.version++;
      NV.toast('View-only access — your account cannot change information.', 'error', 4000);
      setTimeout(() => NV.router.resolve(true), 0);
      return false;
    }
    store.version++;
    const ok = persist();
    document.dispatchEvent(new CustomEvent('nv:saved'));
    return ok;
  };
  /** Replace the data; administrator accounts are always kept so nobody is locked out */
  store.reset = (withDemo = true) => {
    const admins = (store.data?.users || []).filter((u) => u.role === 'admin');
    store.data = withDemo ? seed() : store.blank();
    store.data.users = null;
    ensureUsers(admins);
    store.save();
  };
  store.exportJSON = () => JSON.stringify({ app: 'navium-watchkeeper', exported: new Date().toISOString(), data: store.data }, null, 2);
  store.importJSON = (text) => {
    const obj = JSON.parse(text);
    const data = obj && obj.data ? obj.data : obj;
    if (!data || !Array.isArray(data.crew) || !Array.isArray(data.ranks)) throw new Error('This file is not a Navium backup.');
    store.data = migrate(data);
    ensureUsers();
    store.save();
  };
  store.sizeKB = () => Math.round((localStorage.getItem(KEY) || '').length / 1024);

  /* ---------- ranks ---------- */
  store.rank = (id) => store.data.ranks.find((r) => r.id === id);
  store.ranksSorted = () => [...store.data.ranks].sort((a, b) => a.order - b.order);
  store.rankName = (id) => store.rank(id)?.name || '—';

  /* ---------- crew ---------- */
  store.crew = (id) => store.data.crew.find((c) => c.id === id);
  store.crewSorted = () => {
    // an individual account sees only its own crew record (Administrator and Master see everyone)
    if (NV.auth?.user && NV.seesAll && !NV.seesAll()) return store.data.crew.filter((c) => c.id === NV.auth.user.crewId);
    const order = (c) => store.rank(c.rankId)?.order ?? 999;
    return [...store.data.crew].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
  };
  store.termOn = (crew, date) => (crew?.terms || []).find((t) => t.from <= date && date <= t.to) || null;
  store.onboard = (crew, date) => !!store.termOn(crew, date);
  store.currentTerm = (crew, ref = D.today()) => {
    const terms = [...(crew.terms || [])].sort((a, b) => a.from.localeCompare(b.from));
    return terms.find((t) => t.from <= ref && ref <= t.to) || terms.find((t) => t.from > ref) || terms[terms.length - 1] || null;
  };
  store.status = (crew, ref = D.today()) => {
    if (store.onboard(crew, ref)) return 'onboard';
    if ((crew.terms || []).some((t) => t.from > ref)) return 'upcoming';
    return 'signedoff';
  };
  store.overlapsPeriod = (crew, from, to) => (crew.terms || []).some((t) => t.from <= to && t.to >= from);

  store.defaultSchedule = (crew) => {
    if (crew.schedule && S.valid(crew.schedule)) return crew.schedule;
    return store.rank(crew.rankId)?.schedule || S.empty;
  };
  store.portSchedule = (crew) => store.rank(crew.rankId)?.portSchedule || store.defaultSchedule(crew);

  /* ---------- hours ---------- */
  store.day = (crewId, date) => store.data.hours[crewId]?.[date] || null;
  /** the effective 48-slot string for a crew/date; null when not on board */
  store.dayValue = (crew, date) => {
    if (!store.onboard(crew, date)) return null;
    const rec = store.day(crew.id, date);
    return rec && S.valid(rec.s) ? rec.s : store.defaultSchedule(crew);
  };
  store.isAltered = (crew, date) => {
    const rec = store.day(crew.id, date);
    return !!rec && S.valid(rec.s) && rec.s !== store.defaultSchedule(crew);
  };
  /** store a day; `x` = exception code (emergency, drill, operational, callout) or '' */
  store.setDay = (crewId, date, s, comment = '', x = '') => {
    const crew = store.crew(crewId);
    const map = (store.data.hours[crewId] = store.data.hours[crewId] || {});
    const before = JSON.stringify(map[date] || null);
    // A stored entry is evidence that the day was recorded even when it
    // happens to match the default schedule; do not silently delete it.
    if (s !== store.defaultSchedule(crew) || comment || x || map[date])
      map[date] = x ? { s, c: comment || '', x } : { s, c: comment || '' };
    if (JSON.stringify(map[date] || null) !== before) store.invalidateSeafarerSig(crewId, date);
  };
  store.clearDay = (crewId, date) => {
    if (store.data.hours[crewId]?.[date]) { delete store.data.hours[crewId][date]; store.invalidateSeafarerSig(crewId, date); }
  };

  /* ---------- sign-off (month lock) & signatures ----------
     MLC / STCW: individual records of hours must be maintained and signed by the Master and the seafarer.
     The Master's signature is the month sign-off; the seafarer signs their own record. */
  store.isLocked = (crewId, date) => (store.data.signoff[crewId] || []).includes(date.slice(0, 7));
  store.sig = (crewId, ym) => store.data.signatures?.[crewId]?.[ym] || {};
  store.setLocked = (crewId, ym, locked) => {
    if (!NV.canEdit()) throw new Error('Administrator or Master permission required');
    const arr = new Set(store.data.signoff[crewId] || []);
    locked ? arr.add(ym) : arr.delete(ym);
    store.data.signoff[crewId] = [...arr].sort();
    const sigs = (store.data.signatures[crewId] = store.data.signatures[crewId] || {});
    const s = (sigs[ym] = sigs[ym] || {});
    if (locked) s.master = { at: new Date().toISOString(), by: NV.auth?.user?.username || 'admin', method: 'E_SIGNATURE', recordHash: store.recordHash(crewId, ym), recordVersion: store.version };
    else delete s.master;
  };
  /** hash of a seafarer's month record at the moment of signing (crew_acknowledgements.record_hash) */
  store.recordHash = (crewId, ym) => {
    const days = Object.fromEntries(Object.entries(store.data.hours[crewId] || {}).filter(([d]) => d.startsWith(ym)).sort());
    return NV.sha256(JSON.stringify({ crewId, ym, days })).slice(0, 32);
  };
  /** has a crew member any statutory record that must not be deleted (DB spec §5.2: soft deactivation) */
  store.hasStatutoryRecords = (crewId) => {
    const ct = store.data.ct || {};
    return Object.keys(store.data.hours[crewId] || {}).length > 0 || (ct.events || []).some((e) => e.crewId === crewId) || (ct.ncs || []).some((n) => n.crewId === crewId)
      || (ct.manual || []).some((m) => m.crewId === crewId) || (ct.ops || []).some((o) => (o.participants || []).some((p) => p.crewId === crewId)) || Object.keys(store.data.signatures[crewId] || {}).length > 0;
  };
  /** a seafarer signs (acknowledges) their own record for a month — allowed for crew accounts */
  store.signSeafarer = (crewId, ym) => {
    if (NV.auth?.user?.crewId !== crewId) { NV.toast('Only the seafarer can sign their own record', 'error'); return false; }
    const sigs = (store.data.signatures[crewId] = store.data.signatures[crewId] || {});
    (sigs[ym] = sigs[ym] || {}).seafarer = { at: new Date().toISOString(), by: NV.auth.user.username, method: 'E_SIGNATURE', response: 'AGREED', recordHash: store.recordHash(crewId, ym), recordVersion: store.version };
    return store.save({ system: true });
  };
  /** any change to a signed month withdraws the seafarer's signature (they must sign again) */
  store.invalidateSeafarerSig = (crewId, date) => {
    const s = store.data.signatures?.[crewId]?.[date.slice(0, 7)];
    if (s?.seafarer) { delete s.seafarer; NV.toast('The seafarer’s signature for this month was withdrawn because the record changed', 'warn', 4500); }
  };

  /* ---------- holidays ---------- */
  store.holidayList = (id) => store.data.holidayLists.find((h) => h.id === id);
  store.holidayOn = (listId, date) => store.holidayList(listId)?.dates.find((d) => d.date === date) || null;

  /* ---------- attendance (check-in / breaks / check-out) ---------- */
  store.att = (crewId, date) => store.data.attendance?.[crewId]?.[date] || null;
  /** an attendance record still open (checked in, not out) from today or yesterday */
  store.openAtt = (crewId, today = D.today()) => {
    for (const date of [today, D.add(today, -1)]) {
      const r = store.att(crewId, date);
      if (r && r.in && !r.out) return { date, rec: r };
    }
    return null;
  };
  /** who may change a crew member's attendance: administrators, or the crew member themself */
  store.canPunch = (crewId) => !!NV.auth?.user && (NV.isAdmin() || NV.auth.user.crewId === crewId);
  /**
   * Save one attendance record. This is the only change a crew (view-only) account may make,
   * and only for its own crew record.
   */
  /** a crew member may change only their own personal details (name, nationality, date of birth, contact) */
  store.MY_PROFILE_FIELDS = ['name', 'nationality', 'dob', 'phone', 'email', 'emergencyName', 'emergencyPhone'];
  store.saveMyProfile = (crewId, fields) => {
    if (!NV.auth?.user || NV.auth.user.crewId !== crewId) { NV.toast('You can only change your own profile', 'error'); return false; }
    const c = store.crew(crewId);
    if (!c) return false;
    const before = {}, after = {};
    for (const k of store.MY_PROFILE_FIELDS) {
      if (!(k in fields)) continue;
      const v = String(fields[k] ?? '').trim();
      if ((c[k] || '') !== v) { before[k] = c[k] || ''; after[k] = v; c[k] = v; }
    }
    if (!Object.keys(after).length) return true;
    NV.CT?.audit?.('CREW_PROFILE_SELF_EDIT', 'seafarers', crewId, { before, after });
    return store.save({ system: true });
  };
  store.saveAtt = (crewId, date, rec) => {
    if (!store.canPunch(crewId)) { NV.toast('You can only record your own attendance', 'error'); return false; }
    const map = (store.data.attendance[crewId] = store.data.attendance[crewId] || {});
    if (rec) map[date] = rec; else delete map[date];
    if (!Object.keys(map).length) delete store.data.attendance[crewId];
    return store.save({ system: true });
  };

  /* ======================================================================
     DEMO SEED — relative to today so the data always looks "live"
     ====================================================================== */
  function seed() {
    const d = store.blank();
    const T = D.today();
    const mk = S.make;

    d.vessel = {
      name: 'MV NAVIUM SPIRIT', imo: '9734512', flag: 'Marshall Islands', callSign: 'V7NS4',
      port: 'Majuro', company: 'Navium Ship Management Pte Ltd', master: 'Capt. Lars Andersen',
      type: 'Bulk Carrier', gt: '43,850', isTanker: false, beyondBoundary: true,
    };
    d.meta.ct1 = true;

    const ranks = [
      ['Master', 'Deck', mk([[8, 12, 1], [13, 17, 1]]), mk([[8, 12, 1], [13, 17, 1]])],
      ['Chief Officer', 'Deck', mk([[4, 8, 2], [8, 10, 1], [16, 20, 2]]), mk([[6, 12, 1], [13, 18, 1]])],
      ['2nd Officer', 'Deck', mk([[0, 4, 2], [10, 12, 1], [12, 16, 2]]), mk([[0, 6, 2], [12, 18, 2]])],
      ['3rd Officer', 'Deck', mk([[8, 12, 2], [12, 14, 1], [20, 24, 2]]), mk([[6, 12, 2], [18, 24, 2]])],
      ['Bosun', 'Deck', mk([[8, 12, 1], [13, 17, 1]]), mk([[7, 12, 1], [13, 17, 1]])],
      ['AB', 'Deck', mk([[0, 4, 2], [10, 12, 1], [12, 16, 2]]), mk([[0, 6, 2], [12, 18, 2]])],
      ['OS', 'Deck', mk([[8, 12, 1], [13, 17, 1]]), mk([[8, 12, 1], [13, 17, 1]])],
      ['Chief Engineer', 'Engine', mk([[8, 12, 1], [13, 17, 1]]), mk([[8, 12, 1], [13, 17, 1]])],
      ['2nd Engineer', 'Engine', mk([[7, 12, 1], [13, 17, 1]]), mk([[7, 12, 1], [13, 17, 1]])],
      ['3rd Engineer', 'Engine', mk([[8, 12, 1], [13, 18, 1]]), mk([[8, 12, 1], [13, 17, 1]])],
      ['Oiler', 'Engine', mk([[4, 8, 2], [8, 9, 1], [16, 20, 2]]), mk([[8, 12, 1], [13, 17, 1]])],
      ['Chief Cook', 'Catering', mk([[6, 10, 1], [10.5, 14, 1], [16, 19, 1]]), mk([[6, 10, 1], [10.5, 14, 1], [16, 19, 1]])],
    ];
    d.ranks = ranks.map(([name, dept, schedule, portSchedule], i) => ({ id: 'rk' + (i + 1), name, dept, order: i, schedule, portSchedule }));
    const R = (n) => d.ranks.find((r) => r.name === n).id;

    const y = +T.slice(0, 4);
    const phDates = (yy) => [
      [`${yy}-01-01`, "New Year's Day"], [`${yy}-04-09`, 'Araw ng Kagitingan'], [`${yy}-05-01`, 'Labour Day'],
      [`${yy}-06-12`, 'Independence Day'], [`${yy}-08-31`, 'National Heroes Day'], [`${yy}-11-30`, 'Bonifacio Day'],
      [`${yy}-12-25`, 'Christmas Day'], [`${yy}-12-30`, 'Rizal Day'], [`${yy}-12-31`, "New Year's Eve"],
    ];
    d.holidayLists = [
      { id: 'hl1', name: 'Philippines', dates: [...phDates(y - 1), ...phDates(y), ...phDates(y + 1)].map(([date, name]) => ({ date, name })) },
      { id: 'hl2', name: 'International (ITF)', dates: [y - 1, y, y + 1].flatMap((yy) => [{ date: `${yy}-01-01`, name: "New Year's Day" }, { date: `${yy}-05-01`, name: 'May Day' }, { date: `${yy}-12-25`, name: 'Christmas Day' }, { date: `${yy}-12-26`, name: 'Boxing Day' }]) },
    ];

    const otOff = { basicWd: 8, basicSat: 4, basicSun: 0, basicHol: 0, fixedOT: 85, rate: 0, currency: '$', holidayListId: '' };
    const crew = [
      ['ANDERSEN LARS', 'Master', 'Norwegian', false, -70, 110, null],
      ['KOWALSKI PIOTR', 'Chief Officer', 'Polish', true, -48, 75, { rate: 14.5 }],
      ['SANTOS MIGUEL REYES', '2nd Officer', 'Filipino', true, -95, 25, { rate: 9.8, holidayListId: 'hl1' }],
      ['DE JESUS ARUN', '3rd Officer', 'Filipino', true, -55, 60, null],
      ['FERNANDO DALOPHINES LAGUAN', 'Bosun', 'Filipino', false, -40, 50, { rate: 5.5, holidayListId: 'hl1' }],
      ['BAUTISTA JOEL', 'AB', 'Filipino', true, -120, 12, { rate: 4.2, holidayListId: 'hl1' }],
      ['PETROV DMITRI', 'Chief Engineer', 'Russian', false, -30, 150, null],
      ['NAIR RAHUL', '2nd Engineer', 'Indian', false, -62, 58, { rate: 11.0, holidayListId: 'hl2' }],
      ['MENDOZA CARLO', 'Oiler', 'Filipino', true, -18, 160, { rate: 4.0, holidayListId: 'hl1' }],
      ['DELA CRUZ RAMON', 'Chief Cook', 'Filipino', false, -80, 40, { rate: 4.5, holidayListId: 'hl1' }],
      ['OLSEN ERIK', 'AB', 'Danish', true, -260, -75, null],
      ['WANJIRU PETER', 'OS', 'Kenyan', false, 9, 220, null],
    ];
    d.crew = crew.map(([name, rank, nat, wk, a, b, ot], i) => ({
      id: 'cr' + (i + 1), name, rankId: R(rank), nationality: nat, payrollNo: 'NV-' + String(1040 + i * 7),
      comments: '', watchkeeper: wk, overtimeEnabled: !!ot,
      // date of birth (WANJIRU PETER, the OS cadet, is under 18 to demonstrate the MLC young-seafarer checks)
      dob: name === 'WANJIRU PETER' ? D.add(T, -(17 * 365 + 120)) : D.add(T, -((26 + ((i * 7) % 30)) * 365 + i * 41)),
      overtime: Object.assign({}, otOff, ot || {}),
      schedule: '',
      terms: [{ id: 'tm' + (i + 1), from: D.add(T, a), to: D.add(T, b) }],
    }));

    // Altered days (some deliberately non-conforming)
    const set = (cid, off, ranges, c, x) => {
      (d.hours[cid] = d.hours[cid] || {})[D.add(T, off)] = x ? { s: mk(ranges), c: c || '', x } : { s: mk(ranges), c: c || '' };
    };
    // 3rd officer: port arrival overnight → short rest
    set('cr4', -9, [[0, 6, 2], [8, 12, 2], [13, 17, 1], [20, 24, 2]], 'Port arrival, mooring stations');
    set('cr4', -8, [[8, 12, 2], [13, 15, 1], [16, 18, 1], [20, 24, 2]], 'Cargo operations');
    set('cr4', -3, [[8, 12, 2], [13, 14, 1], [20, 24, 2]], '');
    // Chief officer: cargo ops — rest split into 3 short periods
    set('cr2', -12, [[3, 8, 2], [10, 13, 1], [15, 20, 2], [22, 23.5, 1]], 'Loading — ballast operations');
    set('cr2', -11, [[4, 8, 2], [9, 12, 1], [16, 20, 2]], '');
    // Bosun overtime
    [-20, -19, -16, -13, -12, -6, -5, -2, -1].forEach((o) => set('cr5', o, [[6, 12, 1], [13, 19, 1]], 'Deck maintenance'));
    set('cr5', -14, [[8, 12, 1], [13, 15, 1]], '');
    // AB: emergency drill
    set('cr6', -4, [[0, 4, 2], [8, 9, 1], [10, 12, 1], [12, 16, 2]], 'Abandon ship / fire drill', 'drill');
    // 2nd engineer: machinery breakdown — long work stretch
    set('cr8', -7, [[7, 12, 1], [12, 23, 1]], 'Main engine breakdown — fuel pump repair', 'emergency');
    // Cook: festive preparation
    set('cr10', -2, [[5, 10, 1], [11, 15, 1], [16, 20, 1]], 'Crew celebration');

    // Sign off a past month for two crew
    const prev = D.parts(D.add(D.monthStart(D.parts(T).y, D.parts(T).m), -1));
    const ym = `${prev.y}-${String(prev.m + 1).padStart(2, '0')}`;
    d.signoff = { cr3: [ym], cr6: [ym] };

    // Attendance history for the last 10 days (day workers clock in/out around their schedule)
    const at = (date, h, min) => new Date(`${date}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`).toISOString();
    const jitter = (seed, span) => (seed * 7919) % span;
    d.crew.filter((c) => !c.watchkeeper).forEach((c, ci) => {
      for (let k = 10; k >= 1; k--) {
        const date = D.add(T, -k);
        if (!c.terms.some((t) => t.from <= date && date <= t.to)) continue;
        const sched = (d.hours[c.id]?.[date]?.s) || c.schedule || d.ranks.find((r) => r.id === c.rankId).schedule;
        const work = S.runs(sched, (x) => x !== '0');
        if (!work.length) continue;
        const s = work[0][0], e = Math.min(47, work[work.length - 1][1]);
        const j = jitter(ci * 31 + k, 9);
        const rec = { in: at(date, Math.floor(s / 2), (s % 2) * 30 + j - 4 < 0 ? 0 : (s % 2) * 30 + j - 4), out: at(date, Math.floor(e / 2), Math.min(59, (e % 2) * 30 + j)), breaks: [], note: '', by: 'self' };
        for (let i = 1; i < work.length; i++) {
          const gs = work[i - 1][1], ge = work[i][0];
          rec.breaks.push({ start: at(date, Math.floor(gs / 2), (gs % 2) * 30 + (j % 3)), end: at(date, Math.floor(ge / 2), (ge % 2) * 30) });
        }
        (d.attendance[c.id] = d.attendance[c.id] || {})[date] = rec;
      }
    });
    return d;
  }
})();
