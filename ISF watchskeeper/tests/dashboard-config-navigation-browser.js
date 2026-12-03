'use strict';
const assert=require('node:assert/strict');
(async()=>{
  const port=process.env.NAVIUM_CDP_PORT||9335;
  const page=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(p=>p.type==='page'&&p.url.startsWith('http://127.0.0.1:8000/'));assert.ok(page,'Disposable localhost browser required');
  const ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
  const expression=`(async()=>{
    if(!NV.auth.user||!NV.seesAll())throw Error('Isolated administrator or Master session required');
    const original=JSON.stringify(NV.CT.config()),delay=()=>new Promise(r=>setTimeout(r,120));
    const cases=[['Manila exceptions','#/admin/rules?focus=STCW&section=manila','[data-k="profiles.STCW.para9.adopted"]'],['OPA90','#/admin/rules?focus=US','.opa-profile'],['Vessel type','#/admin/vessel','[data-b="isTanker"]'],['Vessel location','#/admin/vessel-schedule','[data-timeline]']];
    const results=[];
    for(const [label,href,target] of cases){NV.guard=null;NV.router.go('/dashboard',true);const a=[...document.querySelectorAll('.dash-config-link')].find(x=>x.textContent.includes(label));if(!a)throw Error('Missing '+label);a.scrollIntoView({block:'center'});const box=a.getBoundingClientRect(),hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);const reachable=!!hit&&a.contains(hit);a.click();await delay();results.push({label,href:location.hash,expected:href,target:!!document.querySelector(target),reachable});}
    NV.guard=null;NV.router.go('/dashboard',true);const select=document.querySelector('[data-dash-regime]');select.value='MLC_WORK';select.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-open-regime]').click();await delay();const review={href:location.hash,selected:document.querySelector('[data-reg="MLC_WORK"]')?.getAttribute('aria-pressed'),clean:document.querySelector('[data-save]')?.disabled};
    const unchanged=JSON.stringify(NV.CT.config())===original;
    NV.guard=null;NV.router.go('/dashboard',true);
    const status=NV.CT._sandbox({role:'admin',now:'2026-04-01T12:00:00Z'},()=>{
      const cfg=NV.CT.data().config;cfg.profiles.STCW.para9.adopted=true;cfg.profiles.US.enabled=true;cfg.profiles.US.tanker.enabled=true;NV.store.data.vessel.type='Fixture tanker';const t=NV.CT.nowMin();NV.store.data.vessel.usWaters=[{start:NV.CT.minToIso(t-30),end:NV.CT.minToIso(t+30),active:true}];NV.views.dashboard();
      const read=()=>[...document.querySelectorAll('.dash-config-link')].map(a=>a.innerText.replace(/\\s+/g,' ').trim());const before=read();cfg.profiles.STCW.para9.adopted=false;cfg.profiles.US.enabled=false;NV.store.data.vessel.type='Fixture bulk carrier';NV.store.data.vessel.usWaters=[];NV.store.version++;
      const timer=window.setTimeout;try{window.setTimeout=fn=>{fn();return 1};document.dispatchEvent(new CustomEvent('nv:saved'));return {before,after:read()};}finally{window.setTimeout=timer;}
    });const manilaWhenDisabled=NV.CT._sandbox({role:'admin',config:P=>{P.STCW.enabled=false;P.MLC.enabled=true}},()=>{NV.views.rules({},{focus:'STCW',section:'manila'});return !!document.querySelector('[data-k="profiles.STCW.para9.adopted"]') && !NV.CT.config().profiles.STCW.enabled && document.querySelector('[data-save]').disabled});return {results,review,unchanged,status,manilaWhenDisabled};
  })()`;
  const result=await new Promise((resolve,reject)=>{ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id!==1)return;m.result?.exceptionDetails?reject(Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text)):resolve(m.result.result.value)};ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}))});
  for(const x of result.results){assert.equal(x.href,x.expected,x.label);assert.equal(x.target,true,x.label);assert.equal(x.reachable,true,x.label+' hit target');}
  assert.match(result.review.href,/admin\/rules\?focus=MLC_WORK/);assert.equal(result.review.selected,'true');assert.equal(result.review.clean,true);assert.equal(result.unchanged,true);assert.equal(result.manilaWhenDisabled,true);
  assert.match(result.status.before[0],/Flag setting enabled/);assert.match(result.status.after[0],/Not enabled/);assert.match(result.status.before[1],/Regulatory Validation Pending.*US tanker setting enabled/);assert.match(result.status.after[1],/Regulatory Validation Pending.*US tanker setting disabled/);assert.match(result.status.before[2],/Fixture tanker/);assert.match(result.status.after[2],/Fixture bulk carrier/);assert.match(result.status.before[3],/Inside recorded USA waters/);assert.match(result.status.after[3],/Not established/);
  console.log('All five dashboard navigation actions, unobstructed click targets and saved-status refresh passed');ws.close();
})().catch(e=>{console.error(e);process.exitCode=1});
