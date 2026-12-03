'use strict';
const assert=require('node:assert/strict');
(async()=>{
  const p=(await(await fetch('http://127.0.0.1:9333/json')).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:8000/'));assert.ok(p,'Disposable browser required');
  const w=new WebSocket(p.webSocketDebuggerUrl);await new Promise((r,j)=>{w.onopen=r;w.onerror=j});
  const expression=`(()=>NV.CT._sandbox({role:'admin',now:'2026-04-01T00:00:00Z'},h=>{const c=structuredClone(h.crew());c.id='c2';c.name='SOURCE';c.schedule=NV.S.make([[8,16,1]]);NV.store.data.crew.push(c);NV.views.hours('c1',{date:'2026-03-05'});document.querySelector('[data-act=import]').click();const dialog=document.querySelector('#modal-root [role=dialog]');if(!dialog)throw Error('Import dialog missing');dialog.querySelector('[data-src]').value='c2';dialog.querySelector('[data-f]').value='2026-03-05';dialog.querySelector('[data-t]').value='2026-03-05';const button=[...dialog.querySelectorAll('button')].find(x=>x.textContent.trim()==='Import');button.click();return {sourceRecord:NV.store.day('c2','2026-03-05'),targetRecord:NV.store.day('c1','2026-03-05')};}))()`;
  const x=await new Promise((resolve,reject)=>{w.onmessage=({data})=>{const m=JSON.parse(data);if(m.id!==1)return;m.result?.exceptionDetails?reject(Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text)):resolve(m.result.result.value)};w.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))});
  assert.equal(x.sourceRecord,null);assert.equal(x.targetRecord,null,'missing source records must not be imported as the source schedule');console.log('Hours import does not substitute a missing source schedule');w.close();
})().catch(e=>{console.error(e);process.exitCode=1});
