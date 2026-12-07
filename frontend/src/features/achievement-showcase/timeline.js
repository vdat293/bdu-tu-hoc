/**
 * Timeline 4 chặng mượt mà cho trình chiếu 9:16 BDU Achievement Showcase:
 *  - Act 1 (0.00s – 2.78s): Logo BDU 3D ban đầu (`logo-hao-quang-transparent.png`) xuất hiện
 *    tại chính giữa khung hình → trượt mượt sang trái đồng thời kéo mở liền mạch từng chữ của
 *    Banner chính thống ("BINH DUONG UNIVERSITY · Vietnam, since 1997") ngay sát mép phải logo
 *    (giữ tổng thể luôn căn giữa, kết thúc bằng 1 vệt sáng hợp nhất quét từ logo qua hết chữ).
 *  - Act 2 (2.68s – 4.70s): Chữ ký tay viết từng nét theo nhịp ký mẫu + tia sáng đầu ngòi
 *    + vệt ánh kim quét xác thực chữ ký.
 *  - Act 3 (4.68s – 5.85s): Chữ ký lướt thẳng về đúng tọa độ pixel của ô chữ ký trên
 *    chân thẻ, đồng thời thẻ 9:16 vén màn ánh kim mở mượt ngay phía sau (khớp khít 1:1).
 *  - Act 4 (5.80s – ∞):     Thẻ tổng quan 9:16 ổn định ở 60fps + tương tác ánh ngọc trai 3D.
 */

export const TIMELINE_ACTS = Object.freeze([
  { id: 'intro', label: '1. Logo & Banner', seekSec: 0.0 },
  { id: 'signature', label: '2. Chữ ký tay', seekSec: 2.78 },
  { id: 'transition', label: '3. Đóng dấu', seekSec: 4.72 },
  { id: 'overview', label: '4. Tổng quan', seekSec: 5.95 }
]);

export const OVERVIEW_SETTLED_SEC = 6.2;
export const RECORDING_DURATION_SEC = 8.2;

export function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

export function rangeProgress(t, start, end) {
  if (end <= start) return t >= end ? 1 : 0;
  return clamp01((t - start) / (end - start));
}

export function easeOutCubic(x) {
  const t = clamp01(x);
  return 1 - ((1 - t) ** 3);
}

export function easeInOutCubic(x) {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

export function easeOutQuint(x) {
  const t = clamp01(x);
  return 1 - ((1 - t) ** 5);
}

export function easeOutBack(x) {
  const t = clamp01(x);
  const c1 = 1.35;
  const c3 = c1 + 1;
  return 1 + c3 * ((t - 1) ** 3) + c1 * ((t - 1) ** 2);
}

export function easeOutExpo(x) {
  const t = clamp01(x);
  return t >= 1 ? 1 : 1 - (2 ** (-10 * t));
}

/**
 * Đánh giá trạng thái toàn bộ 4 chặng tại thời điểm `elapsedSec`.
 */
export function evaluateTimeline(elapsedSec, { hasSignature = true } = {}) {
  const t = Math.max(0, Number(elapsedSec) || 0);

  // --- ACT 1: Logo 3D ban đầu (0.08-0.78) -> Trượt trái mở liền mạch từng chữ sát mép logo (0.80-1.94) -> Sheen hợp nhất -> Tan nhẹ ---
  const logoEnter = easeOutBack(rangeProgress(t, 0.08, 0.78));
  const logoMorphToBanner = easeInOutCubic(rangeProgress(t, 0.80, 1.94));
  const bannerUnmask = logoMorphToBanner;
  const introSheen = rangeProgress(t, 1.90, 2.34);
  const introDissolve = easeInOutCubic(rangeProgress(t, 2.24, 2.78));
  const introVisible = t < 2.82;

  // --- ACT 2: Handwritten Signature Reveal (2.68-4.72) ---
  const sigFadeIn = hasSignature ? easeOutCubic(rangeProgress(t, 2.66, 2.98)) : 0;
  const signatureDraw = hasSignature ? easeInOutCubic(rangeProgress(t, 2.82, 4.38)) : 0;
  const signatureGlowSweep = hasSignature ? rangeProgress(t, 4.36, 4.76) : 0;

  // --- ACT 3: Seamless Seal-Dock & Golden Veil Card Unveil (4.68-5.85) ---
  // Chữ ký lướt mượt vào ĐÚNG ô "CHỮ KÝ SINH VIÊN" (4.68 -> 5.42); màn thẻ vén từ trên xuống
  // chạm tới chân thẻ đúng tích tắc 5.52s rồi chữ ký 3D bàn giao khớp khít 1:1 (5.54 -> 5.74)
  const signatureDock = hasSignature ? easeInOutCubic(rangeProgress(t, 4.68, 5.42)) : 1;
  const sigHandoffOut = hasSignature ? easeInOutCubic(rangeProgress(t, 5.54, 5.74)) : 1;
  const sigStageOpacity = hasSignature ? sigFadeIn * (1 - sigHandoffOut) : 0;
  const signatureVisible = hasSignature && t >= 2.64 && t <= 5.78;

  // Vòng sóng ánh kim dịu lan từ vị trí chữ ký khi bắt đầu đóng dấu
  const shockwave = easeOutExpo(rangeProgress(t, 4.82, 5.78));
  const flashPeak = 0; // Bỏ chớp trắng gắt gây cảm giác cắt cảnh đột ngột
  const cameraKick = Math.sin(clamp01(rangeProgress(t, 4.72, 5.82)) * Math.PI) * 0.32;

  // --- ACT 4: Card Unveil ngay tại chỗ (4.86 -> 5.76) ---
  const cardEnter = easeOutQuint(rangeProgress(t, 4.86, 5.52));
  const cardUnveil = easeInOutCubic(rangeProgress(t, 4.88, 5.76));
  const cardOpacity = easeOutCubic(rangeProgress(t, 4.84, 5.24));
  const cardFinishSheen = rangeProgress(t, 5.56, 6.18);
  const statsCount = 1; // Số liệu đã pre-bake sẵn nét tối đa — 0 stutter khi vén màn
  const overviewInteractive = t >= 5.95;

  let activeAct = 'intro';
  if (t >= 5.75) activeAct = 'overview';
  else if (t >= 4.68) activeAct = 'transition';
  else if (t >= 2.68 && hasSignature) activeAct = 'signature';

  return {
    elapsedSec: t,
    activeAct,
    // Act 1
    logoEnter,
    logoMorphToBanner,
    bannerUnmask,
    introSheen,
    introDissolve,
    introVisible,
    // Act 2 & 3
    sigStageOpacity,
    signatureDraw,
    signatureGlowSweep,
    signatureDock,
    signatureVisible,
    shockwave,
    flashPeak,
    cameraKick,
    // Act 4
    cardEnter,
    cardUnveil,
    cardOpacity,
    cardFinishSheen,
    statsCount,
    overviewInteractive,
    recordingProgress: clamp01(t / RECORDING_DURATION_SEC)
  };
}
