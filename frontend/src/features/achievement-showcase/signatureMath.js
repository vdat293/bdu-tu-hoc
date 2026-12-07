/**
 * Thuật toán toán học thuần xử lý chữ ký tay dạng vector:
 *  - Ramer-Douglas-Peucker (rút gọn nhiễu tọa độ, giữ nguyên đường cong)
 *  - Catmull-Rom spline resampling (nội suy nét mượt cho cả Three.js 3D & Canvas 2D)
 *  - Velocity-sensitive stroke width (mô phỏng nét thanh nét đậm bút máy)
 *  - Chuẩn hóa thời gian viết lại theo tiến độ progress ∈ [0..1]
 */

export const SIGNATURE_PEN_STYLES = Object.freeze({
  'obsidian-ink': {
    id: 'obsidian-ink',
    label: 'Mực Đen Bút Máy',
    stops: ['#0f172a', '#1e293b', '#334155'],
    glow: 'rgba(15, 23, 42, 0.26)',
    hex: 0x0f172a,
    coreHex: 0x475569
  },
  'gold-foil': {
    id: 'gold-foil',
    label: 'Vàng Đồng Ánh Kim',
    stops: ['#92400e', '#d97706', '#b45309'],
    glow: 'rgba(217, 119, 6, 0.36)',
    hex: 0xd97706,
    coreHex: 0xfef3c7
  },
  'royal-ink': {
    id: 'royal-ink',
    label: 'Xanh Mực BDU',
    stops: ['#1e3a8a', '#1d4ed8', '#2563eb'],
    glow: 'rgba(29, 78, 216, 0.32)',
    hex: 0x1d4ed8,
    coreHex: 0x93c5fd
  },
  'crimson-seal': {
    id: 'crimson-seal',
    label: 'Đỏ Ấn Son BDU',
    stops: ['#991b1b', '#dc2626', '#b91c1c'],
    glow: 'rgba(220, 38, 38, 0.32)',
    hex: 0xdc2626,
    coreHex: 0xfecaca
  },
  // Giữ tương thích ngược cho chữ ký đã lưu với khóa cũ 'pearl-white' trên nền sáng
  'pearl-white': {
    id: 'pearl-white',
    label: 'Bạc Xám',
    stops: ['#334155', '#475569', '#64748b'],
    glow: 'rgba(71, 85, 105, 0.28)',
    hex: 0x475569,
    coreHex: 0xcbd5e1,
    legacyOnly: true
  }
});

