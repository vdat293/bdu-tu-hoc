/**
 * Deterministic Rich-Text Run Tree Engine for BDU WordFmt Google Docs Studio.
 *
 * Pure JavaScript (zero third-party runtime dependencies) modeling each paragraph as
 * an array of normalized `RichRun` objects `{ text, fontFamily?, fontSizePt?, bold?,
 * italic?, underline?, color?, highlight?, vertAlign? }` that map 1:1 to OOXML `<w:r>`.
 */

export const FONT_OPTIONS = [
  { value: 'Times New Roman', label: 'Times New Roman (Chuẩn BDU)' },
  { value: 'Arial', label: 'Arial' },
  { value: 'Calibri', label: 'Calibri' },
  { value: 'Cambria', label: 'Cambria' },
  { value: 'Georgia', label: 'Georgia' },
  { value: 'Tahoma', label: 'Tahoma' },
  { value: 'Verdana', label: 'Verdana' },
  { value: 'Segoe UI', label: 'Segoe UI' },
  { value: 'Courier New', label: 'Courier New' },
  { value: 'Consolas', label: 'Consolas' }
];

export const FONT_SIZE_OPTIONS = [9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36];

export const COLOR_SWATCHES = [
  { hex: '000000', label: 'Đen chuẩn BDU' },
  { hex: '374151', label: 'Xám đậm' },
  { hex: '1D4ED8', label: 'Xanh BDU' },
  { hex: 'DC2626', label: 'Đỏ nhấn' },
  { hex: '047857', label: 'Xanh lá đậm' },
  { hex: '7C3AED', label: 'Tím đậm' },
  { hex: 'B45309', label: 'Nâu hổ phách' }
];

export const LINE_SPACING_OPTIONS = [
  { value: 1.0, label: '1.0 (Đơn)' },
  { value: 1.15, label: '1.15' },
  { value: 1.2, label: '1.2 (Chuẩn BDU)' },
  { value: 1.5, label: '1.5' },
  { value: 2.0, label: '2.0 (Đôi)' }
];

export const BDU_ROLE_DEFAULTS = {
  body: { fontFamily: 'Times New Roman', fontSizePt: 13, bold: false, italic: false, underline: false, color: '000000', align: 'justify', lineSpacing: 1.2 },
  chapter: { fontFamily: 'Times New Roman', fontSizePt: 18, bold: true, italic: false, underline: false, color: '000000', align: 'center', lineSpacing: 1.2 },
  major_title: { fontFamily: 'Times New Roman', fontSizePt: 18, bold: true, italic: false, underline: false, color: '000000', align: 'center', lineSpacing: 1.2 },
  front_title: { fontFamily: 'Times New Roman', fontSizePt: 18, bold: true, italic: false, underline: false, color: '000000', align: 'center', lineSpacing: 1.2 },
  intro_title: { fontFamily: 'Times New Roman', fontSizePt: 18, bold: true, italic: false, underline: false, color: '000000', align: 'center', lineSpacing: 1.2 },
  part_title: { fontFamily: 'Times New Roman', fontSizePt: 18, bold: true, italic: false, underline: false, color: '000000', align: 'center', lineSpacing: 1.2 },
  heading2: { fontFamily: 'Times New Roman', fontSizePt: 16, bold: true, italic: false, underline: false, color: '000000', align: 'left', lineSpacing: 1.2 },
  intro_heading: { fontFamily: 'Times New Roman', fontSizePt: 16, bold: true, italic: false, underline: false, color: '000000', align: 'left', lineSpacing: 1.2 },
  heading3: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: true, italic: true, underline: false, color: '000000', align: 'left', lineSpacing: 1.2 },
  heading4: { fontFamily: 'Times New Roman', fontSizePt: 13, bold: false, italic: true, underline: false, color: '000000', align: 'left', lineSpacing: 1.2 },
  figure_caption: { fontFamily: 'Times New Roman', fontSizePt: 13, bold: true, italic: true, underline: false, color: '000000', align: 'center', lineSpacing: 1.2 },
  table_caption: { fontFamily: 'Times New Roman', fontSizePt: 13, bold: true, italic: true, underline: false, color: '000000', align: 'center', lineSpacing: 1.2 },
  equation: { fontFamily: 'Times New Roman', fontSizePt: 13, bold: false, italic: false, underline: false, color: '000000', align: 'center', lineSpacing: 1.2 },
  signature: { fontFamily: 'Times New Roman', fontSizePt: 13, bold: false, italic: false, underline: false, color: '000000', align: 'right', lineSpacing: 1.2 }
};

