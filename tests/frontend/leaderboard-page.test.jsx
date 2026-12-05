import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getAcademicLeaderboard: vi.fn()
}));

vi.mock('../../frontend/src/api/academics.js', () => ({
  getAcademicLeaderboard: mocks.getAcademicLeaderboard
}));

vi.mock('../../frontend/src/app/providers.jsx', () => ({
  useAuth: () => ({ token: 'test-token', user: { name: 'Sinh viên hiện tại', mssv: '24050001' } })
}));

import LeaderboardPage, {
  LEADERBOARD_REFRESH_INTERVAL_MS,
  buildBoardTitle,
  formatCredits,
  formatGpa,
  formatMetricValue,
  leaderboardQueryOptions,
  leaderboardRowKey,
  normalizeLeaderboard
} from '../../frontend/src/features/leaderboard/LeaderboardPage.jsx';

function renderPage(initialEntry = '/leaderboard') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <LeaderboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  mocks.getAcademicLeaderboard.mockReset();
});

beforeEach(() => {
  mocks.getAcademicLeaderboard.mockResolvedValue({
    scope: 'school',
    metric: 'gpa',
    cohort: 27,
    context: {
      class_code: '27TH01',
      faculty_code: 'TH',
      institute_code: 'TH-DT'
    },
    student_count: 2,
    synced_at: '2026-09-08T01:35:58.000Z',
    students: [
      {
        hang: 1,
        ho_ten: 'Sinh viên dẫn đầu',
        mssv: '24••••02',
        ma_lop: '27TH01',
        gia_tri: 3.8
      },
      {
        hang: 2,
        ho_ten: 'Sinh viên hiện tại',
        mssv: '24050001',
        ma_lop: '27TH01',
        gia_tri: 3.42,
        la_sinh_vien_hien_tai: true
      }
    ]
  });
});

