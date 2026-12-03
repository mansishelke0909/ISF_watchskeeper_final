/* Navium CrewTime — UI-034 configuration packages, vessel ↔ shore sync, API console */
(function () {
  'use strict';
  const { D, esc, icon, store } = NV;
  const CT = NV.CT;
  const U = NV.ctui;

  /* ------------------------------------------------------------ UI-034 configuration packages & sync */
  NV.views.packages = (p, q) => {
    NV.setTitle('Configuration & Sync', 'Signed packages from shore, and vessel records sent ashore');
    const ct = CT.data();
    let tab = q.tab || 'vessel';
    const root = NV.mount(`<div class="card"><div class="tabs" data-tabs></div><div class="card-b" data-body></div></div>`);
    const body = root.querySelector('[data-body]');
    U.tabs(root, [['vessel', 'Received packages (vessel)', 'ship'], ['shore', 'Publish package (shore — simulated)', 'upload'], ['sync', 'Vessel → shore sync', 'database']], tab, (t) => { tab = t; draw(); });
    const T = {
      vessel() {
        const list = [...ct.packages].reverse();
        body.innerHTML = `<div class="grid g3 mb"><div class="stat"><div class="l">Active rule package</div><div class="v" style="font-size:16px">${esc(ct.config.packageVersion)}</div><div class="small faint">${ct.config.source === 'SHORE_PACKAGE' ? 'managed from shore' : 'onboard configuration'}</div></div>
            <div class="stat"><div class="l">Received</div><div class="v">${list.length}</div></div><div class="stat"><div class="l">Waiting to apply</div><div class="v">${list.filter((x) => x.status === 'RECEIVED').length}</div></div></div>
          <div class="banner info mb">${icon('info')}<span>Shore publishes approved rule versions, profile settings and alert recipients as <b>signed</b> packages. The vessel verifies the signature and applies the package in one step; a package that fails verification is rejected and a security alert is raised. Rules apply from their effective date — earlier results are not rewritten.</span></div>
          ${list.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Version</th><th>Effective</th><th>Contents</th><th>Signature</th><th>Received / applied</th><th>Status</th><th></th></tr></thead><tbody>${list.map((x) => {
            const sel = ['STCW', 'MLC', 'US'].filter((k) => x.contents.profiles[k]?.enabled).join(' + ');
            const valid = CT.verifyPackage(x);
            return `<tr data-id="${x.id}"><td class="mono"><b>${esc(x.version)}</b><div class="small faint">${esc(x.createdBy)}</div></td><td class="small">${esc(D.fmt(x.contents.effective))}</td><td class="small">${esc(sel)}${x.contents.recipients ? ' · recipients' : ''}${x.contents.note ? `<div class="faint">${esc(x.contents.note)}</div>` : ''}</td>
              <td>${valid ? '<span class="chip ok sm">valid</span>' : '<span class="chip danger sm">INVALID</span>'}<div class="hash">${esc(x.signature.slice(0, 12))}…</div></td>
              <td class="small nowrap">${U.when(x.receivedAt)}${x.appliedAt ? `<div class="faint">applied ${U.when(x.appliedAt)} · ${esc(x.ackBy || '')}</div>` : ''}</td>
              <td>${U.statusChip(x.status)}${x.error ? `<div class="small" style="color:var(--danger)">${esc(x.error)}</div>` : ''}</td>
              <td class="nowrap">${x.status === 'RECEIVED' && NV.can('edit') ? '<button class="btn xs primary" data-apply>Apply</button>' : ''}${x.status === 'RECEIVED' && NV.isAdmin() ? ' <button class="btn xs ghost" data-tamper title="Simulate a package altered in transit">Tamper</button>' : ''}</td></tr>`;
          }).join('')}</tbody></table></div>` : U.empty('ship', 'No packages received', 'Use the shore tab to publish one.')}
          ${ct.config.source === 'SHORE_PACKAGE' && NV.can('master') ? `<div class="toolbar mt"><button class="btn sm" data-release>${icon('unlock')}Return profiles to onboard control</button><span class="small muted">Master only — recorded in the audit log and reported ashore.</span></div>` : ''}`;
      },
      shore() {
        const P = ct.config.profiles;
        body.innerHTML = `<div class="banner warn mb">${icon('info')}<span>This tab stands in for the shore office system. In the server edition packages are created and signed ashore by the company administrator with legal sign-off, then delivered over the sync link.</span></div>
          <div class="form-grid"><div class="field"><label>Profiles to distribute</label><div class="row" style="gap:12px;flex-wrap:wrap">${['STCW', 'MLC', 'US'].map((k) => `<label class="check"><input type="checkbox" data-pf="${k}" ${P[k].enabled ? 'checked' : ''}><span>${esc(CT.PROFILE_NAMES[k])}</span></label>`).join('')}</div></div>
            <div class="field"><label>MLC formulation</label><select data-form><option value="REST_MIN" ${P.MLC.formulation === 'REST_MIN' ? 'selected' : ''}>Minimum rest</option><option value="WORK_MAX" ${P.MLC.formulation === 'WORK_MAX' ? 'selected' : ''}>Maximum work</option></select></div>
            <div class="field"><label>Effective from</label><input type="date" data-eff value="${D.today()}"></div>
            <div class="field"><label>Note</label><input type="text" data-note placeholder="e.g. Fleet circular 2026-14"></div></div>
          <label class="check mt"><input type="checkbox" data-rec><span>Include alert recipients (${ct.recipients.length})</span></label>
          <div class="toolbar mt"><button class="btn primary" data-pub ${NV.can('edit') ? '' : 'disabled'}>${icon('upload')}Sign and publish to ${esc(store.data.vessel.name)}</button></div>`;
      },
      sync() {
        const q = ct.syncOutbox;
        const pending = q.filter((x) => x.status === 'PENDING'), conf = q.filter((x) => x.status === 'CONFLICT');
        const oldest = pending[0];
        body.innerHTML = `<div class="grid g4 mb"><div class="stat"><div class="l">Link</div><div class="v" style="font-size:16px">${ct.online ? 'Connected' : 'Offline'}</div></div><div class="stat"><div class="l">Waiting</div><div class="v">${pending.length}</div><div class="small faint">${oldest ? 'oldest ' + esc(CT.fmtLocal(CT.isoToMin(oldest.createdAt))) : ''}</div></div>
            <div class="stat"><div class="l">Acknowledged</div><div class="v">${q.filter((x) => x.status === 'ACKNOWLEDGED').length}</div></div><div class="stat ${conf.length ? 'bad' : ''}"><div class="l">Conflicts</div><div class="v">${conf.length}</div></div></div>
          <div class="toolbar"><button class="btn primary" data-send>${icon('upload')}Send batch now</button>${NV.can('edit') ? `<button class="btn" data-net>${ct.online ? 'Simulate loss of connectivity' : 'Restore connectivity'}</button>` : ''}<span class="spacer"></span><span class="small muted">Records are append-only ashore too: a conflicting copy goes to reconciliation and never overwrites the original.</span></div>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>Created</th><th>Entity</th><th>Operation</th><th class="right">Version</th><th>Payload hash</th><th class="right">Attempts</th><th>Status</th></tr></thead><tbody>${[...q].reverse().slice(0, 150).map((x) => `<tr><td class="small nowrap">${U.when(x.createdAt)}</td><td class="small">${esc(x.entityType)}<div class="faint mono">${esc(String(x.entityId).slice(0, 18))}</div></td><td class="small">${esc(x.operation)}</td><td class="right">${x.entityVersion}</td><td class="hash">${esc(String(x.payloadHash).slice(0, 12))}</td><td class="right">${x.attempts}</td><td>${U.statusChip(x.status)}${x.lastError ? `<div class="small faint">${esc(x.lastError)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
      },
    };
    const draw = () => T[tab]();
    draw();
    root.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (tr && e.target.closest('[data-apply]')) {
        const pkg = ct.packages.find((x) => x.id === tr.dataset.id);
        return NV.confirm(`Apply configuration package <b>${esc(pkg.version)}</b>? It selects ${esc(['STCW', 'MLC', 'US'].filter((k) => pkg.contents.profiles[k]?.enabled).join(' + '))} from <b>${esc(D.fmt(pkg.contents.effective))}</b>. As onboard administrator you acknowledge the change; earlier results are not rewritten.`, { ok: 'Acknowledge and apply' }).then((ok) => {
          if (!ok) return;
          U.act(() => CT.applyPackage(pkg.id, NV.auth.user.username));
          NV.toast(pkg.status === 'APPLIED' ? `${pkg.version} applied` : `${pkg.version}: ${pkg.error}`, pkg.status === 'APPLIED' ? 'ok' : 'error', 5000);
          CT.syncNow(true); NV.refreshChrome(); draw();
        });
      }
      if (tr && e.target.closest('[data-tamper]')) { const pkg = ct.packages.find((x) => x.id === tr.dataset.id); pkg.contents.profiles.US.enabled = !pkg.contents.profiles.US.enabled; CT.save(); NV.toast('Package contents altered after signing — try applying it'); return draw(); }
      if (e.target.closest('[data-release]')) { U.act(() => { ct.config.source = 'ONBOARD'; CT.audit('PROFILES_RETURNED_TO_ONBOARD', 'config_packages', '', { by: 'Master' }); }, 'Profiles are under onboard control again'); return draw(); }
      if (e.target.closest('[data-pub]')) {
        const prof = NV.clone(ct.config.profiles);
        ['STCW', 'MLC', 'US'].forEach((k) => (prof[k].enabled = root.querySelector(`[data-pf="${k}"]`).checked));
        prof.MLC.formulation = root.querySelector('[data-form]').value;
        if (!['STCW', 'MLC', 'US'].some((k) => prof[k].enabled)) return NV.toast('Select at least one profile', 'error');
        let pkg;
        U.act(() => (pkg = CT.publishPackage({ profiles: prof, recipients: root.querySelector('[data-rec]').checked ? NV.clone(ct.recipients) : null, effective: U.val(root, '[data-eff]') || D.today(), note: U.val(root, '[data-note]') })));
        NV.toast(`${pkg.version} signed and delivered to the vessel`);
        tab = 'vessel'; root.querySelector('[data-tab="vessel"]').click();
      }
      if (e.target.closest('[data-send]')) { let r; U.act(() => (r = CT.syncBatch())); NV.toast(r.offline ? 'Offline — batch kept for retry' : `${r.accepted} acknowledged, ${r.conflicts} conflict(s)`, r.offline ? 'warn' : 'ok'); NV.refreshChrome(); return draw(); }
      if (e.target.closest('[data-net]')) { ct.online = !ct.online; U.act(() => CT.audit('CONNECTIVITY_CHANGED', 'sync', '', { online: ct.online })); NV.refreshChrome(); return draw(); }
    });
  };

  /* ------------------------------------------------------------ API console */
  NV.views.apiConsole = () => {
    NV.setTitle('API Console', '/api/v1 endpoints of the browser edition — same contract as NAV-TECH-API-001 §9–§11');
    const ex = {
      'POST /api/v1/biometric/events': { headers: { 'X-Service': 'gateway', 'Idempotency-Key': 'evt-NAV-BRG-01-1-9001' }, body: { deviceCode: 'NAV-BRG-01', deviceEpoch: CT.device('NAV-BRG-01')?.epoch || 1, deviceEventKey: '9001', crewExternalId: store.data.crew[2]?.payrollNo || 'NV-1054', credentialType: 'FINGERPRINT', declaredIntent: 'WORK_START', authenticationResult: 'SUCCESS', eventUtc: new Date().toISOString().slice(0, 19) + 'Z', clockDriftSeconds: 1 } },
      'GET /api/v1/biometric/events?limit=5': {}, 'GET /api/v1/biometric/devices': {},
      'GET /api/v1/compliance/results?limit=10': {}, 'GET /api/v1/regulatory/profiles': {}, 'GET /api/v1/predictions': {},
      'POST /api/v1/predictions/simulate': { body: { seafarerId: store.data.crew[2]?.id, date: D.add(D.today(), 1), slots: '1'.repeat(28) + '0'.repeat(20) } },
      ['GET /api/v1/timesheets?seafarerId=' + (store.data.crew[2]?.id || 'cr3') + '&month=' + D.today().slice(0, 7)]: {},
      'GET /api/v1/audit?limit=5': {}, 'DELETE /api/v1/biometric/events/any-id': {},
      'POST /api/v1/sync/batches': { headers: { 'X-Service': 'sync' } }, 'GET /api/v1/sync/config-packages': { headers: { 'X-Service': 'sync' } },
    };
    const keys = Object.keys(ex);
    const root = NV.mount(`<div class="banner info mb">${icon('info')}<span>Requests run against your data with your permissions. <span class="mono">X-Service: gateway</span> / <span class="mono">sync</span> stand in for the mutual-TLS service identities. Creating POSTs accept an <span class="mono">Idempotency-Key</span>.</span></div>
      <div class="grid g2"><div class="card"><div class="card-b stack" style="gap:10px">
        <div class="field"><label>Example</label><select data-ex>${keys.map((k) => `<option>${esc(k)}</option>`).join('')}</select></div>
        <div class="form-grid"><div class="field"><label>Method</label><select data-m>${['GET', 'POST', 'PUT', 'DELETE'].map((m) => `<option>${m}</option>`).join('')}</select></div><div class="field"><label>Path</label><input type="text" data-p class="mono"></div></div>
        <div class="field"><label>Headers (JSON)</label><textarea data-h rows="3" class="mono small"></textarea></div>
        <div class="field"><label>Body (JSON)</label><textarea data-b rows="10" class="mono small"></textarea></div>
        <button class="btn primary" data-send>${icon('play')}Send request</button></div></div>
        <div class="card"><div class="card-h"><h3>Response</h3><span data-st></span></div><div class="card-b"><pre class="payload" data-out style="max-height:520px">—</pre></div></div></div>
      <div class="card mt"><div class="card-h"><h3>Endpoint catalogue</h3></div><div class="card-b tight table-wrap"><table class="tbl compact"><tbody>${NV.api.routes.map((r) => `<tr><td class="mono small"><b>${r.method}</b></td><td class="mono small">${esc(r.re.source.replace(/\\\//g, '/').replace(/\(\?<(\w+)>\[\^\/\?\]\+\)/g, '{$1}').replace(/^\^|\$$/g, ''))}</td><td class="small muted">${esc(r.perm)}${r.recalc ? ' · triggers recalculation' : ''}</td></tr>`).join('')}</tbody></table></div></div>`);
    const load = (k) => { const [m, p] = k.split(' '); root.querySelector('[data-m]').value = m; root.querySelector('[data-p]').value = p; root.querySelector('[data-h]').value = JSON.stringify(ex[k].headers || {}, null, 1); root.querySelector('[data-b]').value = ex[k].body ? JSON.stringify(ex[k].body, null, 2) : ''; };
    load(keys[0]);
    root.querySelector('[data-ex]').onchange = (e) => load(e.target.value);
    root.querySelector('[data-send]').onclick = () => {
      let headers = {}, body = null;
      try { headers = JSON.parse(root.querySelector('[data-h]').value || '{}'); body = root.querySelector('[data-b]').value.trim() ? JSON.parse(root.querySelector('[data-b]').value) : null; } catch (e) { return NV.toast('Headers and body must be valid JSON', 'error'); }
      const r = NV.api.request(root.querySelector('[data-m]').value, root.querySelector('[data-p]').value.trim(), { headers, body });
      root.querySelector('[data-st]').innerHTML = `<span class="chip ${r.status < 300 ? 'ok' : r.status < 500 ? 'warn' : 'danger'}">HTTP ${r.status}</span>${r.replayed ? ' <span class="chip info">idempotent replay</span>' : ''}`;
      root.querySelector('[data-out]').textContent = JSON.stringify(r, null, 2).slice(0, 20000);
      NV.refreshChrome();
    };
  };
})();
