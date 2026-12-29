import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { downloadPublicExtension, extensionZip, registerReviewExtension } from '../backend/src/modules/learning/review-extension/routes.js';

const Zip = createRequire(new URL('../backend/package.json', import.meta.url))('adm-zip');
const zip = new Zip(await extensionZip());
const manifest = JSON.parse(zip.readAsText('manifest.json'));
{
  const oldKey = process.env.INF1003_AI_ENCRYPTION_KEY;
  process.env.INF1003_AI_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  const res = {
    set() { return this; }, attachment(name) { this.filename = name; return this; }, type() { return this; },
    send(data) { return new Zip(data); }, vary() { return this; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; }
  };
  try {
    const edition = await downloadPublicExtension({}, res);
    assert.equal(res.filename, 'n-bypass-p.zip');
    const publicManifest = JSON.parse(edition.readAsText('manifest.json'));
    assert.equal(publicManifest.name, 'n-bypass-p');
    assert.equal(publicManifest.action.default_title, publicManifest.name);
    assert.equal(manifest.name, 'BDU Trắc nghiệm');
    assert.match(edition.readAsText('popup.html'), /<h1>n-bypass-p /);
    const keyOf = archive => archive.readAsText('worker.js').match(/bdu_public_[A-Za-z0-9+/=]+/)?.[0];
    const key = keyOf(edition);
    assert.ok(key);
    assert.notEqual(key, keyOf(await downloadPublicExtension({}, res)));
    assert.equal(keyOf(zip), undefined);
    let solve;
    registerReviewExtension({
      post(path, fn) { if (path.endsWith('/solve')) solve = fn; }, get() {}, delete() {}, put() {}
    }, () => {});
    // Invalid input reaches validation only for a genuine packaged key. No DB or AI calls.
    for (let i = 0; i < 55; i++) {
      await solve({ secure: true, get: () => 'Bearer ' + key, body: {} }, res);
      assert.equal(res.code, 400);
    }
    await solve({ secure: true, get: () => 'Bearer ' + key.slice(0, -8) }, res);
    assert.equal(res.code, 401);
    const { window } = new JSDOM(edition.readAsText('popup.html'), { runScripts: 'outside-only' });
    try {
      window.chrome = {
        runtime: { getManifest: () => JSON.parse(edition.readAsText('manifest.json')) },
        storage: { local: { get: async () => ({}) } }, tabs: { query: async () => [] }
      };
      window.fetch = async () => ({ json: async () => manifest });
      window.eval(edition.readAsText('popup.js'));
      await setImmediate();
      assert.equal(window.document.getElementById('home').hidden, false);
      assert.equal(window.document.getElementById('autoSolve').disabled, false);
    } finally { window.close(); }
  } finally {
    if (oldKey === undefined) delete process.env.INF1003_AI_ENCRYPTION_KEY;
    else process.env.INF1003_AI_ENCRYPTION_KEY = oldKey;
  }
}
{
  const { predictBatch } = await import('../backend/src/modules/learning/review-extension/client/solve.js');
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
{
  const { window } = new JSDOM('<div id="questionText"></div><div id="optionsContainer"></div>', {
    runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://sv.bdu.io.vn/learning/mo-phong'
  });
  const items = Array.from({ length: 12 }, (_, i) => ({ question: 'Test ' + i, choices: ['a', 'b'] }));
  const calls = [], clicked = [];
  let tick;
  window.setTimeout = fn => { tick = fn; };
  window.Element.prototype.getClientRects = () => [{}];
  window.chrome = { runtime: { sendMessage: async msg => {
    calls.push(msg.items?.length ?? msg.question);
    return msg.items ? { indices: msg.items.map(item => item.question === 'Test 1' ? null : 1) } : { index: 0 };
  } } };
  window.eval(zip.readAsText('reader.js'));
  try {
    for (let i = 0; i < items.length; i++) {
      window.document.querySelector('#questionText').textContent = items[i].question;
      const container = window.document.querySelector('#optionsContainer');
      container.dataset.questionBatch = JSON.stringify(items.slice(i, i + 10));
      container.innerHTML = '<button class="option-button">A. a</button><button class="option-button">B. b</button>';
      [...container.children].forEach((button, index) => { button.onclick = () => clicked.push(index); });
      if (!i) window.bduReader.start('bdu');
      else await tick();
      await setImmediate();
    }
    assert.deepEqual(calls, [10, 'Test 1', 2]);
    assert.deepEqual(clicked, [1,0,1,1,1,1,1,1,1,1,1,1]);
  } finally { window.close(); }
}
assert.ok(!manifest.content_scripts?.some(s => s.js.includes('reader.js')));
{
  const { window } = new JSDOM(zip.readAsText('popup.html'), { runScripts: 'outside-only' });
  const saved = [];
  let running = false;
  let starts = 0;
  window.bduReader = {
    get state() { return { running }; },
    start() { starts++; running = true; return this.state; },
    stop() { running = false; return this.state; }
  };
  window.chrome = {
    runtime: { getManifest: () => manifest, sendMessage: async () => ({ ok: true }) },
    storage: { local: {
      get: async () => ({ enabled: true, autoSolve: true, provider: 'bdu', bdu: 'bdu_' + 'a'.repeat(64) }),
      set: async value => saved.push({ ...value }),
      remove: async () => {}
    } },
    tabs: { query: async () => [{ id: 1, url: 'https://sv.bdu.io.vn/learning/mo-phong' }], reload: async () => {} },
    scripting: { executeScript: async ({ func, args }) => [{ result: func?.(...args) }] }
  };
  window.fetch = async () => ({ json: async () => manifest });
  try {
    window.eval(zip.readAsText('popup.js'));
    await setImmediate();
    const byId = id => window.document.getElementById(id);
    const auto = byId('autoSolve');
    assert.equal(auto.tagName, 'BUTTON');
    assert.equal(auto.textContent, 'Chạy Auto');
    assert.equal(starts, 0);
    auto.click();
    await setImmediate();
    assert.equal(starts, 1);
    assert.equal(auto.textContent, 'Dừng Auto');
    const reopened = new JSDOM(zip.readAsText('popup.html'), { runScripts: 'outside-only' }).window;
    try {
      reopened.chrome = window.chrome;
      reopened.fetch = window.fetch;
      reopened.bduReader = window.bduReader;
      reopened.eval(zip.readAsText('popup.js'));
      await setImmediate();
      assert.equal(reopened.document.getElementById('autoSolve').textContent, 'Dừng Auto');
      assert.equal(starts, 1);
    } finally { reopened.close(); }
    auto.click();
    await setImmediate();
    assert.equal(running, false);
    assert.equal(auto.textContent, 'Chạy Auto');
    byId('enabled').click();
    await setImmediate();
    assert.deepEqual(saved, [{ enabled: false }]);
    assert.equal(byId('enabled').checked, false);
    assert.equal(byId('autoSolve').disabled, true);
    await byId('clear').onclick();
    byId('chonBdu').click();
    assert.equal(byId('nhapKey').hidden, false);
    assert.match(byId('note').textContent, /Tạo khóa BDU/);
    assert.doesNotMatch(window.document.body.textContent, /Bài đã nộp|Lấy khóa BDU/i);
  } finally {
    window.close();
  }
}
assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage', 'tabs']);
assert.deepEqual(manifest.host_permissions, ['https://sv.bdu.io.vn/*', 'https://api.deepseek.com/*', 'http://*/*', 'https://*/*']);
assert.equal(zip.getEntries().length, 8);
assert.ok(zip.getEntries().some(entry => entry.entryName === 'acb-main.js'), 'anti-cheat script trong gói');
assert.doesNotMatch(zip.readAsText('popup.js'), /bdu_token|localStorage|sessionStorage|eval\(/);
const web = new URL('../backend/src/modules/learning/review-extension/web/', import.meta.url);
const read = file => readFileSync(new URL(file, web), 'utf8');
const id = '12345678-abcd-4321-bcde-123456789012';
for (const mode of ['buttons', 'radio', 'stop', 'changed']) {
  const markup = mode === 'radio'
    ? '<fieldset><legend>2+2?</legend><label><input type="radio" name="q">3</label><label><input type="radio" name="q">4</label></fieldset>'
    : '<p id="questionText">2+2?</p><div id="optionsContainer"><button class="option-button">A. 3</button><button class="option-button">B. 4</button></div>';
  const { window } = new JSDOM(markup, {
    url: 'https://quiz.example.org/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  window.Element.prototype.getClientRects = () => [{}];
  let request, resolve;
  window.chrome = { runtime: { sendMessage: msg => {
    request = msg;
    return new Promise(done => { resolve = done; });
  } } };
  let clicks = 0;
  window.document.querySelectorAll('button,input')[1].onclick = () => clicks++;
  window.eval(zip.readAsText('reader.js'));
  window.bduReader.start('bdu');
  assert.deepEqual(JSON.parse(JSON.stringify(request)), {
    type: 'solve', provider: 'bdu', question: '2+2?', choices: ['3', '4']
  });
  if (mode === 'stop') window.bduReader.stop();
  if (mode === 'changed') window.document.getElementById('questionText').textContent = '3+3?';
  resolve({ index: 1 });
  await setImmediate();
  assert.equal(clicks, ['stop','changed'].includes(mode) ? 0 : 1);
  window.bduReader.stop();
  window.close();
}
for (const ai of [false, true]) {
  const installed = ai ? manifest.version : '2.9.0';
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
