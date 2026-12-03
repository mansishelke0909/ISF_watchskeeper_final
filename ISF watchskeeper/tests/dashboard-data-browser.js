'use strict';
const assert=require('node:assert/strict');
(async()=>{
  const p=(await(await fetch(`http://127.0.0.1:${process.env.NAVIUM_CDP_PORT||9333}/json`)).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:8000/'));assert.ok(p,'Disposable localhost browser required');
  const w=new WebSocket(p.webSocketDebuggerUrl);await new Promise((r,j)=>{w.onopen=r;w.onerror=j});
  const expression=`(()=>NV.CT._sandbox({role:'admin',now:'2026-04-01T00:00:00Z'},h=>{
    const d=NV.store.data,c1=h.crew();for(const date of NV.D.range('2026-02-10','2026-03-31'))h.record(date,[['08:00','16:00']]);
    for(let i=2;i<=4;i++){const c=structuredClone(c1);c.id='c'+i;c.name='FIXTURE '+i;if(i===3)c.watchkeeper=false;d.crew.push(c);if(i!==4)d.hours[c.id]=structuredClone(d.hours.c1)}
    d.hours.c2['2026-03-31'].s='1'.repeat(32)+'0'.repeat(16);NV.store.version++;
    for(const id of ['c1','c2']){const hash=NV.store.recordHash(id,'2026-03');d.signatures[id]={'2026-03':{master:{recordHash:hash},seafarer:{recordHash:hash}}};}
    for(let i=1;i<=6;i++)NV.CT.data().ncs.push({id:'nc'+i,ref:'NC-'+i,crewId:'c1',start:'2026-03-'+String(10+i).padStart(2,'0')+'T00:00:00Z',detectedAt:'2026-03-'+String(10+i).padStart(2,'0')+'T01:00:00Z',text:'Fixture finding '+i,status:'OPEN'});
    NV.views.dashboard();const result={rate:document.querySelector('[data-kpi=compliance]').innerText,counts:[...document.querySelectorAll('.assessment-counts span')].map(x=>x.textContent.trim()),refs:[...document.querySelectorAll('.dash-recent a b')].map(x=>x.textContent.trim()),trend:!!document.querySelector('.dash-trend')};
    d.hours.c2['2026-03-31'].s=d.hours.c1['2026-03-31'].s;NV.store.version++;const hash=NV.store.recordHash('c2','2026-03');d.signatures.c2['2026-03']={master:{recordHash:hash},seafarer:{recordHash:hash}};
    const timer=window.setTimeout;try{window.setTimeout=(fn)=>{fn();return 1};document.dispatchEvent(new CustomEvent('nv:saved'));result.refreshed=document.querySelector('[data-kpi=compliance]').innerText;}finally{window.setTimeout=timer}return result;
  }))()`;
  const x=await new Promise((resolve,reject)=>{w.onmessage=({data})=>{let m=JSON.parse(data);if(m.id!==1)return;m.result?.exceptionDetails?reject(Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text)):resolve(m.result.result.value)};w.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))});
  assert.match(x.rate,/50%/);assert.deepEqual(x.counts,['1 Compliant','1 Non-compliant','1 Not applicable','1 Pending / unverified']);assert.equal(x.refs.length,5);assert.match(x.refs[0],/NC-6/);assert.match(x.refs[4],/NC-2/);assert.equal(x.trend,false);assert.match(x.refreshed,/100%/);
  console.log('Dashboard verified rate, status counts, no graph and latest five N/C records passed');w.close();
})().catch(e=>{console.error(e);process.exitCode=1});
