import { useState } from 'react';
import {
  BDU_ROLE_DEFAULTS,
  COLOR_SWATCHES,
  COVER_SLOT_LABELS,
  FONT_OPTIONS,
  FONT_SIZE_OPTIONS,
  LINE_SPACING_OPTIONS,
  ROLE_TO_TYPOGRAPHY_GROUP,
  TYPOGRAPHY_GROUP_LABELS
} from './rich-runs.js';
import { ROLE_LABELS, ROLE_OPTIONS } from './A4PageSheet.jsx';

const GLOBAL_STYLE_ROWS = [
  { key: 'body', label: 'Thân bài (Body)', fallback: BDU_ROLE_DEFAULTS.body, allowAlign: true, allowSpacing: true },
  { key: 'heading1', label: 'Heading 1 · Chương', fallback: BDU_ROLE_DEFAULTS.chapter, allowAlign: true, allowSpacing: false },
  { key: 'heading2', label: 'Heading 2 · Mục 1.1', fallback: BDU_ROLE_DEFAULTS.heading2, allowAlign: true, allowSpacing: false },
  { key: 'heading3', label: 'Heading 3 · Mục 1.1.1', fallback: BDU_ROLE_DEFAULTS.heading3, allowAlign: true, allowSpacing: false },
  { key: 'heading4', label: 'Heading 4 · Mục 1.1.1.1', fallback: BDU_ROLE_DEFAULTS.heading4, allowAlign: true, allowSpacing: false },
  { key: 'caption', label: 'Chú thích Hình / Bảng', fallback: BDU_ROLE_DEFAULTS.figure_caption, allowAlign: true, allowSpacing: false }
];

