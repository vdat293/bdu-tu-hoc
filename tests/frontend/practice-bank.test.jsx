import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getInf0983Leaderboard: vi.fn(),
  getPracticeBankSummary: vi.fn(),
  getPracticeBankQuestions: vi.fn(),
  answerPracticeQuestion: vi.fn(),
  togglePracticeBookmark: vi.fn(),
  startPracticeMockExam: vi.fn(),
  submitPracticeMockExam: vi.fn(),
  resetPracticeProgress: vi.fn(),
  notify: vi.fn()
}));

vi.mock('../../frontend/src/api/practice-bank.js', () => ({
  getInf0983Leaderboard: mocks.getInf0983Leaderboard,
  getPracticeBankSummary: mocks.getPracticeBankSummary,
  getPracticeBankQuestions: mocks.getPracticeBankQuestions,
  answerPracticeQuestion: mocks.answerPracticeQuestion,
  togglePracticeBookmark: mocks.togglePracticeBookmark,
  startPracticeMockExam: mocks.startPracticeMockExam,
  submitPracticeMockExam: mocks.submitPracticeMockExam,
  resetPracticeProgress: mocks.resetPracticeProgress
}));

vi.mock('../../frontend/src/app/providers.jsx', () => ({
  useAuth: () => ({ token: 'test-token', user: { mssv: '24050001', name: 'Sinh viên kiểm thử' } }),
  useToasts: () => ({ notify: mocks.notify })
}));

vi.mock('../../frontend/src/components/feedback/ConfirmDialog.jsx', () => ({
  useConfirm: () => [null, async () => true]
}));

import PracticeBankEntryCard from '../../frontend/src/features/learning/practice-bank/PracticeBankEntryCard.jsx';
import PracticeBankPage, { buildPracticeDisclaimerKey } from '../../frontend/src/features/learning/practice-bank/PracticeBankPage.jsx';

function makeSummary(overrides = {}) {
  return {
    enabled: true,
    bank: {
      id: '1',
      course_code: 'INF0983',
      title: 'Ngân hàng 300 câu hỏi trắc nghiệm Nhập môn Khoa học Dữ liệu',
      description: 'Ôn tập 6 chương kèm giải thích chi tiết.',
      question_count: 300
    },
    stats: {
      total_questions: 300,
      answered_count: 45,
      correct_count: 36,
      wrong_count: 9,
      bookmarked_count: 4,
      accuracy_percent: 80,
      completion_percent: 15
    },
    chapters: [
      { chapter_index: 1, chapter_title: 'Chương 1: Tổng quan về Khoa học Dữ liệu', total: 50, answered: 20, correct: 18, wrong: 2, bookmarked: 2, accuracy_percent: 90, completion_percent: 40 },
      { chapter_index: 2, chapter_title: 'Chương 2: Cơ sở dữ liệu và Thu thập', total: 50, answered: 15, correct: 10, wrong: 5, bookmarked: 1, accuracy_percent: 67, completion_percent: 30 },
      { chapter_index: 3, chapter_title: 'Chương 3: Tiền xử lý Dữ liệu', total: 50, answered: 10, correct: 8, wrong: 2, bookmarked: 1, accuracy_percent: 80, completion_percent: 20 },
      { chapter_index: 4, chapter_title: 'Chương 4: Mô hình Thuật toán và Học máy', total: 50, answered: 0, correct: 0, wrong: 0, bookmarked: 0, accuracy_percent: 0, completion_percent: 0 },
      { chapter_index: 5, chapter_title: 'Chương 5: Trực quan hóa Dữ liệu', total: 50, answered: 0, correct: 0, wrong: 0, bookmarked: 0, accuracy_percent: 0, completion_percent: 0 },
      { chapter_index: 6, chapter_title: 'Chương 6: Ứng dụng và Đạo đức', total: 50, answered: 0, correct: 0, wrong: 0, bookmarked: 0, accuracy_percent: 0, completion_percent: 0 }
    ],
    recent_exams: [],
    ...overrides
  };
}

function renderWithRouter(ui, initialEntries = ['/']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>
  );
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

