import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import {
  bankRow,
  downloadPublicExtension,
  extensionZip,
  questionFingerprint,
  registerReviewExtension
} from '../backend/src/modules/learning/review-extension/routes.js';

const Zip = createRequire(new URL('../backend/package.json', import.meta.url))('adm-zip');
const clientDir = new URL('../backend/src/modules/learning/review-extension/client/', import.meta.url);
const expectedFiles = readdirSync(clientDir, { withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => entry.name)
  .sort();

// 1. Kiểm tra đóng gói mặc định và cấu hình theo từng MSSV
const studentKey = 'bdu_' + 'a'.repeat(64);
const zip = new Zip(await extensionZip({ apiKey: studentKey, model: 'deepseek-reasoner' }));
assert.deepEqual(zip.getEntries().map(entry => entry.entryName).sort(), expectedFiles);
for (const file of expectedFiles) {
  if (file === 'config.json') continue;
  assert.ok(zip.readFile(file).equals(readFileSync(new URL(file, clientDir))), `${file} phải giữ nguyên nội dung`);
}
const studentConfig = JSON.parse(zip.readAsText('config.json'));
assert.deepEqual(studentConfig, {
  apiOrigin: 'https://sv.bdu.io.vn',
  apiKey: studentKey,
  model: 'deepseek-reasoner'
});
const manifest = JSON.parse(zip.readAsText('manifest.json'));
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.background?.service_worker, 'background.js');
assert.ok(!manifest.permissions.includes('downloads'), 'không cấp quyền downloads cho extension');
assert.doesNotMatch(zip.readAsText('popup.html'), /id="taiLog"|id="exportBank"/);
assert.doesNotMatch(zip.readAsText('popup.js'), /taiLog|exportBank|tai-log/);
assert.doesNotMatch(zip.readAsText('background.js'), /chrome\.downloads|tai-log|lay-log/);

// 2. Kiểm tra bản công khai /nor/jqk123: có khóa unlimited bdu_public_ riêng biệt, không bị giới hạn quota/rate-limit
{
  const oldKey = process.env.INF1003_AI_ENCRYPTION_KEY;
  process.env.INF1003_AI_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  const res = {
    set() { return this; }, attachment(name) { this.filename = name; return this; }, type() { return this; },
    send(data) { return new Zip(data); }, vary() { return this; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }
  };
  try {
    const edition1 = await downloadPublicExtension({}, res);
    assert.equal(res.filename, 'n-bypass-p.zip');
    const cfg1 = JSON.parse(edition1.readAsText('config.json'));
    assert.match(cfg1.apiKey, /^bdu_public_[A-Za-z0-9+/=]+$/);
    assert.equal(cfg1.apiOrigin, 'https://sv.bdu.io.vn');
    assert.equal(cfg1.model, 'deepseek-chat');
    assert.doesNotMatch(edition1.readAsText('config.json'), /sk-/);

    const edition2 = await downloadPublicExtension({}, res);
    const cfg2 = JSON.parse(edition2.readAsText('config.json'));
    assert.notEqual(cfg1.apiKey, cfg2.apiKey);

    const handlers = {};
    registerReviewExtension({
      post(path, fn) { handlers['POST ' + path] = fn; },
      get(path, fn) { handlers['GET ' + path] = fn; },
      delete(path, fn) { handlers['DELETE ' + path] = fn; },
      put(path, fn) { handlers['PUT ' + path] = fn; }
    }, () => {});
    const chatHandler = handlers['POST /learning/review-extension/chat'];
    const bankSyncHandler = handlers['POST /learning/review-extension/bank/sync'];
    assert.ok(chatHandler && bankSyncHandler);

    // Khóa công khai không bị rate-limit/quota (với input sai phải về 400 chứ không 401/429).
    for (let i = 0; i < 55; i++) {
      res.code = 200;
      await chatHandler({ secure: true, get: () => 'Bearer ' + cfg1.apiKey, body: {} }, res);
      assert.equal(res.code, 400);
    }
    res.code = 200;
    await chatHandler({ secure: true, get: () => 'Bearer ' + cfg1.apiKey.slice(0, -8), body: {} }, res);
    assert.equal(res.code, 401);

    res.code = 200;
    await bankSyncHandler({ secure: true, get: () => 'Bearer ' + cfg1.apiKey, body: { items: [] } }, res);
    assert.equal(res.code, 400);
    res.code = 200;
    await bankSyncHandler({ secure: true, get: () => 'Bearer bad', body: { items: [] } }, res);
    assert.equal(res.code, 401);
  } finally {
    if (oldKey === undefined) delete process.env.INF1003_AI_ENCRYPTION_KEY;
    else process.env.INF1003_AI_ENCRYPTION_KEY = oldKey;
  }
}

