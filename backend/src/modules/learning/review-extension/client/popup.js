'use strict';

const byId = id => document.getElementById(id);
const home = byId('home');
const form = byId('settings');
const config = byId('config');
const enabled = byId('enabled');
const confirmOff = byId('confirmOff');
const auto = byId('autoSolve');
const key = byId('apiKey');
const model = byId('model');
const mode = form.elements.namedItem('cheDo');
const save = byId('luu');
const back = byId('back');
const statusEl = byId('status');
const aiStatus = byId('aiStatus');
let trangThaiTab = null;

function showLog(message, state = 'idle') {
    aiStatus.dataset.state = state;
    aiStatus.textContent = aiStatus.title = 'DeepSeek · ' + message;
}

function renderLog() {
    if (!enabled.checked) return showLog('Tiện ích tắt');
    if (trangThaiTab?.error && /kho câu hỏi/i.test(trangThaiTab.error)) return showLog(trangThaiTab.error, 'error');
    if (!auto.checked && trangThaiTab?.total && !trangThaiTab.error) return showLog(`Auto tắt · Kho đã lưu ${trangThaiTab.total} câu`);
    if (!auto.checked) return showLog('Auto tắt');
    if (!trangThaiTab) return showLog('Đang kết nối…');
    const { error, pending, received, total, cached } = trangThaiTab;
    if (error) return showLog(error, 'error');
    if (!total && trangThaiTab.examStatus) {
        return showLog(trangThaiTab.examStatus, trangThaiTab.examStatus === 'Đang nhận đề từ trang' ? 'pending' : 'error');
    }
    if (!total) return showLog('Chờ đề · Chưa gửi');
    if (cached === total) return showLog(`Có sẵn ${total}/${total} đáp án trong kho`, 'success');
    if (cached) {
        const summary = `Kho ${cached} · AI ${received - cached}/${total - cached}`;
        return pending ? showLog(`${summary} · Chờ ${pending}`, 'pending') : showLog(summary, 'success');
    }
    const progress = `Đã nhận ${received}/${total}`;
    if (pending) return showLog(`Đang chờ ${pending} câu · ${progress}`, 'pending');
    if (received) return showLog(progress + ' đáp án', 'success');
    showLog(`Đã đọc ${total} câu · Chưa gửi`);
}

async function connectLog() {
    const disconnected = () => {
        trangThaiTab = { error: 'Chưa kết nối với tab' };
        renderLog();
    };
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id == null) return disconnected();
        const port = chrome.tabs.connect(tab.id, { name: 'ai-status', frameId: 0 });
        port.onMessage.addListener(log => {
            trangThaiTab = log;
            renderLog();
        });
        port.onDisconnect.addListener(() => {
            void chrome.runtime.lastError;
            disconnected();
        });
    } catch {
        disconnected();
    }
}

function report(message = '', success = false) {
    statusEl.textContent = message;
    statusEl.classList.toggle('success', success);
}

function updateControls(busy = false) {
    enabled.disabled = config.disabled = busy;
    auto.disabled = busy || !enabled.checked;
    byId('autoHint').textContent = enabled.checked
        ? 'Chọn đáp án bằng AI'
        : 'Tạm dừng khi tiện ích tắt';
    renderLog();
}

async function loadSwitches() {
    try {
        const prefs = await chrome.storage.local.get(['enabled', 'autoSolve']);
        enabled.checked = prefs.enabled !== false;
        auto.checked = prefs.autoSolve === true;
        updateControls();
        connectLog();
    } catch {
        report('Không đọc được cài đặt. Hãy mở lại tiện ích.');
    }
}

async function saveSwitch(toggle) {
    report();
    updateControls(true);
    let saved = false;
    try {
        await chrome.storage.local.set({ [toggle.id]: toggle.checked });
        saved = true;
        if (toggle !== enabled) return;
        const result = await chrome.runtime.sendMessage({ loai: 'sync-scripts' });
        if (!result?.ok) throw new Error();
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id != null) await chrome.tabs.reload(tab.id);
    } catch {
        if (!saved) toggle.checked = !toggle.checked;
        report(saved
            ? 'Đã lưu nhưng chưa áp dụng được. Kiểm tra lại tiện ích và tab.'
            : 'Không lưu được thay đổi. Vui lòng thử lại.');
    } finally {
        updateControls();
    }
}

function updateNote() {
    byId('note').textContent = mode.value === 'batch10'
        ? 'Chỉ gửi các câu chưa có đáp án, tối đa 10 câu mỗi lần.'
        : 'Mỗi lần gửi 1 câu chưa có đáp án.';
}

async function loadDefaultConfig() {
    try {
        const res = await fetch(chrome.runtime.getURL('config.json'));
        if (res.ok) return await res.json();
    } catch { }
    return {};
}

async function openSettings() {
    report();
    updateControls(true);
    try {
        const prefs = await chrome.storage.local.get(['apiKey', 'model', 'cheDo']);
        const defaults = !prefs.apiKey || !prefs.model
            ? await loadDefaultConfig()
            : {};
        const effectiveKey = prefs.apiKey || defaults.apiKey || '';
        const effectiveModel = prefs.model || defaults.model || 'deepseek-chat';
        key.value = effectiveKey;
        model.value = effectiveModel === 'deepseek-reasoner' ? effectiveModel : 'deepseek-chat';
        mode.value = prefs.cheDo === 'tung-cau' ? 'tung-cau' : 'batch10';
        updateNote();
        home.hidden = true;
        form.hidden = false;
        back.focus();
    } catch {
        report('Không đọc được cấu hình AI. Vui lòng thử lại.');
    } finally {
        updateControls();
    }
}

function closeSettings() {
    form.hidden = true;
    key.value = '';
    home.hidden = false;
    report();
    config.focus();
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (save.disabled) return;
    save.disabled = back.disabled = true;
    try {
        await chrome.storage.local.set({
            apiKey: key.value.trim(),
            model: model.value,
            cheDo: mode.value
        });
        closeSettings();
        report('Đã lưu cấu hình AI.', true);
    } catch {
        report('Không lưu được cấu hình. Vui lòng thử lại.');
    } finally {
        save.disabled = back.disabled = false;
    }
});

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
config.addEventListener('click', openSettings);
back.addEventListener('click', closeSettings);
form.addEventListener('change', updateNote);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !form.hidden && !back.disabled) {
        event.preventDefault();
        closeSettings();
    }
});
loadSwitches();
