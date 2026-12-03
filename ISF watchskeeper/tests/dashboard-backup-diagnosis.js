'use strict';
// Read-only aggregate diagnosis; does not write to browser storage or the backup.
const fs=require('node:fs');
global.window=global;global.addEventListener=()=>{};global.document={addEventListener:()=>{}};global.localStorage={getItem:()=>null,setItem:()=>{}};
for(const f of ['core','auth','store','compliance','ct/model','ct/engine','ct/workflow'])require('../js/'+f+'.js');
const file=process.argv[2];if(!file)throw Error('Supply an exported backup path');const b=JSON.parse(fs.readFileSync(file,'utf8'));NV.store.data=b.data||b;
const today=NV.CT.localDateOf(NV.CT.nowMin()),{y,m}=NV.D.parts(today),start=NV.D.monthStart(y,m);
const result={exported:b.exported||null,onboard:0,missingToday:0,unknownCurrent:0,qualityCrew:0,uncertainCrewDays:0,totalCrewDays:0,statuses:{},qualityCodes:{}};
for(const crew of NV.store.data.crew.filter(c=>NV.store.onboard(c,today))){result.onboard++;if(!NV.store.day(crew.id,today))result.missingToday++;const now=NV.CT.nowMin(),tl=NV.CT.timeline(crew,now-1,now+1,{now:now+2});if(NV.CT.stateAt(crew.id,now).state!=='WORKING'&&tl.st[1]===NV.CT.STATE.UNKNOWN)result.unknownCurrent++;const ev=NV.evaluate(crew,start,today);for(const r of Object.values(ev)){if(r.off)continue;result.totalCrewDays++;if(r.dq||r.regulatoryPending||r.unknown>0)result.uncertainCrewDays++}const a=NV.CT.currentStatus(crew);result.statuses[a.overall]=(result.statuses[a.overall]||0)+1;if(a.assessment.tl.dq.length||a.assessment.ruleSets.some(r=>r.applicable&&(r.st.status==='DATA_QUALITY'||r.st.dq?.length)))result.qualityCrew++;for(const d of [...a.assessment.tl.dq,...a.assessment.ruleSets.flatMap(r=>r.st?.dq||[])])result.qualityCodes[d.code]=(result.qualityCodes[d.code]||0)+1;}
console.log(JSON.stringify(result,null,2));
