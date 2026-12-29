// Background service worker:
//  - bat/tat extension theo trang thai trong storage
//  - proxy chuyen tiep cau hoi sang DeepSeek (API key khong bao gio xuong page)

const SCRIPTS = [
    {
        id: 'acbypass-main',
        matches: ['<all_urls>'],
        js: ['main.js'],
        runAt: 'document_start',
        world: 'MAIN'
    },
    {
        id: 'acbypass-ui',
        matches: ['<all_urls>'],
        js: ['content.js'],
        runAt: 'document_idle',
        world: 'ISOLATED'
    }
];

async function syncBadge() {
    const { enabled = true } = await chrome.storage.local.get('enabled');
    chrome.action.setBadgeText({ text: enabled ? 'ON' : 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: enabled ? '#28a745' : '#cc0000' });
}

const DEFAULT_API_ORIGIN = 'https://sv.bdu.io.vn';
let cachedDefaults = null;

async function loadDefaults() {
    if (cachedDefaults) return cachedDefaults;
    try {
        const res = await fetch(chrome.runtime.getURL('config.json'));
        if (res.ok) {
            const data = await res.json();
            cachedDefaults = {
                apiOrigin: typeof data?.apiOrigin === 'string' && data.apiOrigin
                    ? data.apiOrigin.replace(/\/+$/, '') : DEFAULT_API_ORIGIN,
                apiKey: typeof data?.apiKey === 'string' ? data.apiKey.trim() : '',
                model: data?.model === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat'
            };
            return cachedDefaults;
        }
    } catch (e) { }
    cachedDefaults = { apiOrigin: DEFAULT_API_ORIGIN, apiKey: '', model: 'deepseek-chat' };
    return cachedDefaults;
}

async function ensureDefaultConfig({ refreshBduKey = false } = {}) {
    const defaults = await loadDefaults();
    const prefs = await chrome.storage.local.get(['apiKey', 'model']);
    const updates = {};
    const storedKey = typeof prefs.apiKey === 'string' ? prefs.apiKey.trim() : '';
    let effectiveKey = storedKey;
    if (!storedKey && defaults.apiKey) {
        effectiveKey = defaults.apiKey;
        updates.apiKey = defaults.apiKey;
    } else if (refreshBduKey && defaults.apiKey && /^bdu_/i.test(storedKey) && storedKey !== defaults.apiKey) {
        effectiveKey = defaults.apiKey;
        updates.apiKey = defaults.apiKey;
    }
    if (!prefs.model && defaults.model) updates.model = defaults.model;
    if (Object.keys(updates).length) await chrome.storage.local.set(updates);
    return {
        apiOrigin: defaults.apiOrigin,
        defaultKey: defaults.apiKey,
        apiKey: effectiveKey,
        model: prefs.model || defaults.model || 'deepseek-chat'
    };
}

async function syncScripts() {
    await ensureDefaultConfig().catch(() => { });
    const { enabled = true } = await chrome.storage.local.get('enabled');
    for (const s of SCRIPTS) {
        try { await chrome.scripting.unregisterContentScripts({ ids: [s.id] }); } catch (e) { }
    }
    if (enabled) {
        try { await chrome.scripting.registerContentScripts(SCRIPTS); } catch (e) { }
    }
    await syncBadge();
}

chrome.runtime.onInstalled.addListener(() => {
    ensureDefaultConfig({ refreshBduKey: true }).catch(() => { }).finally(syncScripts);
});
chrome.runtime.onStartup.addListener(syncScripts);

// Mỗi câu là một bản ghi độc lập. Chỉ khóa lượt đọc/ghi kho, không khóa mạng.
const bankKey = q => 'quiz:v1:' + q.id;
let bankQueue = Promise.resolve();
function withBank(task) {
    const result = bankQueue.then(task).catch(() => { throw new Error('bank'); });
    bankQueue = result.catch(() => {});
    return result;
}

