import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const html = readFileSync(resolve(import.meta.dirname, '../../frontend/inf0983-exam.html'), 'utf8');
const finish = vi.fn(() => new Promise(() => {}));

vi.mock('../../frontend/src/features/learning/inf0983-exam/exam-api.js', () => ({
  readExamSession: () => ({ token: 'test', user: {} }),
  createExamApi: () => ({
    finish,
    validate: async identity => ({ identity }),
    start: async () => ({
      id: 'attempt', remainingMs: 60000, answers: [],
      questions: [{ text: 'Test?', options: { A: '1', B: '2', C: '3', D: '4' } }]
    }),
    config: async () => ({
      identity: { name: 'Test', className: 'C1' },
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

it('allows cancelling and confirming submission with the guide hidden', async () => {
  vi.resetModules();
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn() }));
  try {
    await import('../../frontend/src/features/learning/inf0983-exam/inf0983-exam.js');
    const el = id => document.getElementById(id);
    await waitFor(() => expect(el('playerName')).toHaveValue('Test'));
    el('studentId').value = '123';
    el('playerClass').value = 'C1';
    el('checkInfoButton').click();
    await waitFor(() => expect(el('startButton')).toBeEnabled());
    el('startButton').click();
    await waitFor(() => expect(el('questionText')).toHaveTextContent('Test?'));
    expect(JSON.parse(el('optionsContainer').dataset.questionBatch)).toEqual([
      { question: 'Test?', choices: ['1', '2', '3', '4'] }
    ]);
    el('submitButton').click();
    el('submitButton').click();
    expect(document.querySelectorAll('.hop-xac-nhan:not([hidden])')).toHaveLength(1);
    document.querySelector('.hop-xac-nhan:not([hidden]) .nut-huy').click();
    expect(finish).not.toHaveBeenCalled();
    el('submitButton').click();
    document.querySelector('.hop-xac-nhan:not([hidden]) .nut-dong-y').click();
    await waitFor(() => expect(finish).toHaveBeenCalledWith('attempt', [null]));
    expect(el('huongDan')).toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});
