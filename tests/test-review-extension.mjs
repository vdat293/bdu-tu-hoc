import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { extensionZip } from '../backend/src/modules/learning/review-extension/routes.js';

const Zip = createRequire(new URL('../backend/package.json', import.meta.url))('adm-zip');
const zip = new Zip(await extensionZip());
const manifest = JSON.parse(zip.readAsText('manifest.json'));
{
  const { window } = new JSDOM(zip.readAsText('popup.html'), { runScripts: 'outside-only' });
  const saved = [];
  window.chrome = {
    runtime: { getManifest: () => manifest, sendMessage: async () => ({ ok: true }) },
    storage: { local: {
      get: async () => ({ enabled: true, provider: 'bdu', bdu: 'bdu_' + 'a'.repeat(64) }),
      set: async value => saved.push({ ...value }),
      remove: async () => {}
    } },
    tabs: { query: async () => [] }
  };
  window.fetch = async () => ({ json: async () => manifest });
  try {
    window.eval(zip.readAsText('popup.js'));
    await setImmediate();
    const byId = id => window.document.getElementById(id);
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
