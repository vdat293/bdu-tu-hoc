import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

const html = readFileSync(resolve(import.meta.dirname, '../../frontend/inf0983-exam.html'), 'utf8');

vi.mock('../../frontend/src/features/learning/inf0983-exam/exam-api.js', () => ({
  readExamSession: () => ({ token: 'test', user: {} }),
  createExamApi: () => ({ config: async () => ({ modes: [] }) })
}));

it('issues and copies a BDU key only on request and clears it on close', async () => {
  const page = new DOMParser().parseFromString(html, 'text/html');
  document.head.append(...page.querySelectorAll('style'));
  document.body.innerHTML = page.body.innerHTML;
  const request = vi.fn()
    .mockResolvedValueOnce({ ok: false, json: async () => ({ message: 'Thử lại sau.' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { key: 'bdu_test' } }) });
  const writeText = vi.fn();
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn() }));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    await import('../../frontend/src/features/learning/inf0983-exam/inf0983-exam.js');
    const byId = id => document.getElementById(id);
    const guide = byId('huongDan');
    const issue = byId('issueBduKey');
    expect(guide).not.toBeVisible();
    byId('btnExtGuide').click();
    expect(guide).toBeVisible();
    expect(request).not.toHaveBeenCalled();
    issue.click();
    expect(issue).toBeDisabled();
    await vi.waitFor(() => expect(byId('bduKeyStatus')).toHaveTextContent('Thử lại sau.'));
    issue.click();
    await vi.waitFor(() => expect(byId('bduKey')).toHaveValue('bdu_test'));
    expect(request).toHaveBeenCalledWith('/api/learning/review-extension/key', expect.objectContaining({
      method: 'POST', headers: { Authorization: 'Bearer test' }
    }));
    expect(byId('bduKey')).toBeVisible();
    byId('copyBduKey').click();
    expect(writeText).toHaveBeenCalledWith('bdu_test');
    byId('dongHuongDan').click();
    expect(byId('bduKey')).toHaveValue('');
    byId('btnExtGuide').click();
    expect(issue).toBeVisible();
    expect(request).toHaveBeenCalledTimes(2);
    guide.click();
    expect(guide).not.toBeVisible();
  } finally {
    delete navigator.clipboard;
    vi.unstubAllGlobals();
  }
});
