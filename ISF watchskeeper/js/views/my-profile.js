/* Navium — My Profile: a crew member's own details. Only personal details can be changed. */
(function () {
  'use strict';
  const { D, esc, icon, store } = NV;

  NV.views.myProfile = (id) => {
    const c = store.crew(id);
    if (!c) { NV.router.go('/dashboard', true); return; }
    const T = D.today();
    const term = store.termOn(c, T) || store.currentTerm(c);
    const daysLeft = term && term.to >= T ? D.diff(T, term.to) : null;
    const age = NV.ageOn(c, T);
    const v = store.data.vessel;
    NV.setTitle('My Profile', `${c.name} · ${store.rankName(c.rankId)}`);

    const info = (label, value) => `<div class="mp-item"><small>${esc(label)}</small><b>${value || '—'}</b></div>`;
    const field = (k, label, type = 'text', extra = '') => `<div class="field"><label for="mp-${k}">${esc(label)}</label><input id="mp-${k}" type="${type}" data-k="${k}" value="${esc(c[k] || '')}" ${extra}></div>`;

    const root = NV.mount(`
      <div class="mp-wrap">
        <section class="card mp-head mb">
          ${NV.avatar(c.name)}
          <div><h2>${esc(c.name)}</h2><p>${esc(store.rankName(c.rankId))}${c.watchkeeper ? ' · Watchkeeper' : ' · Day worker'} · ${esc(v.name || '')}</p></div>
          <span class="spacer"></span>${NV.statusChip(store.status(c))}
        </section>

        <section class="card mb">
          <div class="card-h"><h3>${icon('ship')} Service on board</h3><span class="sub">set by the vessel — cannot be changed here</span></div>
          <div class="mp-grid">
            ${info('Rank', esc(store.rankName(c.rankId)))}
            ${info('Department', esc(store.rank(c.rankId)?.dept || ''))}
            ${info('Payroll no', esc(c.payrollNo || ''))}
            ${info('Joined', term ? esc(D.fmt(term.from)) : '')}
            ${info('Signs off', term ? esc(D.fmt(term.to)) : '')}
            ${info('Days left on board', daysLeft !== null ? String(daysLeft) : '')}
          </div>
        </section>

        <section class="card">
          <div class="card-h"><h3>${icon('user')} Personal details</h3><span class="sub">you can update these</span></div>
          <form class="card-b" data-form novalidate>
            <div class="form-grid">
              ${field('name', 'Full name *', 'text', 'maxlength="80" required')}
              ${field('nationality', 'Nationality', 'text', 'maxlength="40"')}
              <div class="field"><label for="mp-dob">Date of birth</label><input id="mp-dob" type="date" data-k="dob" value="${esc(c.dob || '')}" max="${T}">${age !== null && age !== undefined ? `<span class="hint">Age ${age}</span>` : ''}</div>
              ${field('phone', 'Phone', 'text', 'inputmode="tel" maxlength="30" placeholder="e.g. +63 917 555 0101"')}
              ${field('email', 'Email', 'email', 'maxlength="80" placeholder="name@example.com"')}
              ${field('emergencyName', 'Emergency contact', 'text', 'maxlength="60" placeholder="Name and relationship"')}
              ${field('emergencyPhone', 'Emergency contact phone', 'text', 'inputmode="tel" maxlength="30"')}
            </div>
            <div class="mp-actions"><span class="small muted" data-state>No changes</span><span class="spacer"></span>
              <button type="button" class="btn ghost" data-reset>Reset</button>
              <button type="submit" class="btn primary" data-save disabled>${icon('save')}Save changes</button></div>
          </form>
        </section>
      </div>`);

    const form = root.querySelector('[data-form]');
    const read = () => Object.fromEntries([...form.querySelectorAll('[data-k]')].map((el) => [el.dataset.k, el.value.trim()]));
    const changed = () => { const f = read(); return Object.keys(f).some((k) => (c[k] || '') !== f[k]); };
    const update = () => {
      const d = changed();
      root.querySelector('[data-save]').disabled = !d;
      root.querySelector('[data-state]').textContent = d ? 'Unsaved changes' : 'No changes';
    };
    NV.guard = () => (changed() ? 'Your profile changes are not saved. Leave anyway?' : null);
    form.addEventListener('input', update);
    root.querySelector('[data-reset]').onclick = () => { NV.guard = null; NV.views.myProfile(id); };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = read();
      if (f.name.length < 2) { NV.toast('Enter your full name', 'error'); form.querySelector('[data-k=name]').focus(); return; }
      if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) { NV.toast('Enter a valid email address', 'error'); return; }
      f.name = f.name.toUpperCase();
      if (store.saveMyProfile(c.id, f)) { NV.guard = null; NV.toast('Profile saved'); NV.views.myProfile(id); }
    });
  };
})();