beforeEach(() => {
  mocks.getInf0983Leaderboard.mockResolvedValue([]);
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('PracticeBankEntryCard (Claymorphism entry on CourseLearningPage)', () => {
  it('renders nothing when course has no practice bank', async () => {
    mocks.getPracticeBankSummary.mockResolvedValue({ enabled: false });
    const { container } = renderWithRouter(<PracticeBankEntryCard courseCode="INF1003" />);
    await waitFor(() => expect(mocks.getPracticeBankSummary).toHaveBeenCalled());
    expect(container.querySelector('.clay-pb-entry')).toBeNull();
  });

  it('renders Claymorphism summary and navigates to /learning/INF0983/practice', async () => {
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary());
    renderWithRouter(
      <Routes>
        <Route
          path="/learning/:courseCode"
          element={
            <>
              <PracticeBankEntryCard courseCode="INF0983" />
              <LocationProbe />
            </>
          }
        />
        <Route path="/learning/:courseCode/practice" element={<LocationProbe />} />
      </Routes>,
      ['/learning/INF0983']
    );

    expect(await screen.findByText(/Ngân hàng 300 câu hỏi trắc nghiệm/)).toBeInTheDocument();
    expect(screen.getByText(/45\/300 câu/)).toBeInTheDocument();
    expect(screen.getByText(/80%/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Vào phòng ôn tập/i }));
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/learning/INF0983/practice');
    });
  });
});

describe('PracticeBankPage first-time reference disclaimer dialog', () => {
  it('shows reference disclaimer on first visit, persists confirmation, and skips on subsequent visits', async () => {
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary());

    const first = renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Bài ôn sau đây chỉ mang tính chất tham khảo không phải là đề ôn chính thức');

    fireEvent.click(screen.getByRole('button', { name: /Đã hiểu, bắt đầu ôn/i }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(window.localStorage.getItem(buildPracticeDisclaimerKey('24050001', 'INF0983'))).toBe('1');

    first.unmount();

    renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    expect(await screen.findByText(/Ôn tập theo chương \(6 chương\)/)).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('navigates back to course page without saving ack when user clicks Quay lại', async () => {
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary());

    renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode" element={<LocationProbe />} />
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    expect(await screen.findByText('Bài ôn sau đây chỉ mang tính chất tham khảo không phải là đề ôn chính thức')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Quay lại/i }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/learning/INF0983');
    });
    expect(window.localStorage.getItem(buildPracticeDisclaimerKey('24050001', 'INF0983'))).toBeNull();
  });
});

