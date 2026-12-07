/**
 * Bộ kiểm duyệt và chuẩn hóa dữ liệu chữ ký tay dạng vector (dùng chung cho
 * identity/student-signature.service.js và services/community.service.js).
 *
 * Lưu dạng vector chuẩn hóa [0..1] x [0..1] giúp:
 *  - Dung lượng gọn (~3-12 KB/sinh viên)
 *  - Tái hiện chính xác hoạt họa viết từng nét theo đúng nhịp tay ký
 *  - Chống XSS / nhúng SVG độc hại (không nhận raw HTML/SVG string).
 */

export const SIGNATURE_PEN_STYLES = Object.freeze([
  'obsidian-ink',
  'gold-foil',
  'royal-ink',
  'pearl-white',
  'crimson-seal'
]);

const PEN_STYLE_SET = new Set(SIGNATURE_PEN_STYLES);

export const SIGNATURE_LIMITS = Object.freeze({
  MAX_STROKES: 40,
  MIN_POINTS: 2,
  MAX_POINTS: 2500,
  MAX_ATTACHMENT_POINTS: 600,
  MAX_JSON_BYTES: 64 * 1024,
  MIN_STROKE_WIDTH: 1.5,
  MAX_STROKE_WIDTH: 8,
  MIN_ASPECT: 1.2,
  MAX_ASPECT: 4.0,
  MAX_TIME_MS: 60_000
});

function round4(num) {
  return Math.round(num * 10_000) / 10_000;
}

function round2(num) {
  return Math.round(num * 100) / 100;
}

function clamp(num, min, max) {
  return Math.min(max, Math.max(min, num));
}

function normalizePoint(raw, prevTime) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Array.isArray(raw) ? Number(raw[0]) : Number(raw.x);
  const y = Array.isArray(raw) ? Number(raw[1]) : Number(raw.y);
  const rawT = Array.isArray(raw) ? raw[2] : raw.t;
  const parsedT = rawT === undefined || rawT === null ? prevTime : Number(rawT);

  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(parsedT)) return null;
  if (x < -0.05 || x > 1.05 || y < -0.05 || y > 1.05) return null;

  const t = Math.round(clamp(Math.max(prevTime, parsedT), 0, SIGNATURE_LIMITS.MAX_TIME_MS));
  return {
    x: round4(clamp(x, 0, 1)),
    y: round4(clamp(y, 0, 1)),
    t
  };
}

/**
 * Kiểm tra & chuẩn hóa payload chữ ký gửi lên từ Signature Studio.
 * Trả `{ signature, pointCount }` hoặc `null` nếu không hợp lệ.
 */
export function sanitizeSignaturePayload(raw, { maxPoints = SIGNATURE_LIMITS.MAX_POINTS } = {}) {
  if (!raw || typeof raw !== 'object') return null;

  const rawStrokes = Array.isArray(raw.strokes) ? raw.strokes : null;
  if (!rawStrokes || rawStrokes.length === 0 || rawStrokes.length > SIGNATURE_LIMITS.MAX_STROKES) {
    return null;
  }

  const rawPen = String(raw.penStyle ?? raw.pen_style ?? 'gold-foil').trim().toLowerCase();
  const penStyle = PEN_STYLE_SET.has(rawPen) ? rawPen : 'gold-foil';

  const parsedWidth = Number(raw.strokeWidth ?? raw.stroke_width ?? 3.5);
  const strokeWidth = Number.isFinite(parsedWidth)
    ? round2(clamp(parsedWidth, SIGNATURE_LIMITS.MIN_STROKE_WIDTH, SIGNATURE_LIMITS.MAX_STROKE_WIDTH))
    : 3.5;

  const parsedAspect = Number(raw.aspect ?? 2.4);
  const aspect = Number.isFinite(parsedAspect)
    ? round2(clamp(parsedAspect, SIGNATURE_LIMITS.MIN_ASPECT, SIGNATURE_LIMITS.MAX_ASPECT))
    : 2.4;

  const cleanStrokes = [];
  let pointCount = 0;
  let lastGlobalTime = 0;

  for (const stroke of rawStrokes) {
    if (!Array.isArray(stroke) || stroke.length === 0) continue;
    const cleanStroke = [];
    for (const rawPt of stroke) {
      const pt = normalizePoint(rawPt, lastGlobalTime);
      if (!pt) return null;
      // Bỏ qua điểm trùng hệt tọa độ liền trước để giữ payload sạch gọn
      const prev = cleanStroke[cleanStroke.length - 1];
      if (prev && Math.abs(prev.x - pt.x) < 0.0002 && Math.abs(prev.y - pt.y) < 0.0002) {
        continue;
      }
      lastGlobalTime = pt.t;
      cleanStroke.push(pt);
      pointCount += 1;
      if (pointCount > maxPoints) return null;
    }
    if (cleanStroke.length >= 2) {
      cleanStrokes.push(cleanStroke);
    }
  }

  if (cleanStrokes.length === 0 || pointCount < SIGNATURE_LIMITS.MIN_POINTS) {
    return null;
  }

  // Dịch mốc thời gian bắt đầu về 0 để phát lại luôn khớp từ giây đầu
  const t0 = cleanStrokes[0][0].t;
  if (t0 > 0) {
    for (const stroke of cleanStrokes) {
      for (const pt of stroke) {
        pt.t = Math.max(0, pt.t - t0);
      }
    }
  }

  const signature = {
    version: 1,
    aspect,
    penStyle,
    strokeWidth,
    strokes: cleanStrokes
  };

  const byteLen = Buffer.byteLength(JSON.stringify(signature), 'utf8');
  if (byteLen > SIGNATURE_LIMITS.MAX_JSON_BYTES) return null;

  return { signature, pointCount };
}

/**
 * Rút gọn thêm chữ ký khi đính kèm vào thẻ `achievement_card` trên BDU Confession
 * để tổng kích thước JSON bài viết luôn nhẹ (~<= 600 điểm).
 */
export function compactSignatureForAttachment(raw) {
  const checked = sanitizeSignaturePayload(raw, { maxPoints: SIGNATURE_LIMITS.MAX_POINTS });
  if (!checked) return null;
  const { signature, pointCount } = checked;
  if (pointCount <= SIGNATURE_LIMITS.MAX_ATTACHMENT_POINTS) {
    return signature;
  }

  const ratio = SIGNATURE_LIMITS.MAX_ATTACHMENT_POINTS / pointCount;
  const reducedStrokes = signature.strokes.map((stroke) => {
    const targetLen = Math.max(2, Math.floor(stroke.length * ratio));
    if (stroke.length <= targetLen) return stroke;
    const out = [stroke[0]];
    const step = (stroke.length - 1) / (targetLen - 1);
    for (let i = 1; i < targetLen - 1; i += 1) {
      out.push(stroke[Math.round(i * step)]);
    }
    out.push(stroke[stroke.length - 1]);
    return out;
  });

  const rechecked = sanitizeSignaturePayload(
    { ...signature, strokes: reducedStrokes },
    { maxPoints: SIGNATURE_LIMITS.MAX_ATTACHMENT_POINTS }
  );
  return rechecked ? rechecked.signature : null;
}
