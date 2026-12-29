import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { downloadPublicExtension, extensionZip } from '../backend/src/modules/learning/review-extension/routes.js';

const Zip = createRequire(new URL('../backend/package.json', import.meta.url))('adm-zip');
const clientDir = new URL('../backend/src/modules/learning/review-extension/client/', import.meta.url);
const expectedFiles = readdirSync(clientDir, { withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => entry.name)
  .sort();

const zip = new Zip(await extensionZip());
assert.deepEqual(zip.getEntries().map(entry => entry.entryName).sort(), expectedFiles);
for (const file of expectedFiles) {
  assert.ok(zip.readFile(file).equals(readFileSync(new URL(file, clientDir))), `${file} phải giữ nguyên byte-for-byte`);
}

const manifest = JSON.parse(zip.readAsText('manifest.json'));
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.background?.service_worker, 'background.js');

{
  const res = {
    set() { return this; }, attachment(name) { this.filename = name; return this; }, type() { return this; },
    send(data) { return new Zip(data); }, vary() { return this; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; }
  };
  const edition = await downloadPublicExtension({}, res);
  assert.equal(res.filename, 'n-bypass-p.zip');
  assert.deepEqual(edition.getEntries().map(entry => entry.entryName).sort(), expectedFiles);
  for (const file of expectedFiles) {
    assert.ok(edition.readFile(file).equals(readFileSync(new URL(file, clientDir))), `public ${file} phải giữ nguyên byte-for-byte`);
  }
}

{
  const { predictBatch } = await import('../backend/src/modules/learning/review-extension/solve.js');
  const original = globalThis.fetch;
  const items = Array.from({ length: 10 }, (_, i) => ({ question: String(i), choices: ['a', 'b'] }));
  try {
    globalThis.fetch = async (_, options) => {
      assert.equal(JSON.parse(JSON.parse(options.body).messages[1].content).length, 10);
      return { ok: true, json: async () => ({ choices: [{ message: { content: '{"10":2,"1":1,"3":0,"5":9}' } }] }) };
    };
    assert.deepEqual(await predictBatch('test', 'test', items), [0,null,null,null,null,null,null,null,null,1]);
  } finally { globalThis.fetch = original; }
}

const web = new URL('../backend/src/modules/learning/review-extension/web/', import.meta.url);
const read = file => readFileSync(new URL(file, web), 'utf8');
const id = '12345678-abcd-4321-bcde-123456789012';
for (const ai of [false, true]) {
  const installed = ai ? manifest.version : '0.9.0';
  const { window } = new JSDOM(read('panel.html'), {
    url: 'https://sv.bdu.io.vn/api/learning/review-extension/panel#' + installed, runScripts: 'outside-only'
  });
  const find = selector => window.document.querySelector(selector);
  window.document.body.dataset.bduAttempt = id;
  window.sessionStorage.setItem('bdu_token', 'test-session');
  const requests = [];
  window.fetch = async (path, options) => {
    requests.push([path, options]);
    const data = path.endsWith('/config') ? { version: manifest.version, ai }
      : path.endsWith('/explain') ? 'Explanation'
        : [{ question: '<img>', status: 'Khác đáp án', answer: 'A', bankAnswer: 'B' }];
    return { ok: true, json: async () => ({ result: true, data }) };
  };
  window.eval(read('panel.js'));
  await setImmediate();
  assert.equal(requests[0][0], '/api/learning/review-extension/config');
  assert.equal(requests[0][1].cache, 'no-store');
  assert.equal(find('#update').hidden, ai);
  assert.equal(find('#attemptId').value, id);
  find('#compare').click();
  await setImmediate();
  assert.deepEqual(JSON.parse(requests[1][1].body), { id });
  assert.equal(find('article img'), null);
  assert.match(find('.bank').textContent, /B$/);
  assert.equal(Boolean(find('article button')), ai);
  if (ai) {
    find('article button').click();
    await setImmediate();
    assert.equal(find('.explain').textContent, 'Explanation');
  }
  window.close();
}
