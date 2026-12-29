// Runs in Chrome's isolated world. The website handles its own session and data.
function openReview(origin, version) {
    if (location.origin !== origin) return false;
    document.querySelector('dialog[data-bdu-review]')?.remove();
    const dialog = document.createElement('dialog');
    dialog.dataset.bduReview = '';
    dialog.setAttribute('aria-label', 'Đối chiếu bài đã nộp');
    dialog.style.cssText = 'margin:auto;padding:0;border:0;border-radius:16px;width:min(540px,94vw);background:#11121b;color:white;box-shadow:0 12px 60px #0007';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Đóng ×';
    close.style.cssText = 'display:block;margin:6px 10px 0 auto;padding:6px 10px;background:transparent;border:none;color:white;cursor:pointer;font:14px system-ui';
    close.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    const frame = document.createElement('iframe');
    frame.title = 'BDU Trắc nghiệm';
    frame.src = origin + '/api/learning/review-extension/panel#' + version;
    frame.style.cssText = 'display:block;width:100%;height:min(640px,76vh);border:none';
    dialog.append(close, frame);
    document.body.append(dialog);
    dialog.showModal();
    return true;
}

async function start() {
    const origin = 'https://sv.bdu.io.vn';
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url?.startsWith(origin + '/')) {
        const [injection] = await chrome.scripting.executeScript({
            target: { tabId: tab.id }, func: openReview,
            args: [origin, chrome.runtime.getManifest().version]
        });
        if (injection?.result) return window.close();
    }
    document.querySelector('p').textContent = 'Mở trang BDU, đăng nhập rồi bấm lại biểu tượng tiện ích.';
}

start().catch(() => {
    document.querySelector('p').textContent = 'Hãy tải lại trang BDU và mở lại tiện ích.';
});
