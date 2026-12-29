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
const publicEdition = chrome.runtime.getManifest().version_name === VERSION + ' Public';
const NGUON = { public: 'AI BDU · Không giới hạn lượt', bdu: 'Khóa trường (BDU)', deepseek: 'Khóa riêng (DeepSeek)' };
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
    const coKey = publicEdition || KEY_HOP_LE(settings.provider, settings[settings.provider] || '');
    byId('clear').hidden = publicEdition;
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
let busy = false;
function renderStatus() {
    const running = Boolean(trangThaiTab?.running);
    auto.textContent = running ? 'Dừng Auto' : 'Chạy Auto';
    auto.dataset.running = String(running);
    auto.disabled = busy || !enabled.checked;
    enabled.disabled = busy;
    byId('clear').disabled = busy;
    if (!enabled.checked) return report('Tiện ích đang tắt.');
    if (trangThaiTab?.error) return report(trangThaiTab.error, 'error');
    report(trangThaiTab?.message || 'Mở câu hỏi rồi nhấn Chạy Auto.', running ? 'pending' : 'idle');
}

async function readTab(action = 'status') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/i.test(tab.url || '')) throw new Error();
    const target = { tabId: tab.id };
    if (action === 'start') {
        await chrome.scripting.executeScript({ target, files: ['reader.js'] });
    }
    const [injection] = await chrome.scripting.executeScript({
        target,
        func: (command, provider) => {
            const reader = globalThis.bduReader;
            if (command === 'start') return reader.start(provider);
            if (command === 'stop') return reader?.stop();
            return reader?.state || null;
        },
        args: [action, settings.provider]
    });
    return injection?.result;
}

async function pollStatus() {
    if (home.hidden || !enabled.checked || busy) return;
    const state = await readTab().catch(() => null);
    if (busy || home.hidden || trangThaiTab?.error) return;
    trangThaiTab = state;
    renderStatus();
}

async function toggleAuto() {
    busy = true;
    renderStatus();
    try {
        trangThaiTab = await readTab(trangThaiTab?.running ? 'stop' : 'start');
    } catch {
        trangThaiTab = { error: 'Không điều khiển được Auto trên tab này.' };
    } finally {
        busy = false;
        renderStatus();
    }
}

async function saveSwitch() {
    busy = true;
    renderStatus();
    let saved = false;
    try {
        await chrome.storage.local.set({ enabled: enabled.checked });
        saved = true;
        const result = await chrome.runtime.sendMessage({ loai: 'sync-scripts' });
        if (!result?.ok) throw new Error();
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id != null && /^https?:/i.test(tab.url || '')) await chrome.tabs.reload(tab.id);
        trangThaiTab = null;
    } catch {
        if (!saved) enabled.checked = !enabled.checked;
        trangThaiTab = { error: saved ? 'Đã lưu nhưng chưa áp dụng được.' : 'Không lưu được thay đổi.' };
    } finally {
        busy = false;
        renderStatus();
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
        report('Đã lưu khóa. Mở câu hỏi rồi nhấn Chạy Auto.', 'success');
    } catch {
        report('Không lưu được khóa. Vui lòng thử lại.', 'error');
    } finally {
        save.disabled = back.disabled = false;
    }
});

// ---- Đổi khóa: xóa cả hai nguồn rồi quay lại màn chọn lần đầu ----
byId('clear').onclick = async () => {
    if (trangThaiTab?.running) await readTab('stop').catch(() => {});
    trangThaiTab = null;
    await chrome.storage.local.remove(['bdu', 'deepseek', 'provider']);
    settings = { ...settings, bdu: undefined, deepseek: undefined, provider: undefined };
    hienThi();
};

// ---- Sự kiện công tắc ----
enabled.addEventListener('change', saveSwitch);
auto.addEventListener('click', toggleAuto);

// ---- Khởi động ----
async function loadSwitches() {
    try {
        settings = await chrome.storage.local.get(['enabled', 'provider', 'bdu', 'deepseek', 'model']);
        if (publicEdition) settings.provider = 'public';
        enabled.checked = settings.enabled !== false;
        if (enabled.checked && settings.provider) trangThaiTab = await readTab().catch(() => null);
        hienThi();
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
