import fs from 'node:fs';
import {load} from 'cheerio';

const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const tag=n=>`w\\:${n}`;
const esc=s=>String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const key=s=>s.normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'D').toUpperCase().replace(/\s+/g,' ').trim();
const text=($,e)=>$(e).find(tag('t')).text().replace(/\s+/g,' ').trim();
const run=(s,size,bold=false,italic=false,fontName='Times New Roman',underline=false,color='000000')=>{
  const halfPts = Math.round(size * 2);
  const f = esc(fontName || 'Times New Roman');
  const col = /^[0-9A-F]{6}$/i.test(String(color || '')) ? String(color).toUpperCase() : '000000';
  const uXml = underline ? '<w:u w:val="single"/>' : '';
  return `<w:r><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/><w:b w:val="${+bold}"/><w:i w:val="${+italic}"/><w:color w:val="${col}"/><w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/>${uXml}</w:rPr><w:t xml:space="preserve">${esc(s)}</w:t></w:r>`;
};
const paragraph=(content,{size=14,bold=false,italic=false,underline=false,color='000000',before=0,after=0,align='center',indentDxa=0,first=false,raw=false,fontName='Times New Roman'}={})=>`<w:p><w:pPr><w:pStyle w:val="${first?'WFCoverStart':'WFGraduationCover'}"/><w:keepNext w:val="0"/><w:keepLines/><w:pageBreakBefore w:val="0"/><w:spacing w:before="${Math.round(before*20)}" w:after="${Math.round(after*20)}" w:line="240" w:lineRule="auto"/><w:ind w:left="${indentDxa}" w:right="${indentDxa}" w:firstLine="0"/><w:jc w:val="${align === 'justify' ? 'both' : align}"/></w:pPr>${raw?content:run(content,size,bold,italic,fontName,underline,color)}</w:p>`;

const BOLD_UPPER_EM = {
  I: 0.389, J: 0.500, F: 0.611, L: 0.667, P: 0.611, S: 0.556,
  B: 0.667, E: 0.667, T: 0.667, Z: 0.667,
  A: 0.722, C: 0.722, D: 0.722, N: 0.722, R: 0.722, U: 0.722, V: 0.722, X: 0.722, Y: 0.722,
  G: 0.778, H: 0.778, K: 0.778, O: 0.778, Q: 0.778,
  M: 0.944, W: 1.000,
  ' ': 0.250, ',': 0.250, '.': 0.250, ':': 0.333, ';': 0.333,
  '-': 0.333, '/': 0.278, '(': 0.333, ')': 0.333, '&': 0.833
};

export function estimateBoldUpperWidthPt(textStr, sizePt) {
  const base = String(textStr || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'D').toUpperCase();
  let em = 0;
  for (const ch of base) {
    em += BOLD_UPPER_EM[ch] ?? (/\d/.test(ch) ? 0.500 : 0.722);
  }
  return em * sizePt;
}

function wrapGreedyUpperBold(words, sizePt, limitPt) {
  const spacePt = 0.25 * sizePt;
  const lines = [];
  let curWords = [];
  let curWidth = 0;
  for (const word of words) {
    const wPt = estimateBoldUpperWidthPt(word, sizePt);
    const nextWidth = curWords.length ? curWidth + spacePt + wPt : wPt;
    if (curWords.length && nextWidth > limitPt) {
      lines.push({ words: curWords, widthPt: curWidth });
      curWords = [word];
      curWidth = wPt;
    } else {
      curWords.push(word);
      curWidth = nextWidth;
    }
  }
  if (curWords.length) lines.push({ words: curWords, widthPt: curWidth });
  return lines;
}

/**
 * Prevent an ugly 1-word orphan ("chỉ 1 chữ nhảy xuống hàng") on centered
 * multi-line titles without mutating text characters: narrows symmetric
 * left/right paragraph indents just enough to pull companion words onto the
 * final line while keeping the same total line count and exact center axis.
 */
export function computeBalancedCenteredWrap(textStr, sizePt, printableWidthDxa) {
  const words = String(textStr || '').trim().split(/\s+/).filter(Boolean);
  const fullWidthPt = printableWidthDxa / 20;
  const effectiveMaxPt = Math.max(180, fullWidthPt - 10);
  if (words.length < 4) {
    const baseLines = wrapGreedyUpperBold(words, sizePt, effectiveMaxPt);
    return { indentDxa: 0, lineCount: Math.max(1, baseLines.length) };
  }
  const initialLines = wrapGreedyUpperBold(words, sizePt, effectiveMaxPt);
  if (initialLines.length <= 1) {
    return { indentDxa: 0, lineCount: 1 };
  }
  const lastLine = initialLines.at(-1);
  const prevLine = initialLines.at(-2);
  const isSingleWordOrphan = lastLine.words.length === 1;
  const isTinyTwoWordOrphan = lastLine.words.length === 2
    && words.length >= 7
    && lastLine.widthPt < effectiveMaxPt * 0.22
    && prevLine.widthPt > effectiveMaxPt * 0.78;
  if (!isSingleWordOrphan && !isTinyTwoWordOrphan) {
    return { indentDxa: 0, lineCount: initialLines.length };
  }

  const minTargetWords = words.length >= 6 ? 3 : 2;
  let fallbackIndent = 0;
  for (let limitPt = Math.floor(effectiveMaxPt - 8); limitPt >= Math.floor(effectiveMaxPt * 0.56); limitPt -= 4) {
    const candidate = wrapGreedyUpperBold(words, sizePt, limitPt);
    if (candidate.length > initialLines.length) break;
    const candLast = candidate.at(-1);
    if (candLast.words.length >= 2 && !fallbackIndent) {
      fallbackIndent = Math.max(0, Math.round(((fullWidthPt - limitPt) / 2) * 20));
    }
    if (candLast.words.length >= minTargetWords || candLast.widthPt >= limitPt * 0.30) {
      return {
        indentDxa: Math.max(0, Math.round(((fullWidthPt - limitPt) / 2) * 20)),
        lineCount: candidate.length
      };
    }
  }
  return { indentDxa: fallbackIndent, lineCount: initialLines.length };
}

