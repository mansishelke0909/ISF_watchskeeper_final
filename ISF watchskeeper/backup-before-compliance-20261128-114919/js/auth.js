/* Navium — authentication, roles & sessions
 *
 * Roles
 *   admin : full access — can view and change everything, manages user accounts
 *   crew  : individual crew member / employee — can view all information, cannot change anything
 *
 * Passwords are salted and hashed (iterated SHA-256) before being stored.
 * NOTE: this is a browser-only application, so these controls protect against
 * accidental or casual changes; they are not a substitute for a server-side
 * authentication system when data must be protected from a determined user.
 */
(function () {
  'use strict';
  const { esc, icon, D } = NV;

  /* ---------- SHA-256 (synchronous, works on file:// and http) ---------- */
  function sha256(ascii) {
    const rr = (v, a) => (v >>> a) | (v << (32 - a));
    const maxWord = 2 ** 32;
    let result = '';
    const words = [];
    const bitLen = ascii.length * 8;
    let hash = [], k = [];
    const isComposite = {};
    for (let c = 2, n = 0; n < 64; c++) {
      if (!isComposite[c]) {
        for (let i = 0; i < 313; i += c) isComposite[i] = c;
        hash[n] = (c ** 0.5 * maxWord) | 0;
        k[n++] = (c ** (1 / 3) * maxWord) | 0;
      }
    }
    hash = hash.slice(0, 8);
    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) words[i >> 2] |= ascii.charCodeAt(i) << (((3 - i) % 4) * 8);
    words[words.length] = (bitLen / maxWord) | 0;
    words[words.length] = bitLen;
    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const old = hash;
      hash = hash.slice(0, 8);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const t1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ (~e & hash[6])) + k[i] +
          (w[i] = i < 16 ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        const t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(t1 + t2) | 0].concat(hash);
        hash[4] = (hash[4] + t1) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + old[i]) | 0;
    }
    for (let i = 0; i < 8; i++) for (let j = 3; j + 1; j--) { const b = (hash[i] >> (j * 8)) & 255; result += (b < 16 ? '0' : '') + b.toString(16); }
    return result;
  }
  NV.sha256 = (s) => sha256(unescape(encodeURIComponent(s)));

  /* ---------- per-browser preferences (not shared data) ---------- */
  const PREFS = 'navium.prefs';
  NV.prefs = {
    get() { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } },
    set(k, v) { const p = NV.prefs.get(); p[k] = v; try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch {} },
  };

  /* ---------- auth core ---------- */
  const SESSION = 'navium.session';
  const LOCK = 'navium.loginlock';
  const ITER = 300;
  // Initial passwords for seeded accounts (see README). Users can change theirs from the user menu.
  const DEFAULT_ADMIN = { username: 'admin', password: 'Admin@123' };
  const DEFAULT_CREW_PASSWORD = 'Crew@123';
  const DEFAULT_OFFICER_PASSWORD = 'Officer@123'; // demo Master / department head / shore accounts (see README)

  const salt = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  const hashPw = (s, pw) => { let h = s + ':' + pw; for (let i = 0; i < ITER; i++) h = NV.sha256(h + ':' + s); return h; };

  const auth = (NV.auth = { user: null, DEFAULT_CREW_PASSWORD });

  NV.isAdmin = () => auth.user?.role === 'admin';
  /** Master has the same editing rights as the onboard administrator (plus approval and suspension) */
  NV.canEdit = () => ['admin', 'master'].includes(auth.user?.role);
  /** who may see every crew member's data: the Administrator and the Master. Everyone else sees only their own record */
  NV.seesAll = () => ['admin', 'master'].includes(auth.user?.role);
  NV.canSee = (crewId) => NV.seesAll() || (!!crewId && auth.user?.crewId === crewId);
  auth.ROLE_LABEL = { admin: 'Administrator', master: 'Master', dept_head: 'Department head', shore: 'Shore superintendent', crew: 'Crew member' };
  auth.ROLE_NOTE = { admin: 'Full access', master: 'Full access · approver · Master’s suspension', dept_head: 'Plans work, records drills and call-outs', shore: 'View-only · fleet oversight', crew: 'View-only access' };
  auth.loginTab = (role) => (role === 'admin' ? 'admin' : role === 'crew' ? 'crew' : 'officer');
  /** demo officer accounts for the CrewTime roles — created once, linked to crew records */
  auth.ensureOfficers = () => {
    const d = NV.store.data;
    if (!Array.isArray(d.users) || d.meta?.officers) return false;
    const byRank = (n) => d.crew.find((c) => (d.ranks.find((r) => r.id === c.rankId) || {}).name === n);
    const add = (username, role, crew, name, approver) => {
      if (d.users.some((u) => u.username === username)) return;
      const u = auth.makeUser({ username, name: crew ? crew.name : name, role, crewId: crew ? crew.id : null, password: DEFAULT_OFFICER_PASSWORD });
      u.approver = !!approver;
      d.users.push(u);
    };
    add('master', 'master', byRank('Master'), 'Master', true);
    add('chiefeng', 'dept_head', byRank('Chief Engineer'), 'Chief Engineer', false);
    add('shore', 'shore', null, 'Shore Superintendent (DPA)', false);
    d.meta.officers = true;
    return true;
  };

  auth.policy = (pw) => {
    if (!pw || pw.length < 8) return 'Password must be at least 8 characters';
    if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain letters and numbers';
    return '';
  };
  auth.setPassword = (u, pw) => { u.salt = salt(); u.hash = hashPw(u.salt, pw); };
  auth.check = (u, pw) => !!u && hashPw(u.salt, pw) === u.hash;
  auth.makeUser = ({ username, name, role, crewId = null, password, mustChange = false }) => {
    const u = { id: NV.uid('us'), username: String(username).trim().toLowerCase(), name, role, crewId, mustChange, active: true, created: new Date().toISOString(), lastLogin: null };
    auth.setPassword(u, password);
    return u;
  };
  auth.crewUsername = (c, taken) => {
    let base = (c.payrollNo || c.name.split(' ')[0] || 'crew').toLowerCase().replace(/[^a-z0-9._-]+/g, '');
    if (!base) base = 'crew';
    let u = base, i = 2;
    while (taken.has(u)) u = base + i++;
    taken.add(u);
    return u;
  };
  /** default accounts: keep given admins (or create the default one) + one login per crew member */
  auth.defaultUsers = (crew, keepAdmins = []) => {
    const users = keepAdmins.length ? keepAdmins : [auth.makeUser({ ...DEFAULT_ADMIN, name: 'Administrator', role: 'admin' })];
    const taken = new Set(users.map((u) => u.username));
    crew.forEach((c) => users.push(auth.makeUser({ username: auth.crewUsername(c, taken), name: c.name, role: 'crew', crewId: c.id, password: DEFAULT_CREW_PASSWORD })));
    return users;
  };
  auth.linkedUser = (crewId) => NV.store.data.users.find((u) => u.crewId === crewId);

  /* ---------- sessions ---------- */
  auth.saveSession = (u, remember) => {
    const s = JSON.stringify({ uid: u.id, exp: Date.now() + (remember ? 7 * 864e5 : 12 * 36e5) });
    try { (remember ? localStorage : sessionStorage).setItem(SESSION, s); } catch {}
  };
  auth.clearSession = () => { try { sessionStorage.removeItem(SESSION); localStorage.removeItem(SESSION); } catch {} };
  auth.restore = () => {
    for (const st of [sessionStorage, localStorage]) {
      try {
        const s = JSON.parse(st.getItem(SESSION));
        if (s && s.exp > Date.now()) {
          const u = NV.store.data.users.find((x) => x.id === s.uid && x.active);
          if (u) return u;
        }
      } catch {}
    }
    return null;
  };
  auth.logout = () => {
    if (NV.guard && NV.guard() && !window.confirm('You have unsaved changes. Sign out anyway?')) return;
    NV.guard = null;
    auth.clearSession();
    location.hash = '';
    location.reload();
  };

  /* ---------- brute-force throttle (per browser tab) ---------- */
  const lockState = () => { try { return JSON.parse(sessionStorage.getItem(LOCK)) || { n: 0, until: 0 }; } catch { return { n: 0, until: 0 }; } };
  const setLock = (s) => { try { sessionStorage.setItem(LOCK, JSON.stringify(s)); } catch {} };

  /* ---------- login screen ---------- */
  auth.showLogin = (onSuccess) => {
    document.body.classList.add('logged-out');
    document.body.classList.remove('role-admin', 'role-crew', 'sees-all', 'role-sysadmin');
    const root = NV.$('#login-root');
    let role = NV.prefs.get().loginRole === 'crew' ? 'crew' : 'admin';
    const v = NV.store.data.vessel;
    root.innerHTML = `<div class="login">
      <section class="login-brand">
        <div class="login-brand-inner">
          <img src="assets/logo-light.png" alt="Navium logo" class="login-logo">
          <h1>Navium</h1>
          <p class="login-tag">Crew &amp; Watchkeeper Management System</p>
          <ul class="login-points">
            <li>${icon('clock')}Record hours of work and rest in seconds</li>
            <li>${icon('shieldCheck')}Live STCW 2010 &amp; ILO MLC compliance checks</li>
            <li>${icon('file')}Official records, overtime and audit-ready reports</li>
          </ul>
          ${v.name ? `<div class="login-vessel">${icon('ship')}<span>${esc(v.name)}${v.imo ? ' · IMO ' + esc(v.imo) : ''}</span></div>` : ''}
        </div>
      </section>
      <section class="login-panel">
        <form class="login-card" novalidate autocomplete="on">
          <img src="assets/logo.png" alt="" class="login-logo-sm">
          <h2>Sign in</h2>
          <p class="muted">Choose your account type and enter your credentials.</p>
          <div class="segmented login-role" role="tablist">
            <button type="button" data-role="admin" role="tab">${icon('shield')}Administrator</button>
            <button type="button" data-role="crew" role="tab">${icon('user')}Crew member</button>
          </div>
          <div class="login-role-note small muted" data-note></div>
          <div class="field"><label for="lgUser">Username</label>
            <div class="input-icon">${icon('user')}<input type="text" id="lgUser" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required></div></div>
          <div class="field"><label for="lgPass">Password</label>
            <div class="input-icon pw-wrap">${icon('lock')}<input type="password" id="lgPass" name="password" autocomplete="current-password" required>
              <button type="button" class="pw-eye" data-eye aria-label="Show password">${icon('eye')}</button></div></div>
          <label class="check small"><input type="checkbox" data-remember>Keep me signed in on this computer for 7 days</label>
          <div class="banner danger hide" data-err>${icon('alert')}<span></span></div>
          <button class="btn primary login-btn" type="submit">${icon('unlock')}Sign in</button>
          <p class="small faint center">Forgot your password? Ask the Master or the vessel administrator to reset it.</p>
        </form>
        <p class="login-foot small faint">© ${D.today().slice(0, 4)} Navium · Hours of rest records per IMO STCW &amp; ILO MLC 2006</p>
      </section>
    </div>`;
    const form = root.querySelector('form');
    const userEl = root.querySelector('#lgUser'), passEl = root.querySelector('#lgPass');
    const err = root.querySelector('[data-err]');
    const setRole = (r) => {
      role = r;
      root.querySelectorAll('[data-role]').forEach((b) => { b.classList.toggle('on', b.dataset.role === r); b.setAttribute('aria-selected', b.dataset.role === r); });
      root.querySelector('[data-note]').innerHTML = r === 'admin'
        ? 'Full access: manage crew, hours, rules, reports and user accounts.'
        : r === 'officer' ? 'Master, department heads and shore superintendents: approvals, planning and oversight.'
        : 'Your own dashboard, hours, attendance and records. Your username is usually your payroll number.';
      userEl.placeholder = r === 'admin' ? 'e.g. admin' : r === 'officer' ? 'e.g. master' : 'e.g. nv-1061';
    };
    const showErr = (m) => { err.classList.remove('hide'); err.querySelector('span').textContent = m; };
    setRole(role);
    root.querySelectorAll('[data-role]').forEach((b) => (b.onclick = () => { setRole(b.dataset.role); err.classList.add('hide'); userEl.focus(); }));
    root.querySelector('[data-eye]').onclick = () => { passEl.type = passEl.type === 'password' ? 'text' : 'password'; passEl.focus(); };
    form.onsubmit = (e) => {
      e.preventDefault();
      err.classList.add('hide');
      const ls = lockState();
      if (ls.until > Date.now()) return showErr(`Too many failed attempts. Try again in ${Math.ceil((ls.until - Date.now()) / 1000)} seconds, or contact the administrator.`);
      const un = userEl.value.trim().toLowerCase(), pw = passEl.value;
      if (!un || !pw) return showErr('Enter your username and password.');
      const u = NV.store.data.users.find((x) => x.username === un);
      if (!u || !auth.check(u, pw)) {
        try { NV.CT?.audit('LOGIN_FAILED', 'users', un, { reason: u ? 'wrong password' : 'unknown user' }); NV.store.save({ system: true }); } catch (e) { /* audit is best effort */ }
        const n = ls.n + 1;
        setLock({ n: n >= 5 ? 0 : n, until: n >= 5 ? Date.now() + 30000 : 0 });
        passEl.value = '';
        NV.toast('Sign-in failed — contact the administrator if you cannot sign in', 'error', 5000);
        return showErr(n >= 5 ? 'Too many failed attempts. Sign-in is paused for 30 seconds. Contact the administrator if you cannot sign in.' : 'Incorrect username or password. Check your details, or contact the administrator to reset your password.');
      }
      if (!u.active) return showErr('This account has been disabled. Contact the administrator.');
      const tab = auth.loginTab(u.role);
      if (tab !== role) return showErr(`This is ${{ admin: 'an administrator', officer: 'an officer', crew: 'a crew' }[tab]} account — choose “${{ admin: 'Administrator', officer: 'Officer', crew: 'Crew member' }[tab]}”.`);
      if (u.crewId && !NV.store.crew(u.crewId)) return showErr('The crew record linked to this account no longer exists. Contact the administrator.');
      setLock({ n: 0, until: 0 });
      NV.prefs.set('loginRole', role);
      u.lastLogin = new Date().toISOString();
      NV.store.save({ system: true });
      auth.saveSession(u, root.querySelector('[data-remember]').checked);
      auth.begin(u, onSuccess);
    };
    setTimeout(() => userEl.focus(), 50);
  };

  /** Sign-in completed (or restored) → configure the UI for the role */
  auth.begin = (u, onReady) => {
    auth.user = u;
    document.body.classList.remove('logged-out');
    document.body.classList.toggle('role-admin', NV.canEdit());
    document.body.classList.toggle('role-crew', !NV.canEdit());
    document.body.classList.toggle('role-sysadmin', u.role === 'admin');
    document.body.classList.toggle('sees-all', NV.seesAll());
    document.body.dataset.role = u.role;
    NV.$('#login-root').innerHTML = '';
    auth.renderUserMenu();
    const my = NV.$('#navMyHours');
    if (my) { my.classList.toggle('hide', !u.crewId); if (u.crewId) my.href = '#/hours/' + u.crewId; }
    onReady && onReady();
  };

  /* ---------- user menu ---------- */
  auth.renderUserMenu = () => {
    const u = auth.user;
    const box = NV.$('#userMenu');
    if (!u || !box) return;
    const crew = u.crewId ? NV.store.crew(u.crewId) : null;
    box.innerHTML = `<button class="user-btn" data-um aria-haspopup="true" aria-expanded="false">
        ${NV.avatar(u.name)}<span class="user-meta"><b>${esc(u.name)}</b><small>${esc(auth.ROLE_LABEL[u.role] || u.role)}</small></span>${icon('chevD')}
      </button>
      <div class="user-pop hide" role="menu">
        <div class="user-pop-h">${NV.avatar(u.name)}<div><b>${esc(u.name)}</b><div class="small muted">@${esc(u.username)}${crew ? ' · ' + esc(NV.store.rankName(crew.rankId)) : ''}</div>
          <span class="chip ${NV.canEdit() ? 'primary' : 'info'}" style="margin-top:6px">${NV.canEdit() ? icon('shield') + esc(auth.ROLE_LABEL[u.role]) + ' — ' + esc(auth.ROLE_NOTE[u.role]) : icon('user') + esc(auth.ROLE_LABEL[u.role])}</span>${u.approver || u.role === 'master' ? ' <span class="chip ok" style="margin-top:6px">Approver</span>' : ''}</div></div>
        ${crew ? `<a href="#/hours/${crew.id}" role="menuitem">${icon('clock')}My hours of rest</a>` : ''}
        ${u.role === 'admin' ? `<a href="#/admin/users" role="menuitem">${icon('users')}User accounts</a>` : ''}
        <button type="button" data-cp role="menuitem">${icon('lock')}Change password</button>
        <button type="button" data-out role="menuitem" class="danger">${icon('back')}Sign out</button>
      </div>`;
    const btn = box.querySelector('[data-um]'), pop = box.querySelector('.user-pop');
    const close = () => { pop.classList.add('hide'); btn.setAttribute('aria-expanded', 'false'); };
    btn.onclick = (e) => { e.stopPropagation(); pop.classList.toggle('hide'); btn.setAttribute('aria-expanded', String(!pop.classList.contains('hide'))); };
    pop.onclick = (e) => {
      if (e.target.closest('[data-cp]')) { close(); auth.changePassword(false); }
      else if (e.target.closest('[data-out]')) { close(); auth.logout(); }
      else if (e.target.closest('a')) close();
    };
    if (!auth._docClose) { auth._docClose = true; document.addEventListener('click', (e) => { const p = NV.$('#userMenu .user-pop'); if (p && !e.target.closest('#userMenu')) p.classList.add('hide'); }); }
  };

  /* ---------- change password ---------- */
  auth.changePassword = (forced) => {
    const u = auth.user;
    NV.modal({
      title: forced ? 'Choose a new password' : 'Change password',
      dismissable: !forced,
      body: `<div class="stack" style="gap:14px">
        ${forced ? `<div class="banner info">${icon('info')}<span>For security, please replace the initial password before continuing.</span></div>` : ''}
        ${forced ? '' : '<div class="field"><label>Current password</label><input type="password" data-cur autocomplete="current-password"></div>'}
        <div class="field"><label>New password</label><input type="password" data-new autocomplete="new-password"><span class="hint">At least 8 characters, with letters and numbers.</span></div>
        <div class="field"><label>Confirm new password</label><input type="password" data-conf autocomplete="new-password"></div>
      </div>`,
      actions: [
        ...(forced ? [{ label: 'Sign out', cls: 'ghost', onClick: () => { auth.logout(); return false; } }] : [{ label: 'Cancel', cls: 'ghost' }]),
        {
          label: 'Update password', cls: 'primary', icon: 'check', onClick: (b) => {
            const cur = b.querySelector('[data-cur]')?.value;
            const nw = b.querySelector('[data-new]').value, cf = b.querySelector('[data-conf]').value;
            if (!forced && !auth.check(u, cur)) { NV.toast('Current password is incorrect', 'error'); return false; }
            const pe = auth.policy(nw);
            if (pe) { NV.toast(pe, 'error'); return false; }
            if (nw !== cf) { NV.toast('The passwords do not match', 'error'); return false; }
            if (auth.check(u, nw)) { NV.toast('Choose a password different from the current one', 'error'); return false; }
            auth.setPassword(u, nw);
            u.mustChange = false;
            NV.store.save({ system: true });
            NV.toast('Password updated');
          },
        },
      ],
    });
  };

  /* ---------- read-only enforcement in the DOM ----------
     Inside any [data-ro] container, form controls are disabled for non-admin users.
     Elements with .admin-only are hidden by CSS (body.role-crew). */
  const lockDom = (root) => {
    if (!auth.user || NV.canEdit()) return;
    (root.querySelectorAll ? root : document).querySelectorAll('[data-ro] input, [data-ro] select, [data-ro] textarea, [data-ro] button').forEach((el) => {
      if (!el.disabled) el.disabled = true;
    });
  };
  auth.watchDom = () => {
    new MutationObserver((muts) => { if (!NV.canEdit()) for (const m of muts) if (m.addedNodes.length) { lockDom(document); break; } })
      .observe(document.body, { childList: true, subtree: true });
  };

  /** route wrapper for admin-only pages */
  NV.sysAdminOnly = (fn) => (...args) => {
    if (NV.isAdmin()) return fn(...args);
    NV.toast('Only the onboard administrator can manage user accounts', 'error');
    NV.router.go('/dashboard', true);
  };
  NV.adminOnly = (fn) => (...args) => {
    if (NV.canEdit()) return fn(...args);
    NV.toast('Administrator access is required for that page', 'error');
    NV.router.go('/dashboard', true);
  };
})();
