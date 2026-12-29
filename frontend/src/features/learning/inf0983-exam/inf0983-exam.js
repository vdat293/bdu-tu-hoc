/* global Audio, Option, history, location, requestAnimationFrame, screen */
import { createExamApi, readExamSession } from './exam-api.js';

const fromCourse = document.referrer && new URL(document.referrer);
const fromNlp = fromCourse.origin === location.origin && /^\/learning\/INF1073(?:\/practice)?\/?$/i.test(fromCourse.pathname);
const PRACTICE_PATH = fromNlp ? '/learning/INF1073/practice' : '/learning/INF0983/practice';

const session = readExamSession();
if (session) mountExam(createExamApi(session.token), session.user);

function mountExam(exam, account) {
    // --- THIẾT BỊ CẢM ỨNG (điện thoại / máy tính bảng, kể cả iPad báo là Macintosh) ---
    const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
        || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))
        || window.matchMedia('(pointer: coarse)').matches;
    let monThiList = [];
    let attemptId, savedAttempt, lockSeconds = 10;
    let antiCheatEnabled = false;
    const courseName = 'Nhập môn khoa học dữ liệu';
    const optionKeys = ['A', 'B', 'C', 'D'];
    const pendingSubmissionKey = `bdu-inf0983-submit:${account?.mssv || ''}`;

    // --- AUDIO ---
    const AUDIO_SOURCE = { bg: "", correct: "", wrong: "" };
    const sounds = { bg: AUDIO_SOURCE.bg ? new Audio(AUDIO_SOURCE.bg) : null, correct: AUDIO_SOURCE.correct ? new Audio(AUDIO_SOURCE.correct) : null, wrong: AUDIO_SOURCE.wrong ? new Audio(AUDIO_SOURCE.wrong) : null };
    if (sounds.bg) { sounds.bg.loop = true; }
    function playSound(type) { try { const s = sounds[type]; if (s) { if (type !== 'bg') s.currentTime = 0; s.play().catch(e => { }); } } catch (e) { console.error("Error playing sound:", e); } }

    // --- HƯỚNG DẪN CÀI TIỆN ÍCH (nút con mắt) ---
    const huongDan = document.getElementById('huongDan');
    const btnGuide = document.getElementById('btnExtGuide');
    if (btnGuide && huongDan) {
        btnGuide.onclick = (e) => { e.stopPropagation(); huongDan.hidden = false; };
        const issue = document.getElementById('issueBduKey');
        const result = document.getElementById('bduKeyResult');
        const field = document.getElementById('bduKey');
        const status = document.getElementById('bduKeyStatus');
        const closeGuide = () => {
            huongDan.hidden = true;
            field.value = '';
            result.hidden = true;
            issue.hidden = false;
            status.textContent = '';
        };
        huongDan.onclick = (e) => { if (e.target === huongDan) closeGuide(); };
        document.getElementById('dongHuongDan').onclick = closeGuide;
        issue.onclick = async () => {
            if (issue.disabled || issue.hidden) return;
            issue.disabled = true;
            status.textContent = 'Đang tạo khóa…';
            try {
                const response = await fetch('/api/learning/review-extension/key', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${session.token}` },
                    signal: window.AbortSignal.timeout(15000)
                });
                const body = await response.json();
                if (huongDan.hidden) return;
                if (!response.ok || !body.data?.key) {
                    status.textContent = body.message || 'Không thể tạo khóa BDU. Vui lòng thử lại.';
                    return;
                }
                field.value = body.data.key;
                issue.hidden = true;
                result.hidden = false;
                status.textContent = '';
                field.focus();
                field.select();
            } catch {
                if (!huongDan.hidden) status.textContent = 'Không nhận được khóa. Kiểm tra kết nối và thử lại.';
            } finally {
                issue.disabled = false;
            }
        };
        document.getElementById('copyBduKey').onclick = async () => {
            const key = field.value;
            try {
                await navigator.clipboard.writeText(key);
                if (field.value === key) status.textContent = 'Đã sao chép khóa.';
            } catch {
                if (field.value !== key) return;
                field.focus();
                field.select();
                status.textContent = 'Nhấn Ctrl+C hoặc ⌘C để sao chép khóa.';
            }
        };
    }

    // --- TẢI TIỆN ÍCH ĐỐI CHIẾU (zip do máy chủ dựng sẵn, cần phiên đăng nhập) ---
    const extBtn = document.getElementById('btnExtDownload');
    if (extBtn) extBtn.onclick = async (e) => {
        e.stopPropagation();
        if (extBtn.disabled) return;
        const nhac = extBtn.textContent;
        extBtn.disabled = true;
        extBtn.textContent = '⏳ Đang tải…';
        try {
            const res = await fetch('/api/learning/review-extension/download', { headers: { Authorization: `Bearer ${session.token}` } });
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                throw new Error(body.message || `HTTP ${res.status}`);
            }
            const url = URL.createObjectURL(await res.blob());
            const link = document.createElement('a');
            link.href = url;
            link.download = 'bypass-pro.zip';
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            extBtn.textContent = '✓ Đã tải';
        } catch (err) {
            extBtn.textContent = '✗ ' + err.message;
        } finally {
            setTimeout(() => { extBtn.disabled = false; extBtn.textContent = nhac; }, 2500);
        }
    };

    // --- Game state ---
    let questions = [], currentQuestionIndex = 0, score = 0, timeLeft = 25 * 60, timerInterval;
    let playerFullName = '', playerId = '', playerClass = '', selectedOption = null, questionAnswered = false, quizFinished = false;
    let userAnswers = [];
    let verifiedIdentity = null;
    let nameEdited = false;

    // DOM elements
    const startScreen = document.getElementById('startScreen'), gameScreen = document.getElementById('gameScreen'), resultScreen = document.getElementById('resultScreen');
    const playerNameInput = document.getElementById('playerName'), studentIdInput = document.getElementById('studentId'), playerClassSelect = document.getElementById('playerClass');
    const examSelect = document.getElementById('examSelect'), startButton = document.getElementById('startButton'), checkInfoButton = document.getElementById('checkInfoButton');
    const validationMessageDiv = document.getElementById('validationMessage'), questionText = document.getElementById('questionText'), optionsContainer = document.getElementById('optionsContainer');
    const feedbackElement = document.getElementById('feedback'), timerElement = document.getElementById('timer'), scoreDisplay = document.getElementById('scoreDisplay');
    const questionCounter = document.getElementById('questionCounter'), finalScoreElement = document.getElementById('finalScore'), resultMessageElement = document.getElementById('resultMessage');
    const loadingStatus = document.getElementById('loadingStatus');
    playerNameInput.value = (account?.name || '').slice(0, playerNameInput.maxLength);
    function showScreen(screen) {
        for (const panel of [startScreen, gameScreen, resultScreen]) {
            panel.classList.toggle('active', panel === screen);
            panel.inert = panel !== screen;
        }
    }

    function practiceLink(label, onClick) {
        const link = document.createElement('a');
        link.href = PRACTICE_PATH;
        link.className = 'practice-return';
        link.textContent = label;
        link.addEventListener('click', event => {
            event.preventDefault();
            onClick();
        });
        return link;
    }

    function returnToPractice() {
        leaving = true;
        location.assign(PRACTICE_PATH);
    }

    function readPendingSubmission() {
        try {
            const saved = JSON.parse(localStorage.getItem(pendingSubmissionKey));
            if (saved && /^[a-f\d-]{36}$/i.test(saved.id) && Array.isArray(saved.answers)) return saved;
        } catch { /* Browser storage is optional. */ }
        return null;
    }

    async function sendPendingSubmission(pending, keepalive) {
        const response = await exam.finish(pending.id, pending.answers, { keepalive });
        if (!response.ok && response.status !== 404) throw new Error('Máy chủ chưa ghi nhận bài nộp.');
        try {
            if (readPendingSubmission()?.id === pending.id) localStorage.removeItem(pendingSubmissionKey);
        } catch { /* Browser storage is optional. */ }
    }

    function submitAndReturnToPractice() {
        if (cheatingLocked || leaving) return;
        if (attemptId) {
            const pending = { id: attemptId, answers: userAnswers.map(answer => answer?.selectedOption ?? null) };
            try { localStorage.setItem(pendingSubmissionKey, JSON.stringify(pending)); } catch { /* Browser storage is optional. */ }
            void sendPendingSubmission(pending, true).catch(() => {});
        }
        returnToPractice();
    }

    async function getExamConfig(identity) {
        const pending = readPendingSubmission();
        if (pending) await sendPendingSubmission(pending, false);
        return identity ? exam.validate(identity) : exam.config();
    }

    function prepareIdentityForm(identity) {
        if (!identity) return;
        if (!nameEdited && identity.name) playerNameInput.value = identity.name;
        if (identity.className && !Array.from(playerClassSelect.options).some(option => option.value === identity.className)) {
            playerClassSelect.add(new Option(identity.className, identity.className));
        }
    }

    // Đề được server ghép ngẫu nhiên khi bấm BẮT ĐẦU.
    function monDangChon() { return monThiList.find(m => m.ma_mon === examSelect.value); }
    function capNhatMonDangChon() {
        const mon = monDangChon();
        document.getElementById('tenMonTieuDe').textContent = 'TÊN MÔN: ' + (mon ? mon.ten_mon.toUpperCase() : '');
        if (mon) { loadingStatus.textContent = `Đề gồm ${mon.tong_so_cau} câu, thời gian ${mon.thoi_gian_phut} phút.`; loadingStatus.style.color = '#28a745'; }
        startButton.disabled = !(mon && verifiedIdentity && !cheatingLocked);
    }
    function loadMonThi() {
        loadingStatus.textContent = 'Đang tải danh sách môn thi...';
        loadingStatus.style.color = '#007bff';
        startButton.disabled = true;
        getExamConfig()
            .then(config => {
                savedAttempt = config.attempt;
                lockSeconds = config.lockSeconds ?? lockSeconds;
                antiCheatEnabled = Boolean(config.antiCheatEnabled);
                prepareIdentityForm(config.identity);
                monThiList = (config.modes ?? [{ ...config, id: 'standard' }]).map(mode => ({
                    ma_mon: mode.id,
                    ten_mon: mode.id === 'exercises' ? `${courseName} (Bài tập)` : courseName,
                    tong_so_cau: mode.total,
                    thoi_gian_phut: mode.durationSeconds / 60
                }));
                examSelect.innerHTML = '';
                monThiList.forEach(mon => examSelect.add(new Option(mon.ten_mon, mon.ma_mon)));
                const unavailable = new Option('Xử lý ngôn ngữ tự nhiên (chưa khả thi)', '');
                unavailable.disabled = true;
                examSelect.add(unavailable);
                syncActiveExam();
                capNhatMonDangChon();
                if (antiCheatEnabled && savedAttempt?.lockRemainingMs > 0) lockScreenAndReport(savedAttempt.violation);
            })
            .catch(e => { loadingStatus.textContent = 'Lỗi tải danh sách môn thi: ' + e.message; loadingStatus.style.color = '#dc3545'; });
    }

    function syncActiveExam() {
        examSelect.disabled = savedAttempt?.status === 'active';
        if (examSelect.disabled) examSelect.value = savedAttempt.mode ?? 'standard';
        startButton.textContent = examSelect.disabled ? 'TIẾP TỤC' : 'BẮT ĐẦU';
    }

    async function validateStudentInfo() {
        if (cheatingLocked) return;
        const info = { mssv: studentIdInput.value.trim(), name: playerNameInput.value.trim(), className: playerClassSelect.value };
        verifiedIdentity = null;
        if (!info.mssv || !info.name || !info.className) {
            validationMessageDiv.textContent = 'Vui lòng nhập đầy đủ họ tên, mã số SV và chọn lớp.';
            validationMessageDiv.className = 'validation-error';
            startButton.disabled = true;
            return;
        }
        validationMessageDiv.textContent = 'Đang kiểm tra...'; validationMessageDiv.className = ''; startButton.disabled = true;
        const stillCurrent = () => info.name === playerNameInput.value.trim()
            && info.mssv === studentIdInput.value.trim() && info.className === playerClassSelect.value;
        try {
            const config = await getExamConfig(info);
            if (!stillCurrent() || cheatingLocked) return;
            antiCheatEnabled = Boolean(config.antiCheatEnabled);
            if (antiCheatEnabled && config.attempt?.lockRemainingMs > 0) { lockScreenAndReport(config.attempt.violation); return; }
            savedAttempt = config.attempt;
            syncActiveExam();
            capNhatMonDangChon();
            verifiedIdentity = config.identity;
            validationMessageDiv.textContent = '✓ Thông tin hợp lệ.';
            validationMessageDiv.className = 'validation-success';
            startButton.disabled = !monDangChon();
        } catch (error) {
            if (!stillCurrent() || cheatingLocked) return;
            validationMessageDiv.textContent = error.status ? `✗ ${error.message}` : 'Lỗi kết nối đến máy chủ.';
            validationMessageDiv.className = 'validation-error';
        }
    }

    async function startGame() {
        if (cheatingLocked) return;
        if (!verifiedIdentity) {
            validationMessageDiv.className = 'validation-error';
            validationMessageDiv.textContent = 'Thông tin chưa được xác thực. Vui lòng nhấn "KIỂM TRA" trước.';
            return;
        }
        const mon = monDangChon();
        if (!mon) {
            loadingStatus.style.color = '#dc3545';
            loadingStatus.textContent = 'Vui lòng chọn môn thi.';
            return;
        }

        // Điện thoại: vào toàn màn hình ngay trong thao tác chạm (trình duyệt chỉ cho phép lúc này)
        if (IS_MOBILE && antiCheatEnabled) vaoToanManHinh();

        startButton.disabled = true;
        loadingStatus.textContent = 'Đang tạo đề thi...'; loadingStatus.style.color = '#007bff';
        let data;
        try {
            const resumeId = savedAttempt?.status === 'active' ? savedAttempt.id : null;
            examSelect.disabled = true;
            data = await exam.start({ ...verifiedIdentity, mode: mon.ma_mon }, resumeId);
            if (data.status === 'active' && data.mode && data.mode !== mon.ma_mon) {
                examSelect.value = data.mode;
                capNhatMonDangChon();
            }
            if (cheatingLocked) return;
            if (antiCheatEnabled && data.status === 'invalidated') { thoatToanManHinh(); lockScreenAndReport(data.violation); return; }
            if (data.status === 'submitted') {
                showResultMessage(data.correct, data.total, data);
                showScreen(resultScreen);
                window._isEnding = true;
                thoatToanManHinh();
                return;
            }
        } catch (e) {
            thoatToanManHinh();
            syncActiveExam();
            if (e.code === 'EXAM_IDENTITY_MISMATCH') verifiedIdentity = null;
            const message = e.name === 'TypeError' || e.name === 'AbortError' ? 'Lỗi kết nối đến máy chủ.' : e.message;
            loadingStatus.textContent = '✗ ' + message; loadingStatus.style.color = '#dc3545';
            startButton.disabled = !verifiedIdentity;
            return;
        }

        attemptId = data.id;
        // Extension đọc mã bài thi này (xem lại bài nộp / đối chiếu kho câu hỏi)
        try { document.body.dataset.bduAttempt = data.id; } catch { /* DOM không bắt buộc */ }
        questions = data.questions.map(q => ({ question: q.text, options: optionKeys.map(key => q.options[key]) }));
        playerFullName = data.name; playerId = data.mssv; playerClass = data.className;
        const savedAnswers = data.answers.map(answer => optionKeys.indexOf(answer));
        // Khôi phục các câu đã làm (khi đăng nhập lại / F5 giữa giờ)
        userAnswers = questions.map((q, i) => {
            const chon = savedAnswers[i];
            if (chon === null || chon === undefined) return null;
            return { questionText: q.question, options: [...q.options], selectedOption: chon, userAnswerText: q.options[chon] };
        });
        // Câu đã chọn lúc server tắt mà chưa gửi được (giữ trong localStorage): khôi phục rồi gửi lại
        choGui = {};
        const cauCho = docChoGui();
        for (const k in cauCho) {
            const i = +k, c = cauCho[k];
            if (i >= 0 && i < questions.length && savedAnswers[i] == null && Number.isInteger(c) && c >= 0 && c < questions[i].options.length) {
                choGui[i] = c;
                userAnswers[i] = { questionText: questions[i].question, options: [...questions[i].options], selectedOption: c, userAnswerText: questions[i].options[c] };
            }
        }
        luuChoGui();
        if (Object.keys(choGui).length) guiCauCho();
        score = 0; // điểm chỉ biết sau khi nộp (server chấm)
        currentQuestionIndex = userAnswers.findIndex(a => a === null);
        if (currentQuestionIndex < 0) currentQuestionIndex = questions.length;
        timeLeft = Math.ceil(data.remainingMs / 1000); questionAnswered = false; quizFinished = false;
        isExamStarted = true;

        capNhatSoCauDaLam(); feedbackElement.textContent = '';
        showScreen(gameScreen);
        batHinhMo(); giuManHinhSang();
        if (antiCheatEnabled) { batBayNutBack(); ghiNhanKichThuocBanDau(); }
        if (timeLeft <= 0) { endGame(); return; }
        loadQuestion(); if (!window._isEnding) startTimer(data.remainingMs); playSound('bg');
        if (data.resumed || savedAttempt?.status === 'active') { feedbackElement.textContent = `Tiếp tục bài thi: đã làm ${userAnswers.filter(a => a).length}/${questions.length} câu`; feedbackElement.classList.remove('correct', 'wrong'); }
    }

    function startTimer(remainingMs) {
        clearInterval(timerInterval);
        const deadline = performance.now() + remainingMs;
        const hienThi = () => { const minutes = Math.floor(timeLeft / 60), seconds = timeLeft % 60; timerElement.textContent = `⏰ ${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`; };
        hienThi();
        timerInterval = setInterval(() => { timeLeft = Math.max(0, Math.ceil((deadline - performance.now()) / 1000)); hienThi(); if (timeLeft <= 0) endGame(); }, 250);
    }

    // ===== GỬI CÂU TRẢ LỜI CHẮC CHẮN TỚI SERVER =====
    // Server đơ / bị tắt giữa giờ: câu đã chọn được giữ trên máy (cả localStorage) và tự gửi lại mỗi 3 giây
    // cho tới khi server xác nhận. Trước đây gửi một lần rồi bỏ: màn hình báo đã làm 13 câu nhưng server chỉ có 3.
    let choGui = {};                 // chỉ số câu -> đáp án đã chọn, server chưa xác nhận
    let dangGuiCau = false, henGuiLai = null;
    function khoaChoGui() { return `bdu-inf0983-pending:${attemptId}`; }
    function luuChoGui() {
        try { if (Object.keys(choGui).length) localStorage.setItem(khoaChoGui(), JSON.stringify(choGui)); else localStorage.removeItem(khoaChoGui()); } catch { /* Browser support is optional. */ }
    }
    function docChoGui() { try { return JSON.parse(localStorage.getItem(khoaChoGui()) || '{}') || {}; } catch (e) { return {}; } }
    function bangMang(noiDung) {
        let b = document.getElementById('bangMang');
        if (!noiDung) { if (b) b.remove(); return; }
        if (!b) {
            b = document.createElement('div');
            b.id = 'bangMang';
            b.append(document.createElement('div'), practiceLink('Nộp bài và về trang ôn tập', submitAndReturnToPractice));
            document.body.appendChild(b);
        }
        b.firstElementChild.textContent = noiDung;
    }
    async function guiCauCho() {
        if (dangGuiCau || cheatingLocked) return;
        dangGuiCau = true; clearTimeout(henGuiLai);
        let loiMang = false;
        for (const k of Object.keys(choGui)) {
            if (cheatingLocked) break;
            try {
                const r = await exam.answer(attemptId, +k, choGui[k]);
                if (r.ok) delete choGui[k];
                else if (r.status >= 500 || r.status === 429 || r.status === 409) { loiMang = true; break; }
                else { console.log('Server không nhận câu', +k + 1, r.status); delete choGui[k]; }   // hết giờ / đã nộp: gửi lại vô ích
            } catch (e) { loiMang = true; break; }
        }
        luuChoGui();
        const n = Object.keys(choGui).length;
        if (!window._isEnding && !cheatingLocked) {
            if (n && loiMang) bangMang(`⚠️ Mất kết nối máy chủ: ${n} câu đã chọn đang được giữ trên máy này và sẽ tự gửi lại.`);
            else if (!n) bangMang('');
        }
        dangGuiCau = false;
        if (n && !cheatingLocked) henGuiLai = setTimeout(guiCauCho, loiMang ? 3000 : 0);
    }
    function luuTraLoi(index, chon) { choGui[index] = chon; luuChoGui(); guiCauCho(); }

    function loadQuestion() {
        if (window._isEnding || cheatingLocked) return;
        if (currentQuestionIndex >= questions.length) {
            endGame();
            return;
        }

        const q = questions[currentQuestionIndex];

        // Hiển thị nội dung câu hỏi
        questionText.textContent = q.question;

        // Hiển thị ảnh nếu câu hỏi có trường image
        const questionImage = document.getElementById("questionImage");

        if (q.image && q.image.trim() !== "") {
            questionImage.src = q.image.startsWith("/") ? q.image : "/static/" + q.image;
            questionImage.style.display = "block";
        } else {
            questionImage.style.display = "none";
            questionImage.src = "";
        }

        optionsContainer.innerHTML = '';
        // Chỉ chia sẻ nội dung và lựa chọn của tối đa 10 câu, không kèm dữ liệu tài khoản.
        optionsContainer.dataset.questionBatch = JSON.stringify(
            questions.slice(currentQuestionIndex, currentQuestionIndex + 10)
                .map(({ question, options }) => ({ question, choices: options }))
        );
        feedbackElement.textContent = '';
        questionCounter.textContent =
            `Câu: ${currentQuestionIndex + 1}/${questions.length}`;

        selectedOption = null;
        questionAnswered = false;

        q.options.forEach((option, index) => {

            const button = document.createElement('button');

            button.classList.add('option-button');

            button.textContent =
                `${String.fromCharCode(65 + index)}. ${option}`;

            button.addEventListener('click', () => selectOption(index, button));

            optionsContainer.appendChild(button);

        });
        vuaKhungCauHoi();
        if (q.image && q.image.trim() !== "" && !questionImage.complete) questionImage.onload = vuaKhungCauHoi;
    }

    // Câu hỏi / đáp án dài: thu nhỏ chữ (24px -> tối thiểu 16px), rồi thu nhỏ hình, để thấy đủ A-D mà không phải cuộn.
    // Vẫn không vừa thì hiện thanh cuộn rõ ràng + nhắc "kéo xuống". Điện thoại cuộn cả trang nên bỏ qua.
    function vuaKhungCauHoi() {
        const khung = document.getElementById('questionContainer');
        const hinh = document.getElementById('questionImage');
        const nutDapAn = Array.from(optionsContainer.querySelectorAll('.option-button'));
        khung.scrollTop = 0;
        khung.classList.remove('con-cuon');
        hinh.style.maxHeight = '';
        // Nút đáp án có transition:all -> cỡ chữ đổi từ từ, đo ngay sẽ sai. Tắt transition trong lúc tính.
        nutDapAn.forEach(b => b.style.transition = 'none');
        requestAnimationFrame(() => nutDapAn.forEach(b => b.style.transition = ''));
        const datCo = (co) => {
            questionText.style.fontSize = co + 'px';
            nutDapAn.forEach(b => { b.style.fontSize = co + 'px'; b.style.padding = co >= 20 ? '' : '10px 12px'; });
        };
        optionsContainer.classList.remove('single-column');
        if (boCucDiDong.matches) {
            questionText.style.fontSize = '';
            nutDapAn.forEach(b => { b.style.fontSize = ''; b.style.padding = ''; });
            return;
        }
        let coChu = 24;
        datCo(coChu);
        // Đo trước khi ngắt dòng để cả bốn đáp án dùng cùng một bố cục.
        nutDapAn.forEach(b => b.style.whiteSpace = 'nowrap');
        const quaRong = () => nutDapAn.some(b => b.scrollWidth > b.clientWidth);
        if (quaRong()) {
            optionsContainer.classList.add('single-column');
            while (coChu > 18 && quaRong()) datCo(--coChu);
        }
        nutDapAn.forEach(b => b.style.whiteSpace = '');
        const tran = () => khung.scrollHeight > khung.clientHeight + 1;
        while (coChu > 16 && tran()) datCo(--coChu);
        if (hinh.style.display !== 'none') {
            for (let cao = 240; cao >= 120 && tran(); cao -= 20) hinh.style.maxHeight = cao + 'px';
        }
        if (tran()) khung.classList.add('con-cuon');
    }

    const boCucDiDong = window.matchMedia('(max-width: 760px), (pointer: coarse)');
    boCucDiDong.addEventListener('change', () => {
        if (gameScreen.classList.contains('active')) vuaKhungCauHoi();
    });

    function selectOption(selectedIndex, button) { if (questionAnswered || window._isEnding || cheatingLocked) return; selectedOption = selectedIndex; document.querySelectorAll('.option-button').forEach(btn => btn.classList.remove('selected')); button.classList.add('selected'); checkAnswer(); }

    function capNhatSoCauDaLam() { scoreDisplay.textContent = `📝 Đã làm: ${userAnswers.filter(a => a && a.selectedOption !== null).length}/${questions.length}`; }

    // Không tô màu đúng/sai, không báo "Chính xác/Sai rồi": chỉ ghi nhận lựa chọn rồi sang câu tiếp theo.
    // Máy trạm không có đáp án đúng; server chấm khi nộp bài.
    function checkAnswer() {
        if (selectedOption === null || questionAnswered) return;
        questionAnswered = true;
        const q = questions[currentQuestionIndex];
        userAnswers[currentQuestionIndex] = { questionText: q.question, options: [...q.options], selectedOption: selectedOption, userAnswerText: q.options[selectedOption] };
        luuTraLoi(currentQuestionIndex, selectedOption);
        document.querySelectorAll('.option-button').forEach(btn => btn.classList.add('disabled'));
        feedbackElement.classList.remove('correct', 'wrong');
        feedbackElement.textContent = '';
        capNhatSoCauDaLam();
        setTimeout(() => { currentQuestionIndex++; loadQuestion(); }, 600);
    }

    async function submitFinalResult() {
        const answers = userAnswers.map(a => a?.selectedOption ?? null);
        for (let lan = 1; ; lan++) {
            try {
                const r = await exam.finish(attemptId, answers);
                if (r.status < 500 && r.status !== 429) {
                    const body = await r.json();
                    if (r.ok) {
                        ketQuaServer = body.data;
                        score = ketQuaServer.correct ?? 0;
                        choGui = {}; luuChoGui(); clearTimeout(henGuiLai); bangMang('');
                        return { ok: true };
                    }
                    bangMang('');
                    return { ok: false, message: body.message || 'Máy chủ không nhận bài nộp' };
                }
            } catch (e) { console.log('Lỗi gửi kết quả:', e); }
            bangMang(`⏳ Đang nộp bài: chưa kết nối được máy chủ (lần ${lan}), tự thử lại sau 3 giây.`);
            await new Promise(resolve => setTimeout(resolve, 3000));
        }
    }
    let ketQuaServer = null;

    async function endGame() {
        if (window._isEnding || cheatingLocked) return;
        window._isEnding = true;

        clearInterval(timerInterval);
        document.getElementById('submitConfirmation')?.remove();
        if (sounds.bg) sounds.bg.pause();
        thoatToanManHinh(); thaManHinh();

        // Hoàn thiện dữ liệu cho những câu chưa trả lời
        for (let i = 0; i < questions.length; i++) {
            if (!userAnswers[i]) {
                userAnswers[i] = {
                    questionText: questions[i].question,
                    options: [...questions[i].options],
                    selectedOption: null,
                    userAnswerText: null
                };
            }
        }

        const nop = await submitFinalResult();
        if (!nop.ok) {
            // Chỉ hiện điểm sau khi máy chủ ghi nhận bài nộp.
            finalScoreElement.textContent = '⚠️ Máy chủ chưa ghi nhận bài nộp';
            resultMessageElement.textContent = `${nop.message}. Hãy báo giám thị (MSSV ${playerId}). Câu trả lời của bạn vẫn còn lưu trên máy chủ.`;
            showScreen(resultScreen);
            return;
        }

        if (ketQuaServer.status === 'invalidated') {
            lockScreenAndReport(ketQuaServer.violation);
            return;
        }

        showResultMessage(score, questions.length, ketQuaServer);
        showScreen(resultScreen);
    }

    function showExamReview({ review, total, answered, correct }) {
        if (!review?.length) return;
        const panel = document.getElementById('examReview');
        const list = document.getElementById('reviewList');
        const filter = panel.querySelector('input');
        document.getElementById('reviewCounts').textContent =
            `${correct} đúng · ${answered - correct} sai · ${total - answered} chưa trả lời`;
        filter.parentElement.hidden = correct === total;

        function renderQuestions() {
            const items = document.createDocumentFragment();
            review.forEach(({ text, options, selectedAnswer, correctAnswer }, index) => {
                const isCorrect = selectedAnswer === correctAnswer;
                if (filter.checked && isCorrect) return;
                const item = document.createElement('article');
                const heading = document.createElement('strong');
                const status = !selectedAnswer ? 'Chưa trả lời' : isCorrect ? 'Đúng' : 'Sai';
                heading.className = !selectedAnswer ? 'blank' : isCorrect ? 'correct' : 'wrong';
                heading.textContent = `Câu ${index + 1} · ${status}`;
                const question = document.createElement('p');
                question.style.whiteSpace = 'pre-line';
                question.textContent = text;
                item.append(heading, question);
                if (selectedAnswer && !isCorrect) {
                    const choice = document.createElement('p');
                    choice.className = 'wrong';
                    choice.textContent = `Bạn chọn: ${selectedAnswer}. ${options[selectedAnswer]}`;
                    item.append(choice);
                }
                const answer = document.createElement('p');
                answer.className = 'correct';
                answer.textContent = `${isCorrect ? 'Bạn chọn đúng' : 'Đáp án đúng'}: ${correctAnswer}. ${options[correctAnswer]}`;
                item.append(answer);
                items.append(item);
            });
            list.replaceChildren(items);
            list.scrollTop = 0;
        }

        filter.checked = false;
        filter.onchange = renderQuestions;
        renderQuestions();
        panel.hidden = false;
    }

    function showResultMessage(correctCount, total, result) {
        showExamReview(result);
        finalScoreElement.textContent = `Tổng điểm: ${correctCount} / ${total}`;
        const coDiem = Number.isFinite(result.diem) && Number.isFinite(result.diem_dat);
        if (coDiem) finalScoreElement.textContent += ` (${result.diem}/10)`;
        const ranking = document.getElementById('rankingResult');
        ranking.textContent = `+${correctCount} điểm xếp hạng`;
        exam.leaderboard().then(rows => {
            const me = rows.find(row => row.mine);
            if (me) ranking.textContent += ` · Tổng ${me.points} điểm · Hạng ${me.rank}`;
        }).catch(() => { /* Bài đã nộp thành công dù bảng xếp hạng chưa tải được. */ });
        if (coDiem) {
            resultMessageElement.textContent = result.dat
                ? `✅ ĐẠT YÊU CẦU (từ ${result.diem_dat}/10).`
                : `❌ CHƯA ĐẠT (cần từ ${result.diem_dat}/10). Bạn có thể thi lại ở đợt thi sau.`;
            if (result.dat && correctCount / total >= 0.7) triggerConfetti();
        } else {
            const percent = (correctCount / total) * 100;
            let message = '';
            if (percent >= 80) message = 'Xuất sắc! 🎉';
            else if (percent >= 60) message = 'Khá tốt! 👍';
            else if (percent >= 40) message = 'Cố gắng hơn nữa! 💪';
            else message = 'Cần ôn tập lại! 📚';
            resultMessageElement.textContent = message;
            if (percent >= 70) triggerConfetti();
        }
    }

    function triggerConfetti() { const gameContainer = document.getElementById('gameContainer'); for (let i = 0; i < 50; i++) { const confetti = document.createElement('div'); confetti.classList.add('confetti'); confetti.style.left = `${Math.random() * 100}%`; confetti.style.top = `${Math.random() * 100}%`; confetti.style.backgroundColor = `hsl(${Math.random() * 360}, 100%, 70%)`; confetti.style.setProperty('--x', `${(Math.random() - 0.5) * 500}px`); confetti.style.setProperty('--y', `${Math.random() * 500 + 200}px`); confetti.style.setProperty('--rot', `${Math.random() * 720}deg`); gameContainer.appendChild(confetti); setTimeout(() => { if (confetti && confetti.parentNode) confetti.parentNode.removeChild(confetti); }, 3000); } }

    // Hộp xác nhận trong trang: confirm() của hệ thống làm điện thoại mất focus => bị tính là rời cửa sổ thi
    function hoiXacNhan(noiDung) {
        return new Promise(resolve => {
            const hop = document.createElement('div');
            hop.className = 'hop-xac-nhan';
            hop.id = 'submitConfirmation';
            hop.innerHTML = '<div><div class="nd"></div><button class="nut-dong-y">Nộp bài</button><button class="nut-huy">Làm tiếp</button></div>';
            hop.querySelector('.nd').textContent = noiDung;
            const dong = (kq) => { hop.remove(); resolve(kq); };
            hop.querySelector('.nut-dong-y').onclick = () => dong(true);
            hop.querySelector('.nut-huy').onclick = () => dong(false);
            hop.firstElementChild.append(practiceLink('Nộp bài và về trang ôn tập', submitAndReturnToPractice));
            document.body.appendChild(hop);
        });
    }

    document.getElementById('submitButton').addEventListener('click', async () => {
        if (window._isEnding || cheatingLocked || document.getElementById('submitConfirmation')) return;
        if (!quizFinished && currentQuestionIndex < questions.length) {
            if (!(await hoiXacNhan("Bạn chưa làm hết câu. Bạn có chắc muốn nộp bài?"))) return;
        }
        endGame();
    });

    startButton.addEventListener('click', startGame);
    checkInfoButton.addEventListener('click', validateStudentInfo);
    examSelect.addEventListener('change', capNhatMonDangChon);
    for (const link of document.querySelectorAll('.practice-return')) {
        link.href = PRACTICE_PATH;
        link.addEventListener('click', event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            leaving = true;
        });
    }
    function resetValidation() {
        verifiedIdentity = null;
        startButton.disabled = true;
        validationMessageDiv.textContent = '';
    }
    playerNameInput.addEventListener('input', () => {
        nameEdited = true;
        resetValidation();
    });
    studentIdInput.addEventListener('input', resetValidation);
    playerClassSelect.addEventListener('change', resetValidation);
    loadMonThi();
    window.addEventListener('load', () => showScreen(startScreen));
    // Chặn menu nhấn giữ (lưu hình, sao chép, Google Lens...) và kéo thả
    document.addEventListener('contextmenu', e => { if (antiCheatEnabled) e.preventDefault(); });
    document.addEventListener('dragstart', e => { if (antiCheatEnabled) e.preventDefault(); });

    // ===== BẢO MẬT NÂNG CAO =====
    let isExamStarted = false, cheatingLocked = false;

    let leaving = false;
    const violationMessages = {
        hidden: IS_MOBILE ? 'Thoát / chuyển sang ứng dụng khác' : 'Chuyển tab / thu nhỏ trình duyệt',
        blur: IS_MOBILE ? 'Rời khỏi cửa sổ thi (thông báo / cửa sổ nổi / ứng dụng khác)' : 'Rời khỏi cửa sổ thi',
        devtools: 'Mở DevTools (thay đổi kích thước)',
        'split-screen': 'Chia đôi màn hình / thu nhỏ cửa sổ thi',
        fullscreen: 'Thoát chế độ toàn màn hình',
        back: 'Nhấn nút Quay lại (Back)',
        shortcut: 'Dùng phím tắt bị cấm'
    };

    async function reportViolation(id, violation) {
        for (;;) {
            try {
                await exam.block(id, violation);
                return;
            } catch (error) {
                if (error.status && error.status < 500 && error.status !== 429) {
                    console.log('Không thể gửi báo cáo gian lận:', error);
                    return;
                }
                await new Promise(resolve => setTimeout(resolve, 3000));
            }
        }
    }

    function lockScreenAndReport(violation, reason = violationMessages[violation], report = false) {
        if (cheatingLocked) return;
        cheatingLocked = true;
        const pendingReport = report ? reportViolation(attemptId, violation) : null;
        clearInterval(timerInterval);
        clearTimeout(henGuiLai);
        if (attemptId) { choGui = {}; luuChoGui(); }
        document.getElementById('submitConfirmation')?.remove();
        bangMang('');
        if (sounds.bg) sounds.bg.pause();
        thoatToanManHinh();
        thaManHinh();

        const overlay = document.createElement('div');
        overlay.className = 'cheating-overlay';
        overlay.setAttribute('role', 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'cheating-title');
        overlay.setAttribute('aria-describedby', 'cheating-details');
        overlay.innerHTML = '<div id="cheating-title"></div><div id="cheating-details"></div><div class="cheating-actions"><button type="button">Tải lại trang</button></div>';
        overlay.children[0].textContent = `🚨 PHÁT HIỆN GIAN LẬN: ${reason || violationMessages.shortcut} 🚨`;
        overlay.children[1].textContent = `HỆ THỐNG ĐÃ KHÓA. BẠN BỊ CẤM ${lockSeconds} GIÂY.`;
        const reloadButton = overlay.querySelector('button');
        reloadButton.onclick = async () => {
            await pendingReport;
            location.reload();
        };
        overlay.querySelector('.cheating-actions').append(practiceLink('Về trang ôn tập', async () => {
            await pendingReport;
            returnToPractice();
        }));
        document.getElementById('gameContainer').inert = true;
        document.getElementById('ui-controls').inert = true;
        document.body.appendChild(overlay);
        reloadButton.focus({ preventScroll: true });
    }

    function viPham(violation, reason) {
        if (!antiCheatEnabled || cheatingLocked || window._isEnding || leaving) return;
        lockScreenAndReport(violation, reason, true);
    }

    // Trên điện thoại chỉ xét khi đang thi: trước giờ thi, bàn phím ảo / hộp chọn lớp của hệ thống
    // cũng làm trang mất focus và gây cấm oan.
    function boQuaTruocGioThi() { return !antiCheatEnabled || (IS_MOBILE && !isExamStarted); }

    document.addEventListener("visibilitychange", function () {
        if (boQuaTruocGioThi()) return;
        // Điện thoại: chuyển ứng dụng, về màn hình chính, mở đa nhiệm, tắt màn hình
        if (document.hidden) viPham('hidden');
    });

    window.addEventListener("blur", function () {
        if (boQuaTruocGioThi()) return;
        // Điện thoại: kéo thanh thông báo, mở bong bóng chat / cửa sổ nổi, chạm sang ứng dụng chia đôi màn hình
        viPham('blur');
    });

    // Máy tính: phát hiện DevTools qua chênh lệch kích thước.
    // Điện thoại không có DevTools, và thanh địa chỉ / bàn phím ảo làm chênh lệch này => báo nhầm, nên bỏ qua.
    setInterval(function () {
        if (!antiCheatEnabled) return;
        if (IS_MOBILE) { kiemTraKichThuocMobile(); return; }
        if (cheatingLocked || window._isEnding) return;
        const threshold = 160;
        if (window.outerWidth - window.innerWidth > threshold || window.outerHeight - window.innerHeight > threshold) {
            viPham('devtools');
        }
    }, 1000);

    // ----- Điện thoại: chia đôi màn hình / cửa sổ thu nhỏ (vùng hiển thị giảm mạnh so với lúc bắt đầu) -----
    let kichThuocLonNhat = { doc: 0, ngang: 0 }, soLanNhoBatThuong = 0;
    function huongManHinh() { return screen.width > screen.height ? 'ngang' : 'doc'; }
    function dienTichHienThi() { return document.documentElement.clientWidth * document.documentElement.clientHeight; } // không đổi khi phóng to bằng 2 ngón
    function ghiNhanKichThuocBanDau() { kichThuocLonNhat = { doc: 0, ngang: 0 }; kichThuocLonNhat[huongManHinh()] = dienTichHienThi(); }
    function kiemTraKichThuocMobile() {
        if (!isExamStarted || cheatingLocked || window._isEnding) return;
        const huong = huongManHinh(), dt = dienTichHienThi();
        if (dt >= kichThuocLonNhat[huong]) { kichThuocLonNhat[huong] = dt; soLanNhoBatThuong = 0; return; }
        // Cần 2 lần kiểm tra liên tiếp để tránh báo nhầm lúc đang xoay màn hình
        if (dt < kichThuocLonNhat[huong] * 0.7) { if (++soLanNhoBatThuong >= 2) viPham('split-screen'); }
        else soLanNhoBatThuong = 0;
    }

    // ----- Điện thoại: toàn màn hình (Android; iPhone không hỗ trợ nên bỏ qua) -----
    let daVaoToanManHinh = false;
    function vaoToanManHinh() {
        const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
        if (!req) return;
        try { const p = req.call(el, { navigationUI: 'hide' }); if (p && p.catch) p.catch(() => { }); } catch { /* Browser support is optional. */ }
    }
    function thoatToanManHinh() {
        if (!(document.fullscreenElement || document.webkitFullscreenElement)) return;
        daVaoToanManHinh = false;
        try { const p = (document.exitFullscreen || document.webkitExitFullscreen).call(document); if (p && p.catch) p.catch(() => { }); } catch { /* Browser support is optional. */ }
    }
    function xuLyDoiToanManHinh() {
        if (!antiCheatEnabled) return;
        const dangFull = !!(document.fullscreenElement || document.webkitFullscreenElement);
        if (dangFull) { daVaoToanManHinh = true; ghiNhanKichThuocBanDau(); return; }
        if (daVaoToanManHinh && isExamStarted && IS_MOBILE) { daVaoToanManHinh = false; viPham('fullscreen'); }
    }
    document.addEventListener('fullscreenchange', xuLyDoiToanManHinh);
    document.addEventListener('webkitfullscreenchange', xuLyDoiToanManHinh);

    // ----- Nút / cử chỉ Quay lại (Back) trong lúc thi -----
    function batBayNutBack() { try { history.pushState({ dangThi: true }, '', location.href); } catch { /* Browser support is optional. */ } }
    window.addEventListener('popstate', function () {
        if (!antiCheatEnabled || !isExamStarted || window._isEnding || cheatingLocked) return;
        batBayNutBack();
        viPham('back');
    });

    // ----- Giữ màn hình sáng: điện thoại tự tắt màn hình sẽ bị tính là rời khỏi bài thi -----
    let wakeLock = null, videoGiuSang = null, canvasGiuSang = null;
    async function giuManHinhSang() {
        if (!IS_MOBILE) return;
        try { if ('wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); return; } } catch { /* Browser support is optional. */ }
        // http qua mạng LAN không có Wake Lock API => phát một video ẩn, tắt tiếng để màn hình không tự tắt
        try {
            canvasGiuSang = document.createElement('canvas'); canvasGiuSang.width = canvasGiuSang.height = 2;
            const ctx = canvasGiuSang.getContext('2d');
            const ve = () => { ctx.fillStyle = `rgb(${Math.random() * 255 | 0},0,0)`; ctx.fillRect(0, 0, 2, 2); };
            ve(); canvasGiuSang._timer = setInterval(ve, 1000);
            videoGiuSang = document.createElement('video');
            videoGiuSang.muted = true; videoGiuSang.playsInline = true; videoGiuSang.setAttribute('playsinline', ''); videoGiuSang.loop = true;
            videoGiuSang.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0.01;bottom:0;left:0;pointer-events:none;';
            videoGiuSang.srcObject = canvasGiuSang.captureStream(1);
            document.body.appendChild(videoGiuSang);
            await videoGiuSang.play();
        } catch (e) { console.log('Không giữ được màn hình sáng:', e); }
    }
    function thaManHinh() {
        try { if (wakeLock) wakeLock.release(); } catch { /* Browser support is optional. */ }
        wakeLock = null;
        if (videoGiuSang) { videoGiuSang.pause(); videoGiuSang.remove(); videoGiuSang = null; }
        if (canvasGiuSang) { clearInterval(canvasGiuSang._timer); canvasGiuSang = null; }
    }

    // ----- Hình mờ MSSV + họ tên + giờ: trình duyệt không phát hiện được thao tác chụp màn hình
    //       bằng phím cứng điện thoại, nên ảnh chụp bị phát tán sẽ truy ra người chụp -----
    function veHinhMo() {
        const el = document.getElementById('hinhMo'); if (!el) return;
        const now = new Date();
        const gio = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${now.getDate()}/${now.getMonth() + 1}`;
        const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="170"><g transform="rotate(-25 160 85)" fill="rgba(200,0,0,0.13)" font-family="Arial,sans-serif" font-size="15" font-weight="bold" text-anchor="middle">`
            + `<text x="160" y="75">${esc(playerId)} - ${esc(playerFullName)}</text><text x="160" y="97">${esc(playerClass)} - ${gio}</text></g></svg>`;
        el.style.backgroundImage = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
    }
    function batHinhMo() {
        if (!document.getElementById('hinhMo')) { const d = document.createElement('div'); d.id = 'hinhMo'; document.body.appendChild(d); }
        veHinhMo();
        setInterval(veHinhMo, 30000);
    }

    document.addEventListener("keydown", function (e) {
        if (!antiCheatEnabled || window._isEnding || e.target.closest?.('.cheating-overlay button, .cheating-overlay a')) return;
        if (cheatingLocked) {
            if (e.key !== 'Tab') e.preventDefault();
            return;
        }
        const bannedKeys = ["F12", "I", "U", "T", "N"];
        const phim = (e.key || '').length === 1 ? e.key.toUpperCase() : e.key;  // Ctrl+u cho e.key = "u" (chữ thường)
        if (phim === "F12" || (e.ctrlKey && bannedKeys.includes(phim)) || (e.altKey && phim === "Tab")) {
            e.preventDefault();
            viPham('shortcut', "Dùng phím tắt bị cấm (" + e.key + ")");
        }
    });

    document.addEventListener("copy", e => { if (antiCheatEnabled) e.preventDefault(); });
    document.addEventListener("paste", e => { if (antiCheatEnabled) e.preventDefault(); });
    document.addEventListener("cut", e => { if (antiCheatEnabled) e.preventDefault(); });


    // ================== PHÁT HIỆN REFRESH / ĐÓNG TAB ==================

    window.addEventListener('beforeunload', () => {
        const returningToPractice = leaving;
        leaving = true;
        if (isExamStarted && !window._isEnding && !cheatingLocked && !returningToPractice) void exam.reload(attemptId).catch(() => {});
    });


}
