/**
 * BDU WordFmt Rich Typography & Inline Run Formatting Engine
 *
 * Handles three composable customization layers on top of the BDU academic standard:
 *  1. Document / style-group overrides (`typographyOverrides`: body, heading1..4, caption, headerFooter, cover)
 *  2. Per-paragraph / per-cell style overrides (`paragraphStyles`)
 *  3. Per-selection inline rich-text runs (`richEdits`)
 *
 * Zero-regression guarantee: when all override inputs are empty, every helper is a strict no-op
 * and the formatted output stays byte-for-byte identical to the canonical BDU profile.
 */

import { load } from 'cheerio';

export const ALLOWED_FONT_FAMILIES = [
  'Times New Roman',
  'Arial',
  'Calibri',
  'Cambria',
  'Georgia',
  'Tahoma',
  'Verdana',
  'Segoe UI',
  'Courier New',
  'Consolas'
];

const ALLOWED_FONT_MAP = new Map(
  ALLOWED_FONT_FAMILIES.map(font => [font.toLowerCase(), font])
);

export const ALLOWED_ALIGNMENTS = ['left', 'center', 'right', 'justify'];
export const ALLOWED_HIGHLIGHTS = ['yellow', 'green', 'cyan', 'magenta', 'lightGray', 'none'];
export const ALLOWED_COVER_SLOTS = [
  'institution',
  'institute',
  'faculty',
  'docTitle',
  'course',
  'topic',
  'instructor',
  'student',
  'studentId',
  'className',
  'metadata',
  'date'
];
const VALID_PARAGRAPH_KEY_RE = /^(?:\d{1,6}|ins_[a-zA-Z0-9_-]{1,32})$/;
const FMT_BOOKMARK_PREFIX = '_WFFmt_';

const tag = n => `w\\:${n}`;
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const parseXml = xml => load(xml, { xml: true });
const xmlOf = ($, node) => $.xml(node).replace(/&#x([0-9a-f]+);/gi, (m, n) => (
  Number.parseInt(n, 16) > 127 ? String.fromCodePoint(Number.parseInt(n, 16)) : m
));

export function sanitizeFontFamily(raw) {
  if (typeof raw !== 'string') return undefined;
  return ALLOWED_FONT_MAP.get(raw.trim().toLowerCase());
}

export function sanitizeFontSizePt(raw, min = 8, max = 48) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) return undefined;
  const clamped = Math.min(max, Math.max(min, num));
  return Math.round(clamped * 2) / 2;
}

export function sanitizeColorHex(raw) {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().replace(/^#/, '').toUpperCase();
  return /^[0-9A-F]{6}$/.test(clean) ? clean : undefined;
}

export function sanitizeAlign(raw) {
  if (typeof raw !== 'string') return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === 'both') return 'justify';
  return ALLOWED_ALIGNMENTS.includes(lower) ? lower : undefined;
}

export function toOoxmlJc(align) {
  if (align === 'justify') return 'both';
  return ALLOWED_ALIGNMENTS.includes(align) ? align : '';
}

export function sanitizeLineSpacing(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) return undefined;
  return Math.round(Math.min(2.5, Math.max(1.0, num)) * 100) / 100;
}

export function sanitizeSpacingPt(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) return undefined;
  return Math.round(Math.min(72, Math.max(0, num)) * 2) / 2;
}

function sanitizeBool(raw) {
  if (typeof raw === 'boolean') return raw;
  return undefined;
}