export const ROLE_TO_TYPOGRAPHY_GROUP = {
  body: 'body',
  chapter: 'heading1',
  major_title: 'heading1',
  intro_title: 'heading1',
  part_title: 'heading1',
  front_title: 'heading1',
  heading2: 'heading2',
  intro_heading: 'heading2',
  heading3: 'heading3',
  heading4: 'heading4',
  figure_caption: 'caption',
  table_caption: 'caption'
};

export const TYPOGRAPHY_GROUP_LABELS = {
  body: 'Thân bài (Body)',
  heading1: 'Heading 1 · Chương / Tiêu đề lớn',
  heading2: 'Heading 2 · Mục 1.1',
  heading3: 'Heading 3 · Mục 1.1.1',
  heading4: 'Heading 4 · Mục 1.1.1.1',
  caption: 'Chú thích Hình / Bảng',
  cover: 'Trang bìa'
};

export const COVER_SLOT_LABELS = {
  institution: 'Trang bìa · Tên trường',
  institute: 'Trang bìa · Tên viện',
  faculty: 'Trang bìa · Tên khoa',
  docTitle: 'Trang bìa · Tiêu đề bìa',
  course: 'Trang bìa · Học phần',
  topic: 'Trang bìa · Tên đề tài',
  instructor: 'Trang bìa · GVHD',
  student: 'Trang bìa · Sinh viên',
  studentId: 'Trang bìa · MSSV',
  className: 'Trang bìa · Lớp',
  date: 'Trang bìa · Địa điểm & Ngày'
};

export const COVER_SLOT_DEFAULTS = {
  institution: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: true, italic: false, underline: false, color: '000000', align: 'center' },
  institute: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: true, italic: false, underline: false, color: '000000', align: 'center' },
  faculty: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: true, italic: false, underline: false, color: '000000', align: 'center' },
  docTitle: { fontFamily: 'Times New Roman', fontSizePt: 16, bold: true, italic: false, underline: false, color: '000000', align: 'center' },
  course: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: false, italic: false, underline: false, color: '000000', align: 'center' },
  topic: { fontFamily: 'Times New Roman', fontSizePt: 20, bold: true, italic: false, underline: false, color: '000000', align: 'center' },
  instructor: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: true, italic: false, underline: false, color: '000000', align: 'left' },
  student: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: true, italic: false, underline: false, color: '000000', align: 'left' },
  studentId: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: true, italic: false, underline: false, color: '000000', align: 'left' },
  className: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: true, italic: false, underline: false, color: '000000', align: 'left' },
  date: { fontFamily: 'Times New Roman', fontSizePt: 14, bold: true, italic: false, underline: false, color: '000000', align: 'center' }
};

export function resolveCoverSlotStyle(slotKey, typographyOverrides = {}, fallbackFontSizePt = null) {
  const base = COVER_SLOT_DEFAULTS[slotKey] || COVER_SLOT_DEFAULTS.topic;
  const coverTypo = typographyOverrides?.cover || {};
  const defaultFont = coverTypo.fontFamily || typographyOverrides?.defaultFont || base.fontFamily;
  const isMeta = ['instructor', 'student', 'studentId', 'className'].includes(slotKey);
  const groupSizeOverride = slotKey === 'topic' && coverTypo.topicSizePt
    ? { fontSizePt: coverTypo.topicSizePt }
    : slotKey === 'docTitle' && coverTypo.titleSizePt
      ? { fontSizePt: coverTypo.titleSizePt }
      : isMeta && coverTypo.metaSizePt
        ? { fontSizePt: coverTypo.metaSizePt }
        : {};
  const slotPatch = coverTypo.slots?.[slotKey] || {};
  const metaPatch = isMeta ? (coverTypo.slots?.metadata || {}) : {};
  return {
    ...base,
    ...(fallbackFontSizePt ? { fontSizePt: fallbackFontSizePt } : {}),
    fontFamily: defaultFont,
    ...groupSizeOverride,
    ...metaPatch,
    ...slotPatch
  };
}

const RUN_STYLE_KEYS = ['fontFamily', 'fontSizePt', 'bold', 'italic', 'underline', 'color', 'highlight', 'vertAlign'];

