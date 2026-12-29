// ISOLATED world: doc ca bo cau hoi (do main.js bat tu /start_exam va gui qua
// attribute data-acbypass-exam), goi AI theo lo 10 cau, cache ket qua, va click
// dap an ngay khi cau hien len. Dung gui khi co loi de tranh lap chi phi API.

(() => {
    if (window.__acbyp_autofill) return;
    window.__acbyp_autofill = true;

    const cfg = { enabled: true, auto: false, delay: 400, cheDo: 'batch10' };
    let loiGui = '';
    // ---- LOG: gui su kien ve background (background nhan + luu, popup tai file) ----
    // SW chet giua gio thi sendMessage tra loi loi; khong bao gio de log lam gan
    // pipeline. Chi tiet rut gon de file log doc duoc.
    function ghiLog(ten, chiTiet = '') {
        try {
            chrome.runtime.sendMessage({ loai: 'ghi-log', ten, chiTiet: String(chiTiet).slice(0, 3000) })
                .catch(() => { });
        } catch (e) { }
    }
    const choPhepGui = () => cfg.enabled && cfg.auto && !loiGui;
    function dungKhiLoi(error = '') {
        // Lỗi vĩnh viễn (khóa API hết hạn / hết tiền) mới dừng pipeline.
        // Lỗi tạm thời (429, mạng, JSON sai) -> retry với backoff, không tắt.
        if (loiGui) return;
        const http = String(error).match(/DeepSeek HTTP (\d{3})\b/);
        const ma = http ? Number(http[1]) : 0;
        const laVinhVien = ma === 401 || ma === 402 || /API key/i.test(String(error));
        if (laVinhVien) {
            const lyDo = { 401: 'Kiểm tra khóa API', 402: 'Kiểm tra số dư' };
            loiGui = `HTTP ${http[1]} · ${lyDo[ma] || 'Đã dừng'}`;
            console.warn('Dừng gửi API (vĩnh viễn).', loiGui);
            ghiLog('DUNG VINH VIEN', String(error));
        }
        return laVinhVien;
    }
    // Bật Auto (hoặc bật lại tiện ích) phải được thử lại từ đầu, kể cả khi pipeline
    // đã dừng vì lỗi API hoặc vì trước đó Auto đang tắt. Nếu không reset, bật Auto
    // lúc đang làm câu 1 sẽ không có tác dụng cho tới khi tải lại trang.
    function batLaiPipeline() {
        loiGui = '';
        if (!daLayCaBo) return docCaBo();
        if (!choPhepGui()) return;
        if (cfg.cheDo === 'batch10') xuLyLoTiepTheo();
        else tuTraLoi(); // tung-cau: gọi ngay, không chờ nhịp poll 500ms
    }

    const capNhatCfg = (r) => {
        cfg.enabled = r.enabled !== false;
        cfg.auto = !!r.autoSolve;
        cfg.delay = typeof r.answerDelay === 'number' ? r.answerDelay : 400;
        cfg.cheDo = r.cheDo === 'tung-cau' ? 'tung-cau' : 'batch10';
        daDocCauHinh = true;
        docCaBo();
        capNhatLog();
    };
    chrome.storage.onChanged.addListener((c, area) => {
        if (area !== 'local') return;
        if (!['enabled', 'autoSolve', 'answerDelay', 'cheDo'].some(key => key in c)) return;
        const truocDo = { enabled: cfg.enabled, auto: cfg.auto, cheDo: cfg.cheDo };
        if ('enabled' in c) cfg.enabled = c.enabled.newValue !== false;
        if ('autoSolve' in c) cfg.auto = !!c.autoSolve.newValue;
        if ('answerDelay' in c) cfg.delay = typeof c.answerDelay.newValue === 'number' ? c.answerDelay.newValue : 400;
        if ('cheDo' in c) cfg.cheDo = c.cheDo.newValue === 'tung-cau' ? 'tung-cau' : 'batch10';
        // Chỉ khi người dùng bật/thay đổi chế độ. Việc lưu lại đúng giá trị cũ (vd. popup tự
        // lưu enabled: true) không được làm pipeline chạy lại sau khi nó đã dừng vì lỗi API.
        const moiHoatDong = cfg.enabled && cfg.auto;
        const vuaHoatDong = (truocDo.enabled && truocDo.auto) === false && moiHoatDong;
        if (vuaHoatDong || (moiHoatDong && cfg.cheDo !== truocDo.cheDo)) batLaiPipeline();
        else if (cfg.enabled && !truocDo.enabled) docCaBo();
        capNhatLog();
    });

    // Một bản ghi cho mỗi câu duy nhất. danhSachCau giữ cả các lần lặp và thứ tự lựa chọn.
    const cache = new Map();
    let daDocCauHinh = false, daLayCaBo = false, dangDoc = false;
    let loiDinhDang = '';
    let danhSachCau = [];
    const chuanHoa = text => String(text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
    const khoaCau = text => chuanHoa(text).toLowerCase();

    function taoBanGhiCau(q) {
        if (!q || !chuanHoa(q.question) || !Array.isArray(q.options) || !q.options.length) return null;
        const options = q.options.map(String);
        const image = String(q.image ?? '').trim();
        const id = JSON.stringify([khoaCau(q.question), image, options.map(chuanHoa).sort()]);
        if (!cache.has(id)) {
            const item = { id, cauHoi: q.question, dapAn: options, image };
            cache.set(id, { item, answer: null, cached: false });
        }
        return { record: cache.get(id), options };
    }

    async function docCaBo() {
        if (!daDocCauHinh || !cfg.enabled || daLayCaBo || dangDoc) return;
        const raw = document.documentElement.getAttribute('data-acbypass-exam');
        if (!raw) {
            loiDinhDang = '';
            capNhatLog();
            return;
        }
        loiDinhDang = '';
        dangDoc = true;
        try {
            let duLieuDe;
            try { duLieuDe = JSON.parse(raw); } catch {
                loiDinhDang = 'Không đọc được dữ liệu đề';
                return;
            }
            if (!Array.isArray(duLieuDe) || !duLieuDe.length) {
                loiDinhDang = Array.isArray(duLieuDe) ? 'Đề trống' : 'Dữ liệu đề sai định dạng';
                return;
            }
            cache.clear();
            danhSachCau = duLieuDe.map(taoBanGhiCau);
            const records = [...cache.values()];
            if (!records.length) {
                loiDinhDang = 'Câu hỏi sai định dạng';
                return;
            }
        const result = await chrome.runtime.sendMessage({
                loai: 'luu-de', cauHoi: records.map(r => r.item)
            });
            if (!result?.ok || !Array.isArray(result.answers) || result.answers.length !== records.length) {
                return dungKhiLoi('bank');
            }
            records.forEach((r, i) => {
                const answer = result.answers[i];
                if (answer && r.item.dapAn.some(opt => chuanHoa(opt) === answer)) {
                    r.answer = answer;
                    r.cached = true;
                }
            });
            daLayCaBo = true;
            ghiLog('DE NHAN', `tong=${cache.size} cau · kho da co ${records.filter(r => r.cached).length} dap an · cheDo=${cfg.cheDo}`);
        } catch {
            return dungKhiLoi('worker');
        } finally {
            dangDoc = false;
            capNhatLog();
        }
        if (cfg.cheDo === 'batch10') xuLyLoTiepTheo();
        tuTraLoi();
    }
    // ============ PIPELINE: LO 10 CAU / 1 REQUEST ============
    const LO_CAU = 10;
    let dangGuiLo = 0;
    let conCauChoLoSau = false;

    async function xuLyLoTiepTheo() {
        if (!daLayCaBo || dangGuiLo || !choPhepGui() || cfg.cheDo !== 'batch10') return;
        const choGoi = [...cache.values()].filter(r => !r.answer && !dangHoiMot.has(r));
        if (!choGoi.length) return;

        const loCauHienTai = choGoi.slice(0, LO_CAU);
        dangGuiLo = loCauHienTai.length;
        capNhatLog();
        conCauChoLoSau = false;
        ghiLog('BATCH GUI', `so cau=${loCauHienTai.length}\n${loCauHienTai.map((r, i) => `${i + 1}. ${chuanHoa(r.item.cauHoi).slice(0, 120)}`).join('\n')}`);
        try {
            const payload = loCauHienTai.map(r => r.item);
            const phanHoi = await chrome.runtime.sendMessage({ loai: 'hoi-llm-batch', cauHoi: payload });
            // Loi hoi-lam-batch: nhung ket qua dung thi nap, phan tu sai (chu rong)
            // thi giu lai cho lo ke. Chi hang loat toi dau khi khong co cau nao moi.
            if (!phanHoi?.ok || !Array.isArray(phanHoi.traLoi)) {
                throw new Error(phanHoi?.error || 'Phản hồi không hợp lệ');
            }
            let soCauMoi = 0;
            loCauHienTai.forEach((r, i) => {
                const chuCai = phanHoi.traLoi[i];
                if (!/^[A-D]$/.test(chuCai || '')) {
                    ghiLog('BATCH: CAU CHUA DUOC TRA LOI', `${i + 1}. ${chuanHoa(r.item.cauHoi).slice(0, 100)}`);
                    return; // giu lai, lo ke co the thu lai
                }
                const dap = r.item.dapAn['ABCD'.indexOf(chuCai)];
                if (!dap) return;
                r.answer = chuanHoa(dap);
                soCauMoi++;
            });
            ghiLog('BATCH KQ', `moi=${soCauMoi}/${loCauHienTai.length} · con lai ${choGoi.length - soCauMoi}`);
            if (!soCauMoi) {
                // Co the mot minh ca lo deu loi (LLM day ca lo? 429? JSON cut?) -> retry backoff
                throw new Error('Batch không tiến triển');
            }
            soLanThuBatch = 0;
            conCauChoLoSau = choGoi.length > LO_CAU;
        } catch (e) {
            const error = String(e && e.message || e);
            // Lỗi vĩnh viễn -> dung. Lỗi tạm thời -> retry backoff, toi da 6 lan.
            if (dungKhiLoi(error)) { /* da dung */ }
            else if (++soLanThuBatch >= 6) {
                loiGui = `Lỗi lặp lại: ${error.slice(0, 60)}`;
                ghiLog('DUNG SAU 6 LAN THU', error);
            } else {
                const delayMs = 2000 * 2 ** soLanThuBatch;
                ghiLog('BATCH LOI - THU LAI', `lan ${soLanThuBatch}/6 sau ${delayMs}ms · ${error}\nlo bat dau: "${chuanHoa(loCauHienTai[0].item.cauHoi).slice(0, 80)}"`);
                dangGuiLo = 0;
                capNhatLog();
                setTimeout(xuLyLoTiepTheo, delayMs);
                return;
            }
        } finally {
            dangGuiLo = 0;
            capNhatLog();
        }
        // Kết quả lô vừa về -> click câu đang hiện ngay (không chờ nhịp poll 500ms),
        // rồi mới lên lịch lô kế tiếp để lời gọi lô kế tiếp không bị chặn bởi dangGuiLo.
        if (conCauChoLoSau && choPhepGui()) setTimeout(xuLyLoTiepTheo, 200);
        if (choPhepGui()) tuTraLoi();
    }
    let soLanThuBatch = 0;

    // ============ TU DONG TRA LOI CAU DANG HIEN ============
    function layCauHien() {
        const el = document.getElementById('questionText');
        return el ? (el.textContent || '').trim() : '';
    }

    function layNutDapAn() {
        return [...document.querySelectorAll('#optionsContainer .option-button')];
    }

    function manHinhThi() {
        return document.getElementById('gameScreen')?.classList.contains('active');
    }

    let nutDaClickCho = null;
    const dangHoiMot = new Set(); // cac cau chua co ket qua tung-cau

    // Mỗi tab chỉ gửi số lượng và trạng thái cho popup đang mở.
    const kenhPopup = new Set();
    function tinhTrangDe() {
        if (loiDinhDang) return loiDinhDang;
        // Không đưa nội dung tùy ý từ trang vào log của tiện ích.
        switch (document.documentElement.getAttribute('data-acbypass-exam-status')) {
            case 'loading': return 'Đang nhận đề từ trang';
            case 'missing': return 'Thiếu danh sách câu hỏi';
            case 'empty': return 'Đề trống';
            case 'unreadable': return 'Không đọc được dữ liệu đề';
            case 'network': return 'Lỗi kết nối khi tải đề';
            case 'received': return 'Chưa đọc được đề đã nhận';
            default: return manHinhThi() && layCauHien() ? 'Đã vào bài · Chưa nhận đề' : '';
        }
    }
    function capNhatLog() {
        if (!kenhPopup.size) return;
        const records = [...cache.values()];
        const received = records.filter(r => r.answer).length;
        const cached = records.filter(r => r.cached).length;
        const log = { cached, received, total: cache.size, pending: dangGuiLo + dangHoiMot.size, error: loiGui };
        if (!log.total) log.examStatus = tinhTrangDe();
        for (const port of kenhPopup) {
            try { port.postMessage(log); } catch { kenhPopup.delete(port); }
        }
    }
    chrome.runtime.onConnect?.addListener(port => {
        if (port.name !== 'ai-status') return;
        kenhPopup.add(port);
        port.onDisconnect.addListener(() => kenhPopup.delete(port));
        capNhatLog();
    });

    // Goi AI cho DUNG mot cau, ghi ket qua vao cache
    async function hoiMotCau(record) {
        if (record.answer || dangHoiMot.has(record)) return;
        const { cauHoi, dapAn } = record.item;
        dangHoiMot.add(record);
        capNhatLog();
        try {
            const phanHoi = await chrome.runtime.sendMessage({
                loai: 'hoi-llm',
                item: record.item,
                noiDung: [
                    'Day la cau hoi trac nghiem. Chi tra ve MOT chu cai dap an dung (A, B, C hoac D), khong giai thich.',
                    '',
                    'Cau hoi: ' + cauHoi,
                    ...dapAn.map((d, i) => `${String.fromCharCode(65 + i)}. ${d}`)
                ].join('\n')
            });
            const option = dapAn['ABCD'.indexOf(phanHoi?.traloi)];
            if (!phanHoi?.ok || !/^[A-D]$/.test(phanHoi.traloi) || !option) {
                ghiLog('HOI 1 CAU: KHONG HOP LE', `cauHoi=${chuanHoa(cauHoi).slice(0, 100)} · phanHoi=${JSON.stringify(phanHoi)?.slice(0, 300)}`);
                return dungKhiLoi(phanHoi?.error);
            }
            ghiLog('HOI 1 CAU: DUOC', `cauHoi=${chuanHoa(cauHoi).slice(0, 100)} -> ${phanHoi.traloi}`);
            record.answer = chuanHoa(option);
        } catch {
            return dungKhiLoi('worker');
        } finally {
            dangHoiMot.delete(record);
            capNhatLog();
        }
        // Ket qua ve -> thu click lai ngay (neu cau do dang hien)
        setTimeout(tuTraLoi, 100);
    }

    // Mode tung-cau: cau hien tai neu chua co ket qua -> hoi ngay;
    // dong thoi prefetch cau ke tiep trong thu tu de bo so luot cho.
    function xuLyTungCay(viTri) {
        const current = danhSachCau[viTri].record;
        hoiMotCau(current);
        for (let i = viTri + 1; i < danhSachCau.length; i++) {
            const next = danhSachCau[i]?.record;
            if (!next || next === current || next.answer) continue;
            hoiMotCau(next);
            break;
        }
    }

    // ============ LOP CUOI: AI TRICH XUAT DE TU RESPONSE THO ============
    // main.js quét hình dạng mọi response; khi request lấy đề mà không đọc ra
    // được câu nào, nó đẩy nguyên văn qua event 'acbp-raw'. Ta nhờ LLM trích
    // xuất đề từ dữ liệu đó, nạp như đường chính. Mỗi snapshot chỉ thử một lần.
    let duLieuThoCanTrich = '', duLieuThoDaTrich = '';
    window.addEventListener?.('acbp-raw', e => {
        if (typeof e?.detail !== 'string' || e.detail.length < 10) return;
        duLieuThoCanTrich = e.detail;
        thuTrichDe();
    });
    async function thuTrichDe() {
        if (!choPhepGui() || daLayCaBo || !duLieuThoCanTrich || duLieuThoDaTrich === duLieuThoCanTrich || !manHinhThi()) return;
        duLieuThoDaTrich = duLieuThoCanTrich;
        capNhatLog();
        try {
            const phanHoi = await chrome.runtime.sendMessage({ loai: 'trich-de', noiDung: duLieuThoCanTrich });
            if (!phanHoi?.ok || !Array.isArray(phanHoi.cauHoi) || !phanHoi.cauHoi.length) return;
            cache.clear();
            danhSachCau = phanHoi.cauHoi.map(taoBanGhiCau);
            const records = [...cache.values()];
            if (!records.length) return;
            const result = await chrome.runtime.sendMessage({ loai: 'luu-de', cauHoi: records.map(r => r.item) });
            if (result?.ok && Array.isArray(result.answers)) {
                records.forEach((r, i) => {
                    const a = result.answers[i];
                    if (a && r.item.dapAn.some(o => chuanHoa(o) === a)) { r.answer = a; r.cached = true; }
                });
                daLayCaBo = true;
                if (cfg.cheDo === 'batch10') xuLyLoTiepTheo();
                tuTraLoi();
            }
        } catch { }
        capNhatLog();
    }

    function tuTraLoi() {
        if (!choPhepGui() || !manHinhThi()) return;
        const noiDung = layCauHien();
        const khoa = khoaCau(noiDung);
        if (!khoa) return;
        const counter = document.getElementById('questionCounter')?.textContent || '';
        const index = Number(counter.match(/(\d+)\s*\//)?.[1]) - 1;
        const matches = q => q && khoaCau(q.record.item.cauHoi) === khoa;
        const viTri = Number.isInteger(index) ? index : danhSachCau.findIndex(matches);
        let mucCau = danhSachCau[viTri];
        if (!matches(mucCau)) {
            // Chưa có cả bộ đề (đề chưa về / web đổi cấu trúc) -> xác định đề bằng
            // dữ liệu DANG HIEN trên màn hình: câu + nút đáp án đọc trực tiếp.
            // Tuyệt đối KHÔNG F5 lại trang — mọi cố gắng lấy đề đều ở hiện trạng này.
            if (daLayCaBo) return;
            const nutsHienTai = layNutDapAn();
            if (nutsHienTai.length < 2) return;
            const options = nutsHienTai.map(n => n.textContent.replace(/^[A-D]\s*[.:)]\s*/, ''));
            mucCau = taoBanGhiCau({ question: noiDung, options });
            if (!mucCau) {
                ghiLog('FALLBACK: KHONG DOC DUOC CAU', `manHinh=${manHinhThi()} · soNut=${nutsHienTai.length}`);
                return;
            }
            ghiLog('FALLBACK: XAC DINH DE TU MAN HINH', `cauHoi=${chuanHoa(noiDung).slice(0, 120)} · ${options.length} dap an · cache=${cache.size}`);
        }
        if (mucCau === nutDaClickCho) return;
        const nuts = layNutDapAn();
        if (!nuts.length) return;

        if (mucCau.record.answer) {
            const nut = nuts[mucCau.options.findIndex(opt => chuanHoa(opt) === mucCau.record.answer)];
            if (nut) {
                nutDaClickCho = mucCau;
                ghiLog('CLICK', `câu ${Number.isInteger(viTri) ? viTri + 1 : '?'}: ${chuanHoa(noiDung).slice(0, 100)} -> đáp án: ${mucCau.record.answer.slice(0, 60)}`);
                nut.click();
            }
        } else if (!daLayCaBo) {
            // Chưa có cả bộ đề: hỏi đúng câu đang hiển thị (đã được xác định rõ).
            // Vẫn caching theo nội dung câu hỏi -> khi đề chính về sẽ dedupe, không
            // phải hỏi lại.
            ghiLog('HOI CAU HIEN (chua co de)', `câu: ${chuanHoa(noiDung).slice(0, 100)}`);
            hoiMotCau(mucCau.record);
        } else if (cfg.cheDo === 'tung-cau' && !dangGuiLo) {
            ghiLog('TUNG-CAY: HOI CAU HIEN', `câu ${Number.isInteger(viTri) ? viTri + 1 : '?'}: ${chuanHoa(noiDung).slice(0, 100)}`);
            xuLyTungCay(viTri);
        }
    }
    // Theo doi cau hoi hien tai (ca qua observer va poll cho chac)
    const quanSatCauHoi = new MutationObserver(() => {
        if (!daLayCaBo) capNhatLog();
        setTimeout(tuTraLoi, cfg.delay);
    });
    const batQuanSatCauHoi = () => {
        const t = document.getElementById('questionText');
        if (t) quanSatCauHoi.observe(t, { childList: true, characterData: true, subtree: true });
    };
    // Đọc đề có sẵn sau khi toàn bộ trạng thái gửi đã khởi tạo.
    chrome.storage.local.get(['enabled', 'autoSolve', 'answerDelay', 'cheDo'], capNhatCfg);
    new MutationObserver(docCaBo).observe(document.documentElement, {
        attributes: true, attributeFilter: ['data-acbypass-exam', 'data-acbypass-exam-status']
    });
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', docCaBo, { once: true });
        document.addEventListener('DOMContentLoaded', batQuanSatCauHoi, { once: true });
    } else {
        docCaBo();
        batQuanSatCauHoi();
    }
    setInterval(tuTraLoi, 500);
})();
