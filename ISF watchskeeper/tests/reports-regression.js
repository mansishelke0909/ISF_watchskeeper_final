'use strict';
const assert = require('node:assert/strict');
global.window = global;
global.addEventListener = () => {};
global.document = { addEventListener: () => {} };
global.localStorage = { getItem: () => null, setItem: () => {} };
for (const file of ['core', 'auth', 'store', 'compliance', 'ct/model', 'ct/engine', 'ct/workflow', 'ct/regtests', 'views/reports-isf']) require('../js/' + file + '.js');

NV.CT._sandbox({ now: '2026-04-01T00:00:00Z' }, (h) => {
  NV.store.data.report = { footer: '' };
  h.record('2026-03-05', [['08:00', '16:00']]);
  const crew = h.crew(), month = [{ y: 2026, m: 2 }];
  const hours = NV.ISF.hoursOfRest([crew], month);
  const unknown = hours.csv.find((r) => r[2] === '2026-03-06');
  assert.equal(unknown[3], '', 'unknown time must not be exported as verified work');
  assert.equal(unknown[4], '', 'unknown time must not be exported as verified rest');
  assert.match(unknown[8], /Insufficient/);
  assert.ok(hours.pages[0].includes('Incomplete or planned records'));
  const overtime = NV.ISF.otRestRecord([crew], month);
  const otUnknown = overtime.csv.find((r) => r[2] === '2026-03-06');
  assert.equal(otUnknown[4], '', 'unknown work must not become overtime payable');
  assert.equal(otUnknown[5], '');
  const summary = NV.ISF.otSummary([crew], month);
  assert.equal(summary.csv[1].at(-1), 'Incomplete or planned');
  assert.ok(summary.pages[0].includes('Incomplete records'));
  const ncSummary = NV.ISF.ncSummary([crew], month);
  const pending = ncSummary.csv.find((r) => r[5] === 'Pending / data quality');
  assert.ok(pending, 'incomplete N/C summary is identified');
  assert.equal(pending[3], '', 'incomplete work is not exported as a complete total');
  assert.equal(pending[4], '', 'work on finding days is not exported as a complete total');
});

NV.CT._sandbox({ now: '2026-04-01T00:00:00Z' }, (h) => {
  for (const date of NV.D.range('2026-02-10', '2026-03-31')) h.record(date, [['08:00', '16:00']]);
  h.crew().roleHistory = [{ from: '2026-01-01', to: '2026-03-15', watchkeeper: true }, { from: '2026-03-16', to: null, watchkeeper: false }];
  const summary = NV.ISF.ncSummary([h.crew()], [{ y: 2026, m: 2 }]);
  assert.ok(summary.csv.some((r) => r[2] === 'Watchkeepers'), 'historical watchkeeping work is included');
  assert.ok(summary.csv.some((r) => r[2] === 'Others'), 'work after duty change is attributed separately');
});
console.log('Report regression checks passed');
