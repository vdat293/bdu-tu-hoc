// Runs in Chrome's isolated world. The website handles its own session and data.
// Lần đầu mở: hỏi chọn API key (khóa trường BDU hoặc khóa riêng DeepSeek).
// Không có mục cấu hình riêng — đổi khóa qua nút "Đổi khóa".

const byId = id => document.getElementById(id);
const setup = byId('setup');
const chonNguon = byId('chonNguon');
const nhapKey = byId('nhapKey');
const home = byId('home');
const enabled = byId('enabled');
const auto = byId('autoSolve');
const apiKey = byId('apiKey');
const model = byId('model');
const save = byId('save');
const back = byId('quayLai');
const statusEl = byId('status');
const ORIGIN = 'https://sv.bdu.io.vn';
const VERSION = chrome.runtime.getManifest().version;
const NGUON = { bdu: 'Khóa trường (BDU)', deepseek: 'Khóa riêng (DeepSeek)' };
let nguonDangChon = 'bdu';
let settings = {};
let trangThaiTab = null;

const KEY_HOP_LE = (nguon, key) => nguon === 'bdu'
    ? /^bdu_[a-f0-9]{64}$/.test(key)
    : nguon === 'deepseek'
        ? /^sk-[!-~]+$/.test(key)
        : false;

function report(message = '', state = 'idle') {
    statusEl.dataset.state = state;
    statusEl.textContent = message;
    statusEl.title = message;
}

// ---- Màn hình ----
function hienThi() {
    const coKey = KEY_HOP_LE(settings.provider, settings[settings.provider] || '');
    setup.hidden = coKey;
    home.hidden = !coKey;
    if (!coKey) {
        chonNguon.hidden = false;
        nhapKey.hidden = true;
    }
    byId('ver').textContent = VERSION;
    byId('verHome').textContent = VERSION + ' · ' + NGUON[settings.provider] || '';
    renderStatus();
}

function hienNhapKey(nguon) {
    nguonDangChon = nguon;
    chonNguon.hidden = true;
    nhapKey.hidden = false;
    byId('tieuDeNguon').textContent = NGUON[nguon];
    apiKey.value = '';
    apiKey.placeholder = nguon === 'bdu' ? 'bdu_…' : 'sk-…';
    byId('modelRow').hidden = byId('model').hidden = nguon !== 'deepseek';
    byId('note').textContent = nguon === 'bdu'
        ? 'Trên trang mô phỏng, bấm 👁 rồi chọn “Tạo khóa BDU”. Sao chép khóa và dán vào đây.'
        : 'Dán khóa sk-… cá nhân. Tiện ích gọi thẳng DeepSeek, không cần đăng nhập BDU.';
    apiKey.focus();
}

// ---- Trạng thái tự chọn trên tab ----
function renderStatus() {
    if (!home.hidden) {
        if (!enabled.checked) return report('Tiện ích tắt · Bypass anti-cheat đang OFF');
        if (!auto.checked) return report('Auto tắt · Bypass anti-cheat đang ON');
        if (trangThaiTab?.error) return report(trangThaiTab.error, 'error');
        if (!trangThaiTab) return report('Auto bật · Chưa kết nối tab', 'pending');
        if (trangThaiTab.running) return report(trangThaiTab.message || 'Đang chạy…', trangThaiTab.message?.includes('Đã chọn') ? 'success' : 'pending');
        report(trangThaiTab.message || 'Auto bật · Chưa chạy trên tab này', 'idle');
    }
}

async function run(func, ...args) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/i.test(tab.url || '')) return null;
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args });
    return injection?.result;
}

async function pollStatus() {
    if (home.hidden || !enabled.checked || !auto.checked) return;
    trangThaiTab = await run(() => globalThis.bduReader?.state || null).catch(() => null);
    renderStatus();
}

async function batAuto() {
    const key = settings[settings.provider];
    if (!KEY_HOP_LE(settings.provider, key || '')) {
        auto.checked = false;
        report('Chưa có API key hợp lệ.', 'error');
        return;
    }
    try {
        await chrome.scripting.executeScript({ target: { tabId: (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id }, files: ['reader.js'] });
        trangThaiTab = await run(source => globalThis.bduReader.start(source), settings.provider);
    } catch {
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
    enabled.disabled = busy;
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

byId('chonBdu').addEventListener('click', () => hienNhapKey('bdu'));
byId('chonDeepseek').addEventListener('click', () => hienNhapKey('deepseek'));
back.addEventListener('click', () => { nhapKey.hidden = true; chonNguon.hidden = false; });

nhapKey.addEventListener('submit', async event => {
    event.preventDefault();
    const key = apiKey.value.trim();
    if (!KEY_HOP_LE(nguonDangChon, key)) {
        return report(nguonDangChon === 'bdu' ? 'Khóa phải dạng bdu_… (64 ký tự hex).' : 'Khóa phải dạng sk-…', 'error');
    }
    save.disabled = back.disabled = true;
    try {
        settings = { ...settings, provider: nguonDangChon, model: model.value.trim() || 'deepseek-chat', [nguonDangChon]: key };
        await chrome.storage.local.set({ provider: settings.provider, model: settings.model, [nguonDangChon]: key });
        hienThi();
        report('Đã lưu khóa. Bật công tắc để bắt đầu.', 'success');
    } catch {
        report('Không lưu được khóa. Vui lòng thử lại.', 'error');
    } finally {
        save.disabled = back.disabled = false;
    }
});

// ---- Đổi khóa: xóa cả hai nguồn rồi quay lại màn chọn lần đầu ----
byId('clear').onclick = async () => {
    await chrome.storage.local.remove(['bdu', 'deepseek', 'provider']);
    settings = { ...settings, bdu: undefined, deepseek: undefined, provider: undefined };
    hienThi();
};

// ---- Sự kiện công tắc ----
enabled.addEventListener('change', () => saveSwitch(enabled));
auto.addEventListener('change', () => saveSwitch(auto));

// ---- Khởi động ----
async function loadSwitches() {
    try {
        settings = await chrome.storage.local.get(['enabled', 'autoSolve', 'provider', 'bdu', 'deepseek', 'model']);
        enabled.checked = settings.enabled !== false;
        auto.checked = settings.autoSolve === true;
        hienThi();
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
