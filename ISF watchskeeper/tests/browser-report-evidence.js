'use strict';
// Run only against a disposable Chrome profile and localhost test server.
// Saves generated files under the OS temporary directory, never in production storage.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const pages = await (await fetch('http://127.0.0.1:9333/json')).json();
  const page = pages.find((x) => x.type === 'page' && x.url.startsWith('http://127.0.0.1:8000/'));
  assert.ok(page, 'Start disposable Chrome on port 9333 at http://127.0.0.1:8000/');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let seq = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const call = (method, params = {}) => new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => { const x = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (x.result?.exceptionDetails) throw Error(x.result.exceptionDetails.exception?.description || x.result.exceptionDetails.text); return x.result.result.value; };
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'navium-report-evidence-'));
  await evaluate(`(() => { if (!NV.auth.user) { document.querySelector('[data-role="admin"]').click(); document.querySelector('#lgUser').value='admin'; document.querySelector('#lgPass').value='Admin@123'; document.querySelector('.login-card').requestSubmit(); } if (!NV.isAdmin()) throw Error('isolated admin login failed'); NV.views.reports(); if(!document.querySelector('[data-checkall]').checked) document.querySelector('[data-checkall]').click(); document.querySelector('[data-checkall]').click(); const ids=[...document.querySelectorAll('[data-cid]')].slice(0,2).map(x=>x.dataset.cid); ids.forEach(id=>document.querySelector('[data-cid="'+id+'"]').click()); window.__capture=null; NV.download=(name, data)=>{window.__capture={name,data}}; })()`);
  const results = [];
  for (const type of ['hours', 'nc', 'ncsum', 'listing', 'rank', 'blank', 'ot', 'otsum', 'att']) {
    const generated = await evaluate(`(() => { document.querySelector('[data-type="${type}"]').click(); document.querySelector('[data-gen]').click(); let pages=document.querySelectorAll('.rv-pages .page').length; window.__capture=null; document.querySelector('[data-rv="csv"]')?.click(); document.body.classList.add('printing'); return {pages, csv: window.__capture}; })()`);
    assert.ok(generated.pages, `${type}: no report pages`);
    assert.ok(generated.csv?.data, `${type}: no CSV`);
    const pdf = await call('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
    assert.ok(pdf.result?.data, `${type}: no PDF`);
    const pdfPath = path.join(out, `${type}.pdf`), csvPath = path.join(out, `${type}.csv`);
    const bytes = Buffer.from(pdf.result.data, 'base64');
    fs.writeFileSync(pdfPath, bytes); fs.writeFileSync(csvPath, generated.csv.data, 'utf8');
    assert.deepEqual(fs.readFileSync(pdfPath), bytes, `${type}: PDF changed after reopening`);
    assert.equal(fs.readFileSync(csvPath, 'utf8'), generated.csv.data, `${type}: CSV changed after reopening`);
    assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    results.push({ type, designedPages: generated.pages, csvLines: generated.csv.data.split('\n').length, pdfBytes: bytes.length });
    await evaluate(`document.body.classList.remove('printing');document.querySelector('[data-rv="close"]').click()`);
  }
  console.log(JSON.stringify({ outputDirectory: out, results }, null, 2));
  socket.close();
})().catch((e) => { console.error(e); process.exitCode = 1; });
