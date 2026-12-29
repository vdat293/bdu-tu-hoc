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

    // ---- 1. Filter listener ma trang dang ky ----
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

    // ---- 2. Fake trang luon visible + focused ----
    try {
        Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
        Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
        Object.defineProperty(document, 'webkitVisibilityState', { get: () => 'visible', configurable: true });
        Object.defineProperty(document, 'webkitHidden', { get: () => false, configurable: true });
    } catch (e) { }
    try { Document.prototype.hasFocus = function () { return true; }; } catch (e) { }

    // ---- 2b. Fake kich thuoc window: chenh lech outer - inner luon = 0 ----
    try {
        const getW = Object.getOwnPropertyDescriptor(Window.prototype, 'innerWidth')?.get;
        const getH = Object.getOwnPropertyDescriptor(Window.prototype, 'innerHeight')?.get;
        if (getW && getH) {
            Object.defineProperty(window, 'outerWidth', { get: () => getW.call(window), configurable: true });
            Object.defineProperty(window, 'outerHeight', { get: () => getH.call(window), configurable: true });
        } else {
            Object.defineProperty(window, 'outerWidth', { get: function () { return window.innerWidth; }, configurable: true });
            Object.defineProperty(window, 'outerHeight', { get: function () { return window.innerHeight; }, configurable: true });
        }
    } catch (e) { }

    // ---- 3. Bao ve khi trang doi ten bien: hook timer + no-op ham theo pattern ----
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
        if (typeof fn === 'string') return gocSetInterval(fn, ms);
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

    window.fetch = function (input, init) {
        try {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            if (URL_CHAN.test(url)) return Promise.resolve(OK_JSON());
        } catch (e) { }
        return gocFetch.apply(this, arguments);
    };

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
