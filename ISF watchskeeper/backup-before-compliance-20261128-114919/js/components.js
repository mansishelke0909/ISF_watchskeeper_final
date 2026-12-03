/* Navium — reusable components */
(function () {
  'use strict';
  const { S, esc } = NV;

  NV.paintMode = '2'; // '2' watch, '1' duty, '0' rest

  /**
   * Interactive 24-hour bar of 48 half-hour slots. Click or drag to paint.
   * opts: { value, readOnly, small, onChange(value), onPaint(value) }
   */
  NV.hourBar = (host, opts) => {
    let value = opts.value || S.empty;
    let readOnly = !!opts.readOnly;
    host.innerHTML = `<div class="hourbar ${readOnly ? 'ro' : ''} ${opts.small ? 'small' : ''}">
      <div class="hb-labels">${Array.from({ length: 24 }, (_, h) => `<span>${String(h).padStart(2, '0')}</span>`).join('')}</div>
      <div class="hb-slots" role="grid" aria-label="24 hour work and rest bar">${Array.from({ length: 48 }, (_, i) => `<div class="slot s${value[i]}" data-i="${i}" title="${S.time(i)}–${S.time(i + 1)}"></div>`).join('')}</div>
    </div>`;
    const bar = host.querySelector('.hourbar');
    const slots = Array.from(host.querySelectorAll('.slot'));
    let painting = false, paintVal = '2', changed = false;

    const setSlot = (i, v) => {
      if (value[i] === v) return;
      value = value.slice(0, i) + v + value.slice(i + 1);
      slots[i].className = 'slot s' + v;
      changed = true;
      opts.onPaint && opts.onPaint(value);
    };
    const slotAt = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      return el && el.classList.contains('slot') && bar.contains(el) ? +el.dataset.i : -1;
    };
    let last = -1;
    const paintTo = (i) => {
      if (i < 0) return;
      if (last >= 0) { const [a, b] = last < i ? [last, i] : [i, last]; for (let k = a; k <= b; k++) setSlot(k, paintVal); }
      else setSlot(i, paintVal);
      last = i;
    };
    bar.addEventListener('pointerdown', (e) => {
      if (readOnly || e.button > 0) return;
      const i = slotAt(e);
      if (i < 0) return;
      e.preventDefault();
      painting = true; changed = false; last = -1;
      const mode = opts.mode ? opts.mode() : NV.paintMode;
      paintVal = value[i] === mode ? '0' : mode; // clicking a slot of the same type toggles it to rest
      paintTo(i);
      bar.setPointerCapture?.(e.pointerId);
    });
    bar.addEventListener('pointermove', (e) => { if (painting) paintTo(slotAt(e)); });
    const end = () => {
      if (!painting) return;
      painting = false; last = -1;
      if (changed && opts.onChange) opts.onChange(value);
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    bar.addEventListener('lostpointercapture', end);

    return {
      get: () => value,
      set(v) { value = v; slots.forEach((el, i) => (el.className = 'slot s' + v[i])); },
      setReadOnly(ro) { readOnly = ro; bar.classList.toggle('ro', ro); },
    };
  };

  /** Paint-mode segmented control */
  NV.paintModeHTML = () => `<div class="segmented" data-paintmode>
      <button type="button" data-m="2" class="${NV.paintMode === '2' ? 'on' : ''}"><i class="swatch s2"></i>Watchkeeping</button>
      <button type="button" data-m="1" class="${NV.paintMode === '1' ? 'on' : ''}"><i class="swatch s1"></i>Other duties</button>
      <button type="button" data-m="0" class="${NV.paintMode === '0' ? 'on' : ''}"><i class="swatch s0"></i>Rest</button>
    </div>`;
  NV.bindPaintMode = (root) => {
    root.querySelectorAll('[data-paintmode] button').forEach((b) => {
      b.onclick = () => {
        NV.paintMode = b.dataset.m;
        root.querySelectorAll('[data-paintmode] button').forEach((x) => x.classList.toggle('on', x.dataset.m === NV.paintMode));
      };
    });
  };

  /** Static mini bar (for tables) */
  NV.miniBar = (s) => s ? `<div class="minibar">${Array.from(s).map((c) => `<i class="s${c}"></i>`).join('')}</div>` : '<span class="faint small">Not on board</span>';

  /**
   * Schedule editor: paint mode + bar + summary. Returns { get(), set() }.
   */
  NV.scheduleEditor = (host, { value, onChange, readOnly = false, presets = [] }) => {
    host.innerHTML = `<div class="stack" style="gap:12px">
      <div class="row">${readOnly ? '' : NV.paintModeHTML()}<span class="spacer"></span>
        ${presets.map((p, i) => `<button type="button" class="btn sm" data-preset="${i}">${NV.icon(p.icon || 'refresh')}${esc(p.label)}</button>`).join('')}
        ${readOnly ? '' : `<button type="button" class="btn sm ghost" data-clear>${NV.icon('eraser')}Clear</button>`}
      </div>
      <div data-bar></div>
      <div class="small muted" data-sum></div>
    </div>`;
    NV.bindPaintMode(host);
    const sum = host.querySelector('[data-sum]');
    const summary = (v) => {
      sum.innerHTML = `<b>Watchkeeping:</b> ${S.rangesText(v, (c) => c === '2')} &nbsp;·&nbsp; <b>Other duties:</b> ${S.rangesText(v, (c) => c === '1')}
        &nbsp;·&nbsp; <b>Work</b> ${NV.hrs(S.work(v))} h &nbsp;·&nbsp; <b>Rest</b> ${NV.hrs(S.rest(v))} h`;
    };
    const bar = NV.hourBar(host.querySelector('[data-bar]'), {
      value, readOnly,
      onPaint: summary,
      onChange: (v) => { summary(v); onChange && onChange(v); },
    });
    summary(value);
    host.querySelectorAll('[data-preset]').forEach((b) => {
      b.onclick = () => { const v = presets[+b.dataset.preset].value(); if (v) { bar.set(v); summary(v); onChange && onChange(v); } };
    });
    const clr = host.querySelector('[data-clear]');
    if (clr) clr.onclick = () => { bar.set(S.empty); summary(S.empty); onChange && onChange(S.empty); };
    return { get: bar.get, set: (v) => { bar.set(v); summary(v); } };
  };

  /** Crew status chip */
  NV.statusChip = (status) => ({
    onboard: '<span class="chip ok"><span class="dot"></span>On board</span>',
    upcoming: '<span class="chip info"><span class="dot"></span>Joining</span>',
    signedoff: '<span class="chip"><span class="dot"></span>Signed off</span>',
  }[status]);

  NV.avatar = (name) => `<span class="avatar" style="background:${NV.colorFor(name)}">${esc(NV.initials(name))}</span>`;

  NV.emptyState = (icon, title, text, action = '') =>
    `<div class="empty"><div class="empty-icon">${NV.icon(icon)}</div><h3>${esc(title)}</h3><p>${text}</p>${action}</div>`;

  /** <option> list helpers */
  NV.options = (items, selected, { value = (x) => x.id, label = (x) => x.name, blank } = {}) =>
    (blank !== undefined ? `<option value="">${esc(blank)}</option>` : '') +
    items.map((x) => `<option value="${esc(value(x))}" ${String(value(x)) === String(selected) ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
  NV.monthOptions = (sel) => NV.D.MONTHS.map((m, i) => `<option value="${i}" ${i === +sel ? 'selected' : ''}>${m}</option>`).join('');
  NV.yearOptions = (sel, span = 3) => {
    const y = +NV.D.today().slice(0, 4);
    const out = [];
    for (let k = y - span; k <= y + span; k++) out.push(`<option value="${k}" ${k === +sel ? 'selected' : ''}>${k}</option>`);
    return out.join('');
  };
})();
