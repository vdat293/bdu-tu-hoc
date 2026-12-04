import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const preview = {
    items: [
      { i: 3, kind: 'p', t: 'TÓM TẮT', role: 'body', region: 'front', suspect: 'Chữ in hoa, ngắn', suggest: 'major_title' },
      { i: 4, kind: 'p', t: 'Nội dung tóm tắt đề tài.', role: 'body', region: 'front' },
      { i: 9, kind: 'p', t: 'CHƯƠNG 1. TỔNG QUAN', role: 'chapter', region: 'body' }
    ],
    paragraphCount: 10,
    summary: { chapterCount: 1, headingCount: 0, suspectCount: 1, forcedCount: 0 }
  };
  return {
    preview,
    formatDocx: vi.fn().mockResolvedValue({ downloadUrl: '/api/wordfmt/download/test.docx' }),
    previewDocxStructure: vi.fn().mockResolvedValue(preview),
    scanDocxCover: vi.fn().mockResolvedValue({ hasCover: false, coverPageCount: 0, detectedCount: 0, fields: {} }),
    getFormattedDocxPreview: vi.fn().mockResolvedValue(null),
    toolRun: null
  };
});

vi.mock('../../frontend/src/api/tools.js', () => ({
  formatDocx: mocks.formatDocx,
  previewDocxStructure: mocks.previewDocxStructure,
  scanDocxCover: mocks.scanDocxCover,
  getFormattedDocxPreview: mocks.getFormattedDocxPreview,
  downloadWordFmt: vi.fn().mockResolvedValue(new Blob(['docx']))
}));
vi.mock('../../frontend/src/app/providers.jsx', () => ({
  useAuth: () => ({ token: 'test-token', user: { name: 'Sinh viên Test', mssv: 'TEST0001' } }),
  useToasts: () => ({ notify: vi.fn() })
}));
vi.mock('../../frontend/src/services/tool-runs.js', () => ({
  getToolRun: () => mocks.toolRun,
  startToolRun: (_name, task) => task(),
  subscribeToolRun: (_name, listener) => {
    listener(mocks.toolRun);
    return () => {};
  }
}));

import WordFmtPage, { buildCompletionCards } from '../../frontend/src/features/wordfmt/WordFmtPage.jsx';

afterEach(() => {
  cleanup();
  mocks.toolRun = null;
});

