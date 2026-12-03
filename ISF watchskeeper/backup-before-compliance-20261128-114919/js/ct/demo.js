/* Navium CrewTime — demo records (created once, on top of the existing demo vessel) */
(function () {
  'use strict';
  const { D, store } = NV;
  const CT = NV.CT;

  CT.ensureDemo = () => {
    const d = store.data;
    if (d.meta.ctDemo) return false;
    d.meta.ctDemo = true;
    const ct = CT.data();
    if (ct.events.length || ct.ops.length) return true; // real records exist — leave them alone
    const T = D.today();
    const crew = (rank) => d.crew.find((c) => store.rankName(c.rankId) === rank && store.onboard(c, T));
    const at = (date, h, m = 0) => CT.minToIso(CT.localToUtc(date, h * 60 + m));
    const now = CT.nowMin();
    let key = 0;
    const scan = (dev, c, intent, iso, extra = {}) => {
      if (!c || CT.isoToMin(iso) > now) return null;
      const dv = CT.device(dev);
      dv.seq = ++key;
      return CT.ingest({ deviceCode: dev, deviceEpoch: dv.epoch, deviceEventKey: key, crewExternalId: c.payrollNo, credentialType: 'FINGERPRINT', declaredIntent: intent, eventUtc: iso, clockDriftSeconds: dv.driftSec, ...extra });
    };

    // AB (watchkeeper) — bridge watches 00–04 and 12–16, deck duty 10–12, scanned for the last two days
    const ab = crew('AB'), oiler = crew('Oiler'), eng2 = crew('2nd Engineer'), off3 = crew('3rd Officer');
    for (const date of [D.add(T, -2), D.add(T, -1), T]) {
      scan('NAV-BRG-01', ab, 'WORK_START', at(date, 0, 2));
      scan('NAV-BRG-01', ab, 'WORK_END', at(date, 4, 6));
      scan('NAV-BRG-01', ab, 'WORK_START', at(date, 9, 57));
      scan('NAV-BRG-01', ab, 'WORK_END', at(date, 16, 3));
      // Oiler — engine-room watches 04–09 and 16–20
      scan('NAV-ECR-01', oiler, 'WORK_START', at(date, 3, 58));
      scan('NAV-ECR-01', oiler, 'WORK_END', at(date, 9, 1));
      scan('NAV-ECR-01', oiler, 'WORK_START', at(date, 15, 59));
      scan('NAV-ECR-01', oiler, 'WORK_END', at(date, 20, 4));
    }
    // an ambiguous scan (WORK END while resting) left for supervisor review
    const amb = scan('NAV-BRG-01', off3, 'WORK_END', at(D.add(T, -1), 12, 31));
    if (amb && amb.proc?.state === 'AMBIGUOUS') CT.resolve(amb.event.eventId, 'MISSING_START', 'Left for supervisor');

    // fire & abandon-ship drill three days ago for everyone on board
    const dd = D.add(T, -3);
    const all = d.crew.filter((c) => store.onboard(c, dd)).map((c) => ({ crewId: c.id }));
    if (all.length) {
      ct.ops.push({ id: CT.uid('op'), type: 'DRILL', start: at(dd, 8, 30), end: at(dd, 9, 30), description: 'Fire and abandon-ship drill (SOLAS III/19)', participants: all, by: 'system', at: new Date().toISOString() });
      CT.audit('DRILL_RECORDED', 'operations', '', { participants: all.length, demo: true });
    }
    // 2nd engineer on call last night (UMS), called out 02:00–03:00
    if (eng2) {
      const y = D.add(T, -1);
      ct.onCall.push({ id: CT.uid('oc'), crewId: eng2.id, start: at(y, 17), end: at(T, 7), note: 'UMS duty engineer', by: 'system', at: new Date().toISOString() });
      const co = { id: CT.uid('co'), crewId: eng2.id, start: at(T, 2), end: at(T, 3), reason: 'Bilge high-level alarm', by: 'system', at: new Date().toISOString() };
      if (CT.isoToMin(co.end) <= now) {
        ct.callOuts.push(co);
        co.obligationId = CT.createObligation({ type: 'CALLOUT_COMP_REST', crewId: eng2.id, sourceRef: co.id, minutes: 60, note: 'Call-out 02:00–03:00: Bilge high-level alarm' }).id;
      }
    }
    // pending manual entry (raised by the administrator, so the Master can approve it)
    const off2 = crew('2nd Officer');
    if (off2) ct.manual.push({ id: CT.uid('me'), ref: 'ME-' + T.slice(0, 4) + '-0001', crewId: off2.id, kind: 'WORK', start: at(D.add(T, -1), 17), end: at(D.add(T, -1), 18), reason: 'Pilot embarkation — terminal not used at the gangway', status: 'PENDING', requestedBy: 'admin', requestedAt: new Date().toISOString() });
    ct.seq.mn = 1;
    // one terminal with clock drift outside tolerance
    CT.device('NAV-CCR-01').driftSec = 48;
    CT.audit('DEMO_DATA_CREATED', 'system', '', {});
    return true;
  };
})();
