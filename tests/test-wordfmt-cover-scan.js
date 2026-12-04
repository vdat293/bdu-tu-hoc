import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { analyzeDocxStructure, extractCoverMetadata, formatStructuredDocx } from '../backend/src/utils/docx-structure.js';
import { readCoverMetadata } from '../backend/src/utils/docx-graduation-cover.js';
import { WordFmtService } from '../backend/src/services/wordfmt.service.js';
import { WordFmtController } from '../backend/src/modules/wordfmt/wordfmt.controller.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wordfmt-cover-scan-'));
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const p = (text, extra = '') => `<w:p>${extra}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const brP = (lines) => `<w:p><w:r>${lines.map((line, i) => `${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${line}</w:t>`).join('')}</w:r></w:p>`;

function fixture(name, bodyXml) {
  const zip = new AdmZip();
  zip.addFile(
    'word/document.xml',
    Buffer.from(`<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${bodyXml}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701"/></w:sectPr></w:body></w:document>`)
  );
  zip.addFile('word/styles.xml', Buffer.from(`<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`));
  zip.addFile('word/numbering.xml', Buffer.from(`<w:numbering xmlns:w="${W}"/>`));
  zip.addFile('word/_rels/document.xml.rels', Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'));
  zip.addFile('[Content_Types].xml', Buffer.from('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'));
  const file = path.join(temp, `${name}.docx`);
  zip.writeZip(file);
  return file;
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
}

