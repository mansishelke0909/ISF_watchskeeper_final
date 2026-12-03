'use strict';
const assert = require('node:assert/strict');
(async () => {
  const page = (await (await fetch(`http://127.0.0.1:${process.env.NAVIUM_CDP_PORT||9333}/json`)).json()).find(p => p.type === 'page' && p.url.startsWith('http://127.0.0.1:8000/'));
  assert.ok(page, 'Disposable localhost browser required');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const expression = `(()=>NV.CT._sandbox({role:'admin',now:'2026-04-01T00:00:00Z'},()=>{
    NV.views.dashboard();
    const before=JSON.stringify(NV.store.data);
    const dates=document.querySelectorAll('.dash-location-dates span').length;
    const hiddenMetrics=document.querySelectorAll('.dash-more .stat').length;
    return {graph:!!document.querySelector('.dash-trend'),rate:document.querySelector('[data-kpi=compliance]').innerText,dates,hiddenMetrics,unchanged:before===JSON.stringify(NV.store.data)};
  }))()`;
  const result = await new Promise((resolve, reject) => {
    ws.onmessage = ({data}) => { const msg=JSON.parse(data); if(msg.id!==1)return; msg.result?.exceptionDetails ? reject(Error(msg.result.exceptionDetails.text)) : resolve(msg.result.result.value); };
    ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));
  });
  assert.equal(result.graph,false);assert.match(result.rate,/N\/A/);assert.match(result.rate,/0 verified applicable/);assert.equal(result.dates,7);assert.equal(result.hiddenMetrics,9);assert.equal(result.unchanged,true);
  console.log('N/A for missing verified assessments, no graph and unchanged isolated records passed');
  ws.close();
})().catch(error => { console.error(error); process.exitCode=1; });
