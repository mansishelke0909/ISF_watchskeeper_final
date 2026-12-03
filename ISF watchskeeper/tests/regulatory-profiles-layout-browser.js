'use strict';
const assert=require('node:assert/strict');
(async()=>{
  const port=process.env.NAVIUM_CDP_PORT||9335;
  const p=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:8000/'));assert.ok(p,'Isolated localhost browser required');
  const w=new WebSocket(p.webSocketDebuggerUrl);await new Promise((r,j)=>{w.onopen=r;w.onerror=j});
  await new Promise((resolve,reject)=>{w.onmessage=({data})=>{const m=JSON.parse(data);if(m.id===9)m.error?reject(Error(m.error.message)):resolve()};w.send(JSON.stringify({id:9,method:'Emulation.setDeviceMetricsOverride',params:{width:1500,height:1000,deviceScaleFactor:1,mobile:false}}))});
  const expression=`(()=>NV.CT._sandbox({role:'admin'},()=>{
    NV.views.rules({},{});const saved=JSON.stringify(NV.CT.config());const tiles=[...document.querySelectorAll('[data-reg]')].map(x=>x.dataset.reg);
    const review=key=>{document.querySelector('[data-reg="'+key+'"]').click();return document.querySelector('[data-profiles]').textContent};
    const ocimf=review('OCIMF'),opa=review('US');const unchanged=JSON.stringify(NV.CT.config())===saved;const modalButton=document.querySelector('[data-opa-confirm]');modalButton.click();const modal=document.querySelector('#modal-root').textContent;document.querySelector('#modal-root').innerHTML='';
    const us=document.querySelector('[data-k="profiles.US.enabled"]');us.checked=true;us.dispatchEvent(new Event('change',{bubbles:true}));const blocked=!document.querySelector('[data-k="profiles.US.enabled"]').checked && document.querySelector('[data-save]').disabled;
    review('MLC_WORK');const mlc=document.querySelector('[data-k="profiles.MLC.enabled"]');mlc.checked=true;mlc.dispatchEvent(new Event('change',{bubbles:true}));const working=document.querySelector('[data-seg="profiles.MLC.formulation"][data-val="WORK_MAX"]').classList.contains('on');const dirty=!document.querySelector('[data-save]').disabled;
    document.querySelector('[data-undo]').click();const reset=document.querySelector('[data-save]').disabled;review('US');return {tiles,ocimf,opa,modal,unchanged,blocked,working,dirty,reset};
  }))()`;
  const x=await new Promise((resolve,reject)=>{w.onmessage=({data})=>{const m=JSON.parse(data);if(m.id!==1)return;m.result?.exceptionDetails?reject(Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text)):resolve(m.result.result.value)};w.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))});
  assert.deepEqual(x.tiles,['STCW','MLC_REST','MLC_WORK','OCIMF','CUSTOM','US']);assert.match(x.ocimf,/Regulatory Validation Pending/);assert.match(x.opa,/Regulatory Validation Pending/);assert.match(x.opa,/15 h/);assert.match(x.opa,/36 h/);assert.match(x.modal,/No rule will be activated/);for(const key of ['unchanged','blocked','working','dirty','reset'])assert.equal(x[key],true,key);
  const screenshot=await new Promise((resolve,reject)=>{w.onmessage=({data})=>{const m=JSON.parse(data);if(m.id===2) m.error?reject(Error(m.error.message)):resolve(m.result)};w.send(JSON.stringify({id:2,method:'Page.captureScreenshot',params:{format:'png'}}))});
  const file=require('path').join(require('os').tmpdir(),'navium-profiles-check.png');require('fs').writeFileSync(file,Buffer.from(screenshot.data,'base64'));
  console.log('Six profile cards, pending safeguards, review-only selection, MLC draft and reset passed; screenshot: '+file);w.close();
})().catch(e=>{console.error(e);process.exitCode=1});
