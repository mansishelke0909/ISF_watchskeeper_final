'use strict';
const assert=require('node:assert/strict');
(async()=>{
  const password=require('fs').readFileSync('README.md','utf8').match(/Officer@[A-Za-z0-9]+/)?.[0];assert.ok(password,'Demo password reference not found');
  const p=(await(await fetch('http://127.0.0.1:9335/json')).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:8000/'));assert.ok(p,'Disposable browser required');
  const w=new WebSocket(p.webSocketDebuggerUrl);await new Promise((r,j)=>{w.onopen=r;w.onerror=j});let id=0;const callbacks=new Map();
  w.onmessage=({data})=>{const m=JSON.parse(data),c=callbacks.get(m.id);if(c){callbacks.delete(m.id);m.error?c.reject(Error(m.error.message)):c.resolve(m.result)}};
  const call=(method,params={})=>new Promise((resolve,reject)=>{const i=++id;callbacks.set(i,{resolve,reject});w.send(JSON.stringify({id:i,method,params}))});
  await call('Page.reload',{ignoreCache:true});
  for(let i=0;i<50;i++){const r=await call('Runtime.evaluate',{expression:'typeof NV !== "undefined" && !!NV.auth && !!document.querySelector(".login-card")',returnByValue:true});if(r.result.value)break;await new Promise(r=>setTimeout(r,100));}
  const expression=`(()=>{document.querySelector('[data-role="crew"]').click();document.querySelector('#lgUser').value='master';document.querySelector('#lgPass').value=${JSON.stringify(password)};document.querySelector('.login-card').requestSubmit();return {role:NV.auth.user?.role,all:NV.seesAll(),approve:NV.can('approve'),heading:document.querySelector('#pageTitle').textContent,loginVisible:!!document.querySelector('.login-card'),error:document.querySelector('[data-err] span')?.textContent||''}})()`;
  const r=await call('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);const x=r.result.value;
  assert.equal(x.role,'master');assert.equal(x.all,true);assert.equal(x.approve,true);assert.equal(x.loginVisible,false);assert.match(x.heading,/Dashboard/);
  console.log('Disposable browser: Master signed in through Crew member and reached the dashboard');w.close();
})().catch(e=>{console.error(e);process.exitCode=1});