export function resolveBaseStyleForRole(role = 'body', typographyOverrides = {}, paragraphStyle = null) {
  const bdu = BDU_ROLE_DEFAULTS[role] || BDU_ROLE_DEFAULTS.body;
  const groupKey = ROLE_TO_TYPOGRAPHY_GROUP[role];
  const groupPatch = groupKey ? typographyOverrides?.[groupKey] : null;
  const defaultFont = typographyOverrides?.defaultFont;
  const base = {
    ...bdu,
    ...(defaultFont ? { fontFamily: defaultFont } : {}),
    ...(groupPatch || {}),
    ...(paragraphStyle || {})
  };
  return base;
}

function sameRunStyle(a, b) {
  for (const k of RUN_STYLE_KEYS) {
    if ((a?.[k] ?? undefined) !== (b?.[k] ?? undefined)) return false;
  }
  return true;
}

function cleanRun(raw) {
  const out = { text: String(raw?.text ?? '') };
  for (const k of RUN_STYLE_KEYS) {
    if (raw?.[k] !== undefined && raw?.[k] !== null && raw?.[k] !== '') {
      out[k] = raw[k];
    }
  }
  return out;
}

export function normalizeRuns(runs) {
  if (!Array.isArray(runs) || runs.length === 0) return [{ text: '' }];
  const merged = [];
  for (const raw of runs) {
    const item = cleanRun(raw);
    if (!item.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && sameRunStyle(prev, item)) {
      prev.text += item.text;
    } else {
      merged.push(item);
    }
  }
  return merged.length ? merged : [{ text: '' }];
}

export function runsToPlainText(runs) {
  if (!Array.isArray(runs)) return '';
  return runs.map((r) => String(r?.text ?? '')).join('');
}

export function hasInlineRichFormatting(runs) {
  if (!Array.isArray(runs) || runs.length === 0) return false;
  return runs.some((r) => RUN_STYLE_KEYS.some((k) => r?.[k] !== undefined));
}

export function runsFromBlock(block, textEdit, richEdit) {
  if (Array.isArray(richEdit) && richEdit.length > 0) {
    return normalizeRuns(richEdit);
  }
  if (typeof textEdit === 'string') {
    return [{ text: textEdit }];
  }
  if (Array.isArray(block?.runs) && block.runs.length > 0) {
    const baseBold = Boolean(block.bold);
    const baseItalic = Boolean(block.italic);
    const baseUnderline = Boolean(block.underline);
    const baseFont = block.fontFamily || 'Times New Roman';
    const baseSize = block.fontSizePt;
    const baseColor = block.color || '000000';
    const extracted = [];
    for (const r of block.runs) {
      if (r.type === 'br') {
        extracted.push({ text: '\n' });
      } else if (r.type === 'tab') {
        extracted.push({ text: ' ' });
      } else if (r.type === 'text' && r.text) {
        const next = { text: r.text };
        if (r.fontFamily && r.fontFamily !== baseFont) next.fontFamily = r.fontFamily;
        if (r.fontSizePt && baseSize && Math.abs(r.fontSizePt - baseSize) > 0.2) next.fontSizePt = r.fontSizePt;
        if (r.bold !== undefined && Boolean(r.bold) !== baseBold) next.bold = Boolean(r.bold);
        if (r.italic !== undefined && Boolean(r.italic) !== baseItalic) next.italic = Boolean(r.italic);
        if (r.underline !== undefined && Boolean(r.underline) !== baseUnderline) next.underline = Boolean(r.underline);
        if (r.color && r.color !== baseColor) next.color = r.color;
        if (r.vertAlign) next.vertAlign = r.vertAlign;
        extracted.push(next);
      }
    }
    if (extracted.length) return normalizeRuns(extracted);
  }
  return [{ text: String(block?.text ?? '') }];
}

/**
 * Applies a formatting patch strictly to character range `[start, end)`.
 * Splits boundary runs cleanly and merges identical adjacent runs.
 */