async function syncSharedBank(items) {
    if (!Array.isArray(items) || !items.length) return null;
    const cfg = await ensureDefaultConfig();
    const token = /^bdu_/i.test(cfg.apiKey)
        ? cfg.apiKey
        : (/^bdu_/i.test(cfg.defaultKey) ? cfg.defaultKey : '');
    if (!token) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetch(`${cfg.apiOrigin}/api/learning/review-extension/bank/sync`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ items }),
            signal: controller.signal
        });
        if (!res.ok) {
            log('Kho chung HTTP LOI', String(res.status));
            return null;
        }
        const body = await res.json();
        const answers = body?.data?.answers;
        if (!Array.isArray(answers) || answers.length !== items.length) return null;
        return answers;
    } catch (e) {
        log('Kho chung LOI MANG', String(e && e.message || e));
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function archiveQuestions(items) {
    return withBank(async () => {
        const keys = items.map(bankKey);
        const saved = await chrome.storage.local.get(keys);
        const additions = {};
        const localAnswers = items.map((q, i) => {
            const existing = saved[keys[i]];
            if (!existing) {
                additions[keys[i]] = { question: q.cauHoi, options: q.dapAn, image: q.image, answer: null };
                return null;
            }
            return existing.answer ?? null;
        });
        if (Object.keys(additions).length) await chrome.storage.local.set(additions);
        return localAnswers;
    }).then(async localAnswers => {
        const payload = items.map((q, i) => ({
            question: q.cauHoi,
            options: q.dapAn,
            image: q.image || '',
            answer: localAnswers[i]
        }));
        const remoteAnswers = await syncSharedBank(payload);
        if (!Array.isArray(remoteAnswers) || remoteAnswers.length !== items.length) {
            return localAnswers;
        }
        const merged = localAnswers.map((ans, i) => ans || remoteAnswers[i] || null);
        const updates = {};
        items.forEach((q, i) => {
            if (!localAnswers[i] && remoteAnswers[i] && optionIndex(q, remoteAnswers[i]) >= 0) {
                updates[bankKey(q)] = {
                    question: q.cauHoi,
                    options: q.dapAn,
                    image: q.image || '',
                    answer: remoteAnswers[i]
                };
            }
        });
        if (Object.keys(updates).length) {
            await withBank(() => chrome.storage.local.set(updates)).catch(() => { });
        }
        return merged;
    });
}

// Dùng nội dung lựa chọn vì cùng một đáp án có thể là A ở tab này và B ở tab khác.
const normalizeOption = text => text.normalize('NFC').trim().replace(/\s+/g, ' ');
const optionIndex = (q, answer) => q.dapAn.findIndex(opt => normalizeOption(opt) === answer);
async function resolveQuestions(items, prompt) {
    const saved = await withBank(() => chrome.storage.local.get(items.map(bankKey)));
    const missing = items.filter(q => {
        const key = bankKey(q);
        if (!saved[key]) {
            saved[key] = { question: q.cauHoi, options: q.dapAn, image: q.image || '', answer: null };
        }
        const record = saved[key];
        return !record.answer || optionIndex(q, record.answer) < 0;
    });
    if (missing.length) {
        const letters = prompt ? [catChuA(await goiDeepSeek(prompt))] : await hoiDeepSeekBatch(missing);
        const updates = {};
        const solvedPayload = [];
        missing.forEach((q, i) => {
            const letter = letters[i];
            const option = q.dapAn['ABCD'.indexOf(letter)];
            if (!letter || !option || !normalizeOption(option)) throw new Error('Invalid answer');
            const key = bankKey(q);
            saved[key].answer = normalizeOption(option);
            updates[key] = saved[key];
            solvedPayload.push({
                question: q.cauHoi,
                options: q.dapAn,
                image: q.image || '',
                answer: saved[key].answer
            });
        });
        await withBank(() => chrome.storage.local.set(updates));
        syncSharedBank(solvedPayload).catch(() => { });
    }
    return saved;
}

// Đặt chỗ trước lần await đầu tiên để hai tab không cùng hỏi một câu.
const inFlight = new Map();
async function solveOnce(items, prompt) {
    const fresh = items.filter(q => !inFlight.has(q.id));
    if (fresh.length) {
        const group = resolveQuestions(fresh, prompt).finally(() => {
            for (const q of fresh) inFlight.delete(q.id);
        });
        for (const q of fresh) inFlight.set(q.id, group);
    }
    return Promise.all(items.map(async q => {
        const saved = await inFlight.get(q.id);
        const answer = saved[bankKey(q)].answer;
        return 'ABCD'[optionIndex(q, answer)] || '';
    }));
}

// Một nơi nhận tin nhắn để mỗi yêu cầu chỉ có một phản hồi.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.loai === 'sync-scripts') {
        syncScripts().then(() => sendResponse({ ok: true })).catch(e => sendResponse({ ok: false, error: String(e) }));
        return true;
    }
    // Log từ content script: ghi nhận im lặng (không xuất file log cho người dùng)
    if (msg?.loai === 'ghi-log') {
        sendResponse({ ok: true });
        return;
    }
    if (msg?.loai === 'luu-de') {
        archiveQuestions(msg.cauHoi)
            .then(answers => sendResponse({ ok: true, answers }))
            .catch(() => sendResponse({ ok: false, error: 'bank' }));
        return true;
    }
    if (msg && msg.loai === 'trich-de') {
        // Lớp cuối: dữ liệu thô mà quét hình dạng không ra đề -> nhờ LLM trích xuất.
        trichDeTuRaw(msg.noiDung)
            .then(cauHoi => sendResponse({ ok: true, cauHoi }))
            .catch(err => sendResponse({ ok: false, error: String(err && err.message || err) }));
        return true;
    }
    if (msg && msg.loai === 'hoi-llm') {
        const answer = msg.item ? solveOnce([msg.item], msg.noiDung).then(traLoiMotCau => traLoiMotCau[0])
            : goiDeepSeek(msg.noiDung).then(catChuA);
        answer.then(traloi => sendResponse({ ok: true, traloi }))
            .catch(err => sendResponse({ ok: false, error: String(err && err.message || err) }));
        return true;
    }
    if (msg && msg.loai === 'hoi-llm-batch') {
        const answers = msg.cauHoi?.[0]?.id ? solveOnce(msg.cauHoi) : hoiDeepSeekBatch(msg.cauHoi);
        answers
            .then(traLoiLo => sendResponse({ ok: true, traLoi: traLoiLo }))
            .catch(err => sendResponse({ ok: false, error: String(err && err.message || err) }));
        return true;
    }
});

