'use strict';
(async()=>{
  const port=process.env.NAVIUM_CDP_PORT||9333;
  const p=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:8000/'));
  if(!p)throw Error('Isolated localhost browser required');
  const ws=new WebSocket(p.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
  const expression=`(()=>{const r=NV.CT.runRegTests(),i=NV.CT.runIntTests();return {regulatory:{total:r.length,failed:r.filter(x=>!x.pass)},integration:{total:i.length,failed:i.filter(x=>!x.pass)}}})()`;
  const result=await new Promise((resolve,reject)=>{ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id!==1)return;m.result?.exceptionDetails?reject(Error(m.result.exceptionDetails.text)):resolve(m.result.result.value)};ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))});
  ws.close();console.log(JSON.stringify(result));if(result.regulatory.failed.length||result.integration.failed.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
