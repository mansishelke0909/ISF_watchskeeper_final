'use strict';
const assert=require('node:assert/strict');
global.window=global;global.addEventListener=()=>{};global.document={addEventListener:()=>{}};global.localStorage={getItem:()=>null,setItem:()=>{}};
for(const f of ['core','auth','store','compliance','ct/model','ct/engine','ct/workflow','ct/regtests'])require('../js/'+f+'.js');
NV.CT._sandbox({now:'2026-04-01T00:00:00Z'},h=>{
  const crew=h.crew(), date='2026-03-05',s=NV.store.defaultSchedule(crew);
  h.record(date,[]);assert.equal(NV.store.day(crew.id,date).s,s);
  NV.store.setDay(crew.id,date,s,'');assert.equal(NV.store.day(crew.id,date).s,s,'saving an existing record must not delete it merely because it matches the default');
  NV.store.setDay(crew.id,'2026-03-06',s,'');assert.equal(NV.store.day(crew.id,'2026-03-06'),null,'an absent default schedule is not silently recorded');
  assert.equal(NV.evaluate(crew,'2026-03-06','2026-03-06')['2026-03-06'].unknown,24,'the missing record stays unknown');
});
console.log('Hours record integrity checks passed');