function fitCoverOrgLine(textStr, printableWidthDxa, baseSizePt = 15) {
  const safeOneLinePt = (printableWidthDxa / 20) - 26;
  const candidates = [baseSizePt, 14.5, 14, 13.5, 13, 12.5, 12].filter(sz => sz <= baseSizePt);
  for (const sz of candidates) {
    if (estimateBoldUpperWidthPt(textStr, sz) <= safeOneLinePt) {
      return { size: sz, indentDxa: 0, lineCount: 1 };
    }
  }
  const fallbackSize = 12;
  const balanced = computeBalancedCenteredWrap(textStr, fallbackSize, printableWidthDxa);
  return { size: fallbackSize, indentDxa: balanced.indentDxa, lineCount: balanced.lineCount };
}

export function getCurrentMonthYear(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Ho_Chi_Minh',
      month: 'numeric',
      year: 'numeric'
    }).formatToParts(now);
    const month = parts.find(p => p.type === 'month')?.value;
    const year = parts.find(p => p.type === 'year')?.value;
    if (month && year) return { month: String(Number(month)), year };
  } catch { /* fallback to system clock */ }
  return {
    month: String(now.getMonth() + 1),
    year: String(now.getFullYear())
  };
}

const PLACEHOLDER_VALUE_RE = /^[.…_\-\s]+$/u;
const COVER_DIVIDER_RE = /^(?:[-–—_.*~\s]*o[0o]o[-–—_.*~\s]*|[-–—_*=~]{3,})$/iu;
const COVER_META_LABEL_RE = /(?:GIẢNG VIÊN HƯỚNG DẪN|CÁN BỘ HƯỚNG DẪN|GIÁO VIÊN HƯỚNG DẪN|NGƯỜI HƯỚNG DẪN|GVHD|CBHD|NHÓM SINH VIÊN THỰC HIỆN|SINH VIÊN THỰC HIỆN|HỌC VIÊN THỰC HIỆN|NHÓM THỰC HIỆN|NGƯỜI THỰC HIỆN|SVTH|MÃ SỐ SINH VIÊN|MÃ SỐ SV|MÃ SINH VIÊN|MSSV|MSV|HỌ VÀ TÊN SINH VIÊN|HỌ VÀ TÊN|HỌ TÊN SINH VIÊN|HỌ TÊN|LỚP SINH HOẠT|LỚP HỌC PHẦN|LỚP|(?<!SỐ\s)(?<!MÃ\s)SINH VIÊN)\s*:/giu;
const TABLE_CELL_LABEL_RE = /^(?:GIANG VIEN HUONG DAN|CAN BO HUONG DAN|GIAO VIEN HUONG DAN|NGUOI HUONG DAN|GVHD|CBHD|NHOM SINH VIEN THUC HIEN|SINH VIEN THUC HIEN|HOC VIEN THUC HIEN|NHOM THUC HIEN|NGUOI THUC HIEN|SVTH|MA SO SINH VIEN|MA SO SV|MA SINH VIEN|MSSV|MSV|HO VA TEN SINH VIEN|HO VA TEN|HO TEN SINH VIEN|HO TEN|SINH VIEN|LOP SINH HOAT|LOP HOC PHAN|LOP|DE TAI|TEN DE TAI|TEN TIEU LUAN|MON HOC|TEN MON HOC|HOC PHAN|TEN HOC PHAN)$/u;
const STRUCTURAL_COVER_LINE_RE = /^(?:TRUONG|DAI HOC|HOC VIEN|VIEN(?! TRUONG)|KHOA|BO MON|DO AN|KHOA LUAN|LUAN VAN|TIEU LUAN|BAO CAO|CONG HOA)\b|^(?:.*,\s*)?(?:NGAY\s+[\d.…\s]+\s+)?THANG\s+\d{1,2}\s*(?:NAM|\/|-)\s*20\d{2}/i;
const COVER_DOC_TITLE_RE = /^(?:DO AN TOT NGHIEP|KHOA LUAN TOT NGHIEP|LUAN VAN TOT NGHIEP|DO AN MON HOC|DO AN CHUYEN NGANH|DO AN CO SO|TIEU LUAN MON HOC|TIEU LUAN|BAO CAO(?:\s+[\p{L}\s]+)?)$/u;

function cleanMetaValue(raw) {
  const value = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!value || PLACEHOLDER_VALUE_RE.test(value)) return '';
  return value;
}

function stripTrailingSeparators(raw) {
  return String(raw || '').replace(/[\s–—\-|,;/]+$/u, '').trim();
}

function isTableLabelCell(raw) {
  const normalized = key(String(raw || '').replace(/[:\s]+$/u, ''));
  return Boolean(normalized && TABLE_CELL_LABEL_RE.test(normalized));
}