// 3. Kiểm tra luồng background.js: mặc định dùng khóa BDU qua proxy + đồng bộ DB chung; đổi sang khóa cá nhân gọi thẳng DeepSeek
{
  const store = { enabled: true, autoSolve: true };
  let messageListener;
  const fetchCalls = [];
  const context = {
    console, setTimeout, clearTimeout, AbortController, URL, Promise, Map, Set, Array, Object, JSON, Error, RegExp, String, Number, Date, encodeURIComponent,
    fetch: async (url, opts = {}) => {
      const target = String(url);
      if (target === 'chrome-extension://test/config.json') {
        return { ok: true, json: async () => studentConfig };
      }
      fetchCalls.push({ url: target, headers: opts.headers, body: opts.body ? JSON.parse(opts.body) : null });
      if (target.endsWith('/bank/sync')) {
        const items = JSON.parse(opts.body).items;
        return { ok: true, json: async () => ({ result: true, data: { answers: items.map(it => it.question === 'Cached Q' ? 'B2' : null) } }) };
      }
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: '["B"]' }, finish_reason: 'stop' }] })
      };
    },
    chrome: {
      runtime: {
        getURL: p => 'chrome-extension://test/' + p,
        onInstalled: { addListener() {} },
        onStartup: { addListener() {} },
        onMessage: { addListener(fn) { messageListener = fn; } }
      },
      action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
      scripting: { unregisterContentScripts: async () => {}, registerContentScripts: async () => {} },
      downloads: { download: async () => {} },
      storage: {
        local: {
          get: async keys => {
            if (keys == null) return { ...store };
            const list = Array.isArray(keys) ? keys : [keys];
            const out = {};
            for (const k of list) if (k in store) out[k] = store[k];
            return out;
          },
          set: async obj => { Object.assign(store, obj); }
        }
      }
    }
  };
  vm.runInNewContext(zip.readAsText('background.js'), context);
  const send = msg => new Promise(resolve => messageListener(msg, {}, resolve));

  // Lưu đề -> kéo đáp án từ DB chung về cho Cached Q
  const q1 = { id: 'q1', cauHoi: 'Cached Q', dapAn: ['A1', 'B2'], image: '' };
  const q2 = { id: 'q2', cauHoi: 'Fresh Q', dapAn: ['X', 'Y'], image: '' };
  const archived = await send({ loai: 'luu-de', cauHoi: [q1, q2] });
  assert.equal(archived.ok, true);
  assert.deepEqual(archived.answers, ['B2', null]);
  assert.equal(store['quiz:v1:q1'].answer, 'B2');
  assert.equal(fetchCalls[0].url, 'https://sv.bdu.io.vn/api/learning/review-extension/bank/sync');
  assert.equal(fetchCalls[0].headers.Authorization, 'Bearer ' + studentKey);

  // Giải câu chưa có trong kho -> mặc định gọi qua proxy BDU với khóa MSSV
  const solved = await send({ loai: 'hoi-llm-batch', cauHoi: [q2] });
  assert.equal(solved.ok, true);
  assert.deepEqual(solved.traLoi, ['B']);
  const chatCall = fetchCalls.find(c => c.url.endsWith('/chat'));
  assert.ok(chatCall, 'phải gọi qua proxy /chat khi dùng khóa bdu_');
  assert.equal(chatCall.headers.Authorization, 'Bearer ' + studentKey);
  assert.equal(chatCall.body.model, 'deepseek-reasoner');
  await setImmediate();
  const pushSync = fetchCalls.filter(c => c.url.endsWith('/bank/sync')).at(-1);
  assert.equal(pushSync.body.items[0].answer, 'Y');

  // Người dùng tự đổi sang khóa cá nhân sk-... -> gọi thẳng api.deepseek.com nhưng vẫn đồng bộ DB chung bằng khóa mặc định
  store.apiKey = 'sk-personal-key-123';
  const q3 = { id: 'q3', cauHoi: 'Personal Q', dapAn: ['P1', 'P2'], image: '' };
  await send({ loai: 'luu-de', cauHoi: [q3] });
  const solvedPersonal = await send({ loai: 'hoi-llm-batch', cauHoi: [q3] });
  assert.equal(solvedPersonal.ok, true);
  assert.deepEqual(solvedPersonal.traLoi, ['B']);
  const directCall = fetchCalls.find(c => c.url === 'https://api.deepseek.com/chat/completions');
  assert.ok(directCall, 'phải gọi thẳng DeepSeek khi người dùng tự cấu hình khóa sk-');
  assert.equal(directCall.headers.Authorization, 'Bearer sk-personal-key-123');
}