describe('PracticeBankPage (Hub, Practice Runner, Mock Exam)', () => {
  beforeEach(() => {
    window.localStorage.setItem(buildPracticeDisclaimerKey('24050001', 'INF0983'), '1');
    window.localStorage.setItem(buildPracticeDisclaimerKey('24050001', 'INF1003'), '1');
  });

  it('replaces the INF0983 mock-exam card with a link to the standalone exam', async () => {
    mocks.getInf0983Leaderboard.mockResolvedValueOnce([
      { rank: 1, points: 95, attempts: 2, name: 'An', mine: false },
      { rank: 1, points: 95, attempts: 3, name: 'Bình', mine: false },
      { rank: 12, points: 35, attempts: 2, name: 'Minh', mine: true }
    ]);
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary());
    renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    const modes = await screen.findByRole('region', { name: 'Chế độ ôn tập nhanh' });
    expect(within(modes).getByRole('heading', { name: 'Mô phỏng thi thật' })).toBeInTheDocument();
    expect(within(modes).getByText(/Bài tập 20 câu · 20 phút/)).toBeInTheDocument();
    expect(within(modes).getByRole('link', { name: /Chọn môn thi/ })).toHaveAttribute('href', '/learning/mo-phong');
    const board = screen.getByRole('region', { name: 'Bảng xếp hạng thi mô phỏng' });
    expect(await within(board).findByText(/xếp hạng 12 · 35 điểm sau 2 lượt thi/)).toBeInTheDocument();
    fireEvent.click(within(board).getByText('Xem 10 hạng đầu'));
    expect(within(board).getAllByText('95')).toHaveLength(2);
    expect(within(board).queryByText('Minh (Bạn)')).not.toBeInTheDocument();
    expect(within(modes).queryByRole('group', { name: 'Số câu thi thử' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Tổng quan ngân hàng ôn tập' })).queryByRole('link')).not.toBeInTheDocument();
  });

  it('displays 6 chapters, enters chapter practice, answers a question with explanation, and toggles bookmark', async () => {
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary());
    mocks.getPracticeBankQuestions.mockResolvedValue({
      bank: { id: '1', course_code: 'INF0983', title: 'KHDL', question_count: 300 },
      questions: [
        {
          id: '101',
          external_id: 1,
          chapter_index: 1,
          chapter_title: 'Chương 1: Tổng quan về Khoa học Dữ liệu',
          question_text: 'Khoa học dữ liệu gồm những trụ cột nào?',
          options: {
            A: 'Phương án A',
            B: 'Phương án B',
            C: 'Phương án C',
            D: 'Toán & Thống kê, Khoa học máy tính, Kiến thức chuyên ngành'
          },
          correct_answer: null,
          explanation: null,
          progress: { selected_answer: null, is_correct: null, is_bookmarked: false, attempts: 0, wrong_count: 0 }
        }
      ]
    });
    mocks.answerPracticeQuestion.mockResolvedValue({
      question_id: '101',
      external_id: 1,
      selected_answer: 'D',
      is_correct: true,
      correct_answer: 'D',
      explanation: 'Theo biểu đồ Venn của Drew Conway.',
      attempts: 1,
      wrong_count: 0,
      is_bookmarked: false
    });
    mocks.togglePracticeBookmark.mockResolvedValue({
      question_id: '101',
      is_bookmarked: true
    });

    renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    expect(await screen.findByText(/Ôn tập theo chương \(6 chương\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ôn chương 1/i }));

    expect(await screen.findByText('Khoa học dữ liệu gồm những trụ cột nào?')).toBeInTheDocument();

    const targetRadio = screen.getByRole('radio', { name: /Toán & Thống kê/ });
    const expectedDisplayLetter = targetRadio.querySelector('.clay-pb-option-key')?.textContent;
    fireEvent.click(targetRadio);

    expect(await screen.findByText(new RegExp(`Chính xác! Đáp án đúng là ${expectedDisplayLetter}`))).toBeInTheDocument();
    expect(screen.getByText('Theo biểu đồ Venn của Drew Conway.')).toBeInTheDocument();

    // Sau khi đã chọn đáp án ở chế độ ôn tập, bàn phím (1-4 / A-D) và click không được phép chọn lại
    expect(mocks.answerPracticeQuestion).toHaveBeenCalledTimes(1);
    expect(mocks.answerPracticeQuestion).toHaveBeenCalledWith('test-token', 'INF0983', '101', 'D');
    expect(screen.getByRole('radio', { name: /Phương án A/ })).toBeDisabled();
    fireEvent.keyDown(window, { key: '1' });
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.keyDown(window, { key: 'c' });
    fireEvent.click(screen.getByRole('radio', { name: /Phương án A/ }));
    expect(mocks.answerPracticeQuestion).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Đánh dấu/ }));
    await waitFor(() => expect(mocks.togglePracticeBookmark).toHaveBeenCalledWith('test-token', 'INF0983', '101', true));
  });

  it('ignores Ctrl+C / Cmd+C and locks answer after selecting C via keyboard in practice mode', async () => {
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary());
    mocks.getPracticeBankQuestions.mockResolvedValue({
      bank: { id: '1', course_code: 'INF0983', title: 'KHDL', question_count: 300 },
      questions: [
        {
          id: '101',
          external_id: 1,
          chapter_index: 1,
          chapter_title: 'Chương 1',
          question_text: 'Câu hỏi kiểm tra phím tắt?',
          options: { A: 'Đáp A', B: 'Đáp B', C: 'Đáp C', D: 'Đáp D' },
          correct_answer: null,
          explanation: null,
          progress: { selected_answer: null, is_correct: null, is_bookmarked: false, attempts: 0, wrong_count: 0 }
        }
      ]
    });
    mocks.answerPracticeQuestion.mockImplementation(async (_token, _courseCode, questionId, selectedAnswer) => {
      const correct = selectedAnswer === 'A' ? 'B' : 'A';
      return {
        question_id: questionId,
        external_id: 1,
        selected_answer: selectedAnswer,
        is_correct: false,
        correct_answer: correct,
        explanation: 'Giải thích kiểm tra.',
        attempts: 1,
        wrong_count: 1,
        is_bookmarked: false
      };
    });

    renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    expect(await screen.findByText(/Ôn tập theo chương \(6 chương\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ôn chương 1/i }));
    expect(await screen.findByText('Câu hỏi kiểm tra phím tắt?')).toBeInTheDocument();

    // Ctrl+C / Cmd+C để copy không được kích hoạt chọn đáp án C
    fireEvent.keyDown(window, { key: 'c', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'c', metaKey: true });
    expect(mocks.answerPracticeQuestion).not.toHaveBeenCalled();

    const radios = screen.getAllByRole('radio');
    const cSlotRadio = radios.find((el) => el.querySelector('.clay-pb-option-key')?.textContent === 'C');
    const cSlotCanonicalMatch = cSlotRadio.textContent.match(/Đáp ([ABCD])/);
    const expectedCanonical = cSlotCanonicalMatch[1];
    const expectedCorrectCanonical = expectedCanonical === 'A' ? 'B' : 'A';
    const correctSlotRadio = screen.getByRole('radio', { name: new RegExp(`Đáp ${expectedCorrectCanonical}`) });
    const expectedCorrectDisplay = correctSlotRadio.querySelector('.clay-pb-option-key')?.textContent;

    // Chọn C bằng phím tắt -> khóa không cho đổi sang đáp án khác bằng phím số hoặc chữ
    fireEvent.keyDown(window, { key: 'c' });
    expect(await screen.findByText(new RegExp(`Bạn chọn C — Đáp án đúng là ${expectedCorrectDisplay}`))).toBeInTheDocument();
    expect(mocks.answerPracticeQuestion).toHaveBeenCalledWith('test-token', 'INF0983', '101', expectedCanonical);

    fireEvent.keyDown(window, { key: '1' });
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.keyDown(window, { key: '2' });
    fireEvent.keyDown(window, { key: 'd' });
    expect(mocks.answerPracticeQuestion).toHaveBeenCalledTimes(1);
  });

  it('starts and submits a mock exam and renders chapter breakdown summary', async () => {
    const summary = makeSummary();
    summary.bank.course_code = 'INF1003';
    mocks.getPracticeBankSummary.mockResolvedValue(summary);
    mocks.startPracticeMockExam.mockResolvedValue({
      bank_id: '1',
      course_code: 'INF1003',
      chapter_index: null,
      total_questions: 2,
      time_limit_seconds: 900,
      questions: [
        {
          id: '101',
          external_id: 1,
          chapter_index: 1,
          chapter_title: 'Chương 1',
          question_text: 'Câu thi thử 1?',
          options: { A: 'Đáp A', B: 'Đáp B', C: 'Đáp C', D: 'Đáp D' }
        },
        {
          id: '102',
          external_id: 51,
          chapter_index: 2,
          chapter_title: 'Chương 2',
          question_text: 'Câu thi thử 2?',
          options: { A: 'Đáp A2', B: 'Đáp B2', C: 'Đáp C2', D: 'Đáp D2' }
        }
      ]
    });
    mocks.submitPracticeMockExam.mockResolvedValue({
      attempt_id: '55',
      total_questions: 2,
      correct_count: 1,
      wrong_count: 1,
      skipped_count: 0,
      score_percent: 50,
      duration_seconds: 42,
      chapter_breakdown: [
        { chapter_index: 1, chapter_title: 'Chương 1', total: 1, correct: 1, wrong: 0, skipped: 0, accuracy_percent: 100 },
        { chapter_index: 2, chapter_title: 'Chương 2', total: 1, correct: 0, wrong: 1, skipped: 0, accuracy_percent: 0 }
      ],
      results: [
        {
          question_id: '101',
          external_id: 1,
          chapter_index: 1,
          chapter_title: 'Chương 1',
          question_text: 'Câu thi thử 1?',
          options: { A: 'Đáp A', B: 'Đáp B', C: 'Đáp C', D: 'Đáp D' },
          selected_answer: 'A',
          correct_answer: 'A',
          is_correct: true,
          explanation: 'Giải thích câu 1'
        },
        {
          question_id: '102',
          external_id: 51,
          chapter_index: 2,
          chapter_title: 'Chương 2',
          question_text: 'Câu thi thử 2?',
          options: { A: 'Đáp A2', B: 'Đáp B2', C: 'Đáp C2', D: 'Đáp D2' },
          selected_answer: 'B',
          correct_answer: 'C',
          is_correct: false,
          explanation: 'Giải thích câu 2'
        }
      ]
    });

    renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF1003/practice']
    );

    expect(await screen.findByText(/Thi thử tổng hợp/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '50 câu · 25p' })).toHaveClass('is-active');
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu thi 50 câu · 25p/i }));
    await waitFor(() => {
      expect(mocks.startPracticeMockExam).toHaveBeenCalledWith('test-token', 'INF1003', { count: 50, chapters: undefined });
    });

    expect(await screen.findByText('Câu thi thử 1?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /A.*Đáp A/ }));
    fireEvent.click(screen.getByRole('button', { name: /Câu tiếp/i }));
    expect(await screen.findByText('Câu thi thử 2?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /B.*Đáp B2/ }));

    fireEvent.click(screen.getAllByRole('button', { name: /Nộp bài thi/i })[0]);

    expect(await screen.findByText(/Hoàn thành bài thi thử/)).toBeInTheDocument();
    expect(screen.getByText(/Đạt 50%/)).toBeInTheDocument();
    expect(screen.getByText(/Phân tích theo từng chương/)).toBeInTheDocument();
    expect(screen.getByText('Giải thích câu 2')).toBeInTheDocument();
  });

  it('lets users redo wrong questions from a clean state and restart remaining wrong questions', async () => {
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary());
    mocks.getPracticeBankQuestions
      .mockResolvedValueOnce({
        bank: { id: '1', course_code: 'INF0983', title: 'KHDL', question_count: 300 },
        questions: [
          {
            id: '201',
            external_id: 11,
            chapter_index: 1,
            chapter_title: 'Chương 1',
            question_text: 'Câu sai số 1?',
            options: { A: 'Đáp A1', B: 'Đáp B1', C: 'Đáp C1', D: 'Đáp D1' },
            correct_answer: null,
            explanation: null,
            progress: { selected_answer: null, is_correct: null, is_bookmarked: false, attempts: 1, wrong_count: 1 }
          },
          {
            id: '202',
            external_id: 22,
            chapter_index: 2,
            chapter_title: 'Chương 2',
            question_text: 'Câu sai số 2?',
            options: { A: 'Đáp A2', B: 'Đáp B2', C: 'Đáp C2', D: 'Đáp D2' },
            // Stale payload simulation to verify frontend defense-in-depth
            correct_answer: 'C',
            explanation: 'Giải thích cũ không được lộ.',
            progress: { selected_answer: 'B', is_correct: false, is_bookmarked: false, attempts: 2, wrong_count: 2 }
          }
        ]
      })
      .mockResolvedValueOnce({
        bank: { id: '1', course_code: 'INF0983', title: 'KHDL', question_count: 300 },
        questions: [
          {
            id: '202',
            external_id: 22,
            chapter_index: 2,
            chapter_title: 'Chương 2',
            question_text: 'Câu sai số 2?',
            options: { A: 'Đáp A2', B: 'Đáp B2', C: 'Đáp C2', D: 'Đáp D2' },
            correct_answer: null,
            explanation: null,
            progress: { selected_answer: null, is_correct: null, is_bookmarked: false, attempts: 3, wrong_count: 3 }
          }
        ]
      });

    mocks.answerPracticeQuestion
      .mockResolvedValueOnce({
        question_id: '201',
        external_id: 11,
        selected_answer: 'A',
        is_correct: true,
        correct_answer: 'A',
        explanation: 'Chính xác cho câu 201.',
        attempts: 2,
        wrong_count: 1,
        is_bookmarked: false
      })
      .mockResolvedValueOnce({
        question_id: '202',
        external_id: 22,
        selected_answer: 'D',
        is_correct: false,
        correct_answer: 'C',
        explanation: 'Đáp án đúng câu 202 là C.',
        attempts: 3,
        wrong_count: 3,
        is_bookmarked: false
      });

    renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    const retryBtn = await screen.findByRole('button', { name: /Làm lại 9 câu sai/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(mocks.getPracticeBankQuestions).toHaveBeenCalledWith(
        'test-token',
        'INF0983',
        expect.objectContaining({ chapter: 'all', filter: 'wrong', search: '' })
      );
    });

    expect(await screen.findByText('Câu sai số 1?')).toBeInTheDocument();
    expect(screen.getByText('Từng sai 1 lần')).toBeInTheDocument();
    expect(screen.getByText('Đã sửa đúng 0/2')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /A.*Đáp A1/ })).not.toBeDisabled();
    expect(screen.queryByText(/Đáp án đúng là/)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /A.*Đáp A1/ }));
    expect(await screen.findByText(/Chính xác! Đáp án đúng là A/)).toBeInTheDocument();
    expect(screen.getByText('Đã sửa đúng 1/2')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /B.*Đáp B1/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Câu tiếp/i }));
    expect(await screen.findByText('Câu sai số 2?')).toBeInTheDocument();
    expect(screen.getByText('Từng sai 2 lần')).toBeInTheDocument();
    expect(screen.queryByText('Giải thích cũ không được lộ.')).toBeNull();
    expect(screen.getByRole('radio', { name: /B.*Đáp B2/ })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: /D.*Đáp D2/ }));
    expect(await screen.findByText(/Bạn chọn D — Đáp án đúng là C/)).toBeInTheDocument();

    const restartWrongBtn = screen.getByRole('button', { name: /Làm lại 1 câu còn sai/i });
    fireEvent.click(restartWrongBtn);

    await waitFor(() => {
      expect(mocks.getPracticeBankQuestions).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText('Câu sai số 2?')).toBeInTheDocument();
    expect(screen.getByText('Từng sai 3 lần')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /C.*Đáp C2/ })).not.toBeDisabled();
    expect(screen.queryByText(/Đáp án đúng là C/)).toBeNull();
  });

  it('fetches fresh wrong questions and allows re-answering when switching to the Làm sai tab inside PracticeRunner', async () => {
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary());
    mocks.getPracticeBankQuestions
      .mockResolvedValueOnce({
        bank: { id: '1', course_code: 'INF0983', title: 'KHDL', question_count: 300 },
        questions: [
          {
            id: '101',
            external_id: 1,
            chapter_index: 1,
            chapter_title: 'Chương 1',
            question_text: 'Câu ở tab Tất cả?',
            options: { A: 'Đáp A', B: 'Đáp B', C: 'Đáp C', D: 'Đáp D' },
            correct_answer: 'A',
            explanation: 'Đã làm sai ở tab tất cả.',
            progress: { selected_answer: 'B', is_correct: false, is_bookmarked: false, attempts: 1, wrong_count: 1 }
          }
        ]
      })
      .mockResolvedValueOnce({
        bank: { id: '1', course_code: 'INF0983', title: 'KHDL', question_count: 300 },
        questions: [
          {
            id: '101',
            external_id: 1,
            chapter_index: 1,
            chapter_title: 'Chương 1',
            question_text: 'Câu ở tab Tất cả?',
            options: { A: 'Đáp A', B: 'Đáp B', C: 'Đáp C', D: 'Đáp D' },
            correct_answer: null,
            explanation: null,
            progress: { selected_answer: null, is_correct: null, is_bookmarked: false, attempts: 1, wrong_count: 1 }
          }
        ]
      });

    mocks.answerPracticeQuestion.mockResolvedValueOnce({
      question_id: '101',
      external_id: 1,
      selected_answer: 'A',
      is_correct: true,
      correct_answer: 'A',
      explanation: 'Đã sửa đúng!',
      attempts: 2,
      wrong_count: 1,
      is_bookmarked: false
    });

    renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    expect(await screen.findByText(/Ôn tập theo chương \(6 chương\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ôn chương 1/i }));

    expect(await screen.findByText('Câu ở tab Tất cả?')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Đáp A/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('tab', { name: 'Làm sai' }));

    await waitFor(() => {
      expect(mocks.getPracticeBankQuestions).toHaveBeenLastCalledWith(
        'test-token',
        'INF0983',
        expect.objectContaining({ chapter: 1, filter: 'wrong', search: '' })
      );
    });

    await waitFor(() => {
      expect(screen.getByRole('radio', { name: /Đáp A/ })).not.toBeDisabled();
    });
    expect(screen.queryByText('Đã làm sai ở tab tất cả.')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /Đáp A/ }));
    expect(await screen.findByText('Đã sửa đúng!')).toBeInTheDocument();
  });

  it('always runs mock exams against the primary bank even when browsing ?bank=supplementary', async () => {
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary({
      bank: {
        id: '2',
        course_code: 'INF1003',
        bank_key: 'supplementary',
        is_primary: false,
        title: 'Ngân hàng ôn tập phụ 300 câu',
        description: 'Ôn tập bổ sung.',
        question_count: 300
      },
      banks: [
        { id: '1', bank_key: 'primary', is_primary: true, title: 'Bộ trọng tâm', question_count: 300, chapter_count: 6 },
        { id: '2', bank_key: 'supplementary', is_primary: false, title: 'Ôn tập phụ', question_count: 300, chapter_count: 6 }
      ]
    }));

    mocks.startPracticeMockExam.mockResolvedValue({
      bank_id: '1',
      bank_key: 'primary',
      course_code: 'INF1003',
      chapter_index: null,
      total_questions: 1,
      time_limit_seconds: 300,
      questions: [
        {
          id: '101',
          external_id: 1,
          chapter_index: 1,
          chapter_title: 'Chương 1',
          question_text: 'Câu thi thử bộ trọng tâm?',
          options: { A: 'Đáp A', B: 'Đáp B', C: 'Đáp C', D: 'Đáp D' }
        }
      ]
    });

    mocks.submitPracticeMockExam.mockResolvedValue({
      attempt_id: '77',
      total_questions: 1,
      correct_count: 0,
      wrong_count: 1,
      skipped_count: 0,
      score_percent: 0,
      duration_seconds: 12,
      chapter_breakdown: [
        { chapter_index: 1, chapter_title: 'Chương 1', total: 1, correct: 0, wrong: 1, skipped: 0, accuracy_percent: 0 }
      ],
      results: [
        {
          question_id: '101',
          external_id: 1,
          chapter_index: 1,
          chapter_title: 'Chương 1',
          question_text: 'Câu thi thử bộ trọng tâm?',
          options: { A: 'Đáp A', B: 'Đáp B', C: 'Đáp C', D: 'Đáp D' },
          selected_answer: 'B',
          correct_answer: 'A',
          is_correct: false,
          explanation: 'Giải thích từ bộ trọng tâm.'
        }
      ]
    });

    mocks.getPracticeBankQuestions.mockResolvedValue({
      bank: { id: '1', course_code: 'INF1003', title: 'Bộ trọng tâm', question_count: 300 },
      questions: [
        {
          id: '101',
          external_id: 1,
          chapter_index: 1,
          chapter_title: 'Chương 1',
          question_text: 'Câu thi thử bộ trọng tâm?',
          options: { A: 'Đáp A', B: 'Đáp B', C: 'Đáp C', D: 'Đáp D' },
          correct_answer: null,
          explanation: null,
          progress: { selected_answer: null, is_correct: null, is_bookmarked: false, attempts: 1, wrong_count: 1 }
        }
      ]
    });

    renderWithRouter(
      <Routes>
        <Route
          path="/learning/:courseCode/practice"
          element={
            <>
              <PracticeBankPage />
              <LocationProbe />
            </>
          }
        />
      </Routes>,
      ['/learning/INF1003/practice?bank=supplementary']
    );

    expect(await screen.findByText(/chỉ lấy câu hỏi từ Bộ trọng tâm \(6 chương\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu thi 50 câu · 25p/i }));
    await waitFor(() => {
      expect(mocks.startPracticeMockExam).toHaveBeenCalledWith('test-token', 'INF1003', { count: 50, chapters: undefined });
    });

    expect(await screen.findByText(/Thi thử tổng hợp · Bộ trọng tâm \(1 câu\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /B.*Đáp B/ }));
    fireEvent.click(screen.getAllByRole('button', { name: /Nộp bài thi/i })[0]);

    await waitFor(() => {
      expect(mocks.submitPracticeMockExam).toHaveBeenCalledWith('test-token', 'INF1003', {
        answers: [{ questionId: '101', selectedAnswer: 'B' }],
        durationSeconds: expect.any(Number),
        chapterIndex: null
      });
    });

    expect(await screen.findByText(/Hoàn thành bài thi thử/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ôn ngay câu làm sai/i }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/learning/INF1003/practice');
      expect(screen.getByTestId('location')).not.toHaveTextContent('bank=supplementary');
      expect(mocks.getPracticeBankQuestions).toHaveBeenCalledWith(
        'test-token',
        'INF1003',
        expect.objectContaining({ bank: undefined, chapter: 'all', filter: 'wrong', search: '' })
      );
    });
  });

  it('always shuffles questions and answer options in specific chapter practice without reshuffling on answer', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mocks.getPracticeBankSummary.mockResolvedValue(makeSummary());
    mocks.getPracticeBankQuestions.mockResolvedValue({
      bank: { id: '1', course_code: 'INF0983', title: 'KHDL', question_count: 300 },
      questions: [
        {
          id: '101',
          external_id: 1,
          chapter_index: 1,
          chapter_title: 'Chương 1',
          question_text: 'Câu hỏi gốc số 1?',
          options: { A: 'Gốc 1A', B: 'Gốc 1B', C: 'Gốc 1C', D: 'Gốc 1D' },
          correct_answer: null,
          explanation: null,
          progress: { selected_answer: null, is_correct: null, is_bookmarked: false, attempts: 0, wrong_count: 0 }
        },
        {
          id: '102',
          external_id: 2,
          chapter_index: 1,
          chapter_title: 'Chương 1',
          question_text: 'Câu hỏi gốc số 2?',
          options: { A: 'Gốc 2A', B: 'Gốc 2B', C: 'Gốc 2C', D: 'Gốc 2D' },
          correct_answer: null,
          explanation: null,
          progress: { selected_answer: null, is_correct: null, is_bookmarked: false, attempts: 0, wrong_count: 0 }
        },
        {
          id: '103',
          external_id: 3,
          chapter_index: 1,
          chapter_title: 'Chương 1',
          question_text: 'Câu hỏi gốc số 3?',
          options: { A: 'Gốc 3A', B: 'Gốc 3B', C: 'Gốc 3C', D: 'Gốc 3D' },
          correct_answer: null,
          explanation: null,
          progress: { selected_answer: null, is_correct: null, is_bookmarked: false, attempts: 0, wrong_count: 0 }
        }
      ]
    });
    mocks.answerPracticeQuestion.mockResolvedValue({
      question_id: '102',
      external_id: 2,
      selected_answer: 'B',
      is_correct: true,
      correct_answer: 'B',
      explanation: 'Giải thích câu 2.',
      attempts: 1,
      wrong_count: 0,
      is_bookmarked: false
    });

    const firstView = renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    expect(await screen.findByText(/Ôn tập theo chương \(6 chương\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ôn chương 1/i }));

    // Câu hỏi được trộn (Math.random()=0 đẩy [101,102,103] -> [102,103,101])
    expect(await screen.findByText('Câu hỏi gốc số 2?')).toBeInTheDocument();
    expect(screen.getByText(/Đang trộn câu & đáp án/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Trộn câu/ })).toBeNull();

    // Đáp án được trộn ([A,B,C,D] -> [B,C,D,A]): slot A hiển thị 'Gốc 2B', slot D hiển thị 'Gốc 2A'
    const radiosBefore = screen.getAllByRole('radio');
    expect(radiosBefore.map((r) => r.textContent)).toEqual([
      'AGốc 2B',
      'BGốc 2C',
      'CGốc 2D',
      'DGốc 2A'
    ]);

    // Bấm phím '1' (slot A = canonical 'B') -> gửi canonical 'B' và giải thích dùng chữ hiển thị 'A'
    fireEvent.keyDown(window, { key: '1' });
    await waitFor(() => {
      expect(mocks.answerPracticeQuestion).toHaveBeenCalledWith('test-token', 'INF0983', '102', 'B');
    });
    expect(await screen.findByText(/Chính xác! Đáp án đúng là A/)).toBeInTheDocument();

    // Thứ tự đáp án không bị trộn lại sau khi nhận response
    const radiosAfter = screen.getAllByRole('radio');
    expect(radiosAfter.map((r) => r.textContent)).toEqual([
      'AGốc 2B',
      'BGốc 2C',
      'CGốc 2D',
      'DGốc 2A'
    ]);

    firstView.unmount();

    // Ôn toàn bộ 300 câu (chapter: 'all') vẫn giữ thứ tự tuần tự mặc định và có nút bật/tắt Trộn câu
    renderWithRouter(
      <Routes>
        <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
      </Routes>,
      ['/learning/INF0983/practice']
    );

    expect(await screen.findByText(/Ôn toàn bộ 300 câu/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu ôn/i }));

    expect(await screen.findByText('Câu hỏi gốc số 1?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Trộn câu/i })).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'AGốc 1A',
      'BGốc 1B',
      'CGốc 1C',
      'DGốc 1D'
    ]);
  });
});

it('keeps INF1073 practice and simulation empty without loading another course', () => {
  vi.clearAllMocks();
  renderWithRouter(
    <Routes>
      <Route path="/learning/INF1073" element={<PracticeBankEntryCard courseCode="INF1073" />} />
      <Route path="/learning/:courseCode/practice" element={<PracticeBankPage />} />
    </Routes>,
    ['/learning/INF1073']
  );
  expect(screen.getByRole('button', { name: /Thi thử nhanh/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Vào phòng ôn tập/ }));
  expect(screen.getByText('Chưa có chương ôn tập.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Bắt đầu ôn/ })).toBeDisabled();
  expect(screen.queryByText(/50 câu/)).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Chọn môn thi/ })).toHaveAttribute('href', '/learning/mo-phong');
  expect(screen.getByText('Chưa có kết quả thi.')).toBeInTheDocument();
  expect(mocks.getInf0983Leaderboard).not.toHaveBeenCalled();
  expect(mocks.getPracticeBankSummary).not.toHaveBeenCalled();
  expect(mocks.getPracticeBankQuestions).not.toHaveBeenCalled();
});