export function extractParagraphLines($, pNode) {
  const lines = [''];
  const walk = (node) => {
    const $n = $(node);
    $n.contents().each((_, childNode) => {
      if (childNode.type !== 'tag') return;
      const name = childNode.name;
      if (
        name === 'w:pPr'
        || name === 'w:rPr'
        || name === 'mc:Fallback'
        || name === 'w:instrText'
        || name === 'w:fldChar'
        || name === 'w:delText'
      ) return;
      if (name === 'w:t') {
        lines[lines.length - 1] += $(childNode).text();
        return;
      }
      if (name === 'w:tab') {
        lines[lines.length - 1] += ' ';
        return;
      }
      if (name === 'w:br' || name === 'w:cr') {
        lines.push('');
        return;
      }
      walk(childNode);
    });
  };
  walk(pNode);
  return lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export function extractCoverLinesFromNodes($, nodes) {
  const lines = [];
  for (const node of nodes || []) {
    if (!node || !node.name) continue;
    if (node.name === 'w:p') {
      lines.push(...extractParagraphLines($, node));
    } else if (node.name === 'w:tbl') {
      $(node).find(tag('tr')).each((_, trEl) => {
        const cellLineGroups = $(trEl)
          .children(tag('tc'))
          .toArray()
          .map(tcEl => $(tcEl).find(tag('p')).toArray().flatMap(pEl => extractParagraphLines($, pEl)));
        const nonEmptyGroups = cellLineGroups.filter(group => group.length > 0);
        if (!nonEmptyGroups.length) return;
        if (
          nonEmptyGroups.length === 2
          && nonEmptyGroups[0].length > 1
          && nonEmptyGroups[0].length === nonEmptyGroups[1].length
          && nonEmptyGroups[0].every(isTableLabelCell)
        ) {
          for (let idx = 0; idx < nonEmptyGroups[0].length; idx++) {
            const label = nonEmptyGroups[0][idx].replace(/[:\s]+$/u, '').trim();
            const val = nonEmptyGroups[1][idx].replace(/^[:\s]+/u, '').trim();
            if (label && val) lines.push(`${label}: ${val}`);
          }
          return;
        }
        const cellStrings = nonEmptyGroups.map(group => group.join(' ').trim()).filter(Boolean);
        if (cellStrings.length >= 2 && isTableLabelCell(cellStrings[0])) {
          const label = cellStrings[0].replace(/[:\s]+$/u, '').trim();
          const rest = cellStrings.slice(1).join(' ').replace(/^[:\s]+/u, '').trim();
          lines.push(rest ? `${label}: ${rest}` : `${label}:`);
        } else {
          for (const group of nonEmptyGroups) lines.push(...group);
        }
      });
    } else {
      $(node).find(tag('p')).each((_, pEl) => {
        lines.push(...extractParagraphLines($, pEl));
      });
    }
  }
  return lines;
}

export function readCoverMetadata(source) {
  const textSource = String(source || '');
  const matches = [...textSource.matchAll(COVER_META_LABEL_RE)];
  const result = {};
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const rawSegment = textSource.slice(m.index + m[0].length, matches[i + 1]?.index ?? textSource.length);
    const segmentLines = rawSegment.split(/\r?\n/).map(s => s.trim());
    let value = segmentLines[0] || '';
    if (!value) {
      const nextLine = segmentLines.find(Boolean) || '';
      if (nextLine && !STRUCTURAL_COVER_LINE_RE.test(key(nextLine))) {
        value = nextLine;
      }
    }
    value = cleanMetaValue(stripTrailingSeparators(value));
    if (!value) continue;

    const label = key(m[0]);
    if (/GVHD|CBHD|HUONG DAN/.test(label)) {
      if (!result.instructor) result.instructor = value;
    } else if (/MSSV|MSV|MA SO|MA SINH VIEN/.test(label)) {
      if (!result.studentId) result.studentId = value;
    } else if (/LOP/.test(label)) {
      if (!result.className) result.className = value;
    } else if (/SVTH|THUC HIEN|HO VA TEN|HO TEN|SINH VIEN/.test(label)) {
      const parts = value.split(/\s*[–—]\s*|\s+-\s+/u).map(p => cleanMetaValue(p)).filter(Boolean);
      if (parts.length >= 3) {
        if (!result.student) result.student = parts[0];
        if (!result.studentId) result.studentId = parts[1];
        if (!result.className) result.className = parts.slice(2).join(' - ');
      } else if (parts.length === 2) {
        if (!result.student) result.student = parts[0];
        if (/^\d+$/.test(parts[1])) {
          if (!result.studentId) result.studentId = parts[1];
        } else if (!result.className) {
          result.className = parts[1];
        }
      } else if (parts.length === 1) {
        const parenMatch = parts[0].match(/^(.+?)\s*\((\d{5,12})\)\s*$/u);
        if (parenMatch) {
          if (!result.student) result.student = cleanMetaValue(parenMatch[1]);
          if (!result.studentId) result.studentId = parenMatch[2];
        } else if (!result.student) {
          result.student = parts[0];
        }
      }
    }
  }
  return result;
}

