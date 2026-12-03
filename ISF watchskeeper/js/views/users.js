/* Navium — User accounts (administrator only) */
(function () {
  'use strict';
  const { D, esc, icon, store } = NV;
  const auth = NV.auth;

  const fmtWhen = (iso) => {
    if (!iso) return '<span class="faint">Never</span>';
    const d = new Date(iso);
    return `${esc(D.fmt(iso.slice(0, 10)))} <span class="faint">${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</span>`;
  };
  const activeAdmins = () => store.data.users.filter((u) => u.role === 'admin' && u.active);
  const validUsername = (s) => /^[a-z0-9._-]{3,32}$/.test(s);

  NV.views.users = () => {
    NV.setTitle('User Accounts', 'Who can sign in, and what they can do');
    const root = NV.mount(`
      <div class="grid g2 mb">
        <div class="card kpi"><div class="kpi-icon blue">${icon('shield')}</div><div><b>Administrator</b>
          <p class="small muted" style="margin-top:3px">Full access — can add, edit and delete crew, hours, rules, ranks, holidays, vessel details, backups and user accounts.</p></div></div>
        <div class="card kpi"><div class="kpi-icon teal">${icon('eye')}</div><div><b>Crew member (employee)</b>
          <p class="small muted" style="margin-top:3px">View-only — can see the dashboard, crew information, hours of rest and all reports, but cannot change anything. Can change their own password.</p></div></div>
      </div>
      <div class="toolbar">
        <button class="btn primary" data-act="add">${icon('plus')}Add user</button>
        <button class="btn" data-act="bulk">${icon('users')}Create logins for crew without one</button>
        <span class="sep"></span>
        <div class="input-icon" style="width:240px">${icon('search')}<input type="search" placeholder="Search users…" data-q></div>
        <select data-role style="width:190px"><option value="">All roles</option>${Object.entries(auth.ROLE_LABEL).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
        <span class="spacer"></span><span class="small muted" data-count></span>
      </div>
      <div class="card"><div class="card-b tight table-wrap" data-t></div></div>`);
    let q = '', role = '';

    const draw = () => {
      let list = [...store.data.users].sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'admin' ? -1 : 1));
      if (role) list = list.filter((u) => u.role === role);
      if (q) list = list.filter((u) => (u.name + ' ' + u.username).toLowerCase().includes(q));
      root.querySelector('[data-count]').textContent = `${list.length} account${list.length === 1 ? '' : 's'}`;
      root.querySelector('[data-t]').innerHTML = list.length ? `<table class="tbl">
        <thead><tr><th>User</th><th>Username</th><th>Role</th><th>Linked crew member</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead>
        <tbody>${list.map((u) => {
          const c = u.crewId ? store.crew(u.crewId) : null;
          const me = u.id === auth.user.id;
          return `<tr data-id="${u.id}">
            <td><div class="name-cell">${NV.avatar(u.name)}<div><b>${esc(u.name)}</b>${me ? ' <span class="chip primary" style="height:20px;font-size:11px">You</span>' : ''}</div></div></td>
            <td class="mono nowrap">@${esc(u.username)}</td>
            <td>${u.role === 'admin' ? `<span class="chip primary">${icon('shield')}Administrator</span>` : u.role === 'crew' ? `<span class="chip info">${icon('eye')}Crew · view only</span>` : `<span class="chip ${u.role === 'master' ? 'primary' : 'info'}">${icon('award')}${esc(auth.ROLE_LABEL[u.role])}</span>`}${u.approver || u.role === 'master' ? ' <span class="chip ok">Approver</span>' : ''}</td>
            <td>${c ? `<a href="#/crew/${c.id}">${esc(c.name)}</a><div class="small faint">${esc(store.rankName(c.rankId))}</div>` : u.crewId ? '<span class="chip warn">Crew record deleted</span>' : '<span class="faint">—</span>'}</td>
            <td>${u.active ? '<span class="chip ok"><span class="dot"></span>Active</span>' : '<span class="chip"><span class="dot"></span>Disabled</span>'}</td>
            <td class="nowrap">${fmtWhen(u.lastLogin)}</td>
            <td class="actions">
              <button class="icon-btn sm" data-act="reset" title="Reset password">${icon('lock')}</button>
              <button class="icon-btn sm" data-act="edit" title="Edit user">${icon('edit')}</button>
              <button class="icon-btn sm danger" data-act="del" title="Delete user" ${me ? 'disabled' : ''}>${icon('trash')}</button>
            </td></tr>`;
        }).join('')}</tbody></table>` : NV.emptyState('users', 'No accounts found', 'Try a different search.');
    };
    draw();

    root.addEventListener('input', (e) => {
      if (e.target.matches('[data-q]')) { q = e.target.value.trim().toLowerCase(); draw(); }
      if (e.target.matches('[data-role]')) { role = e.target.value; draw(); }
    });
    root.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      if (act === 'add') return userModal(null, draw);
      if (act === 'bulk') return bulkCreate(draw);
      const u = store.data.users.find((x) => x.id === e.target.closest('tr[data-id]').dataset.id);
      if (act === 'edit') userModal(u, draw);
      else if (act === 'reset') resetModal(u, draw);
      else if (act === 'del') {
        if (u.id === auth.user.id) return NV.toast('You cannot delete your own account', 'error');
        if (u.role === 'admin' && u.active && activeAdmins().length < 2) return NV.toast('At least one active administrator is required', 'error');
        if (await NV.confirm(`Delete the account <b>@${esc(u.username)}</b> (${esc(u.name)})? They will no longer be able to sign in.`, { danger: true, ok: 'Delete account' })) {
          store.data.users = store.data.users.filter((x) => x.id !== u.id);
          store.save(); NV.toast('Account deleted'); draw();
        }
      }
    });
  };

  /* ---------- add / edit ---------- */
  function userModal(user, onDone) {
    const isNew = !user;
    const u = user ? NV.clone(user) : { name: '', username: '', role: 'crew', crewId: '', active: true, mustChange: false };
    const me = user && user.id === auth.user.id;
    const linked = new Set(store.data.users.filter((x) => x.crewId && x.id !== user?.id).map((x) => x.crewId));
    const crewOpts = store.crewSorted().filter((c) => !linked.has(c.id) || c.id === u.crewId);
    NV.modal({
      title: isNew ? 'Add user' : `Edit user — @${user.username}`,
      body: `<div class="stack" style="gap:14px">
        <div class="field"><label>Account type</label>
          <select data-rsel ${me ? 'disabled' : ''}>${Object.entries(auth.ROLE_LABEL).map(([k, l]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${esc(l)} — ${esc(auth.ROLE_NOTE[k])}</option>`).join('')}</select>
          ${me ? '<span class="hint">You cannot change your own role.</span>' : ''}</div>
        <label class="check" data-apf><input type="checkbox" data-approver ${u.approver ? 'checked' : ''}>Approver — may approve manual entries, corrections, exceptions and rest plans raised by someone else</label>
        <div class="field" data-crewf><label>Linked crew member</label>
          <select data-crew>${NV.options(crewOpts, u.crewId, { blank: '— none —', label: (c) => `${c.name} — ${store.rankName(c.rankId)}` })}</select>
          <span class="hint">Links the login to a crew record so “My Hours” opens their own hours.</span></div>
        <div class="form-grid">
          <div class="field"><label>Full name *</label><input type="text" data-name value="${esc(u.name)}" maxlength="80"></div>
          <div class="field"><label>Username *</label><input type="text" data-user value="${esc(u.username)}" maxlength="32" autocapitalize="none" spellcheck="false"><span class="hint">3–32 characters: a–z, 0–9, . _ -</span></div>
        </div>
        ${isNew ? `<div class="form-grid">
          <div class="field"><label>Temporary password *</label><input type="text" data-pw autocomplete="new-password"><span class="hint">8+ characters with letters and numbers</span></div>
          <div class="field" style="justify-content:flex-end"><button type="button" class="btn sm" data-gen>${icon('refresh')}Generate</button></div></div>` : ''}
        <label class="switch"><input type="checkbox" data-active ${u.active ? 'checked' : ''} ${me ? 'disabled' : ''}><span class="track"></span>Account active (can sign in)</label>
      </div>`,
      actions: [{ label: 'Cancel', cls: 'ghost' }, {
        label: isNew ? 'Create user' : 'Save changes', cls: 'primary', icon: 'save', onClick: (b) => {
          u.name = b.querySelector('[data-name]').value.trim();
          u.username = b.querySelector('[data-user]').value.trim().toLowerCase();
          u.crewId = ['crew', 'master', 'dept_head'].includes(u.role) ? b.querySelector('[data-crew]').value || null : null;
          u.approver = u.role === 'master' || (u.role !== 'crew' && b.querySelector('[data-approver]').checked);
          u.mustChange = false;
          u.active = me ? true : b.querySelector('[data-active]').checked;
          if (!u.name) { NV.toast('Enter the full name', 'error'); return false; }
          if (!validUsername(u.username)) { NV.toast('Username must be 3–32 characters: a–z, 0–9, . _ -', 'error'); return false; }
          if (store.data.users.some((x) => x.username === u.username && x.id !== user?.id)) { NV.toast('That username is already taken', 'error'); return false; }
          if (user && user.role === 'admin' && user.active && (u.role !== 'admin' || !u.active) && activeAdmins().length < 2) { NV.toast('At least one active administrator is required', 'error'); return false; }
          if (isNew) {
            const pw = b.querySelector('[data-pw]').value;
            const pe = auth.policy(pw);
            if (pe) { NV.toast(pe, 'error'); return false; }
            const nu = auth.makeUser({ username: u.username, name: u.name, role: u.role, crewId: u.crewId, password: pw, mustChange: u.mustChange });
            nu.active = u.active; nu.approver = u.approver;
            store.data.users.push(nu);
          } else {
            Object.assign(user, { name: u.name, username: u.username, role: u.role, crewId: u.crewId, mustChange: u.mustChange, active: u.active, approver: u.approver });
          }
          store.save();
          if (me) auth.renderUserMenu();
          NV.toast(isNew ? `User @${u.username} created` : 'User updated');
          onDone();
        },
      }],
      onMount: (b) => {
        const setRole = (r) => {
          u.role = r;
          b.querySelector('[data-crewf]').classList.toggle('hide', !['crew', 'master', 'dept_head'].includes(r));
          b.querySelector('[data-apf]').classList.toggle('hide', r === 'crew' || r === 'master');
        };
        setRole(u.role);
        b.querySelector('[data-rsel]').onchange = (e) => setRole(e.target.value);
        const crewSel = b.querySelector('[data-crew]');
        crewSel.onchange = () => {
          const c = store.crew(crewSel.value);
          if (!c) return;
          const nm = b.querySelector('[data-name]'), un = b.querySelector('[data-user]');
          if (!nm.value.trim()) nm.value = c.name;
          if (!un.value.trim()) un.value = auth.crewUsername(c, new Set(store.data.users.map((x) => x.username)));
        };
        const gen = b.querySelector('[data-gen]');
        if (gen) gen.onclick = () => { b.querySelector('[data-pw]').value = genPassword(); };
      },
    });
  }

  function genPassword() {
    const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz', n = '23456789';
    const r = (s) => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length];
    let p = '';
    for (let i = 0; i < 7; i++) p += r(a);
    return p + r(n) + r(n) + r('@#$%');
  }

  /* ---------- reset password ---------- */
  function resetModal(u, onDone) {
    NV.modal({
      title: `Reset password — @${u.username}`,
      body: `<div class="stack" style="gap:14px">
        <p class="muted">Set a temporary password for <b>${esc(u.name)}</b> and pass it to them in person. They will be asked to choose their own password when they next sign in.</p>
        <div class="row" style="flex-wrap:nowrap;align-items:flex-end">
          <div class="field" style="flex:1"><label>New temporary password</label><input type="text" data-pw value="${genPassword()}" autocomplete="new-password"></div>
          <button type="button" class="btn" data-gen>${icon('refresh')}Generate</button>
        </div>
      </div>`,
      actions: [{ label: 'Cancel', cls: 'ghost' }, {
        label: 'Reset password', cls: 'primary', icon: 'lock', onClick: (b) => {
          const pw = b.querySelector('[data-pw]').value;
          const pe = auth.policy(pw);
          if (pe) { NV.toast(pe, 'error'); return false; }
          auth.setPassword(u, pw);
          u.mustChange = false;
          store.save();
          NV.toast(`Password reset for @${u.username}`);
          onDone();
        },
      }],
      onMount: (b) => { b.querySelector('[data-gen]').onclick = () => { b.querySelector('[data-pw]').value = genPassword(); }; },
    });
  }

  /* ---------- bulk create for crew without a login ---------- */
  function bulkCreate(onDone) {
    const linked = new Set(store.data.users.map((u) => u.crewId).filter(Boolean));
    const missing = store.crewSorted().filter((c) => !linked.has(c.id));
    if (!missing.length) return NV.toast('Every crew member already has a login', 'ok');
    const taken = new Set(store.data.users.map((u) => u.username));
    const plan = missing.map((c) => ({ c, username: auth.crewUsername(c, taken) }));
    NV.modal({
      title: 'Create crew logins', wide: true,
      body: `<div class="stack" style="gap:14px">
        <p class="muted">${plan.length} crew member${plan.length === 1 ? '' : 's'} will receive a view-only login. Everyone gets the same password below; each person can change it later from the user menu (Change password).</p>
        <div class="field" style="max-width:320px"><label>Temporary password</label><input type="text" data-pw value="${genPassword()}"></div>
        <table class="tbl compact"><thead><tr><th>Crew member</th><th>Rank</th><th>Username</th></tr></thead>
          <tbody>${plan.map(({ c, username }) => `<tr><td>${esc(c.name)}</td><td>${esc(store.rankName(c.rankId))}</td><td class="mono">@${esc(username)}</td></tr>`).join('')}</tbody></table>
      </div>`,
      actions: [{ label: 'Cancel', cls: 'ghost' }, {
        label: `Create ${plan.length} login${plan.length === 1 ? '' : 's'}`, cls: 'primary', icon: 'check', onClick: (b) => {
          const pw = b.querySelector('[data-pw]').value;
          const pe = auth.policy(pw);
          if (pe) { NV.toast(pe, 'error'); return false; }
          plan.forEach(({ c, username }) => store.data.users.push(auth.makeUser({ username, name: c.name, role: 'crew', crewId: c.id, password: pw })));
          store.save();
          NV.toast(`${plan.length} login${plan.length === 1 ? '' : 's'} created`);
          onDone();
        },
      }],
    });
  }
})();
