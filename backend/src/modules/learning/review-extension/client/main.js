// Chay trong MAIN world, truoc moi script cua trang (run_at: document_start).
// Nei dung:
//  1. Hook EventTarget.prototype.addEventListener de loai bo dung cac listener
//     anti-cheat ma trang dang ky (blur, visibilitychange, fullscreenchange,
//     popstate, beforeunload, contextmenu, copy/paste/cut, keydown chan phim).
//  2. Gia trang cua so luon "visible" de moi phat hien focus/visibility khong kich hoat.
//  3. Hook setInterval/setTimeout: bao ve voi truong hop trang doi ten bien -
//     moi tick, cac ham gian lan duoc tim theo PATTERN (khong phai ten cung)
//     se bi tam thoi vo hieu hoa trong luc callback chay.
//  4. Chan fetch/sendBeacon/XHR toi /cheating, /ban_student, /log_reload.
//  5. Sau khi trang chay xong, ghi de cac ham xu ly gian lan (theo ten hien tai).
//  6. Go bo watermark hinh mo + cho phep chon/coppy van ban lai.

(() => {
    if (window.__acbypass) return;
    window.__acbypass = true;

    // ---- 1. Loc listener ma trang dang ky ----
    const LOAI_CHAN = new Set([
        'visibilitychange', 'blur',
        'fullscreenchange', 'webkitfullscreenchange',
        'popstate', 'beforeunload',
        'contextmenu', 'dragstart',
        'copy', 'paste', 'cut',
        'keydown' // duy nhat trang dung keydown la check phim cam; input van nhap du
    ]);
    const laMucTieu = (tgt) =>
        tgt === window || tgt === document ||
        tgt === document.documentElement || tgt === document.body;

    const gocAdd = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, listener, opts) {
        try {
            if (LOAI_CHAN.has(type) && laMucTieu(this)) return; // bo qua, khong dang ky
        } catch (e) { }
        return gocAdd.call(this, type, listener, opts);
    };

    // ---- 2. Gia trang luon visible + focused ----
    try {
        Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
        Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
        Object.defineProperty(document, 'webkitVisibilityState', { get: () => 'visible', configurable: true });
        Object.defineProperty(document, 'webkitHidden', { get: () => false, configurable: true });
    } catch (e) { }
    try { Document.prototype.hasFocus = function () { return true; }; } catch (e) { }

    // ---- 2b. Gia kich thuoc window: chenh lech outer - inner luon = 0 ----
    // Trang phat hien DevTools bang cach so sanh window.outerWidth/outerHeight voi
    // innerWidth/innerHeight (threshold ~160px). No-op ham trong callback timer chi
    // che duoc ham nam tren window; neu trang goi ham local trong closure thi khong
    // an gi. Giap o day: outerWidth/outerHeight tra ve dung nhu inner -> phep so
    // sanh luon ra 0, bat ke no-op ham co thanh cong hay khong.
    try {
        const getW = Object.getOwnPropertyDescriptor(Window.prototype, 'innerWidth')?.get;
        const getH = Object.getOwnPropertyDescriptor(Window.prototype, 'innerHeight')?.get;
        if (getW && getH) {
            Object.defineProperty(window, 'outerWidth', { get: () => getW.call(window), configurable: true });
            Object.defineProperty(window, 'outerHeight', { get: () => getH.call(window), configurable: true });
        } else {
            // fallback: neu prototype khong co getter thi trich 0 va lay trong getter window
            Object.defineProperty(window, 'outerWidth', { get: function () { return window.innerWidth; }, configurable: true });
            Object.defineProperty(window, 'outerHeight', { get: function () { return window.innerHeight; }, configurable: true });
        }
    } catch (e) { }

    // ---- 3. Bao ve khi trang doi ten bien: hook timer + no-op ham theo pattern ----
    // Ham gian lan tim theo behavior, khong phai ten cung:
    //  - ten chua cheat / gian lan / vi pham / ban
    //  - hoac body ham chua dau hieu: '/cheating', '/ban_student', alert khong
    //    co ly do khac, disabled tat ca input, che do fullscreen...
    const PATTERN_TEN = /cheat|gian.?lan|vi.?pham|ban.?student|report.?cheat|lock.?screen/i;
    const DONG_MO_HAM = /\b(cheating|ban_student|gian l[ậa]n|disabled|cheating-overlay|location\.reload)/i;

    function timHamGianLan() {
        const ketQua = [];
        try {
            for (const k of Object.getOwnPropertyNames(window)) {
                if (!PATTERN_TEN.test(k)) continue;
                const v = window[k];
                if (typeof v === 'function' && !(v && v.__acbypass_noop)) ketQua.push(k);
            }
        } catch (e) { }
        return ketQua;
    }

    function noHamGianLan(map) {
        // no-op theo ten trung pattern + theo noi dung ham (khi ten da doi)
        for (const k of Object.getOwnPropertyNames(window)) {
            let v;
            try { v = window[k]; } catch (e) { continue; }
            if (typeof v !== 'function' || v.__acbypass_noop) continue;
            let src = '';
            try { src = Function.prototype.toString.call(v); } catch (e) { continue; }
            const thayThe = PATTERN_TEN.test(k) || (src.length < 4000 && DONG_MO_HAM.test(src));
            if (thayThe) {
                map.set(k, v);
                const noop = function () { };
                noop.__acbypass_noop = true;
                try { Object.defineProperty(window, k, { value: noop, writable: true, configurable: true }); } catch (e) { }
            }
        }
    }
    function traLaiHam(map) {
        for (const [k, f] of map) {
            try { Object.defineProperty(window, k, { value: f, writable: true, configurable: true }); } catch (e) { }
        }
    }

    // Bao quanh callback timer: no-op truoc, tra lai sau. Danh cho devtools-check,
    // kich thuoc mobile, bat ky check nao trang them vao sau nay.
    function baoTimer(fn) {
        if (typeof fn !== 'function') return fn;
        return function () {
            const map = new Map();
            try { noHamGianLan(map); } catch (e) { }
            try { return fn.apply(this, arguments); }
            finally { try { traLaiHam(map); } catch (e) { } }
        };
    }

    const gocSetInterval = window.setInterval.bind(window);
    window.setInterval = function (fn, ms) {
        if (typeof fn === 'string') return gocSetInterval(fn, ms); // string eval: de nguyen
        return gocSetInterval(baoTimer(fn), ms);
    };
    const gocSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = function (fn, ms) {
        if (typeof fn === 'string') return gocSetTimeout(fn, ms);
        return gocSetTimeout(baoTimer(fn), ms);
    };

    // ---- 4. Chan network bao gian lan / ban / log reload ----
    const URL_CHAN = /(\/cheating|\/ban_student|\/log_reload)/;
    const OK_JSON = () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });

    const gocFetch = window.fetch;
    // Chỉ báo trạng thái nhận đề. Lỗi ghi trạng thái không được ảnh hưởng yêu cầu của trang.
    function trangThaiDe(state) {
        try { document.documentElement.setAttribute('data-acbypass-exam-status', state); } catch {}
    }
    // URL cũ/hiện tại của trang thi, chỉ dùng để BÁO TRẠNG THÁI (missing/unreadable)
    // cho rõ nghĩa. Việc bắt đề KHÔNG dựa vào URL nữa mà quét theo hình dạng dữ liệu,
    // nên web đổi endpoint hay đổi tên field vẫn bắt được đề.
    const URL_DE = /(\/start_exam|\/exam-simulation)/;

    // Đọc một object "trông giống câu hỏi": có trường nội dung dạng chuỗi và có
    // danh sách lựa chọn (mảng hoặc object A-D). Chấp nhận nhiều tên field phổ biến.
    const TRUONG_CAUS = ['question', 'cau_hoi', 'cauhoi', 'text', 'noi_dung', 'content'];
    const TRUONG_OPTS = ['options', 'choices', 'lua_chon', 'dap_an', 'answers'];
    const TRUONG_ANHS = ['image', 'hinh', 'hinh_anh', 'anh'];

    function moRongCau(obj) {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
        const question = TRUONG_CAUS.map(k => obj[k]).find(v => typeof v === 'string' && v.trim().length > 1);
        if (!question) return null;
        const o = TRUONG_OPTS.map(k => obj[k]).find(v => v != null);
        let options = null;
        if (Array.isArray(o)) options = o.filter(v => typeof v === 'string' && v.length);
        else if (o && typeof o === 'object') {
            options = ['A', 'B', 'C', 'D'].map(k => o[k]).filter(v => typeof v === 'string' && v.length);
        }
        if (!options || options.length < 2) return null;
        const image = TRUONG_ANHS.map(k => obj[k]).find(v => typeof v === 'string') ?? '';
        return { question, options, image };
    }

    // Quét đệ quy mọi cấp JSON, chọn mảng "giống đề" tốt nhất: quá nửa phần tử
    // đọc ra được thành câu hỏi. Trả về {raw, mapped} qua biến timDuoc.
    function timMangDe(node, timDuoc, depth = 0, khoa = '') {
        if (depth > 8 || node == null || typeof node !== 'object') return;
        if (Array.isArray(node)) {
            if (!node.length) {
                if (!timDuoc.raw && /question|cau|quiz/i.test(khoa)) timDuoc.raw = node; // đề trống
                return;
            }
            const danhSachCau = node.map(moRongCau).filter(Boolean);
            if (danhSachCau.length >= 1 && danhSachCau.length * 2 >= node.length) {
                if (danhSachCau.length > timDuoc.mapped.length) { timDuoc.raw = node; timDuoc.mapped = danhSachCau; }
                return; // đã là mảng câu hỏi, không quét sâu nữa
            }
            if (!danhSachCau.length && !timDuoc.raw) timDuoc.raw = node; // mảng tồn tại nhưng không đọc ra câu nào
            node.forEach(c => timMangDe(c, timDuoc, depth + 1, khoa));
            return;
        }
        for (const [k, v] of Object.entries(node)) timMangDe(v, timDuoc, depth + 1, k);
    }

    // Quét một Response JSON: tìm đề, ghi qua attribute cho content script.
    // laStatusURL: đây là request lấy đề thật (POST không có "action") -> được
    // quyền cập nhật trạng thái missing/unreadable. Các request khác (config,
    // answer, finish, leaderboard) chỉ được quét dữ liệu, không đè trạng thái.
    function quetResponse(res, url, laStatusURL) {
        if (laStatusURL) trangThaiDe('loading');
        let ct = '';
        try { ct = String(res.headers && res.headers.get ? res.headers.get('content-type') : ''); } catch { }
        if (!laStatusURL && !/json/i.test(ct)) return res;
        try {
            res.clone().text().then(bodyText => {
                let data = null, loiParse = false;
                try { data = JSON.parse(bodyText); } catch { loiParse = true; }
                const timDuoc = { raw: null, mapped: [] };
                if (data != null) timMangDe(data, timDuoc);
                if (timDuoc.mapped.length) {
                    document.documentElement.setAttribute('data-acbypass-exam', JSON.stringify(timDuoc.mapped));
                    trangThaiDe('received');
                } else if (timDuoc.raw) {
                    if (timDuoc.raw.length) {
                        // Mảng đề tồn tại nhưng không đọc ra câu nào -> đẩy mảng gốc
                        // qua content script; taoBanGhiCau sẽ chối từng phần tử và báo
                        // "câu hỏi sai định dạng".
                        document.documentElement.setAttribute('data-acbypass-exam', JSON.stringify(timDuoc.raw));
                        trangThaiDe('received');
                    } else if (laStatusURL) trangThaiDe('empty');
                } else if (loiParse) {
                    if (laStatusURL) trangThaiDe('unreadable');
                } else if (laStatusURL) {
                    trangThaiDe('missing');
                    // Lớp cuối: đẩy nguyên văn response qua event để content script
                    // nhờ AI trích xuất đề (web đổi cấu trúc quá xa thì vẫn chạy).
                    try {
                        window.dispatchEvent(new CustomEvent('acbp-raw', { detail: bodyText.slice(0, 200000) }));
                    } catch { }
                }
            }).catch(() => { if (laStatusURL) trangThaiDe('unreadable'); });
        } catch { if (laStatusURL) trangThaiDe('unreadable'); }
        return res;
    }

    // Chỉ request LẤY ĐỀ (POST .../exam-simulation hoặc /start_exam, body không có
    // "action") mới được cập nhật trạng thái; còn lại chỉ quét dữ liệu im lặng.
    function laURLTrangThaiDe(url, input, init) {
        if (!URL_DE.test(url)) return false;
        if (/\/start_exam/.test(url)) return true;
        let method = 'GET';
        try { method = String(init?.method || (input && input.method) || 'GET').toUpperCase(); } catch { }
        if (method !== 'POST') return false;
        try {
            const body = init?.body;
            if (typeof body === 'string' && /"action"\s*:/.test(body)) return false;
        } catch { }
        return true;
    }

    window.fetch = function (input, init) {
        try {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            if (URL_CHAN.test(url)) return Promise.resolve(OK_JSON());
            const laStatusURL = laURLTrangThaiDe(url, input, init);
            const res = gocFetch.apply(this, arguments);
            // Gắn .then TRỰC TIẾP lên promise gốc (không wrap Promise.resolve):
            // callback đăng ký trong lúc hook chạy -> luôn clone/quét TRƯỚC khi
            // code của trang kịp đọc body. Lỗi quét không ảnh hưởng trang.
            try {
                const p = res && typeof res.then === 'function' ? res : null;
                if (p) p.then(r => quetResponse(r, url, laStatusURL), () => { });
                else quetResponse(res, url, laStatusURL);
            } catch { }
            return res;
        } catch (e) { }
        return gocFetch.apply(this, arguments);
    };
    try {
        const gocBeacon = navigator.sendBeacon.bind(navigator);
        navigator.sendBeacon = function (url, data) {
            try { if (URL_CHAN.test(String(url || ''))) return true; } catch (e) { }
            return gocBeacon(url, data);
        };
        const gocXHRopen = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function (method, url) {
            try { if (URL_CHAN.test(String(url || ''))) url = 'data:application/json,{}'; } catch (e) { }
            return gocXHRopen.apply(this, [method, url, ...Array.prototype.slice.call(arguments, 2)]);
        };
        // Mạng lưới thêm: nếu trang dùng XHR thay fetch, quét responseText tìm đề.
        const gocXHRsend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.send = function () {
            try {
                this.addEventListener('load', () => {
                    try {
                        const t = this.responseText;
                        if (!t || t.length > 5e6 || !/^[{\[]/.test(t.trim())) return;
                        const timDuoc = { raw: null, mapped: [] };
                        timMangDe(JSON.parse(t), timDuoc);
                        if (timDuoc.mapped.length) {
                            document.documentElement.setAttribute('data-acbypass-exam', JSON.stringify(timDuoc.mapped));
                            trangThaiDe('received');
                        }
                    } catch { }
                });
            } catch { }
            return gocXHRsend.apply(this, arguments);
        };
    } catch (e) { }
    try {
        const gocBeacon = navigator.sendBeacon.bind(navigator);
        navigator.sendBeacon = function (url, data) {
            try { if (URL_CHAN.test(String(url || ''))) return true; } catch (e) { }
            return gocBeacon(url, data);
        };
        const gocXHRopen = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function (method, url) {
            try { if (URL_CHAN.test(String(url || ''))) url = 'data:application/json,{}'; } catch (e) { }
            return gocXHRopen.apply(this, [method, url, ...Array.prototype.slice.call(arguments, 2)]);
        };
    } catch (e) { }

    // ---- 5. Sau khi trang chay xong: vo hieu hoa ham gian lan (theo ten) ----
    const VO_HIEU = () => {
        const map = new Map();
        try { noHamGianLan(map); traLaiHam(map); } catch (e) { }
        // Neu overlay gian lan da xuat hien: go bo + mo lai nut
        document.querySelectorAll('.cheating-overlay').forEach(el => el.remove());
        document.querySelectorAll('input, select, button').forEach(el => { el.disabled = false; });
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', VO_HIEU, { once: true });
    } else {
        VO_HIEU();
    }
    setInterval(VO_HIEU, 2000);

    // ---- 6. Go watermark hinh mo + mo lai quyen chon van ban ----
    const goHinhMo = () => {
        const el = document.getElementById('hinhMo');
        if (el) el.remove();
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', goHinhMo, { once: true });
    } else {
        goHinhMo();
    }
    setInterval(goHinhMo, 3000);

    const style = document.createElement('style');
    style.textContent = `
        #gameScreen, #gameScreen * {
            -webkit-user-select: text !important;
            user-select: text !important;
            -webkit-touch-callout: default !important;
        }
    `;
    (document.head || document.documentElement).appendChild(style);
})();