export default function GoogleDocsToolbar({
  isCompleted = false,
  activeItem = null,
  activeEditable = false,
  activeCoverSlot = null,
  activeRole = 'body',
  activeRoleOverride = '',
  selectionInfo = null,
  activeFormat = null,
  typographyOverrides = {},
  coverInfo = {},
  // Compact merged navigation/canvas controls
  outlineOpen = false,
  marginOpen = false,
  canUndo = false,
  canRedo = false,
  zoom = 0.8,
  badgeCount = 0,
  onToggleOutline,
  onToggleMargin,
  onUndo,
  onRedo,
  onStepZoom,
  onFitZoom,
  onRoleChange,
  onApplyTextFormat,
  onApplyParagraphAlign,
  onApplyLineSpacing,
  onApplyStyleToRoleGroup,
  onResetParagraphStyle,
  onChangeTypographyOverride,
  onResetAllTypography,
  onUpdateCoverField,
  onInsertParagraph,
  onDeleteParagraph
}) {
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [globalStylesOpen, setGlobalStylesOpen] = useState(false);
  const [coverDrawerOpen, setCoverDrawerOpen] = useState(false);

  if (isCompleted) return null;

  const isCoverTarget = Boolean(activeCoverSlot);
  const hasParaTarget = Boolean(!isCoverTarget && activeItem && activeEditable);
  const hasTarget = isCoverTarget || hasParaTarget;

  const isMultiParagraph = Boolean(hasParaTarget && selectionInfo?.isMultiParagraph && selectionInfo.segments?.length > 1);
  const hasRangeSelection = Boolean(
    hasParaTarget
    && selectionInfo
    && (isMultiParagraph || (String(selectionInfo.startKey ?? selectionInfo.key) === String(activeItem.i) && selectionInfo.hasSelection))
  );
  const selectedCharCount = hasRangeSelection
    ? (selectionInfo.totalChars ?? Math.max(0, (selectionInfo.end || 0) - (selectionInfo.start || 0)))
    : 0;

  const fmt = activeFormat || BDU_ROLE_DEFAULTS.body;
  const currentFont = fmt.mixedFont ? '' : (fmt.fontFamily || 'Times New Roman');
  const currentSize = fmt.mixedSize ? '' : (fmt.fontSizePt ?? 13);
  const currentColor = fmt.color || '000000';
  const currentAlign = fmt.align || 'justify';
  const currentLineSpacing = fmt.lineSpacing || 1.2;
  const roleGroupKey = hasParaTarget ? (ROLE_TO_TYPOGRAPHY_GROUP[activeRole] || null) : null;
  const hasGlobalCustom = Object.keys(typographyOverrides || {}).length > 0;

  const stepSize = (delta) => {
    if (!hasTarget) return;
    const base = Number(currentSize) || 13;
    const next = Math.min(36, Math.max(8, Math.round((base + delta) * 2) / 2));
    onApplyTextFormat?.({ fontSizePt: next });
  };

  const keepSelection = (e) => e.preventDefault();

  const scopeLabel = isCoverTarget
    ? (COVER_SLOT_LABELS[activeCoverSlot] || 'Trang bìa')
    : !hasTarget
      ? 'Bấm văn bản hoặc bìa để sửa'
      : isMultiParagraph
        ? `Chọn: ${selectionInfo.segments.length} đoạn (${selectedCharCount} ký tự)`
        : hasRangeSelection
          ? `Chọn: ${selectedCharCount} ký tự`
          : 'Cả đoạn';

  return (
    <div className="wf-gdoc-format-dock" role="toolbar" aria-label="Thanh định dạng kiểu Word / Google Docs">
      <div className="wf-gdoc-format-bar">
        {/* Compact Workspace Controls (Outline, Undo/Redo, Zoom) */}
        <button
          type="button"
          className={`wf-fmt-btn wf-fmt-btn--text${outlineOpen ? ' is-active' : ''}`}
          onClick={onToggleOutline}
          aria-pressed={outlineOpen}
          title="Ẩn/hiện Mục lục tài liệu bên trái"
        >
          ☰ Mục lục
        </button>

        <div className="wf-fmt-btn-group" role="group" aria-label="Hoàn tác và làm lại">
          <button
            type="button"
            className="wf-fmt-btn wf-fmt-btn--text"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="↶ Hoàn tác"
            title="Hoàn tác thao tác trước (Ctrl+Z)"
          >
            ↶
          </button>
          <button
            type="button"
            className="wf-fmt-btn wf-fmt-btn--text"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Làm lại thao tác"
            title="Làm lại thao tác (Ctrl+Y)"
          >
            ↷
          </button>
        </div>

        <div className="wf-size-stepper" role="group" aria-label="Thu phóng trang">
          <button type="button" className="wf-fmt-btn" onClick={() => onStepZoom?.(-1)} aria-label="Thu nhỏ trang">−</button>
          <button
            type="button"
            className="wf-tool-zoom-readout wf-tool-zoom-readout--compact"
            onClick={onFitZoom}
            title="Bấm để tự động căn vừa chiều rộng khung giấy"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" className="wf-fmt-btn" onClick={() => onStepZoom?.(1)} aria-label="Phóng to trang">+</button>
        </div>

        <span className="wf-tool-sep" aria-hidden="true" />

        {/* 1. Paragraph Role / Heading Style Picker */}
        <select
          aria-label="Kiểu đoạn văn bản"
          className="wf-toolbar-select wf-toolbar-select--role"
          value={hasParaTarget ? (activeRoleOverride || '') : ''}
          disabled={!hasParaTarget}
          onChange={(e) => activeItem && onRoleChange?.(activeItem.i, e.target.value || null)}
        >
          <option value="">
            {isCoverTarget
              ? 'Trang bìa'
              : hasParaTarget
                ? `Kiểu: ${ROLE_LABELS[activeItem.role] || activeItem.role}`
                : 'Kiểu văn bản…'}
          </option>
          {hasParaTarget ? ROLE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.short}</option>
          )) : null}
        </select>

        {/* 2. Font Family */}
        <select
          aria-label="Chọn font chữ"
          className="wf-toolbar-select wf-toolbar-select--font"
          value={currentFont}
          disabled={!hasTarget}
          onChange={(e) => e.target.value && onApplyTextFormat?.({ fontFamily: e.target.value })}
        >
          {fmt.mixedFont ? <option value="">Nhiều font…</option> : null}
          {FONT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value} style={{ fontFamily: `'${opt.value}', serif` }}>
              {opt.value}
            </option>
          ))}
        </select>

        {/* 3. Font Size Stepper + Dropdown */}
        <div className="wf-size-stepper" role="group" aria-label="Cỡ chữ">
          <button
            type="button"
            className="wf-fmt-btn"
            disabled={!hasTarget}
            aria-label="Giảm cỡ chữ"
            title="Giảm cỡ chữ"
            onMouseDown={keepSelection}
            onClick={() => stepSize(-1)}
          >
            −
          </button>
          <select
            aria-label="Chọn cỡ chữ (pt)"
            className="wf-toolbar-select wf-toolbar-select--size"
            value={currentSize === '' ? '' : String(currentSize)}
            disabled={!hasTarget}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (Number.isFinite(val) && val >= 8) onApplyTextFormat?.({ fontSizePt: val });
            }}
          >
            {fmt.mixedSize ? <option value="">—</option> : null}
            {!fmt.mixedSize && currentSize !== '' && !FONT_SIZE_OPTIONS.includes(Number(currentSize)) ? (
              <option value={String(currentSize)}>{currentSize}</option>
            ) : null}
            {FONT_SIZE_OPTIONS.map((sz) => (
              <option key={sz} value={String(sz)}>{sz}</option>
            ))}
          </select>
          <button
            type="button"
            className="wf-fmt-btn"
            disabled={!hasTarget}
            aria-label="Tăng cỡ chữ"
            title="Tăng cỡ chữ"
            onMouseDown={keepSelection}
            onClick={() => stepSize(1)}
          >
            +
          </button>
        </div>

        <span className="wf-tool-sep" aria-hidden="true" />

        {/* 4. Bold / Italic / Underline / Color */}
        <div className="wf-fmt-btn-group" role="group" aria-label="Độ đậm nhạt và nhấn mạnh">
          <button
            type="button"
            className={`wf-fmt-btn wf-fmt-btn--bold${hasTarget && fmt.bold ? ' is-active' : ''}`}
            disabled={!hasTarget}
            aria-pressed={Boolean(hasTarget && fmt.bold)}
            aria-label="In đậm (Ctrl+B)"
            title="In đậm / Nhạt (Ctrl+B)"
            onMouseDown={keepSelection}
            onClick={() => onApplyTextFormat?.({ bold: !fmt.bold })}
          >
            B
          </button>
          <button
            type="button"
            className={`wf-fmt-btn wf-fmt-btn--italic${hasTarget && fmt.italic ? ' is-active' : ''}`}
            disabled={!hasTarget}
            aria-pressed={Boolean(hasTarget && fmt.italic)}
            aria-label="In nghiêng (Ctrl+I)"
            title="In nghiêng (Ctrl+I)"
            onMouseDown={keepSelection}
            onClick={() => onApplyTextFormat?.({ italic: !fmt.italic })}
          >
            I
          </button>
          <button
            type="button"
            className={`wf-fmt-btn wf-fmt-btn--underline${hasTarget && fmt.underline ? ' is-active' : ''}`}
            disabled={!hasTarget}
            aria-pressed={Boolean(hasTarget && fmt.underline)}
            aria-label="Gạch chân (Ctrl+U)"
            title="Gạch chân (Ctrl+U)"
            onMouseDown={keepSelection}
            onClick={() => onApplyTextFormat?.({ underline: !fmt.underline })}
          >
            U
          </button>

          <div className="wf-color-picker-wrap">
            <button
              type="button"
              className={`wf-fmt-btn wf-fmt-btn--color${colorMenuOpen ? ' is-active' : ''}`}
              disabled={!hasTarget}
              aria-label="Màu chữ"
              aria-expanded={colorMenuOpen}
              title="Màu chữ"
              onMouseDown={keepSelection}
              onClick={() => {
                setColorMenuOpen((v) => !v);
                setGlobalStylesOpen(false);
                setCoverDrawerOpen(false);
              }}
            >
              <span>A</span>
              <span className="wf-color-bar" style={{ backgroundColor: `#${currentColor}` }} aria-hidden="true" />
            </button>
            {colorMenuOpen && hasTarget ? (
              <div className="wf-color-popover" role="menu" aria-label="Bảng chọn màu chữ">
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    role="menuitem"
                    className={`wf-color-swatch${currentColor === swatch.hex ? ' is-active' : ''}`}
                    style={{ backgroundColor: `#${swatch.hex}` }}
                    title={swatch.label}
                    aria-label={swatch.label}
                    onMouseDown={keepSelection}
                    onClick={() => {
                      onApplyTextFormat?.({ color: swatch.hex });
                      setColorMenuOpen(false);
                    }}
                  />
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <span className="wf-tool-sep" aria-hidden="true" />

        {/* 5. Paragraph / Cover Alignment & Line Spacing */}
        <div className="wf-fmt-btn-group" role="group" aria-label="Căn lề đoạn">
          {[
            { value: 'left', icon: '⫷', label: 'Căn trái' },
            { value: 'center', icon: '☰', label: 'Căn giữa' },
            { value: 'right', icon: '⫸', label: 'Căn phải' },
            { value: 'justify', icon: '≡', label: 'Căn đều 2 bên' }
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`wf-fmt-btn${hasTarget && currentAlign === opt.value ? ' is-active' : ''}`}
              disabled={!hasTarget}
              aria-pressed={Boolean(hasTarget && currentAlign === opt.value)}
              aria-label={opt.label}
              title={opt.label}
              onMouseDown={keepSelection}
              onClick={() => onApplyParagraphAlign?.(opt.value)}
            >
              {opt.icon}
            </button>
          ))}
        </div>

        <select
          aria-label="Giãn dòng"
          className="wf-toolbar-select wf-toolbar-select--spacing"
          value={String(currentLineSpacing)}
          disabled={!hasParaTarget}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (Number.isFinite(val)) onApplyLineSpacing?.(val);
          }}
        >
          {LINE_SPACING_OPTIONS.map((opt) => (
            <option key={opt.value} value={String(opt.value)}>↕ {opt.value}</option>
          ))}
        </select>

        <span className="wf-tool-sep" aria-hidden="true" />

        {/* 6. Live Scope Pill & Power Actions */}
        <span className={`wf-fmt-scope-pill${hasRangeSelection || isCoverTarget ? ' is-selection' : ''}`}>
          {scopeLabel}
        </span>

        {hasParaTarget && roleGroupKey && !isMultiParagraph ? (
          <button
            type="button"
            className="wf-fmt-btn wf-fmt-btn--text"
            title={`Áp dụng font/cỡ/đậm-nhạt của đoạn này cho toàn bộ ${TYPOGRAPHY_GROUP_LABELS[roleGroupKey]}`}
            onMouseDown={keepSelection}
            onClick={() => onApplyStyleToRoleGroup?.(activeItem.i, roleGroupKey)}
          >
            Cùng kiểu
          </button>
        ) : null}

        {hasTarget ? (
          <button
            type="button"
            className="wf-fmt-btn wf-fmt-btn--text"
            title={isCoverTarget ? 'Đặt lại kiểu dòng trang bìa này về chuẩn BDU' : 'Đặt lại định dạng đoạn đang chọn về chuẩn BDU'}
            onMouseDown={keepSelection}
            onClick={() => onResetParagraphStyle?.(isCoverTarget ? activeCoverSlot : activeItem.i)}
          >
            ↺ Chuẩn BDU
          </button>
        ) : null}

        {hasParaTarget ? (
          <>
            <button
              type="button"
              className="wf-fmt-btn wf-fmt-btn--text"
              title="Thêm đoạn văn mới bên dưới (hoặc nhấn Enter)"
              onMouseDown={keepSelection}
              onClick={() => onInsertParagraph?.(activeItem.i, 'after')}
            >
              + Đoạn
            </button>
            <button
              type="button"
              className="wf-fmt-btn wf-fmt-btn--text wf-tool-btn--danger"
              title="Xóa đoạn đang chọn"
              onMouseDown={keepSelection}
              onClick={() => onDeleteParagraph?.(activeItem.i)}
            >
              🗑 Xóa đoạn
            </button>
          </>
        ) : null}

        <div className="wf-gdoc-format-right">
          <button
            type="button"
            className={`wf-fmt-btn wf-fmt-btn--text${globalStylesOpen || hasGlobalCustom ? ' is-active' : ''}`}
            aria-expanded={globalStylesOpen}
            onClick={() => {
              setGlobalStylesOpen((v) => !v);
              setCoverDrawerOpen(false);
              setColorMenuOpen(false);
            }}
          >
            🎨 Kiểu toàn cục{hasGlobalCustom ? ' •' : ''}
          </button>

          {onUpdateCoverField ? (
            <button
              type="button"
              className={`wf-fmt-btn wf-fmt-btn--text${coverDrawerOpen ? ' is-active' : ''}`}
              aria-expanded={coverDrawerOpen}
              onClick={() => {
                setCoverDrawerOpen((v) => !v);
                setGlobalStylesOpen(false);
                setColorMenuOpen(false);
              }}
            >
              ⚙ Sửa bìa nhanh
            </button>
          ) : null}

          <button
            type="button"
            className={`wf-fmt-btn wf-fmt-btn--text${marginOpen ? ' is-active' : ''}`}
            aria-pressed={marginOpen}
            onClick={onToggleMargin}
            title="Ẩn/hiện bảng đề xuất & nhận xét bên phải"
          >
            💬 ({badgeCount})
          </button>
        </div>
      </div>

      {/* Expandable Drawer A: Global Document Typography Controls */}
      {globalStylesOpen ? (
        <div className="wf-gdoc-drawer" role="region" aria-label="Tùy chỉnh kiểu chữ toàn tài liệu">
          <div className="wf-gdoc-drawer-head">
            <div>
              <strong>Tùy chỉnh Font chữ, Cỡ chữ &amp; Đậm/Nhạt theo từng nhóm chuẩn</strong>
              <p>Áp dụng đồng bộ toàn tài liệu (vẫn có thể chỉnh riêng từng đoạn hoặc từng cụm chữ bôi đen).</p>
            </div>
            <div className="wf-gdoc-drawer-actions">
              <button
                type="button"
                className="wf-tool-btn"
                onClick={() => onResetAllTypography?.()}
              >
                ↺ Khôi phục chuẩn BDU 100%
              </button>
              <button
                type="button"
                className="wf-card-close"
                aria-label="Đóng bảng kiểu toàn cục"
                onClick={() => setGlobalStylesOpen(false)}
              >
                ✕
              </button>
            </div>
          </div>

          <div className="wf-global-font-row">
            <label htmlFor="wf-global-default-font">Font chung toàn tài liệu:</label>
            <select
              id="wf-global-default-font"
              className="wf-toolbar-select"
              value={typographyOverrides?.defaultFont || ''}
              onChange={(e) => onChangeTypographyOverride?.('defaultFont', e.target.value || undefined)}
            >
              <option value="">Times New Roman (Mặc định BDU)</option>
              {FONT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>

            <label htmlFor="wf-global-cover-topic-size">Cỡ tên đề tài (Bìa):</label>
            <select
              id="wf-global-cover-topic-size"
              className="wf-toolbar-select wf-toolbar-select--size"
              value={String(typographyOverrides?.cover?.topicSizePt || '')}
              onChange={(e) => onChangeTypographyOverride?.('cover', {
                topicSizePt: e.target.value ? Number(e.target.value) : undefined
              })}
            >
              <option value="">Tự động</option>
              {[16, 17, 18, 20, 22, 24].map((sz) => (
                <option key={sz} value={String(sz)}>{sz}pt</option>
              ))}
            </select>
          </div>

          <div className="wf-global-styles-grid">
            {GLOBAL_STYLE_ROWS.map((row) => {
              const cur = {
                ...row.fallback,
                ...(typographyOverrides?.defaultFont ? { fontFamily: typographyOverrides.defaultFont } : {}),
                ...(typographyOverrides?.[row.key] || {})
              };
              return (
                <div key={row.key} className="wf-global-style-row">
                  <span className="wf-global-style-label">{row.label}</span>
                  <select
                    aria-label={`Font cho ${row.label}`}
                    className="wf-toolbar-select"
                    value={cur.fontFamily}
                    onChange={(e) => onChangeTypographyOverride?.(row.key, { fontFamily: e.target.value })}
                  >
                    {FONT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.value}</option>
                    ))}
                  </select>
                  <select
                    aria-label={`Cỡ chữ cho ${row.label}`}
                    className="wf-toolbar-select wf-toolbar-select--size"
                    value={String(cur.fontSizePt)}
                    onChange={(e) => onChangeTypographyOverride?.(row.key, { fontSizePt: Number(e.target.value) })}
                  >
                    {FONT_SIZE_OPTIONS.map((sz) => (
                      <option key={sz} value={String(sz)}>{sz}pt</option>
                    ))}
                  </select>
                  <div className="wf-fmt-btn-group">
                    <button
                      type="button"
                      className={`wf-fmt-btn wf-fmt-btn--bold${cur.bold ? ' is-active' : ''}`}
                      aria-label={`Đậm cho ${row.label}`}
                      aria-pressed={Boolean(cur.bold)}
                      onClick={() => onChangeTypographyOverride?.(row.key, { bold: !cur.bold })}
                    >
                      B
                    </button>
                    <button
                      type="button"
                      className={`wf-fmt-btn wf-fmt-btn--italic${cur.italic ? ' is-active' : ''}`}
                      aria-label={`Nghiêng cho ${row.label}`}
                      aria-pressed={Boolean(cur.italic)}
                      onClick={() => onChangeTypographyOverride?.(row.key, { italic: !cur.italic })}
                    >
                      I
                    </button>
                    <button
                      type="button"
                      className={`wf-fmt-btn wf-fmt-btn--underline${cur.underline ? ' is-active' : ''}`}
                      aria-label={`Gạch chân cho ${row.label}`}
                      aria-pressed={Boolean(cur.underline)}
                      onClick={() => onChangeTypographyOverride?.(row.key, { underline: !cur.underline })}
                    >
                      U
                    </button>
                  </div>
                  {row.allowSpacing ? (
                    <select
                      aria-label={`Giãn dòng cho ${row.label}`}
                      className="wf-toolbar-select wf-toolbar-select--spacing"
                      value={String(cur.lineSpacing || 1.2)}
                      onChange={(e) => onChangeTypographyOverride?.(row.key, { lineSpacing: Number(e.target.value) })}
                    >
                      {LINE_SPACING_OPTIONS.map((opt) => (
                        <option key={opt.value} value={String(opt.value)}>↕ {opt.value}</option>
                      ))}
                    </select>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Expandable Drawer B: Quick Cover Metadata Editor inside Workspace */}
      {coverDrawerOpen && onUpdateCoverField ? (
        <div className="wf-gdoc-drawer" role="region" aria-label="Chỉnh sửa nhanh thông tin trang bìa">
          <div className="wf-gdoc-drawer-head">
            <div>
              <strong>Chỉnh sửa nhanh thông tin trang bìa</strong>
              <p>Cập nhật trực tiếp mà không cần rời khỏi không gian Google Docs; bấm “↻ Cập nhật trang A4” để dựng lại trang bìa thật.</p>
            </div>
            <button
              type="button"
              className="wf-card-close"
              aria-label="Đóng khung sửa bìa nhanh"
              onClick={() => setCoverDrawerOpen(false)}
            >
              ✕
            </button>
          </div>
          <div className="wf-quick-cover-grid">
            <label>
              <span>Tên đề tài</span>
              <input
                type="text"
                className="form-input"
                value={coverInfo.topic || ''}
                onChange={(e) => onUpdateCoverField('topic', e.target.value)}
              />
            </label>
            <label>
              <span>GVHD</span>
              <input
                type="text"
                className="form-input"
                value={coverInfo.instructor || ''}
                onChange={(e) => onUpdateCoverField('instructor', e.target.value)}
              />
            </label>
            <label>
              <span>Sinh viên thực hiện</span>
              <input
                type="text"
                className="form-input"
                value={coverInfo.student || ''}
                onChange={(e) => onUpdateCoverField('student', e.target.value)}
              />
            </label>
            <label>
              <span>MSSV</span>
              <input
                type="text"
                className="form-input"
                value={coverInfo.studentId || ''}
                onChange={(e) => onUpdateCoverField('studentId', e.target.value)}
              />
            </label>
            <label>
              <span>Lớp</span>
              <input
                type="text"
                className="form-input"
                value={coverInfo.className || ''}
                onChange={(e) => onUpdateCoverField('className', e.target.value)}
              />
            </label>
            <label>
              <span>Tháng / Năm</span>
              <div className="wf-quick-cover-date-pair">
                <input
                  type="text"
                  className="form-input"
                  placeholder="Tháng"
                  value={coverInfo.month || ''}
                  onChange={(e) => onUpdateCoverField('month', e.target.value)}
                />
                <input
                  type="text"
                  className="form-input"
                  placeholder="Năm"
                  value={coverInfo.year || ''}
                  onChange={(e) => onUpdateCoverField('year', e.target.value)}
                />
              </div>
            </label>
          </div>
        </div>
      ) : null}
    </div>
  );
}
