'use strict';
const assert=require('node:assert/strict');
(async()=>{
  const p=(await(await fetch('http://127.0.0.1:9333/json')).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:8000/'));assert.ok(p,'Disposable browser required');
  const w=new WebSocket(p.webSocketDebuggerUrl);await new Promise((r,j)=>{w.onopen=r;w.onerror=j});
  const expression=`(()=>{const old=NV.ncSummary;try{return NV.CT._sandbox({role:'admin',now:'2026-04-01T00:00:00Z'},()=>{const today=NV.CT.localDateOf(NV.CT.nowMin());const day={work:8,rest24:16,rest7:112,unknown:4,dq:true,regulatoryPending:true,ncs:[{msg:'Other profile finding'}]};NV.ncSummary=()=>({days:1,ncDays:1,uncertainDays:1,ev:{[today]:day}});NV.views.dashboard();const row=[...document.querySelectorAll('tr[data-go]')].find(x=>x.dataset.go.includes('/hours/c1?'));return {cells:[...row.querySelectorAll('td')].map(x=>x.textContent.trim())}})}finally{NV.ncSummary=old}})()`;
  const x=await new Promise((resolve,reject)=>{w.onmessage=({data})=>{const m=JSON.parse(data);if(m.id!==1)return;m.result?.exceptionDetails?reject(Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text)):resolve(m.result.result.value)};w.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))});
  assert.deepEqual(x.cells.slice(3,6),['—','—','—'],'uncertain hour values are suppressed');assert.match(x.cells[6],/1 NC/);assert.match(x.cells[6],/Regulatory Validation Pending/,'pending status accompanies a separate finding');
  console.log('Dashboard pending and incomplete status checks passed');w.close();
})().catch(e=>{console.error(e);process.exitCode=1});
