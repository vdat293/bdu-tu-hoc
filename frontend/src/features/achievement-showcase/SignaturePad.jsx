import { useCallback, useEffect, useRef, useState } from 'react';
import { drawVectorSignature } from './cardCanvasRenderer.js';
import {
  getPenStyleMeta,
  normalizeSignatureForSave,
  prepareSignatureForPlayback,
  SIGNATURE_PEN_STYLES
} from './signatureMath.js';

const PAD_WIDTH = 640;
const PAD_HEIGHT = 266;
const PAD_ASPECT = PAD_WIDTH / PAD_HEIGHT;
const PEN_LIST = Object.values(SIGNATURE_PEN_STYLES).filter((p) => !p.legacyOnly);

/**
 * Signature Studio — Bảng ký tay trên giấy ngà Ivory lưu dạng vector stroke.
 */
export default function SignaturePad({
  initialSignature = null,
  onSaveAndPlay,
  onCancel,
  saving = false,
  hasExisting = false
}) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const strokeStartAtRef = useRef(0);
  const currentStrokeRef = useRef([]);
  const previewRafRef = useRef(0);

  const [strokes, setStrokes] = useState(() => (
    Array.isArray(initialSignature?.strokes) ? initialSignature.strokes : []
  ));
  const [penStyle, setPenStyle] = useState(() => (
    initialSignature?.penStyle && !SIGNATURE_PEN_STYLES[initialSignature.penStyle]?.legacyOnly
      ? initialSignature.penStyle
      : 'obsidian-ink'
  ));
  const [strokeWidth, setStrokeWidth] = useState(() => Number(initialSignature?.strokeWidth) || 3.5);
  const [isPreviewing, setIsPreviewing] = useState(false);

  const renderPad = useCallback((strokesToDraw, progress = 1) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Đường kẻ mảnh trên giấy ngà để căn dòng chữ ký
    ctx.save();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(32, canvas.height * 0.74);
    ctx.lineTo(canvas.width - 32, canvas.height * 0.74);
    ctx.stroke();
    ctx.restore();

    if (!strokesToDraw.length) return;

    const prepared = prepareSignatureForPlayback({
      aspect: PAD_ASPECT,
      penStyle,
      strokeWidth,
      strokes: strokesToDraw
    });

    if (progress < 1) {
      drawVectorSignature(ctx, prepared, {
        x: 0,
        y: 0,
        width: canvas.width,
        height: canvas.height,
        progress,
        scaleWidth: 1.25,
        glowBoost: 0.9
      });
      return;
    }

    const pen = getPenStyleMeta(penStyle);
    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height * 0.3);
    grad.addColorStop(0, pen.stops[0]);
    grad.addColorStop(0.55, pen.stops[1]);
    grad.addColorStop(1, pen.stops[2]);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = pen.glow;
    ctx.shadowBlur = 6;
    ctx.strokeStyle = grad;

    for (const stroke of strokesToDraw) {
      if (stroke.length < 2) continue;
      for (let i = 1; i < stroke.length; i += 1) {
        const a = stroke[i - 1];
        const b = stroke[i];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const dt = Math.max(8, (b.t ?? 0) - (a.t ?? 0));
        const speed = dist / dt;
        const wFactor = Math.min(1.25, Math.max(0.48, 1.22 - speed * 140));
        ctx.beginPath();
        ctx.moveTo(a.x * canvas.width, a.y * canvas.height);
        ctx.lineTo(b.x * canvas.width, b.y * canvas.height);
        ctx.lineWidth = Math.max(1.6, strokeWidth * 1.15 * wFactor);
        ctx.stroke();
      }
    }
    ctx.restore();
  }, [penStyle, strokeWidth]);

  useEffect(() => {
    if (!isPreviewing) {
      renderPad(strokes, 1);
    }
  }, [strokes, penStyle, strokeWidth, isPreviewing, renderPad]);

  useEffect(() => () => {
    if (previewRafRef.current) window.cancelAnimationFrame(previewRafRef.current);
  }, []);

  const stopPreview = () => {
    if (previewRafRef.current) {
      window.cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = 0;
    }
    setIsPreviewing(false);
  };

  const toNormalizedPoint = (event) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    const now = performance.now();
    if (!strokeStartAtRef.current) strokeStartAtRef.current = now;
    return { x, y, t: Math.max(0, Math.round(now - strokeStartAtRef.current)) };
  };

  const handlePointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
    stopPreview();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const pt = toNormalizedPoint(event);
    if (!pt) return;
    drawingRef.current = true;
    currentStrokeRef.current = [pt];
  };

  const handlePointerMove = (event) => {
    if (!drawingRef.current) return;
    const pt = toNormalizedPoint(event);
    if (!pt) return;
    const cur = currentStrokeRef.current;
    const last = cur[cur.length - 1];
    if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.004) return;
    cur.push(pt);
    renderPad([...strokes, cur], 1);
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const finished = currentStrokeRef.current;
    currentStrokeRef.current = [];
    if (finished.length >= 2) {
      setStrokes((prev) => [...prev, finished]);
    } else if (finished.length === 1) {
      const p = finished[0];
      setStrokes((prev) => [...prev, [p, { x: Math.min(1, p.x + 0.005), y: p.y, t: p.t + 16 }]]);
    }
  };

  const handleUndo = () => {
    stopPreview();
    setStrokes((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    stopPreview();
    strokeStartAtRef.current = 0;
    setStrokes([]);
  };

  const handlePreviewReplay = () => {
    if (!strokes.length) return;
    stopPreview();
    setIsPreviewing(true);
    const start = performance.now();
    const duration = 1550;

    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      renderPad(strokes, p);
      if (p < 1) {
        previewRafRef.current = window.requestAnimationFrame(tick);
      } else {
        previewRafRef.current = 0;
        setIsPreviewing(false);
      }
    };
    previewRafRef.current = window.requestAnimationFrame(tick);
  };

  const handleSubmit = () => {
    const normalized = normalizeSignatureForSave(strokes, {
      penStyle,
      strokeWidth,
      aspect: PAD_ASPECT
    });
    if (!normalized) return;
    onSaveAndPlay?.(normalized);
  };

  const hasStrokes = strokes.length > 0;

  return (
    <div className="achv-sig-studio">
      <div className="achv-sig-head">
        <span className="achv-sig-eyebrow">BƯỚC CHUẨN BỊ · CHỮ KÝ MẪU CÁ NHÂN</span>
        <h3 className="achv-sig-title">Ký tên của bạn để tạo hiệu ứng xác thực 3D</h3>
        <p className="achv-sig-desc">
          Chữ ký được đồng bộ theo MSSV trên tài khoản của bạn để tái hiện từng nét ở Act 2 và đóng dấu trên thẻ thành tích 9:16.
        </p>
      </div>

      <div className="achv-sig-pad-frame">
        <canvas
          ref={canvasRef}
          width={PAD_WIDTH}
          height={PAD_HEIGHT}
          className="achv-sig-canvas"
          aria-label="Bảng ký tay chữ ký sinh viên"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
        {!hasStrokes && (
          <div className="achv-sig-placeholder" aria-hidden="true">
            <span>Ký tay tại đây bằng chuột hoặc ngón tay</span>
          </div>
        )}
      </div>

      <div className="achv-sig-controls">
        <div className="achv-sig-pen-group" role="group" aria-label="Chọn màu mực chữ ký">
          {PEN_LIST.map((pen) => (
            <button
              key={pen.id}
              type="button"
              className={`achv-pen-chip${penStyle === pen.id ? ' is-active' : ''}`}
              onClick={() => setPenStyle(pen.id)}
              aria-pressed={penStyle === pen.id}
            >
              <span
                className="achv-pen-swatch"
                aria-hidden="true"
                style={{ background: `linear-gradient(135deg, ${pen.stops[0]}, ${pen.stops[1]})` }}
              />
              <span>{pen.label}</span>
            </button>
          ))}
        </div>

        <div className="achv-sig-tools-row">
          <label className="achv-width-slider">
            <span>Độ nét</span>
            <input
              type="range"
              name="strokeWidth"
              aria-label="Độ nét chữ ký"
              min="2"
              max="6"
              step="0.5"
              value={strokeWidth}
              onChange={(e) => setStrokeWidth(Number(e.target.value))}
            />
            <strong>{strokeWidth.toFixed(1)}</strong>
          </label>

          <div className="achv-sig-mini-actions">
            <button type="button" className="achv-btn-ghost" onClick={handleUndo} disabled={!hasStrokes || saving}>
              Hoàn tác
            </button>
            <button type="button" className="achv-btn-ghost" onClick={handleClear} disabled={!hasStrokes || saving}>
              Xóa
            </button>
            <button type="button" className="achv-btn-ghost" onClick={handlePreviewReplay} disabled={!hasStrokes || saving}>
              Xem thử nét
            </button>
          </div>
        </div>
      </div>

      <div className="achv-sig-footer">
        {hasExisting && onCancel && (
          <button type="button" className="achv-btn-secondary" onClick={onCancel} disabled={saving}>
            Quay lại
          </button>
        )}
        <button
          type="button"
          className="achv-btn-primary"
          onClick={handleSubmit}
          disabled={!hasStrokes || saving}
        >
          {saving ? 'Đang lưu chữ ký…' : 'Lưu chữ ký & Bắt đầu trình chiếu 9:16'}
        </button>
      </div>
    </div>
  );
}
