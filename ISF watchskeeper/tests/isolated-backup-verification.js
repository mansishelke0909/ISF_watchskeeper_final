'use strict';
// This intentionally replaces data. Run ONLY in a disposable browser profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
assert.equal(process.env.NAVIUM_ISOLATED_TEST_PROFILE, 'YES', 'Explicit isolated-profile confirmation required');
(async () => {
  const pages = await (await fetch('http://127.0.0.1:9333/json')).json();
  const p = pages.find((x) => x.type === 'page' && x.url.startsWith('http://127.0.0.1:8000/'));
  assert.ok(p, 'Disposable test browser missing');
  const w = new WebSocket(p.webSocketDebuggerUrl); await new Promise((resolve, reject) => { w.onopen = resolve; w.onerror = reject; });
  let seq = 0; const pending = new Map();
  w.onmessage = ({data}) => { const m = JSON.parse(data); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const run = (expression) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, (m) => m.result?.exceptionDetails ? reject(Error(m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text)) : resolve(m.result.result.value)); w.send(JSON.stringify({id, method:'Runtime.evaluate',params:{expression,returnByValue:true}})); });
  const backup = await run(`(() => { if (!NV.isAdmin()) throw Error('Administrator required'); NV.store.data.vessel.testBackupMarker = 'isolated-restore-test'; NV.store.save(); return NV.store.exportJSON(); })()`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'navium-isolated-backup-'));
  const file = path.join(dir, 'backup.json'); fs.writeFileSync(file, backup, 'utf8');
  const reloaded = fs.readFileSync(file, 'utf8'); assert.equal(reloaded, backup);
  const expected = JSON.parse(reloaded); assert.equal(expected.app, 'navium-watchkeeper'); assert.ok(!Number.isNaN(Date.parse(expected.exported)));
  const result = await run(`(() => { const payload = ${JSON.stringify(reloaded)}; NV.store.data.vessel.testBackupMarker='deliberately-changed'; NV.store.data.crew[0].name='isolated change'; NV.store.save(); NV.store.importJSON(payload); return { memory:JSON.stringify(NV.store.data), persisted:localStorage.getItem('navium.watchkeeper.v1') }; })()`);
  assert.deepEqual(JSON.parse(result.memory), expected.data, 'all restored fields must match the saved backup');
  assert.deepEqual(JSON.parse(result.persisted), expected.data, 'all restored fields must match persisted browser storage immediately after restore');
  console.log(JSON.stringify({ file, exported: expected.exported, fieldByField: true, persisted: true })); w.close();
})().catch((e) => { console.error(e); process.exitCode = 1; });