function parseCoverDateLine(line) {
  const clean = String(line || '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  let match = clean.match(/^(?:(.+?)\s*,\s*)?(?:ngày\s+[\d.…\s]+\s+)?tháng\s+(\d{1,2})\s+năm\s+(20\d{2})\s*$/iu);
  if (match) {
    const m = Number(match[2]);
    if (m >= 1 && m <= 12) {
      return { location: cleanMetaValue(match[1]), month: String(m), year: match[3] };
    }
  }
  match = clean.match(/^(?:(.+?)\s*,\s*)?tháng\s+(\d{1,2})\s*[/\-]\s*(20\d{2})\s*$/iu);
  if (match) {
    const m = Number(match[2]);
    if (m >= 1 && m <= 12) {
      return { location: cleanMetaValue(match[1]), month: String(m), year: match[3] };
    }
  }
  match = clean.match(/^(?:(.+?)\s*,\s*)?năm\s+(20\d{2})\s*$/iu);
  if (match) {
    return { location: cleanMetaValue(match[1]), month: '', year: match[2] };
  }
  match = clean.match(/^((?:Thành phố|TP\.?|Tỉnh|Bình Dương|Thủ Dầu Một|Hồ Chí Minh|Hà Nội|Đà Nẵng|Cần Thơ)[^,]{0,40})\s*,\s*(20\d{2})\s*$/iu);
  if (match) {
    return { location: cleanMetaValue(match[1]), month: '', year: match[2] };
  }
  return null;
}

function splitCoverPageGroups($, coverNodes) {
  const groups = [];
  let current = [];
  let currentHasText = false;

  const flush = () => {
    if (!current.length) return;
    const hasMeaningful = currentHasText || current.some(n => $(n).find(`${tag('drawing')},${tag('pict')}`).length > 0);
    if (hasMeaningful) groups.push(current);
    current = [];
    currentHasText = false;
  };

  for (const node of coverNodes) {
    const nodeLines = node.name === 'w:p' ? extractParagraphLines($, node) : extractCoverLinesFromNodes($, [node]);
    const startsNewCover = currentHasText
      && node.name === 'w:p'
      && nodeLines.length > 0
      && /^TRUONG\b/.test(key(nodeLines[0]));
    if (startsNewCover) flush();

    current.push(node);
    if (nodeLines.length > 0) currentHasText = true;

    const hasSectionBreak = node.name === 'w:sectPr' || $(node).find(tag('sectPr')).length > 0;
    const hasPageBreak = $(node).find(`${tag('br')}[w\\:type="page"]`).length > 0;
    if (hasSectionBreak || hasPageBreak) flush();
  }
  flush();
  return groups;
}

function parseSingleCoverLines(lines, hasProposal = false) {
  const fields = {
    documentType: '',
    documentTitle: '',
    institution: '',
    institute: '',
    faculty: '',
    topic: '',
    course: '',
    instructor: '',
    student: '',
    studentId: '',
    className: '',
    location: '',
    month: '',
    year: ''
  };

  const orgIndices = new Set();
  const courseIndices = new Set();
  const metaIndices = new Set();
  const dividerIndices = new Set();
  let titleIndex = -1;
  let dateIndex = -1;
  let topicLabelIndex = -1;
  let inlineTopic = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const k = key(line);
    if (!k || COVER_DIVIDER_RE.test(line)) {
      dividerIndices.add(i);
      continue;
    }

    if (/^(?:TRUONG|DAI HOC|HOC VIEN)\b/.test(k) && !/CONG HOA/.test(k)) {
      if (!fields.institution) fields.institution = line.replace(/---o[0o]o---/gi, '').trim();
      orgIndices.add(i);
      continue;
    }
    if (/^VIEN\b/.test(k) && !/^VIEN TRUONG\b/.test(k)) {
      if (!fields.institute) fields.institute = line.replace(/---o[0o]o---/gi, '').trim();
      orgIndices.add(i);
      continue;
    }
    if (/^(?:KHOA|BO MON)\b/.test(k) && !/^KHOA LUAN\b/.test(k)) {
      if (!fields.faculty) fields.faculty = line.replace(/---o[0o]o---/gi, '').trim();
      orgIndices.add(i);
      continue;
    }

    const courseMatch = line.match(/^(?:TÊN\s+)?(?:MÔN HỌC|HỌC PHẦN|MÔN)\s*:\s*(.+)$/iu);
    if (courseMatch) {
      const courseVal = cleanMetaValue(courseMatch[1]);
      if (courseVal && !/^(?:TEN\s+)?(?:MON HOC|HOC PHAN)$/u.test(key(courseVal)) && !fields.course) {
        fields.course = courseVal;
      }
      courseIndices.add(i);
      continue;
    }

    COVER_META_LABEL_RE.lastIndex = 0;
    if (COVER_META_LABEL_RE.test(line)) {
      metaIndices.add(i);
      continue;
    }

    const parsedDate = parseCoverDateLine(line);
    if (parsedDate) {
      if (dateIndex === -1) {
        dateIndex = i;
        if (parsedDate.location) fields.location = parsedDate.location;
        if (parsedDate.month) fields.month = parsedDate.month;
        if (parsedDate.year) fields.year = parsedDate.year;
      }
      continue;
    }

    const inlineTopicMatch = line.match(/^(?:TÊN\s+)?(?:ĐỀ TÀI|TIỂU LUẬN)\s*:\s*(.+)$/iu);
    if (inlineTopicMatch) {
      const candidate = cleanMetaValue(inlineTopicMatch[1]);
      if (candidate && !/^(?:TEN DE TAI|NHAP TEN DE TAI)$/u.test(key(candidate))) {
        inlineTopic = candidate;
      }
      topicLabelIndex = i;
      continue;
    }

    if (/^(?:TEN\s+)?(?:DE TAI|TIEU LUAN)\s*:?$/u.test(k)) {
      if (topicLabelIndex === -1) topicLabelIndex = i;
      continue;
    }

    if (titleIndex === -1 && COVER_DOC_TITLE_RE.test(k)) {
      titleIndex = i;
      if (/^(?:DO AN TOT NGHIEP|KHOA LUAN TOT NGHIEP|LUAN VAN TOT NGHIEP)\b/.test(k)) {
        fields.documentType = 'do_an_tot_nghiep';
        fields.documentTitle = 'ĐỒ ÁN TỐT NGHIỆP';
      } else {
        fields.documentType = (hasProposal && /^DO AN\b/.test(k) && !/MON HOC|CO SO/.test(k))
          ? 'do_an_tot_nghiep'
          : 'tieu_luan';
        fields.documentTitle = fields.documentType === 'do_an_tot_nghiep'
          ? 'ĐỒ ÁN TỐT NGHIỆP'
          : line.trim().toUpperCase();
      }
      continue;
    }
  }

  const metaSource = [...metaIndices].map(idx => lines[idx]).join('\n');
  const meta = readCoverMetadata(metaSource);
  if (meta.instructor) fields.instructor = meta.instructor;
  if (meta.student) fields.student = meta.student;
  if (meta.studentId) fields.studentId = meta.studentId;
  if (meta.className) fields.className = meta.className;

  const firstStopIndex = (() => {
    const stops = [...metaIndices, ...(dateIndex >= 0 ? [dateIndex] : [])].sort((a, b) => a - b);
    return stops.length ? stops[0] : lines.length;
  })();
  const startSearch = topicLabelIndex >= 0 ? topicLabelIndex + 1 : (titleIndex >= 0 ? titleIndex + 1 : -1);
  const topicParts = inlineTopic ? [inlineTopic] : [];
  if (startSearch >= 0 && startSearch < firstStopIndex) {
    for (let i = startSearch; i < firstStopIndex; i++) {
      if (orgIndices.has(i) || courseIndices.has(i) || metaIndices.has(i) || dividerIndices.has(i) || i === titleIndex || i === dateIndex) {
        if (topicParts.length) break;
        continue;
      }
      const candidate = cleanMetaValue(lines[i]);
      if (!candidate) continue;
      if (/^(?:TEN\s+)?(?:DE TAI|TIEU LUAN)\s*:?$/u.test(key(candidate))) continue;
      if (/^(?:TEN DE TAI|NHAP TEN DE TAI)$/u.test(key(candidate))) continue;
      topicParts.push(candidate);
    }
  }
  if (topicParts.length) {
    fields.topic = topicParts.join(' ').replace(/\s+/g, ' ').trim();
  }

  return fields;
}

/**
 * Extracts structured cover-page metadata from an analyzed DOCX without mutating the document.
 * Safely detects whether an uploaded file already contains a cover page and parses every
 * BDU cover field (documentType, topic, GVHD, SVTH, MSSV, className, org, location, month, year).
 */
