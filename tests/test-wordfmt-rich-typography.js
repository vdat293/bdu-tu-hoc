import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { load } from 'cheerio';
import { WordFmtService } from '../backend/src/services/wordfmt.service.js';
import {
  normalizeTypographyOverrides,
  normalizeParagraphStyles,
  normalizeRichRuns
} from '../backend/src/utils/docx-typography.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wordfmt-rich-typo-'));
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const p = (text, style = '') =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const tbl = (a, b) =>
  `<w:tbl><w:tblPr><w:tblW w:w="9071" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4535"/><w:gridCol w:w="4536"/></w:tblGrid><w:tr><w:tc>${p(a)}</w:tc><w:tc>${p(b)}</w:tc></w:tr></w:tbl>`;

function fixture(name, bodyXml) {
  const zip = new AdmZip();
  zip.addFile(
    'word/document.xml',
    Buffer.from(`<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${bodyXml}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701"/></w:sectPr></w:body></w:document>`)
  );
  zip.addFile('word/styles.xml', Buffer.from(`<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style></w:styles>`));
  zip.addFile('word/numbering.xml', Buffer.from(`<w:numbering xmlns:w="${W}"/>`));
  zip.addFile('word/_rels/document.xml.rels', Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'));
  zip.addFile('[Content_Types].xml', Buffer.from('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'));
  const file = path.join(temp, `${name}.docx`);
  zip.writeZip(file);
  return file;
}

const cleanupPaths = [];

try {
  // 1. Security allowlist validation: reject unsafe font names & invalid colors
  const sanitizedTypo = normalizeTypographyOverrides({
    defaultFont: 'Arial"><script>alert(1)</script>',
    body: { fontFamily: 'Calibri', fontSizePt: 12.5, bold: true, align: 'left', lineSpacing: 1.5, color: '#1d4ed8' },
    heading1: { fontFamily: 'Georgia', fontSizePt: 20, bold: true, italic: true, color: 'not-a-color' }
  });
  assert.equal(sanitizedTypo.defaultFont, undefined, 'Invalid font string must be dropped');
  assert.equal(sanitizedTypo.body.fontFamily, 'Calibri');
  assert.equal(sanitizedTypo.body.fontSizePt, 12.5);
  assert.equal(sanitizedTypo.body.color, '1D4ED8');
  assert.equal(sanitizedTypo.heading1.color, undefined, 'Invalid color hex must be dropped');

  const sanitizedStyles = normalizeParagraphStyles({
    '4': { fontFamily: 'Arial', fontSizePt: 99, bold: false, align: 'center' },
    '../evil': { fontFamily: 'Arial' }
  });
  assert.equal(sanitizedStyles['../evil'], undefined, 'Invalid paragraph key must be dropped');
  assert.equal(sanitizedStyles['4'].fontSizePt, 48, 'Font size clamped to safe max 48pt');

  const sanitizedRuns = normalizeRichRuns([
    { text: 'Bình thường ' },
    { text: 'Nổi bật', fontFamily: 'Arial', fontSizePt: 16, bold: true, italic: true, underline: true, color: '#dc2626' },
    { text: ' đuôi', fontFamily: 'EvilFont"<>' }
  ]);
  assert.equal(sanitizedRuns.length, 3);
  assert.equal(sanitizedRuns[1].color, 'DC2626');
  assert.equal(sanitizedRuns[2].fontFamily, undefined);

  // 2. End-to-end formatting with ALL 3 layers:
  //    - typographyOverrides (global Body/Heading2/Cover)
  //    - paragraphStyles (on reordered Lời cảm ơn paragraph, table cell, and inserted paragraph)
  //    - richEdits (mixed inline font, size, bold, italic, underline, color within one paragraph + auto-numbered heading)
  const docBody = [
    p('MỤC LỤC'),                         // idx 0
    p('LỜI CẢM ƠN'),                      // idx 1 (will be reordered before MỤC LỤC!)
    p('Em xin cảm ơn quý thầy cô.'),      // idx 2 (moves with LỜI CẢM ƠN)
    p('CHƯƠNG 1. GIỚI THIỆU'),            // idx 3
    p('Phân tích hệ thống', 'Heading2'),  // idx 4 (auto-numbered -> 1.1. Phân tích hệ thống)
    p('Đoạn văn sẽ đổi kiểu cụm chữ.'),   // idx 5 (richEdits inline runs)
    tbl('Tiêu đề cột', 'Giá trị ô bảng')  // idx 6, idx 7
  ].join('');
  const srcPath = fixture('rich-doc', docBody);

  const res = await WordFmtService.formatDocx({
    inputPath: srcPath,
    instructor: 'ThS. Nguyễn Văn A',
    student: 'Nguyễn Văn B',
    studentId: '24050001',
    className: '24SE01',
    topic: 'NGHIÊN CỨU GOOGLE DOCS EDITOR',
    documentType: 'tieu_luan',
    frontMatter: 'cover,comments,thanks',
    typographyOverrides: JSON.stringify({
      body: { fontFamily: 'Calibri', fontSizePt: 12, lineSpacing: 1.5 },
      heading2: { fontFamily: 'Arial', fontSizePt: 15, bold: true, color: '1D4ED8' },
      cover: { fontFamily: 'Georgia', topicSizePt: 22 }
    }),
    paragraphStyles: JSON.stringify({
      2: { fontFamily: 'Georgia', fontSizePt: 14, italic: true, align: 'center' },
      7: { fontFamily: 'Consolas', fontSizePt: 11, bold: true, color: '047857' },
      ins_1: { fontFamily: 'Verdana', fontSizePt: 14, bold: true, align: 'right' }
    }),
    paragraphMutations: JSON.stringify({
      edits: {
        5: 'Mô hình Transformer rất mạnh mẽ.'
      },
      richEdits: {
        4: [
          { text: 'Phân tích ' },
          { text: 'hệ thống', bold: true, italic: true, color: 'DC2626' }
        ],
        5: [
          { text: 'Mô hình ', fontFamily: 'Times New Roman', fontSizePt: 13 },
          { text: 'Transformer', fontFamily: 'Arial', fontSizePt: 16, bold: true, underline: true, color: '1D4ED8' },
          { text: ' rất mạnh mẽ.', italic: true }
        ]
      },
      deletes: [],
      inserts: [
        { id: 'ins_1', afterKey: '5', beforeKey: '', role: 'body', text: 'Đoạn chèn mới có định dạng riêng.' }
      ]
    })
  });
  cleanupPaths.push(res.outputPath);

  assert.equal(res.report.outputNormalization.compliance.wordprocessingPropertyOrder, true, 'ECMA-376 property order must be 100% valid');
  assert.equal(res.report.outputNormalization.compliance.bodySpacing, true, 'Body spacing check honors configured typography');
  assert.ok(res.report.outputNormalization.customStyledParagraphs >= 5, 'All targeted paragraphs received custom formatting');

  const outZip = new AdmZip(res.outputPath);
  const docXml = outZip.readAsText('word/document.xml');
  const stylesXml = outZip.readAsText('word/styles.xml');
  assert.equal(docXml.includes('_WFFmt_'), false, 'Temporary _WFFmt_ tracking bookmarks must be stripped from output DOCX');

  const $ = load(docXml, { xml: true });
  const $styles = load(stylesXml, { xml: true });

  // Verify global typographyOverrides in styles.xml
  const wfBodyStyle = $styles('w\\:style[w\\:styleId="WFBody"]');
  assert.equal(wfBodyStyle.find('w\\:rFonts').attr('w:ascii'), 'Calibri');
  assert.equal(wfBodyStyle.find('w\\:sz').attr('w:val'), '24', '12pt = 24 half-points');
  assert.equal(wfBodyStyle.find('w\\:spacing').attr('w:line'), '360', '1.5 line spacing = 360');

  const wfH2Style = $styles('w\\:style[w\\:styleId="WFHeading2"]');
  assert.equal(wfH2Style.find('w\\:rFonts').attr('w:ascii'), 'Arial');
  assert.equal(wfH2Style.find('w\\:sz').attr('w:val'), '30', '15pt = 30 half-points');
  assert.equal(wfH2Style.find('w\\:color').attr('w:val'), '1D4ED8');

  // Verify cover font & topic size override
  const coverTopicP = $('w\\:p').filter((_, el) => $(el).text().includes('NGHIÊN CỨU GOOGLE DOCS EDITOR')).first();
  assert.equal(coverTopicP.find('w\\:rFonts').first().attr('w:ascii'), 'Georgia');
  assert.equal(coverTopicP.find('w\\:sz').first().attr('w:val'), '44', '22pt cover topic = 44 half-points');

  // Verify reordered Lời cảm ơn paragraph kept its custom paragraphStyles!
  const thanksBodyP = $('w\\:p').filter((_, el) => $(el).text().includes('Em xin cảm ơn quý thầy cô.')).first();
  assert.equal(thanksBodyP.find('w\\:pPr w\\:jc').attr('w:val'), 'center');
  assert.equal(thanksBodyP.find('w\\:rFonts').first().attr('w:ascii'), 'Georgia');
  assert.equal(thanksBodyP.find('w\\:sz').first().attr('w:val'), '28');
  assert.equal(thanksBodyP.find('w\\:i').first().attr('w:val'), '1');

  // Verify richEdits on paragraph 5 produced distinct inline runs with exact fonts/sizes/colors
  const richP = $('w\\:p').filter((_, el) => $(el).text().includes('Mô hình Transformer rất mạnh mẽ.')).first();
  const richRuns = richP.children('w\\:r').toArray();
  assert.equal(richRuns.length, 3, 'Paragraph 5 has 3 distinct rich-text runs');
  assert.equal($(richRuns[0]).find('w\\:t').text(), 'Mô hình ');
  assert.equal($(richRuns[0]).find('w\\:rFonts').attr('w:ascii'), 'Times New Roman');
  assert.equal($(richRuns[1]).find('w\\:t').text(), 'Transformer');
  assert.equal($(richRuns[1]).find('w\\:rFonts').attr('w:ascii'), 'Arial');
  assert.equal($(richRuns[1]).find('w\\:sz').attr('w:val'), '32', '16pt = 32 half-points');
  assert.equal($(richRuns[1]).find('w\\:b').attr('w:val'), '1');
  assert.equal($(richRuns[1]).find('w\\:u').attr('w:val'), 'single');
  assert.equal($(richRuns[1]).find('w\\:color').attr('w:val'), '1D4ED8');
  assert.equal($(richRuns[2]).find('w\\:t').text(), ' rất mạnh mẽ.');
  assert.equal($(richRuns[2]).find('w\\:i').attr('w:val'), '1');

  // Verify auto-numbered Heading 2 preserved "1.1. " prefix alongside inline richEdits!
  const h2P = $('w\\:p').filter((_, el) => $(el).text().includes('Phân tích hệ thống')).first();
  assert.ok(h2P.text().startsWith('1.1. '), `Auto-number preserved on rich-edited heading: "${h2P.text()}"`);
  const redSpan = h2P.children('w\\:r').filter((_, el) => $(el).text() === 'hệ thống').first();
  assert.equal(redSpan.find('w\\:color').attr('w:val'), 'DC2626');

  // Verify table cell custom style (idx 7)
  const cellP = $('w\\:tc w\\:p').filter((_, el) => $(el).text().includes('Giá trị ô bảng')).first();
  assert.equal(cellP.find('w\\:rFonts').first().attr('w:ascii'), 'Consolas');
  assert.equal(cellP.find('w\\:sz').first().attr('w:val'), '22');
  assert.equal(cellP.find('w\\:color').first().attr('w:val'), '047857');

  // Verify inserted paragraph custom style (ins_1)
  const insP = $('w\\:p').filter((_, el) => $(el).text().includes('Đoạn chèn mới có định dạng riêng.')).first();
  assert.equal(insP.find('w\\:pPr w\\:jc').attr('w:val'), 'right');
  assert.equal(insP.find('w\\:rFonts').first().attr('w:ascii'), 'Verdana');
  assert.equal(insP.find('w\\:sz').first().attr('w:val'), '28');

  // 3. Preview renderer exposes fontFamily and color cleanly for Google Docs A4 preview
  const preview = await WordFmtService.previewStructure(srcPath, {
    renderDocument: true,
    instructor: 'ThS. Nguyễn Văn A',
    student: 'Nguyễn Văn B',
    paragraphMutations: JSON.stringify({
      edits: { 5: 'Mô hình Transformer rất mạnh mẽ.' },
      richEdits: {
        5: [
          { text: 'Mô hình ', fontFamily: 'Times New Roman', fontSizePt: 13 },
          { text: 'Transformer', fontFamily: 'Arial', fontSizePt: 16, bold: true, color: '1D4ED8' }
        ]
      }
    })
  });
  const renderedRichBlock = preview.document.pages
    .flatMap(pg => pg.blocks || [])
    .find(b => String(b.sourceIndex) === '5');
  assert.ok(renderedRichBlock, 'Rendered preview includes rich-edited block #5');
  const transformerRun = (renderedRichBlock.runs || []).find(r => r.text === 'Transformer');
  assert.ok(transformerRun, 'Rendered preview exposes Transformer run');
  assert.equal(transformerRun.fontFamily, 'Arial');
  assert.equal(transformerRun.fontSizePt, 16);
  assert.equal(transformerRun.bold, true);
  assert.equal(transformerRun.color, '1D4ED8');

  // 4. Per-slot cover typography overrides + preview coverSlot tagging
  const coverStyledRes = await WordFmtService.formatDocx({
    inputPath: srcPath,
    instructor: 'ThS. Nguyễn Văn A',
    student: 'Nguyễn Văn B',
    topic: 'HỆ THỐNG CHỈNH SỬA TRANG BÌA TRỰC TIẾP',
    documentType: 'do_an_tot_nghiep',
    frontMatter: 'cover,comments,thanks',
    typographyOverrides: {
      cover: {
        slots: {
          topic: { fontFamily: 'Cambria', fontSizePt: 22, italic: true, color: '1D4ED8' },
          student: { fontFamily: 'Arial', fontSizePt: 15, color: '047857', underline: true },
          date: { italic: true, bold: false }
        }
      }
    }
  });
  cleanupPaths.push(coverStyledRes.outputPath);
  assert.equal(coverStyledRes.report.outputNormalization.compliance.wordprocessingPropertyOrder, true);
  const coverZip = new AdmZip(coverStyledRes.outputPath);
  const coverDocXml = coverZip.readAsText('word/document.xml');
  assert.ok(coverDocXml.includes('w:ascii="Cambria"'), 'Cover topic Cambria font should be written');
  assert.ok(coverDocXml.includes('w:color w:val="1D4ED8"'), 'Cover topic blue color should be written');
  assert.ok(coverDocXml.includes('w:sz w:val="44"'), 'Cover topic 22pt (44 half-pt) should be written');
  assert.ok(coverDocXml.includes('w:color w:val="047857"'), 'Cover student emerald color should be written');
  assert.ok(coverDocXml.includes('w:u w:val="single"'), 'Cover student underline should be written');

  const renderedPreview = await WordFmtService.previewStructure(srcPath, {
    instructor: 'ThS. Nguyễn Văn A',
    student: 'Nguyễn Văn B',
    topic: 'HỆ THỐNG CHỈNH SỬA TRANG BÌA TRỰC TIẾP',
    documentType: 'do_an_tot_nghiep',
    frontMatter: 'cover,comments,thanks',
    renderDocument: true
  });
  const coverPage0 = renderedPreview.document?.pages?.[0];
  assert.equal(coverPage0?.isCover, true);
  const coverSlots = new Set((coverPage0?.blocks || []).map((b) => b.coverSlot).filter(Boolean));
  assert.ok(coverSlots.has('institution'), 'Cover page should tag institution slot');
  assert.ok(coverSlots.has('docTitle'), 'Cover page should tag docTitle slot');
  assert.ok(coverSlots.has('topic'), 'Cover page should tag topic slot');
  assert.ok(coverSlots.has('instructor'), 'Cover page should tag instructor slot');
  assert.ok(coverSlots.has('student'), 'Cover page should tag student slot');
  assert.ok(coverSlots.has('date'), 'Cover page should tag date slot');

  // 5. Zero-regression default path (no typography/style overrides -> pure BDU Times New Roman 13pt)
  const defaultRes = await WordFmtService.formatDocx({
    inputPath: srcPath,
    instructor: 'ThS. Nguyễn Văn A',
    student: 'Nguyễn Văn B',
    documentType: 'tieu_luan',
    frontMatter: 'cover,comments,thanks'
  });
  cleanupPaths.push(defaultRes.outputPath);
  const defaultStyles = new AdmZip(defaultRes.outputPath).readAsText('word/styles.xml');
  assert.ok(defaultStyles.includes('w:ascii="Times New Roman"'));
  assert.ok(defaultStyles.includes('w:before="120" w:after="0" w:line="288"'));
  assert.equal(defaultRes.report.outputNormalization.customStyledParagraphs, 0);

  console.log('✅ WordFmt rich typography: inline richEdits, paragraphStyles, cover slots, table cells, inserted paragraphs, global styles, ECMA-376 compliance & zero-regression defaults passed 100%!');
} finally {
  for (const pth of cleanupPaths) {
    try { if (pth && fs.existsSync(pth)) fs.unlinkSync(pth); } catch { /* ignore */ }
  }
  fs.rmSync(temp, { recursive: true, force: true });
}
