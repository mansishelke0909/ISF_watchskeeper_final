'use strict';
const assert = require('node:assert/strict');
global.window = global;
global.addEventListener = () => {};
global.document = { addEventListener: () => {} };
global.localStorage = { getItem: () => null, setItem: () => {} };
for (const file of ['core', 'auth', 'store', 'compliance', 'ct/model', 'ct/engine', 'ct/workflow', 'ct/regtests']) require('../js/' + file + '.js');
const CT = NV.CT;
const start = CT.isoToMin('2026-03-05T00:00:00Z');
const makeNC = (id, offset, end, status = 'OPEN') => ({ id, ref: id, crewId: 'c1', ruleSet: 'STCW_REST', profile: 'STCW', code: 'REST_MIN_24H', key: `c1|STCW_REST|REST_MIN_24H|${start + offset}`, start: CT.minToIso(start + offset), end: CT.minToIso(start + end), measured: 500, threshold: 600, status, actions: [] });
const assessment = (events, status = 'ACTUAL_NC', dq = []) => ({ tl: { fromMin: start, dq: [] }, ruleSets: [{ applicable: true, rs: { id: 'STCW_REST', profile: 'STCW', short: 'STCW' }, st: { status, actual: events, predicted: [], dq } }] });
const event = (offset, end, measured = 480) => ({ t1: offset, t2: end, code: 'REST_MIN_24H', measured, thr: 600 });
const run = (fn) => CT._sandbox({ now: '2026-03-06T00:00:00Z', role: 'admin' }, () => { const original = CT.assess; try { fn(); } finally { CT.assess = original; } });

CT._sandbox({ now: '2026-04-01T00:00:00Z', role: 'admin' }, (h) => {
  h.record('2026-02-10', []);
  const before = CT.captureNCInputs();
  h.record('2026-02-10', [['08:00', '16:00']]);
  const changed = CT.captureNCInputs(), ranges = CT.changedNCRanges(before, changed, '2026-04-01');
  assert.deepEqual(ranges, [{ fromDate: '2026-02-10', toDate: '2026-02-17' }], 'changed work/rest data covers all affected seven-day windows');
  assert.deepEqual(CT.changedNCRanges(changed, changed, '2026-04-01'), [], 'unchanged inputs do not cause another pass');
  h.crew().watchkeeper = false;
  const duty = CT.changedNCRanges(changed, CT.captureNCInputs(), '2026-04-01');
  assert.equal(duty[0].fromDate, '2026-02-10'); assert.equal(duty.at(-1).toDate, '2026-03-31');
  assert.ok(duty.every((r) => NV.D.diff(r.fromDate, r.toDate) <= 30));
  const prior = CT.captureNCInputs();
  CT.changeConfig((c) => { c.profiles.MLC.enabled = true; }, 'Backdated profile test', '2026-03-03');
  const profiles = CT.changedNCRanges(prior, CT.captureNCInputs(), '2026-04-01');
  assert.equal(profiles[0].fromDate, '2026-03-03'); assert.equal(profiles.at(-1).toDate, '2026-03-31');
  const beforeManual = CT.captureNCInputs();
  h.work('2026-03-09', '08:00', '12:00');
  assert.deepEqual(CT.changedNCRanges(beforeManual, CT.captureNCInputs(), '2026-04-01'), [{ fromDate: '2026-03-09', toDate: '2026-03-16' }], 'approved work changes trigger affected rolling windows');
  h.work('2026-03-10', '08:00', '12:00');
  assert.deepEqual(CT.changedNCRanges(beforeManual, CT.captureNCInputs(), '2026-04-01'), [{ fromDate: '2026-03-09', toDate: '2026-03-17' }], 'overlapping changes are coalesced into one range');
  const beforeExtension = CT.captureNCInputs();
  CT.data().manual[0].end = '2026-03-20T12:00:00Z';
  assert.deepEqual(CT.changedNCRanges(beforeExtension, CT.captureNCInputs(), '2026-04-01'), [{ fromDate: '2026-03-09', toDate: '2026-03-27' }], 'a multi-day work correction recalculates through seven days after its final day');
  const beforeShortening = CT.captureNCInputs();
  CT.data().manual[0].end = '2026-03-09T12:00:00Z';
  assert.deepEqual(CT.changedNCRanges(beforeShortening, CT.captureNCInputs(), '2026-04-01'), [{ fromDate: '2026-03-09', toDate: '2026-03-27' }], 'shortening a multi-day correction also covers the removed interval');
});

