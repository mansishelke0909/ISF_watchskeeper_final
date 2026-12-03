'use strict';
const assert=require('node:assert/strict');
(async()=>{
  const p=(await(await fetch('http://127.0.0.1:9333/json')).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:8000/'));assert.ok(p,'Disposable test browser required');
  const w=new WebSocket(p.webSocketDebuggerUrl);await new Promise((r,j)=>{w.onopen=r;w.onerror=j});
  const expression=`(async()=>{if(!NV.isAdmin())throw Error('Isolated admin session required');NV.guard=null;NV.router.go('/dashboard',true);const vessel=NV.store.data.vessel,old=vessel.name,render=NV.views.dashboard;let count=0;try{NV.views.dashboard=()=>{count++;return render()};vessel.name='ISOLATED REFRESH TEST';document.dispatchEvent(new Event('nv:saved'));await new Promise(r=>setTimeout(r,1600));return {updated:document.querySelector('#pageSub').textContent.includes('ISOLATED REFRESH TEST'),count}}finally{vessel.name=old;NV.views.dashboard=render;document.dispatchEvent(new Event('nv:saved'))}})()`;
  const x=await new Promise((resolve,reject)=>{w.onmessage=({data})=>{const m=JSON.parse(data);if(m.id!==1)return;m.result?.exceptionDetails?reject(Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text)):resolve(m.result.result.value)};w.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}))});
  assert.equal(x.updated,true,'saved changes refresh the dashboard');assert.ok(x.count>0&&x.count<5,'refresh must not loop');console.log('Dashboard saved-event refresh passed; renders:',x.count);w.close();
})().catch(e=>{console.error(e);process.exitCode=1});
