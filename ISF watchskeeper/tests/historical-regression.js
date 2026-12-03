/* Independent cross-check of daily versus multi-day historical assessments. */
'use strict';
const assert = require('node:assert/strict');
global.window = global;
global.addEventListener = () => {};
global.document = { addEventListener: () => {} };
global.localStorage = { getItem: () => null, setItem: () => {} };
for (const file of ['core', 'auth', 'store', 'compliance', 'ct/model', 'ct/engine', 'ct/workflow', 'ct/regtests']) require('../js/' + file + '.js');

NV.CT._sandbox({ now: '2026-04-01T00:00:00Z' }, (h) => {
  for (const date of NV.D.range('2026-02-10', '2026-03-14')) h.record(date, [['09:00', '24:00']]);
  NV.CT.changeConfig((c) => { c.profiles.STCW.enabled = false; c.profiles.MLC.enabled = true; c.profiles.MLC.formulation = 'WORK_MAX'; }, 'Independent test', '2026-03-05');
  NV.CT.changeConfig((c) => { c.profiles.STCW.enabled = true; c.profiles.MLC.enabled = false; }, 'Independent test', '2026-03-08');
  h.crew().roleHistory = [{ from: '2026-01-01', to: '2026-03-08', watchkeeper: true }, { from: '2026-03-09', to: null, watchkeeper: false }];
  const from = '2026-03-03', to = '2026-03-10';
  const all = NV.evaluate(h.crew(), from, to, null, { now: NV.CT.clockOverride });
  for (const date of NV.D.range(from, to)) {
    const single = NV.evaluate(h.crew(), date, date, null, { now: NV.CT.clockOverride })[date];
    const pairs = (result) => [...new Set(result.ncs.map((n) => n.rs + '/' + n.rule))].sort();
    assert.deepEqual(pairs(all[date]), pairs(single), 'multi-day and single-day findings differ on ' + date);
  }
  delete NV.store.data.hours.c1['2026-03-06'];
  NV.store.version++;
  const unknown = NV.evaluate(h.crew(), from, to, null, { now: NV.CT.clockOverride })['2026-03-06'];
  assert.equal(unknown.unknown, 24);
  assert.equal(unknown.dq, true);
});
console.log('Historical regression checks passed');