try {
  // 1. Core readCoverMetadata fixes: multi-line boundary, no date leakage into className, placeholder filtering
  const multiLineMeta = readCoverMetadata(
    'GVHD: ThS. Dương Anh Tuấn\nSVTH: Nguyễn Quốc Duy Khang – 22050006\nThành phố Hồ Chí Minh, tháng 12 năm 2026'
  );
  assert.deepEqual(multiLineMeta, {
    instructor: 'ThS. Dương Anh Tuấn',
    student: 'Nguyễn Quốc Duy Khang',
    studentId: '22050006'
  }, 'readCoverMetadata must stop at newline so MSSV is parsed and date never leaks into className');

  assert.deepEqual(
    readCoverMetadata('Giảng viên hướng dẫn: ……………………\nSinh viên thực hiện: Trần Văn B (24050126)\nLớp: 24TH01'),
    { student: 'Trần Văn B', studentId: '24050126', className: '24TH01' },
    'Placeholders are ignored and parenthesized MSSV is extracted'
  );

  // 2. Real sample thesis file (when available in workspace)
  const samplePath = path.resolve('shared/sample/DATN_NguyenQuocDuyKhang.docx');
  if (fs.existsSync(samplePath)) {
    const scanned = await WordFmtService.scanCover(samplePath);
    assert.equal(scanned.hasCover, true);
    assert.equal(scanned.coverPageCount, 2);
    assert.equal(scanned.hasPageBorder, true);
    assert.equal(scanned.hasProposal, true);
    assert.equal(scanned.fields.documentType, 'do_an_tot_nghiep');
    assert.equal(scanned.fields.documentTitle, 'ĐỒ ÁN TỐT NGHIỆP');
    assert.equal(scanned.fields.institution, 'TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG');
    assert.equal(scanned.fields.institute, 'VIỆN TRÍ TUỆ NHÂN TẠO VÀ CHUYỂN ĐỔI SỐ');
    assert.equal(scanned.fields.faculty, '');
    assert.equal(scanned.fields.topic, 'HỆ THỐNG PHÒNG HỌP THÔNG MINH');
    assert.equal(scanned.fields.instructor, 'ThS. Dương Anh Tuấn');
    assert.equal(scanned.fields.student, 'Nguyễn Quốc Duy Khang');
    assert.equal(scanned.fields.studentId, '22050006');
    assert.equal(scanned.fields.className, '');
    assert.equal(scanned.fields.location, 'Thành phố Hồ Chí Minh');
    assert.equal(scanned.fields.month, '12');
    assert.equal(scanned.fields.year, '2026');

    // Formatting the sample thesis even without passing topic/studentId preserves both on the generated cover!
    const gradProfile = JSON.parse(fs.readFileSync(new URL('../backend/profiles/do_an_tot_nghiep.json', import.meta.url), 'utf8'));
    const formattedOut = path.join(temp, 'sample-formatted.docx');
    formatStructuredDocx(samplePath, formattedOut, {
      profile: gradProfile,
      documentType: 'do_an_tot_nghiep',
      instructor: 'ThS. Dương Anh Tuấn',
      student: 'Nguyễn Quốc Duy Khang',
      frontMatter: 'cover,comments,thanks',
      onlyExistingCaptions: true
    });
    const outScan = await WordFmtService.scanCover(formattedOut);
    assert.equal(outScan.hasCover, true);
    assert.equal(outScan.coverPageCount, 2);
    assert.equal(outScan.fields.topic, 'HỆ THỐNG PHÒNG HỌP THÔNG MINH', 'Topic survives bordered cover replacement');
    assert.equal(outScan.fields.studentId, '22050006', 'MSSV survives bordered cover replacement');
    assert.equal(outScan.fields.className, '', 'MSSV no longer leaks into className');
    assert.equal(outScan.fields.institute, 'VIỆN TRÍ TUỆ NHÂN TẠO VÀ CHUYỂN ĐỔI SỐ');
  }

  // 3. Coursework single cover with course, table-based metadata, and multi-line topic
  const tableCoverXml = [
    p('TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG'),
    p('KHOA CÔNG NGHỆ THÔNG TIN, ROBOT VÀ TRÍ TUỆ NHÂN TẠO'),
    p('TIỂU LUẬN MÔN HỌC'),
    p('Môn học: Nhập môn Trí tuệ Nhân tạo'),
    p('Đề tài:'),
    p('ỨNG DỤNG MẠNG NƠ-RON'),
    p('TRONG DỰ BÁO ĐIỂM SỐ'),
    `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="5000"/></w:tblGrid>`
      + `<w:tr><w:tc>${p('Giảng viên hướng dẫn')}</w:tc><w:tc>${p('TS. Lê Hoàng Hiệp')}</w:tc></w:tr>`
      + `<w:tr><w:tc>${p('Sinh viên thực hiện')}</w:tc><w:tc>${p('Nguyễn Vũ Đạt')}</w:tc></w:tr>`
      + `<w:tr><w:tc>${p('MSSV')}</w:tc><w:tc>${p('24050126')}</w:tc></w:tr>`
      + `<w:tr><w:tc>${p('Lớp')}</w:tc><w:tc>${p('27TH03')}</w:tc></w:tr>`
      + `</w:tbl>`,
    p('Bình Dương, tháng 09 năm 2026'),
    p('CHƯƠNG 1. MỞ ĐẦU'),
    p('Nội dung chương 1.')
  ].join('');
  const tableCoverPath = fixture('coursework-table-cover', tableCoverXml);
  const tableScan = await WordFmtService.scanCover(tableCoverPath);
  assert.equal(tableScan.hasCover, true);
  assert.equal(tableScan.coverPageCount, 1);
  assert.equal(tableScan.fields.documentType, 'tieu_luan');
  assert.equal(tableScan.fields.documentTitle, 'TIỂU LUẬN MÔN HỌC');
  assert.equal(tableScan.fields.course, 'Nhập môn Trí tuệ Nhân tạo');
  assert.equal(tableScan.fields.topic, 'ỨNG DỤNG MẠNG NƠ-RON TRONG DỰ BÁO ĐIỂM SỐ');
  assert.equal(tableScan.fields.instructor, 'TS. Lê Hoàng Hiệp');
  assert.equal(tableScan.fields.student, 'Nguyễn Vũ Đạt');
  assert.equal(tableScan.fields.studentId, '24050126');
  assert.equal(tableScan.fields.className, '27TH03');
  assert.equal(tableScan.fields.location, 'Bình Dương');
  assert.equal(tableScan.fields.month, '9');
  assert.equal(tableScan.fields.year, '2026');

  // 4. Soft line-break (<w:br/>) combined metadata inside single paragraph
  const brCoverPath = fixture('br-cover', [
    p('TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG'),
    p('ĐỒ ÁN TỐT NGHIỆP'),
    p('Đề tài: HỆ THỐNG GỢI Ý KHÓA HỌC'),
    brP(['GVHD: ThS. Nguyễn Hồ Hải', 'SVTH: Trần Văn An – 23050011 – 23SE01']),
    p('Thành phố Hồ Chí Minh, tháng 5/2026'),
    p('CHƯƠNG 1. TỔNG QUAN'),
    p('Nội dung.')
  ].join(''));
  const brScan = extractCoverMetadata(analyzeDocxStructure(brCoverPath));
  assert.equal(brScan.hasCover, true);
  assert.equal(brScan.fields.topic, 'HỆ THỐNG GỢI Ý KHÓA HỌC');
  assert.equal(brScan.fields.instructor, 'ThS. Nguyễn Hồ Hải');
  assert.equal(brScan.fields.student, 'Trần Văn An');
  assert.equal(brScan.fields.studentId, '23050011');
  assert.equal(brScan.fields.className, '23SE01');
  assert.equal(brScan.fields.month, '5');
  assert.equal(brScan.fields.year, '2026');

  // 5. Files WITHOUT cover pages must NOT trigger false positives
  const bodyOnlyPath = fixture('body-only', p('CHƯƠNG 1. GIỚI THIỆU') + p('Nội dung chính của bài tiểu luận.'));
  const bodyOnlyScan = await WordFmtService.scanCover(bodyOnlyPath);
  assert.equal(bodyOnlyScan.hasCover, false, 'Body-only document has no cover');
  assert.equal(bodyOnlyScan.detectedCount, 0);

  const plainProsePath = fixture('plain-prose', p('Đây là một đoạn văn bản thông thường không có trang bìa.') + p('Đoạn văn thứ hai mô tả bài toán.'));
  const plainProseScan = await WordFmtService.scanCover(plainProsePath);
  assert.equal(plainProseScan.hasCover, false, 'Unstructured plain prose must not trigger cover prompt');

  const stubOnlyPath = fixture('stub-only', p('TIỂU LUẬN MÔN HỌC') + p('MỞ ĐẦU') + p('Nội dung.'));
  const stubOnlyScan = await WordFmtService.scanCover(stubOnlyPath);
  assert.equal(stubOnlyScan.hasCover, false, 'Single-line title stub without author/topic/org must not prompt');

  // 6. Controller endpoint scanDocxCover: 200 valid, 400 missing, 400 corrupt + temp file cleanup
  const missingRes = mockRes();
  await WordFmtController.scanDocxCover({}, missingRes);
  assert.equal(missingRes.statusCode, 400);
  assert.equal(missingRes.body.result, false);

  const uploadCopy = path.join(temp, 'upload-valid.docx');
  fs.copyFileSync(tableCoverPath, uploadCopy);
  const okRes = mockRes();
  await WordFmtController.scanDocxCover({ file: { path: uploadCopy } }, okRes);
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.result, true);
  assert.equal(okRes.body.cover.hasCover, true);
  assert.equal(okRes.body.cover.fields.studentId, '24050126');
  assert.equal(fs.existsSync(uploadCopy), false, 'scanDocxCover must delete uploaded temp file after success');

  const corruptCopy = path.join(temp, 'upload-corrupt.docx');
  fs.writeFileSync(corruptCopy, 'not-a-valid-zip');
  const errRes = mockRes();
  await WordFmtController.scanDocxCover({ file: { path: corruptCopy } }, errRes);
  assert.equal(errRes.statusCode, 400);
  assert.equal(errRes.body.result, false);
  assert.equal(fs.existsSync(corruptCopy), false, 'scanDocxCover must delete uploaded temp file after error');

  console.log('✅ WordFmt cover scan: sample thesis, table cover, <w:br/> metadata, anti-false-positive, and controller cleanup passed 100%!');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