CT._sandbox({ now: '2026-04-01T00:00:00Z', role: 'admin' }, (h) => {
  h.record('2026-02-10', []);
  const before = CT.captureNCInputs();
  const period = CT.changeUSWaters({ start:'2026-03-03T00:00:00Z', end:'2026-03-10T00:00:00Z', reason:'test recorded waters' });
  const entered = CT.captureNCInputs();
  assert.deepEqual(CT.changedNCRanges(before, entered, '2026-04-01'), [{fromDate:'2026-03-03',toDate:'2026-03-17'}], 'historical location marking queues its complete period and rolling lookahead');
  CT.changeUSWaters({ id:period.id, start:'2026-03-05T00:00:00Z', end:'2026-03-20T00:00:00Z', reason:'test corrected waters' });
  assert.deepEqual(CT.changedNCRanges(entered, CT.captureNCInputs(), '2026-04-01'), [{fromDate:'2026-03-03',toDate:'2026-03-27'}], 'location correction covers both the prior and revised periods');
  const oldVessel = CT.captureNCInputs(); NV.store.data.vessel.beyondBoundary = false;
  const changedVessel = CT.changedNCRanges(oldVessel, CT.captureNCInputs(), '2026-04-01');
  assert.equal(changedVessel[0].fromDate, '2026-02-10'); assert.equal(changedVessel.at(-1).toDate, '2026-03-31');
});

