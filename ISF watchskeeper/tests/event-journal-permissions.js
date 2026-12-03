'use strict';
const assert = require('node:assert/strict');
(async () => {
  const pages = await (await fetch('http://127.0.0.1:9333/json')).json();
  const page = pages.find((p) => p.type === 'page' && p.url.startsWith('http://127.0.0.1:8000/'));
  assert.ok(page, 'A disposable localhost browser profile is required');
  const w = new WebSocket(page.webSocketDebuggerUrl); await new Promise((resolve,reject)=>{w.onopen=resolve;w.onerror=reject;});
  const expression = `(() => {
    const CT=NV.CT, old=CT.reconcile;
    const check=(role)=>CT._sandbox({role,now:'2026-04-01T00:00:00Z'},h=>{
      NV.auth.user.crewId='c1'; const ct=CT.data();
      const base={eventUtc:'2026-03-05T08:00:00Z',localTime:'2026-03-05T08:00:00',utcOffsetMinutes:0,deviceCode:'TEST',location:'TEST',crewExternalId:'TEST',credentialType:'TEST',authResult:'SUCCESS',declaredIntent:'WORK_START',rowHash:'12345678901234567890'};
      ct.events.push({...base,eventId:'mine',crewId:'c1'},{...base,eventId:'other',crewId:'c2'});
      ct.proc.mine={state:'OUT_OF_ORDER_HELD'};ct.proc.other={state:'OUT_OF_ORDER_HELD'};ct.dupReceipts.push({eventId:'other'});
      let calls=[];CT.reconcile=id=>{calls.push(id);return 1}; NV.views.events({},{});
      const leakedCount=document.body.innerText.includes('duplicate receipt');
      const buttonVisible=!!document.querySelector('[data-recon]');
      const fake=document.createElement('button');fake.dataset.recon='';document.querySelector('[data-body]').append(fake);fake.click();
      return {buttonVisible,leakedCount,calls};
    });
    try { return {crew:check('crew'),department:check('dept_head')}; } finally { CT.reconcile=old; }
  })()`;
  const result=await new Promise((resolve,reject)=>{w.onmessage=({data})=>{const m=JSON.parse(data);if(m.id!==1)return;if(m.result?.exceptionDetails)reject(Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text));else resolve(m.result.result.value)};w.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));});
  assert.deepEqual(result.crew,{buttonVisible:false,leakedCount:false,calls:[]},'Crew cannot reconcile or see global duplicate counts');
  assert.deepEqual(result.department,{buttonVisible:true,leakedCount:false,calls:['c1']},'limited planners may reconcile only their visible records');
  console.log('Event journal permission checks passed');w.close();
})().catch(e=>{console.error(e);process.exitCode=1;});