export function applyFormatToRange(runs, start, end, patch = {}) {
  const norm = normalizeRuns(runs);
  const fullLen = runsToPlainText(norm).length;
  const s = Math.max(0, Math.min(fullLen, Number(start) || 0));
  const e = Math.max(s, Math.min(fullLen, Number(end) || 0));
  if (s === e) return norm;

  const out = [];
  let cursor = 0;

  for (const run of norm) {
    const len = run.text.length;
    const runStart = cursor;
    const runEnd = cursor + len;
    cursor = runEnd;

    if (runEnd <= s || runStart >= e) {
      out.push({ ...run });
      continue;
    }

    const beforeLen = Math.max(0, s - runStart);
    const afterStart = Math.min(len, e - runStart);

    if (beforeLen > 0) {
      out.push({ ...run, text: run.text.slice(0, beforeLen) });
    }
    const midText = run.text.slice(beforeLen, afterStart);
    if (midText) {
      const styled = { ...run, text: midText };
      for (const [k, v] of Object.entries(patch)) {
        if (!RUN_STYLE_KEYS.includes(k)) continue;
        if (v === undefined || v === null || v === '') delete styled[k];
        else styled[k] = v;
      }
      out.push(styled);
    }
    if (afterStart < len) {
      out.push({ ...run, text: run.text.slice(afterStart) });
    }
  }

  return normalizeRuns(out);
}

export function applyFormatToAllRuns(runs, patch = {}) {
  const norm = normalizeRuns(runs);
  const out = norm.map((run) => {
    const next = { ...run };
    for (const [k, v] of Object.entries(patch)) {
      if (!RUN_STYLE_KEYS.includes(k)) continue;
      if (v === undefined || v === null || v === '') delete next[k];
      else next[k] = v;
    }
    return next;
  });
  return normalizeRuns(out);
}

export function clearCustomRunFormatting(runs) {
  return [{ text: runsToPlainText(runs) }];
}

/**
 * Inspects effective formatting over `[start, end)` (or at cursor `start`) so the
 * Google Docs toolbar reflects active Bold/Italic/Underline/Font/Size/Color and
 * detects mixed ranges cleanly.
 */
export function inspectSelectionFormat(runs, start, end, baseStyle = BDU_ROLE_DEFAULTS.body) {
  const norm = normalizeRuns(runs);
  const totalLen = runsToPlainText(norm).length;
  const s = Math.max(0, Math.min(totalLen, Number(start) || 0));
  const e = Math.max(s, Math.min(totalLen, Number(end) || 0));

  const covered = [];
  let cursor = 0;
  for (const run of norm) {
    const len = run.text.length;
    const rStart = cursor;
    const rEnd = cursor + len;
    cursor = rEnd;
    if (s < e) {
      if (rEnd > s && rStart < e) covered.push(run);
    } else if (len === 0 || (s >= rStart && s <= rEnd)) {
      covered.push(run);
      if (covered.length) break;
    }
  }
  const activeRuns = covered.length ? covered : norm;

  const resolveProp = (key, fallback) => activeRuns.map((r) => (r[key] !== undefined ? r[key] : fallback));
  const fonts = new Set(resolveProp('fontFamily', baseStyle.fontFamily || 'Times New Roman'));
  const sizes = new Set(resolveProp('fontSizePt', baseStyle.fontSizePt || 13));
  const colors = new Set(resolveProp('color', baseStyle.color || '000000'));
  const bolds = resolveProp('bold', Boolean(baseStyle.bold));
  const italics = resolveProp('italic', Boolean(baseStyle.italic));
  const underlines = resolveProp('underline', Boolean(baseStyle.underline));

  return {
    fontFamily: fonts.size === 1 ? [...fonts][0] : '',
    mixedFont: fonts.size > 1,
    fontSizePt: sizes.size === 1 ? [...sizes][0] : null,
    mixedSize: sizes.size > 1,
    bold: bolds.length > 0 && bolds.every(Boolean),
    italic: italics.length > 0 && italics.every(Boolean),
    underline: underlines.length > 0 && underlines.every(Boolean),
    color: colors.size === 1 ? [...colors][0] : '',
    align: baseStyle.align || 'justify',
    lineSpacing: baseStyle.lineSpacing || 1.2
  };
}

/**
 * Splits a formatted paragraph into `{ beforeRuns, afterRuns }` at `offset`
 * (when the user presses Enter) while preserving inline styles on both halves.
 */
export function splitRunsAtOffset(runs, offset) {
  const norm = normalizeRuns(runs);
  const fullLen = runsToPlainText(norm).length;
  const cut = Math.max(0, Math.min(fullLen, Number(offset) || 0));

  const before = [];
  const after = [];
  let cursor = 0;

  for (const run of norm) {
    const len = run.text.length;
    const rStart = cursor;
    const rEnd = cursor + len;
    cursor = rEnd;

    if (rEnd <= cut) {
      before.push({ ...run });
    } else if (rStart >= cut) {
      after.push({ ...run });
    } else {
      const localCut = cut - rStart;
      if (localCut > 0) before.push({ ...run, text: run.text.slice(0, localCut) });
      if (localCut < len) after.push({ ...run, text: run.text.slice(localCut) });
    }
  }

  return {
    beforeRuns: normalizeRuns(before),
    afterRuns: normalizeRuns(after)
  };
}

