import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { extensionZip } from '../backend/src/modules/learning/review-extension/routes.js';

const Zip = createRequire(new URL('../backend/package.json', import.meta.url))('adm-zip');
const zip = new Zip(await extensionZip());
const manifest = JSON.parse(zip.readAsText('manifest.json'));
assert.deepEqual(manifest.permissions, ['activeTab', 'scripting']);
assert.equal(manifest.host_permissions, undefined);
assert.equal(zip.getEntries().length, 4);
assert.doesNotMatch(zip.readAsText('popup.js'), /bdu_token|localStorage|sessionStorage|eval\(/);
const web = new URL('../backend/src/modules/learning/review-extension/web/', import.meta.url);
const read = file => readFileSync(new URL(file, web), 'utf8');
const id = '12345678-abcd-4321-bcde-123456789012';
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
