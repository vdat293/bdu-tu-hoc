import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { load } from 'cheerio';
import { analyzeDocxStructure, formatStructuredDocx } from '../backend/src/utils/docx-structure.js';
import { WordFmtService } from '../backend/src/services/wordfmt.service.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wordfmt-structure-test-'));
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const p=(text,style='',extra='')=>`<w:p><w:pPr>${style?`<w:pStyle w:val="${style}"/>`:''}${extra}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const wideTable=text=>`<w:tbl><w:tblPr><w:tblW w:w="10160" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="10160"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="10160" w:type="dxa"/></w:tcPr>${p(text)}</w:tc></w:tr></w:tbl>`;
const index=(lines, code=' TOC \\o "1-4" ')=>`<w:sdt><w:sdtContent><w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>${code}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r></w:p>${lines}<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:sdtContent></w:sdt>`;
const sourceStyles=`<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr></w:style><w:style w:type="paragraph" w:styleId="CustomHeading2"><w:basedOn w:val="Heading2"/></w:style></w:styles>`;
function fixture(name, body, numbering='') {
  const zip=new AdmZip();
  zip.addFile('word/document.xml',Buffer.from(`<w:document xmlns:w="${W}"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:left="1701" w:right="1134" w:bottom="1134"/></w:sectPr></w:body></w:document>`));
  zip.addFile('word/styles.xml',Buffer.from(sourceStyles));
  zip.addFile('word/numbering.xml',Buffer.from(numbering||`<w:numbering xmlns:w="${W}"/>`));
  zip.addFile('word/_rels/document.xml.rels',Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'));
  zip.addFile('[Content_Types].xml',Buffer.from('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'));
  zip.addFile('customXml/item1.xml',Buffer.from('<metadata>preserve me</metadata>'));
  const file=path.join(temp,name+'.docx');zip.writeZip(file);return file;
}
const profile=JSON.parse(fs.readFileSync(new URL('../backend/profiles/tieu_luan.json',import.meta.url),'utf8'));
const options={profile,instructor:'GVHD',student:'Sinh viên',frontMatter:''};
try {
  const numbering=`<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="CHƯƠNG %1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"/></w:lvlOverride></w:num></w:numbering>`;
  const proposal=p('ĐỀ CƯƠNG ĐỒ ÁN TỐT NGHIỆP')+p('1. Mục tiêu — giữ nguyên','Normal','<w:ind w:left="350"/>')+p('Chương 1. Dự kiến')+wideTable('Tháng 1 – tháng 2');
  const source=fixture('automatic',p('ĐỒ ÁN TỐT NGHIỆP')+proposal+p('MỤC LỤC')+index(p('CHƯƠNG 99. Tên trong mục lục123')+p('99.1. Đề mục giả123'))+p('MỞ ĐẦU')+p('Báo cáo được trình bày trong 2 chương:')+p('Chương 4. Phân tích: trình bày các yêu cầu.')+p('Chương 5. Kết quả: trình bày kết quả.')+p('Phân tích','Heading1')+p('Mục đầu','CustomHeading2')+p('')+p('Mục tiếp theo','CustomHeading2')+p('','Heading1')+p('Kết quả','Heading1')+p('Mục đầu chương sau','CustomHeading2'),numbering);
  const a=analyzeDocxStructure(source);
  assert.deepEqual(a.chapters.map(r=>r.number),['4','5']);
  assert.deepEqual(a.records.filter(r=>r.role==='heading').map(r=>r.number),['4.1','4.2','5.1']);
  assert.equal(a.summary.chapterSummariesPreserved,2);
  assert.equal(a.records.find(r=>r.text==='Chương 1. Dự kiến').role,'proposal');
  assert.equal(a.records.find(r=>r.text.includes('Tên trong mục lục')).role,'index');
  const out=path.join(temp,'automatic-out.docx');
  formatStructuredDocx(source,out,options,a);
  const output=new AdmZip(out), sourceZip=new AdmZip(source);
  assert.equal(output.readAsText('word/numbering.xml'),numbering,'numbering definitions must survive');
  assert.equal(output.readAsText('customXml/item1.xml'),sourceZip.readAsText('customXml/item1.xml'));
  const after=analyzeDocxStructure(out);
  assert.deepEqual(after.chapters.map(r=>r.number),['4','5']);
  assert.equal(after.summary.chapterSummariesPreserved,2);
  const preserved=after.records.find(r=>r.text==='1. Mục tiêu — giữ nguyên');
  assert.equal(preserved.role,'proposal');
  assert.equal(after.$(preserved.element).find('w\\:ind').attr('w:left'),'350');
  assert.ok(after.records.some(r=>r.region==='proposal' && r.text==='Tháng 1 – tháng 2'),'proposal table punctuation is preserved');
  assert.equal(after.$('w\\:tblW').first().attr('w:w'),'10160','proposal table geometry is preserved');
  const $styles=load(output.readAsText('word/styles.xml'),{xml:true});
  assert.equal($styles('w\\:style[w\\:styleId="Normal"] w\\:sz').attr('w:val'),'24','source Normal must not change proposal');
  const automaticXml = output.readAsText('word/document.xml');
  assert.doesNotMatch(automaticXml, /DANH MỤC HÌNH ẢNH|DANH MỤC BẢNG/,'missing front-matter indexes must not be created');
  const existingFigureIndex=fixture(
    'existing-figure-index',
    p('DANH MỤC HÌNH ẢNH')
      +index(p('Hình 1: Sơ đồ nguồn1'),' TOC \\h \\z \\t "HÌNH,1" ')
      +p('CHƯƠNG 1: Nội dung')
  );
  const existingFigureOut=path.join(temp,'existing-figure-index-out.docx');
  formatStructuredDocx(existingFigureIndex,existingFigureOut,options);
  const existingFigureXml=new AdmZip(existingFigureOut).readAsText('word/document.xml');
  assert.match(existingFigureXml,/TOC \\c &quot;Hinh&quot; \\h/,'an existing figure index is rebuilt with the tool field');
  assert.equal((existingFigureXml.match(/DANH MỤC HÌNH ẢNH/g)||[]).length,1,'existing figure-index title is not duplicated');
  assert.doesNotMatch(existingFigureXml,/DANH MỤC BẢNG/,'a missing table index is not added beside an existing figure index');
  const existingStaticIndexes=fixture(
    'existing-static-indexes',
    p('MỤC LỤC')+p('Mục lục cũ phải được thay')
      +p('DANH MỤC HÌNH ẢNH')+p('Danh mục hình cũ phải được thay')
      +p('DANH MỤC BẢNG')+p('Danh mục bảng cũ phải được thay')
      +p('CHƯƠNG 1: Nội dung')
  );
  const existingStaticOut=path.join(temp,'existing-static-indexes-out.docx');
  formatStructuredDocx(existingStaticIndexes,existingStaticOut,options);
  const existingStaticXml=new AdmZip(existingStaticOut).readAsText('word/document.xml');
  assert.doesNotMatch(existingStaticXml,/Mục lục cũ|Danh mục hình cũ|Danh mục bảng cũ/,'stale static index content is removed');
  assert.match(existingStaticXml,/TOC \\t &quot;WFIntroTitle,1/,'existing TOC is rebuilt with the tool field');
  assert.match(existingStaticXml,/TOC \\c &quot;Hinh&quot; \\h/,'existing figure list is rebuilt with the tool field');
  assert.match(existingStaticXml,/TOC \\c &quot;Bang&quot; \\h/,'existing table list is rebuilt with the tool field');
  const alternateIndexNames=fixture(
    'alternate-index-names',
    p('MỤC LỤC HÌNH')+p('Nội dung hình cũ')
      +p('MỤC LỤC BẢNG BIỂU')+p('Nội dung bảng cũ')
      +p('CHƯƠNG 1: Nội dung')
  );
  const alternateIndexOut=path.join(temp,'alternate-index-names-out.docx');
  formatStructuredDocx(alternateIndexNames,alternateIndexOut,options);
  const alternateIndexXml=new AdmZip(alternateIndexOut).readAsText('word/document.xml');
  assert.match(alternateIndexXml,/TOC \\c &quot;Hinh&quot; \\h/,'Mục lục hình is recognized as an existing figure index');
  assert.match(alternateIndexXml,/TOC \\c &quot;Bang&quot; \\h/,'Mục lục bảng is recognized as an existing table index');
  assert.doesNotMatch(alternateIndexXml,/Nội dung hình cũ|Nội dung bảng cũ/,'alternate stale index content is removed');

  const autoFigureTableFixture = fixture(
    'auto-figure-table',
    p('TIỂU LUẬN')
      + p('MỤC LỤC')
      + index(p('CHƯƠNG 1. Mở đầu1'))
      + p('CHƯƠNG 1. MỞ ĐẦU', 'Heading1')
      + p('Bảng 1-1: Bảng kiểm thử định dạng')
      + p('Hình 1-1: Hình kiểm thử định dạng'),
    numbering
  );
  const autoFigureTableOut = path.join(temp, 'auto-figure-table-out.docx');
  formatStructuredDocx(autoFigureTableFixture, autoFigureTableOut, options);
  const autoXml = new AdmZip(autoFigureTableOut).readAsText('word/document.xml');
  assert.match(autoXml, /DANH MỤC HÌNH ẢNH/, 'auto-generates DANH MỤC HÌNH ẢNH when figure captions exist');
  assert.match(autoXml, /DANH MỤC BẢNG/, 'auto-generates DANH MỤC BẢNG when table captions exist');
  assert.match(autoXml, /TOC \\c &quot;Hinh&quot; \\h/);
  assert.match(autoXml, /TOC \\c &quot;Bang&quot; \\h/);
  const tocPos = autoXml.indexOf('MỤC LỤC');
  const figPos = autoXml.indexOf('DANH MỤC HÌNH ẢNH');
  const tblPos = autoXml.indexOf('DANH MỤC BẢNG');
  const chPos = autoXml.indexOf('CHƯƠNG 1. MỞ ĐẦU');
  assert.ok(tocPos < figPos && figPos < tblPos && tblPos < chPos, 'front matter order: TOC < figures < tables < chapter');

  const checked=await WordFmtService.checkDocx(source);
  assert.equal(checked.structure.chapterCount,2);
  assert.doesNotMatch(checked.output,/99\.1/);

  const manual=fixture('parts',p('MỤC LỤC')+index(p('CHƯƠNG 77. Cache7'))+p('LỜI CẢM ƠN')+p('Cảm ơn.')+p('PHẦN MỞ ĐẦU')+p('1. Lý do chọn đề tài','Heading2','<w:numPr><w:numId w:val="0"/></w:numPr>')+p('Nội dung.')+p('PHẦN NỘI DUNG')+p('CHƯƠNG 1: Phân tích')+p('1.1. Yêu cầu')+p('1.1.1. Tiểu mục dài có ký hiệu A &amp; B')+p('1.1.1.1. Chi tiết')+p('Nội dung thân bài.')+p('CHƯƠNG 2: Kết quả')+p('2.1. Thử nghiệm')+p('TÀI LIỆU THAM KHẢO'));
  const manualZip=new AdmZip(manual);
  manualZip.updateFile('word/document.xml',Buffer.from(manualZip.readAsText('word/document.xml').replace('<w:sdt>',p('')+'<w:sdt>').replace('<w:sdtContent>','<w:sdtContent>'+p(''))));
  manualZip.writeZip(manual);
  const result=await WordFmtService.formatDocx({inputPath:manual,instructor:'GVHD',student:'SV',frontMatter:'comments'});
  assert.equal(result.report.structure.chapterCount,2);
  assert.equal(result.report.outputNormalization.frontMatterReordered,true);
  const z=new AdmZip(result.outputPath), $=load(z.readAsText('word/document.xml'),{xml:true});
  const comments=$('w\\:p').filter((_,e)=>$(e).find('w\\:t').text()==='NHẬN XÉT CỦA GIẢNG VIÊN');
  assert.equal(comments.length,1,'requested lecturer comments page is restored');
  const commentSectionNodes=comments.nextUntil('w\\:p:has(w\\:sectPr)');
  assert.equal(commentSectionNodes.find('w\\:tab[w\\:leader="dot"]').length,20,'comment writing lines survive boundary cleanup');
  const commentSigTable=commentSectionNodes.filter('w\\:tbl').first();
  assert.equal(commentSigTable.length,1,'comment page includes right-aligned signature table');
  assert.equal(commentSigTable.find('w\\:tblPr w\\:jc').attr('w:val'),'right');
  assert.equal(commentSigTable.find('w\\:tblBorders w\\:top').attr('w:val'),'nil');
  assert.ok(commentSigTable.text().includes('GIẢNG VIÊN HƯỚNG DẪN'));
  assert.ok(commentSigTable.text().includes('(Ký và ghi rõ họ tên)'));
  const tocControl=$('w\\:sdtContent').filter((_,e)=>$(e).find('w\\:instrText').text().includes('TOC')).first();
  assert.ok(tocControl.children().first().find('w\\:instrText').text().includes('TOC'),'no blank row at the start of the TOC control');
  assert.equal(tocControl.parent().prev().find('w\\:t').text(),'MỤC LỤC','no source spacer between title and TOC');
  const headings=$('w\\:p').filter((_,e)=>$(e).find('w\\:pStyle').attr('w:val')==='WFHeading3');
  const indent=headings.first().find('w\\:ind');
  assert.equal(Number(indent.attr('w:left'))-Number(indent.attr('w:hanging')),720);
  assert.equal($('w\\:pgNumType[w\\:start="1"][w\\:fmt="decimal"]').length,1,'restart only at real Chapter 1');
  const headers=z.getEntries().filter(e=>/wfStructureHeader/.test(e.entryName)).map(e=>e.getData().toString());
  const footers=z.getEntries().filter(e=>/wfStructureFooter/.test(e.entryName)).map(e=>e.getData().toString());
  assert.ok(headers.some(t=>t.includes('CHƯƠNG 1')));
  assert.ok(headers.some(t=>t.includes('CHƯƠNG 2')));
  for (const part of [...headers, ...footers]) {
    assert.ok(part.includes('w:ascii="Times New Roman"'), 'header/footer dùng Times New Roman');
    assert.ok(part.includes('w:eastAsia="Times New Roman"'), 'header/footer áp dụng font cho tiếng Việt');
    assert.match(part, /<w:sz w:val="26"\/><w:szCs w:val="26"\/>/, 'header/footer là 13 pt');
  }
  const again=path.join(temp,'again.docx');
  formatStructuredDocx(result.outputPath,again,options);
  const second=new AdmZip(again), $$=load(second.readAsText('word/document.xml'),{xml:true});
  assert.equal($$('w\\:sectPr').length,$('w\\:sectPr').length,'no section duplication on second run');
  assert.equal($$('w\\:instrText').filter((_,e)=>$$(e).text().includes('TOC')).length,1,'không tự tạo danh mục khi chạy lại');
  assert.deepEqual(analyzeDocxStructure(again).chapters.map(r=>r.number),['1','2']);
  const binding=path.join(temp,'binding.docx');
  const bound=formatStructuredDocx(manual,binding,{...options,frontMatter:'cover',documentMode:'binding_package',topic:'Đề tài thử nghiệm'});
  assert.equal(bound.report.outputNormalization.bindingPagesInserted,1);
  assert.equal(analyzeDocxStructure(binding).chapters.length,2);
  const bzip=new AdmZip(binding), b$=load(bzip.readAsText('word/document.xml'),{xml:true});
  assert.equal(b$('w\\:p').filter((_,e)=>b$(e).find('w\\:t').text()==='Đề tài thử nghiệm').length,2);
  const bSections=b$('w\\:sectPr').toArray();
  assert.equal(b$(bSections[0]).find('w\\:pgBorders w\\:top').attr('w:val'),'twistedLines1','Cover 1 has twistedLines1 border');
  assert.equal(b$(bSections[1]).find('w\\:pgBorders w\\:top').attr('w:val'),'twistedLines1','Cover 2 immediately follows Cover 1 with twistedLines1 border');
  const wide=fixture('wide-table',p('MỞ ĐẦU')+p('CHƯƠNG 1: Bảng')+p('Bảng 1.1 trình bày các kết quả.')+p('Bảng 1.1. Kết quả')+wideTable('Nội dung bảng giữ nguyên'));
  const wa=analyzeDocxStructure(wide);
  assert.equal(wa.records.filter(r=>r.role==='table_caption').length,1,'prose references are not captions');
  const fitted=path.join(temp,'wide-table-out.docx');
  const fitResult=formatStructuredDocx(wide,fitted,options);
  assert.equal(fitResult.report.outputNormalization.tablesResized,1);
  const f$=load(new AdmZip(fitted).readAsText('word/document.xml'),{xml:true});
  assert.ok(Number(f$('w\\:tblW').first().attr('w:w'))<=9071);
  assert.ok(f$('w\\:tbl').first().find('w\\:rPr w\\:sz').toArray().every(e=>f$(e).attr('w:val')==='26'),'data-table text is 13 pt');
  assert.ok(f$('w\\:t').toArray().some(e=>f$(e).text()==='Nội dung bảng giữ nguyên'));
  assert.ok(f$('w\\:p').toArray().some(e=>f$(e).find('w\\:t').text()==='Bảng 1-1: Kết quả'));
  assert.ok(f$('w\\:p').toArray().some(e=>f$(e).find('w\\:t').text()==='Bảng 1-1 trình bày các kết quả.'),'prose reference follows caption');
  assert.equal(f$('w\\:tblBorders w\\:top').attr('w:val'),'single');
  assert.equal(f$('w\\:tblCellMar w\\:left').attr('w:w'),'120');
  assert.equal($('a\\:prstGeom[prst="foldedCorner"]').length,1,'thanks frame restored');
  assert.equal($$('a\\:prstGeom[prst="foldedCorner"]').length,1,'existing frame survives without duplication');
  assert.equal($$('wp\\:anchor').first().find('wp\\:wrapNone').length,1,'decoration must not push the thanks text away');
  const label=p('Bảng 17. Dữ liệu');
  const mergedTable='<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>'+p('Tiêu đề gộp')+'</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>'+p('A')+'</w:tc><w:tc>'+p('B')+'</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr>'+p('')+'</w:tc><w:tc>'+p('C')+'</w:tc></w:tr></w:tbl>';
  const msource=fixture('merged',p('PHẦN MỞ ĐẦU')+p('CHƯƠNG 2: Thử nghiệm')+mergedTable+label+p('CHƯƠNG 3: Thử nghiệm tiếp')+p('Bảng 18. Tiếp theo')+wideTable('Không đổi nội dung'));
  const mout=path.join(temp,'merged-out.docx');formatStructuredDocx(msource,mout,options);
  const m$=load(new AdmZip(mout).readAsText('word/document.xml'),{xml:true});
  assert.equal(m$('w\\:gridSpan').attr('w:val'),'2');assert.equal(m$('w\\:vMerge').length,2);
  assert.equal(m$('w\\:tbl').first().children('w\\:tr').length,3);
  assert.equal(m$('w\\:tbl').first().prev().find('w\\:t').text(),'Bảng 2-1: Dữ liệu','table caption moves above the table');
  assert.equal(m$('w\\:tbl').last().prev().find('w\\:t').text(),'Bảng 3-1: Tiếp theo','ordinal resets by chapter');
  assert.equal(m$('w\\:tbl').first().find('w\\:tblHeader').length,1);
  assert.equal(m$('w\\:tbl').find('w\\:shd').filter((_,e)=>!['auto','FFFFFF'].includes(m$(e).attr('w:fill'))).length,0,'table headers have no colored fill');
  assert.equal(m$('w\\:tbl').first().find('w\\:tblW').attr('w:w'),'9071','auto-width tables also repaired');
  assert.equal(m$('w\\:tblBorders w\\:top').first().attr('w:sz'),'4','table border is 0.5 pt');
  assert.equal(m$('w\\:tblStyle').first().attr('w:val'),'TableGrid','table style is TableGrid');
  assert.equal(m$('w\\:tcBorders').length,0,'cells must not contain tcBorders');
  assert.equal(m$('w\\:tcMar').length,0,'cells must not contain tcMar');
  const appendixTable = wideTable('Dữ liệu phụ lục — giữ nguyên 100%');
  const appendixSource = fixture(
    'appendix-before-references',
    p('MỞ ĐẦU')
      + p('CHƯƠNG 1: Tổng quan')
      + p('Nội dung chương 1')
      + p('KẾT LUẬN')
      + p('Nội dung kết luận')
      + p('PHỤ LỤC')
      + p('A. Nguồn mã và hồ sơ dự án')
      + p('GitHub repository: https://github.com/vdat293/web-du-lich')
      + p('Bảng PL-1. Danh mục bổ sung để nghiệm thu')
      + appendixTable
      + p('TÀI LIỆU THAM KHẢO')
      + p('[1] Tài liệu tham khảo số một')
  );
  const appAnalysis = analyzeDocxStructure(appendixSource);
  assert.equal(appAnalysis.hasAppendix, true);
  assert.equal(appAnalysis.summary.hasAppendix, true);
  assert.equal(appAnalysis.records.find(r => r.text === 'PHỤ LỤC')?.role, 'major_title');
  assert.equal(appAnalysis.records.find(r => r.text === 'PHỤ LỤC')?.region, 'appendix');
  assert.equal(appAnalysis.records.find(r => r.text === 'A. Nguồn mã và hồ sơ dự án')?.role, 'appendix');
  assert.equal(appAnalysis.records.find(r => r.text === 'A. Nguồn mã và hồ sơ dự án')?.region, 'appendix');

  const appOut = path.join(temp, 'appendix-out.docx');
  const appResult = formatStructuredDocx(appendixSource, appOut, options);
  assert.equal(appResult.report.structure.hasAppendix, true);
  assert.equal(appResult.report.structure.appendixPreserved, true);
  assert.equal(appResult.report.outputNormalization.compliance.appendixPreserved, true);
  assert.equal(appResult.report.outputNormalization.compliance.appendixTablesPreserved, true);

  const appZip = new AdmZip(appOut);
  const appDocXml = appZip.readAsText('word/document.xml');
  const app$ = load(appDocXml, { xml: true });
  assert.doesNotMatch(appDocXml, /Bảng 1-\s*.*\[Nhập tên bảng\]/, 'Must not inject chapter caption into appendix');
  assert.doesNotMatch(appDocXml, /\[Nhập tên bảng\]/, 'Must not add any placeholder caption to appendix');
  assert.ok(appDocXml.includes('Dữ liệu phụ lục — giữ nguyên 100%'), 'Appendix table content preserved');
  assert.ok(appDocXml.includes('Bảng PL-1. Danh mục bổ sung để nghiệm thu'), 'Appendix custom caption preserved');
  assert.ok(appDocXml.indexOf('PHỤ LỤC') < appDocXml.indexOf('TÀI LIỆU THAM KHẢO'), 'Appendix must remain before references');

  fs.unlinkSync(result.outputPath);
  console.log('✅ Structured DOCX: TOC protection, proposal, appendix preservation, chapter summaries, numbering overrides/inheritance, parts, indentation, headers, pagination and second run.');
} finally {
  for(const name of fs.readdirSync(temp))fs.unlinkSync(path.join(temp,name));
  fs.rmdirSync(temp);
}