export function extractCoverMetadata(analysis) {
  const emptyFields = {
    documentType: '',
    documentTitle: '',
    institution: '',
    institute: '',
    faculty: '',
    topic: '',
    course: '',
    instructor: '',
    student: '',
    studentId: '',
    className: '',
    location: '',
    month: '',
    year: ''
  };
  const emptyResult = {
    hasCover: false,
    coverPageCount: 0,
    hasPageBorder: false,
    hasProposal: Boolean(analysis?.hasProposal),
    detectedCount: 0,
    fields: emptyFields
  };
  if (!analysis || !analysis.$ || !analysis.body) return emptyResult;

  const { $, body, records = [] } = analysis;
  const topNode = (node) => {
    let cur = node;
    while (cur && cur.parent && cur.parent !== body[0]) cur = cur.parent;
    return cur;
  };
  const children = body.children().toArray();
  const firstContent = records.find(r => [
    'proposal_title', 'front_title', 'intro_title', 'part_title', 'chapter', 'major_title'
  ].includes(r.role));
  const boundary = firstContent && (firstContent.startElement || topNode(firstContent.element));

  let coverNodes = [];
  if (boundary) {
    const end = children.indexOf(boundary);
    if (end <= 0) return emptyResult;
    coverNodes = children.slice(0, end);
  } else {
    // No recognized structural boundary: inspect only up to the first section/page break or 25 nodes.
    const limited = [];
    for (const node of children.slice(0, 25)) {
      if (node.name === 'w:sectPr') break;
      limited.push(node);
      if ($(node).find(tag('sectPr')).length > 0 || $(node).find(`${tag('br')}[w\\:type="page"]`).length > 0) {
        break;
      }
    }
    coverNodes = limited;
  }

  if (!coverNodes.length) return emptyResult;

  const hasPageBorder = coverNodes.some((node) => {
    const borders = $(node).find(tag('pgBorders')).addBack(tag('pgBorders'));
    if (!borders.length) return false;
    return borders.find(`${tag('top')},${tag('left')},${tag('bottom')},${tag('right')}`).toArray().some((side) => {
      const v = $(side).attr('w:val') || '';
      return Boolean(v && !/^(?:nil|none)$/i.test(v));
    });
  });

  const groups = splitCoverPageGroups($, coverNodes);
  if (!groups.length) return emptyResult;

  const fields = { ...emptyFields };
  for (const group of groups.slice(0, 2)) {
    const lines = extractCoverLinesFromNodes($, group);
    if (!lines.length) continue;
    const parsed = parseSingleCoverLines(lines, Boolean(analysis.hasProposal));
    for (const [k, v] of Object.entries(parsed)) {
      if (v && !fields[k]) fields[k] = v;
    }
  }

  // Clamp lengths defensively for safe JSON & UI transport
  fields.topic = fields.topic.slice(0, 500);
  for (const k of Object.keys(fields)) {
    if (k !== 'topic') fields[k] = String(fields[k] || '').slice(0, 200);
  }

  const signalCount = [
    Boolean(fields.institution || fields.institute || fields.faculty),
    Boolean(fields.documentTitle),
    Boolean(fields.topic),
    Boolean(fields.instructor),
    Boolean(fields.student),
    Boolean(fields.studentId || fields.className),
    Boolean(fields.month || fields.year)
  ].filter(Boolean).length;

  const countableKeys = [
    'documentType', 'institution', 'institute', 'faculty', 'topic', 'course',
    'instructor', 'student', 'studentId', 'className', 'location', 'month', 'year'
  ];
  const detectedCount = countableKeys.filter(k => Boolean(fields[k])).length;
  const hasCover = Boolean((hasPageBorder && detectedCount >= 1) || (signalCount >= 2 && detectedCount >= 1));

  if (!hasCover) {
    return {
      hasCover: false,
      coverPageCount: 0,
      hasPageBorder,
      hasProposal: Boolean(analysis.hasProposal),
      detectedCount: 0,
      fields: emptyFields
    };
  }

  return {
    hasCover: true,
    coverPageCount: groups.length,
    hasPageBorder,
    hasProposal: Boolean(analysis.hasProposal),
    detectedCount,
    fields
  };
}

