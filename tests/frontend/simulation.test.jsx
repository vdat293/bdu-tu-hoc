import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const html = readFileSync(resolve(import.meta.dirname, '../../frontend/inf0983-exam.html'), 'utf8');

vi.mock('../../frontend/src/features/learning/inf0983-exam/exam-api.js', () => ({
  readExamSession: () => ({ token: 'test', user: {} }),
  createExamApi: () => ({
    config: async () => ({
      modes: [
        { id: 'standard', total: 50, durationSeconds: 1500 },
        { id: 'exercises', total: 20, durationSeconds: 1200 }
      ]
    })
  })
}));

it('shows full subject names in the exam form and disables the unavailable exam', async () => {
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn() }));
  await import('../../frontend/src/features/learning/inf0983-exam/inf0983-exam.js');
  const select = screen.getByLabelText(/Chọn môn thi/);
  await waitFor(() => expect(select.options).toHaveLength(3));
  expect(Array.from(select.options, option => option.text)).toEqual([
    'Nhập môn khoa học dữ liệu',
    'Nhập môn khoa học dữ liệu (Bài tập)',
    'Xử lý ngôn ngữ tự nhiên (chưa khả thi)'
  ]);
  expect(select.options[2]).toBeDisabled();
  expect(select.value).toBe('standard');
  fireEvent.change(select, { target: { value: 'exercises' } });
  expect(screen.getByText(/20 câu, thời gian 20 phút/)).toBeInTheDocument();
  vi.unstubAllGlobals();
});
