/* Navium — Options & backup */
(function () {
  'use strict';
  const { D, esc, icon, store } = NV;

  NV.views.options = () => {
    NV.setTitle('Options & Backup', 'Appearance, data backup and restore');
    const d = store.data;
    const nHours = Object.values(d.hours).reduce((a, m) => a + Object.keys(m).length, 0);
    const root = NV.mount(`<div class="grid g2" style="align-items:start">
      <div class="stack">
        <div class="card"><div class="card-h"><h3>Appearance</h3></div><div class="card-b">
          <div class="field"><label>Theme</label>
            <div class="segmented" data-theme>${[['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['system', 'System', 'sliders']].map(([k, l, ic]) => `<button data-t="${k}" class="${(NV.prefs.get().theme || 'light') === k ? 'on' : ''}">${icon(ic)}${l}</button>`).join('')}</div>
          </div>
        </div></div>
        <p class="small muted" style="margin:-6px 0 0 2px">The theme is remembered on this computer for every account.</p>
        <div class="card"><div class="card-h"><h3>Stored data</h3></div><div class="card-b">
          <div class="stats">
            <div class="stat"><div class="v">${d.crew.length}</div><div class="l">Crew members</div></div>
            <div class="stat"><div class="v">${d.ranks.length}</div><div class="l">Ranks</div></div>
            <div class="stat"><div class="v">${nHours}</div><div class="l">Altered days</div></div>
            <div class="stat"><div class="v">${store.sizeKB()} KB</div><div class="l">Storage used</div></div>
          </div>
          <p class="small muted mt">Data is stored in this browser on this computer. Export a backup regularly and keep it safe — clearing browser data removes it.</p>
        </div></div>
      </div>
      <div class="stack">
        <div class="card admin-only"><div class="card-h"><h3>Backup &amp; restore</h3></div><div class="card-b stack" style="gap:12px">
          <div class="row"><button class="btn primary" data-act="export">${icon('download')}Export backup (.json)</button><span class="small muted">Everything: vessel, crew, ranks, hours, rules.</span></div>
          <div class="row"><button class="btn" data-act="import">${icon('upload')}Restore from backup…</button><input type="file" accept=".json,application/json" data-file hidden><span class="small muted">Replaces all current data.</span></div>
        </div></div>
        <div class="card"><div class="card-h"><h3>Backup history</h3></div><div class="card-b tight table-wrap">${(NV.CT.data().backups || []).length ? `<table class="tbl"><thead><tr><th>When</th><th>By</th><th>Size</th><th>Checksum</th></tr></thead><tbody>${[...NV.CT.data().backups].reverse().slice(0, 10).map((b) => `<tr><td class="small nowrap">${esc(NV.CT.fmtLocal(NV.CT.isoToMin(b.at)))}</td><td class="small">${esc(b.by)}</td><td class="small">${b.sizeKB} KB</td><td class="hash">${esc(b.checksum)}</td></tr>`).join('')}</tbody></table>` : '<p class="small muted" style="padding:12px 16px">No backups exported yet.</p>'}</div></div>
        <div class="card"><div class="card-h"><h3>Retention policies</h3><span class="sub">final periods to be confirmed</span></div><div class="card-b tight table-wrap"><table class="tbl"><thead><tr><th>Record category</th><th>Retention</th><th>Basis / jurisdiction</th><th></th></tr></thead><tbody>${NV.CT.data().retention.map((r, i) => `<tr><td class="small"><b>${esc(r.category)}</b></td><td class="small">${esc(r.period)}${r.legalHold ? ' <span class="chip warn sm">legal hold</span>' : ''}</td><td class="small muted">${esc(r.basis)}</td><td>${NV.canEdit() ? `<button class="icon-btn sm" data-ret="${i}" title="Edit">${icon('edit')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
        <div class="card admin-only"><div class="card-h"><h3>Reset</h3></div><div class="card-b stack" style="gap:12px">
          <div class="row"><button class="btn" data-act="demo">${icon('refresh')}Load demo data</button><span class="small muted">Sample vessel with 12 crew members and their logins. Administrator accounts are kept.</span></div>
          <div class="row"><button class="btn danger" data-act="wipe">${icon('trash')}Start with empty data</button><span class="small muted">Deletes everything except ranks and administrator accounts.</span></div>
        </div></div>
        <div class="card"><div class="card-b small muted">
          <b style="color:var(--text)">Navium Crew &amp; Watchkeeper</b> · version 1.0<br>
          Records hours of work and rest in line with IMO STCW and ILO MLC 2006, with overtime and official reporting.
        </div></div>
      </div>
    </div>`);

    root.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => {
      NV.prefs.set('theme', b.dataset.t); NV.applyTheme();
      root.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('on', x === b));
    }));
    const file = root.querySelector('[data-file]');
    file.onchange = async () => {
      const f = file.files[0];
      if (!f) return;
      try {
        const text = await f.text();
        if (!(await NV.confirm(`Restore from <b>${esc(f.name)}</b>? All current data will be replaced.`, { danger: true, ok: 'Restore' }))) return;
        store.importJSON(text);
        NV.applyTheme();
        NV.toast('Backup restored — please sign in again');
        setTimeout(() => { NV.auth.clearSession(); location.hash = ''; location.reload(); }, 1200);
      } catch (err) { NV.toast('Restore failed: ' + err.message, 'error', 5000); }
      finally { file.value = ''; }
    };
    root.addEventListener('click', async (e) => {
      const ri = e.target.closest('[data-ret]');
      if (ri) {
        const r = NV.CT.data().retention[+ri.dataset.ret];
        return NV.modal({ title: `Retention — ${r.category}`, body: `<div class="stack" style="gap:12px"><div class="field"><label>Retention period</label><input type="text" data-p value="${esc(r.period)}"></div><div class="field"><label>Basis / jurisdiction</label><input type="text" data-b value="${esc(r.basis)}"></div><label class="check"><input type="checkbox" data-h ${r.legalHold ? 'checked' : ''}><span>Legal hold — nothing in this category may be deleted</span></label></div>`,
          actions: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Save', cls: 'primary', onClick: (b) => { const before = { ...r }; r.period = b.querySelector('[data-p]').value.trim() || r.period; r.basis = b.querySelector('[data-b]').value.trim(); r.legalHold = b.querySelector('[data-h]').checked; NV.CT.audit('RETENTION_POLICY_CHANGED', 'retention_policies', r.category, { before: before.period, after: r.period, legalHold: r.legalHold }); store.save(); NV.views.options(); } }] });
      }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'export') {
        const json = store.exportJSON();
        NV.download(`navium-watchkeeper-backup-${D.today()}.json`, json, 'application/json');
        const ct = NV.CT.data();
        ct.backups.push({ id: NV.CT.uid('bk'), at: new Date().toISOString(), by: NV.auth.user.username, destination: 'Download (JSON)', sizeKB: Math.round(json.length / 1024), checksum: NV.sha256(json).slice(0, 24), status: 'COMPLETED' });
        NV.CT.audit('BACKUP_EXPORTED', 'backup_logs', '', { sizeKB: Math.round(json.length / 1024) });
        store.save({ system: true });
        NV.toast('Backup exported');
        NV.views.options();
      } else if (act === 'import') file.click();
      else if (act === 'demo') {
        if (await NV.confirm('Replace all current data with the demo vessel and crew?', { danger: true, ok: 'Load demo' })) { store.reset(true); NV.applyTheme(); NV.toast('Demo data loaded'); NV.views.options(); }
      } else if (act === 'wipe') {
        if (await NV.confirm('Delete all crew, hours, holiday lists and vessel details? Ranks and their schedules are kept. This cannot be undone — export a backup first if needed.', { danger: true, ok: 'Delete everything' })) {
          const ranks = store.data.ranks;
          store.reset(false);
          store.data.ranks = ranks;
          store.save(); NV.toast('All data cleared'); NV.views.options();
        }
      }
    });
  };
})();