function defaultLogo(archive,id) {
  const rels=load(archive.readAsText('word/_rels/document.xml.rels'),{xml:true});
  let relId='wfGraduationLogo';
  let existing=rels('Relationship').filter((_,e)=>rels(e).attr('Target')==='media/wf-bdu-cover-logo.png');
  if(existing.length)relId=existing.attr('Id');
  else {
    let n=0;while(rels('Relationship').toArray().some(e=>rels(e).attr('Id')===relId))relId=`wfGraduationLogo${++n}`;
    rels('Relationships').append(`<Relationship Id="${relId}" Type="${R}/image" Target="media/wf-bdu-cover-logo.png"/>`);
    archive.updateFile('word/_rels/document.xml.rels',Buffer.from(rels.xml()));
    let logoBuf;
    try {
      logoBuf = fs.readFileSync(new URL('../../assets/wordfmt/logo-hao-quang-transparent.png', import.meta.url));
    } catch {
      logoBuf = fs.readFileSync(new URL('../../assets/wordfmt/bdu-cover-logo.png', import.meta.url));
    }
    archive.addFile('word/media/wf-bdu-cover-logo.png', logoBuf);
  }
  const types=load(archive.readAsText('[Content_Types].xml'),{xml:true});
  if(!types('Default').toArray().some(e=>types(e).attr('Extension')==='png')) {
    types('Types').append('<Default Extension="png" ContentType="image/png"/>');
    archive.updateFile('[Content_Types].xml',Buffer.from(types.xml()));
  }
  return `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1260000" cy="1260000"/><wp:docPr id="${id}" name="Logo Đại học Bình Dương"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="Logo BDU"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="${R}" r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1260000" cy="1260000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
}

function formatInstructor(raw) {
  if (!raw) return '……………………';
  let clean = String(raw).split(/[\r\n]+/)[0].replace(/^(?:GVHD|NGƯỜI HƯỚNG DẪN|GIẢNG VIÊN HƯỚNG DẪN)\s*:\s*/i, '').trim();
  const m = clean.match(/^((?:PGS\.|GS\.|TS\.|ThS\.|Th\.S\.|ThS|TS|CN\.|KTS\.|Thạc sĩ|Tiến sĩ)\s*)+(.*)$/i);
  if (m) {
    const prefix = m[1].trim();
    const name = m[2].trim().toUpperCase();
    return `${prefix} ${name}`;
  }
  return clean.toUpperCase();
}

function formatStudentName(raw) {
  if (!raw) return '……………………';
  return String(raw).split(/[\r\n]+/)[0].replace(/^(?:SVTH|SINH VIÊN THỰC HIỆN)\s*:\s*/i, '').trim().toUpperCase();
}

function formatStudentId(raw) {
  if (!raw) return '……………………';
  return String(raw).split(/[\r\n]+/)[0].replace(/^(?:MSSV|MÃ SỐ SINH VIÊN|MÃ SỐ SV)\s*:\s*/i, '').trim();
}

function formatClassName(raw) {
  if (!raw) return '……………………';
  let clean = String(raw).split(/[\r\n]+/)[0].replace(/^(?:LỚP|LỚP SINH HOẠT)\s*:\s*/i, '').trim();
  clean = clean.replace(/\s*(?:[-–—]\s*)?(?:THÀNH PHỐ|TP\.?|THÁNG\b|NĂM\b).*$/iu, '').trim();
  return (clean || '……………………').toUpperCase();
}

export function formatGraduationCovers(analysis,covers,boundary,options) {
  const {$,body,archive}=analysis;
  let id=Math.max(0,...$('wp\\:docPr').toArray().map(e=>Number($(e).attr('id'))||0));
  const children=body.children().toArray();
  const groups=covers.map((e,i)=>children.slice(children.indexOf(e),i+1<covers.length?children.indexOf(covers[i+1]):boundary?children.indexOf(boundary):children.length-1));
  for(const nodes of groups) {
    const paras=nodes.flatMap(e=>e.name==='w:p'?[e]:$(e).find(tag('p')).toArray());
    const lines=extractCoverLinesFromNodes($, nodes);
    const institution=(options.institution || lines.find(s=>/^TRUONG\b/.test(key(s))) || options.profile?.cover?.institution || 'TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG').trim();
    let institute=(options.institute || lines.find(s=>/^VIEN\b/.test(key(s)) && !/^VIEN TRUONG\b/.test(key(s))) || options.profile?.cover?.institute || '').trim();
    const faculty=(options.faculty || lines.find(s=>/^KHOA\b/.test(key(s)) && !/^KHOA LUAN\b/.test(key(s))) || options.profile?.cover?.faculty || 'KHOA CÔNG NGHỆ THÔNG TIN, ROBOT VÀ TRÍ TUỆ NHÂN TẠO').replace(/---oOo---|---o0o---/gi,'').trim();
    if (!institute && /BINH DUONG/.test(key(institution)) && /CONG NGHE THONG TIN|ROBOT|TRI TUE NHAN TAO/.test(key(faculty))) {
      institute = 'VIỆN TRÍ TUỆ NHÂN TẠO VÀ CHUYỂN ĐỔI SỐ';
    }
    const titleIndex=lines.findIndex(s=>/^(DO AN|TIEU LUAN|KHOA LUAN|BAO CAO)\b/.test(key(s)));
    const metadataLines=lines.filter(s => {
      COVER_META_LABEL_RE.lastIndex = 0;
      return COVER_META_LABEL_RE.test(s);
    });
    const source=readCoverMetadata(metadataLines.join('\n'));

    const instructorRaw=(options.instructor || source.instructor || '').trim();
    const studentRaw=(options.student || source.student || '').trim();
    const studentIdRaw=(options.studentId || source.studentId || '').trim();
    const classNameRaw=(options.className || source.className || '').trim();

    let sName = studentRaw;
    let sId = studentIdRaw;
    let sClass = classNameRaw;
    if (!sId || !sClass) {
      const parts = studentRaw.split(/\s*[–—]\s*|\s+-\s+/u);
      if (parts.length >= 3) {
        sName = parts[0];
        if (!sId) sId = parts[1];
        if (!sClass) sClass = parts.slice(2).join(' - ');
      } else if (parts.length === 2) {
        sName = parts[0];
        if (!sId && /^\d+$/.test(parts[1].trim())) sId = parts[1];
        else if (!sClass) sClass = parts[1];
      }
    }

    const metadataRows = [
      { label: 'Giảng viên hướng dẫn:', value: formatInstructor(instructorRaw) },
      { label: 'Sinh viên thực hiện:', value: formatStudentName(sName) },
      { label: 'Mã số sinh viên:', value: formatStudentId(sId) },
      { label: 'Lớp:', value: formatClassName(sClass) }
    ];

    const date=lines.find(s=>/THANG/.test(key(s)) && /NAM|\/20\d{2}/.test(key(s)) && !metadataLines.includes(s));
    const topicLines=lines.slice(titleIndex+1).filter(s=>!metadataLines.includes(s) && s!==date && !/^(?:TEN\s+)?(?:DE TAI|TIEU LUAN)\s*:?$/u.test(key(s)) && !COVER_DIVIDER_RE.test(s));
    const topic=(options.topic || topicLines.join(' ') || 'TÊN ĐỀ TÀI').trim();

    const drawings = [];
    if (/BINH DUONG/.test(key(institution))) {
      drawings.push(defaultLogo(archive, ++id));
    } else {
      const existing = paras.flatMap(e=>$(e).find(`${tag('drawing')},${tag('pict')}`).toArray()).map(e=>$.xml(e));
      if (existing.length) drawings.push(...existing);
      else drawings.push(defaultLogo(archive, ++id));
    }

    const coverMargins = options.profile?.cover?.margins_cm
      || options.profile?.page?.margins_cm
      || (options.documentType === 'do_an_tot_nghiep' ? { left: 2, right: 2 } : { left: 3, right: 2 });
    const printableWidth = Math.round((21 - (coverMargins.left ?? 3) - (coverMargins.right ?? 2)) * 1440 / 2.54);

    const org = [];
    const seenOrg = new Set();
    for (const [orgSlot, orgLine] of [['institution', institution], ['institute', institute], ['faculty', faculty]]) {
      const cleanOrg = String(orgLine || '').trim();
      const orgKey = key(cleanOrg);
      if (cleanOrg && !seenOrg.has(orgKey)) {
        seenOrg.add(orgKey);
        org.push({ slot: orgSlot, text: cleanOrg });
      }
    }

    const coverStyles = options.profile?.cover?.styles || {};
    const slotStyles = coverStyles.slots || {};
    const coverFont = String(coverStyles.font || 'Times New Roman').trim() || 'Times New Roman';
    const configuredTopicPt = Number(slotStyles.topic?.fontSizePt ?? coverStyles.topic_size_pt);
    const configuredTitlePt = Number(slotStyles.docTitle?.fontSizePt ?? coverStyles.document_type_size_pt);
    const configuredMetaPt = Number(slotStyles.metadata?.fontSizePt ?? coverStyles.metadata_size_pt);

    const orgLayouts = org.map((item) => {
      const s = slotStyles[item.slot] || {};
      const base = fitCoverOrgLine(item.text, printableWidth, s.fontSizePt || 15);
      return { ...base, size: s.fontSizePt || base.size };
    });
    const orgTotalLines = orgLayouts.reduce((sum, item) => sum + item.lineCount, 0);

    const topicWordsCount = topic.trim().split(/\s+/).filter(Boolean).length;
    const baseTopicSize = Number.isFinite(configuredTopicPt) && configuredTopicPt >= 10 && configuredTopicPt !== 20
      ? configuredTopicPt
      : (topicWordsCount > 12 ? 17 : 20);
    const topicSize = baseTopicSize;
    const topicWrap = computeBalancedCenteredWrap(topic, topicSize, printableWidth);
    const topicLinesCount = Math.max(topicWrap.lineCount, Math.ceil(topicWordsCount / 9));

    const ornament=`<w:p><w:pPr><w:pStyle w:val="WFGraduationCover"/><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:spacing w:before="120" w:after="160"/><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="32"/></w:rPr></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="32"/></w:rPr><w:sym w:font="Wingdings" w:char="F097"/></w:r><w:r><w:rPr><w:sz w:val="28"/><w:szCs w:val="32"/></w:rPr><w:sym w:font="Wingdings" w:char="F026"/></w:r><w:r><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="32"/></w:rPr><w:sym w:font="Wingdings" w:char="F096"/></w:r></w:p>`;
    const logoXml=drawings.map(d=>paragraph(`<w:r>${d}</w:r>`,{raw:true,before:0,after:6})).join('');
    const defaultDocType = options.documentType === 'do_an_tot_nghiep' ? 'ĐỒ ÁN TỐT NGHIỆP' : 'TIỂU LUẬN MÔN HỌC';
    const docType = (options.documentTitle || options.profile?.cover?.document_type || defaultDocType).trim().toUpperCase();
    const docTitleSlot = slotStyles.docTitle || {};
    const docTypeSize = Number.isFinite(configuredTitlePt) && configuredTitlePt >= 10 ? configuredTitlePt : 16;
    const docTypeWrap = computeBalancedCenteredWrap(docType, docTypeSize, printableWidth);
    const docTypeTitle=paragraph(docType,{
      size:docTypeSize,
      bold:docTitleSlot.bold ?? true,
      italic:docTitleSlot.italic ?? false,
      underline:docTitleSlot.underline ?? false,
      color:docTitleSlot.color || '000000',
      align:docTitleSlot.align || 'center',
      before:12,
      after:6,
      indentDxa:docTitleSlot.align && docTitleSlot.align !== 'center' ? 0 : docTypeWrap.indentDxa,
      fontName:docTitleSlot.fontFamily || coverFont
    });
    const topicSlot = slotStyles.topic || {};
    const topicBeforePt = Math.max(12, 20 - Math.max(0, topicLinesCount - 2) * 3);
    const topicXml=paragraph(topic,{
      size:topicSize,
      bold:topicSlot.bold ?? true,
      italic:topicSlot.italic ?? false,
      underline:topicSlot.underline ?? false,
      color:topicSlot.color || '000000',
      align:topicSlot.align || 'center',
      before:topicBeforePt,
      after:0,
      indentDxa:topicSlot.align && topicSlot.align !== 'center' ? 0 : topicWrap.indentDxa,
      fontName:topicSlot.fontFamily || coverFont
    });

    // 1. Dynamic horizontal layout for metadata block
    const metaSizePt = Number.isFinite(configuredMetaPt) && configuredMetaPt >= 10 ? configuredMetaPt : 14;
    const maxValLength = Math.max(
      ...metadataRows.map(r => String(r.value || '').length)
    );
    const approxValueWidth = Math.round(maxValLength * 130);
    const labelWidth = 2760; // dxa for "Giảng viên hướng dẫn:" (~2590 dxa at 14pt) + clean gap
    const totalBlockWidth = labelWidth + approxValueWidth;

    const metaLeftIndent = Math.max(1200, Math.min(3100, Math.round((printableWidth - totalBlockWidth) / 2)));
    const metaTabPos = metaLeftIndent + labelWidth;
    const metaHanging = metaTabPos - metaLeftIndent;

    // 2. Dynamic vertical gaps for cover page
    const orgHeightPt = orgTotalLines * 23;
    const topicHeightPt = topicLinesCount * (topicSize + 3) + topicBeforePt;
    const fixedContentPt = orgHeightPt + 28 + 105 + 37 + 65 + 16; // org, ornament, logo, docTitle, metadata, date
    const targetCoverHeightPt = 665; // Anchors date cleanly near bottom border, safely within printable height (728.5pt)
    const availableGapsPt = Math.max(70, targetCoverHeightPt - (fixedContentPt + topicHeightPt));

    const metaGap = options.metaGap ?? Math.min(118, Math.max(30, Math.round(availableGapsPt * 0.365)));
    const dateGap = options.dateGap ?? Math.max(50, availableGapsPt - metaGap);

    const rowSlots = ['instructor', 'student', 'studentId', 'className'];
    const metadataXml = metadataRows.map((row, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === metadataRows.length - 1;
      const beforePt = isFirst ? metaGap : 3;
      const rSlot = { ...(slotStyles.metadata || {}), ...(slotStyles[rowSlots[idx]] || {}) };
      const rFontEsc = esc(rSlot.fontFamily || coverFont);
      const rSizePt = rSlot.fontSizePt ?? metaSizePt;
      const rHalfPts = Math.round(rSizePt * 2);
      const rValBold = rSlot.bold !== undefined ? rSlot.bold : true;
      const rItalicXml = rSlot.italic ? '<w:i/><w:iCs/>' : '';
      const rUnderlineXml = rSlot.underline ? '<w:u w:val="single"/>' : '';
      const rColorXml = rSlot.color ? `<w:color w:val="${esc(rSlot.color)}"/>` : '';
      const rValBoldXml = rValBold ? '<w:b/><w:bCs/>' : '<w:b w:val="0"/><w:bCs w:val="0"/>';
      return `<w:p><w:pPr>`
        + `<w:pStyle w:val="WFGraduationCover"/>`
        + `${isLast ? '' : '<w:keepNext w:val="1"/>'}<w:keepLines/>`
        + `<w:spacing w:before="${Math.round(beforePt * 20)}" w:after="0" w:line="280" w:lineRule="auto"/>`
        + `<w:ind w:left="${metaTabPos}" w:hanging="${metaHanging}" w:firstLine="0"/><w:jc w:val="left"/>`
        + `<w:tabs><w:tab w:val="left" w:pos="${metaTabPos}"/></w:tabs>`
        + `<w:rPr><w:rFonts w:ascii="${rFontEsc}" w:hAnsi="${rFontEsc}" w:eastAsia="${rFontEsc}" w:cs="${rFontEsc}"/><w:sz w:val="${rHalfPts}"/><w:szCs w:val="${rHalfPts}"/></w:rPr>`
        + `</w:pPr>`
        + `<w:r><w:rPr><w:rFonts w:ascii="${rFontEsc}" w:hAnsi="${rFontEsc}" w:eastAsia="${rFontEsc}" w:cs="${rFontEsc}"/>${rItalicXml}${rColorXml}<w:sz w:val="${rHalfPts}"/><w:szCs w:val="${rHalfPts}"/></w:rPr><w:t>${esc(row.label)}</w:t></w:r>`
        + `<w:r><w:tab/></w:r>`
        + `<w:r><w:rPr><w:rFonts w:ascii="${rFontEsc}" w:hAnsi="${rFontEsc}" w:eastAsia="${rFontEsc}" w:cs="${rFontEsc}"/>${rValBoldXml}${rItalicXml}${rColorXml}<w:sz w:val="${rHalfPts}"/><w:szCs w:val="${rHalfPts}"/>${rUnderlineXml}</w:rPr><w:t>${esc(row.value)}</w:t></w:r>`
        + `</w:p>`;
    }).join('');

    const { month: currentMonth, year: currentYear } = getCurrentMonthYear();
    const resolvedMonth = String(options.month || '').trim() || currentMonth;
    const resolvedYear = String(options.year || '').trim() || currentYear;
    const loc = (options.location || options.profile?.cover?.location || 'Thành phố Hồ Chí Minh').trim();
    const dateText = `${loc}, tháng ${resolvedMonth} năm ${resolvedYear}`;
    const dateSlot = slotStyles.date || {};
    const dateFontEsc = esc(dateSlot.fontFamily || coverFont);
    const dateHalfPts = Math.round((dateSlot.fontSizePt ?? metaSizePt) * 2);
    const dateBoldXml = (dateSlot.bold ?? true) ? '<w:b/><w:bCs/>' : '<w:b w:val="0"/><w:bCs w:val="0"/>';
    const dateItalicXml = dateSlot.italic ? '<w:i/><w:iCs/>' : '';
    const dateUnderlineXml = dateSlot.underline ? '<w:u w:val="single"/>' : '';
    const dateColorXml = dateSlot.color ? `<w:color w:val="${esc(dateSlot.color)}"/>` : '';
    const dateJc = dateSlot.align === 'justify' ? 'both' : (dateSlot.align || 'center');
    const dateXml=`<w:p><w:pPr><w:pStyle w:val="WFGraduationCover"/><w:spacing w:before="${Math.round(dateGap * 20)}" w:after="0"/><w:ind w:firstLine="0"/><w:jc w:val="${dateJc}"/><w:rPr><w:rFonts w:ascii="${dateFontEsc}" w:hAnsi="${dateFontEsc}" w:eastAsia="${dateFontEsc}" w:cs="${dateFontEsc}"/>${dateBoldXml}${dateItalicXml}${dateColorXml}<w:sz w:val="${dateHalfPts}"/><w:szCs w:val="${dateHalfPts}"/>${dateUnderlineXml}</w:rPr></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${dateFontEsc}" w:hAnsi="${dateFontEsc}" w:eastAsia="${dateFontEsc}" w:cs="${dateFontEsc}"/>${dateBoldXml}${dateItalicXml}${dateColorXml}<w:sz w:val="${dateHalfPts}"/><w:szCs w:val="${dateHalfPts}"/>${dateUnderlineXml}</w:rPr><w:t>${esc(dateText)}</w:t></w:r></w:p>`;

    const xml=org.map((item,i)=>{
      const s = slotStyles[item.slot] || {};
      return paragraph(item.text,{
        size:orgLayouts[i].size,
        bold:s.bold ?? true,
        italic:s.italic ?? false,
        underline:s.underline ?? false,
        color:s.color || '000000',
        align:s.align || 'center',
        after:6,
        indentDxa:s.align && s.align !== 'center' ? 0 : orgLayouts[i].indentDxa,
        first:i===0,
        fontName:s.fontFamily || coverFont
      });
    }).join('')
      + ornament
      + logoXml
      + docTypeTitle
      + topicXml
      + metadataXml
      + dateXml;

    $(nodes[0]).before(xml);
    for(const e of nodes)$(e).remove();
  }
}
