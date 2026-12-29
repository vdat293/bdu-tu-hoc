import { predict, predictBatch } from './solve.js';

chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

// Script anti-cheat chạy MAIN world trước mọi script của trang.
// Bật/tắt bằng công tắc trong popup; đăng ký lại khi browser khởi động.
const SCRIPTS = [{
    id: 'acbypass-main',
    matches: ['http://*/*', 'https://*/*'],
    js: ['acb-main.js'],
    runAt: 'document_start',
    world: 'MAIN'
}];

async function syncBadge() {
    const { enabled = true } = await chrome.storage.local.get('enabled');
    chrome.action.setBadgeText({ text: enabled ? 'ON' : 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: enabled ? '#28a745' : '#cc0000' });
}

async function syncScripts() {
    const { enabled = true } = await chrome.storage.local.get('enabled');
    for (const s of SCRIPTS) {
        try { await chrome.scripting.unregisterContentScripts({ ids: [s.id] }); } catch (e) { }
    }
    if (enabled) {
        try { await chrome.scripting.registerContentScripts(SCRIPTS); } catch (e) { }
    }
    await syncBadge();
}

chrome.runtime.onInstalled.addListener(syncScripts);
chrome.runtime.onStartup.addListener(syncScripts);

async function solve({ question, choices, provider, items }) {
  const settings = await chrome.storage.local.get(['bdu', 'deepseek', 'model']);
  const key = provider === 'public' && typeof publicSolverKey === 'string' ? publicSolverKey : settings[provider];
  if (!key) throw Error('Chưa lưu API key.');
  if (provider === 'deepseek') {
    return items ? { indices: await predictBatch(key, settings.model, items) }
      : { index: await predict(key, settings.model, question, choices) };
  }
  if (provider !== 'bdu' && provider !== 'public') throw Error('Nguồn không hợp lệ.');
  const response = await fetch('https://sv.bdu.io.vn/api/learning/review-extension/solve', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(50000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(items ? { items } : { question, choices })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.result) throw Error(result.message || 'BDU HTTP ' + response.status);
  return result.data;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!sender.tab || sender.id !== chrome.runtime.id || msg.type !== 'solve') return;
  solve(msg).then(reply, error => reply({ error: error.message }));
  return true;
});

// Popup yêu cầu đăng ký lại script sau khi đổi công tắc bypass.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.loai !== 'sync-scripts') return;
  syncScripts().then(() => reply({ ok: true }), error => reply({ ok: false, error: String(error) }));
  return true;
});
