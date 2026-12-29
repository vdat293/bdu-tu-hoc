// Runs in Chrome's isolated world. The website handles its own session and data.
// Giao diện theo project cũ: hai công tắc (bypass + auto) và mục cấu hình riêng.

const byId = id => document.getElementById(id);
const home = byId('home');
const form = byId('settings');
const configBtn = byId('config');
const enabled = byId('enabled');
const confirmOff = byId('confirmOff');
const auto = byId('autoSolve');
const provider = byId('provider');
const apiKey = byId('apiKey');
const model = byId('model');
const save = byId('save');
const back = byId('back');
const statusEl = byId('status');
const ORIGIN = 'https://sv.bdu.io.vn';
const VERSION = chrome.runtime.getManifest().version;
let settings = {};
let trangThaiTab = null;

const KEY_HOP_LE = key => provider.value === 'bdu'
    ? /^bdu_[a-f0-9]{64}$/.test(key)
    : /^sk-[!-~]+$/.test(key);

function report(message = '', state = 'idle') {
    statusEl.dataset.state = state;
    statusEl.textContent = message;
    statusEl.title = message;
}

// ---- Trạng thái tự chọn trên tab ----
function renderStatus() {
    if (!enabled.checked) return report('Tiện ích tắt · Bypass anti-cheat đang OFF');
    if (!auto.checked) return report('Auto tắt · Bypass anti-cheat đang ON');
    if (trangThaiTab?.error) return report(trangThaiTab.error, 'error');
    if (!trangThaiTab) return report('Auto bật · Chưa kết nối tab', 'pending');
    if (trangThaiTab.running) return report(trangThaiTab.message || 'Đang chạy…', trangThaiTab.message?.includes('Đã chọn') ? 'success' : 'pending');
    report(trangThaiTab.message || 'Auto bật · Chưa chạy trên tab này', 'idle');
}

async function run(func, ...args) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/i.test(tab.url || '')) return null;
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args });
    return injection?.result;
}

async function pollStatus() {
    if (!enabled.checked || !auto.checked) return;
    trangThaiTab = await run(() => globalThis.bduReader?.state || null).catch(() => null);
    renderStatus();
}

async function batAuto() {
    const key = settings[provider.value];
    if (!KEY_HOP_LE(key || '')) {
        auto.checked = false;
        report('Chưa có API key hợp lệ · Mở cấu hình để nhập', 'error');
        return;
    }
    try {
        await chrome.scripting.executeScript({ target: { tabId: (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id }, files: ['reader.js'] });
        trangThaiTab = await run(source => globalThis.bduReader.start(source), provider.value);
    } catch (error) {
        trangThaiTab = { error: 'Không chạy được trên tab này.' };
    }
    renderStatus();
}

async function tatAuto() {
    trangThaiTab = await run(() => globalThis.bduReader?.stop?.()) ?? { message: 'Đã dừng.' };
    renderStatus();
}

// ---- Công tắc ----
function updateControls(busy = false) {
    enabled.disabled = configBtn.disabled = busy;
    auto.disabled = busy || !enabled.checked;
    byId('autoHint').textContent = enabled.checked ? 'Chọn đáp án bằng AI' : 'Tạm dừng khi tiện ích tắt';
    renderStatus();
}

async function saveSwitch(toggle) {
    report('Đang lưu…');
    updateControls(true);
    let saved = false;
    try {
        await chrome.storage.local.set({ [toggle.id]: toggle.checked });
        saved = true;
        if (toggle === enabled) {
            const result = await chrome.runtime.sendMessage({ loai: 'sync-scripts' });
            if (!result?.ok) throw new Error();
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tab?.id != null && /^https?:/i.test(tab.url || '')) await chrome.tabs.reload(tab.id);
        } else if (toggle.checked) {
            await batAuto();
        } else {
            await tatAuto();
        }
    } catch {
        if (!saved) toggle.checked = !toggle.checked;
        report(saved ? 'Đã lưu nhưng chưa áp dụng được. Kiểm tra lại tiện ích và tab.' : 'Không lưu được thay đổi. Vui lòng thử lại.', 'error');
    } finally {
        updateControls();
    }
}