export function getPenStyleMeta(penStyle) {
  return SIGNATURE_PEN_STYLES[penStyle] || SIGNATURE_PEN_STYLES['obsidian-ink'];
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function round4(v) {
  return Math.round(v * 10_000) / 10_000;
}

function pointSegmentDist(pt, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-10) {
    return Math.hypot(pt.x - a.x, pt.y - a.y);
  }
  const t = clamp(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq, 0, 1);
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

/** Rút gọn điểm trên một nét bằng Ramer-Douglas-Peucker. */
export function simplifyStrokeRDP(points, epsilon = 0.0022) {
  if (!Array.isArray(points) || points.length <= 2) return points ? [...points] : [];
  let maxDist = 0;
  let splitIdx = 0;
  const last = points.length - 1;
  for (let i = 1; i < last; i += 1) {
    const d = pointSegmentDist(points[i], points[0], points[last]);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = simplifyStrokeRDP(points.slice(0, splitIdx + 1), epsilon);
    const right = simplifyStrokeRDP(points.slice(splitIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[last]];
}

/** Chuẩn hóa danh sách nét trước khi gửi lên server (giữ gọn ~<= 1800 điểm). */
export function normalizeSignatureForSave(rawStrokes, { penStyle = 'gold-foil', strokeWidth = 3.5, aspect = 2.4 } = {}) {
  if (!Array.isArray(rawStrokes)) return null;
  const simplified = [];
  let t0 = null;

  for (const stroke of rawStrokes) {
    if (!Array.isArray(stroke) || stroke.length < 2) continue;
    const reduced = simplifyStrokeRDP(stroke, 0.0022);
    if (reduced.length < 2) continue;
    const mapped = reduced.map((pt) => {
      const tVal = Number.isFinite(pt.t) ? pt.t : 0;
      if (t0 === null) t0 = tVal;
      return {
        x: round4(clamp(pt.x, 0, 1)),
        y: round4(clamp(pt.y, 0, 1)),
        t: Math.max(0, Math.round(tVal - t0))
      };
    });
    simplified.push(mapped);
  }

  if (!simplified.length) return null;

  // Nếu vẫn nhiều điểm hơn 1800, rút thưa nhẹ theo bước đều
  let totalPoints = simplified.reduce((sum, s) => sum + s.length, 0);
  let strokes = simplified;
  if (totalPoints > 1800) {
    const ratio = 1800 / totalPoints;
    strokes = simplified.map((s) => {
      const target = Math.max(2, Math.floor(s.length * ratio));
      if (s.length <= target) return s;
      const out = [s[0]];
      const step = (s.length - 1) / (target - 1);
      for (let i = 1; i < target - 1; i += 1) {
        out.push(s[Math.round(i * step)]);
      }
      out.push(s[s.length - 1]);
      return out;
    });
  }

  return {
    version: 1,
    aspect: Math.round(clamp(aspect, 1.2, 4.0) * 100) / 100,
    penStyle: SIGNATURE_PEN_STYLES[penStyle] ? penStyle : 'gold-foil',
    strokeWidth: Math.round(clamp(strokeWidth, 1.5, 8) * 100) / 100,
    strokes
  };
}

/** Nội suy Catmull-Rom cho một nét vẽ, kèm tính độ rộng theo vận tốc bút. */
export function resampleCatmullRom(points, spacing = 0.006) {
  if (!Array.isArray(points) || points.length < 2) return [];

  const result = [];
  const n = points.length;

  for (let i = 0; i < n - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(n - 1, i + 2)];

    const segDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const segDt = Math.max(8, (p2.t ?? 0) - (p1.t ?? 0));
    const speed = segDist / segDt; // units/ms
    // Tay đi càng nhanh nét càng thanh, dừng/uốn chậm nét đậm hơn
    const widthFactor = clamp(1.22 - speed * 140, 0.48, 1.25);
    const steps = Math.max(1, Math.min(24, Math.ceil(segDist / spacing)));

    for (let s = 0; s < steps; s += 1) {
      const u = s / steps;
      const u2 = u * u;
      const u3 = u2 * u;

      const x = 0.5 * (
        (2 * p1.x)
        + (-p0.x + p2.x) * u
        + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2
        + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3
      );
      const y = 0.5 * (
        (2 * p1.y)
        + (-p0.y + p2.y) * u
        + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2
        + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3
      );

      result.push({ x: clamp(x, 0, 1), y: clamp(y, 0, 1), w: widthFactor });
    }
  }

  const tail = points[n - 1];
  result.push({ x: clamp(tail.x, 0, 1), y: clamp(tail.y, 0, 1), w: 0.55 });

  // Bo thuôn nhẹ 2 đầu nét cho cảm giác bút máy mượt mà
  const len = result.length;
  for (let i = 0; i < len; i += 1) {
    const startTaper = Math.min(1, (i + 1) / Math.min(6, len));
    const endTaper = Math.min(1, (len - i) / Math.min(8, len));
    result[i].w *= 0.45 + 0.55 * Math.min(startTaper, endTaper);
  }
  return result;
}

/**
 * Chuẩn bị chữ ký cho hoạt họa tái hiện mượt:
 *  - Tính lại bounding box để tự căn giữa đẹp trong khung 9:16
 *  - Tính tổng chiều dài đường cong và gán tỷ lệ thời gian cho từng nét
 *    (nén khoảng nghỉ giữa 2 nét để không bị "đứng hình" khi phát)
 */
export function prepareSignatureForPlayback(signature) {
  if (!signature || !Array.isArray(signature.strokes) || !signature.strokes.length) {
    return null;
  }

  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;

  const smoothStrokes = [];
  for (const rawStroke of signature.strokes) {
    const pts = resampleCatmullRom(rawStroke, 0.0055);
    if (pts.length < 2) continue;
    let length = 0;
    const cumLengths = [0];
    for (let i = 0; i < pts.length; i += 1) {
      if (pts[i].x < minX) minX = pts[i].x;
      if (pts[i].x > maxX) maxX = pts[i].x;
      if (pts[i].y < minY) minY = pts[i].y;
      if (pts[i].y > maxY) maxY = pts[i].y;
      if (i > 0) {
        length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        cumLengths.push(length);
      }
    }
    smoothStrokes.push({ points: pts, length: Math.max(0.001, length), cumLengths });
  }

  if (!smoothStrokes.length) return null;

  // Chuẩn hóa nhẹ vào hộp căn giữa [0.06..0.94] giữ nguyên tỷ lệ gốc
  const spanX = Math.max(0.08, maxX - minX);
  const spanY = Math.max(0.08, maxY - minY);
  const aspect = Number(signature.aspect) || 2.4;
  // Tỷ lệ phóng đều giữ đúng dáng chữ ký gốc
  const scale = Math.min(0.86 / spanX, 0.78 / spanY);
  const offsetX = 0.5 - ((minX + maxX) / 2) * scale;
  const offsetY = 0.5 - ((minY + maxY) / 2) * scale;

  const centeredStrokes = smoothStrokes.map((s) => ({
    ...s,
    points: s.points.map((p) => ({
      x: clamp(p.x * scale + offsetX, 0.03, 0.97),
      y: clamp(p.y * scale + offsetY, 0.04, 0.96),
      w: p.w
    }))
  }));

  const gapWeight = 0.06;
  const totalDrawLen = centeredStrokes.reduce((sum, s) => sum + s.length, 0);
  const totalWeight = totalDrawLen + Math.max(0, centeredStrokes.length - 1) * gapWeight * totalDrawLen / centeredStrokes.length;

  let cursor = 0;
  const timedStrokes = centeredStrokes.map((s, idx) => {
    const startP = cursor / totalWeight;
    cursor += s.length;
    const endP = cursor / totalWeight;
    if (idx < centeredStrokes.length - 1) {
      cursor += gapWeight * totalDrawLen / centeredStrokes.length;
    }
    return {
      ...s,
      startP,
      endP
    };
  });

  return {
    aspect,
    penStyle: signature.penStyle || 'gold-foil',
    strokeWidth: Number(signature.strokeWidth) || 3.5,
    strokes: timedStrokes
  };
}

/**
 * Lấy danh sách các nét đã vẽ tại mốc progress ∈ [0..1],
 * đồng thời trả về tọa độ & hướng chuyển động của đầu ngòi bút (tip) cho hạt sáng.
 */
export function sampleSignatureProgress(prepared, progress01) {
  if (!prepared || !prepared.strokes.length) {
    return { activeStrokes: [], tip: null, drawing: false };
  }
  const p = clamp(progress01, 0, 1);
  if (p <= 0) return { activeStrokes: [], tip: null, drawing: false };

  const activeStrokes = [];
  let tip = null;
  let drawing = false;

  for (const stroke of prepared.strokes) {
    if (p <= stroke.startP) break;
    if (p >= stroke.endP) {
      activeStrokes.push(stroke.points);
      const last = stroke.points[stroke.points.length - 1];
      const prev = stroke.points[Math.max(0, stroke.points.length - 2)];
      tip = { x: last.x, y: last.y, dx: last.x - prev.x, dy: last.y - prev.y };
      continue;
    }

    const localP = clamp((p - stroke.startP) / Math.max(1e-5, stroke.endP - stroke.startP), 0, 1);
    const targetLen = localP * stroke.length;
    const partial = [stroke.points[0]];

    for (let i = 1; i < stroke.points.length; i += 1) {
      const segStart = stroke.cumLengths[i - 1];
      const segEnd = stroke.cumLengths[i];
      if (segEnd <= targetLen) {
        partial.push(stroke.points[i]);
      } else {
        const segRatio = clamp((targetLen - segStart) / Math.max(1e-6, segEnd - segStart), 0, 1);
        const a = stroke.points[i - 1];
        const b = stroke.points[i];
        const interp = {
          x: a.x + (b.x - a.x) * segRatio,
          y: a.y + (b.y - a.y) * segRatio,
          w: a.w + (b.w - a.w) * segRatio
        };
        partial.push(interp);
        tip = { x: interp.x, y: interp.y, dx: b.x - a.x, dy: b.y - a.y };
        drawing = true;
        break;
      }
    }

    if (partial.length >= 2) {
      activeStrokes.push(partial);
    }
    break;
  }

  return { activeStrokes, tip, drawing };
}
