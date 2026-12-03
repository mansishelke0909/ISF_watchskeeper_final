/* Manual vessel location records; ship-local input, stored as UTC. */
(function () {
  'use strict';
  const { D, esc, store } = NV;
  const CT = NV.CT;
  NV.views.vesselSchedule = () => {
    NV.setTitle('Vessel Schedule', 'Manually record entry to and exit from USA waters');
    const canEdit = NV.auth.user?.role === 'admin';
    const root = NV.mount(`<div class="banner warn mb">${NV.icon('info')}<span><b>Regulatory Validation Pending.</b> USA-waters markings do not activate OPA90 compliance decisions.</span></div>
      <div class="card mb water-card"><div class="card-h"><h3>${NV.icon('calendar')} USA Waters Schedule</h3></div><div class="card-b stack">
      <div class="water-toolbar"><div class="field"><label>Timeline date</label><input type="date" data-date value="${D.today()}"></div><div class="field"><label>Marker</label><div class="water-marker"><i></i> USA waters</div></div><div class="water-legend"><span><i class="water-key unknown"></i>Unknown / not recorded</span><span><i class="water-key inside"></i>Recorded USA waters</span></div></div>
      <div data-timeline></div><p class="small muted">Select two half-hour slots to fill entry and exit, or enter them directly. All times use ship's time; unmarked periods are unknown.</p>
      <div class="water-fields"><div class="field"><label>Entry (start of USA waters)</label><input type="datetime-local" data-start ${canEdit ? '' : 'disabled'}></div><div class="field"><label>Exit (end of USA waters)</label><input type="datetime-local" data-end ${canEdit ? '' : 'disabled'}></div>
      ${canEdit ? '<div class="field"><label>Reason for change</label><input type="text" data-reason placeholder="Reason for recording or correcting the period"></div><div class="water-actions"><button class="btn primary" data-add>+ Add USA-waters period</button><button class="btn" data-cancel hidden>Cancel edit</button></div>' : '<p class="small muted">Only an administrator can change vessel location periods.</p>'}</div></div></div>
      <div class="card"><div class="card-h"><h3>Recorded periods</h3></div><div class="card-b" data-list></div></div>`);
    const periods = () => Array.isArray(store.data.vessel.usWaters) ? store.data.vessel.usWaters : [];
    let anchor = null, editing = null;
    const draw = () => {
      const date = root.querySelector('[data-date]').value;
      const ds = CT.dayStart(date), de = CT.dayEnd(date);
      root.querySelector('[data-timeline]').innerHTML = `<div class="water-timeline">${Array.from({ length: 48 }, (_, i) => {
        const a = ds + Math.floor((de - ds) * i / 48), b = ds + Math.floor((de - ds) * (i + 1) / 48);
        const marked = periods().some((p) => p.active !== false && CT.isoToMin(p.start) < b && CT.isoToMin(p.end) > a);
        return `<button type="button" class="water-slot ${marked ? 'inside' : 'unknown'}" data-slot="${i}" aria-label="${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'} — ${marked ? 'recorded USA waters' : 'unknown location'}" title="${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'} — ${marked ? 'recorded USA waters' : 'unknown location'}" ${canEdit ? '' : 'disabled'}></button>`;
      }).join('')}</div><div class="water-ticks">${['00:00','04:00','08:00','12:00','16:00','20:00','24:00'].map((x) => `<span>${x}</span>`).join('')}</div>`;
      root.querySelector('[data-list]').innerHTML = periods().length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Entry (ship time)</th><th>Exit (ship time)</th><th>Duration</th><th>Status</th><th>Reason</th><th>Actions</th></tr></thead><tbody>${periods().map((p) => `<tr><td>${esc(CT.fmtLocal(CT.isoToMin(p.start)))}</td><td>${esc(CT.fmtLocal(CT.isoToMin(p.end)))}</td><td>${esc(CT.fmtDur(CT.isoToMin(p.end) - CT.isoToMin(p.start)))}</td><td>${p.active === false ? 'Superseded / removed' : 'Recorded'}</td><td>${esc(p.reason || '—')}</td><td>${canEdit && p.active !== false ? `<button class="btn xs" data-edit="${esc(p.id)}">Correct</button> <button class="btn xs danger" data-remove="${esc(p.id)}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small muted">No USA-waters periods recorded.</p>';
    };
    root.querySelector('[data-date]').onchange = () => { anchor = null; draw(); };
    root.addEventListener('click', async (event) => {
      const edit = event.target.closest('[data-edit]');
      if (edit && canEdit) {
        const p = periods().find((row) => row.id === edit.dataset.edit && row.active !== false);
        if (!p) return NV.toast('Period not found', 'error');
        editing = p.id; root.querySelector('[data-start]').value = CT.isoToShipInput(p.start); root.querySelector('[data-end]').value = CT.isoToShipInput(p.end);
        root.querySelector('[data-add]').textContent = 'Save correction'; root.querySelector('[data-cancel]').hidden = false; return;
      }
      if (event.target.closest('[data-cancel]') && canEdit) { editing = null; root.querySelector('[data-add]').textContent = 'Add USA-waters period'; root.querySelector('[data-cancel]').hidden = true; return; }
      const remove = event.target.closest('[data-remove]');
      if (remove && canEdit) {
        const reason = root.querySelector('[data-reason]').value.trim();
        if (reason.length < 5) return NV.toast('Enter a reason of at least five characters', 'error');
        if (!(await NV.confirm('Remove this period? Its history will remain available.', { danger: true, ok: 'Remove period' }))) return;
        try { CT.changeUSWaters({ id: remove.dataset.remove, reason, remove: true }); store.save(); CT.syncNow(true); draw(); NV.toast('Period removed; history retained'); } catch (err) { NV.toast(err.message, 'error'); }
        return;
      }
      const slot = event.target.closest('[data-slot]');
      if (slot && canEdit) {
        const i = +slot.dataset.slot;
        if (anchor === null) { anchor = i; NV.toast('Select the last half-hour slot'); return; }
        const a = Math.min(anchor, i), b = Math.max(anchor, i) + 1, date = root.querySelector('[data-date]').value;
        const format = (n) => n === 48 ? D.add(date, 1) + 'T00:00' : date + 'T' + String(Math.floor(n / 2)).padStart(2, '0') + ':' + (n % 2 ? '30' : '00');
        root.querySelector('[data-start]').value = format(a); root.querySelector('[data-end]').value = format(b); anchor = null; return;
      }
      if (!event.target.closest('[data-add]') || !canEdit) return;
      try {
        const start = CT.shipInputToIso(root.querySelector('[data-start]').value), end = CT.shipInputToIso(root.querySelector('[data-end]').value);
        CT.changeUSWaters({ id: editing, start, end, reason: root.querySelector('[data-reason]').value });
        store.save(); CT.syncNow(true); editing = null; root.querySelector('[data-add]').textContent = 'Add USA-waters period'; root.querySelector('[data-cancel]').hidden = true; draw(); NV.toast('USA-waters period saved');
      } catch (err) { NV.toast(err.message, 'error'); }
    });
    draw();
  };
})();