describe('WordFmtPage', () => {
  it('submits the API field names and a front-matter selection after the review step', async () => {
    mocks.formatDocx.mockClear();
    mocks.formatDocx.mockResolvedValue({ downloadUrl: '/api/wordfmt/download/test.docx' });
    mocks.previewDocxStructure.mockResolvedValue(mocks.preview);
    render(<WordFmtPage />);
    const file = new File(['DOCX fixture'], 'mau.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });

    fireEvent.change(document.querySelector('#docx-file-input'), {
      target: { files: [file] }
    });
    expect(screen.queryByText(/Khung thiết kế & bản xem trước tài liệu/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. A' } });
    expect(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i)).toHaveValue('');
    expect(screen.getByLabelText(/Mã Số Sinh Viên/i)).toHaveValue('');
    fireEvent.change(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i), { target: { value: 'Nguyễn Văn B' } });
    fireEvent.change(screen.getByLabelText(/Tiêu Đề Bìa/i), { target: { value: 'BÁO CÁO KIỂM THỬ' } });
    fireEvent.click(screen.getByLabelText(/Lời cảm ơn/i));

    const startBtn = screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i });
    expect(startBtn).toHaveAttribute('data-vfx', 'impact');
    fireEvent.click(startBtn);

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalled());
    const confirmBtn = await screen.findByRole('button', { name: /Xác nhận & Chuẩn hóa DOCX/i });
    expect(confirmBtn).toHaveAttribute('data-vfx', 'impact');
    expect(confirmBtn).not.toBeDisabled();
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(mocks.formatDocx).toHaveBeenCalledTimes(1));
    const [, formData] = mocks.formatDocx.mock.calls[0];
    expect(formData.get('documentTitle')).toBe('BÁO CÁO KIỂM THỬ');
    expect(formData.get('docTitle')).toBeNull();
    expect(formData.get('frontMatter')).toBe('cover,comments');
    expect(formData.get('onlyExistingCaptions')).toBe('true');
  });

  it('locks the required graduation front matter and restores coursework choices', () => {
    render(<WordFmtPage />);
    const comments = screen.getByLabelText(/Nhận xét giảng viên/i);
    fireEvent.click(comments);
    expect(comments).not.toBeChecked();

    fireEvent.change(screen.getByLabelText(/Loại tài liệu/i), { target: { value: 'do_an_tot_nghiep' } });
    expect(screen.getByLabelText(/Tiêu Đề Bìa/i)).toHaveValue('ĐỒ ÁN TỐT NGHIỆP');
    expect(screen.getByLabelText(/Tiêu Đề Bìa/i)).toHaveAttribute('readonly');
    expect(screen.getByLabelText(/Hai trang bìa/i)).toBeChecked();
    expect(screen.getByLabelText(/Hai trang bìa/i)).toBeDisabled();
    expect(screen.getByLabelText(/Hai trang nhận xét/i)).toBeChecked();
    expect(screen.getByLabelText(/Hai trang nhận xét/i)).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Loại tài liệu/i), { target: { value: 'tieu_luan' } });
    expect(screen.getByLabelText(/Tiêu Đề Bìa/i)).toHaveValue('TIỂU LUẬN MÔN HỌC');
    expect(screen.getByLabelText(/Nhận xét giảng viên/i)).not.toBeChecked();
    expect(screen.getByLabelText(/Nhận xét giảng viên/i)).not.toBeDisabled();
  });

  it('opens the review view on submit and sends manual role corrections and notes', async () => {
    mocks.formatDocx.mockClear();
    mocks.previewDocxStructure.mockClear();
    mocks.formatDocx.mockResolvedValue({ downloadUrl: '/api/wordfmt/download/test.docx' });
    mocks.previewDocxStructure.mockResolvedValue(mocks.preview);
    render(<WordFmtPage />);
    const file = new File(['DOCX fixture'], 'mau.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    expect(mocks.previewDocxStructure).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. A' } });
    fireEvent.change(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i), { target: { value: 'Nguyễn Văn B' } });
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i }));

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalledTimes(1));
    const summaryBlock = await screen.findByText('TÓM TẮT', { selector: '.wf-pv-text' });
    expect(screen.getByText(/Có thể là tiêu đề\?/i)).toBeInTheDocument();

    fireEvent.click(summaryBlock);
    fireEvent.click(screen.getByRole('button', { name: /Gợi ý: H1 · Tiêu đề lớn/i }));
    fireEvent.change(screen.getByLabelText(/Ghi chú phần muốn sửa/i), { target: { value: 'Kiểm tra lại đoạn tóm tắt' } });
    expect(screen.getByLabelText(/Danh sách chỉnh sửa/i)).toHaveTextContent('H1 · Tiêu đề lớn');

    fireEvent.click(screen.getByRole('button', { name: /Xác nhận & Chuẩn hóa DOCX/i }));

    await waitFor(() => expect(mocks.formatDocx).toHaveBeenCalledTimes(1));
    const [, formData] = mocks.formatDocx.mock.calls[0];
    expect(JSON.parse(formData.get('roleOverrides'))).toEqual({ 3: 'major_title' });
    expect(JSON.parse(formData.get('paragraphNotes'))).toEqual({ 3: 'Kiểm tra lại đoạn tóm tắt' });
  });

  it('keeps the success state visible without creating a broken download link', () => {
    mocks.toolRun = { status: 'success', result: { report: { pages: 3 } } };
    render(<WordFmtPage />);

    expect(screen.getByText(/Văn bản đã được chuẩn hóa 100%/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Tải Về File DOCX/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tải Về File DOCX/i })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/liên kết tải xuống chưa khả dụng/i);
  });

  it('does not expose backend error details in the error card', () => {
    mocks.toolRun = { status: 'error', error: new Error('SECRET backend stderr: stack trace') };
    render(<WordFmtPage />);

    expect(screen.getByRole('alert')).toHaveTextContent(/Không thể hoàn tất việc định dạng file/i);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/SECRET backend stderr/i);
  });

  it('shows only the focused BDU Impact VFX loading progress stage while a run is pending', () => {
    mocks.toolRun = { status: 'running', progress: 52, stageIndex: 2, stageCount: 7 };
    render(<WordFmtPage />);

    expect(document.querySelector('#form-wordfmt')).toBeNull();
    expect(document.querySelector('.wf-gdoc-workspace')).toBeNull();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '52');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '100');
    expect(screen.getByText(/Đang nhận diện bảng & hình/i)).toBeInTheDocument();
    expect(document.querySelector('.wf-vfx-stage')).toBeInTheDocument();
    expect(document.querySelectorAll('.wf-run-stages li')).toHaveLength(0);
    expect(document.querySelector('.wordfmt-progress-box')).toBeNull();
    expect(document.querySelector('.processing-stages')).toBeNull();
  });

  it('shows only the finished progress bar and a single Download ImpactButton on completion while keeping buildCompletionCards safe', () => {
    const safeReport = {
      structure: { chapterCount: 2, warnings: ['SECRET diagnostic payload'] },
      outputNormalization: {
        captionsRenumbered: 3,
        compliance: { a4Portrait: true, margins: true }
      },
      arbitraryBackendBlob: { trace: 'SECRET raw trace' }
    };
    const cards = buildCompletionCards({ report: safeReport }, { includeCover: true, onlyExistingCaptions: true });
    const cardText = cards.map((c) => `${c.title} ${c.description}`).join(' | ');
    expect(cardText).toContain('Đã nhận diện 2 chương');
    expect(cardText).toContain('Đã chuẩn hóa 3 chú thích Bảng/Hình');
    expect(cardText).toContain('Báo cáo đầu ra có 1 lưu ý');
    expect(cardText).not.toMatch(/SECRET diagnostic|SECRET raw trace|arbitraryBackendBlob/i);

    mocks.toolRun = {
      status: 'success',
      summaryChoices: { includeCover: true, onlyExistingCaptions: true },
      result: {
        downloadUrl: '/api/wordfmt/download/BDU_ChuanHoa.docx',
        report: safeReport
      }
    };
    render(<WordFmtPage />);

    expect(document.querySelector('#form-wordfmt')).toBeNull();
    expect(document.querySelector('.wf-gdoc-workspace')).toBeNull();
    expect(screen.queryByLabelText(/Tóm tắt kết quả/i)).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByText(/Văn bản đã được chuẩn hóa 100%/i)).toBeInTheDocument();
    const downloadBtn = screen.getByRole('button', { name: /Tải Về File DOCX Đã Chuẩn Hóa/i });
    expect(downloadBtn).toBeInTheDocument();
    expect(downloadBtn).toHaveAttribute('data-vfx', 'impact');
    expect(document.body.textContent).not.toMatch(/SECRET diagnostic|SECRET raw trace|arbitraryBackendBlob/i);
  });

  it('renders the AI skill prompt panel synced with form fields and copies to clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<WordFmtPage />);

    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. Nguyễn Hồ Hải' } });
    fireEvent.change(screen.getByLabelText(/Tên Đề Tài/i), { target: { value: 'Website quản lý học tập' } });
    fireEvent.click(screen.getByRole('button', { name: /Xem & tùy chọn/i }));

    const code = screen.getByLabelText(/Nội dung skill cho AI/i);
    expect(code).toHaveTextContent('ThS. Nguyễn Hồ Hải');
    expect(code).toHaveTextContent('ThS. NGUYỄN HỒ HẢI');
    expect(code).toHaveTextContent('Website quản lý học tập');
    expect(code).toHaveTextContent('20 dòng chấm ngang');
    expect(code).toHaveTextContent('NGHIÊM CẤM TUYỆT ĐỐI TỰ VẼ LOGO GIẢ');
    expect(code).toHaveTextContent('.agents/skills/bdu-academic-docx/assets/bdu-cover-logo.png');
    expect(code).toHaveTextContent('https://sv.bdu.io.vn/assets/images/logo-hao-quang-transparent.png');

    const logoDownload = screen.getByRole('link', { name: /Tải Logo chuẩn/i });
    expect(logoDownload).toHaveAttribute('href', '/assets/images/logo-hao-quang-transparent.png');

    fireEvent.click(screen.getByRole('tab', { name: /Agent Skill/i }));
    expect(code).toHaveTextContent('name: bdu-academic-docx');
    expect(code).toHaveTextContent('resolve_bdu_logo');

    fireEvent.click(screen.getByRole('button', { name: /Sao chép Prompt/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain('name: bdu-academic-docx');
  });

  it('switches prompt specification accurately when selecting graduation thesis', () => {
    render(<WordFmtPage />);
    fireEvent.change(screen.getByLabelText(/Loại tài liệu/i), { target: { value: 'do_an_tot_nghiep' } });
    fireEvent.click(screen.getByRole('button', { name: /Xem & tùy chọn/i }));

    const code = screen.getByLabelText(/Nội dung skill cho AI/i);
    expect(code).toHaveTextContent('2 trang bìa giống hệt nhau 100%: Bìa chính & Bìa phụ');
    expect(code).toHaveTextContent('NHẬN XÉT CỦA GIẢNG VIÊN HƯỚNG DẪN');
    expect(code).toHaveTextContent('NHẬN XÉT CỦA GIẢNG VIÊN PHẢN BIỆN');
    expect(code).toHaveTextContent('VIỆN TRÍ TUỆ NHÂN TẠO VÀ CHUYỂN ĐỔI SỐ');
    expect(code).toHaveTextContent('public/assets/images/logo-hao-quang-transparent.png');
    expect(code).toHaveTextContent('Giảng viên hướng dẫn:');
    expect(code).not.toHaveTextContent('Người hướng dẫn:');
    expect(code).toHaveTextContent('CHỈ BẮT ĐẦU HIỂN THỊ TỪ LỜI CẢM ƠN TRỞ ĐI');
  });

  it('auto-fills current month/year in cover preview and supports equation & signature roles', async () => {
    const richPreview = {
      items: [
        { i: 2, kind: 'p', t: 'SINH VIÊN THỰC HIỆN', role: 'signature', region: 'front' },
        { i: 5, kind: 'p', t: 'p = 1/(1 + exp(-z))', role: 'equation', region: 'body' }
      ],
      paragraphCount: 6,
      summary: { chapterCount: 1, headingCount: 0, equationCount: 1, suspectCount: 0, forcedCount: 0 }
    };
    mocks.previewDocxStructure.mockResolvedValueOnce(richPreview);
    render(<WordFmtPage />);
    const file = new File(['DOCX fixture'], 'toan.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. Nguyễn Hồ Hải' } });
    fireEvent.change(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i), { target: { value: 'Nguyễn Vũ Đạt' } });
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i }));

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalled());
    const coverPreview = await screen.findByLabelText(/Khung trang bìa dự kiến/i);
    const currentYear = String(new Date().getFullYear());
    expect(coverPreview).toHaveTextContent(new RegExp(`Thành phố Hồ Chí Minh, tháng \\d{1,2} năm ${currentYear}`));
    expect(document.querySelector('.wf-pv-signature')).toBeInTheDocument();
    expect(document.querySelector('.wf-pv-equation')).toBeInTheDocument();
  });

  it('reflects cover metadata live on the Studio A4 desk and accepts Google Docs margin suggestions', async () => {
    const renderedDocPreview = {
      items: [
        { i: 3, kind: 'p', t: 'TÓM TẮT', role: 'body', region: 'front', suspect: 'Chữ in hoa, ngắn', suggest: 'major_title' },
        { i: 5, kind: 'p', t: 'p = 1/(1 + exp(-z))', role: 'equation', region: 'body' }
      ],
      paragraphCount: 8,
      summary: { chapterCount: 1, headingCount: 1, equationCount: 1, suspectCount: 1, forcedCount: 0 },
      document: {
        pageCount: 2,
        pages: [
          {
            pageIndex: 0,
            pageNumber: 1,
            pageLabel: '',
            isCover: true,
            isDraftCover: true,
            borderStyle: 'twistedLines1',
            draftCover: {
              institution: 'TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG',
              institute: 'VIỆN TRÍ TUỆ NHÂN TẠO VÀ CHUYỂN ĐỔI SỐ',
              faculty: 'KHOA CÔNG NGHỆ THÔNG TIN, ROBOT VÀ TRÍ TUỆ NHÂN TẠO',
              docTitle: 'TIỂU LUẬN MÔN HỌC',
              topic: 'XÂY DỰNG HỆ THỐNG BDU',
              instructor: 'ThS. LÊ VĂN C',
              student: 'SINH VIÊN TEST',
              studentId: 'TEST0001',
              className: '2405SE01',
              coverDate: 'Thành phố Hồ Chí Minh, tháng 11 năm 2026'
            },
            blocks: []
          },
          {
            pageIndex: 1,
            pageNumber: 2,
            pageLabel: '1',
            isCover: false,
            header: { columns: [{ text: 'TIỂU LUẬN MÔN HỌC', align: 'left' }, { text: 'CHƯƠNG 1', align: 'right' }], hasBorder: true },
            footer: { columns: [{ text: 'GVHD: ThS. Lê Văn C', align: 'left' }, { text: '{PAGE}', hasPageField: true, align: 'center' }, { text: 'SVTH: Sinh viên Test', align: 'right' }], hasBorder: true },
            blocks: [
              { blockId: 'b1', sourceIndex: 3, kind: 'p', text: 'TÓM TẮT', role: 'body', suspect: 'Chữ in hoa, ngắn', suggest: 'major_title' },
              {
                blockId: 'b2',
                sourceIndex: 5,
                kind: 'equation',
                text: 'p = 1/(1 + exp(-z))',
                role: 'equation',
                mathAst: { type: 'frac', num: { type: 'tok', kind: 'mn', text: '1' }, den: { type: 'tok', kind: 'mi', text: 'z' } }
              },
              {
                blockId: 'b3',
                kind: 'table',
                bordered: true,
                rows: [
                  { isHeader: true, cells: [{ colspan: 1, rowspan: 1, blocks: [{ kind: 'p', text: 'Cột A' }] }] },
                  { isHeader: false, cells: [{ colspan: 1, rowspan: 1, blocks: [{ kind: 'p', text: 'Giá trị 1' }] }] }
                ]
              }
            ]
          }
        ],
        outline: [{ id: 'o1', title: 'CHƯƠNG 1', level: 1, pageIndex: 1, pageLabel: '1' }],
        locations: { 3: { blockId: 'b1', pageIndex: 1, pageNumber: 2, pageLabel: '1' } }
      }
    };
    mocks.previewDocxStructure.mockResolvedValueOnce(renderedDocPreview);

    render(<WordFmtPage />);

    // Step 1 shows ONLY the clean input form (no side A4 preview card yet)
    expect(screen.queryByLabelText(/Khung trang bìa dự kiến/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Điền tên & MSSV của tôi/i }));
    expect(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i)).toHaveValue('Sinh viên Test');
    expect(screen.getByLabelText(/Mã Số Sinh Viên/i)).toHaveValue('TEST0001');
    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. Lê Văn C' } });

    const file = new File(['DOCX fixture'], 'baocao.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i }));

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalled());
    // Cover, real table & typeset stacked fraction equation rendered in Step 2 Google Docs Workspace
    expect(await screen.findByLabelText(/Khung trang bìa dự kiến/i)).toHaveTextContent('ThS. LÊ VĂN C');
    expect(await screen.findByText('Giá trị 1')).toBeInTheDocument();
    expect(document.querySelector('.wf-a4-math .wf-math-frac')).toBeInTheDocument();

    // Accept Google Docs suggestion card in the right margin
    fireEvent.click(screen.getByRole('button', { name: /✓ Chấp nhận/i }));
    expect(screen.getByLabelText(/Danh sách chỉnh sửa/i)).toHaveTextContent('H1 · Tiêu đề lớn');
  });

  it('supports direct Word-like inline text editing, adding/deleting paragraphs, Undo/Redo, and sends paragraphMutations', async () => {
    mocks.formatDocx.mockClear();
    mocks.previewDocxStructure.mockClear();
    mocks.formatDocx.mockResolvedValue({ downloadUrl: '/api/wordfmt/download/test.docx' });
    mocks.previewDocxStructure.mockResolvedValue(mocks.preview);

    render(<WordFmtPage />);
    const file = new File(['DOCX fixture'], 'soan-thao.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'TS. Lê Hoàng Hiệp' } });
    fireEvent.change(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i), { target: { value: 'Nguyễn Vũ Đạt' } });
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i }));

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalledTimes(1));

    // 1. Click directly on body paragraph #4 inside the continuous Word flow and edit text
    const bodySpan = await screen.findByText('Nội dung tóm tắt đề tài.', { selector: '.wf-pv-text' });
    const flowRoot = bodySpan.closest('.wf-word-flow');
    expect(flowRoot).toBeInTheDocument();
    fireEvent.click(bodySpan);

    bodySpan.textContent = 'Nội dung tóm tắt đã chỉnh sửa trực tiếp.';
    fireEvent.input(flowRoot);

    // 2. Insert a new paragraph directly below via the toolbar "+ Đoạn" and type directly in the Word flow
    fireEvent.click(screen.getByRole('button', { name: /\+ Đoạn/i }));
    const insertedNode = document.querySelector('[data-wf-key="ins_1"] .wf-pv-text');
    expect(insertedNode).toBeInTheDocument();
    insertedNode.textContent = 'Đoạn văn mới thêm ngay trên trang A4.';
    fireEvent.input(insertedNode.closest('.wf-word-flow'));

    // 3. Delete paragraph #9 ("CHƯƠNG 1. TỔNG QUAN") then test Undo & Redo
    const ch1Span = screen.getByText('CHƯƠNG 1. TỔNG QUAN', { selector: '.wf-pv-text' });
    fireEvent.click(ch1Span);
    fireEvent.click(screen.getByRole('button', { name: /🗑 Xóa đoạn/i }));
    expect(screen.queryByText('CHƯƠNG 1. TỔNG QUAN', { selector: '.wf-pv-text' })).not.toBeInTheDocument();

    // Undo restores CHƯƠNG 1. TỔNG QUAN; Redo deletes it again
    fireEvent.click(screen.getByRole('button', { name: /↶ Hoàn tác/i }));
    expect(screen.getByText('CHƯƠNG 1. TỔNG QUAN', { selector: '.wf-pv-text' })).toBeInTheDocument();
    fireEvent.click(screen.getByTitle(/Làm lại thao tác/i));
    expect(screen.queryByText('CHƯƠNG 1. TỔNG QUAN', { selector: '.wf-pv-text' })).not.toBeInTheDocument();

    // 4. Confirm & verify FormData carries paragraphMutations
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận & Chuẩn hóa DOCX/i }));
    await waitFor(() => expect(mocks.formatDocx).toHaveBeenCalledTimes(1));

    const [, formData] = mocks.formatDocx.mock.calls[0];
    const mutations = JSON.parse(formData.get('paragraphMutations'));
    expect(mutations.edits['4']).toBe('Nội dung tóm tắt đã chỉnh sửa trực tiếp.');
    expect(mutations.deletes).toEqual(['9']);
    expect(mutations.inserts).toEqual([
      {
        id: 'ins_1',
        afterKey: '4',
        beforeKey: '',
        role: 'body',
        text: 'Đoạn văn mới thêm ngay trên trang A4.'
      }
    ]);
  });

  it('auto-scans an uploaded DOCX cover, asks confirmation with scanned summary, and fills form on accept while keeping missing defaults', async () => {
    mocks.previewDocxStructure.mockClear();
    mocks.scanDocxCover.mockResolvedValueOnce({
      hasCover: true,
      coverPageCount: 2,
      hasPageBorder: true,
      hasProposal: true,
      detectedCount: 10,
      fields: {
        documentType: 'do_an_tot_nghiep',
        documentTitle: 'ĐỒ ÁN TỐT NGHIỆP',
        institution: 'TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG',
        institute: 'VIỆN TRÍ TUỆ NHÂN TẠO VÀ CHUYỂN ĐỔI SỐ',
        faculty: '',
        topic: 'HỆ THỐNG PHÒNG HỌP THÔNG MINH',
        course: '',
        instructor: 'ThS. Dương Anh Tuấn',
        student: 'Nguyễn Quốc Duy Khang',
        studentId: '22050006',
        className: '',
        location: 'Thành phố Hồ Chí Minh',
        month: '12',
        year: '2026'
      }
    });

    render(<WordFmtPage />);
    const file = new File(['DOCX with cover'], 'DATN_NguyenQuocDuyKhang.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Phát hiện trang bìa có sẵn trong file');
    expect(dialog).toHaveTextContent('HỆ THỐNG PHÒNG HỌP THÔNG MINH');
    expect(dialog).toHaveTextContent('ThS. Dương Anh Tuấn');
    expect(dialog).toHaveTextContent('22050006');
    expect(mocks.previewDocxStructure).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Tự điền vào trang bìa/i }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Loại tài liệu/i)).toHaveValue('do_an_tot_nghiep');
    expect(screen.getByLabelText(/Tiêu Đề Bìa/i)).toHaveValue('ĐỒ ÁN TỐT NGHIỆP');
    expect(screen.getByLabelText(/Tên Đề Tài/i)).toHaveValue('HỆ THỐNG PHÒNG HỌP THÔNG MINH');
    expect(screen.getByLabelText(/Giảng Viên Hướng Dẫn \(GVHD\)/i)).toHaveValue('ThS. Dương Anh Tuấn');
    expect(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i)).toHaveValue('Nguyễn Quốc Duy Khang');
    expect(screen.getByLabelText(/Mã Số Sinh Viên/i)).toHaveValue('22050006');
    expect(screen.getByLabelText(/Lớp Sinh Hoạt/i)).toHaveValue('');
    // Default faculty stays intact because the scanned cover only specified institute
    expect(screen.getByLabelText(/^Khoa:/i)).toHaveValue('KHOA CÔNG NGHỆ THÔNG TIN, ROBOT VÀ TRÍ TUỆ NHÂN TẠO');
    expect(screen.getByLabelText(/Viện \(nếu có\):/i)).toHaveValue('VIỆN TRÍ TUỆ NHÂN TẠO VÀ CHUYỂN ĐỔI SỐ');
    expect(screen.getByLabelText(/Tháng trên bìa/i)).toHaveValue('12');
    expect(screen.getByLabelText(/Năm trên bìa/i)).toHaveValue('2026');
  });

  it('preserves user form inputs when declining cover auto-fill and keeps an inline re-apply action', async () => {
    mocks.scanDocxCover.mockResolvedValueOnce({
      hasCover: true,
      coverPageCount: 1,
      detectedCount: 4,
      fields: {
        documentType: 'tieu_luan',
        documentTitle: 'TIỂU LUẬN MÔN HỌC',
        topic: 'ĐỀ TÀI TỪ FILE',
        instructor: 'TS. B',
        student: 'Trần Văn C',
        studentId: '24059999',
        className: '24SE01',
        institution: '',
        institute: '',
        faculty: '',
        course: '',
        location: '',
        month: '',
        year: ''
      }
    });

    render(<WordFmtPage />);
    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. Tay Nhập' } });
    const file = new File(['DOCX'], 'baocao.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });

    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: /Để tôi tự nhập/i }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i)).toHaveValue('ThS. Tay Nhập');
    expect(screen.getByLabelText(/Tên Đề Tài/i)).toHaveValue('');

    // Re-open dialog from the inline chip if the user changes their mind
    fireEvent.click(screen.getByRole('button', { name: /Xem & điền từ bìa/i }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('ĐỀ TÀI TỪ FILE');
  });

  it('ignores stale scan results if the file is removed before scanning finishes', async () => {
    let resolveScan;
    mocks.scanDocxCover.mockImplementationOnce(() => new Promise((resolve) => {
      resolveScan = resolve;
    }));

    render(<WordFmtPage />);
    const file = new File(['DOCX'], 'slow.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    fireEvent.click(document.querySelector('#btn-remove-file'));

    resolveScan({
      hasCover: true,
      coverPageCount: 1,
      detectedCount: 2,
      fields: { topic: 'STALE TOPIC', instructor: 'STALE GVHD' }
    });

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText(/Tên Đề Tài/i)).toHaveValue('');
  });

  it('supports Google Docs paragraph-level font, size, bold/regular, alignment, line spacing and Undo/Redo', async () => {
    mocks.formatDocx.mockClear();
    mocks.previewDocxStructure.mockClear();
    mocks.formatDocx.mockResolvedValue({ downloadUrl: '/api/wordfmt/download/styled.docx' });
    mocks.previewDocxStructure.mockResolvedValue(mocks.preview);

    render(<WordFmtPage />);
    const file = new File(['DOCX'], 'gdocs-para.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. A' } });
    fireEvent.change(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i), { target: { value: 'Nguyễn Văn B' } });
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i }));

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalledTimes(1));

    // Focus paragraph #4 directly on the continuous Word canvas
    const bodySpan = await screen.findByText('Nội dung tóm tắt đề tài.', { selector: '.wf-pv-text' });
    fireEvent.click(bodySpan);

    // Apply whole-paragraph formatting via Google Docs toolbar
    fireEvent.change(screen.getByLabelText('Chọn font chữ'), { target: { value: 'Arial' } });
    fireEvent.change(screen.getByLabelText('Chọn cỡ chữ (pt)'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: /In đậm \(Ctrl\+B\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Căn giữa/i }));
    fireEvent.change(screen.getByLabelText('Giãn dòng'), { target: { value: '1.5' } });

    expect(screen.getByLabelText(/Danh sách chỉnh sửa/i)).toHaveTextContent('Đã tùy chỉnh định dạng');

    // Undo reverts lineSpacing=1.5; Redo restores it
    fireEvent.click(screen.getByRole('button', { name: /↶ Hoàn tác/i }));
    expect(screen.getByLabelText('Giãn dòng')).toHaveValue('1.2');
    fireEvent.click(screen.getByTitle(/Làm lại thao tác/i));
    expect(screen.getByLabelText('Giãn dòng')).toHaveValue('1.5');

    fireEvent.click(screen.getByRole('button', { name: /Xác nhận & Chuẩn hóa DOCX/i }));
    await waitFor(() => expect(mocks.formatDocx).toHaveBeenCalledTimes(1));

    const [, formData] = mocks.formatDocx.mock.calls[0];
    expect(JSON.parse(formData.get('paragraphStyles'))).toEqual({
      4: {
        fontFamily: 'Arial',
        fontSizePt: 15,
        bold: true,
        align: 'center',
        lineSpacing: 1.5
      }
    });
  });

  it('supports inline word/phrase selection formatting and sends richEdits in paragraphMutations', async () => {
    mocks.formatDocx.mockClear();
    mocks.previewDocxStructure.mockClear();
    mocks.formatDocx.mockResolvedValue({ downloadUrl: '/api/wordfmt/download/inline-rich.docx' });
    mocks.previewDocxStructure.mockResolvedValue(mocks.preview);

    render(<WordFmtPage />);
    const file = new File(['DOCX'], 'gdocs-inline.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. A' } });
    fireEvent.change(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i), { target: { value: 'Nguyễn Văn B' } });
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i }));

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalledTimes(1));

    const bodySpan = await screen.findByText('Nội dung tóm tắt đề tài.', { selector: '.wf-pv-text' });
    const flowRoot = bodySpan.closest('.wf-word-flow');
    fireEvent.click(bodySpan);

    // Highlight "tóm tắt" (offsets 9..16) inside paragraph #4's direct text node
    const textNode = bodySpan.firstChild;
    expect(textNode?.nodeValue).toBe('Nội dung tóm tắt đề tài.');
    const range = document.createRange();
    range.setStart(textNode, 9);
    range.setEnd(textNode, 16);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    fireEvent.mouseUp(flowRoot);

    expect(screen.getByText('Chọn: 7 ký tự')).toBeInTheDocument();

    // Apply Bold + Red color strictly to "tóm tắt"
    fireEvent.click(screen.getByRole('button', { name: /In đậm \(Ctrl\+B\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Màu chữ/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Đỏ nhấn/i }));

    fireEvent.click(screen.getByRole('button', { name: /Xác nhận & Chuẩn hóa DOCX/i }));
    await waitFor(() => expect(mocks.formatDocx).toHaveBeenCalledTimes(1));

    const [, formData] = mocks.formatDocx.mock.calls[0];
    const mutations = JSON.parse(formData.get('paragraphMutations'));
    expect(mutations.richEdits['4']).toEqual([
      { text: 'Nội dung ' },
      { text: 'tóm tắt', bold: true, color: 'DC2626' },
      { text: ' đề tài.' }
    ]);
  });

  it('supports Global Typography drawer, Apply to Role Group, Reset to BDU 100%, and Quick Cover drawer', async () => {
    mocks.formatDocx.mockClear();
    mocks.previewDocxStructure.mockClear();
    mocks.formatDocx.mockResolvedValue({ downloadUrl: '/api/wordfmt/download/global.docx' });
    mocks.previewDocxStructure.mockResolvedValue(mocks.preview);

    render(<WordFmtPage />);
    const file = new File(['DOCX'], 'gdocs-global.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. A' } });
    fireEvent.change(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i), { target: { value: 'Nguyễn Văn B' } });
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i }));

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalledTimes(1));

    // Open Global Styles Drawer, change default font & Heading 1 size, test Reset, then set final Calibri + H1=16pt
    fireEvent.click(screen.getByRole('button', { name: /Kiểu toàn cục/i }));
    fireEvent.change(screen.getByLabelText(/Font chung toàn tài liệu/i), { target: { value: 'Arial' } });
    fireEvent.click(screen.getByRole('button', { name: /Khôi phục chuẩn BDU 100%/i }));
    expect(screen.getByLabelText(/Font chung toàn tài liệu/i)).toHaveValue('');

    fireEvent.change(screen.getByLabelText(/Font chung toàn tài liệu/i), { target: { value: 'Calibri' } });
    fireEvent.change(screen.getByLabelText(/Cỡ chữ cho Heading 1/i), { target: { value: '16' } });

    // Open Quick Cover Drawer and edit topic right inside Workspace
    fireEvent.click(screen.getByRole('button', { name: /Sửa bìa nhanh/i }));
    fireEvent.change(screen.getByLabelText('Tên đề tài'), { target: { value: 'ĐỀ TÀI CẬP NHẬT TRONG STUDIO' } });

    fireEvent.click(screen.getByRole('button', { name: /Xác nhận & Chuẩn hóa DOCX/i }));
    await waitFor(() => expect(mocks.formatDocx).toHaveBeenCalledTimes(1));

    const [, formData] = mocks.formatDocx.mock.calls[0];
    expect(formData.get('topic')).toBe('ĐỀ TÀI CẬP NHẬT TRONG STUDIO');
    expect(JSON.parse(formData.get('typographyOverrides'))).toEqual({
      defaultFont: 'Calibri',
      heading1: { fontSizePt: 16 }
    });
  });

  it('supports cross-paragraph selection formatting like Microsoft Word across multiple paragraphs at once', async () => {
    mocks.formatDocx.mockClear();
    mocks.previewDocxStructure.mockClear();
    mocks.formatDocx.mockResolvedValue({ downloadUrl: '/api/wordfmt/download/multi-para.docx' });
    mocks.previewDocxStructure.mockResolvedValue(mocks.preview);

    render(<WordFmtPage />);
    const file = new File(['DOCX'], 'word-multi.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. A' } });
    fireEvent.change(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i), { target: { value: 'Nguyễn Văn B' } });
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i }));

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalledTimes(1));

    const p3Span = await screen.findByText('TÓM TẮT', { selector: '.wf-pv-text' });
    const p4Span = await screen.findByText('Nội dung tóm tắt đề tài.', { selector: '.wf-pv-text' });
    const flowRoot = p3Span.closest('.wf-word-flow');
    expect(flowRoot).toBe(p4Span.closest('.wf-word-flow'));

    // Drag-select across paragraph #3 ("TẮT") into paragraph #4 ("Nội dung")
    const range = document.createRange();
    range.setStart(p3Span.firstChild, 4);
    range.setEnd(p4Span.firstChild, 8);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    fireEvent.mouseUp(flowRoot);

    expect(screen.getByText(/Chọn: 2 đoạn \(11 ký tự\)/i)).toBeInTheDocument();

    // Apply Bold + Arial + Center across BOTH paragraphs simultaneously
    fireEvent.click(screen.getByRole('button', { name: /In đậm \(Ctrl\+B\)/i }));
    fireEvent.change(screen.getByLabelText('Chọn font chữ'), { target: { value: 'Arial' } });
    fireEvent.click(screen.getByRole('button', { name: /Căn giữa/i }));

    fireEvent.click(screen.getByRole('button', { name: /Xác nhận & Chuẩn hóa DOCX/i }));
    await waitFor(() => expect(mocks.formatDocx).toHaveBeenCalledTimes(1));

    const [, formData] = mocks.formatDocx.mock.calls[0];
    const mutations = JSON.parse(formData.get('paragraphMutations'));
    expect(mutations.richEdits['3']).toEqual([
      { text: 'TÓM ' },
      { text: 'TẮT', bold: true, fontFamily: 'Arial' }
    ]);
    expect(mutations.richEdits['4']).toEqual([
      { text: 'Nội dung', bold: true, fontFamily: 'Arial' },
      { text: ' tóm tắt đề tài.' }
    ]);
    expect(JSON.parse(formData.get('paragraphStyles'))).toEqual({
      3: { align: 'center' },
      4: { align: 'center' }
    });
  });

  it('allows direct on-page Cover editing (text + font/size/color/italic) right on the A4 cover sheet', async () => {
    mocks.formatDocx.mockClear();
    mocks.previewDocxStructure.mockClear();
    mocks.formatDocx.mockResolvedValue({ downloadUrl: '/api/wordfmt/download/cover-edit.docx' });
    mocks.previewDocxStructure.mockResolvedValue(mocks.preview);

    render(<WordFmtPage />);
    const file = new File(['DOCX'], 'cover-direct.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    fireEvent.change(document.querySelector('#docx-file-input'), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText(/Giảng Viên Hướng Dẫn/i), { target: { value: 'ThS. A' } });
    fireEvent.change(screen.getByLabelText(/Tên Sinh Viên \/ Nhóm/i), { target: { value: 'Nguyễn Văn B' } });
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu chuẩn hóa văn bản/i }));

    await waitFor(() => expect(mocks.previewDocxStructure).toHaveBeenCalledTimes(1));

    // Click directly onto the cover Topic slot right on the A4 Cover Page
    const coverTopicEl = await screen.findByLabelText('Trang bìa · Tên đề tài');
    fireEvent.click(coverTopicEl);
    expect(screen.getByText('Trang bìa · Tên đề tài')).toBeInTheDocument();

    // Edit cover topic text directly on the A4 page
    coverTopicEl.textContent = 'ĐỀ TÀI SỬA TRỰC TIẾP TRÊN TRANG BÌA';
    fireEvent.input(coverTopicEl);

    // Style the cover topic directly via the Word toolbar (Font Cambria, Size 22, Italic, Blue BDU)
    fireEvent.change(screen.getByLabelText('Chọn font chữ'), { target: { value: 'Cambria' } });
    fireEvent.change(screen.getByLabelText('Chọn cỡ chữ (pt)'), { target: { value: '22' } });
    fireEvent.click(screen.getByRole('button', { name: /In nghiêng \(Ctrl\+I\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Màu chữ/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Xanh BDU/i }));

    fireEvent.click(screen.getByRole('button', { name: /Xác nhận & Chuẩn hóa DOCX/i }));
    await waitFor(() => expect(mocks.formatDocx).toHaveBeenCalledTimes(1));

    const [, formData] = mocks.formatDocx.mock.calls[0];
    expect(formData.get('topic')).toBe('ĐỀ TÀI SỬA TRỰC TIẾP TRÊN TRANG BÌA');
    expect(JSON.parse(formData.get('typographyOverrides'))).toEqual({
      cover: {
        slots: {
          topic: {
            fontFamily: 'Cambria',
            fontSizePt: 22,
            italic: true,
            color: '1D4ED8'
          }
        }
      }
    });
  });
});
