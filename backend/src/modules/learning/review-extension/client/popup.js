'use strict';

// Tiện ích BDU Trắc nghiệm — mọi dữ liệu nằm trên máy chủ:
//  - Đối chiếu: gửi mã bài đã nộp, máy chủ so với kho chung (review_extension_questions).
//  - AI: gọi qua "AI BDU" — khóa API do quản trị viên cấu hình trên website,
//    tiện ích KHÔNG giữ khóa, KHÔNG tải log hay bản sao câu hỏi.

const byId = id => document.getElementById(id);
const statusEl = byId('status');
const attemptInput = byId('attemptId');
const compareBtn = byId('compare');
const home = byId('home');
const resultView = byId('result');
const listEl = byId('list');
const explainEl = byId('explain');
const backBtn = byId('back');
let session = null; // { apiBase, token }
let lastAttemptId = '';

function report(message, state = '') {
    statusEl.dataset.state = state;
    statusEl.textContent = message;
}

// Chạy trong trang web (isolated world): đọc phiên đăng nhập và mã bài thi
// mà trang thi mô phỏng expose qua document.body.dataset.bduAttempt.
function thuThapTrang() {
    let token = null;
    try {
        token = window.localStorage.getItem('bdu_token')
            || window.sessionStorage.getItem('bdu_token');
    } catch { /* storage bị chặn */ }
    return {
        origin: window.location.origin,
        token,
        attemptId: document.body?.dataset?.bduAttempt || ''
    };
}

async function ketNoiTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/i.test(tab.url || '')) {
        return report('Mở trang BDU (trang thi mô phỏng) rồi mở lại tiện ích.', 'error');
    }
    let data = null;
    try {
        [data] = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: thuThapTrang
        }).then(rows => rows?.map(row => row.result) || []);
    } catch {
        return report('Không đọc được trang hiện tại. Hãy tải lại tab rồi mở lại tiện ích.', 'error');
    }
    if (!data?.token) {
        return report('Chưa đăng nhập trên trang này. Đăng nhập BDU rồi mở lại tiện ích.', 'error');
    }
    session = { apiBase: data.origin + '/api', token: data.token };
    if (data.attemptId) attemptInput.value = data.attemptId;
    compareBtn.disabled = !attemptInput.value.trim();
    report('Đã kết nối. Nhập mã bài đã nộp (tự nhận nếu đang ở trang thi).', 'success');
}

async function goiApi(path, body) {
    const res = await fetch(session.apiBase + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.result) throw new Error(data.message || `HTTP ${res.status}`);
    return data.data;
}

function taoThe(classList, text) {
    const el = document.createElement('span');
    el.className = classList;
    el.textContent = text;
    return el;
}

function render(questions, attemptId) {
    lastAttemptId = attemptId;
    const counters = {};
    for (const q of questions) counters[q.status] = (counters[q.status] || 0) + 1;
    byId('resultTitle').textContent =
        `Đối chiếu: ${questions.length} câu · ` +
        Object.entries(counters).map(([k, v]) => `${k} ${v}`).join(' · ');

    listEl.replaceChildren(...questions.map((q, index) => {
        const item = document.createElement('article');
        const top = document.createElement('div');
        top.className = 'top';
        const stt = taoThe('stt', `Câu ${index + 1}`);
        const badge = taoThe(
            'badge' + (q.status === 'Trùng khớp' ? ' ok' : q.status === 'Khác đáp án' ? ' diff' : ' new'),
            q.status
        );
        top.append(stt, badge);
        const question = document.createElement('p');
        question.className = 'question';
        question.textContent = q.question;
        const answer = document.createElement('p');
        answer.className = 'answer';
        answer.textContent = 'Đáp án trong kho: ' + q.answer;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'AI giải thích';
        btn.addEventListener('click', async () => {
            explainEl.dataset.state = 'pending';
            explainEl.textContent = 'Đang hỏi AI BDU…';
            btn.disabled = true;
            try {
                const text = await goiApi('/learning/review-extension/explain', { id: attemptId, index });
                explainEl.dataset.state = '';
                explainEl.textContent = text;
            } catch (error) {
                explainEl.dataset.state = 'error';
                explainEl.textContent = '✗ ' + error.message;
            } finally {
                btn.disabled = false;
            }
        });
        item.append(top, question, answer, btn);
        return item;
    }));

    home.hidden = true;
    resultView.hidden = false;
}

compareBtn.addEventListener('click', async () => {
    const attemptId = attemptInput.value.trim();
    if (!session || !/^[a-f0-9-]{36}$/i.test(attemptId)) {
        return report('Mã bài thi không hợp lệ (UUID của bài đã nộp).', 'error');
    }
    compareBtn.disabled = true;
    report('Đang đối chiếu với máy chủ…');
    try {
        const questions = await goiApi('/learning/review-extension/compare', { id: attemptId });
        explainEl.textContent = '';
        render(questions, attemptId);
    } catch (error) {
        report('✗ ' + error.message, 'error');
    } finally {
        compareBtn.disabled = false;
    }
});

backBtn.addEventListener('click', () => {
    resultView.hidden = true;
    home.hidden = false;
    explainEl.textContent = '';
});

attemptInput.addEventListener('input', () => {
    compareBtn.disabled = !attemptInput.value.trim();
});

ketNoiTab().catch(() => report('Không kết nối được với tab.', 'error'));