describe('LeaderboardPage', () => {
  it('normalizes the academic ranking API contract including cohort and context', () => {
    const normalized = normalizeLeaderboard({
      cohort: 27,
      context: { class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT' },
      student_count: 1,
      synced_at: '2026-09-08T01:35:58.000Z',
      students: [{ hang: 1, la_sinh_vien_hien_tai: true }]
    });

    expect(normalized.items).toHaveLength(1);
    expect(normalized.total).toBe(1);
    expect(normalized.cohort).toBe(27);
    expect(normalized.context).toEqual({ class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT' });
    expect(normalized.myRank).toMatchObject({ hang: 1 });
    expect(normalized.updatedAt).toMatch(/^Cập nhật /);
  });

  it('formats GPA and credit values safely without producing "-- TC"', () => {
    expect(formatGpa(3.8)).toBe('3.80');
    expect(formatGpa('3.6')).toBe('3.60');
    expect(formatGpa(null)).toBe('--');
    expect(formatGpa('')).toBe('--');
    expect(formatCredits(105)).toBe('105 TC');
    expect(formatCredits(null)).toBe('--');
    expect(formatCredits(undefined)).toBe('--');
    expect(formatCredits('')).toBe('--');
    expect(formatMetricValue({ gia_tri: 92 }, 'credits')).toBe('92 TC');
    expect(formatMetricValue({ gpa_tich_luy: 3.6 }, 'overall')).toBe('3.60');
  });

  it('keeps React row keys unique even when the privacy-masked student codes collide', () => {
    const firstKey = leaderboardRowKey({ hang: 1, mssv: '24••••25' }, 0);
    const secondKey = leaderboardRowKey({ hang: 25, mssv: '24••••25' }, 25);

    expect(firstKey).not.toBe(secondKey);
  });

  it('renders formatted GPA, class code in pinned bar, top/current classes, and dynamic title', async () => {
    renderPage();

    await screen.findByText('Sinh viên dẫn đầu');
    expect(screen.getByText('2 sinh viên')).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('3.80')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Xếp hạng Toàn trường · Khóa 27' })).toBeInTheDocument();
    expect(screen.queryByText(/Chưa có dữ liệu cho khóa này/i)).not.toBeInTheDocument();

    const rows = document.querySelectorAll('#leaderboard-table-body tr');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveClass('is-top-1');
    expect(rows[0]).not.toHaveClass('is-current-student');
    expect(rows[1]).toHaveClass('is-current-student', 'is-top-2');

    const currentRank = document.querySelector('#leaderboard-current-rank');
    expect(currentRank).toHaveClass('is-top-2');
    expect(within(currentRank).getByText('Sinh viên hiện tại')).toBeInTheDocument();
    expect(within(currentRank).getByText('24050001')).toBeInTheDocument();
    expect(document.querySelector('#leaderboard-current-group')).toHaveTextContent('27TH01');
    expect(document.querySelector('#leaderboard-current-group')).not.toHaveTextContent('Toàn trường');
    expect(document.querySelector('#leaderboard-current-value')).toHaveTextContent('3.42');

    const scrollSpy = vi.fn();
    rows[1].scrollIntoView = scrollSpy;
    fireEvent.click(currentRank);
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
  });

  it('renders overall mode with is-overall class, formatted GPA, credits, missing credits as "--", and description', async () => {
    mocks.getAcademicLeaderboard.mockResolvedValueOnce({
      scope: 'class',
      metric: 'overall',
      cohort: 27,
      context: { class_code: '27TH03', faculty_code: 'TH', institute_code: 'TH-DT' },
      student_count: 3,
      synced_at: '2026-09-08T01:35:58.000Z',
      students: [
        {
          hang: 1,
          ho_ten: 'Sinh viên Top 1',
          mssv: '24••••01',
          ma_lop: '27TH03',
          gpa_tich_luy: 3.6,
          tin_chi_tich_luy: 105
        },
        {
          hang: 2,
          ho_ten: 'Sinh viên thiếu TC',
          mssv: '24••••02',
          ma_lop: '27TH03',
          gpa_tich_luy: 3.5,
          tin_chi_tich_luy: null
        },
        {
          hang: 3,
          ho_ten: 'Sinh viên hiện tại',
          mssv: '24050001',
          ma_lop: '27TH03',
          gpa_tich_luy: 3.4,
          tin_chi_tich_luy: 101,
          la_sinh_vien_hien_tai: true
        }
      ]
    });

    renderPage('/leaderboard?scope=class&metric=overall');

    await screen.findByText('Sinh viên Top 1');
    const table = screen.getByRole('table', { name: 'Xếp hạng Lớp 27TH03' });
    expect(table).toHaveClass('leaderboard-table', 'is-overall');
    expect(document.querySelector('#leaderboard-context-description')).toHaveTextContent(
      'Xếp hạng tổng hợp kết hợp GPA tích lũy và số tín chỉ đạt trong cùng khóa'
    );

    const rows = document.querySelectorAll('#leaderboard-table-body tr');
    expect(rows[0]).toHaveClass('is-top-1');
    expect(rows[0]).toHaveTextContent('3.60');
    expect(rows[0]).toHaveTextContent('105 TC');
    expect(rows[1]).toHaveClass('is-top-2');
    expect(rows[1].querySelector('.leaderboard-credit-cell')).toHaveTextContent('--');
    expect(rows[1].textContent).not.toContain('-- TC');
    expect(rows[2]).toHaveClass('is-current-student', 'is-top-3');

    const currentRank = document.querySelector('#leaderboard-current-rank');
    expect(currentRank).toHaveClass('is-overall', 'is-top-3');
    expect(document.querySelector('#leaderboard-current-value')).toHaveTextContent('3.40');
    expect(document.querySelector('#leaderboard-current-credit')).toHaveTextContent('101 TC');
  });

  it('renders credits mode with TC unit', async () => {
    mocks.getAcademicLeaderboard.mockResolvedValueOnce({
      scope: 'faculty',
      metric: 'credits',
      cohort: 27,
      context: { class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT' },
      student_count: 1,
      synced_at: '2026-09-08T01:35:58.000Z',
      students: [
        {
          hang: 1,
          ho_ten: 'Sinh viên hiện tại',
          mssv: '24050001',
          ma_lop: '27TH01',
          gia_tri: 96,
          la_sinh_vien_hien_tai: true
        }
      ]
    });

    renderPage('/leaderboard?scope=faculty&metric=credits');

    await screen.findByRole('heading', { name: 'Xếp hạng Khoa TH' });
    expect(document.querySelector('#leaderboard-table-body .leaderboard-value-cell')).toHaveTextContent('96 TC');
    expect(document.querySelector('#leaderboard-current-value')).toHaveTextContent('96 TC');
  });

  it('builds dynamic titles for every scope and fallback state', () => {
    const context = { class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT' };
    expect(buildBoardTitle('class', { context })).toBe('Xếp hạng Lớp 27TH01');
    expect(buildBoardTitle('class', {})).toBe('Bảng xếp hạng theo lớp');
    expect(buildBoardTitle('faculty', { context })).toBe('Xếp hạng Khoa TH');
    expect(buildBoardTitle('faculty', {})).toBe('Bảng xếp hạng theo khoa');
    expect(buildBoardTitle('institute', { context })).toBe('Xếp hạng Viện TH-DT');
    expect(buildBoardTitle('institute', {})).toBe('Bảng xếp hạng theo viện');
    expect(buildBoardTitle('school', { cohort: 27 })).toBe('Xếp hạng Toàn trường · Khóa 27');
    expect(buildBoardTitle('school', {})).toBe('Bảng xếp hạng thành tích');
  });

  it('sanitizes invalid scope and metric query params back to school and gpa', async () => {
    renderPage('/leaderboard?scope=invalid&metric=invalid');

    await screen.findByText('Sinh viên dẫn đầu');
    expect(mocks.getAcademicLeaderboard).toHaveBeenCalledWith(
      'test-token',
      expect.objectContaining({ scope: 'school', metric: 'gpa' })
    );
    expect(screen.getByRole('button', { name: 'Toàn trường' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'GPA tích lũy' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows a retryable generic error rather than presenting a failed API request as an empty leaderboard', async () => {
    mocks.getAcademicLeaderboard.mockRejectedValue(new Error('Server unavailable'));
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Không thể tải bảng xếp hạng.');
    expect(alert).toHaveTextContent('Dữ liệu chưa được tải. Vui lòng thử lại.');
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    expect(mocks.getAcademicLeaderboard).toHaveBeenCalledTimes(2);
  });

  it('surfaces backend messages for 400, 404 (LEADERBOARD_NOT_READY), and 429 responses', async () => {
    const err400 = Object.assign(new Error('Hồ sơ của bạn chưa đủ thông tin cho phạm vi này.'), { status: 400 });
    mocks.getAcademicLeaderboard.mockRejectedValueOnce(err400);
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Hồ sơ của bạn chưa đủ thông tin cho phạm vi này.');
    expect(mocks.getAcademicLeaderboard).toHaveBeenCalledTimes(1);
    cleanup();
    mocks.getAcademicLeaderboard.mockClear();

    const err404 = Object.assign(
      new Error('Chưa có dữ liệu xếp hạng. Vui lòng quay lại sau lần cập nhật tiếp theo.'),
      { status: 404, code: 'LEADERBOARD_NOT_READY' }
    );
    mocks.getAcademicLeaderboard.mockRejectedValueOnce(err404);
    renderPage();
    const alert404 = await screen.findByRole('alert');
    expect(alert404).toHaveTextContent('Chưa có dữ liệu xếp hạng. Vui lòng quay lại sau lần cập nhật tiếp theo.');
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    expect(mocks.getAcademicLeaderboard).toHaveBeenCalledTimes(1);
    cleanup();
    mocks.getAcademicLeaderboard.mockClear();

    const err429 = Object.assign(
      new Error('Quá nhiều yêu cầu xem bảng xếp hạng. Vui lòng thử lại sau.'),
      { status: 429 }
    );
    mocks.getAcademicLeaderboard.mockRejectedValueOnce(err429);
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Quá nhiều yêu cầu xem bảng xếp hạng. Vui lòng thử lại sau.');
    expect(mocks.getAcademicLeaderboard).toHaveBeenCalledTimes(1);
  });

  it('configures staleTime, smart retry, and foreground 1-minute refresh in leaderboardQueryOptions', () => {
    const options = leaderboardQueryOptions({ token: 'test-token', mssv: '24050001', scope: 'school', metric: 'gpa' });

    expect(options.staleTime).toBe(60 * 1000);
    expect(options.refetchInterval).toBe(LEADERBOARD_REFRESH_INTERVAL_MS);
    expect(options.refetchInterval).toBe(60 * 1000);
    expect(options.refetchIntervalInBackground).toBe(false);
    expect(options.refetchOnWindowFocus).toBe(true);
    expect(options.refetchOnReconnect).toBe(true);

    expect(options.retry(0, { status: 400 })).toBe(false);
    expect(options.retry(0, { status: 401 })).toBe(false);
    expect(options.retry(0, { status: 403 })).toBe(false);
    expect(options.retry(0, { status: 404 })).toBe(false);
    expect(options.retry(0, { status: 429 })).toBe(false);
    expect(options.retry(0, { status: 500 })).toBe(true);
    expect(options.retry(1, { status: 500 })).toBe(false);
  });
});