run(() => {
  const old = makeNC('one', 0, 60); CT.data().ncs.push(old);
  CT.assess = () => assessment([event(10, 70)]);
  CT.sync(); CT.sync();
  assert.equal(CT.data().ncs.length, 1, 'overlapping moved finding must not be duplicated');
  assert.equal(old.start, CT.minToIso(start + 10));
  assert.equal(old.revisions.length, 1);
  assert.equal(old.revisions[0].previousStart, CT.minToIso(start));
  assert.equal(old.revisions[0].previousMeasured, 500);
  assert.equal(CT.data().audit.filter((x) => x.action === 'NC_RECALCULATED').length, 1);
});
run(() => {
  const old = makeNC('gone', 0, 60); CT.data().ncs.push(old);
  CT.assess = () => assessment([], 'DATA_QUALITY', [{ code: 'DQ_UNKNOWN' }]); CT.sync();
  assert.equal(old.reconciliation, undefined, 'unknown data must not imply a finding disappeared');
  CT.assess = () => assessment([], 'COMPLIANT'); CT.sync();
  assert.equal(old.status, 'OPEN'); assert.equal(old.reconciliation.status, 'REVIEW_REQUIRED');
  CT.assess = () => assessment([event(0, 60)]); CT.sync();
  assert.equal(old.reconciliation.status, 'REPRODUCED');
  assert.equal(old.reconciliationHistory[0].status, 'REVIEW_REQUIRED', 'prior review state remains in history');
  assert.ok(CT.data().audit.some((row) => row.action === 'NC_REPRODUCED' && row.entityId === old.id));
});
run(() => {
  const old = makeNC('pending', 0, 60); CT.data().ncs.push(old);
  CT.data().forecasts.push({ id: 'fc-pending', crewId: 'c1', ruleSet: 'STCW_REST', code: 'REST_MIN_24H', status: 'ACTIVE', earliest: '2026-03-07T00:00:00Z' });
  CT.assess = () => assessment([], 'REGULATORY_VALIDATION_PENDING'); CT.sync();
  assert.equal(old.status, 'OPEN'); assert.equal(old.reconciliation, undefined);
  assert.equal(CT.data().forecasts[0].status, 'ACTIVE', 'pending validation must not mark a forecast prevented');
});
run(() => {
  const old = makeNC('closed', 0, 60, 'CLOSED'); CT.data().ncs.push(old);
  CT.assess = () => assessment([event(10, 70)]); CT.sync();
  assert.equal(CT.data().ncs.length, 1); assert.equal(old.start, CT.minToIso(start));
  assert.equal(old.status, 'CLOSED'); assert.equal(old.reconciliation.status, 'REVIEW_REQUIRED');
});
run(() => {
  const a = makeNC('a', 0, 50), b = makeNC('b', 20, 80); CT.data().ncs.push(a, b);
  CT.assess = () => assessment([event(30, 60)]); CT.sync();
  assert.equal(CT.data().ncs.length, 2, 'ambiguous matches must not create another finding');
  assert.equal(a.reconciliation.status, 'REVIEW_REQUIRED'); assert.equal(b.reconciliation.status, 'REVIEW_REQUIRED');
  CT.resolveNCReview('a', { decision: 'RELATED', note: 'Both records describe one episode', relatedIds: ['b'] });
  assert.equal(a.reconciliation.status, 'REVIEWED'); assert.deepEqual(a.reconciliation.relatedIds, ['b']);
  assert.equal(a.status, 'OPEN'); assert.ok(CT.data().audit.some((row) => row.action === 'NC_REVIEW_DECIDED' && row.entityId === 'a'));
});
run(() => {
  const old = makeNC('split', 0, 100); CT.data().ncs.push(old);
  CT.assess = () => assessment([event(0, 40), event(60, 100)]); CT.sync();
  assert.equal(CT.data().ncs.length, 1, 'a split is not guessed automatically');
  assert.equal(old.reconciliation.status, 'REVIEW_REQUIRED'); assert.equal(old.reconciliation.candidates.length, 2);
  NV.auth.user.role = 'crew';
  assert.throws(() => CT.resolveNCReview('split', { decision: 'RECORD_DISTINCT', note: 'Verified distinct episodes' }), /Administrator/);
  NV.auth.user.role = 'admin';
  CT.config().attentionMargin += 1;
  assert.throws(() => CT.resolveNCReview('split', { decision: 'RECORD_DISTINCT', note: 'Verified distinct episodes' }), /inputs changed/);
  CT.sync();
  CT.resolveNCReview('split', { decision: 'RECORD_DISTINCT', note: 'Verified distinct episodes' });
  assert.equal(CT.data().ncs.length, 3); assert.equal(old.status, 'SUPERSEDED'); assert.equal(old.statusHistory[0].status, 'OPEN'); assert.equal(old.reconciliationHistory[0].status, 'REVIEW_REQUIRED');
  assert.equal(old.reconciliation.relatedIds.length, 2);
  CT.sync(); assert.equal(CT.data().ncs.length, 3, 'repeated assessment after review does not duplicate the split');
  assert.equal(old.reconciliation.status, 'REVIEWED', 'unchanged reviewed evidence stays reviewed');
});
CT._sandbox({ now: '2026-04-01T00:00:00Z', role: 'admin' }, (h) => {
  for (const date of NV.D.range('2026-02-01', '2026-03-20')) h.record(date, []);
  h.record('2026-03-06', [['00:00', '16:00']]);
  CT.sync({ historical: true, fromDate: '2026-03-01', toDate: '2026-03-10' });
  const findings = CT.data().ncs.filter((n) => n.ruleSet === 'STCW_REST' && n.code === 'REST_MIN_24H');
  assert.ok(findings.length > 0, 'historical scan finds a breach older than seven days');
  const count = CT.data().ncs.length;
  CT.sync({ historical: true, fromDate: '2026-03-01', toDate: '2026-03-10' });
  assert.equal(CT.data().ncs.length, count, 'repeating a historical scan does not duplicate findings');
  h.record('2026-03-06', []);
  CT.sync({ historical: true, fromDate: '2026-03-01', toDate: '2026-03-10' });
  assert.ok(findings.some((n) => n.status === 'OPEN' && n.reconciliation?.status === 'REVIEW_REQUIRED'), 'a disappeared historical finding stays open for review');
  assert.equal(CT.verifyChains().audit.ok, true, 'historical scans preserve the audit chain');
});
CT._sandbox({ now: '2026-04-01T00:00:00Z', role: 'admin' }, () => {
  const oldAssess = CT.assess, s = CT.dayStart('2026-03-05');
  CT.assess = () => ({ tl: { fromMin: s, dq: [] }, ruleSets: [{ applicable: true, rs: { id: 'STCW_REST', profile: 'STCW', short: 'STCW' }, st: { status: 'ACTUAL_NC', actual: [{ t1: 0, t2: 2000, code: 'REST_MIN_24H', measured: 480, thr: 600 }], predicted: [], dq: [] } }] });
  try {
    CT.sync({ historical: true, fromDate: '2026-03-05', toDate: '2026-03-05' });
    assert.equal(CT.data().ncs.length, 1, 'a finding beginning at the requested boundary is detected');
    CT.sync({ historical: true, fromDate: '2026-03-06', toDate: '2026-03-06' });
    assert.equal(CT.data().ncs.length, 1, 'an episode spanning adjacent scans is not duplicated');
  } finally { CT.assess = oldAssess; }
});
CT._sandbox({ now: '2026-04-01T00:00:00Z', role: 'admin' }, () => {
  const oldAssess = CT.assess, contextStart = CT.dayStart('2026-03-03');
  CT.assess = () => ({ tl: { fromMin: contextStart, dq: [] }, ruleSets: [{ applicable: true, rs: { id: 'STCW_REST', profile: 'STCW', short: 'STCW' }, st: { status: 'ACTUAL_NC', actual: [{ t1: 0, t2: 8 * 1440, code: 'REST_MIN_24H', measured: 480, thr: 600 }], predicted: [], dq: [] } }] });
  try {
    const result = CT.sync({ historical: true, fromDate: '2026-03-10', toDate: '2026-03-10' });
    assert.equal(result.boundaryWarnings.length, 1, 'unknown breach start at context boundary is explicitly flagged');
    assert.equal(CT.data().ncs.length, 0, 'no invented start time is recorded');
  } finally { CT.assess = oldAssess; }
});
console.log('N/C reconciliation regression checks passed');
