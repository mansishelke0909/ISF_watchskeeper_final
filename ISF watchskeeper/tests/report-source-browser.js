'use strict';
// End-to-end report builders in the in-memory regulatory sandbox; no production records.
const assert = require('node:assert/strict');
(async () => {
  const pages = await (await fetch('http://127.0.0.1:9333/json')).json();
  const page = pages.find((x) => x.type === 'page' && x.url.startsWith('http://127.0.0.1:8000/'));
  assert.ok(page, 'Start the disposable localhost browser on port 9333');
  const w = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { w.onopen = resolve; w.onerror = reject; });
  const exp = `(() => {
    const original = NV.openReport;
    try { return NV.CT._sandbox({ now:'2026-04-15T00:00:00Z', role:'admin' }, h => {
      const store=NV.store, c=h.crew(), CT=NV.CT;
      store.data.report={title:'Test',footer:''};
      c.overtime={basicWd:6,basicSat:6,basicSun:6,basicHol:6,fixedOT:0,rate:10,currency:'$'};
      c.roleHistory=[{from:'2026-01-01',to:'2026-03-15',watchkeeper:true,rankId:'r1'},{from:'2026-03-16',to:null,watchkeeper:false,rankId:'r1'}];
      const c2=structuredClone(c); c2.id='c2';c2.name='SECOND TEST SEAFARER';c2.payrollNo='T002';store.data.crew.push(c2);
      store.data.ranks.push({id:'r2',name:'Senior Seafarer',order:2,schedule:NV.S.empty});c.roleHistory[1].rankId='r2';
      for(const d of NV.D.range('2026-02-20','2026-03-31')) h.record(d,[['08:00','16:00']]);
      store.data.hours.c2=structuredClone(store.data.hours.c1);
      store.data.attendance.c1={'2026-03-20':{in:'2026-03-20T02:30:00.000Z',out:'2026-03-20T11:30:00.000Z',breaks:[{start:'2026-03-20T06:30:00.000Z',end:'2026-03-20T07:30:00.000Z'}],note:'isolated test',by:'tester'}};
      CT.changeConfig(x=>{x.profiles.STCW.enabled=false;x.profiles.MLC.enabled=true;x.profiles.MLC.formulation='WORK_MAX'},'fixture','2026-03-16');
      CT.data().ncs.push({id:'fixture-nc',ref:'NC-FIXTURE',crewId:'c1',start:'2026-03-20T12:00:00Z',reconciliation:{status:'REVIEW_REQUIRED',reason:'measurement changed'}});
      let report; NV.openReport = r => { report = r; };
      NV.views.reports({}, {y:2026,m:2});
      if (!document.querySelector('[data-checkall]').checked) document.querySelector('[data-checkall]').click();
      const out={};
      for(const type of ['hours','nc','ncsum','listing','rank','blank','ot','otsum','att']) {
        report=null; document.querySelector('[data-type='+type+']').click(); document.querySelector('[data-gen]').click();
        if(!report) throw Error('No '+type+' report');out[type]={csv:report.csv,pages:report.pages};
      }
      return out;
    }); } finally { NV.openReport=original; }
  })()`;
  const result = await new Promise((resolve,reject) => {
    w.onmessage = ({data}) => { const m=JSON.parse(data); if(m.id!==1)return; if(m.result?.exceptionDetails)reject(Error(m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text)); else resolve(m.result.result.value); };
    w.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:exp,returnByValue:true}}));
  });
  const row=(type, name, date) => result[type].csv.find((r)=>r[0]===name && r[2]===date);
  for(const name of ['TEST SEAFARER','SECOND TEST SEAFARER']) {
    assert.deepEqual(row('hours',name,'2026-03-20').slice(3,5),['8.0','16.0']);
    assert.deepEqual(row('ot',name,'2026-03-20').slice(3,6),['6.00','8.00','2.00']);
    const listing=result.listing.csv.find(r=>r[0]===name); assert.equal(listing[1],name==='TEST SEAFARER'?'Varies during period':'Able Seaman'); assert.equal(listing[3],31); assert.equal(listing[4],248); assert.equal(listing[5],496);
    const summary=result.ncsum.csv.filter(r=>r[1]===name); if(name==='TEST SEAFARER') assert.ok(summary.every(r=>r[5]==='Pending / data quality')); else { assert.ok(summary.some(r=>r[2]==='Watchkeepers'&&r[3]==='120.0')); assert.ok(summary.some(r=>r[2]==='Others'&&r[3]==='128.0')); }
    const otsum=result.otsum.csv.find(r=>r[2]===name); assert.ok(otsum); assert.equal(otsum.at(-1),'62');
  }
  assert.equal(result.hours.pages.length,2);assert.equal(result.ot.pages.length,2);
  assert.equal(result.rank.csv.length,3);assert.equal(result.blank.csv.length,3);
  assert.deepEqual(result.rank.csv[1].slice(6,8),[24,24]);
  assert.ok(result.nc.csv.some(r=>r[0]==='2026-03-20'&&r[1]==='TEST SEAFARER'&&String(r[3]).includes('NC-FIXTURE')&&String(r[3]).includes('measurement changed')));
  assert.ok(result.nc.pages.join('').includes('MLC'));
  assert.ok(result.listing.pages.join('').includes('MLC')&&result.listing.pages.join('').includes('STCW'),'listing reports all historical profiles');
  const attendance=result.att.csv.find(r=>r[0]==='TEST SEAFARER'&&r[2]==='2026-03-20');assert.ok(attendance);assert.equal(attendance[6],'1.00');assert.equal(attendance[7],'8.00');
  console.log('Nine report builders: independent two-crew historical fixture passed');
  w.close();
})().catch(e=>{console.error(e);process.exitCode=1;});
