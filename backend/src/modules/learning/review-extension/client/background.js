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

// Mỗi câu là một bản ghi độc lập. Chỉ khóa lượt đọc/ghi kho, không khóa mạng.
const bankKey = q => 'quiz:v1:' + q.id;
let bankQueue = Promise.resolve();
function withBank(task) {
    const result = bankQueue.then(task).catch(() => { throw new Error('bank'); });
    bankQueue = result.catch(() => {});
    return result;
}

function archiveQuestions(items) {
    return withBank(async () => {
        const keys = items.map(bankKey);
        const saved = await chrome.storage.local.get(keys);
        const additions = {};
        items.forEach((q, i) => {
            if (!saved[keys[i]]) {
                additions[keys[i]] = { question: q.cauHoi, options: q.dapAn, image: q.image, answer: null };
            }
        });
        if (Object.keys(additions).length) await chrome.storage.local.set(additions);
        return keys.map(key => saved[key]?.answer ?? null);
    });
}

// Dùng nội dung lựa chọn vì cùng một đáp án có thể là A ở tab này và B ở tab khác.
const normalizeOption = text => text.normalize('NFC').trim().replace(/\s+/g, ' ');
const optionIndex = (q, answer) => q.dapAn.findIndex(opt => normalizeOption(opt) === answer);
async function resolveQuestions(items, prompt) {
    const saved = await withBank(() => chrome.storage.local.get(items.map(bankKey)));
    const missing = items.filter(q => {
        const record = saved[bankKey(q)];
        if (!record) throw new Error('bank');
        return !record.answer || optionIndex(q, record.answer) < 0;
    });
    if (missing.length) {
        const letters = prompt ? [catChuA(await goiDeepSeek(prompt))] : await hoiDeepSeekBatch(missing);
        const updates = {};
        missing.forEach((q, i) => {
            const letter = letters[i];
            const option = q.dapAn['ABCD'.indexOf(letter)];
            if (!letter || !option || !normalizeOption(option)) throw new Error('Invalid answer');
            const key = bankKey(q);
            saved[key].answer = normalizeOption(option);
            updates[key] = saved[key];
        });
        await withBank(() => chrome.storage.local.set(updates));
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
    // Log từ content script: mọi bước pipeline
    if (msg?.loai === 'ghi-log') {
        log(msg.ten, msg.chiTiet);
        sendResponse({ ok: true });
        return;
    }
    if (msg?.loai === 'lay-log') {
        sendResponse({ ok: true, log: logBuf });
        return true;
    }
    if (msg?.loai === 'tai-log') {
        taiLog().then(n => sendResponse({ ok: true, soDong: n }))
            .catch(e => sendResponse({ ok: false, error: String(e) }));
        return true;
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

// ---- LOG (vong buffer, luu storage.local de song qua SW restart) ----
const LOG_MAX = 800;
let logBuf = [];
let henLuuLog = null;

// SW khoi dong: nap log lan truoc de khong mat lich su (nhan bac -> da bam nut roi)
chrome.storage.local.get('acbLog').then(r => {
    if (Array.isArray(r.acbLog) && !logBuf.length) logBuf = r.acbLog;
}).catch(() => { });

function catLog(s, n = 300) {
    s = String(s ?? '');
    return s.length <= n ? s : s.slice(0, n) + `...(+${s.length - n} ky tu)`;
}

function log(noiDung, chiTiet = '') {
    const banGhi = { t: new Date().toISOString().slice(11, 23), n: noiDung };
    if (chiTiet) banGhi.d = catLog(chiTiet, 2000);
    logBuf.push(banGhi);
    if (logBuf.length > LOG_MAX) logBuf = logBuf.slice(-LOG_MAX);
    clearTimeout(henLuuLog);
    henLuuLog = setTimeout(() => {
        chrome.storage.local.set({ acbLog: logBuf }).catch(() => { });
    }, 1000);
}

async function taiLog() {
    await chrome.storage.local.set({ acbLog: logBuf });
    const dong = logBuf.map(r => `[${r.t}] ${r.n}${r.d ? '\n      ' + r.d : ''}`).join('\n');
    const url = 'data:text/plain;charset=utf-8,' + encodeURIComponent(
        `ACBYPASS LOG ${new Date().toISOString()}\n${'='.repeat(60)}\n${dong}\n`
    );
    const id = Date.now();
    await chrome.downloads.download({ url, filename: `acbypass-log-${id}.txt` });
    return logBuf.length;
}

// ---- Goi DeepSeek ----
const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';

async function goiDeepSeek(noiDung, soCauTrongLo = 0) {
    // Các tab đã mở vẫn có thể gửi tin sau khi extension bị tắt.
    const { enabled = true, autoSolve, apiKey, model: selectedModel } =
        await chrome.storage.local.get(['enabled', 'autoSolve', 'apiKey', 'model']);
    if (!enabled || autoSolve !== true) throw new Error('Đã tắt gửi yêu cầu API.');
    if (!apiKey) throw new Error('Chua nhap API key DeepSeek. Mo popup de nhap.');
    const model = selectedModel || 'deepseek-chat';
    // 40 ky tu/cha + 200 co dau: mang 10 chu cai chi can ~40 token, phan du de
    // chiu khi model ri ra vai chu giai thich. Truoc day la *20+100 = 300 ->
    // model ri chu thi mang JSON bi cat giua chung -> 'Sai so phan tu' -> pipeline
    // chet. Day la mot trong 3 thu pham gay loi o cau ~25.
    const maxTokens = soCauTrongLo === 0 ? 8 :
        (/reasoner/i.test(model) ? 6000 : soCauTrongLo * 40 + 200);
    const t0 = Date.now();
    log('DeepSeek GUI', `model=${model} lo=${soCauTrongLo} cau maxTokens=${maxTokens}\n--- INPUT ---\n${noiDung}`);
    let res;
    try {
        res = await fetch(DEEPSEEK_URL, {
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
