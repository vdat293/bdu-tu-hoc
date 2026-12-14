import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { getExams } from '../../frontend/src/api/academics.js';
import { ExamMonitor } from '../../frontend/src/features/exams/ExamMonitor.jsx';
import ExamsPage from '../../frontend/src/features/exams/ExamsPage.jsx';
import { compareExams, examDay } from '../../frontend/src/features/exams/exams.js';

vi.mock('../../frontend/src/api/academics.js', () => ({ getExams: vi.fn() }));
vi.mock('../../frontend/src/app/providers.jsx', () => ({
  useAuth: () => ({ token: 'test', user: { mssv: 'student', name: 'Minh Anh' } })
}));

const exam = { key: '1', subject: 'Toán', date: '15/12/2026', time: '07:00', location: 'CS1', room: 'A1' };
const key = 'bdu:exams:v1:student:20261';
function visit(children) {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  return render(<MemoryRouter><QueryClientProvider client={client}>
    <ExamMonitor>{children}</ExamMonitor>
  </QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T17:00:00Z'));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
});

it('checks on entry from any page, reports differences once and shares the result with the page', async () => {

  localStorage.setItem('bdu:exams:v1:other:20261', '[]');
  localStorage.setItem('bdu:exams:v1:student:20252', '[]');
  getExams.mockResolvedValueOnce({ semester: 20261, items: [exam] });
  const first = visit(<div>GPA</div>);
  await waitFor(() => expect(localStorage.getItem(key)).toBe(JSON.stringify([exam])));
  expect(screen.queryByRole('dialog')).toBeNull();
  first.unmount();
  getExams.mockResolvedValue({ semester: 20261, items: [{ ...exam, time: '09:00', room: 'B2' }] });
  const second = visit(<div>GPA</div>);
  const popup = await screen.findByRole('dialog');
  expect(popup).toHaveTextContent('07:00 → 09:00');
  expect(popup).toHaveTextContent('A1 → B2');
  second.unmount();
  visit(<ExamsPage />);
  expect(await screen.findByText('B2')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(getExams).toHaveBeenCalledTimes(3);
});

it('retains the last good snapshot if the API fails', async () => {
  localStorage.setItem(key, JSON.stringify([exam]));
  getExams.mockRejectedValue(new Error('offline'));
  visit(<ExamsPage />);
  await screen.findByRole('alert');
  expect(localStorage.getItem(key)).toBe(JSON.stringify([exam]));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('ignores reordering and detects publication, added and removed exams', () => {
  const extra = { ...exam, key: '2', subject: 'Anh' };
  expect(compareExams([exam, extra], [extra, exam])).toEqual([]);
  expect(compareExams([{ ...exam, date: '', location: '' }], [exam])[0].lines)
    .toEqual(['Ngày thi: Chưa công bố → 15/12/2026', 'Địa điểm: Chưa công bố → CS1']);
  expect(compareExams([exam], [extra]).map(change => change.subject)).toEqual(['Anh', 'Toán']);
});

it('greets the student once on the Vietnam exam day and lists only today’s subjects in time order', async () => {
  expect(examDay(new Date('2026-12-13T16:59:59Z'))).toBe('13/12/2026');
  expect(examDay()).toBe('14/12/2026');
  localStorage.setItem('bdu:exam-day:other:20261', '14/12/2026');
  const items = [
    exam,
    { ...exam, key: '2', subject: 'Vật lý', date: '14/12/2026', time: '13:00' },
    { ...exam, key: '3', subject: 'Hóa học', date: '14/12/2026' }
  ];
  localStorage.setItem(key, JSON.stringify(items));
  getExams.mockResolvedValue({ semester: 20261, items });
  const first = visit(<div>GPA</div>);
  const popup = await screen.findByRole('dialog');
  expect(popup).toHaveTextContent(/Hóa học.*07:00.*A1.*CS1.*Vật lý.*13:00/);
  expect(popup).not.toHaveTextContent('Toán');
  expect(popup).toHaveTextContent('Chúc Minh Anh bình tĩnh, tự tin và thi thật tốt nhé!');
  first.unmount();
  const second = visit(<ExamsPage />);
  await screen.findByText('Toán');
  expect(screen.queryByRole('dialog')).toBeNull();
  second.unmount();
  vi.setSystemTime(new Date('2026-12-14T17:00:00Z'));
  visit(<div>GPA</div>);
  expect(await screen.findByRole('dialog')).toHaveTextContent('Toán');
});
