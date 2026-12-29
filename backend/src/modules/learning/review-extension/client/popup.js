// Runs in Chrome's isolated world. The website handles its own session and data.
function openReview(origin, version) {
    if (location.origin !== origin) return false;
    document.querySelector('dialog[data-bdu-review]')?.remove();
    const dialog = document.createElement('dialog');
    dialog.dataset.bduReview = '';
    dialog.setAttribute('aria-label', 'Đối chiếu bài đã nộp');
    dialog.style.cssText = 'margin:auto;padding:0;border:0;border-radius:16px;width:min(540px,94vw);background:#11121b;color:white;box-shadow:0 12px 60px #0007';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Đóng ×';
    close.style.cssText = 'display:block;margin:6px 10px 0 auto;padding:6px 10px;background:transparent;border:none;color:white;cursor:pointer;font:14px system-ui';
    close.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    const frame = document.createElement('iframe');
    frame.title = 'BDU Trắc nghiệm';
    frame.src = origin + '/api/learning/review-extension/panel#' + version;
    frame.style.cssText = 'display:block;width:100%;height:min(640px,76vh);border:none';
    dialog.append(close, frame);
    document.body.append(dialog);
    dialog.showModal();
    return true;
}

const el = id => document.getElementById(id);
const origin = 'https://sv.bdu.io.vn';
const version = chrome.runtime.getManifest().version;
const status = text => { el('status').textContent = text; };
const fail = error => status(error.message);
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const settings = await chrome.storage.local.get(['provider', 'bdu', 'deepseek', 'model']);
  el('provider').value = settings.provider || 'bdu';
  el('model').value = settings.model || 'deepseek-chat';
  function refresh() {
    const provider = el('provider').value;
    el('key').value = '';
    el('key').placeholder = settings[provider] ? 'Đã lưu · nhập để thay khóa' : 'Nhập một lần';
    el('modelRow').hidden = provider === 'bdu';
    el('notice').textContent = provider === 'bdu'
      ? 'Gửi câu và lựa chọn tới BDU để tra kho chung. Câu mới có thể gửi tới AI và lưu trong kho dự đoán.'
      : 'Gửi câu và lựa chọn trực tiếp đến DeepSeek bằng khóa cá nhân. Không cần đăng nhập BDU.';
  }
  el('provider').onchange = refresh;
  refresh();
  const target = { tabId: tab.id };
  const run = async func => (await chrome.scripting.executeScript({ target, func }))[0].result;
  function show(state) {
    el('stop').hidden = !state?.running;
    el('start').hidden = !!state?.running;
    status(state?.message || 'Chỉ chọn đáp án trên tab này. Không tự nộp bài.');
  }
  el('review').onclick = async () => {
    if (!tab.url?.startsWith(origin + '/')) {
      await chrome.tabs.create({ url: origin + '/api/learning/review-extension/panel#' + version });
      return;
    }
    await chrome.scripting.executeScript({ target, func: openReview, args: [origin, version] });
    window.close();
  };
  el('clear').onclick = async () => {
    const provider = el('provider').value;
    await chrome.storage.local.remove(provider);
    delete settings[provider];
    refresh();
    status('Đã xóa khóa trên máy này.');
  };
  if (!/^https?:/.test(tab.url || '')) return status('Hãy mở một trang web có câu hỏi trắc nghiệm.');
  const read = () => globalThis.bduReader?.state;
  show(await run(read));
  el('start').disabled = false;
  el('start').onclick = async () => {
    const provider = el('provider').value;
    const key = el('key').value.trim() || settings[provider];
    if (!key || (provider === 'bdu' ? !/^bdu_[a-f0-9]{64}$/.test(key) : !/^sk-[!-~]+$/.test(key))) {
      return status('Kiểm tra khóa và nguồn đáp án.');
    }
    el('start').disabled = true;
    try {
      await chrome.storage.local.set({ provider, [provider]: key, model: el('model').value.trim() || 'deepseek-chat' });
      settings[provider] = key;
      refresh();
      await chrome.scripting.executeScript({ target, files: ['reader.js'] });
      const [result] = await chrome.scripting.executeScript({
        target, func: source => globalThis.bduReader.start(source), args: [provider]
      });
      show(result.result);
    } catch (error) { fail(error); }
    finally { el('start').disabled = false; }
  };
  el('stop').onclick = () => run(() => globalThis.bduReader.stop()).then(show).catch(fail);
  setInterval(() => {
    if (!el('stop').hidden) run(read).then(show).catch(fail);
  }, 1200);
}

init().catch(fail);
fetch(origin + '/api/learning/review-extension/version', { cache: 'no-store' })
  .then(res => res.json()).then(data => {
    el('update').hidden = !data.version || data.version === version;
  }).catch(() => {});