// ---- Mục cấu hình riêng ----
function updateNote() {
    byId('note').textContent = provider.value === 'bdu'
        ? 'Gửi câu và lựa chọn tới BDU để tra kho chung. Cần khóa bdu_… tạo từ mục “Bài đã nộp · Lấy khóa BDU”.'
        : 'Gửi câu và lựa chọn trực tiếp đến DeepSeek bằng khóa sk-… cá nhân. Không cần đăng nhập BDU.';
    byId('modelRow').hidden = byId('model').hidden = provider.value !== 'deepseek';
}

async function openSettings() {
    report();
    updateControls(true);
    try {
        provider.value = settings.provider || 'bdu';
        model.value = settings.model || 'deepseek-chat';
        apiKey.value = '';
        apiKey.placeholder = settings[provider.value] ? 'Đã lưu · nhập để thay khóa' : 'Nhập một lần';
        updateNote();
        home.hidden = true;
        form.hidden = false;
        back.focus();
    } finally {
        updateControls();
    }
}

function closeSettings() {
    form.hidden = true;
    apiKey.value = '';
    home.hidden = false;
    report();
    configBtn.focus();
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (save.disabled) return;
    const key = apiKey.value.trim() || settings[provider.value];
    if (!KEY_HOP_LE(key || '')) return report('Khóa không đúng định dạng cho nguồn đã chọn.', 'error');
    save.disabled = back.disabled = true;
    try {
        settings = { ...settings, provider: provider.value, model: model.value.trim() || 'deepseek-chat', [provider.value]: key };
        await chrome.storage.local.set({
            provider: settings.provider,
            model: settings.model,
            [provider.value]: key
        });
        closeSettings();
        report('Đã lưu cấu hình API.', 'success');
    } catch {
        report('Không lưu được cấu hình. Vui lòng thử lại.', 'error');
    } finally {
        save.disabled = back.disabled = false;
    }
});

// ---- Bài đã nộp / lấy khóa BDU ----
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

byId('review').onclick = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url?.startsWith(ORIGIN + '/')) {
        await chrome.tabs.create({ url: ORIGIN + '/api/learning/review-extension/panel#' + VERSION });
        return;
    }
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: openReview, args: [ORIGIN, VERSION] });
    window.close();
};

byId('clear').onclick = async () => {
    const nguon = provider.value;
    await chrome.storage.local.remove(nguon);
    settings = { ...settings, [nguon]: undefined };
    report('Đã xóa khóa trên máy này.', 'success');
};

// ---- Sự kiện ----
enabled.addEventListener('change', () => {
    if (enabled.checked) return saveSwitch(enabled);
    enabled.checked = true;
    confirmOff.showModal();
});
byId('cancelOff').addEventListener('click', () => confirmOff.close());
byId('turnOff').addEventListener('click', () => {
    confirmOff.close();
    enabled.checked = false;
    saveSwitch(enabled);
});
auto.addEventListener('change', () => saveSwitch(auto));
configBtn.addEventListener('click', openSettings);
back.addEventListener('click', closeSettings);
provider.addEventListener('change', updateNote);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !form.hidden && !back.disabled) {
        event.preventDefault();
        closeSettings();
    }
});

// ---- Khởi động ----
async function loadSwitches() {
    try {
        settings = await chrome.storage.local.get(['enabled', 'autoSolve', 'provider', 'bdu', 'deepseek', 'model']);
        enabled.checked = settings.enabled !== false;
        auto.checked = settings.autoSolve === true;
        byId('ver').textContent = VERSION;
        updateControls();
        pollStatus();
        setInterval(pollStatus, 1200);
    } catch {
        report('Không đọc được cài đặt. Hãy mở lại tiện ích.', 'error');
    }
}
loadSwitches();

fetch(ORIGIN + '/api/learning/review-extension/version', { cache: 'no-store' })
    .then(res => res.json()).then(data => {
        byId('update').hidden = !data.version || data.version === VERSION;
    }).catch(() => {});