// ---- LOG (no-op: không lưu hay xuất file log ở phía người dùng) ----
function log() { }

// ---- Goi DeepSeek ----
const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';

async function goiDeepSeek(noiDung, soCauTrongLo = 0) {
    // Các tab đã mở vẫn có thể gửi tin sau khi extension bị tắt.
    const cfg = await ensureDefaultConfig();
    const { enabled = true, autoSolve } = await chrome.storage.local.get(['enabled', 'autoSolve']);
    const apiKey = cfg.apiKey;
    const selectedModel = cfg.model;
    if (!enabled || autoSolve !== true) throw new Error('Đã tắt gửi yêu cầu API.');
    if (!apiKey) throw new Error('Chua nhap API key DeepSeek. Mo popup de nhap.');
    const model = selectedModel || 'deepseek-chat';
    const isBduKey = /^bdu_/i.test(apiKey);
    const endpointUrl = isBduKey ? `${cfg.apiOrigin}/api/learning/review-extension/chat` : DEEPSEEK_URL;
    // 40 ky tu/cha + 200 co dau: mang 10 chu cai chi can ~40 token, phan du de
    // chiu khi model ri ra vai chu giai thich. Truoc day la *20+100 = 300 ->
    // model ri chu thi mang JSON bi cat giua chung -> 'Sai so phan tu' -> pipeline
    // chet. Day la mot trong 3 thu pham gay loi o cau ~25.
    const maxTokens = soCauTrongLo === 0 ? 8 :
        (/reasoner/i.test(model) ? 6000 : soCauTrongLo * 40 + 200);
    const t0 = Date.now();
    log('DeepSeek GUI', `via=${isBduKey ? 'bdu' : 'direct'} model=${model} lo=${soCauTrongLo} cau maxTokens=${maxTokens}\n--- INPUT ---\n${noiDung}`);
    let res;
    try {
        res = await fetch(endpointUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model,
                messages: [{ role: 'user', content: noiDung }],
                temperature: 0,
                max_tokens: maxTokens
            })
        });
    } catch (e) {
        log('DeepSeek LOI MANG', String(e && e.message || e));
        throw e;
    }
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        log('DeepSeek HTTP LOI', `${res.status}\n${text}`);
        throw new Error(`DeepSeek HTTP ${res.status}`);
    }
    const data = await res.json();
    let raw = data.choices?.[0]?.message?.content || '';
    const finish = data.choices?.[0]?.finish_reason || '';
    // Bo token suy nghi cua deepseek-reasoner (nam trong <think/>)
    raw = raw.replace(/<think[\s\S]*?<\/think>/gi, '').trim();
    log('DeepSeek NHAN', `(${Date.now() - t0}ms finish=${finish})\n--- RAW ---\n${raw}`);
    return raw;
}

