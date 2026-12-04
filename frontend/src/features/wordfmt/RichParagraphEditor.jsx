import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  extractEditablePlainText,
  getSelectionCharOffsets,
  normalizeRuns,
  restoreSelectionCharOffsets,
  runsToPlainText,
  splitRunsAtOffset,
  updateRunsWithPlainTextDiff
} from './rich-runs.js';

function applyRunStyleToSpan(span, run) {
  if (run.fontFamily) span.style.fontFamily = `'${run.fontFamily}', serif`;
  if (run.fontSizePt) span.style.fontSize = `calc(${run.fontSizePt}pt * var(--wf-scale, 1))`;
  if (run.bold !== undefined) span.style.fontWeight = run.bold ? '700' : '400';
  if (run.italic !== undefined) span.style.fontStyle = run.italic ? 'italic' : 'normal';
  if (run.underline !== undefined) span.style.textDecoration = run.underline ? 'underline' : 'none';
  if (run.color) span.style.color = `#${run.color}`;
  if (run.vertAlign === 'superscript') {
    span.style.verticalAlign = 'super';
    span.style.fontSize = '0.75em';
  } else if (run.vertAlign === 'subscript') {
    span.style.verticalAlign = 'sub';
    span.style.fontSize = '0.75em';
  }
}

function renderRunsIntoDom(rootEl, runs) {
  if (!rootEl || typeof document === 'undefined') return;
  const norm = normalizeRuns(runs);
  const frag = document.createDocumentFragment();

  norm.forEach((run, idx) => {
    const span = document.createElement('span');
    span.setAttribute('data-run-idx', String(idx));
    applyRunStyleToSpan(span, run);
    const parts = String(run.text ?? '').split('\n');
    parts.forEach((part, pIdx) => {
      if (pIdx > 0) span.appendChild(document.createElement('br'));
      if (part) span.appendChild(document.createTextNode(part));
    });
    if (!span.childNodes.length && norm.length === 1) {
      span.appendChild(document.createTextNode(''));
    }
    frag.appendChild(span);
  });

  rootEl.innerHTML = '';
  rootEl.appendChild(frag);
}

/**
 * Controlled WYSIWYG Rich-Text Paragraph / Table-Cell Editor.
 * Supports true inline selection formatting (font family, font size, bold/regular,
 * italic, underline, color), keyboard shortcuts (Ctrl+B/I/U), Enter paragraph split,
 * Backspace empty-delete, and clean plain-text paste.
 */
