/**
 * Pipeline xuất tệp đầu ra 9:16:
 *  1. Ảnh PNG độ nét cao 1080×1920 (`exportAchievementPng`)
 *  2. Quay Video animation trọn vẹn 4 chặng 9:16 (`recordAchievementVideo` qua MediaRecorder + captureStream)
 */

import {
  CARD_HEIGHT,
  CARD_WIDTH,
  preloadShowcaseAssets,
  renderAchievementCardCanvas
} from './cardCanvasRenderer.js';
import { RECORDING_DURATION_SEC } from './timeline.js';

const VIDEO_CODEC_CANDIDATES = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
  { mimeType: 'video/mp4', ext: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
  { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
  { mimeType: 'video/webm', ext: 'webm' }
];

export function pickSupportedVideoCodec() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return null;
  }
  const isSupported = typeof window.MediaRecorder.isTypeSupported === 'function'
    ? (type) => window.MediaRecorder.isTypeSupported(type)
    : () => false;

  for (const candidate of VIDEO_CODEC_CANDIDATES) {
    if (isSupported(candidate.mimeType)) return candidate;
  }
  return { mimeType: '', ext: 'webm' };
}

export function isVideoRecordingSupported(canvas = null) {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') return false;
  if (canvas) return typeof canvas.captureStream === 'function';
  return typeof window.HTMLCanvasElement !== 'undefined'
    && typeof window.HTMLCanvasElement.prototype?.captureStream === 'function';
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Kết xuất ảnh tĩnh 9:16 độ phân giải 1080×1920 sắc nét rồi tải về máy.
 */
export async function exportAchievementPng({ profile, signature = null, displayOptions = {} }) {
  const assets = await preloadShowcaseAssets(profile);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;

  renderAchievementCardCanvas(canvas, profile, {
    signature,
    assets,
    statsCount: 1,
    displayOptions,
    includeBackdrop: true
  });

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('Không thể tạo ảnh PNG từ khung hình 9:16.'));
    }, 'image/png', 1);
  });

  const slug = String(profile?.mssv || 'BDU').replace(/[^A-Za-z0-9_-]/g, '');
  const filename = `BDU_ThanhTich_9x16_${slug}.png`;
  triggerBlobDownload(blob, filename);
  return { blob, filename, width: CARD_WIDTH, height: CARD_HEIGHT };
}

/**
 * Quay trọn vẹn hoạt họa 9:16 từ 0.0s (Logo → Banner → Chữ ký → Chuyển cảnh → Tổng quan)
 * bằng `canvas.captureStream` + `MediaRecorder`.
 */
export async function recordAchievementVideo({
  stage,
  profile,
  durationSec = RECORDING_DURATION_SEC,
  fps = 30,
  onProgress,
  signal
}) {
  const canvas = stage?.getCanvas?.();
  if (!canvas || !isVideoRecordingSupported(canvas)) {
    throw new Error('Trình duyệt hiện tại chưa hỗ trợ quay xuất video trực tiếp. Bạn hãy dùng nút Tải ảnh PNG 9:16.');
  }

  const codec = pickSupportedVideoCodec();
  const isCompactDevice = typeof window !== 'undefined' && (window.innerWidth || 1024) <= 720;
  const exportWidth = isCompactDevice ? 720 : 1080;
  const exportHeight = isCompactDevice ? 1280 : 1920;

  stage.setExportResolution?.(exportWidth, exportHeight);
  stage.playFromStart?.();

  const stream = canvas.captureStream(fps);
  const recorderOptions = codec?.mimeType
    ? { mimeType: codec.mimeType, videoBitsPerSecond: isCompactDevice ? 4_500_000 : 6_500_000 }
    : { videoBitsPerSecond: 5_000_000 };

  let recorder;
  try {
    recorder = new window.MediaRecorder(stream, recorderOptions);
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    stage.restoreResponsiveSize?.();
    throw new Error(err?.message || 'Không thể khởi tạo trình ghi video trên trình duyệt này.');
  }

  const chunks = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };

  return new Promise((resolve, reject) => {
    let progressTimer = 0;
    let settled = false;

    const cleanup = () => {
      if (progressTimer) window.clearInterval(progressTimer);
      stream.getTracks().forEach((t) => t.stop());
      stage.restoreResponsiveSize?.();
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      if (recorder.state !== 'inactive') {
        try { recorder.stop(); } catch { /* ignore */ }
      }
      const abortErr = new Error('Đã hủy quay video.');
      abortErr.name = 'AbortError';
      fail(abortErr);
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    recorder.onerror = () => fail(new Error('Gặp lỗi trong quá trình ghi video 9:16.'));
    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      cleanup();
      const mimeType = recorder.mimeType || codec?.mimeType || 'video/webm';
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size) {
        reject(new Error('Tệp video tạo ra bị rỗng. Vui lòng thử lại.'));
        return;
      }
      const slug = String(profile?.mssv || 'BDU').replace(/[^A-Za-z0-9_-]/g, '');
      const filename = `BDU_ThanhTich_9x16_${slug}.${ext}`;
      triggerBlobDownload(blob, filename);
      onProgress?.(100);
      resolve({ blob, filename, mimeType, ext });
    };

    recorder.start(250);
    onProgress?.(1);

    progressTimer = window.setInterval(() => {
      const current = stage.getElapsed?.() || 0;
      const pct = Math.min(99, Math.max(1, Math.round((current / durationSec) * 100)));
      onProgress?.(pct);
      if (current >= durationSec && recorder.state === 'recording') {
        recorder.stop();
      }
    }, 90);
  });
}