function sanitizeStylePatch(raw, { maxFontSize = 48, allowSpacing = true, allowAlign = true, allowUppercase = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  const fontFamily = sanitizeFontFamily(raw.fontFamily ?? raw.font);
  if (fontFamily) out.fontFamily = fontFamily;
  const fontSizePt = sanitizeFontSizePt(raw.fontSizePt ?? raw.sizePt ?? raw.size_pt, 8, maxFontSize);
  if (fontSizePt !== undefined) out.fontSizePt = fontSizePt;
  const bold = sanitizeBool(raw.bold);
  if (bold !== undefined) out.bold = bold;
  const italic = sanitizeBool(raw.italic);
  if (italic !== undefined) out.italic = italic;
  const underline = sanitizeBool(raw.underline);
  if (underline !== undefined) out.underline = underline;
  if (allowUppercase) {
    const uppercase = sanitizeBool(raw.uppercase);
    if (uppercase !== undefined) out.uppercase = uppercase;
  }
  const color = sanitizeColorHex(raw.color ?? raw.colorHex ?? raw.color_hex);
  if (color) out.color = color;
  if (allowAlign) {
    const align = sanitizeAlign(raw.align ?? raw.alignment);
    if (align) out.align = align;
  }
  if (allowSpacing) {
    const lineSpacing = sanitizeLineSpacing(raw.lineSpacing ?? raw.line_spacing);
    if (lineSpacing !== undefined) out.lineSpacing = lineSpacing;
    const spaceBeforePt = sanitizeSpacingPt(raw.spaceBeforePt ?? raw.space_before_pt);
    if (spaceBeforePt !== undefined) out.spaceBeforePt = spaceBeforePt;
    const spaceAfterPt = sanitizeSpacingPt(raw.spaceAfterPt ?? raw.space_after_pt);
    if (spaceAfterPt !== undefined) out.spaceAfterPt = spaceAfterPt;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Validates and normalizes document-wide / role-group typography overrides.
 */
export function normalizeTypographyOverrides(raw) {
  if (!raw) return {};
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch { throw new Error('Dữ liệu cấu hình kiểu chữ không hợp lệ.'); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  const result = {};
  const defaultFont = sanitizeFontFamily(value.defaultFont);
  if (defaultFont) result.defaultFont = defaultFont;

  const body = sanitizeStylePatch(value.body, { maxFontSize: 36 });
  if (body) result.body = body;

  for (const keyName of ['heading1', 'heading2', 'heading3', 'heading4']) {
    const patch = sanitizeStylePatch(value[keyName], { maxFontSize: 36, allowUppercase: true });
    if (patch) result[keyName] = patch;
  }

  const caption = sanitizeStylePatch(value.caption, { maxFontSize: 24 });
  if (caption) result.caption = caption;

  const hf = sanitizeStylePatch(value.headerFooter, { maxFontSize: 18, allowSpacing: false, allowAlign: false });
  if (hf) result.headerFooter = hf;

  if (value.cover && typeof value.cover === 'object' && !Array.isArray(value.cover)) {
    const coverOut = {};
    const coverFont = sanitizeFontFamily(value.cover.fontFamily ?? value.cover.font);
    if (coverFont) coverOut.fontFamily = coverFont;
    const titleSizePt = sanitizeFontSizePt(value.cover.titleSizePt, 12, 32);
    if (titleSizePt !== undefined) coverOut.titleSizePt = titleSizePt;
    const topicSizePt = sanitizeFontSizePt(value.cover.topicSizePt, 14, 32);
    if (topicSizePt !== undefined) coverOut.topicSizePt = topicSizePt;
    const metaSizePt = sanitizeFontSizePt(value.cover.metaSizePt, 10, 22);
    if (metaSizePt !== undefined) coverOut.metaSizePt = metaSizePt;
    if (value.cover.slots && typeof value.cover.slots === 'object' && !Array.isArray(value.cover.slots)) {
      const cleanSlots = {};
      for (const slotKey of ALLOWED_COVER_SLOTS) {
        const slotPatch = sanitizeStylePatch(value.cover.slots[slotKey], { maxFontSize: 36, allowSpacing: false });
        if (slotPatch) cleanSlots[slotKey] = slotPatch;
      }
      if (Object.keys(cleanSlots).length) coverOut.slots = cleanSlots;
    }
    if (Object.keys(coverOut).length) result.cover = coverOut;
  }

  return result;
}

/**
 * Validates and normalizes per-paragraph / per-table-cell style overrides.
 */
export function normalizeParagraphStyles(raw) {
  if (!raw) return {};
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch { throw new Error('Dữ liệu định dạng từng đoạn không hợp lệ.'); }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  const result = {};
  for (const [key, rawPatch] of Object.entries(value).slice(0, 3000)) {
    if (!VALID_PARAGRAPH_KEY_RE.test(key)) continue;
    const clean = sanitizeStylePatch(rawPatch, { maxFontSize: 48 });
    if (clean) result[key] = clean;
  }
  return result;
}

/**
 * Validates and normalizes an array of inline rich-text runs for a single paragraph.
 */
export function normalizeRichRuns(rawRuns) {
  if (!Array.isArray(rawRuns)) return null;
  const runs = [];
  let totalChars = 0;

  for (const rawRun of rawRuns.slice(0, 200)) {
    if (!rawRun || typeof rawRun !== 'object') continue;
    const rawText = typeof rawRun.text === 'string' ? rawRun.text : '';
    const remaining = Math.max(0, 20000 - totalChars);
    const text = rawText.slice(0, remaining);
    totalChars += text.length;

    const run = { text };
    const fontFamily = sanitizeFontFamily(rawRun.fontFamily ?? rawRun.font);
    if (fontFamily) run.fontFamily = fontFamily;
    const fontSizePt = sanitizeFontSizePt(rawRun.fontSizePt ?? rawRun.sizePt, 8, 48);
    if (fontSizePt !== undefined) run.fontSizePt = fontSizePt;
    const bold = sanitizeBool(rawRun.bold);
    if (bold !== undefined) run.bold = bold;
    const italic = sanitizeBool(rawRun.italic);
    if (italic !== undefined) run.italic = italic;
    const underline = sanitizeBool(rawRun.underline);
    if (underline !== undefined) run.underline = underline;
    const color = sanitizeColorHex(rawRun.color);
    if (color) run.color = color;
    if (typeof rawRun.highlight === 'string' && ALLOWED_HIGHLIGHTS.includes(rawRun.highlight)) {
      run.highlight = rawRun.highlight;
    }
    if (rawRun.vertAlign === 'superscript' || rawRun.vertAlign === 'subscript') {
      run.vertAlign = rawRun.vertAlign;
    }

    runs.push(run);
    if (totalChars >= 20000) break;
  }

  return runs.length ? runs : null;
}

/**
 * Non-mutating merge of `typographyOverrides` into a runtime WordFmt profile.
 * Returns the original profile unchanged when no overrides are present.
 */
export function applyTypographyOverridesToProfile(runtimeProfile, overrides = {}) {
  if (!runtimeProfile || !overrides || !Object.keys(overrides).length) {
    return runtimeProfile;
  }

  const next = {
    ...runtimeProfile,
    body: { ...(runtimeProfile.body || {}) },
    headings: {
      ...(runtimeProfile.headings || {}),
      chapter: { ...(runtimeProfile.headings?.chapter || {}) },
      level2: { ...(runtimeProfile.headings?.level2 || {}) },
      level3: { ...(runtimeProfile.headings?.level3 || {}) },
      level4: { ...(runtimeProfile.headings?.level4 || {}) }
    },
    captions: { ...(runtimeProfile.captions || {}) },
    header_footer: { ...(runtimeProfile.header_footer || {}) },
    cover: {
      ...(runtimeProfile.cover || {}),
      styles: { ...(runtimeProfile.cover?.styles || {}) }
    }
  };

  const defaultFont = overrides.defaultFont;
  if (defaultFont) {
    next.body.font = defaultFont;
    next.headings.chapter.font = defaultFont;
    next.headings.level2.font = defaultFont;
    next.headings.level3.font = defaultFont;
    next.headings.level4.font = defaultFont;
    next.captions.font = defaultFont;
    next.header_footer.font = defaultFont;
    next.cover.styles.font = defaultFont;
  }

  if (overrides.body) {
    const b = overrides.body;
    if (b.fontFamily) next.body.font = b.fontFamily;
    if (b.fontSizePt !== undefined) next.body.size_pt = b.fontSizePt;
    if (b.bold !== undefined) next.body.bold = b.bold;
    if (b.italic !== undefined) next.body.italic = b.italic;
    if (b.underline !== undefined) next.body.underline = b.underline;
    if (b.align) next.body.alignment = b.align;
    if (b.lineSpacing !== undefined) next.body.line_spacing = b.lineSpacing;
    if (b.spaceBeforePt !== undefined) next.body.space_before_pt = b.spaceBeforePt;
    if (b.spaceAfterPt !== undefined) next.body.space_after_pt = b.spaceAfterPt;
    if (b.color) next.body.color_hex = b.color;
  }

  const headingPairs = [
    ['heading1', 'chapter'],
    ['heading2', 'level2'],
    ['heading3', 'level3'],
    ['heading4', 'level4']
  ];
  for (const [overrideKey, profileKey] of headingPairs) {
    const h = overrides[overrideKey];
    if (!h) continue;
    const target = next.headings[profileKey];
    if (h.fontFamily) target.font = h.fontFamily;
    if (h.fontSizePt !== undefined) target.size_pt = h.fontSizePt;
    if (h.bold !== undefined) target.bold = h.bold;
    if (h.italic !== undefined) target.italic = h.italic;
    if (h.underline !== undefined) target.underline = h.underline;
    if (h.uppercase !== undefined) target.uppercase = h.uppercase;
    if (h.align) target.alignment = h.align;
    if (h.color) target.color_hex = h.color;
    if (h.spaceBeforePt !== undefined) target.space_before_pt = h.spaceBeforePt;
    if (h.spaceAfterPt !== undefined) target.space_after_pt = h.spaceAfterPt;
  }

  if (overrides.caption) {
    const c = overrides.caption;
    if (c.fontFamily) next.captions.font = c.fontFamily;
    if (c.fontSizePt !== undefined) next.captions.size_pt = c.fontSizePt;
    if (c.bold !== undefined) next.captions.bold = c.bold;
    if (c.italic !== undefined) next.captions.italic = c.italic;
    if (c.underline !== undefined) next.captions.underline = c.underline;
    if (c.align) next.captions.alignment = c.align;
    if (c.color) next.captions.color_hex = c.color;
  }

  if (overrides.headerFooter) {
    const hf = overrides.headerFooter;
    if (hf.fontFamily) next.header_footer.font = hf.fontFamily;
    if (hf.fontSizePt !== undefined) next.header_footer.size_pt = hf.fontSizePt;
  }

  if (overrides.cover) {
    const cv = overrides.cover;
    if (cv.fontFamily) next.cover.styles.font = cv.fontFamily;
    if (cv.titleSizePt !== undefined) next.cover.styles.document_type_size_pt = cv.titleSizePt;
    if (cv.topicSizePt !== undefined) next.cover.styles.topic_size_pt = cv.topicSizePt;
    if (cv.metaSizePt !== undefined) next.cover.styles.metadata_size_pt = cv.metaSizePt;
    if (cv.slots && Object.keys(cv.slots).length) {
      next.cover.styles.slots = {
        ...(next.cover.styles.slots || {}),
        ...cv.slots
      };
    }
  }

  return next;
}

/**
 * Stamps temporary hidden tracking bookmarks `_WFFmt_<index>` onto original paragraphs
 * that have custom `paragraphStyles` or `richEdits` so they survive section splitting,
 * reordering, caption normalization, and table repair.
 */
export function stampCustomStyleBookmarks(archive, keys = []) {
  const numericKeys = [...new Set((keys || []).map(String).filter(k => /^\d+$/.test(k)))];
  if (!numericKeys.length || !archive.getEntry('word/document.xml')) return 0;

  const $ = parseXml(archive.readAsText('word/document.xml'));
  const body = $(tag('body'));
  if (!body.length) return 0;

  const paragraphs = body.find(tag('p')).toArray();
  let nextId = Math.max(
    910000,
    ...$(tag('bookmarkStart')).toArray().map(e => Number($(e).attr('w:id')) || 0)
  ) + 1;

  let stamped = 0;
  for (const key of numericKeys) {
    const el = paragraphs[Number(key)];
    if (!el) continue;
    const p = $(el);
    const already = p.children(tag('bookmarkStart')).toArray()
      .some(b => $(b).attr('w:name') === `${FMT_BOOKMARK_PREFIX}${key}`);
    if (already) continue;

    const id = nextId++;
    const marker = `<w:bookmarkStart w:id="${id}" w:name="${FMT_BOOKMARK_PREFIX}${key}"/><w:bookmarkEnd w:id="${id}"/>`;
    const pPr = p.children(tag('pPr')).first();
    if (pPr.length) pPr.after(marker);
    else p.prepend(marker);
    stamped++;
  }

  if (stamped > 0) {
    archive.updateFile('word/document.xml', Buffer.from(xmlOf($)));
  }
  return stamped;
}

function buildRunRPrXml(spec = {}) {
  const parts = [];
  if (spec.fontFamily) {
    const f = esc(spec.fontFamily);
    parts.push(`<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>`);
  }
  if (spec.bold !== undefined) {
    parts.push(`<w:b w:val="${spec.bold ? 1 : 0}"/><w:bCs w:val="${spec.bold ? 1 : 0}"/>`);
  }
  if (spec.italic !== undefined) {
    parts.push(`<w:i w:val="${spec.italic ? 1 : 0}"/><w:iCs w:val="${spec.italic ? 1 : 0}"/>`);
  }
  if (spec.color) {
    parts.push(`<w:color w:val="${esc(spec.color)}"/>`);
  }
  if (spec.fontSizePt !== undefined) {
    const halfPts = Math.round(spec.fontSizePt * 2);
    parts.push(`<w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/>`);
  }
  if (spec.highlight && spec.highlight !== 'none') {
    parts.push(`<w:highlight w:val="${esc(spec.highlight)}"/>`);
  }
  if (spec.underline !== undefined) {
    parts.push(`<w:u w:val="${spec.underline ? 'single' : 'none'}"/>`);
  }
  if (spec.vertAlign === 'superscript' || spec.vertAlign === 'subscript') {
    parts.push(`<w:vertAlign w:val="${spec.vertAlign}"/>`);
  }
  return parts.length ? `<w:rPr>${parts.join('')}</w:rPr>` : '';
}

function buildRichRunXml(run, fallbackSpec = {}) {
  const merged = {
    fontFamily: run.fontFamily ?? fallbackSpec.fontFamily,
    fontSizePt: run.fontSizePt ?? fallbackSpec.fontSizePt,
    bold: run.bold !== undefined ? run.bold : fallbackSpec.bold,
    italic: run.italic !== undefined ? run.italic : fallbackSpec.italic,
    underline: run.underline !== undefined ? run.underline : fallbackSpec.underline,
    color: run.color ?? fallbackSpec.color,
    highlight: run.highlight,
    vertAlign: run.vertAlign
  };
  const rPrXml = buildRunRPrXml(merged);
  const lines = String(run.text ?? '').split(/\r?\n/);
  const inner = lines.map((line, idx) => (
    `${idx > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(line)}</w:t>`
  )).join('');
  return `<w:r>${rPrXml}${inner}</w:r>`;
}

function patchRunElement($, rNode, patch = {}) {
  const r = $(rNode);
  if (r.parents('m\\:oMath').length) return;
  if (!r.children(tag('t')).length && !r.children(tag('tab')).length && !r.children(tag('br')).length) return;
  let rp = r.children(tag('rPr')).first();
  if (!rp.length) {
    r.prepend('<w:rPr/>');
    rp = r.children(tag('rPr')).first();
  }
  if (patch.fontFamily) {
    const f = esc(patch.fontFamily);
    rp.children(tag('rFonts')).remove();
    rp.prepend(`<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>`);
  }
  if (patch.bold !== undefined) {
    rp.children(`${tag('b')},${tag('bCs')}`).remove();
    rp.append(`<w:b w:val="${patch.bold ? 1 : 0}"/><w:bCs w:val="${patch.bold ? 1 : 0}"/>`);
  }
  if (patch.italic !== undefined) {
    rp.children(`${tag('i')},${tag('iCs')}`).remove();
    rp.append(`<w:i w:val="${patch.italic ? 1 : 0}"/><w:iCs w:val="${patch.italic ? 1 : 0}"/>`);
  }
  if (patch.underline !== undefined) {
    rp.children(tag('u')).remove();
    rp.append(`<w:u w:val="${patch.underline ? 'single' : 'none'}"/>`);
  }
  if (patch.color) {
    rp.children(tag('color')).remove();
    rp.append(`<w:color w:val="${esc(patch.color)}"/>`);
  }
  if (patch.fontSizePt !== undefined) {
    const halfPts = Math.round(patch.fontSizePt * 2);
    rp.children(`${tag('sz')},${tag('szCs')}`).remove();
    rp.append(`<w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/>`);
  }
}

function extractFirstRunBaseSpec($, p, profile = {}) {
  const firstRun = p.find(tag('r')).filter((_, e) => $(e).children(tag('t')).length > 0).first();
  const rPr = firstRun.children(tag('rPr')).first();
  const base = {
    fontFamily: profile.body?.font || 'Times New Roman',
    fontSizePt: Number(profile.body?.size_pt) || 13
  };
  if (!rPr.length) return base;
  const font = rPr.children(tag('rFonts')).first().attr('w:ascii') || rPr.children(tag('rFonts')).first().attr('w:hAnsi');
  if (font) base.fontFamily = font;
  const sz = Number(rPr.children(tag('sz')).first().attr('w:val'));
  if (Number.isFinite(sz) && sz > 0) base.fontSizePt = sz / 2;
  const bNode = rPr.children(tag('b')).first();
  if (bNode.length) {
    const bVal = bNode.attr('w:val');
    base.bold = bVal === undefined || !/^(?:0|false|off|none)$/i.test(String(bVal));
  }
  const iNode = rPr.children(tag('i')).first();
  if (iNode.length) {
    const iVal = iNode.attr('w:val');
    base.italic = iVal === undefined || !/^(?:0|false|off|none)$/i.test(String(iVal));
  }
  const colorVal = rPr.children(tag('color')).first().attr('w:val');
  if (colorVal && /^[0-9A-Fa-f]{6}$/.test(colorVal)) base.color = colorVal.toUpperCase();
  return base;
}

/**
 * Applies per-paragraph styles (`paragraphStyles`) and inline rich-text runs (`richEdits`)
 * to paragraphs carrying `_WFFmt_<key>` bookmarks, then strips all temporary `_WFFmt_*`
 * bookmarks cleanly before final ECMA-376 property ordering.
 */
export function applyCustomParagraphFormatting($, { paragraphStyles = {}, richEdits = {}, profile = {} } = {}) {
  const hasStyles = paragraphStyles && Object.keys(paragraphStyles).length > 0;
  const hasRich = richEdits && Object.keys(richEdits).length > 0;
  if (!hasStyles && !hasRich) {
    // Still strip any stray _WFFmt_ bookmarks defensively
    const strayIds = new Set();
    $(tag('bookmarkStart')).each((_, el) => {
      const name = $(el).attr('w:name') || '';
      if (name.startsWith(FMT_BOOKMARK_PREFIX)) {
        strayIds.add($(el).attr('w:id'));
        $(el).remove();
      }
    });
    if (strayIds.size) {
      $(tag('bookmarkEnd')).each((_, el) => {
        if (strayIds.has($(el).attr('w:id'))) $(el).remove();
      });
    }
    return 0;
  }

  let styledCount = 0;
  const fmtBookmarkIdsToRemove = new Set();

  $(tag('p')).each((_, pEl) => {
    const p = $(pEl);
    let fmtKey = null;
    p.children(tag('bookmarkStart')).each((__, bEl) => {
      const name = $(bEl).attr('w:name') || '';
      if (name.startsWith(FMT_BOOKMARK_PREFIX)) {
        fmtKey = name.slice(FMT_BOOKMARK_PREFIX.length);
        fmtBookmarkIdsToRemove.add($(bEl).attr('w:id'));
        $(bEl).remove();
      }
    });
    if (!fmtKey) return;

    const pStyle = paragraphStyles[fmtKey] || null;
    const richRuns = richEdits[fmtKey] || null;
    if (!pStyle && !richRuns) return;

    let pp = p.children(tag('pPr')).first();
    if (!pp.length) {
      p.prepend('<w:pPr/>');
      pp = p.children(tag('pPr')).first();
    }

    // 1. Apply paragraph-level alignment and spacing
    if (pStyle) {
      if (pStyle.align) {
        const jc = toOoxmlJc(pStyle.align);
        if (jc) {
          pp.children(tag('jc')).remove();
          pp.append(`<w:jc w:val="${jc}"/>`);
        }
      }
      if (pStyle.lineSpacing !== undefined || pStyle.spaceBeforePt !== undefined || pStyle.spaceAfterPt !== undefined) {
        const existingSpacing = pp.children(tag('spacing')).first();
        const beforeVal = pStyle.spaceBeforePt !== undefined
          ? String(Math.round(pStyle.spaceBeforePt * 20))
          : (existingSpacing.attr('w:before') ?? '120');
        const afterVal = pStyle.spaceAfterPt !== undefined
          ? String(Math.round(pStyle.spaceAfterPt * 20))
          : (existingSpacing.attr('w:after') ?? '0');
        const lineVal = pStyle.lineSpacing !== undefined
          ? String(Math.round(pStyle.lineSpacing * 240))
          : (existingSpacing.attr('w:line') ?? '288');
        pp.children(tag('spacing')).remove();
        pp.append(`<w:spacing w:before="${beforeVal}" w:after="${afterVal}" w:line="${lineVal}" w:lineRule="auto"/>`);
      }
    }

    // 2. Apply inline rich-text runs OR patch existing runs with paragraph-level typography
    if (richRuns && richRuns.length > 0) {
      const existingBase = extractFirstRunBaseSpec($, p, profile);
      const fallbackSpec = {
        ...existingBase,
        ...(pStyle?.fontFamily ? { fontFamily: pStyle.fontFamily } : {}),
        ...(pStyle?.fontSizePt !== undefined ? { fontSizePt: pStyle.fontSizePt } : {}),
        ...(pStyle?.bold !== undefined ? { bold: pStyle.bold } : {}),
        ...(pStyle?.italic !== undefined ? { italic: pStyle.italic } : {}),
        ...(pStyle?.underline !== undefined ? { underline: pStyle.underline } : {}),
        ...(pStyle?.color ? { color: pStyle.color } : {})
      };

      // Preserve auto-generated heading number prefix (e.g. "3.1.1. ") if assignMissingHeadingNumbers prepended one
      const currentFullText = p.find(tag('t')).text();
      const richFullText = richRuns.map(r => r.text).join('');
      const autoNumMatch = currentFullText.match(/^(\d+(?:\.\d+){1,3}\.\s+)/);
      const autoPrefix = (autoNumMatch && !richFullText.startsWith(autoNumMatch[1]))
        ? autoNumMatch[1]
        : '';

      p.contents().each((__, childNode) => {
        if (childNode.type !== 'tag') {
          $(childNode).remove();
          return;
        }
        const n = childNode.name;
        if (
          n === 'w:pPr'
          || n === 'w:bookmarkStart'
          || n === 'w:bookmarkEnd'
          || n === 'w:commentRangeStart'
          || n === 'w:commentRangeEnd'
        ) return;
        if (n === 'w:r' && $(childNode).children(tag('commentReference')).length > 0) return;
        $(childNode).remove();
      });

      const runsToEmit = autoPrefix
        ? [{ text: autoPrefix }, ...richRuns]
        : richRuns;
      const runsXml = runsToEmit.map(run => buildRichRunXml(run, fallbackSpec)).join('');
      const commentEnd = p.children(tag('commentRangeEnd')).first();
      if (commentEnd.length) commentEnd.before(runsXml);
      else p.append(runsXml);
    } else if (pStyle) {
      p.find(tag('r')).each((__, rEl) => patchRunElement($, rEl, pStyle));
    }

    styledCount += 1;
  });

  if (fmtBookmarkIdsToRemove.size > 0) {
    $(tag('bookmarkEnd')).each((_, el) => {
      if (fmtBookmarkIdsToRemove.has($(el).attr('w:id'))) $(el).remove();
    });
  }

  return styledCount;
}