export default function RichParagraphEditor({
  idx,
  runs,
  baseStyle,
  role,
  roleLabel,
  hasTextEdit,
  hasStyleOverride,
  isInserted,
  compact = false,
  ariaLabel = 'Sửa nội dung đoạn trên trang giấy',
  formatRevision = 0,
  selectionRange = null,
  onRichChange,
  onSelectionChange,
  onShortcutFormat,
  onSplitOrInsertAfter,
  onInsertParagraph,
  onDeleteParagraph,
  onRevertTextEdit,
  onResetParagraphStyle,
  onClose
}) {
  const editorRef = useRef(null);
  const runsRef = useRef(normalizeRuns(runs));
  const lastDomSignatureRef = useRef('');
  const pendingSelectionRef = useRef(null);
  const prevFormatRevisionRef = useRef(formatRevision);
  const composingRef = useRef(false);

  const normalizedRuns = normalizeRuns(runs);
  const runsSignature = JSON.stringify(normalizedRuns);
  runsRef.current = normalizedRuns;

  // Synchronize DOM when runs change externally (toolbar format click, Undo/Redo, revert, mount)
  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const formatChanged = prevFormatRevisionRef.current !== formatRevision;
    prevFormatRevisionRef.current = formatRevision;

    if (lastDomSignatureRef.current !== runsSignature) {
      renderRunsIntoDom(el, normalizedRuns);
      lastDomSignatureRef.current = runsSignature;
    }

    const targetSel = pendingSelectionRef.current || (selectionRange && String(selectionRange.key) === String(idx)
      ? { start: selectionRange.start, end: selectionRange.end }
      : null);
    pendingSelectionRef.current = null;
    if (targetSel && typeof document !== 'undefined') {
      if (formatChanged && document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
      if (document.activeElement === el) {
        restoreSelectionCharOffsets(el, targetSel.start, targetSel.end);
      }
    }
  }, [runsSignature, formatRevision, idx, normalizedRuns, selectionRange]);

  // Auto-focus when activating a new paragraph unless focus is already in a toolbar/sidebar control
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const activeTag = document.activeElement?.tagName;
    if (activeTag !== 'SELECT' && activeTag !== 'TEXTAREA' && activeTag !== 'INPUT') {
      el.focus({ preventScroll: true });
      const end = runsToPlainText(runsRef.current).length;
      restoreSelectionCharOffsets(el, end, end);
      onSelectionChange?.({ key: idx, start: end, end, hasSelection: false });
    }
  }, [idx, onSelectionChange]);

  const emitSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    const { start, end } = getSelectionCharOffsets(el);
    onSelectionChange?.({ key: idx, start, end, hasSelection: end > start });
  };

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onDocSelection = () => {
      const el = editorRef.current;
      if (!el || document.activeElement !== el) return;
      const { start, end } = getSelectionCharOffsets(el);
      onSelectionChange?.({ key: idx, start, end, hasSelection: end > start });
    };
    document.addEventListener('selectionchange', onDocSelection);
    return () => document.removeEventListener('selectionchange', onDocSelection);
  }, [idx, onSelectionChange]);

  const handleInput = () => {
    if (composingRef.current) return;
    const el = editorRef.current;
    if (!el) return;
    const { start, end } = getSelectionCharOffsets(el);
    const nextPlain = extractEditablePlainText(el);
    const nextRuns = updateRunsWithPlainTextDiff(runsRef.current, nextPlain);
    runsRef.current = nextRuns;
    lastDomSignatureRef.current = JSON.stringify(nextRuns);
    onRichChange?.(idx, nextRuns, nextPlain);
    onSelectionChange?.({ key: idx, start, end, hasSelection: end > start });
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData?.getData('text/plain');
    if (pasted === undefined) return;
    e.preventDefault();
    const el = editorRef.current;
    if (!el) return;
    const { start, end } = getSelectionCharOffsets(el);
    const currentText = runsToPlainText(runsRef.current);
    const cleanPaste = pasted.replace(/\r\n/g, '\n');
    const nextPlain = currentText.slice(0, start) + cleanPaste + currentText.slice(end);
    const nextRuns = updateRunsWithPlainTextDiff(runsRef.current, nextPlain);
    const nextCaret = start + cleanPaste.length;
    pendingSelectionRef.current = { start: nextCaret, end: nextCaret };
    lastDomSignatureRef.current = '';
    onRichChange?.(idx, nextRuns, nextPlain);
    onSelectionChange?.({ key: idx, start: nextCaret, end: nextCaret, hasSelection: false });
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent?.isComposing || e.isComposing || composingRef.current) return;
    const isMod = e.ctrlKey || e.metaKey;
    if (isMod) {
      const k = e.key.toLowerCase();
      if (k === 'b' || k === 'i' || k === 'u') {
        e.preventDefault();
        const el = editorRef.current;
        const sel = el ? getSelectionCharOffsets(el) : { start: 0, end: 0 };
        pendingSelectionRef.current = sel;
        onShortcutFormat?.(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline', sel);
        return;
      }
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      onClose?.();
      return;
    }

    if (compact) return;

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const el = editorRef.current;
      const { start, end } = el ? getSelectionCharOffsets(el) : { start: 0, end: 0 };
      const curRuns = runsRef.current;
      const beforeSplit = splitRunsAtOffset(curRuns, start).beforeRuns;
      const afterSplit = splitRunsAtOffset(curRuns, end).afterRuns;
      onSplitOrInsertAfter?.(
        idx,
        runsToPlainText(beforeSplit),
        runsToPlainText(afterSplit),
        beforeSplit,
        afterSplit
      );
      return;
    }

    if (e.key === 'Backspace' && runsToPlainText(runsRef.current) === '') {
      e.preventDefault();
      onDeleteParagraph?.(idx, { focusPrev: true });
    }
  };

  const editorInlineStyle = {
    fontFamily: baseStyle?.fontFamily ? `'${baseStyle.fontFamily}', serif` : undefined,
    fontSize: baseStyle?.fontSizePt ? `calc(${baseStyle.fontSizePt}pt * var(--wf-scale, 1))` : undefined,
    fontWeight: baseStyle?.bold ? 700 : 400,
    fontStyle: baseStyle?.italic ? 'italic' : 'normal',
    textDecoration: baseStyle?.underline ? 'underline' : undefined,
    color: baseStyle?.color ? `#${baseStyle.color}` : undefined,
    textAlign: baseStyle?.align || undefined,
    lineHeight: baseStyle?.lineSpacing || undefined
  };

  const editableSurface = (
    <div
      ref={editorRef}
      role="textbox"
      aria-multiline="true"
      aria-label={ariaLabel}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      className={compact ? 'wf-inline-cell-editor wf-rich-editor-surface' : 'wf-inline-doc-editor wf-rich-editor-surface wf-pv-text'}
      data-placeholder={compact ? 'Nhập nội dung ô…' : 'Nhập nội dung hoặc bôi đen cụm từ rồi dùng thanh công cụ Google Docs phía trên…'}
      style={editorInlineStyle}
      onCompositionStart={() => { composingRef.current = true; }}
      onCompositionEnd={() => {
        composingRef.current = false;
        handleInput();
      }}
      onInput={handleInput}
      onPaste={handlePaste}
      onKeyDown={handleKeyDown}
      onKeyUp={emitSelection}
      onMouseUp={emitSelection}
      onFocus={emitSelection}
    />
  );

  if (compact) return editableSurface;

  return (
    <div className={`wf-inline-editor-shell wf-pv-${role}`}>
      <div className="wf-inline-minibar" role="toolbar" aria-label="Công cụ đoạn văn trực tiếp">
        <span className="wf-inline-role-pill">
          {isInserted ? '➕ Mới · ' : ''}{roleLabel}
        </span>
        <div className="wf-inline-minibar-btns">
          <button
            type="button"
            className="wf-mini-btn"
            title="Chèn thêm 1 đoạn mới phía trên"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => { e.stopPropagation(); onInsertParagraph?.(idx, 'before'); }}
          >
            + Chèn trên
          </button>
          <button
            type="button"
            className="wf-mini-btn"
            title="Chèn thêm 1 đoạn mới phía dưới (hoặc nhấn phím Enter)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => { e.stopPropagation(); onInsertParagraph?.(idx, 'after'); }}
          >
            ↵ Thêm đoạn dưới
          </button>
          {hasStyleOverride ? (
            <button
              type="button"
              className="wf-mini-btn"
              title="Đặt lại định dạng font/cỡ/đậm-nhạt đoạn này về chuẩn BDU"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => { e.stopPropagation(); onResetParagraphStyle?.(idx); }}
            >
              ↺ Chuẩn BDU
            </button>
          ) : null}
          {hasTextEdit && !isInserted ? (
            <button
              type="button"
              className="wf-mini-btn"
              title="Khôi phục nội dung chữ ban đầu của đoạn này"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => { e.stopPropagation(); onRevertTextEdit?.(idx); }}
            >
              ↩ Chữ gốc
            </button>
          ) : null}
          <button
            type="button"
            className="wf-mini-btn is-danger"
            title="Xóa đoạn văn này khỏi tài liệu"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => { e.stopPropagation(); onDeleteParagraph?.(idx); }}
          >
            🗑 Xóa
          </button>
        </div>
      </div>

      {editableSurface}
    </div>
  );
}
