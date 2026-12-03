'use strict';
const assert=require('node:assert/strict');
global.window=global;global.addEventListener=()=>{};global.document={addEventListener:()=>{}};global.localStorage={getItem:()=>null,setItem:()=>{}};
for(const f of ['core','auth','store','compliance','ct/model','ct/engine','ct/workflow','ct/regtests','views/dashboard'])require('../js/'+f+'.js');
NV.CT._sandbox({now:'2026-04-01T00:00:00Z'},h=>{
  const crew=h.crew(),date='2026-03-22';
  for(const d of NV.D.range('2026-02-10',date))h.record(d,[['08:00','16:00']]);
  let day=NV.evaluate(crew,date,date)[date];assert.equal(day.dq,false);
  assert.equal(NV.dashboardDayStatus(crew,date,day),'PENDING','unsigned records cannot establish verified compliance');
  const sign=()=>{for(const ym of ['2026-03']){const hash=NV.store.recordHash(crew.id,ym);NV.store.data.signatures[crew.id]??={};NV.store.data.signatures[crew.id][ym]={master:{recordHash:hash},seafarer:{recordHash:hash}};}};
  sign();assert.equal(NV.dashboardDayStatus(crew,date,day),'COMPLIANT','signed matching complete records are included');
  h.record(date,[['00:00','16:00']]);day=NV.evaluate(crew,date,date)[date];assert.ok(day.ncs.length,'independent 16-hour work fixture is non-compliant');
  assert.equal(NV.dashboardDayStatus(crew,date,day),'PENDING','changed records invalidate signature evidence');
  sign();assert.equal(NV.dashboardDayStatus(crew,date,day),'NON_COMPLIANT');
  assert.equal(NV.dashboardDayStatus(crew,date,{...day,regulatoryPending:true}),'PENDING','pending validation cannot become compliant or a verified rate');
  const old=NV.CT.sessions;try{NV.CT.sessions=()=>[{start:NV.CT.dayStart(date),end:NV.CT.dayStart(date)+60}];assert.equal(NV.dashboardDayStatus(crew,date,day),'PENDING','terminal sessions are not verified actual work by signatures over hours alone');}finally{NV.CT.sessions=old}
  crew.watchkeeper=false;assert.equal(NV.dashboardDayStatus(crew,date,{...day,ncs:[]}),'NOT_APPLICABLE');
  NV.CT.config().profiles.STCW.enabled=false;assert.equal(NV.dashboardDayStatus(crew,date,{...day,ncs:[]}),'PENDING','no active rules is not an assessment');
});
console.log('Verified dashboard assessment checks passed');