// 3b. Kiểm tra popup.js: mở Cấu hình AI hiển thị sẵn khóa từ config.json và cho phép người dùng đổi khóa cá nhân
{
  const popupStore = { enabled: true, autoSolve: true };
  const { window } = new JSDOM(zip.readAsText('popup.html'), { runScripts: 'outside-only' });
  try {
    window.fetch = async url => {
      if (String(url) === 'chrome-extension://test/config.json') {
        return { ok: true, json: async () => studentConfig };
      }
      throw new Error('Unexpected fetch: ' + url);
    };
    window.chrome = {
      runtime: {
        getURL: p => 'chrome-extension://test/' + p,
        lastError: null
      },
      tabs: { query: async () => [] },
      storage: {
        local: {
          get: async keys => {
            const list = Array.isArray(keys) ? keys : [keys];
            const out = {};
            for (const k of list) if (k in popupStore) out[k] = popupStore[k];
            return out;
          },
          set: async obj => { Object.assign(popupStore, obj); }
        }
      }
    };
    window.eval(zip.readAsText('popup.js'));
    await setImmediate();
    window.document.getElementById('config').click();
    await setImmediate();
    assert.equal(window.document.getElementById('apiKey').value, studentKey);
    assert.equal(window.document.getElementById('model').value, 'deepseek-reasoner');
    window.document.getElementById('apiKey').value = 'sk-user-override';
    window.document.getElementById('model').value = 'deepseek-chat';
    window.document.getElementById('settings').dispatchEvent(new window.Event('submit', { cancelable: true }));
    await setImmediate();
    assert.equal(popupStore.apiKey, 'sk-user-override');
    assert.equal(popupStore.model, 'deepseek-chat');
  } finally {
    window.close();
  }
}

// 4. Kiểm tra fingerprint thống nhất giữa extension và đối chiếu bài thi
assert.equal(
  questionFingerprint('  Câu   Hỏi? ', ['B', 'A'], ''),
  bankRow({ text: 'câu hỏi?', options: { 0: 'A', 1: 'B' }, correctAnswer: 0 }).fingerprint
);

// 5. Kiểm tra predictBatch ở backend/solve.js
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

// 6. Kiểm tra web/panel.html + panel.js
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
