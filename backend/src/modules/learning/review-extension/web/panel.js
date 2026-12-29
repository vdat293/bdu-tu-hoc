'use strict';

const byId = id => document.getElementById(id);
const statusEl = byId('status');
const attemptInput = byId('attemptId');
const compareBtn = byId('compare');
const home = byId('home');
const resultView = byId('result');
const listEl = byId('list');
const backBtn = byId('back');
let token;
let config;

function report(message, state = '') {
    statusEl.dataset.state = state;
    statusEl.textContent = message;
}

async function connect() {
    token = localStorage.getItem('bdu_token') || sessionStorage.getItem('bdu_token');
    if (!token) return report('Hãy đăng nhập BDU rồi mở lại tiện ích.', 'error');
    config = await goiApi('/learning/review-extension/config');
    const installed = location.hash.slice(1);
    if (installed && installed !== config.version) {
        const update = byId('update');
        update.textContent = 'Tải tiện ích phiên bản ' + config.version;
        update.hidden = false;
    }
    attemptInput.value = window.parent.document.body.dataset.bduAttempt || '';
    attemptInput.disabled = false;
    compareBtn.disabled = !attemptInput.value;
    report(attemptInput.value ? 'Đã nhận mã bài. Bạn có thể đối chiếu sau khi nộp.' : 'Nhập mã bài đã nộp để đối chiếu.', 'success');
    byId('note').textContent = 'Đối chiếu với kho chung BDU. ' +
        (config.ai ? 'Bạn có thể yêu cầu AI giải thích từng câu.' : 'AI giải thích hiện đang tắt.');
}

async function goiApi(path, body, method = body ? 'POST' : 'GET') {
    const res = await fetch('/api' + path, {
        method, cache: 'no-store', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('Hãy đăng nhập lại BDU rồi mở lại tiện ích.');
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
        answer.textContent = 'Đáp án của đề: ' + q.answer;
        item.append(top, question, answer);
        if (q.bankAnswer && q.bankAnswer !== q.answer) {
            item.append(taoThe('bank', 'Đáp án trong kho: ' + q.bankAnswer));
        }
        if (!config.ai) return item;
        const explainEl = document.createElement('p');
        explainEl.className = 'explain';
        explainEl.setAttribute('role', 'status');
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
        item.append(btn, explainEl);
        return item;
    }));

    home.hidden = true;
    resultView.hidden = false;
}

compareBtn.addEventListener('click', async () => {
    const attemptId = attemptInput.value.trim();
    if (!config || !/^[a-f0-9-]{36}$/i.test(attemptId)) {
        return report('Mã bài thi không hợp lệ (UUID của bài đã nộp).', 'error');
    }
    compareBtn.disabled = true;
    report('Đang đối chiếu với máy chủ…');
    try {
        const questions = await goiApi('/learning/review-extension/compare', { id: attemptId });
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
    listEl.replaceChildren();
});

attemptInput.addEventListener('input', () => {
    compareBtn.disabled = !attemptInput.value.trim();
});

for (const action of ['issue', 'revoke']) {
    byId(action).onclick = async () => {
        if (!token) return report('Hãy đăng nhập BDU để quản lý khóa.', 'error');
        const field = byId('issued');
        byId('issue').disabled = byId('revoke').disabled = true;
        try {
            const data = await goiApi('/learning/review-extension/key', {}, action === 'issue' ? 'POST' : 'DELETE');
            field.value = data.key || '';
            field.hidden = !data.key;
            if (data.key) field.select();
            report(data.key ? 'Sao chép khóa trước khi đóng bảng.' : 'Đã thu hồi khóa.', 'success');
        } catch (error) { report(error.message, 'error'); }
        finally { byId('issue').disabled = byId('revoke').disabled = false; }
    };
}
connect().catch(error => report(error.message || 'Không thể kết nối BDU.', 'error'));
