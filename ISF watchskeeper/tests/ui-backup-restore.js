'use strict';
// Destructive for browser-local state: ONLY use the explicit disposable profile on 9444.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
assert.equal(process.env.NAVIUM_ISOLATED_TEST_PROFILE, 'YES', 'Disposable profile confirmation required');
(async()=>{
  const p=(await(await fetch('http://127.0.0.1:9444/json')).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:8000/'));
  assert.ok(p,'Disposable browser at port 9444 required');
  const w=new WebSocket(p.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{w.onopen=resolve;w.onerror=reject});
  let seq=0;const pending=new Map();w.onmessage=({data})=>{let x=JSON.parse(data);if(pending.has(x.id)){pending.get(x.id)(x);pending.delete(x.id)}};
  const call=(method,params={})=>new Promise(resolve=>{const id=++seq;pending.set(id,resolve);w.send(JSON.stringify({id,method,params}))});
  const run=async expression=>{const x=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.result?.exceptionDetails)throw Error(x.result.exceptionDetails.exception?.description||x.result.exceptionDetails.text);return x.result.result.value};
  const json=await run(`(()=>{if(!NV.isAdmin()||NV.store.data.vessel.offlineTestMarker!=='isolated-restart-marker')throw Error('Expected isolated profile marker and admin session');let out;NV.download=(n,d)=>out=d;NV.views.options();document.querySelector('[data-act=export]').click();if(!out)throw Error('No backup downloaded');return out})()`);
  const backup=JSON.parse(json), dir=fs.mkdtempSync(path.join(os.tmpdir(),'navium-ui-restore-')),file=path.join(dir,'isolated-backup.json');fs.writeFileSync(file,json,'utf8');assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),backup);
  await run(`(()=>{NV.store.data.vessel.offlineTestMarker='changed';NV.store.data.crew[0].name='ISOLATED CHANGE';NV.store.save();NV.views.options()})()`);
  const root=await call('DOM.getDocument',{}), node=await call('DOM.querySelector',{nodeId:root.result.root.nodeId,selector:'input[data-file]'});
  assert.ok(node.result.nodeId,'restore file input');await call('DOM.setFileInputFiles',{nodeId:node.result.nodeId,files:[file]});
  await run(`document.querySelector('input[data-file]').dispatchEvent(new Event('change',{bubbles:true}))`);
  await new Promise(r=>setTimeout(r,300));
  const confirmed=await run(`(()=>{const dialog=document.querySelector('#modal-root [role=dialog]');const button=[...(dialog?.querySelectorAll('button')||[])].find(x=>x.textContent.trim()==='Restore');if(!button)return false;button.click();return true})()`);
  assert.equal(confirmed,true,'restore confirmation shown');
  await new Promise(r=>setTimeout(r,350));
  const current=await run(`JSON.parse(localStorage.getItem('navium.watchkeeper.v1'))`);
  for(const k of ['vessel','crew','hours','attendance','users'])assert.deepEqual(current[k],backup.data[k],k+' restored field by field');
  console.log(JSON.stringify({backupFile:file,confirmation:true,matched:['vessel','crew','hours','attendance','users']}));w.close();
})().catch(e=>{console.error(e);process.exitCode=1});
