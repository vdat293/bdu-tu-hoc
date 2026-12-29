import { predict } from './solve.js';

chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

async function solve({ question, choices, provider }) {
  const settings = await chrome.storage.local.get(['bdu', 'deepseek', 'model']);
  const key = settings[provider];
  if (!key) throw Error('Chưa lưu API key.');
  if (provider === 'deepseek') {
    return predict(key, settings.model, question, choices);
  }
  if (provider !== 'bdu') throw Error('Nguồn không hợp lệ.');
  const response = await fetch('https://sv.bdu.io.vn/api/learning/review-extension/solve', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(50000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, choices })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.result) throw Error(result.message || 'BDU HTTP ' + response.status);
  return result.data.index;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!sender.tab || sender.id !== chrome.runtime.id || msg.type !== 'solve') return;
  solve(msg).then(index => reply({ index }), error => reply({ error: error.message }));
  return true;
});