/**
 * Applies a plain-text edit (typing / deletion / paste) onto an existing `RichRun[]`
 * using a minimal common-prefix/common-suffix diff so formatting on untouched spans
 * survives editing seamlessly.
 */
export function updateRunsWithPlainTextDiff(oldRuns, nextPlainText) {
  const norm = normalizeRuns(oldRuns);
  const oldText = runsToPlainText(norm);
  const newText = String(nextPlainText ?? '');
  if (oldText === newText) return norm;
  if (!oldText) return [{ ...norm[0], text: newText }];
  if (!newText) return [{ text: '' }];

  let prefix = 0;
  const maxPrefix = Math.min(oldText.length, newText.length);
  while (prefix < maxPrefix && oldText[prefix] === newText[prefix]) prefix += 1;

  let suffix = 0;
  const maxSuffix = Math.min(oldText.length - prefix, newText.length - prefix);
  while (
    suffix < maxSuffix
    && oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const removeStart = prefix;
  const removeEnd = oldText.length - suffix;
  const inserted = newText.slice(prefix, newText.length - suffix);

  const out = [];
  let cursor = 0;
  let insertedDone = false;

  // Inherit formatting of the run immediately preceding (or at) the edit point
  const inheritRunStyle = (pos) => {
    let c = 0;
    for (const run of norm) {
      const end = c + run.text.length;
      if (pos <= end) {
        const clone = { ...run };
        delete clone.text;
        return clone;
      }
      c = end;
    }
    const last = { ...norm[norm.length - 1] };
    delete last.text;
    return last;
  };

  const insertStyle = inheritRunStyle(Math.max(0, removeStart));

  for (const run of norm) {
    const len = run.text.length;
    const rStart = cursor;
    const rEnd = cursor + len;
    cursor = rEnd;

    if (rEnd <= removeStart) {
      out.push({ ...run });
      continue;
    }
    if (rStart >= removeEnd) {
      if (!insertedDone && inserted) {
        out.push({ ...insertStyle, text: inserted });
        insertedDone = true;
      }
      out.push({ ...run });
      continue;
    }

    const keepLeft = Math.max(0, removeStart - rStart);
    const keepRight = Math.min(len, removeEnd - rStart);
    if (keepLeft > 0) out.push({ ...run, text: run.text.slice(0, keepLeft) });
    if (!insertedDone && inserted) {
      out.push({ ...insertStyle, text: inserted });
      insertedDone = true;
    }
    if (keepRight < len) out.push({ ...run, text: run.text.slice(keepRight) });
  }

  if (!insertedDone && inserted) {
    out.push({ ...insertStyle, text: inserted });
  }

  return normalizeRuns(out);
}

function isNonEditableNode(node) {
  return Boolean(
    node
    && node.nodeType === 1
    && (node.getAttribute?.('data-wf-nonedit') === 'true' || node.getAttribute?.('contenteditable') === 'false')
  );
}

/**
 * Extracts linear text from a contentEditable root while mapping `<br>` elements to `\n`
 * and skipping non-editable UI hints (`data-wf-nonedit="true"`).
 */
export function extractEditablePlainText(rootEl) {
  if (!rootEl) return '';
  let out = '';
  const walk = (node) => {
    if (node.nodeType === 3) {
      out += node.nodeValue || '';
      return;
    }
    if (node.nodeType !== 1 || isNonEditableNode(node)) return;
    if (node.tagName === 'BR') {
      out += '\n';
      return;
    }
    const children = node.childNodes;
    for (let i = 0; i < children.length; i += 1) {
      walk(children[i]);
    }
  };
  walk(rootEl);
  return out;
}

function getLinearOffsetInRoot(rootEl, targetNode, targetOffset) {
  let count = 0;
  let found = false;
  const walk = (node) => {
    if (found) return;
    if (node === targetNode) {
      if (node.nodeType === 3) {
        count += Math.min(targetOffset, (node.nodeValue || '').length);
      } else {
        const children = node.childNodes;
        for (let i = 0; i < Math.min(targetOffset, children.length); i += 1) {
          count += extractEditablePlainText(children[i]).length;
        }
      }
      found = true;
      return;
    }
    if (node.nodeType === 3) {
      count += (node.nodeValue || '').length;
      return;
    }
    if (node.nodeType === 1 && !isNonEditableNode(node)) {
      if (node.tagName === 'BR') {
        count += 1;
        return;
      }
      for (let i = 0; i < node.childNodes.length; i += 1) {
        walk(node.childNodes[i]);
        if (found) return;
      }
    }
  };
  walk(rootEl);
  return count;
}

function locateOffsetInRoot(rootEl, target) {
  let remaining = Math.max(0, target);
  let lastText = null;
  const walk = (node) => {
    if (node.nodeType === 3) {
      const len = (node.nodeValue || '').length;
      lastText = node;
      if (remaining <= len) return { node, offset: remaining };
      remaining -= len;
      return null;
    }
    if (node.nodeType === 1 && !isNonEditableNode(node)) {
      if (node.tagName === 'BR') {
        if (remaining === 0) {
          const parent = node.parentNode;
          const idx = Array.prototype.indexOf.call(parent.childNodes, node);
          return { node: parent, offset: idx };
        }
        remaining -= 1;
        return null;
      }
      for (let i = 0; i < node.childNodes.length; i += 1) {
        const found = walk(node.childNodes[i]);
        if (found) return found;
      }
    }
    return null;
  };
  const res = walk(rootEl);
  if (res) return res;
  if (lastText) return { node: lastText, offset: (lastText.nodeValue || '').length };
  return { node: rootEl, offset: rootEl.childNodes.length };
}

/**
 * Converts the current browser DOM Selection inside `rootEl` into `{ start, end }`
 * character offsets matching `extractEditablePlainText(rootEl)`.
 */
export function getSelectionCharOffsets(rootEl) {
  if (!rootEl || typeof window === 'undefined' || !window.getSelection) {
    return { start: 0, end: 0 };
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return { start: 0, end: 0 };
  const range = sel.getRangeAt(0);
  if (!rootEl.contains(range.startContainer) || !rootEl.contains(range.endContainer)) {
    return { start: 0, end: 0 };
  }
  const a = getLinearOffsetInRoot(rootEl, range.startContainer, range.startOffset);
  const b = getLinearOffsetInRoot(rootEl, range.endContainer, range.endOffset);
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

/**
 * Restores a browser DOM Selection inside `rootEl` from linear character offsets `[start, end]`.
 */
export function restoreSelectionCharOffsets(rootEl, start, end) {
  if (!rootEl || typeof window === 'undefined' || !window.getSelection || typeof document === 'undefined') return;
  try {
    const startPos = locateOffsetInRoot(rootEl, start);
    const endPos = locateOffsetInRoot(rootEl, end);
    const range = document.createRange();
    range.setStart(startPos.node, startPos.offset);
    range.setEnd(endPos.node, endPos.offset);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    // Ignore selection restoration errors in headless/unmounted environments
  }
}

/**
 * Reads a native browser selection spanning 1 or more `[data-wf-key]` paragraphs
 * inside a continuous `WordDocumentFlow` contentEditable host.
 */
export function getMultiParagraphSelection(flowEl) {
  if (!flowEl || typeof window === 'undefined' || !window.getSelection) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!flowEl.contains(range.startContainer) || !flowEl.contains(range.endContainer)) {
    return null;
  }

  const paraEls = Array.from(flowEl.querySelectorAll('[data-wf-key]'));
  if (!paraEls.length) return null;

  const findParaIndex = (container, offset) => {
    let cur = container;
    while (cur && cur !== flowEl) {
      if (cur.nodeType === 1 && cur.hasAttribute?.('data-wf-key')) {
        return paraEls.indexOf(cur);
      }
      cur = cur.parentNode;
    }
    if (container === flowEl) {
      return Math.min(paraEls.length - 1, Math.max(0, offset));
    }
    return -1;
  };

  const startIdx = findParaIndex(range.startContainer, range.startOffset);
  const endIdx = findParaIndex(range.endContainer, range.endOffset);
  if (startIdx < 0 || endIdx < 0) return null;

  const lo = Math.min(startIdx, endIdx);
  const hi = Math.max(startIdx, endIdx);
  const segments = [];
  let totalChars = 0;

  for (let i = lo; i <= hi; i += 1) {
    const pEl = paraEls[i];
    const textHost = pEl.querySelector('.wf-pv-text') || pEl;
    const key = pEl.getAttribute('data-wf-key');
    const fullLen = extractEditablePlainText(textHost).length;

    let s = 0;
    let e = fullLen;
    if (i === lo) {
      s = textHost.contains(range.startContainer)
        ? getLinearOffsetInRoot(textHost, range.startContainer, range.startOffset)
        : 0;
    }
    if (i === hi) {
      e = textHost.contains(range.endContainer)
        ? getLinearOffsetInRoot(textHost, range.endContainer, range.endOffset)
        : fullLen;
    }
    if (lo === hi) {
      const a = Math.min(s, e);
      const b = Math.max(s, e);
      s = a;
      e = b;
    }
    segments.push({ key, start: s, end: e });
    totalChars += Math.max(0, e - s);
  }

  const first = segments[0];
  const last = segments[segments.length - 1];
  const isMultiParagraph = segments.length > 1;
  const hasSelection = isMultiParagraph || totalChars > 0;

  return {
    key: first.key,
    start: first.start,
    end: last.end,
    startKey: first.key,
    endKey: last.key,
    startOffset: first.start,
    endOffset: last.end,
    hasSelection,
    isMultiParagraph,
    segments,
    totalChars
  };
}

/**
 * Restores a selection spanning 1 or more `[data-wf-key]` paragraphs inside `flowEl`.
 */
export function restoreMultiParagraphSelection(flowEl, startKey, startOffset, endKey = startKey, endOffset = startOffset) {
  if (!flowEl || typeof window === 'undefined' || !window.getSelection || typeof document === 'undefined') return;
  const findHost = (key) => {
    const pEl = Array.from(flowEl.querySelectorAll('[data-wf-key]')).find(
      (el) => el.getAttribute('data-wf-key') === String(key)
    );
    return pEl ? (pEl.querySelector('.wf-pv-text') || pEl) : null;
  };
  const startHost = findHost(startKey);
  const endHost = findHost(endKey) || startHost;
  if (!startHost || !endHost) return;
  try {
    const startPos = locateOffsetInRoot(startHost, startOffset);
    const endPos = locateOffsetInRoot(endHost, endOffset);
    const range = document.createRange();
    range.setStart(startPos.node, startPos.offset);
    range.setEnd(endPos.node, endPos.offset);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    // Ignore selection restoration errors in headless/unmounted environments
  }
}

/**
 * Aggregates effective formatting across multiple selected paragraphs so the toolbar
 * accurately shows mixed font/size/alignment and shared bold/italic/underline flags.
 */
export function inspectMultiParagraphFormat(entries = []) {
  if (!entries.length) return inspectSelectionFormat([{ text: '' }], 0, 0, BDU_ROLE_DEFAULTS.body);
  if (entries.length === 1) {
    const { runs, start, end, baseStyle } = entries[0];
    return inspectSelectionFormat(runs, start, end, baseStyle);
  }
  const perPara = entries.map(({ runs, start, end, baseStyle }) => inspectSelectionFormat(runs, start, end, baseStyle));
  const fonts = new Set(perPara.map((p) => (p.mixedFont ? '__mixed__' : p.fontFamily)));
  const sizes = new Set(perPara.map((p) => (p.mixedSize ? '__mixed__' : p.fontSizePt)));
  const colors = new Set(perPara.map((p) => p.color || '__mixed__'));
  const aligns = new Set(perPara.map((p) => p.align));
  const spacings = new Set(perPara.map((p) => p.lineSpacing));
  const hasMixedFont = fonts.size > 1 || fonts.has('__mixed__');
  const hasMixedSize = sizes.size > 1 || sizes.has('__mixed__');
  return {
    fontFamily: hasMixedFont ? '' : [...fonts][0],
    mixedFont: hasMixedFont,
    fontSizePt: hasMixedSize ? null : [...sizes][0],
    mixedSize: hasMixedSize,
    bold: perPara.every((p) => p.bold),
    italic: perPara.every((p) => p.italic),
    underline: perPara.every((p) => p.underline),
    color: colors.size === 1 && !colors.has('__mixed__') ? [...colors][0] : '',
    align: aligns.size === 1 ? [...aligns][0] : 'justify',
    lineSpacing: spacings.size === 1 ? [...spacings][0] : 1.2
  };
}