// Trích xuất đề từ dữ liệu thô bằng LLM. Chỉ chạy khi quét hình dạng thất bại,
// nên chi phí phát sinh đúng một lần cho mỗi snapshot dữ liệu lạ.
async function trichDeTuRaw(noiDung) {
    if (typeof noiDung !== 'string' || noiDung.length < 10) throw new Error('Dữ liệu không đủ để trích xuất');
    const prompt = [
        'Dưới đây là dữ liệu thô (JSON hoặc text) có thể chứa các câu hỏi trắc nghiệm.',
        'Trích xuất TẤT CẢ câu hỏi trắc nghiệm tìm được. Trả về MỘT khối JSON duy nhất theo mẫu:',
        '[{"question": "nội dung câu hỏi", "options": ["lựa chọn A", "lựa chọn B", "lựa chọn C", "lựa chọn D"], "image": ""}]',
        'options là mảng chuỗi theo đúng thứ tự A, B, C, D... Nếu không có ảnh thì image là chuỗi rỗng.',
        'Nếu không tìm thấy câu hỏi trắc nghiệm nào, trả về [].',
        'Chỉ trả về JSON, không giải thích, không thêm ký tự nào khác.',
        '',
        noiDung.slice(0, 120000)
    ].join('\n');
    const raw = await goiDeepSeek(prompt, 200); // đề 50 câu cần nhiều token trả lời
    const m = raw.match(/\[[\s\S]*\]/);
    if (!m) throw new Error('LLM không trả về JSON');
    let danhSachTrichXuat;
    try { danhSachTrichXuat = JSON.parse(m[0]); } catch { throw new Error('JSON lỗi'); }
    if (!Array.isArray(danhSachTrichXuat)) throw new Error('LLM trả về không phải mảng');
    return danhSachTrichXuat.map(q => ({
        question: typeof q?.question === 'string' ? q.question : '',
        options: Array.isArray(q?.options) ? q.options.filter(v => typeof v === 'string') : [],
        image: typeof q?.image === 'string' ? q.image : ''
    }));
}

function catChuA(noiDung) {
    const m = noiDung.match(/\b([A-D])\b/i);
    if (!m) throw new Error('LLM tra loi khong hop le');
    return m[1].toUpperCase();
}

// Trich mang JSON chu cai tu phan hoi, chiu mo hinh cua LLM:
// - Markdown fence, chu giai thich quanh mang
// - Chu cai trong ngoac kep la dai dang doi (vd "A.") -> cat lay chu cai dau
// - Mang du dai -> cat; mang thieu -> phan tu loi = '' (cau do bo qua, khong
//   cat toan bo lo nhu truoc day -> pipeline khong chet vi 1 cau nguy hiem)
function trichMangDapAn(raw, soCauMongMuon) {
    const candidates = [];
    const re = /\[[^\[\]]*\]/g;
    let m;
    while ((m = re.exec(raw)) !== null) candidates.push(m[0]);
    for (const c of candidates) {
        try {
            const arr = JSON.parse(c);
            if (Array.isArray(arr)) return arr;
        } catch (e) { }
    }
    return null;
}

// 1 request cho N cau -> tra ve mang chu cai cung do dai
async function hoiDeepSeekBatch(danhSach) {
    if (!Array.isArray(danhSach) || !danhSach.length) return [];
    const cacCau = danhSach.map((q, i) =>
        `Câu ${i + 1}: ${q.cauHoi}\n${q.dapAn.map((d, j) => `  ${String.fromCharCode(65 + j)}. ${d}`).join('\n')}`
    ).join('\n\n');

    const noiDung = [
        `Dưới đây là ${danhSach.length} câu hỏi trắc nghiệm. Trả về MỘT khối JSON duy nhất, là mảng các chuỗi chữ cái đáp án đúng theo đúng thứ tự, ví dụ: ["A","C","B","D",...].`,
        'Chỉ trả về mảng JSON, không giải thích, không thêm ký tự nào khác.',
        '',
        cacCau
    ].join('\n');

    const raw = await goiDeepSeek(noiDung, danhSach.length);

    const mangChuCai = trichMangDapAn(raw, danhSach.length);
    if (!mangChuCai) {
        log('Batch: KHONG DOC DUOC MANG', `so cau=${danhSach.length}\nraw=${raw}`);
        throw new Error('LLM không trả về mảng JSON');
    }
    if (mangChuCai.length !== danhSach.length) {
        // Khong cat toan bo lo: thu nap nhung gi co duoc, phan thieu = ''
        log('Batch: THIEU PHAN TU', `can ${danhSach.length} nhan ${mangChuCai.length}\nraw=${raw}`);
    }
    const ketQua = danhSach.map((q, i) => {
        const v = String(mangChuCai[i] ?? '').trim().toUpperCase();
        const chuCai = /^[A-D]$/.test(v) ? v : '';
        if (!chuCai && i < mangChuCai.length) log('Batch: PHAN TU SAI DINH DANG', `cau ${i + 1}: raw="${mangChuCai[i]}"`);
        return chuCai;
    });
    log('Batch KET QUA', ketQua.map((c, i) => `${i + 1}:${c || '?'}`).join(' '));
    return ketQua;
}
