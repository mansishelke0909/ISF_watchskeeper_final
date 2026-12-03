'use strict';
// Administrator review flow on isolated in-memory test data.
const assert=require('node:assert/strict');
(async()=>{
  const page=(await(await fetch('http://127.0.0.1:9333/json')).json()).find(p=>p.type==='page'&&p.url.startsWith('http://127.0.0.1:8000/'));
  assert.ok(page,'Disposable localhost browser is required');
  const w=new WebSocket(page.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{w.onopen=resolve;w.onerror=reject});
  const expression=`(()=>{const CT=NV.CT,oldSync=CT.syncNow;try{return CT._sandbox({role:'admin',now:'2026-04-01T00:00:00Z'},h=>{
    CT.syncNow=()=>{};const n={id:'test-nc',ref:'NC-TEST',crewId:'c1',ruleSet:'STCW_REST',profile:'STCW',code:'REST_MIN_24H',start:'2026-03-05T00:00:00Z',end:'2026-03-05T01:00:00Z',detectedAt:'2026-03-05T01:00:00Z',measured:500,threshold:600,text:'Test finding',status:'OPEN',actions:[],revisions:[{previousMeasured:480}],reconciliation:{status:'REVIEW_REQUIRED',reason:'Assessment changed'}};CT.data().ncs.push(n);
    NV.views.ncs();const row=document.querySelector('[data-t] tr[data-id="test-nc"]');if(!row)throw Error('Finding missing');row.click();const note=document.querySelector('[data-review-note]');if(!note)throw Error('Review form missing');note.value='Retain original after review';const b=[...document.querySelectorAll('#modal-root button')].find(x=>x.textContent.trim()==='Record review');if(!b)throw Error('Review button missing');b.click();return {status:n.status,reconciliation:n.reconciliation,history:n.reconciliationHistory,revisions:n.revisions,audit:CT.data().audit.filter(a=>a.action==='NC_REVIEW_DECIDED').length};
  })}finally{CT.syncNow=oldSync}})()`;
  const x=await new Promise((resolve,reject)=>{w.onmessage=({data})=>{let m=JSON.parse(data);if(m.id!==1)return;m.result?.exceptionDetails?reject(Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text)):resolve(m.result.result.value)};w.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))});
  assert.equal(x.status,'OPEN');assert.equal(x.reconciliation.status,'REVIEWED');assert.equal(x.reconciliation.decision,'RETAIN');assert.equal(x.history[0].status,'REVIEW_REQUIRED');assert.equal(x.revisions[0].previousMeasured,480);assert.equal(x.audit,1);
  console.log('Administrator N/C review browser workflow passed');w.close();
})().catch(e=>{console.error(e);process.exitCode=1});
