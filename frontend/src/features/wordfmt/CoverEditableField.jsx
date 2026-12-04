import { useLayoutEffect, useRef } from 'react';
import { COVER_SLOT_LABELS, extractEditablePlainText } from './rich-runs.js';

/**
 * Seamless borderless inline editor for any text slot on the A4 Cover Page
 * (Trường, Viện, Khoa, Tiêu đề bìa, Tên đề tài, GVHD, SVTH, MSSV, Lớp, Ngày tháng).
 * Clicking puts the cursor directly on the A4 cover and connects the Word toolbar
 * so the user can edit both text AND font/size/bold/italic/underline/color/align.
 */
export default function CoverEditableField({
  slot,
  value = '',
  placeholder = '',
  className = '',
  style = {},
  isActive = false,
  tagName = 'div',
  onSelectSlot,
  onChangeValue
}) {
  const ref = useRef(null);
  const isFocusedRef = useRef(false);
  const composingRef = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || isFocusedRef.current || composingRef.current) return;
    const str = String(value ?? '');
    if (extractEditablePlainText(el) !== str) {
      el.textContent = str;
    }
  }, [value]);

  const handleInput = () => {
    if (composingRef.current) return;
    const el = ref.current;
    if (!el) return;
    const next = extractEditablePlainText(el).replace(/\n+/g, ' ');
    onChangeValue?.(slot, next);
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    composingRef.current = false;
    const el = ref.current;
    if (!el) return;
    const str = String(value ?? '');
    if (extractEditablePlainText(el) !== str) {
      el.textContent = str;
    }
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent?.isComposing || e.isComposing || composingRef.current) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    }
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData?.getData('text/plain');
    if (pasted === undefined) return;
    e.preventDefault();
    const clean = pasted.replace(/[\r\n]+/g, ' ');
    const el = ref.current;
    if (!el) return;
    if (typeof document.execCommand === 'function') {
      document.execCommand('insertText', false, clean);
    } else {
      el.textContent = (el.textContent || '') + clean;
      handleInput();
    }
  };

  const Tag = tagName;

  return (
    <Tag
      ref={ref}
      role="textbox"
      aria-label={COVER_SLOT_LABELS[slot] || `Sửa ${slot} trên trang bìa`}
      data-cover-slot={slot}
      data-placeholder={placeholder}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      className={`wf-cover-editable${isActive ? ' is-cover-slot-active' : ''}${className ? ` ${className}` : ''}`}
      style={style}
      onFocus={() => {
        isFocusedRef.current = true;
        onSelectSlot?.(slot);
      }}
      onBlur={handleBlur}
      onClick={(e) => {
        e.stopPropagation();
        onSelectSlot?.(slot);
      }}
      onCompositionStart={() => { composingRef.current = true; }}
      onCompositionEnd={() => {
        composingRef.current = false;
        handleInput();
      }}
      onInput={handleInput}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
    />
  );
}
