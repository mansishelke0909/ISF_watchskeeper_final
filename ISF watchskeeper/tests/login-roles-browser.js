'use strict';
const assert=require('node:assert/strict');
(async()=>{
  const page=(await(await fetch(`http://127.0.0.1:${process.env.NAVIUM_CDP_PORT||9333}/json`)).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:8000/'));assert.ok(page,'Isolated localhost browser required');
  const ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
  const expression=`(()=>NV.CT._sandbox({role:'admin'},h=>{
    const auth=NV.auth, saved={session:auth.saveSession,prefs:NV.prefs.set};auth.saveSession=()=>{};NV.prefs.set=()=>{};
    const roles=['admin','master','dept_head','crew'];
    try {
      NV.store.data.users=roles.map(role=>auth.makeUser({username:'test-'+role,name:'Test '+role,role,crewId:role==='admin'?null:'c1',password:'TestPass123'}));
      const login=(name,tab)=>{auth.user=null;let ready=false;auth.showLogin(()=>{ready=true});document.querySelector('[data-role="'+tab+'"]').click();document.querySelector('#lgUser').value='test-'+name;document.querySelector('#lgPass').value='TestPass123';document.querySelector('.login-card').requestSubmit();return {ready,role:auth.user?.role||null,error:document.querySelector('[data-err] span')?.textContent||'',canApprove:NV.can('approve'),seesAll:NV.seesAll(),own:NV.canSee('c1'),other:NV.canSee('other')};};
      const wrong=login('master','admin'), admin=login('admin','admin'), master=login('master','crew'), officer=login('dept_head','crew'), crew=login('crew','crew');
      const request={id:'request',status:'PENDING',requestedBy:'someone-else'};NV.CT.data().manual.push(request);let unauthorized=false;try{NV.CT.decide('manual','request','APPROVED','')}catch(e){unauthorized=true}
      const ownSign=NV.store.signSeafarer('c1','2026-03');let locked=false;try{NV.store.setLocked('c1','2026-03',true)}catch(e){locked=true}const crewDenied=NV.routeGuard('/records','records',{})!==null;
      const officerUser=NV.store.data.users.find(u=>u.role==='dept_head');officerUser.approver=true;auth.user=officerUser;const routeAllowed=NV.routeGuard('/approvals','approvals',{})===null;const plannerAllowed=NV.routeGuard('/records','records',{})===null;NV.CT.decide('manual','request','APPROVED','');let repeat=false;try{NV.CT.decide('manual','request','REJECTED','')}catch(e){repeat=true}
      NV.CT.data().manual.push({id:'own',status:'PENDING',requestedBy:officerUser.username});let ownRefused=false;try{NV.CT.decide('manual','own','APPROVED','')}catch(e){ownRefused=true}
      return {wrong,admin,master,officer,crew,unauthorized,ownSign,locked,crewDenied,routeAllowed,plannerAllowed,repeat,ownRefused};
    } finally {auth.saveSession=saved.session;NV.prefs.set=saved.prefs;}
  }))()`;
  const result=await new Promise((resolve,reject)=>{ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id!==1)return;m.result?.exceptionDetails?reject(Error(m.result.exceptionDetails.exception?.description||m.result.exceptionDetails.text)):resolve(m.result.result.value)};ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))});
  assert.equal(result.wrong.ready,false);assert.match(result.wrong.error,/Crew member/);for(const role of ['admin','master','dept_head','crew']){const k=role==='dept_head'?'officer':role;assert.equal(result[k].ready,true);assert.equal(result[k].role,role)}
  assert.equal(result.master.canApprove,true);assert.equal(result.master.seesAll,true);assert.equal(result.officer.canApprove,false);assert.equal(result.officer.other,false);assert.equal(result.crew.other,false);for(const k of ['unauthorized','ownSign','locked','crewDenied','routeAllowed','plannerAllowed','repeat','ownRefused'])assert.equal(result[k],true,k);
  console.log('Administrator, Master, officer and crew login and authorization checks passed');ws.close();
})().catch(e=>{console.error(e);process.exitCode=1});
