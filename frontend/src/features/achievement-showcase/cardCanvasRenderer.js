/**
 * Trình kết xuất Canvas 2D độ phân giải cao (1080×1920 — chuẩn 9:16 Story/Reels)
 * theo phong cách Bright Editorial Prestige (Trắng ngà Ivory-Pearl + Mực than + Ánh kim BDU):
 *  1. Vẽ thẻ Tổng Quan Thành Tích 9:16 thống nhất biểu trưng Logo BDU 3D.
 *  2. Cắt đúng phần chữ chính thống từ `/assets/images/logo-bdu-eng.png` (1770×1000)
 *     để Logo đơn 3D trượt sang trái ghép khớp từng pixel thành Banner chính thống.
 *  3. Fallback 4 chặng thuần Canvas 2D cho thiết bị không hỗ trợ WebGL.
 */

import { BDU_BANNER_URL, BDU_LOGO_URL, getTierTheme, resolveStudentHonorTitle } from './achievementData.js';
import { getPenStyleMeta, prepareSignatureForPlayback, sampleSignatureProgress } from './signatureMath.js';
import { evaluateTimeline } from './timeline.js';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;

// Tọa độ chính xác của hộp chữ ký trên thẻ 1080×1920 để Act 3 lướt chữ ký
// 3D vào khớp khít 1:1 từng pixel với vị trí đóng dấu chân thẻ.
export const CARD_SIGNATURE_BOX = Object.freeze({
  x: CARD_WIDTH - 76 - 360,
  y: 1585 + 16,
  width: 360,
  height: 150
});

// Tọa độ cắt nguyên khối Banner chính thống trong `logo-bdu-eng.png` (1770×1000):
//  - Huy hiệu bên trái: x = 37..556, y = 186..706 (tâm x=296.5 -> u=0.156, mép phải u=0.306)
//  - Phần chữ đỏ bên phải: x = 615..1748, y = 180..712 (bắt đầu từ u=0.340 -> hết chữ u=1.0)
//  - Khe trống tự nhiên giữa logo & chữ 'B': u = 0.323
export const OFFICIAL_FULL_BANNER = Object.freeze({
  sx: 28,
  sy: 174,
  sw: 1726,
  sh: 544,
  crestCenterU: 0.156,
  crestEndU: 0.323
});

export const OFFICIAL_BANNER_CROP = Object.freeze({
  sx: 615,
  sy: 180,
  sw: 1133,
  sh: 532,
  fullWidthPx: 1700,
  crestSizePx: 520,
  crestOffsetFromCenterPx: -590,
  wordmarkOffsetFromCenterPx: 295
});

const FONT_DISPLAY = "'Space Grotesk', 'Manrope', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const FONT_MAIN = "'Manrope', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

const imageCache = new Map();

function isSameOriginCanvasUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return false;
  if (raw.startsWith('data:') || raw.startsWith('blob:')) return true;
  if (raw.startsWith('/') && !raw.startsWith('//')) return true;
  if (typeof window === 'undefined' || !window.location?.origin) return false;
  try {
    return new URL(raw, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

function appendCorsCacheBuster(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('_bdu_cors', '1');
    return parsed.toString();
  } catch {
    return `${url}${url.includes('?') ? '&' : '?'}_bdu_cors=1`;
  }
}

function loadImageOnce(src, { useCors }) {
  return new Promise((resolve) => {
    const img = new window.Image();
    if (useCors) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) resolve(img);
      else resolve(null);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function loadCanvasSafeImage(url) {
  if (!url || typeof window === 'undefined' || typeof window.Image !== 'function') return Promise.resolve(null);
  if (imageCache.has(url)) return imageCache.get(url);

  const sameOrigin = isSameOriginCanvasUrl(url);
  const promise = (async () => {
    if (sameOrigin) {
      const img = await loadImageOnce(url, { useCors: false });
      if (!img) imageCache.delete(url);
      return img;
    }

    // Ảnh cross-origin (vd CDN R2 trên prod): tải với crossOrigin='anonymous' để giữ canvas sạch.
    // Nếu thất bại do trình duyệt đã cache bản non-CORS từ thẻ <img> khác, thử lại 1 lần có cache-buster.
    let img = await loadImageOnce(url, { useCors: true });
    if (!img) {
      img = await loadImageOnce(appendCorsCacheBuster(url), { useCors: true });
    }
    if (!img) imageCache.delete(url);
    return img;
  })();

  imageCache.set(url, promise);
  return promise;
}

async function loadFirstAvailableImage(urls) {
  for (const url of urls) {
    const img = await loadCanvasSafeImage(url);
    if (img) return img;
  }
  return null;
}

export async function preloadShowcaseAssets(profile) {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try { await document.fonts.ready; } catch { /* ignore */ }
  }

  const avatarUrls = Array.isArray(profile?.avatarCandidates) && profile.avatarCandidates.length
    ? profile.avatarCandidates
    : [profile?.avatarUrl].filter(Boolean);

  const [logoImg, bannerImg, avatarImg] = await Promise.all([
    loadCanvasSafeImage(BDU_LOGO_URL),
    loadCanvasSafeImage(BDU_BANNER_URL),
    loadFirstAvailableImage(avatarUrls)
  ]);

  return {
    logoImg,
    bannerImg,
    avatarImg
  };
}

function traceFacebookVerifiedSealPath(ctx, cx, cy, outerRadius) {
  const lobes = 8;
  const steps = 128;
  const phaseOffset = Math.PI / lobes; // 2 múi đều mỗi cạnh trên/dưới/trái/phải chuẩn dấu tích xanh FB
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    const wave = Math.cos(lobes * (theta - phaseOffset));
    const r = outerRadius * (0.875 + 0.125 * wave);
    const x = cx + Math.cos(theta) * r;
    const y = cy + Math.sin(theta) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawFacebookVerifiedBadge(ctx, cx, cy, radius = 29) {
  ctx.save();
  // Viền trắng nổi nhẹ tách dấu tích xanh khỏi khung avatar
  ctx.shadowColor = 'rgba(24, 119, 242, 0.28)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  traceFacebookVerifiedSealPath(ctx, cx, cy, radius + 4.5);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  const blueGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  blueGrad.addColorStop(0, '#2E89FF');
  blueGrad.addColorStop(0.55, '#1877F2');
  blueGrad.addColorStop(1, '#0866FF');
  traceFacebookVerifiedSealPath(ctx, cx, cy, radius);
  ctx.fillStyle = blueGrad;
  ctx.fill();

  // Dấu tích trắng vector bo tròn sắc nét chính giữa
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.36, cy + radius * 0.03);
  ctx.lineTo(cx - radius * 0.10, cy + radius * 0.29);
  ctx.lineTo(cx + radius * 0.38, cy - radius * 0.25);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(4.5, radius * 0.21);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  const raw = String(text || '');
  if (!raw || ctx.measureText(raw).width <= maxWidth) return raw;
  let out = raw;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trim()}…`;
}

function fitFontSize(ctx, text, maxWidth, maxSize, minSize, weight = 800, family = FONT_DISPLAY) {
  let size = maxSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  return minSize;
}

/**
 * Tạo canvas nguyên khối cho toàn bộ Banner chính thống BDU (`logo-bdu-eng.png`:
 * cả huy hiệu BDU + dòng chữ "BINH DUONG UNIVERSITY / Vietnam, since 1997") để Act 1
 * lướt liền mạch một mạch từ Logo đi qua hết chữ mà không bị tách rời 2 thành phần.
 */
export function createOfficialFullBannerCanvas(bannerImg, logoImg = null) {
  const canvas = document.createElement('canvas');
  canvas.width = OFFICIAL_FULL_BANNER.sw;
  canvas.height = OFFICIAL_FULL_BANNER.sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (bannerImg && bannerImg.naturalWidth >= 1000) {
    const scaleX = bannerImg.naturalWidth / 1770;
    const scaleY = bannerImg.naturalHeight / 1000;
    ctx.drawImage(
      bannerImg,
      OFFICIAL_FULL_BANNER.sx * scaleX,
      OFFICIAL_FULL_BANNER.sy * scaleY,
      OFFICIAL_FULL_BANNER.sw * scaleX,
      OFFICIAL_FULL_BANNER.sh * scaleY,
      0,
      0,
      canvas.width,
      canvas.height
    );
  } else {
    // Fallback an toàn ghép liền khối nếu ảnh banner chính bị lỗi mạng
    if (logoImg) {
      ctx.drawImage(logoImg, 10, 12, 520, 520);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#DC2626';
    ctx.font = `900 112px ${FONT_DISPLAY}`;
    ctx.fillText('BINH DUONG', 596, 156);
    ctx.font = `400 106px ${FONT_DISPLAY}`;
    ctx.fillText('UNIVERSITY', 596, 296);
    ctx.font = `500 68px ${FONT_MAIN}`;
    ctx.fillText('Vietnam, since 1997', 596, 426);
  }

  return canvas;
}

/**
 * Cắt đúng phần chữ chính thống ("BINH DUONG UNIVERSITY / Vietnam, since 1997")
 * từ ảnh `logo-bdu-eng.png`.
 */
export function createOfficialBannerWordmarkCanvas(bannerImg) {
  const canvas = document.createElement('canvas');
  canvas.width = OFFICIAL_BANNER_CROP.sw;
  canvas.height = OFFICIAL_BANNER_CROP.sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (bannerImg && bannerImg.naturalWidth >= 1000) {
    const scaleX = bannerImg.naturalWidth / 1770;
    const scaleY = bannerImg.naturalHeight / 1000;
    ctx.drawImage(
      bannerImg,
      OFFICIAL_BANNER_CROP.sx * scaleX,
      OFFICIAL_BANNER_CROP.sy * scaleY,
      OFFICIAL_BANNER_CROP.sw * scaleX,
      OFFICIAL_BANNER_CROP.sh * scaleY,
      0,
      0,
      canvas.width,
      canvas.height
    );
  } else {
    // Fallback an toàn nếu ảnh mạng lỗi
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#DC2626';
    ctx.font = `900 112px ${FONT_DISPLAY}`;
    ctx.fillText('BINH DUONG', 24, 150);
    ctx.font = `400 106px ${FONT_DISPLAY}`;
    ctx.fillText('UNIVERSITY', 24, 290);
    ctx.font = `500 68px ${FONT_MAIN}`;
    ctx.fillText('Vietnam, since 1997', 24, 420);
  }

  return canvas;
}

/** Vẽ chữ ký vector nét thanh nét đậm bút máy sắc nét trên nền sáng. */
export function drawVectorSignature(ctx, preparedSignature, {
  x, y, width, height,
  progress = 1,
  scaleWidth = 1,
  glowBoost = 1
} = {}) {
  if (!preparedSignature || !preparedSignature.strokes.length || progress <= 0) {
    return null;
  }
  const { activeStrokes, tip, drawing } = sampleSignatureProgress(preparedSignature, progress);
  if (!activeStrokes.length) return { tip, drawing };

  const pen = getPenStyleMeta(preparedSignature.penStyle);
  const grad = ctx.createLinearGradient(x, y, x + width, y + height * 0.25);
  grad.addColorStop(0, pen.stops[0]);
  grad.addColorStop(0.55, pen.stops[1]);
  grad.addColorStop(1, pen.stops[2]);

  const baseW = (preparedSignature.strokeWidth || 3.5) * scaleWidth;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = pen.glow;
  ctx.shadowBlur = 8 * glowBoost;
  ctx.strokeStyle = grad;

  for (const pts of activeStrokes) {
    if (pts.length < 2) continue;
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1];
      const b = pts[i];
      ctx.beginPath();
      ctx.moveTo(x + a.x * width, y + a.y * height);
      ctx.lineTo(x + b.x * width, y + b.y * height);
      ctx.lineWidth = Math.max(1.4, baseW * ((a.w + b.w) * 0.5));
      ctx.stroke();
    }
  }
  ctx.restore();

  return {
    tip: tip ? { px: x + tip.x * width, py: y + tip.y * height, dx: tip.dx, dy: tip.dy } : null,
    drawing
  };
}

function drawUnified3DBduCrestBackdrop(ctx, w, h, theme, logoImg) {
  const cx = w * 0.5;
  const cy = h * 0.275;

  // Vầng sáng ấm nhẹ phía sau huy hiệu BDU 3D
  const radial = ctx.createRadialGradient(cx, cy, 40, cx, cy, w * 0.62);
  radial.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  radial.addColorStop(0.45, theme.crestTint);
  radial.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, w, h * 0.66);

  // Tia sáng tỏa mảnh kiểu ấn chứng học thuật
  ctx.save();
  ctx.translate(cx, cy);
  const rayCount = 24;
  for (let i = 0; i < rayCount; i += 1) {
    const angle = (Math.PI * 2 * i) / rayCount;
    ctx.save();
    ctx.rotate(angle);
    const rayGrad = ctx.createLinearGradient(0, 120, 0, 460);
    rayGrad.addColorStop(0, `rgba(${theme.accentRgb.join(',')}, ${i % 2 === 0 ? 0.11 : 0.05})`);
    rayGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = rayGrad;
    ctx.beginPath();
    ctx.moveTo(-5, 120);
    ctx.lineTo(5, 120);
    ctx.lineTo(22, 460);
    ctx.lineTo(-22, 460);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Hai vòng tròn chạm khắc đồng tâm bao quanh huy hiệu BDU 3D
  ctx.strokeStyle = `rgba(${theme.accentRgb.join(',')}, 0.22)`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 345, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = `rgba(${theme.accentRgb.join(',')}, 0.30)`;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, 308, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Logo BDU chạm nổi 3D làm watermark trung tâm (tinh tế trên nền trắng ngà)
  if (logoImg) {
    const crestSize = 550;
    ctx.save();
    ctx.globalAlpha = 0.13;
    ctx.shadowColor = theme.bgGlow;
    ctx.shadowBlur = 32;
    ctx.drawImage(logoImg, -crestSize / 2 + 8, -crestSize / 2 + 12, crestSize, crestSize);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.drawImage(logoImg, -crestSize / 2, -crestSize / 2, crestSize, crestSize);
    ctx.restore();
  }
  ctx.restore();
}

function drawFiligreeFrame(ctx, w, h, theme) {
  ctx.save();
  const pad = 34;
  roundRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 40);
  ctx.strokeStyle = theme.borderRgba;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Viền chỉ mảnh thứ 2 bên trong kiểu bằng vinh danh cao cấp
  roundRectPath(ctx, pad + 12, pad + 12, w - (pad + 12) * 2, h - (pad + 12) * 2, 32);
  ctx.strokeStyle = `rgba(${theme.accentRgb.join(',')}, 0.18)`;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cPad = 56;
  const arm = 76;
  const corners = [
    [cPad, cPad, 1, 1],
    [w - cPad, cPad, -1, 1],
    [cPad, h - cPad, 1, -1],
    [w - cPad, h - cPad, -1, -1]
  ];
  ctx.strokeStyle = theme.accent;
  ctx.fillStyle = theme.accent;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';

  for (const [cx, cy, sx, sy] of corners) {
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.moveTo(cx, cy + sy * arm);
    ctx.lineTo(cx, cy + sy * 12);
    ctx.quadraticCurveTo(cx, cy, cx + sx * 12, cy);
    ctx.lineTo(cx + sx * arm, cy);
    ctx.stroke();

    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(cx + sx * 15, cy + sy * 15, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawGoldenSpeckles(ctx, w, h, theme) {
  const dots = [
    [0.12, 0.15, 3.2, 0.42], [0.88, 0.13, 3.8, 0.5], [0.81, 0.27, 2.6, 0.36],
    [0.17, 0.33, 2.8, 0.4], [0.86, 0.44, 3.4, 0.42], [0.14, 0.57, 2.5, 0.34],
    [0.90, 0.69, 3.0, 0.4], [0.20, 0.83, 3.0, 0.36], [0.76, 0.87, 2.6, 0.32]
  ];
  ctx.save();
  for (const [px, py, r, a] of dots) {
    ctx.globalAlpha = a;
    ctx.fillStyle = theme.accent2;
    ctx.beginPath();
    ctx.arc(px * w, py * h, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Vẽ trọn vẹn thẻ Tổng Quan Thành Tích 9:16 (1080×1920) phong cách Trắng Ngà Cao Cấp.
 */
export function renderAchievementCardCanvas(canvas, profile, {
  signature = null,
  assets = {},
  statsCount = 1,
  displayOptions = {},
  includeBackdrop = true
} = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !profile) return;

  const w = canvas.width;
  const h = canvas.height;
  const sx = w / CARD_WIDTH;
  const sy = h / CARD_HEIGHT;
  const theme = profile.theme || getTierTheme(profile.tier);
  const showMssv = displayOptions.showMssv !== false && !profile.isAnonymous && Boolean(profile.mssv);
  const showAvatar = displayOptions.showAvatar !== false;
  const showRank = displayOptions.showRank !== false && Boolean(profile.rankLabel);
  const showSignature = !profile.isAnonymous && Boolean(signature?.strokes?.length);

  ctx.save();
  ctx.scale(sx, sy);

  // 1. Nền lụa trắng ngà Ivory-Pearl thanh lịch
  if (includeBackdrop) {
    const bgGrad = ctx.createRadialGradient(
      CARD_WIDTH * 0.5, CARD_HEIGHT * 0.24, 60,
      CARD_WIDTH * 0.5, CARD_HEIGHT * 0.48, CARD_HEIGHT * 0.82
    );
    bgGrad.addColorStop(0, theme.bgLight);
    bgGrad.addColorStop(0.58, theme.bgMid);
    bgGrad.addColorStop(1, theme.bgEdge);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  } else {
    ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  }

  drawUnified3DBduCrestBackdrop(ctx, CARD_WIDTH, CARD_HEIGHT, theme, assets.logoImg);
  drawGoldenSpeckles(ctx, CARD_WIDTH, CARD_HEIGHT, theme);
  drawFiligreeFrame(ctx, CARD_WIDTH, CARD_HEIGHT, theme);

  // 2. HEADER (Banner chính thống BDU góc trái + huy hiệu xếp loại góc phải)
  const headerCenterY = 142;

  // Tính trước huy hiệu Xếp loại góc phải trên để đảm bảo Banner không bao giờ chạm pill
  const pillText = `✦  ${String(profile.classification || theme.label).toUpperCase()}`;
  ctx.save();
  ctx.font = `800 24px ${FONT_DISPLAY}`;
  const pillW = Math.max(206, ctx.measureText(pillText).width + 56);
  const pillX = CARD_WIDTH - 76 - pillW;
  const pillY = headerCenterY - 30;
  const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX + pillW, pillY + 60);
  pillGrad.addColorStop(0, theme.pillBgStart);
  pillGrad.addColorStop(1, theme.pillBgEnd);
  ctx.shadowColor = theme.bgGlow;
  ctx.shadowBlur = 20;
  roundRectPath(ctx, pillX, pillY, pillW, 60, 30);
  ctx.fillStyle = pillGrad;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.pillInk;
  ctx.fillText(pillText, pillX + pillW / 2, pillY + 31);
  ctx.restore();

  // Banner chính thống BDU (`logo-bdu-eng.png`, cắt sát vùng nội dung 28..1754 × 174..718)
  const bannerLeftX = 78;
  const maxBannerW = Math.max(280, pillX - bannerLeftX - 28);
  if (assets.bannerImg && assets.bannerImg.naturalWidth >= 1000) {
    const scaleX = assets.bannerImg.naturalWidth / 1770;
    const scaleY = assets.bannerImg.naturalHeight / 1000;
    const cropSx = 28 * scaleX;
    const cropSy = 174 * scaleY;
    const cropSw = 1726 * scaleX;
    const cropSh = 544 * scaleY;
    const bannerAspect = cropSw / cropSh;

    let drawH = 104;
    let drawW = drawH * bannerAspect;
    if (drawW > maxBannerW) {
      drawW = maxBannerW;
      drawH = drawW / bannerAspect;
    }
    const drawY = headerCenterY - drawH / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    ctx.drawImage(assets.bannerImg, cropSx, cropSy, cropSw, cropSh, bannerLeftX, drawY, drawW, drawH);
    ctx.restore();
  } else {
    const headerY = 92;
    if (assets.logoImg) {
      ctx.save();
      ctx.shadowColor = 'rgba(180, 120, 24, 0.28)';
      ctx.shadowBlur = 18;
      ctx.drawImage(assets.logoImg, 76, headerY, 96, 96);
      ctx.restore();
    }
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `800 30px ${FONT_DISPLAY}`;
    ctx.fillStyle = theme.inkPrimary;
    ctx.fillText('ĐẠI HỌC BÌNH DƯƠNG', 188, headerY + 14);
    ctx.font = `700 21px ${FONT_MAIN}`;
    ctx.fillStyle = theme.accentRich;
    ctx.fillText(`BDU ACHIEVEMENT  ·  ${profile.academicYears || 'BDU PORTAL'}`, 188, headerY + 55);
    ctx.restore();
  }

  // 3. HERO IDENTITY (Ảnh đại diện sinh viên + Họ tên + MSSV + Khóa · Khoa · Lớp)
  const centerX = CARD_WIDTH / 2;
  const avatarCy = 408;
  const avatarR = 114;

  if (showAvatar) {
    // Vòng kim loại đôi + viền trắng gallery mat giúp ảnh thẻ nổi bật tinh tế
    ctx.save();
    const ringGrad = ctx.createLinearGradient(centerX - avatarR, avatarCy - avatarR, centerX + avatarR, avatarCy + avatarR);
    ringGrad.addColorStop(0, theme.pillBgStart);
    ringGrad.addColorStop(0.5, theme.accent2);
    ringGrad.addColorStop(1, theme.accentRich);
    ctx.shadowColor = 'rgba(15, 23, 42, 0.18)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.beginPath();
    ctx.arc(centerX, avatarCy, avatarR + 12, 0, Math.PI * 2);
    ctx.fillStyle = ringGrad;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, avatarCy, avatarR + 5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, avatarCy, avatarR, 0, Math.PI * 2);
    ctx.clip();

    const innerGrad = ctx.createRadialGradient(centerX - 24, avatarCy - 30, 12, centerX, avatarCy, avatarR);
    innerGrad.addColorStop(0, '#F8FAFC');
    innerGrad.addColorStop(1, '#E2E8F0');
    ctx.fillStyle = innerGrad;
    ctx.fillRect(centerX - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);

    if (assets.avatarImg && !profile.isAnonymous) {
      const img = assets.avatarImg;
      const ratio = Math.max((avatarR * 2) / img.naturalWidth, (avatarR * 2) / img.naturalHeight);
      const dw = img.naturalWidth * ratio;
      const dh = img.naturalHeight * ratio;
      // Căn thiên lên nhẹ (0.38) để không cắt đầu ảnh chân dung
      ctx.drawImage(img, centerX - dw / 2, avatarCy - dh * 0.42, dw, dh);
    } else {
      ctx.font = `800 76px ${FONT_DISPLAY}`;
      ctx.fillStyle = theme.accentRich;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(profile.initials || 'SV', centerX, avatarCy + 4);
    }
    ctx.restore();

    // Dấu tích xanh xác thực kiểu Facebook ở góc ảnh đại diện
    drawFacebookVerifiedBadge(ctx, centerX + 82, avatarCy + 82, 29);
  }

  // Danh hiệu học tập viết hoa toàn bộ: SINH VIÊN XUẤT SẮC / SINH VIÊN GIỎI / SINH VIÊN TỐT
  const honorTitle = resolveStudentHonorTitle(profile).toUpperCase();
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `800 24px ${FONT_DISPLAY}`;
  ctx.fillStyle = theme.accentRich;
  ctx.fillText(honorTitle, centerX, 556);

  // Họ tên sinh viên (Mực đen than siêu sắc nét trên nền sáng)
  const upperName = String(profile.fullName || 'SINH VIÊN BDU').toUpperCase();
  const nameSize = fitFontSize(ctx, upperName, CARD_WIDTH - 148, 66, 38, 900, FONT_DISPLAY);
  ctx.font = `900 ${nameSize}px ${FONT_DISPLAY}`;
  ctx.fillStyle = theme.inkPrimary;
  ctx.fillText(truncateText(ctx, upperName, CARD_WIDTH - 148), centerX, 598);
  ctx.restore();

  // MSSV pill
  let nextY = 684;
  if (showMssv) {
    const mssvText = `MSSV  ·  ${profile.mssv}`;
    ctx.save();
    ctx.font = `700 26px ${FONT_MONO}`;
    const mw = ctx.measureText(mssvText).width + 54;
    roundRectPath(ctx, centerX - mw / 2, nextY, mw, 48, 24);
    ctx.fillStyle = theme.inkPrimary;
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(mssvText, centerX, nextY + 25);
    ctx.restore();
    nextY += 70;
  } else {
    nextY += 16;
  }

  // Hàng chips: Khóa · Khoa · Lớp (mã lớp ngắn chuẩn như 27TH03)
  const chips = [];
  if (profile.cohort) chips.push({ prefix: 'Khóa', value: profile.cohort });
  if (profile.faculty) chips.push({ prefix: 'Khoa', value: profile.faculty });
  if (profile.className && !profile.isAnonymous) chips.push({ prefix: 'Lớp', value: profile.className });

  if (chips.length) {
    ctx.save();
    ctx.font = `600 24px ${FONT_MAIN}`;
    const chipGap = 14;
    const chipH = 52;
    const measured = chips.map((c) => {
      const label = `${c.prefix} ${c.value}`;
      const clipped = truncateText(ctx, label, 460);
      const cw = ctx.measureText(clipped).width + 42;
      return { ...c, clipped, cw };
    });

    const maxRowW = CARD_WIDTH - 148;
    const rows = [];
    let row = [];
    let rowW = 0;
    for (const item of measured) {
      const added = row.length ? chipGap + item.cw : item.cw;
      if (row.length && rowW + added > maxRowW) {
        rows.push({ items: row, totalW: rowW });
        row = [item];
        rowW = item.cw;
      } else {
        row.push(item);
        rowW += added;
      }
    }
    if (row.length) rows.push({ items: row, totalW: rowW });

    rows.slice(0, 2).forEach((r, rIdx) => {
      let curX = centerX - r.totalW / 2;
      const curY = nextY + rIdx * (chipH + 12);
      for (const item of r.items) {
        roundRectPath(ctx, curX, curY, item.cw, chipH, 14);
        ctx.fillStyle = theme.surfaceStrong;
        ctx.fill();
        ctx.strokeStyle = theme.borderRgba;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = `600 23px ${FONT_MAIN}`;
        const prefixW = ctx.measureText(`${item.prefix} `).width;
        ctx.fillStyle = theme.inkSecondary;
        ctx.fillText(item.prefix, curX + 20, curY + chipH / 2 + 1);
        ctx.fillStyle = theme.inkPrimary;
        ctx.font = `800 23px ${FONT_MAIN}`;
        const valOnly = item.clipped.slice(item.prefix.length + 1);
        ctx.fillText(valOnly, curX + 20 + prefixW, curY + chipH / 2 + 1);

        curX += item.cw + chipGap;
      }
    });
    nextY += Math.min(2, rows.length) * (chipH + 12) + 22;
    ctx.restore();
  }

  // 4. CORE METRICS BENTO (Ô sứ trắng nổi nhẹ trên nền ngà)
  const bentoX = 76;
  const bentoW = CARD_WIDTH - 152;
  const heroCardY = Math.max(936, nextY + 24);
  const heroCardH = 304;

  // 4A. Hero GPA 4.0 Card
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  roundRectPath(ctx, bentoX, heroCardY, bentoW, heroCardH, 32);
  ctx.fillStyle = theme.surfaceStrong;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = theme.borderRgba;
  ctx.lineWidth = 2.8;
  ctx.stroke();

  // Nhãn GPA 4.0 + Rank pill
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `800 25px ${FONT_DISPLAY}`;
  ctx.fillStyle = theme.inkSecondary;
  ctx.fillText('GPA TÍCH LŨY (HỆ 4.0)', bentoX + 42, heroCardY + 38);

  if (showRank) {
    const rankStr = `♛  ${profile.rankLabel}`;
    ctx.font = `800 23px ${FONT_MAIN}`;
    const rw = Math.min(360, ctx.measureText(rankStr).width + 44);
    const rx = bentoX + bentoW - 42 - rw;
    const ry = heroCardY + 28;
    roundRectPath(ctx, rx, ry, rw, 50, 25);
    ctx.fillStyle = theme.accentSoft;
    ctx.fill();
    ctx.strokeStyle = theme.borderRgba;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = theme.accentRich;
    ctx.fillText(truncateText(ctx, rankStr, rw - 24), rx + rw / 2, ry + 26);
  }

  // Số GPA 4.0 lớn
  const displayGpa4 = profile.gpa4 !== null
    ? (profile.gpa4 * statsCount).toFixed(2)
    : '--';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `900 118px ${FONT_DISPLAY}`;
  const numGrad = ctx.createLinearGradient(0, heroCardY + 95, 0, heroCardY + 215);
  numGrad.addColorStop(0, theme.inkPrimary);
  numGrad.addColorStop(0.65, theme.accentRich);
  numGrad.addColorStop(1, theme.accent2);
  ctx.fillStyle = numGrad;
  ctx.fillText(displayGpa4, bentoX + 42, heroCardY + 196);
  const numW = ctx.measureText(displayGpa4).width;

  ctx.font = `700 38px ${FONT_DISPLAY}`;
  ctx.fillStyle = theme.inkSecondary;
  ctx.fillText('/ 4.00', bentoX + 54 + numW, heroCardY + 196);

  ctx.textAlign = 'right';
  ctx.font = `700 27px ${FONT_MAIN}`;
  ctx.fillStyle = theme.accentRich;
  ctx.fillText(theme.motto, bentoX + bentoW - 42, heroCardY + 192);

  // Thanh tiến độ GPA
  const barX = bentoX + 42;
  const barY = heroCardY + 234;
  const barW = bentoW - 84;
  const barH = 16;
  const targetRatio = profile.gpa4 !== null
    ? Math.max(0.06, Math.min(1, profile.gpa4 / 4))
    : (profile.gpa10 !== null ? Math.max(0.06, Math.min(1, profile.gpa10 / 10)) : 0.5);
  const fillW = Math.max(16, barW * targetRatio * statsCount);

  roundRectPath(ctx, barX, barY, barW, barH, 8);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.09)';
  ctx.fill();

  const fillGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
  fillGrad.addColorStop(0, theme.accentRich);
  fillGrad.addColorStop(0.55, theme.accent2);
  fillGrad.addColorStop(1, theme.pillBgStart);
  roundRectPath(ctx, barX, barY, fillW, barH, 8);
  ctx.fillStyle = fillGrad;
  ctx.fill();
  ctx.restore();

  // 4B. 3 Ô Chỉ số phụ (GPA 10 · Tín chỉ đạt · Xếp loại)
  const subY = heroCardY + heroCardH + 28;
  const subGap = 20;
  const subW = (bentoW - subGap * 2) / 3;
  const subH = 212;

  const displayGpa10 = profile.gpa10 !== null ? (profile.gpa10 * statsCount).toFixed(2) : '--';
  const displayCredits = `${Math.round((profile.credits || 0) * statsCount)} TC`;
  const miniCards = [
    {
      label: 'GPA HỆ 10',
      value: displayGpa10,
      sub: 'Tích lũy',
      accent: true
    },
    {
      label: 'TÍN CHỈ ĐẠT',
      value: displayCredits,
      sub: profile.passedCourses > 0 ? `${profile.passedCourses} môn đạt` : 'Tích lũy',
      accent: false
    },
    {
      label: 'XẾP LOẠI',
      value: profile.classification || theme.label,
      sub: profile.rankTopCaption || theme.label,
      accent: true
    }
  ];

  miniCards.forEach((item, idx) => {
    const cxCard = bentoX + idx * (subW + subGap);
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.06)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    roundRectPath(ctx, cxCard, subY, subW, subH, 26);
    ctx.fillStyle = theme.surfaceBg;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const midX = cxCard + subW / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `800 21px ${FONT_DISPLAY}`;
    ctx.fillStyle = theme.inkSecondary;
    ctx.fillText(item.label, midX, subY + 32);

    const valSize = fitFontSize(ctx, item.value, subW - 28, 46, 28, 900, FONT_DISPLAY);
    ctx.font = `900 ${valSize}px ${FONT_DISPLAY}`;
    ctx.fillStyle = item.accent ? theme.accentRich : theme.inkPrimary;
    ctx.fillText(truncateText(ctx, item.value, subW - 24), midX, subY + 84);

    ctx.font = `600 22px ${FONT_MAIN}`;
    ctx.fillStyle = theme.inkSecondary;
    ctx.fillText(truncateText(ctx, item.sub, subW - 24), midX, subY + 154);
    ctx.restore();
  });

  // 5. FOOTER CERTIFICATION + HANDWRITTEN SIGNATURE STAMP
  const footerLineY = 1585;
  ctx.save();
  const divGrad = ctx.createLinearGradient(bentoX, footerLineY, bentoX + bentoW, footerLineY);
  divGrad.addColorStop(0, 'rgba(15, 23, 42, 0.04)');
  divGrad.addColorStop(0.5, theme.borderRgba);
  divGrad.addColorStop(1, 'rgba(15, 23, 42, 0.04)');
  ctx.fillStyle = divGrad;
  ctx.fillRect(bentoX, footerLineY, bentoW, 2.5);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `800 27px ${FONT_DISPLAY}`;
  ctx.fillStyle = theme.inkPrimary;
  ctx.fillText('◈  BDU TỰ HỌC · VERIFIED', bentoX, footerLineY + 58);
  ctx.font = `700 22px ${FONT_MAIN}`;
  ctx.fillStyle = theme.inkSecondary;
  ctx.fillText('HỌC  ·  HỎI  ·  HIỂU  ·  HÀNH', bentoX, footerLineY + 102);
  ctx.restore();

  if (showSignature) {
    const prepared = prepareSignatureForPlayback(signature);
    drawVectorSignature(ctx, prepared, {
      x: CARD_SIGNATURE_BOX.x,
      y: CARD_SIGNATURE_BOX.y,
      width: CARD_SIGNATURE_BOX.width,
      height: CARD_SIGNATURE_BOX.height,
      progress: 1,
      scaleWidth: 1.55,
      glowBoost: 0.75
    });

    const prefixText = 'Được xác nhận bởi ';
    const signerName = String(profile.fullName || 'Sinh viên BDU').trim();
    const maxCertW = 540;
    const certSize = fitFontSize(ctx, `${prefixText}${signerName}`, maxCertW, 22, 16, 800, FONT_MAIN);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `600 ${certSize}px ${FONT_MAIN}`;
    const prefixW = ctx.measureText(prefixText).width;
    ctx.font = `800 ${certSize}px ${FONT_MAIN}`;
    const clippedName = truncateText(ctx, signerName, Math.max(120, maxCertW - prefixW));
    const nameW = ctx.measureText(clippedName).width;
    const rightEdge = CARD_WIDTH - 76;

    ctx.font = `600 ${certSize}px ${FONT_MAIN}`;
    ctx.fillStyle = theme.inkSecondary;
    ctx.fillText(prefixText, rightEdge - (prefixW + nameW), footerLineY + 174);
    ctx.font = `800 ${certSize}px ${FONT_MAIN}`;
    ctx.fillStyle = theme.inkPrimary;
    ctx.fillText(clippedName, rightEdge - nameW, footerLineY + 174);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Fallback thuần Canvas 2D cho thiết bị không có WebGL (nền trắng ngà + banner chính thống).
 */
export function renderFallback2DFrame(canvas, {
  profile,
  preparedSignature,
  signatureRaw,
  assets,
  bannerCanvas,
  staticCardCanvas = null,
  displayOptions,
  elapsedSec
}) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !profile) return;

  const w = canvas.width;
  const h = canvas.height;
  const sx = w / CARD_WIDTH;
  const sy = h / CARD_HEIGHT;
  const theme = profile.theme || getTierTheme(profile.tier);
  const tl = evaluateTimeline(elapsedSec, { hasSignature: Boolean(preparedSignature) });

  ctx.save();
  ctx.scale(sx, sy);

  const bg = ctx.createRadialGradient(CARD_WIDTH / 2, CARD_HEIGHT * 0.35, 80, CARD_WIDTH / 2, CARD_HEIGHT / 2, CARD_HEIGHT * 0.82);
  bg.addColorStop(0, theme.bgLight);
  bg.addColorStop(0.62, theme.bgMid);
  bg.addColorStop(1, theme.bgEdge);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  drawGoldenSpeckles(ctx, CARD_WIDTH, CARD_HEIGHT, theme);

  // ACT 1: Logo BDU ban đầu giữa màn hình -> trượt trái & kéo mở liền mạch từng chữ ngay sát mép logo
  if (tl.introVisible) {
    const m = tl.logoMorphToBanner;
    const d = tl.introDissolve;
    const alpha = Math.max(0, Math.min(1, tl.logoEnter * 1.4) * (1 - d));

    const totalBannerW = 936;
    const pxScale = totalBannerW / OFFICIAL_BANNER_CROP.fullWidthPx;
    const morphedLogoSize = OFFICIAL_BANNER_CROP.crestSizePx * pxScale;
    const soloLogoSize = 440;
    const logoSize = (soloLogoSize * (1 - m) + morphedLogoSize * m)
      * (0.35 + 0.65 * tl.logoEnter)
      * (1 + 0.04 * d);

    const targetLogoX = CARD_WIDTH * 0.5 + OFFICIAL_BANNER_CROP.crestOffsetFromCenterPx * pxScale;
    const logoCenterX = CARD_WIDTH * 0.5 * (1 - m) + targetLogoX * m;
    const logoCenterY = CARD_HEIGHT * 0.47 - 30 * d;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Vòng sáng mảnh quanh logo ban đầu (mờ dần sạch khi gắn thành banner)
    ctx.save();
    ctx.translate(logoCenterX, logoCenterY);
    ctx.strokeStyle = theme.borderRgba;
    ctx.lineWidth = 3.5;
    ctx.globalAlpha = alpha * ((1 - m) ** 2);
    ctx.beginPath();
    ctx.arc(0, 0, 265 * (0.35 + 0.65 * tl.logoEnter), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Phần chữ chính thống gắn liền ngay sát mép phải của Logo và mở dần đều 1:1 đến hết chữ
    if (bannerCanvas && tl.bannerUnmask > 0.005) {
      const bw = OFFICIAL_BANNER_CROP.sw * pxScale;
      const bh = OFFICIAL_BANNER_CROP.sh * pxScale;
      const officialGap = (OFFICIAL_BANNER_CROP.wordmarkOffsetFromCenterPx - OFFICIAL_BANNER_CROP.sw * 0.5)
        - (OFFICIAL_BANNER_CROP.crestOffsetFromCenterPx + OFFICIAL_BANNER_CROP.crestSizePx * 0.5);
      const bx = logoCenterX + logoSize * 0.5 + officialGap * pxScale * m;
      const by = logoCenterY - bh * 0.5;
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by - 24, bw * tl.bannerUnmask, bh + 48);
      ctx.clip();
      ctx.drawImage(bannerCanvas, bx, by, bw, bh);
      ctx.restore();
    }

    if (assets?.logoImg) {
      ctx.save();
      ctx.shadowColor = theme.bgGlow;
      ctx.shadowBlur = 24 * (1 - m * 0.5);
      ctx.drawImage(assets.logoImg, logoCenterX - logoSize / 2, logoCenterY - logoSize / 2, logoSize, logoSize);
      ctx.restore();
    }
    ctx.restore();
  }

  // ACT 4: Thẻ tổng quan 9:16 vén màn mượt ngay phía sau chữ ký đang lướt về chân thẻ
  if (tl.cardOpacity > 0.01) {
    ctx.save();
    ctx.globalAlpha = tl.cardOpacity;
    const scale = 0.96 + 0.04 * tl.cardEnter;
    const revealH = CARD_HEIGHT * tl.cardUnveil;
    ctx.beginPath();
    ctx.rect(0, 0, CARD_WIDTH, revealH);
    ctx.clip();
    ctx.translate(CARD_WIDTH / 2, CARD_HEIGHT / 2);
    ctx.scale(scale, scale);
    ctx.translate(-CARD_WIDTH / 2, -CARD_HEIGHT / 2);
    if (staticCardCanvas) {
      ctx.drawImage(staticCardCanvas, 0, 0, CARD_WIDTH, CARD_HEIGHT);
    } else {
      ctx.scale(1 / sx, 1 / sy);
      renderAchievementCardCanvas(canvas, profile, {
        signature: signatureRaw,
        assets,
        statsCount: 1,
        displayOptions,
        includeBackdrop: true
      });
    }
    ctx.restore();
  }

  // ACT 2 & 3: Chữ ký viết từng nét rồi lướt khít vào đúng ô chân thẻ (vẽ đè trên thẻ đang mở)
  if (tl.signatureVisible && preparedSignature) {
    const dock = tl.signatureDock;
    const sigW = 820 * (1 - dock) + CARD_SIGNATURE_BOX.width * dock;
    const sigH = 340 * (1 - dock) + CARD_SIGNATURE_BOX.height * dock;
    const sigX = (CARD_WIDTH - sigW) * 0.5 * (1 - dock) + CARD_SIGNATURE_BOX.x * dock;
    const sigY = (CARD_HEIGHT * 0.46 - sigH * 0.5) * (1 - dock) + CARD_SIGNATURE_BOX.y * dock;

    ctx.save();
    ctx.globalAlpha = tl.sigStageOpacity;
    if (dock < 0.5) {
      ctx.textAlign = 'center';
      ctx.font = `800 28px ${FONT_DISPLAY}`;
      ctx.fillStyle = theme.accentRich;
      ctx.globalAlpha = tl.sigStageOpacity * (1 - dock * 2.0);
      ctx.fillText('XÁC THỰC DẤU ẤN CÁ NHÂN', CARD_WIDTH / 2, CARD_HEIGHT * 0.31);
    }
    ctx.globalAlpha = tl.sigStageOpacity;
    const res = drawVectorSignature(ctx, preparedSignature, {
      x: sigX,
      y: sigY,
      width: sigW,
      height: sigH,
      progress: tl.signatureDraw,
      scaleWidth: 2.3 * (1 - dock * 0.32),
      glowBoost: 1.0
    });

    if (res?.drawing && res.tip) {
      const flare = ctx.createRadialGradient(res.tip.px, res.tip.py, 2, res.tip.px, res.tip.py, 36);
      flare.addColorStop(0, theme.accent2);
      flare.addColorStop(0.45, theme.accentSoft);
      flare.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = flare;
      ctx.beginPath();
      ctx.arc(res.tip.px, res.tip.py, 36, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ACT 3: Vòng sóng ánh kim dịu lan từ tâm chữ ký
  if (tl.shockwave > 0 && tl.shockwave < 1) {
    ctx.save();
    const r = 90 + tl.shockwave * 880;
    ctx.strokeStyle = theme.accent2;
    ctx.lineWidth = Math.max(2, 10 * (1 - tl.shockwave));
    ctx.globalAlpha = (1 - tl.shockwave) * 0.42;
    ctx.beginPath();
    ctx.arc(CARD_WIDTH / 2, CARD_HEIGHT * 0.48, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}
