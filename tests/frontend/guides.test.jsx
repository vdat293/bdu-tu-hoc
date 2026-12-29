import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCourseGuide: vi.fn(),
  getGuideProgress: vi.fn(),
  saveGuideProgress: vi.fn(),
  getLabResult: vi.fn(),
  saveLabResult: vi.fn(),
  resetGuideProgress: vi.fn(),
  getInf1003Deployment: vi.fn(),
  issueInf1003DeployKey: vi.fn(),
  getQuizSets: vi.fn(),
  getCoursePosts: vi.fn(),
  createCoursePost: vi.fn(),
  deleteCoursePost: vi.fn(),
  toggleCoursePostLike: vi.fn(),
  getCoursePostComments: vi.fn(),
  addCoursePostComment: vi.fn(),
  getLearningResources: vi.fn(),
  notify: vi.fn(),
  canAccess: false
}));

vi.mock('../../frontend/src/api/guides.js', () => ({
  getCourseGuide: mocks.getCourseGuide,
  getGuideProgress: mocks.getGuideProgress,
  saveGuideProgress: mocks.saveGuideProgress,
  getLabResult: mocks.getLabResult,
  saveLabResult: mocks.saveLabResult,
  resetGuideProgress: mocks.resetGuideProgress,
  getInf1003Deployment: mocks.getInf1003Deployment,
  issueInf1003DeployKey: mocks.issueInf1003DeployKey
}));

vi.mock('../../frontend/src/api/practice-bank.js', () => ({
  getPracticeBankSummary: async () => ({ enabled: false })
}));

vi.mock('../../frontend/src/api/community.js', () => ({
  getQuizSets: mocks.getQuizSets,
  createQuizSet: vi.fn(),
  deleteQuizSet: vi.fn(),
  getQuizPart: vi.fn(),
  startQuizPart: vi.fn(),
  answerQuizReview: vi.fn(),
  saveQuizPartProgress: vi.fn(),
  getCoursePosts: mocks.getCoursePosts,
  createCoursePost: mocks.createCoursePost,
  deleteCoursePost: mocks.deleteCoursePost,
  toggleCoursePostLike: mocks.toggleCoursePostLike,
  getCoursePostComments: mocks.getCoursePostComments,
  addCoursePostComment: mocks.addCoursePostComment,
  getLearningResources: mocks.getLearningResources
}));

vi.mock('../../frontend/src/app/providers.jsx', () => ({
  useAuth: () => ({ token: 'test-token', user: { mssv: '24050001', name: 'Sinh viên kiểm thử' } }),
  useRealtimeRoom: () => {},
  useToasts: () => ({ notify: mocks.notify })
}));

// Controllable local-lesson source: null falls back to the real INF1003 data,
// a set array replaces it (lets one test stage a second lesson / new version).
const guideMocks = vi.hoisted(() => ({ localGuides: null }));

vi.mock('../../frontend/src/features/learning/guides/GuideLayout.jsx', async (importOriginal) => {
  const mod = await importOriginal();
  return {
    ...mod,
    getLocalGuides: (...args) => guideMocks.localGuides ?? mod.getLocalGuides(...args)
  };
});

vi.mock('../../frontend/src/features/ttcds/useTtcdsCapabilities.jsx', () => ({
  useTtcdsCapabilities: () => ({ data: { can_access: mocks.canAccess } })
}));

const confirmMocks = vi.hoisted(() => ({ impl: (..._args) => Promise.resolve(true) }));

vi.mock('../../frontend/src/components/feedback/ConfirmDialog.jsx', () => ({
  useConfirm: () => [null, (...args) => confirmMocks.impl(...args)]
}));

import GuideSidebar from '../../frontend/src/features/learning/guides/GuideSidebar.jsx';
import GuideLessonPage, { stepClean } from '../../frontend/src/features/learning/guides/GuideLessonPage.jsx';
import GuideIndexPage from '../../frontend/src/features/learning/guides/GuideIndexPage.jsx';
import DeployLessonPage from '../../frontend/src/features/learning/guides/inf1003/DeployLessonPage.jsx';
import Lab5Page from '../../frontend/src/features/learning/guides/inf1003/Lab5Page.jsx';
import BlockRenderer from '../../frontend/src/features/learning/guides/BlockRenderer.jsx';
import BlockConnection from '../../frontend/src/features/learning/guides/BlockConnection.jsx';
import BlockKeyDownloads from '../../frontend/src/features/learning/guides/BlockKeyDownloads.jsx';
import BlockNote from '../../frontend/src/features/learning/guides/BlockNote.jsx';
import BlockScript, { toBashOneLiner } from '../../frontend/src/features/learning/guides/BlockScript.jsx';
import { GUIDE_SCRIPTS } from '../../frontend/src/features/learning/guides/inf1003/scripts.generated.js';
import { applyScriptRegion, normalizeRegion, regionLabel } from '../../frontend/src/features/learning/guides/inf1003/regions.js';
import { BAI_1_MACOS_LESSON } from '../../frontend/src/features/learning/guides/inf1003/bai-1-macos.js';
import { BAI_3_LESSON } from '../../frontend/src/features/learning/guides/inf1003/bai-3.js';
import { BAI_4_LESSON } from '../../frontend/src/features/learning/guides/inf1003/bai-4.js';
import { INF1003_SOURCE_PRESETS } from '../../frontend/src/features/learning/guides/inf1003/source-presets.js';
import { adaptLesson } from '../../frontend/src/features/learning/guides/inf1003/local-setup.js';
import CourseLearningPage from '../../frontend/src/features/learning/CourseLearningPage.jsx';

function makeSteps() {
  return [
    { id: 'buoc-1', title: 'Tạo thư mục và tải b5', where: 'local' },
    { id: 'buoc-2', title: 'Chạy script tạo hạ tầng', where: 'cloudshell' },
    { id: 'buoc-3', title: 'Tải hai key và chuyển vào lab1', where: 'cloudshell' },
    { id: 'buoc-4', title: 'CMD → FE → BE: chép mã nguồn và kết nối', where: 'local' },
    { id: 'buoc-5', title: 'Hoàn tất backend và Docker trên BE', where: 'local' },
    { id: 'buoc-6', title: 'Hoàn tất frontend và Docker trên FE', where: 'local' },
    { id: 'buoc-7', title: 'Dọn dẹp để dừng tính tiền', where: 'cloudshell' }
  ];
}

function renderWithClient(ui, initialEntries = ['/']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.canAccess = false;
  guideMocks.localGuides = null;
  confirmMocks.impl = (..._args) => Promise.resolve(true);
});

describe('GuideSidebar', () => {
  it('shows 6/7 progress for a 7-step lesson with 6 done steps', () => {
    const steps = makeSteps();
    const doneMap = Object.fromEntries(
      steps.slice(0, 6).map((s) => [s.id, { done: true, workdir: null }])
    );
    renderWithClient(
      <GuideSidebar lesson={{ id: 'bai-1', title: 'Bài 1 — Dựng web 3 tầng trên AWS' }} steps={steps} doneMap={doneMap} activeStep="buoc-7" />
    );
    expect(screen.getByText('Đã xong 6/7')).toBeInTheDocument();
  });
});

describe('BlockRenderer', () => {
  it('renders a code block with a copy button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });
    renderWithClient(
      <BlockRenderer block={{ type: 'code', lang: 'cmd', label: 'Máy local', text: 'echo xin-chao' }} workdir="" />
    );
    const copyBtn = screen.getByRole('button', { name: /sao chép|copy/i });
    expect(copyBtn).toBeInTheDocument();
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('echo xin-chao'));
  });

  it('falls back to a text link when an image fails to load', () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'image', src: '/guides/inf1003/khong-ton-tai.png', alt: 'Ảnh minh họa lab', caption: 'Kết quả cần đạt' }}
        workdir=""
      />
    );
    const img = screen.getByRole('img', { name: 'Ảnh minh họa lab' });
    fireEvent.error(img);
    expect(screen.queryByRole('img', { name: 'Ảnh minh họa lab' })).not.toBeInTheDocument();
    const fallback = screen.getByRole('link', { name: /Ảnh minh họa lab/ });
    expect(fallback).toHaveAttribute('href', '/guides/inf1003/khong-ton-tai.png');
  });

  it('renders a full-size link for images flagged fullSizeLink', () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'image', src: '/guides/inf1003/hinh1.png', alt: 'Ảnh CloudShell', fullSizeLink: true }}
        workdir=""
      />
    );
    const link = screen.getByRole('link', { name: /mở ảnh lớn/i });
    expect(link).toHaveAttribute('href', '/guides/inf1003/hinh1.png');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('strips a leading "+ " from troubleshoot titles like the original', () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'troubleshoot', title: '+ Gặp vấn đề khi chép file hoặc SSH?', blocks: [] }}
        workdir=""
      />
    );
    expect(screen.getByText('Gặp vấn đề khi chép file hoặc SSH?')).toBeInTheDocument();
    expect(screen.queryByText('+ Gặp vấn đề khi chép file hoặc SSH?')).not.toBeInTheDocument();
  });

  it('gates a localDirectory code block behind the lab result', () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'code', lang: 'cmd', label: 'Máy local', text: 'ssh ubuntu@1.2.3.4', localDirectory: true }}
        workdir="C:\lab1"
        lab={null}
        labHref="/learning/INF1003/guides/bai-1/buoc-2"
        workdirHref="/learning/INF1003/guides/bai-1/buoc-1"
      />
    );
    expect(screen.getByText(/chưa có kết quả tạo hạ tầng/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /dán kết quả ở bước 2/i })).toHaveAttribute(
      'href', expect.stringContaining('buoc-2')
    );
    expect(screen.queryByText(/ssh ubuntu/)).not.toBeInTheDocument();
  });

  it('gates a localDirectory code block behind the saved workdir when lab exists', () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'code', lang: 'cmd', label: 'Máy local', text: 'ssh ubuntu@1.2.3.4', localDirectory: true }}
        workdir=""
        lab={{ FE_IP: '54.1.2.3' }}
        labHref="/learning/INF1003/guides/bai-1/buoc-2"
        workdirHref="/learning/INF1003/guides/bai-1/buoc-1"
      />
    );
    expect(screen.getByText(/cần đường dẫn thư mục làm việc/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /lưu đường dẫn ở bước 1/i })).toHaveAttribute(
      'href', expect.stringContaining('buoc-1')
    );
  });

  it('substitutes lab vars once lab and workdir are present', () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'code', lang: 'bash', label: 'SSH', text: 'ssh ubuntu@{{FE_IP}}', localDirectory: true }}
        workdir="C:\lab1"
        lab={{ FE_IP: '54.1.2.3' }}
        vars={{ FE_IP: '54.1.2.3' }}
      />
    );
    expect(screen.getByText(/54\.1\.2\.3/)).toBeInTheDocument();
    expect(screen.queryByText(/{{FE_IP}}/)).not.toBeInTheDocument();
  });
});

describe('BlockNote', () => {
  it('rewrites the FE preview URL with the lab FE_IP', () => {
    renderWithClient(
      <BlockNote block={{ type: 'note', title: 'Kiểm tra', text: 'Mở http://FE_IP:3000/ để xem website.' }} feIp="54.1.2.3" />
    );
    expect(screen.getByText(/http:\/\/54\.1\.2\.3:3000\//)).toBeInTheDocument();
    expect(screen.queryByText(/http:\/\/FE_IP:3000\//)).not.toBeInTheDocument();
  });

  it('leaves the FE preview URL untouched without a lab IP', () => {
    renderWithClient(
      <BlockNote block={{ type: 'note', text: 'Mở http://FE_IP:3000/ để xem website.' }} />
    );
    expect(screen.getByText(/http:\/\/FE_IP:3000\//)).toBeInTheDocument();
  });
});

describe('BlockScript', () => {
  it('builds a bash one-liner that round-trips the script', () => {
    const script = GUIDE_SCRIPTS.start;
    const oneLiner = toBashOneLiner(script);
    expect(oneLiner.startsWith('bash -c "')).toBe(true);
    const b64 = oneLiner.match(/printf '%s' '([^']+)'/)[1];
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    expect(decoded).toBe(script);
  });

  it('copies the one-liner (not the raw script) with the original hint and lang', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });
    renderWithClient(<BlockScript block={{ type: 'script', scriptKey: 'start', previewLines: 10 }} />);
    expect(screen.getByText('AWS CloudShell · Lệnh Linux')).toBeInTheDocument();
    expect(screen.getByText(/copy lấy lệnh 1 dòng/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /sao chép/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toBe(toBashOneLiner(applyScriptRegion(GUIDE_SCRIPTS.start, 'ap-southeast-1')));
  });

  it('writes the chosen region into the preview and the copied one-liner', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderWithClient(<BlockScript block={{ type: 'script', scriptKey: 'start', previewLines: 10 }} region="ap-northeast-1" />);
    expect(screen.getByText((_, element) => element?.tagName === 'CODE' && element.textContent.includes('AWS_DEFAULT_REGION="ap-northeast-1"'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /sao chép/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toBe(toBashOneLiner(applyScriptRegion(GUIDE_SCRIPTS.start, 'ap-northeast-1')));
    expect(writeText.mock.calls[0][0]).not.toBe(toBashOneLiner(GUIDE_SCRIPTS.start));
  });
});

describe('BlockKeyDownloads', () => {
  const keys = [
    { label: 'Key FE', path: '/home/cloudshell/bdu-key-fe.pem' },
    { label: 'Key BE', path: '/home/cloudshell/bdu-key-be.pem' }
  ];

  it('renders one original-style card per key with numbered headings', () => {
    renderWithClient(<BlockKeyDownloads block={{ type: 'key-downloads' }} keys={keys} />);
    expect(screen.getByText('2. Tải bdu-key-fe.pem')).toBeInTheDocument();
    expect(screen.getByText('3. Tải bdu-key-be.pem')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /copy đường dẫn fe/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /copy đường dẫn be/i })).toBeInTheDocument();
    expect(screen.getByDisplayValue('/home/cloudshell/bdu-key-fe.pem')).toHaveAttribute('readonly');
    expect(screen.getByText(/mở lại actions → download file/i)).toBeInTheDocument();
    expect(screen.getByText(/cần có đủ hai file trong downloads/i)).toBeInTheDocument();
  });
});

describe('BlockConnection', () => {
  it('renders the four original rows including the workdir fallback', () => {
    renderWithClient(
      <BlockConnection
        block={{ type: 'connection' }}
        connection={{ feIp: '54.1.2.3', beIp: '54.4.5.6', dbEndpoint: 'bdu-lab.abc123.rds.amazonaws.com' }}
        workdir=""
      />
    );
    expect(screen.getByText('Thông tin kết nối của bạn')).toBeInTheDocument();
    expect(screen.getByText('54.1.2.3')).toBeInTheDocument();
    expect(screen.getByText('54.4.5.6')).toBeInTheDocument();
    expect(screen.getByText('bdu-lab.abc123.rds.amazonaws.com')).toBeInTheDocument();
    expect(screen.getByText('Chưa lưu ở bước 1')).toBeInTheDocument();
  });

  it('shows the saved workdir when present', () => {
    renderWithClient(
      <BlockConnection
        block={{ type: 'connection' }}
        connection={{ feIp: '54.1.2.3', beIp: '54.4.5.6', dbEndpoint: 'db.rds.amazonaws.com' }}
        workdir="C:\lab1"
      />
    );
    expect(screen.getByText('C:\\lab1')).toBeInTheDocument();
  });
});

describe('CourseLearningPage guide entry', () => {
  function mockPageAPIs(guide) {
    mocks.getCourseGuide.mockResolvedValue(guide);
    mocks.getQuizSets.mockResolvedValue({ sets: [] });
    mocks.getLearningResources.mockResolvedValue({ courses: [] });
    mocks.getCoursePosts.mockResolvedValue({ posts: [] });
  }

  function renderPage() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <MemoryRouter initialEntries={['/learning/INF1003']}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route path="/learning/:courseCode" element={<CourseLearningPage />} />
          </Routes>
        </QueryClientProvider>
      </MemoryRouter>
    );
  }

  it('hides the practice-guide entry when the course has no guide enabled', async () => {
    mockPageAPIs({ enabled: false, lessons: [] });
    renderPage();
    await screen.findByText('Bộ đề trắc nghiệm');
    expect(screen.queryByText('Hướng dẫn thực hành')).not.toBeInTheDocument();
  });

  it('shows the practice-guide entry when the course guide is enabled', async () => {
    mockPageAPIs({ enabled: true, lessons: [{ id: 'bai-1', title: 'Bài 1', progressVersion: 'v', stepIds: ['buoc-1'], doneCount: 0 }] });
    renderPage();
    expect(await screen.findByText('Hướng dẫn thực hành')).toBeInTheDocument();
  });
});

describe('GuideLessonPage original-flow wiring', () => {
  const LAB_FIELDS = {
    STATUS: 'READY',
    REGION: 'ap-southeast-1',
    FE_IP: '54.1.2.3',
    BE_IP: '54.4.5.6',
    DB_ENDPOINT: 'bdu-lab.abc123.ap-southeast-1.rds.amazonaws.com',
    FE_KEY_PATH: '/home/cloudshell/bdu-key-fe.pem',
    BE_KEY_PATH: '/home/cloudshell/bdu-key-be.pem',
    token: 'BDU-LAB-V1:dG9rZW4='
  };

  function mockLessonAPIs(progress, labResult = null) {
    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      lessons: [{ id: 'bai-1', title: 'Bài 1 — Dựng web 3 tầng trên AWS', progressVersion: 'cmd-be-first-v4', stepIds: ['buoc-1'], doneCount: 0 }]
    });
    mocks.getGuideProgress.mockResolvedValue(progress || { steps: {}, workdir: null });
    mocks.getLabResult.mockResolvedValue(labResult);
    mocks.saveGuideProgress.mockResolvedValue({ stepId: 'buoc-1', done: true, workdir: '' });
  }

  // Stateful stand-in for the server: GET reflects prior POSTs so the
  // optimistic cache update + refetch reconciliation behaves like production.
  function mockProgressStore(initial) {
    const store = JSON.parse(JSON.stringify(initial));
    mocks.getGuideProgress.mockImplementation(async () => ({ steps: { ...store.steps }, workdir: store.workdir }));
    mocks.saveGuideProgress.mockImplementation(async (_token, _course, _lesson, { stepId, done, workdir }) => {
      store.steps[stepId] = { done, workdir: workdir ?? store.steps[stepId]?.workdir ?? '' };
      if (workdir !== undefined) store.workdir = workdir;
      return { stepId, done, workdir: workdir ?? '' };
    });
    return store;
  }

  function renderLessonRoutes(initialEntries, client) {
    const queryClient = client || new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <MemoryRouter initialEntries={initialEntries}>
        <QueryClientProvider client={queryClient}>
          <Routes>
            <Route path="/learning/:courseCode/guides/:lessonId/:stepId" element={<GuideLessonPage />} />
            <Route path="/learning/:courseCode/guides" element={<div>Trang danh sách chặng</div>} />
            <Route path="/learning/:courseCode" element={<div>Trang môn học</div>} />
          </Routes>
        </QueryClientProvider>
      </MemoryRouter>
    );
  }

  async function openStep(stepId = 'buoc-1', progress, labResult = null) {
    mockLessonAPIs(progress, labResult);
    renderLessonRoutes([`/learning/INF1003/guides/bai-1/${stepId}`]);
    await screen.findByText(/CHẶNG \d\/7/);
  }

  it('preserves sidebar scroll when selecting another step', async () => {
    await openStep();
    const nav = screen.getByRole('navigation', { name: 'Các chặng' });
    nav.scrollTop = 185;
    const next = nav.querySelectorAll('button')[1];
    fireEvent.click(next);
    await waitFor(() => expect(next).toHaveAttribute('aria-current', 'step'));
    expect(screen.getByRole('navigation', { name: 'Các chặng' }).scrollTop).toBe(185);
  });

  it.each(['windows', 'macos'])('switches %s from the CloudShell help dialog, keeps the folder and remembers the selection', async (platform) => {
    const directory = platform === 'macos' ? '/Users/ban/lab1' : 'C:\\lab1';
    mockLessonAPIs({ steps: { 'buoc-1': { done: true } }, workdir: directory });
    renderLessonRoutes([`/learning/INF1003/guides/bai-1/buoc-2?os=${platform}`]);
    fireEvent.click(await screen.findByRole('button', { name: 'Bạn không mở được CloudShell?' }));
    expect(screen.getByRole('dialog', { name: 'Bạn không mở được CloudShell?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy bỏ' }));
    expect(mocks.saveGuideProgress).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Bạn không mở được CloudShell?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    expect(await screen.findByText('Kết quả AWS CLI trên máy')).toBeInTheDocument();
    expect(screen.queryByText('Đang dùng AWS CLI trên máy của bạn')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Hệ điều hành' })).not.toBeInTheDocument();
    expect(screen.getByText(directory)).toBeInTheDocument();
    expect(screen.getByText(platform === 'macos' ? 'Máy local · Terminal macOS' : 'Máy local · Windows PowerShell')).toBeInTheDocument();
    expect(mocks.saveGuideProgress).toHaveBeenCalledTimes(6);
    expect(mocks.saveGuideProgress.mock.calls.some(call => call[3].stepId === 'buoc-1')).toBe(false);
    expect(screen.queryByText('Kết quả CloudShell')).not.toBeInTheDocument();
    cleanup();
    renderLessonRoutes([`/learning/INF1003/guides/bai-1/buoc-7?os=${platform}`]);
    expect(await screen.findByRole('button', { name: 'Quay lại cách dùng CloudShell' })).toBeInTheDocument();
    expect(screen.getByText('Thư mục lưu hai key:', { exact: false })).toHaveTextContent(directory);
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại cách dùng CloudShell' }));
    expect(await screen.findByRole('button', { name: 'Bạn không mở được CloudShell?' })).toBeInTheDocument();
  });

  it('lets the student pick the AWS region and keeps cleanup on the saved region', async () => {
    mockLessonAPIs({ steps: {}, workdir: null });
    const first = renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-2']);
    const select = await screen.findByRole('combobox', { name: 'Vùng AWS' });
    expect(select).toHaveValue('ap-southeast-1');
    fireEvent.change(select, { target: { value: 'ap-northeast-1' } });
    expect(select).toHaveValue('ap-northeast-1');
    expect(screen.getByText(/Asia Pacific \(Tokyo\) \(ap-northeast-1\)/)).toBeInTheDocument();
    expect(window.localStorage.getItem('bdu:guide-region:24050001:INF1003:bai-1:cmd-be-first-v4')).toBe('ap-northeast-1');
    first.unmount();

    // Cleanup follows the result's region even if the selector holds another one.
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } });
    mockLessonAPIs({ steps: {}, workdir: null }, { ...LAB_FIELDS, REGION: 'ap-southeast-2' });
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-7']);
    fireEvent.click(await screen.findByRole('button', { name: /sao chép/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const b64 = writeText.mock.calls[0][0].match(/printf '%s' '([^']+)'/)[1];
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(b64), (character) => character.charCodeAt(0)));
    expect(decoded).toContain('AWS_DEFAULT_REGION="ap-southeast-2"');
    window.localStorage.removeItem('bdu:guide-region:24050001:INF1003:bai-1:cmd-be-first-v4');
  });

  it.each(['windows', 'macos'])('shows the annotated result and accepts pasted local output on %s', async (platform) => {
    mockLessonAPIs({ steps: {}, workdir: platform === 'macos' ? '/Users/ban/lab1' : 'C:\\lab1' });
    renderLessonRoutes([`/learning/INF1003/guides/bai-1/buoc-2?os=${platform}&setup=local`]);
    const image = await screen.findByRole('img', { name: platform === 'macos' ? /Terminal macOS sau khi tạo hạ tầng/ : /PowerShell Windows sau khi tạo hạ tầng/ });
    expect(image).toHaveAttribute('src', platform === 'macos'
      ? '/guides/inf1003/hinh-copy-ket-qua-local-annotated.png'
      : '/guides/inf1003/hinh-copy-ket-qua-windows-annotated.png');
    const passwordImage = screen.queryByRole('img', { name: /Biểu tượng chìa khóa cạnh Password:/ });
    const mcpPrompt = 'Configure AWS MCP server connection? [Y/n]: No';
    const skillsPrompt = 'Configure AWS skills and the AWS MCP server for your AI coding agent(s)? [y/n/never]: No';
    if (platform === 'macos') {
      expect(passwordImage).toHaveAttribute('src', '/guides/inf1003/macos/hinh-nhap-mat-khau-cai-aws-cli-annotated.png');
      expect(screen.getByText('Nhập mật khẩu mở máy của bạn', { exact: true })).toBeInTheDocument();
      expect(screen.queryByText(mcpPrompt, { exact: true })).not.toBeInTheDocument();
      expect(screen.queryByText(skillsPrompt, { exact: true })).not.toBeInTheDocument();
    } else {
      expect(passwordImage).not.toBeInTheDocument();
      expect(screen.queryByText('Nhập mật khẩu mở máy của bạn', { exact: true })).not.toBeInTheDocument();
      expect(screen.getByText(mcpPrompt, { exact: true })).toBeInTheDocument();
      expect(screen.getByText(skillsPrompt, { exact: true })).toBeInTheDocument();
      expect(screen.getByText(/Không chỉ nhấn Enter vì câu này mặc định là Yes/)).toBeInTheDocument();
    }
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByText(/lab-result\.json/)).not.toBeInTheDocument();
    expect(screen.getByText(new RegExp(platform === 'macos' ? 'nhấn Cmd\\+V để dán' : 'nhấn Ctrl\\+V để dán'))).toBeInTheDocument();
    const textarea = screen.getByRole('textbox', { name: /Dán toàn bộ chuỗi/ });
    fireEvent.change(textarea, { target: { value: LAB_FIELDS.token } });
    fireEvent.click(screen.getByRole('button', { name: 'Phân tích & sang bước 3' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Hãy dùng kết quả do AWS CLI trên máy tạo ra.');
    expect(mocks.saveLabResult).not.toHaveBeenCalled();
    const localToken = 'BDU-LAB-V1:' + btoa('STATUS=READY\nKEY_SOURCE=LOCAL\n');
    fireEvent.change(textarea, { target: { value: localToken } });
    mocks.saveLabResult.mockResolvedValue({ ...LAB_FIELDS, KEY_SOURCE: 'LOCAL', token: localToken });
    fireEvent.click(screen.getByRole('button', { name: 'Phân tích & sang bước 3' }));
    await waitFor(() => expect(mocks.saveLabResult).toHaveBeenCalledWith('test-token', 'INF1003', 'bai-1', { token: localToken }));
  });

  it('hides an existing CloudShell result when viewing local instructions', async () => {
    mockLessonAPIs({ steps: {}, workdir: 'C:\\lab1' }, LAB_FIELDS);
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-3?os=windows&setup=local']);
    expect(await screen.findByText(/Chưa có kết quả tạo hạ tầng/)).toBeInTheDocument();
    expect(screen.queryByText('Key đã có sẵn trên máy')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Dán kết quả ở bước 2/ })).toHaveAttribute('href', expect.stringContaining('setup=local'));
  });

  it('has no kicker header: card starts straight at CHẶNG', async () => {
    await openStep('buoc-5', { steps: {}, workdir: 'C:\\lab1' }, LAB_FIELDS);
    expect(await screen.findByText('CHẶNG 5/7')).toBeInTheDocument();
    expect(screen.queryByText(/Bước \d\/7/)).not.toBeInTheDocument();
  });

  it('requiresResult without lab renders only the warn box + link, no blocks or footer', async () => {
    await openStep('buoc-3');
    expect(await screen.findByText(/chưa có kết quả tạo hạ tầng/i)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /dán kết quả ở bước 2/i });
    expect(link).toHaveAttribute('href', expect.stringContaining('buoc-2'));
    expect(screen.queryByText('2. Tải bdu-key-fe.pem')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /tôi đã hoàn thành/i })).not.toBeInTheDocument();
  });

  it('requiresDirectory without workdir renders only the workdir warn, even with lab', async () => {
    await openStep('buoc-4', { steps: {}, workdir: null }, LAB_FIELDS);
    expect(await screen.findByText(/cần đường dẫn thư mục làm việc/i)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /lưu đường dẫn ở bước 1/i });
    expect(link).toHaveAttribute('href', expect.stringContaining('buoc-1'));
    expect(screen.queryByText('Thông tin kết nối của bạn')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /tôi đã hoàn thành/i })).not.toBeInTheDocument();
  });

  it('checks the lab requirement before the workdir requirement', async () => {
    await openStep('buoc-4');
    expect(await screen.findByText(/chưa có kết quả tạo hạ tầng/i)).toBeInTheDocument();
    expect(screen.queryByText(/cần đường dẫn thư mục làm việc/i)).not.toBeInTheDocument();
  });

  it('renders key-download cards once the lab result exists', async () => {
    await openStep('buoc-3', { steps: {}, workdir: null }, LAB_FIELDS);
    expect(await screen.findByText('2. Tải bdu-key-fe.pem')).toBeInTheDocument();
    expect(screen.getByText('3. Tải bdu-key-be.pem')).toBeInTheDocument();
  });

  it('renders the connection section with gated code on buoc-4', async () => {
    await openStep('buoc-4', { steps: {}, workdir: 'C:\\lab1' }, LAB_FIELDS);
    expect(await screen.findByText('Thông tin kết nối của bạn')).toBeInTheDocument();
    expect(screen.getByText('54.1.2.3')).toBeInTheDocument();
    expect(screen.queryByText(/{{FE_IP}}/)).not.toBeInTheDocument();
  });

  it('renders explain / expect / errors sections from step data', async () => {
    await openStep('buoc-2', { steps: {}, workdir: null });
    expect(await screen.findByText('Chuyện gì đang xảy ra')).toBeInTheDocument();
    expect(screen.getByText('Bạn sẽ thấy')).toBeInTheDocument();
    expect(screen.getByText('Gặp vấn đề? Xem cách xử lý lỗi')).toBeInTheDocument();
    expect(screen.getAllByText(/triệu chứng:/i)).toHaveLength(2);
  });

  it('sidebar click is free: no lock toast, navigates anywhere', async () => {
    await openStep('buoc-1');
    fireEvent.click(screen.getByRole('button', { name: /chép mã nguồn và kết nối/i }));
    expect(await screen.findByText(/chưa có kết quả tạo hạ tầng/i)).toBeInTheDocument();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('đi ngược / sidebar bước cũ luôn OK', async () => {
    await openStep('buoc-2', { steps: { 'buoc-1': { done: true, workdir: 'C:\\lab1' } }, workdir: 'C:\\lab1' });
    expect(await screen.findByText('Kết quả CloudShell')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /tạo thư mục và tải b5/i }));
    expect(await screen.findByText('Lưu đường dẫn thư mục của bạn')).toBeInTheDocument();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('normal step footer marks done and goes to the next step', async () => {
    mockLessonAPIs({ steps: {}, workdir: 'C:\\lab1' }, LAB_FIELDS);
    mocks.saveGuideProgress.mockResolvedValue({ stepId: 'buoc-5', done: true, workdir: '' });
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-5']);
    const completeBtn = await screen.findByRole('button', { name: /tôi đã hoàn thành · sang bước 6/i });
    fireEvent.click(completeBtn);
    await waitFor(() => expect(mocks.saveGuideProgress).toHaveBeenCalledWith(
      'test-token',
      'INF1003',
      'bai-1',
      expect.objectContaining({ stepId: 'buoc-5', done: true })
    ));
    expect(await screen.findByText('CHẶNG 6/7')).toBeInTheDocument();
  });

  it('server NOT_CLEAN surfaces the server message and stays', async () => {
    const serverMessage = 'Bước này cần key lab (dòng BDU-LAB-V1:) đã lưu. Hãy dán dòng kết quả ở bước 2 rồi thử lại.';
    const notClean = Object.assign(new Error(serverMessage), { status: 400, code: 'GUIDE_STEP_NOT_CLEAN' });
    mockLessonAPIs({ steps: {}, workdir: 'C:\\lab1' }, LAB_FIELDS);
    mocks.saveGuideProgress.mockRejectedValueOnce(notClean);
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-5']);
    fireEvent.click(await screen.findByRole('button', { name: /tôi đã hoàn thành/i }));
    await waitFor(() => expect(mocks.notify).toHaveBeenCalledWith(serverMessage, 'error'));
    expect(await screen.findByText('CHẶNG 5/7')).toBeInTheDocument();
  });

  it('last step shows the completion panel after marking done', async () => {
    mockLessonAPIs({ steps: {}, workdir: null }, LAB_FIELDS);
    mockProgressStore({ steps: {}, workdir: null });
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-7']);
    expect(await screen.findByRole('button', { name: /tôi đã hoàn thành bước cuối/i })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /tôi đã hoàn thành bước cuối/i }));
    await waitFor(() => expect(mocks.saveGuideProgress).toHaveBeenCalledWith(
      'test-token', 'INF1003', 'bai-1', expect.objectContaining({ stepId: 'buoc-7', done: true })
    ));
    expect(await screen.findByText('Đã hoàn thành bước cuối!')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /về tổng quan/i })).toHaveAttribute(
      'href', expect.stringContaining('/learning/INF1003/guides')
    );
    expect(screen.getByRole('button', { name: /đã hoàn thành bước cuối/i })).toBeDisabled();
  });

  it('all-done last step greets with the full-completion title', async () => {
    const steps = ['buoc-1', 'buoc-2', 'buoc-3', 'buoc-4', 'buoc-5', 'buoc-6', 'buoc-7'];
    await openStep(
      'buoc-7',
      { steps: Object.fromEntries(steps.map((id) => [id, { done: true, workdir: '' }])), workdir: 'C:\\lab1' },
      LAB_FIELDS
    );
    expect(await screen.findByText('Bạn đã hoàn thành bài thực hành!')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /đã hoàn thành bước cuối/i })).toBeDisabled();
  });

  it('folder form rejects an invalid workdir inline without POST', async () => {
    await openStep('buoc-1');
    expect(await screen.findByText('Lưu đường dẫn thư mục của bạn')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /tôi đã hoàn thành/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/đang dùng/i)).not.toBeInTheDocument();
    const input = screen.getByLabelText(/đường dẫn thư mục làm việc/i);
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /lưu đường dẫn & sang bước 2/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(mocks.saveGuideProgress).not.toHaveBeenCalled();
  });

  it('macOS saves a Unix directory and keeps the OS through next, back and sidebar navigation', async () => {
    mockLessonAPIs({ steps: {}, workdir: null }, LAB_FIELDS);
    mockProgressStore({ steps: {}, workdir: null });
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-1?os=macos']);
    const input = await screen.findByRole('textbox', { name: /đường dẫn thư mục làm việc/i });
    expect(input).toHaveAttribute('placeholder', '/Users/ban/lab1');
    fireEvent.change(input, { target: { value: '/Users/sinh vien/lab1' } });
    fireEvent.click(screen.getByRole('button', { name: /lưu đường dẫn.*sang bước 2/i }));
    await waitFor(() => expect(mocks.saveGuideProgress).toHaveBeenCalledWith(
      'test-token', 'INF1003', 'bai-1',
      { stepId: 'buoc-1', done: true, workdir: '/Users/sinh vien/lab1' }
    ));
    await screen.findByText('CHẶNG 2/7');
    expect(screen.getByText('macOS · Terminal')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /bước trước/i })).toHaveAttribute('href', expect.stringContaining('?os=macos'));
    fireEvent.click(screen.getByRole('button', { name: /Terminal → FE → BE: chép mã nguồn và kết nối/i }));
    await screen.findByText('CHẶNG 4/7');
    expect(screen.getAllByText(/cd -- '\/Users\/sinh vien\/lab1'/)[0]).toHaveTextContent('chmod 400 bdu-key-fe.pem bdu-key-be.pem');
    expect(screen.queryByText(/icacls/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /tôi đã hoàn thành.*sang bước 5/i }));
    await screen.findByText('CHẶNG 5/7');
    expect(screen.getByText('macOS · Terminal')).toBeInTheDocument();
  });

  it('macOS rejects a Windows or relative directory without saving', async () => {
    mockLessonAPIs();
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-1?os=macos']);
    const input = await screen.findByRole('textbox', { name: /đường dẫn thư mục làm việc/i });
    for (const value of ['C:\\lab1', '~/lab1', 'lab1']) {
      fireEvent.change(input, { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: /lưu đường dẫn.*sang bước 2/i }));
      expect(screen.getByRole('alert')).toHaveTextContent('/Users/ban/lab1');
    }
    expect(mocks.saveGuideProgress).not.toHaveBeenCalled();
  });

  it('changing from Windows to macOS requests the Mac directory before showing local commands', async () => {
    mockLessonAPIs({ steps: {}, workdir: 'C:\\lab1' }, LAB_FIELDS);
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-4?os=macos']);
    expect(await screen.findByText(/cần đường dẫn thư mục làm việc/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /lưu đường dẫn ở bước 1/i })).toHaveAttribute('href', expect.stringContaining('?os=macos'));
    expect(screen.queryByText(/chmod 400 bdu-key-fe.pem/)).not.toBeInTheDocument();
  });

  it('folder form prefills the saved workdir and posts done:true once', async () => {
    await openStep('buoc-1', { steps: {}, workdir: 'C:\\lab1' });
    expect(await screen.findByLabelText(/đường dẫn thư mục làm việc/i)).toHaveValue('C:\\lab1');
    fireEvent.click(screen.getByRole('button', { name: /lưu đường dẫn & sang bước 2/i }));
    await waitFor(() => expect(mocks.saveGuideProgress).toHaveBeenCalledWith(
      'test-token',
      'INF1003',
      'bai-1',
      expect.objectContaining({ stepId: 'buoc-1', done: true, workdir: 'C:\\lab1' })
    ));
    expect(await screen.findByText('Kết quả CloudShell')).toBeInTheDocument();
  });

  it('changing the workdir unmarks other steps but keeps buoc-2', async () => {
    await openStep(
      'buoc-1',
      { steps: { 'buoc-2': { done: true, workdir: '' }, 'buoc-3': { done: true, workdir: '' } }, workdir: 'C:\\old' }
    );
    const input = await screen.findByLabelText(/đường dẫn thư mục làm việc/i);
    expect(input).toHaveValue('C:\\old');
    fireEvent.change(input, { target: { value: 'C:\\lab1' } });
    fireEvent.click(screen.getByRole('button', { name: /lưu đường dẫn & sang bước 2/i }));
    await waitFor(() => expect(mocks.saveGuideProgress).toHaveBeenCalledWith(
      'test-token', 'INF1003', 'bai-1', expect.objectContaining({ stepId: 'buoc-3', done: false })
    ));
    const calledStepIds = mocks.saveGuideProgress.mock.calls.map((call) => call[3]?.stepId);
    expect(calledStepIds).toContain('buoc-1');
    expect(calledStepIds).not.toContain('buoc-2');
    expect(await screen.findByText('Kết quả CloudShell')).toBeInTheDocument();
  });

  it('keeping the same workdir only marks buoc-1 without resetting others', async () => {
    await openStep(
      'buoc-1',
      { steps: { 'buoc-2': { done: true, workdir: '' }, 'buoc-3': { done: true, workdir: '' } }, workdir: 'C:\\lab1' }
    );
    await screen.findByLabelText(/đường dẫn thư mục làm việc/i);
    fireEvent.click(screen.getByRole('button', { name: /lưu đường dẫn & sang bước 2/i }));
    await waitFor(() => expect(mocks.saveGuideProgress).toHaveBeenCalledTimes(1));
    expect(mocks.saveGuideProgress).toHaveBeenCalledWith(
      'test-token', 'INF1003', 'bai-1', expect.objectContaining({ stepId: 'buoc-1', done: true })
    );
  });

  it('result form shows the original guide, image and prev link without a summary panel', async () => {
    await openStep('buoc-2', { steps: {}, workdir: null });
    expect(await screen.findByText('Kết quả CloudShell')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /bdu-lab-v1:/i })).toBeInTheDocument();
    expect(screen.getByText(/bôi đen và copy toàn bộ chuỗi/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /phân tích & sang bước 3/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /bước trước/i })).toBeInTheDocument();
    expect(screen.queryByText(/dán lại/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /tôi đã hoàn thành/i })).not.toBeInTheDocument();
  });

  it('empty lab token errors inline without POST', async () => {
    await openStep('buoc-2', { steps: {}, workdir: null });
    fireEvent.click(await screen.findByRole('button', { name: /phân tích & sang bước 3/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(mocks.saveLabResult).not.toHaveBeenCalled();
  });

  it('invalid lab token surfaces the server message inline', async () => {
    const serverMessage = 'Không tìm thấy dòng BDU-LAB-V1: trong nội dung đã dán.';
    const invalid = Object.assign(new Error(serverMessage), { status: 400, code: 'GUIDE_LAB_RESULT_INVALID' });
    mocks.saveLabResult.mockRejectedValueOnce(invalid);
    await openStep('buoc-2', { steps: {}, workdir: null });
    fireEvent.change(await screen.findByLabelText(/bdu-lab-v1:/i), { target: { value: 'dòng sai giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: /phân tích & sang bước 3/i }));
    await waitFor(() => expect(mocks.saveLabResult).toHaveBeenCalledWith(
      'test-token', 'INF1003', 'bai-1', expect.objectContaining({ token: 'dòng sai giả lập' })
    ));
    expect(await screen.findByRole('alert')).toHaveTextContent(serverMessage);
  });

  it('valid lab token resets other steps except buoc-1, marks buoc-2 and advances', async () => {
    mocks.saveLabResult.mockResolvedValueOnce(LAB_FIELDS);
    await openStep(
      'buoc-2',
      {
        steps: { 'buoc-1': { done: true, workdir: 'C:\\lab1' }, 'buoc-3': { done: true, workdir: '' }, 'buoc-4': { done: true, workdir: '' } },
        workdir: 'C:\\lab1'
      }
    );
    fireEvent.change(await screen.findByLabelText(/bdu-lab-v1:/i), { target: { value: 'BDU-LAB-V1:dG9rZW4=' } });
    fireEvent.click(screen.getByRole('button', { name: /phân tích & sang bước 3/i }));
    await waitFor(() => expect(mocks.saveLabResult).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.saveGuideProgress).toHaveBeenCalledWith(
      'test-token', 'INF1003', 'bai-1', expect.objectContaining({ stepId: 'buoc-2', done: true })
    ));
    const calledStepIds = mocks.saveGuideProgress.mock.calls.map((call) => call[3]?.stepId);
    expect(calledStepIds).toContain('buoc-3');
    expect(calledStepIds).toContain('buoc-4');
    expect(calledStepIds).not.toContain('buoc-1');
    expect(await screen.findByText('2. Tải bdu-key-fe.pem')).toBeInTheDocument();
  });

  it('re-pasting the same token keeps other steps and still advances', async () => {
    mocks.saveLabResult.mockResolvedValueOnce(LAB_FIELDS);
    await openStep(
      'buoc-2',
      { steps: { 'buoc-1': { done: true, workdir: 'C:\\lab1' }, 'buoc-3': { done: true, workdir: '' } }, workdir: 'C:\\lab1' },
      LAB_FIELDS
    );
    fireEvent.change(await screen.findByLabelText(/bdu-lab-v1:/i), { target: { value: 'BDU-LAB-V1:dG9rZW4=' } });
    fireEvent.click(screen.getByRole('button', { name: /phân tích & sang bước 3/i }));
    await waitFor(() => expect(mocks.saveGuideProgress).toHaveBeenCalledTimes(1));
    expect(mocks.saveGuideProgress).toHaveBeenCalledWith(
      'test-token', 'INF1003', 'bai-1', expect.objectContaining({ stepId: 'buoc-2', done: true })
    );
  });

  it('existing lab result shows the reuse line linking to the next step', async () => {
    await openStep('buoc-2', { steps: {}, workdir: null }, LAB_FIELDS);
    expect(await screen.findByText(/đã có kết quả hợp lệ cho vùng Asia Pacific \(Singapore\) \(ap-southeast-1\)/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /dùng kết quả đã lưu · sang bước 3/i })).toHaveAttribute(
      'href', expect.stringContaining('buoc-3')
    );
  });

  it('resets a touched workdir draft when switching lesson/version (new serverWorkdir wins)', async () => {
    guideMocks.localGuides = [
      {
        id: 'bai-1',
        title: 'Bài 1',
        progressVersion: 'v1',
        steps: [
          { id: 'buoc-1', title: 'Bước 1', where: 'local', folderInput: true, blocks: [] },
          { id: 'buoc-2', title: 'Bước 2', where: 'cloudshell', blocks: [] }
        ]
      },
      {
        id: 'bai-2',
        title: 'Bài 2',
        progressVersion: 'v2',
        steps: [
          { id: 'buoc-1', title: 'Bước 1', where: 'local', folderInput: true, blocks: [] },
          { id: 'buoc-2', title: 'Bước 2', where: 'cloudshell', blocks: [] }
        ]
      }
    ];
    mockLessonAPIs();
    mocks.getGuideProgress.mockImplementation((_token, _course, lessonId) =>
      Promise.resolve(lessonId === 'bai-2' ? { steps: {}, workdir: 'D:\\lab2' } : { steps: {}, workdir: 'C:\\lab1' })
    );
    function NavProbe({ to, label }) {
      const nav = useNavigate();
      return <button type="button" onClick={() => nav(to)}>{label}</button>;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter initialEntries={['/learning/INF1003/guides/bai-1/buoc-1']}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route path="/learning/:courseCode/guides/:lessonId/:stepId" element={<GuideLessonPage />} />
            <Route path="/learning/:courseCode/guides" element={<div>Trang danh sách chặng</div>} />
            <Route path="/learning/:courseCode" element={<div>Trang môn học</div>} />
          </Routes>
          <NavProbe to="/learning/INF1003/guides/bai-2/buoc-1" label="đi tới bài 2" />
        </QueryClientProvider>
      </MemoryRouter>
    );
    const input = await screen.findByLabelText(/đường dẫn thư mục làm việc/i);
    await waitFor(() => expect(input).toHaveValue('C:\\lab1'));
    fireEvent.change(input, { target: { value: 'C:\\tainted' } });
    expect(input).toHaveValue('C:\\tainted');
    fireEvent.click(screen.getByRole('button', { name: /đi tới bài 2/i }));
    await waitFor(() => expect(screen.getByLabelText(/đường dẫn thư mục làm việc/i)).toHaveValue('D:\\lab2'));
    expect(mocks.saveGuideProgress).not.toHaveBeenCalled();
  });

  it('redirects a bad lessonId to the course page with a toast', async () => {
    mockLessonAPIs();
    renderLessonRoutes(['/learning/INF1003/guides/bai-khong-co/buoc-1']);
    expect(await screen.findByText('Trang môn học')).toBeInTheDocument();
    expect(mocks.notify).toHaveBeenCalledWith('Môn học chưa có hướng dẫn thực hành.', 'warning');
  });

  it('redirects a bad stepId to the guide index with a toast', async () => {
    mockLessonAPIs();
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-khong-co']);
    expect(await screen.findByText('Trang danh sách chặng')).toBeInTheDocument();
    expect(mocks.notify).toHaveBeenCalledWith('Không tìm thấy chặng hướng dẫn.', 'warning');
  });

  it('ignores progress cached under a previous progressVersion', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['guide-progress', 'INF1003', 'bai-1', 'phien-ban-cu', '24050001'], {
      steps: { 'buoc-1': { done: true, workdir: '' } },
      workdir: null
    });
    mockLessonAPIs({ steps: {}, workdir: 'C:\\lab1' });
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-1'], client);
    await waitFor(() => expect(mocks.getGuideProgress).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: /lưu đường dẫn & sang bước 2/i })).toBeEnabled();
  });

  it('redirects to the course page on guide 403 instead of hanging on loading', async () => {
    const forbidden = new Error('Không có quyền truy cập môn học.');
    forbidden.status = 403;
    mocks.getCourseGuide.mockRejectedValueOnce(forbidden);
    mocks.getGuideProgress.mockResolvedValue({ steps: {}, workdir: null });
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-1']);
    expect(await screen.findByText('Trang môn học')).toBeInTheDocument();
    expect(screen.queryByText(/đang tải/i)).not.toBeInTheDocument();
    expect(mocks.notify).toHaveBeenCalledWith('Môn học chưa có hướng dẫn thực hành.', 'warning');
  });

  it('shows an error panel with retry on guide load failure instead of hanging on loading', async () => {
    mocks.getCourseGuide.mockRejectedValueOnce(new Error('Mất kết nối mạng giả lập'));
    mocks.getGuideProgress.mockResolvedValue({ steps: {}, workdir: null });
    mocks.getLabResult.mockResolvedValue(null);
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-1']);
    expect(await screen.findByRole('button', { name: /tải lại/i })).toBeInTheDocument();
    expect(screen.queryByText(/đang tải/i)).not.toBeInTheDocument();
    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      lessons: [{ id: 'bai-1', title: 'Bài 1 — Dựng web 3 tầng trên AWS', progressVersion: 'cmd-be-first-v4', stepIds: ['buoc-1'], doneCount: 0 }]
    });
    fireEvent.click(screen.getByRole('button', { name: /tải lại/i }));
    await waitFor(() => expect(mocks.getCourseGuide).toHaveBeenCalledTimes(2));
  });

  it('remount keeps the completed last step (done button disabled + panel)', async () => {
    mockLessonAPIs({ steps: { 'buoc-7': { done: true, workdir: '' } }, workdir: null }, LAB_FIELDS);
    const first = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-7'], first);
    await waitFor(() => expect(screen.getByRole('button', { name: /đã hoàn thành bước cuối/i })).toBeDisabled());
    expect(screen.getByText('Đã hoàn thành bước cuối!')).toBeInTheDocument();
    unmount();
    const second = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderLessonRoutes(['/learning/INF1003/guides/bai-1/buoc-7'], second);
    await waitFor(() => expect(screen.getByRole('button', { name: /đã hoàn thành bước cuối/i })).toBeDisabled());
    expect(mocks.getGuideProgress).toHaveBeenCalledTimes(2);
  });
});

describe('GuideLessonPage block data contract', () => {
  it('copies the macOS quick setup with a direct download URL before any folder or AWS result is saved', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } });
    const block = BAI_1_MACOS_LESSON.steps[0].blocks.find((item) => item.type === 'code');
    renderWithClient(<BlockRenderer block={block} workdir="" lab={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép lệnh' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(
      `mkdir -p "$HOME/lab1" && cd "$HOME/lab1" && curl -fL --retry 3 -o b5.zip '${window.location.origin}/guides/inf1003/b5.zip' && unzip -n b5.zip && rm b5.zip && open .`
    ));
    expect(screen.queryByText(/{{SITE_ORIGIN}}/)).not.toBeInTheDocument();
    expect(screen.queryByText(/chưa có kết quả tạo hạ tầng/i)).not.toBeInTheDocument();
  });

  it('copies a safely quoted macOS directory with spaces, apostrophes and shell characters', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderWithClient(
      <BlockRenderer
        block={{ type: 'code', lang: 'zsh', label: 'Terminal', text: 'chmod 400 bdu-key-fe.pem', localDirectory: true }}
        workdir="/Users/O'Brien/$lab 1"
        lab={{ FE_IP: '1.2.3.4' }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép lệnh' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("cd -- '/Users/O'\\''Brien/$lab 1' &&\nchmod 400 bdu-key-fe.pem"));
  });

  it('macOS local commands use Unix permissions and open, while AWS scripts stay shared', () => {
    const blocks = BAI_1_MACOS_LESSON.steps.flatMap((step) => step.blocks.flatMap((block) => [block, ...(block.blocks || [])]));
    const commands = blocks.filter((block) => block.type === 'code').map((block) => block.text).join('\n');
    expect(commands).not.toMatch(/icacls|curl\.exe|%USERDOMAIN%|&& \^|echo\.|start ""/);
    expect(commands).toContain('chmod 400 bdu-key-fe.pem bdu-key-be.pem');
    expect(commands).toContain('open "http://{{FE_IP}}:3000/"');
    expect(blocks.filter((block) => block.type === 'script').map((block) => block.scriptKey)).toEqual(['start', 'clean']);
  });
  it('prepends cd /d with the saved workdir for localDirectory code blocks', () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'code', lang: 'cmd', label: 'Máy local', text: 'ssh -i bdu-key-fe.pem ubuntu@1.2.3.4', localDirectory: true }}
        workdir="C:\lab1"
        lab={{ FE_IP: '1.2.3.4' }}
      />
    );
    expect(screen.getByText(/cd \/d/)).toBeInTheDocument();
    expect(screen.getByText(/C:\\lab1/)).toBeInTheDocument();
  });

  it('gates connection and key-downloads blocks without a lab result', () => {
    renderWithClient(<BlockRenderer block={{ type: 'connection' }} workdir="" lab={null} />);
    expect(screen.getByText(/chưa có kết quả tạo hạ tầng/i)).toBeInTheDocument();
    cleanup();
    renderWithClient(<BlockRenderer block={{ type: 'key-downloads' }} workdir="" lab={null} />);
    expect(screen.getByText(/chưa có kết quả tạo hạ tầng/i)).toBeInTheDocument();
  });

  it('renders connection data from the lab connection prop', async () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'connection' }}
        workdir=""
        lab={{ FE_IP: '54.1.2.3' }}
        connection={{ feIp: '54.1.2.3', beIp: '54.4.5.6', dbEndpoint: 'bdu-lab.abc123.rds.amazonaws.com' }}
      />
    );
    expect(await screen.findByText('54.1.2.3')).toBeInTheDocument();
  });

  it('renders key-download paths from the lab keys prop', async () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'key-downloads' }}
        workdir=""
        lab={{ FE_IP: '54.1.2.3' }}
        keys={[{ label: 'Key FE', path: '/home/cloudshell/bdu-key-fe.pem' }]}
      />
    );
    expect(await screen.findByDisplayValue('/home/cloudshell/bdu-key-fe.pem')).toBeInTheDocument();
  });

  it('substitutes lab vars (FE_IP/BE_IP/DB_ENDPOINT) into code blocks', async () => {
    renderWithClient(
      <BlockRenderer
        block={{ type: 'code', lang: 'bash', label: 'SSH', text: 'ssh -i key.pem ubuntu@{{FE_IP}} && echo {{DB_ENDPOINT}}' }}
        workdir=""
        lab={{ FE_IP: '54.1.2.3' }}
        vars={{ FE_IP: '54.1.2.3', BE_IP: '54.4.5.6', DB_ENDPOINT: 'bdu-lab.abc123.rds.amazonaws.com' }}
      />
    );
    expect(await screen.findByText(/54\.1\.2\.3/)).toBeInTheDocument();
    expect(screen.getByText(/bdu-lab\.abc123\.rds\.amazonaws\.com/)).toBeInTheDocument();
    expect(screen.queryByText(/{{FE_IP}}/)).not.toBeInTheDocument();
  });
});

describe('stepClean', () => {
  it('buoc-1 needs workdir only', () => {
    expect(stepClean({ id: 'buoc-1', folderInput: true }, { hasResult: true, hasWorkdir: false })).toBe(false);
    expect(stepClean({ id: 'buoc-1', folderInput: true }, { hasResult: false, hasWorkdir: true })).toBe(true);
  });

  it('buoc-2 needs a saved lab result only', () => {
    expect(stepClean({ id: 'buoc-2', resultInput: true }, { hasResult: false, hasWorkdir: true })).toBe(false);
    expect(stepClean({ id: 'buoc-2', resultInput: true }, { hasResult: true, hasWorkdir: false })).toBe(true);
  });

  it('buoc-4 needs both result and directory', () => {
    const step = { id: 'buoc-4', requiresResult: true, requiresDirectory: true };
    expect(stepClean(step, { hasResult: true, hasWorkdir: false })).toBe(false);
    expect(stepClean(step, { hasResult: false, hasWorkdir: true })).toBe(false);
    expect(stepClean(step, { hasResult: true, hasWorkdir: true })).toBe(true);
  });

  it('buoc-7 has no requirements', () => {
    expect(stepClean({ id: 'buoc-7' }, { hasResult: false, hasWorkdir: false })).toBe(true);
    expect(stepClean(null, { hasResult: true, hasWorkdir: true })).toBe(false);
  });
});

describe('GuideIndexPage resume', () => {
  it('opens the single Windows download for Bài 5 after Bài 4', async () => {
    mocks.getCourseGuide.mockResolvedValue({ enabled: true, lessons: [
      { id: 'bai-5', title: 'Bài 5' }, { id: 'bai-4', title: 'Bài 4' }
    ] });
    renderWithClient(
      <Routes>
        <Route path="/learning/:courseCode/guides" element={<GuideIndexPage />} />
        <Route path="/learning/INF1003/guides/bai-5" element={<Lab5Page />} />
      </Routes>, ['/learning/INF1003/guides']
    );
    const link = await screen.findByRole('link', { name: 'Mở Bài 5' });
    expect(screen.getAllByRole('listitem').at(-1)).toContainElement(link);
    fireEvent.click(link);
    expect(await screen.findByRole('button', { name: 'Tải BDU-Deploy.bat' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'EC2 + ALB' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'ECR + ECS' }));
    expect(screen.getByText('Service Connect')).toBeVisible();
    expect(screen.queryByText('ALB nội bộ')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'EC2 + ECS + ALB' }));
    expect(screen.getByText('2 ALB public')).toBeVisible();
    expect(screen.getByText('2 ALB nội bộ')).toBeVisible();
    expect(screen.getByText(/Để dựng mô hình này, chọn mục/i)).toHaveTextContent('5');
    expect(screen.queryByRole('button', { name: 'Tạo key' })).not.toBeInTheDocument();
  });

  it('requires explicit device confirmation and hides a disabled lesson', async () => {
    mocks.getCourseGuide.mockResolvedValue({ enabled: true, lessons: [{ id: 'bai-5' }] });
    renderWithClient(<Lab5Page />, ['/learning/INF1003/guides/bai-5?device=ABCD123456']);
    expect(await screen.findByText('ABCD123456')).toBeVisible();
    expect(screen.getByRole('button', { name: /Xác nhận mã/ })).toBeEnabled();
    expect(screen.queryByText('Tải BDU-Deploy.bat')).not.toBeInTheDocument();
    cleanup();
    mocks.getCourseGuide.mockResolvedValue({ enabled: true, lessons: [] });
    renderWithClient(<Lab5Page />, ['/learning/INF1003/guides/bai-5']);
    expect(await screen.findByRole('alert')).toHaveTextContent('Bài 5 chưa mở');
    expect(screen.queryByRole('button', { name: 'Tải BDU-Deploy.bat' })).not.toBeInTheDocument();
  });

  it('keeps a separate visible key for each Bài 2 action', async () => {
    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      lessons: [{ id: 'bai-2', title: 'Bài 2 — Triển khai ứng dụng bằng key', doneCount: 0 }]
    });
    mocks.getInf1003Deployment.mockResolvedValue({
      deliveryConfigured: false,
      scripts: [{ id: 'thi-gk', label: 'Dựng web' }, { id: 'thi-gk-clean', label: 'Xóa tài nguyên' }]
    });
    const deployKey = 'a'.repeat(64);
    const cleanKey = 'b'.repeat(64);
    mocks.issueInf1003DeployKey.mockImplementation((_token, scriptId) => Promise.resolve({
      key: scriptId === 'thi-gk' ? deployKey : cleanKey,
      scriptId,
      expiresAt: new Date(Date.now() + 600_000).toISOString()
    }));
    renderWithClient(
      <Routes>
        <Route path="/learning/:courseCode/guides" element={<GuideIndexPage />} />
        <Route path="/learning/INF1003/guides/bai-2" element={<DeployLessonPage />} />
      </Routes>,
      ['/learning/INF1003/guides']
    );

    fireEvent.click(await screen.findByRole('link', { name: 'Mở Bài 2' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo key' }));
    expect(await screen.findByText(deployKey)).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: 'Xóa tài nguyên' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tạo key' }));
    expect(await screen.findByText(cleanKey)).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: 'Dựng web' }));
    expect(screen.getByText(deployKey)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'start-gk.sh' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sao chép key' })).toBeVisible();
    expect(mocks.issueInf1003DeployKey).toHaveBeenNthCalledWith(1, 'test-token', 'thi-gk');
    expect(mocks.issueInf1003DeployKey).toHaveBeenNthCalledWith(2, 'test-token', 'thi-gk-clean');
  });

  function DestinationProbe() {
    const { pathname, search } = useLocation();
    return <p>{pathname}{search}</p>;
  }

  function mockIndexGuide(doneCount) {
    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      lessons: [{
        id: 'bai-1',
        title: 'Bài 1 — Dựng web 3 tầng trên AWS',
        progressVersion: 'cmd-be-first-v4',
        stepIds: ['buoc-1', 'buoc-2', 'buoc-3', 'buoc-4', 'buoc-5', 'buoc-6', 'buoc-7'],
        doneCount
      }]
    });
  }

  function renderIndex() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <MemoryRouter initialEntries={['/learning/INF1003/guides']}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route path="/learning/:courseCode/guides" element={<GuideIndexPage />} />
            <Route path="/learning/:courseCode/guides/:lessonId/:stepId" element={<DestinationProbe />} />
          </Routes>
        </QueryClientProvider>
      </MemoryRouter>
    );
  }

  it('Học tiếp → bước đầu tiên chưa xong (buoc-3 khi doneCount=2)', async () => {
    mockIndexGuide(2);
    renderIndex();
    const link = await screen.findByRole('link', { name: /học tiếp/i });
    expect(link).toHaveAttribute('href', expect.stringContaining('buoc-3'));
  });

  it('Bắt đầu → buoc-1 khi chưa làm gì', async () => {
    mockIndexGuide(0);
    renderIndex();
    const link = await screen.findByRole('link', { name: /bắt đầu/i });
    expect(link).toHaveAttribute('href', expect.stringContaining('buoc-1'));
  });

  it.each(['windows', 'macos'])('Bắt đầu asks for the OS, then opens the chosen %s lesson', async (platform) => {
    mockIndexGuide(0);
    renderIndex();
    fireEvent.click(await screen.findByRole('link', { name: /bắt đầu/i }));
    expect(screen.getByRole('dialog', { name: /hệ điều hành nào/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: platform === 'macos' ? 'macOS · Terminal' : 'Windows · CMD' }));
    expect(await screen.findByText(`/learning/INF1003/guides/bai-1/buoc-1?os=${platform}`)).toBeInTheDocument();
  });

  it('Học tiếp asks for the OS and keeps the first unfinished step', async () => {
    mockIndexGuide(2);
    renderIndex();
    fireEvent.click(await screen.findByRole('link', { name: /học tiếp/i }));
    fireEvent.click(screen.getByRole('button', { name: 'macOS · Terminal' }));
    expect(await screen.findByText('/learning/INF1003/guides/bai-1/buoc-3?os=macos')).toBeInTheDocument();
  });

  it('Escape cancels the OS choice and restores focus without navigation or progress changes', async () => {
    mockIndexGuide(0);
    renderIndex();
    const start = await screen.findByRole('link', { name: /bắt đầu/i });
    start.focus();
    fireEvent.click(start);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(start).toHaveFocus();
    expect(mocks.saveGuideProgress).not.toHaveBeenCalled();
  });

  it('làm xong hết → fallback buoc-1', async () => {
    mockIndexGuide(7);
    renderIndex();
    const link = await screen.findByRole('link', { name: /học tiếp/i });
    expect(link).toHaveAttribute('href', expect.stringContaining('buoc-1'));
  });
});

describe('GuideIndexPage reset', () => {
  const setupKey = `bdu:guide-setup:24050001:INF1003:bai-1:${BAI_1_MACOS_LESSON.progressVersion}`;
  function mockIndexGuide(doneCount) {
    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      lessons: [{
        id: 'bai-1',
        title: 'Bài 1 — Dựng web 3 tầng trên AWS',
        progressVersion: 'cmd-be-first-v4',
        stepIds: ['buoc-1', 'buoc-2', 'buoc-3', 'buoc-4', 'buoc-5', 'buoc-6', 'buoc-7'],
        doneCount
      }]
    });
  }

  function StepProbe() {
    const { lessonId, stepId } = useParams();
    const { search } = useLocation();
    return <div>Chặng {lessonId}/{stepId}{search}</div>;
  }

  function renderIndexRoutes(client) {
    const queryClient = client || new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    render(
      <MemoryRouter initialEntries={['/learning/INF1003/guides']}>
        <QueryClientProvider client={queryClient}>
          <Routes>
            <Route path="/learning/:courseCode/guides" element={<GuideIndexPage />} />
            <Route path="/learning/:courseCode/guides/:lessonId/:stepId" element={<StepProbe />} />
          </Routes>
        </QueryClientProvider>
      </MemoryRouter>
    );
    return invalidateSpy;
  }

  it('hủy xác nhận → không gọi API', async () => {
    window.localStorage.setItem(setupKey, 'local');
    mockIndexGuide(2);
    const ask = vi.fn().mockResolvedValue(false);
    confirmMocks.impl = ask;
    renderIndexRoutes();
    fireEvent.click(await screen.findByRole('button', { name: /làm lại từ đầu/i }));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(mocks.resetGuideProgress).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(setupKey)).toBe('local');
    expect(screen.getByRole('link', { name: /học tiếp/i })).toBeInTheDocument();
  });

  it.each(['windows', 'macos'])('xác nhận → DELETE đúng URL, xóa lựa chọn AWS CLI và về CloudShell trên %s', async (platform) => {
    window.localStorage.setItem(setupKey, 'local');
    const oldSetupKey = 'bdu:guide-setup:24050001:INF1003:bai-1:previous-version';
    const otherUserKey = 'bdu:guide-setup:another-student:INF1003:bai-1:previous-version';
    window.localStorage.setItem(oldSetupKey, 'local');
    window.localStorage.setItem(otherUserKey, 'local');
    mockIndexGuide(2);
    const ask = vi.fn().mockResolvedValue(true);
    confirmMocks.impl = ask;
    mocks.resetGuideProgress.mockResolvedValue({ reset: true, deletedSteps: 2, deletedResult: 1 });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const labKey = ['guide-lab-result', 'INF1003', 'bai-1', BAI_1_MACOS_LESSON.progressVersion, '24050001'];
    client.setQueryData(labKey, { KEY_SOURCE: 'LOCAL', token: 'old-result' });
    const invalidateSpy = renderIndexRoutes(client);
    fireEvent.click(await screen.findByRole('button', { name: /làm lại từ đầu/i }));
    await waitFor(() => expect(mocks.resetGuideProgress).toHaveBeenCalledTimes(1));
    expect(mocks.resetGuideProgress).toHaveBeenCalledWith('test-token', 'INF1003', 'bai-1');
    expect(ask.mock.calls[0][0].message).toMatch(/xóa/i);
    await waitFor(() => expect(
      invalidateSpy.mock.calls.some((call) => JSON.stringify(call[0]?.queryKey?.slice(0, 2)) === JSON.stringify(['course-guide', 'INF1003']))
    ).toBe(true));
    expect(
      invalidateSpy.mock.calls.some((call) => JSON.stringify(call[0]?.queryKey?.slice(0, 3)) === JSON.stringify(['guide-progress', 'INF1003', 'bai-1']))
    ).toBe(true);
    expect(await screen.findByRole('dialog', { name: /hệ điều hành nào/i })).toBeInTheDocument();
    expect(window.localStorage.getItem(setupKey)).toBeNull();
    expect(window.localStorage.getItem(oldSetupKey)).toBeNull();
    expect(window.localStorage.getItem(otherUserKey)).toBe('local');
    expect(client.getQueryData(labKey)).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: platform === 'macos' ? 'macOS · Terminal' : 'Windows · CMD' }));
    expect(await screen.findByText(`Chặng bai-1/buoc-1?os=${platform}&setup=cloudshell`)).toBeInTheDocument();
    expect(mocks.notify).toHaveBeenCalledWith(expect.stringMatching(/bắt đầu lại|đã xóa/i), 'success');
  });

  it('lỗi → toast message server, ở yên trang danh sách', async () => {
    window.localStorage.setItem(setupKey, 'local');
    mockIndexGuide(2);
    confirmMocks.impl = vi.fn().mockResolvedValue(true);
    const serverMessage = 'Không có quyền truy cập môn học.';
    mocks.resetGuideProgress.mockRejectedValueOnce(Object.assign(new Error(serverMessage), { status: 403 }));
    renderIndexRoutes();
    fireEvent.click(await screen.findByRole('button', { name: /làm lại từ đầu/i }));
    await waitFor(() => expect(mocks.notify).toHaveBeenCalledWith(serverMessage, 'error'));
    expect(window.localStorage.getItem(setupKey)).toBe('local');
    expect(screen.getByRole('link', { name: /học tiếp/i })).toBeInTheDocument();
  });

  it('vô hiệu hóa nút trong lúc chờ DELETE rồi mở lại sau khi xong', async () => {
    mockIndexGuide(2);
    confirmMocks.impl = vi.fn().mockResolvedValue(true);
    let rejectReset;
    mocks.resetGuideProgress.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectReset = reject; })
    );
    renderIndexRoutes();
    const btn = await screen.findByRole('button', { name: /làm lại từ đầu/i });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    await waitFor(() => expect(mocks.resetGuideProgress).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(btn).toBeDisabled());
    rejectReset(new Error('Lỗi mạng giả lập'));
    await waitFor(() => expect(btn).toBeEnabled());
    await waitFor(() => expect(mocks.notify).toHaveBeenCalledWith('Lỗi mạng giả lập', 'error'));
    expect(screen.getByRole('link', { name: /học tiếp/i })).toBeInTheDocument();
  });
});

describe('Bài 3 — Web 3 tầng có cân bằng tải (ALB + ASG)', () => {
  function renderConsoleIndex(initialEntry = '/learning/INF1003/guides') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function DestinationProbe() {
      const { pathname, search } = useLocation();
      return <div>Đi tới: {pathname}{search}</div>;
    }
    return render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route path="/learning/:courseCode/guides" element={<GuideIndexPage />} />
            <Route path="/learning/:courseCode/guides/:lessonId/:stepId" element={<DestinationProbe />} />
          </Routes>
        </QueryClientProvider>
      </MemoryRouter>
    );
  }

  function renderConsoleLesson(initialEntry = '/learning/INF1003/guides/bai-3/buoc-1') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route path="/learning/:courseCode/guides/:lessonId/:stepId" element={<GuideLessonPage />} />
            <Route path="/learning/:courseCode/guides" element={<div>Trang danh sách bài</div>} />
            <Route path="/learning/:courseCode" element={<div>Trang môn học</div>} />
          </Routes>
        </QueryClientProvider>
      </MemoryRouter>
    );
  }

  function mockBai3GuideAPIs(progress = { steps: {}, workdir: null }) {
    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      lessons: [
        { id: 'bai-1', title: 'Bài 1 — Dựng web 3 tầng trên AWS', progressVersion: 'cmd-be-first-v4', stepIds: ['buoc-1'], doneCount: 0 },
        { id: 'bai-2', title: 'Bài 2 — Triển khai ứng dụng bằng key', progressVersion: 'thi-gk-v1', stepIds: [], doneCount: 0 },
        {
          id: 'bai-3',
          title: BAI_3_LESSON.title,
          progressVersion: BAI_3_LESSON.progressVersion,
          stepIds: BAI_3_LESSON.steps.map((s) => s.id),
          doneCount: 0
        }
      ]
    });
    mocks.getGuideProgress.mockResolvedValue(progress);
    mocks.getLabResult.mockResolvedValue(null);
    mocks.saveGuideProgress.mockImplementation(async (_token, _course, _lesson, body) => ({
      stepId: body.stepId,
      done: body.done,
      workdir: ''
    }));
  }

  it('opens the 23-step Fargate guide with its source download and no lab result', async () => {
    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      lessons: [{
        id: BAI_4_LESSON.id, title: BAI_4_LESSON.title,
        progressVersion: BAI_4_LESSON.progressVersion,
        stepIds: BAI_4_LESSON.steps.map(step => step.id), doneCount: 0
      }]
    });
    mocks.getGuideProgress.mockResolvedValue({ steps: {}, workdir: null });
    const index = renderConsoleIndex();
    expect(await screen.findByText(BAI_4_LESSON.title)).toBeInTheDocument();
    expect(screen.getByText(/Đã xong 0\/23/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Bắt đầu' }));
    expect(await screen.findByText('Đi tới: /learning/INF1003/guides/bai-4/buoc-1')).toBeInTheDocument();
    index.unmount();
    const firstStep = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-1');
    expect(await screen.findByRole('link', { name: 'Tải mã nguồn ecs-alb-asg.zip' }))
      .toHaveAttribute('href', '/guides/inf1003/ecs-alb-asg.zip');
    expect(screen.getByRole('region', { name: /Sơ đồ Bài 4/ })).toHaveTextContent('bdu-svc-be');
    expect(screen.getByText(/1.4 Xác nhận PowerShell/)).toBeInTheDocument();
    expect(screen.getByText(/Test-Path/, { selector: 'code' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Cổng Frontend (FE_PORT)'), { target: { value: '3680' } });
    fireEvent.change(screen.getByLabelText('Cổng Backend (BE_PORT)'), { target: { value: '9680' } });
    const diagram = screen.getByRole('region', { name: /Sơ đồ Bài 4/ });
    expect(diagram).toHaveTextContent('Nginx :3680');
    expect(diagram).toHaveTextContent('FastAPI :9680');
    expect(diagram).toHaveTextContent('ALB nội bộ :80');
    expect(BAI_4_LESSON.steps).toHaveLength(23);
    const branches = BAI_4_LESSON.steps.slice(11, 22);
    expect(branches[7].blocks[0].rows).toHaveLength(6);
    expect(JSON.stringify(branches)).toContain('HoTen_De02.pdf');
    for (const [index, source] of [[9, '{{CM_SUBNET_GLOB}}'], [10, '{{DN_SUBNET_GLOB}}']]) {
      const command = branches[index].blocks.find(block => block.type === 'code');
      expect(command.text).toContain(source);
      expect(command.text).toContain('%{remote_ip}');
      expect(command.text).toContain('%{http_code}');
    }
    expect(BAI_4_LESSON.deriveVars({ PEER_FE_IP: '10.42.11.25' }).PEER_ERROR).toBe('');
    expect(BAI_4_LESSON.deriveVars({ PEER_FE_IP: '10.42.1.25' }).PEER_ERROR).toBeTruthy();
    for (const step of BAI_4_LESSON.steps) {
      expect(step.goal).toBeTruthy();
      expect(step.expect.length).toBeGreaterThan(0);
      expect(step.errors.length).toBeGreaterThan(0);
    }
    firstStep.unmount();
    const build = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-2');
    expect(await screen.findByText(/listen 3680;/, { selector: 'code' })).toHaveTextContent('EXPOSE 9680');
    fireEvent.change(screen.getByLabelText('Cổng Backend (BE_PORT)'), { target: { value: '65536' } });
    expect(screen.getByText(/Sửa BE_PORT/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Cổng Backend (BE_PORT)'), { target: { value: '9680' } });
    build.unmount();
    const peer = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-21');
    fireEvent.change(await screen.findByLabelText(/IPv4 riêng của task Frontend/), { target: { value: '10.42.11.25' } });
    expect(screen.getByText(/10.42.11.25:3680/, { selector: 'code' })).toBeInTheDocument();
    peer.unmount();
    const network = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-3');
    expect(await screen.findByRole('button', { name: 'Sao chép VPC only' })).toBeInTheDocument();
    const subnetTable = screen.getByText('Tên subnet').closest('table');
    expect(subnetTable.querySelectorAll('tbody tr')).toHaveLength(6);
    expect(subnetTable).toHaveTextContent('bdu-db-b');
    expect(screen.getByRole('button', { name: 'Sao chép 10.42.10.0/24' })).toBeInTheDocument();
    network.unmount();
    const groups = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-4');
    const sg = (await screen.findByText('Inbound Type / Port')).closest('table');
    expect(sg.querySelectorAll('tbody tr')).toHaveLength(5);
    for (const name of ['bdu-sg-public-alb', 'bdu-sg-fe', 'bdu-sg-internal-alb', 'bdu-sg-be', 'bdu-sg-db']) {
      expect(sg).toHaveTextContent(name);
    }
    expect(sg).toHaveTextContent('3680');
    expect(sg).toHaveTextContent('9680');
    groups.unmount();
    const lb = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-7');
    const targets = (await screen.findByText('BE (Backend)')).closest('table');
    expect(targets).toHaveTextContent('IP addresses');
    expect(targets).toHaveTextContent('/api/health');
    expect(screen.getByText('ALB nội bộ (BE)').closest('table')).toHaveTextContent('bdu-app-a');
    fireEvent.change(screen.getByLabelText('DNS của ALB nội bộ (bdu-alb-be)'), {
      target: { value: 'http://internal-bdu-be.ap-southeast-1.elb.amazonaws.com/' }
    });
    fireEvent.change(screen.getByLabelText('DNS của ALB công khai (bdu-alb-fe)'), {
      target: { value: 'http://bdu-alb-fe-123.ap-southeast-1.elb.amazonaws.com/' }
    });
    lb.unmount();
    const tasks = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-8');
    expect(await screen.findByRole('button', { name: 'Sao chép http://internal-bdu-be.ap-southeast-1.elb.amazonaws.com' })).toBeInTheDocument();
    const taskJson = () => [...tasks.container.querySelectorAll('pre code')].map(node => node.textContent).join('\n');
    expect(screen.getByText('Kiểm tra nhóm log trước khi dùng JSON')).toBeInTheDocument();
    expect(taskJson().match(/"awslogs-group": "\/ecs\/bdu-bai4"/g)).toHaveLength(2);
    expect(taskJson()).toContain('/bdu-be:latest');
    expect(taskJson()).toContain('/bdu-fe:latest');
    expect(taskJson()).toContain('"DB_NAME", "value": "todo_db"');
    const dbNameInput = screen.getByLabelText('Tên database (DB_NAME)');
    fireEvent.change(dbNameInput, { target: { value: 'bad-db!' } });
    expect(taskJson()).not.toContain('/bdu-be:latest');
    fireEvent.change(dbNameInput, { target: { value: 'todo_db_7' } });
    expect(taskJson()).toContain('"DB_NAME", "value": "todo_db_7"');
    expect(taskJson()).toContain('"S3_PREFIX", "value": "images/"');
    const prefix = screen.getByLabelText('Thư mục ảnh trên S3 (S3_PREFIX)');
    fireEvent.change(prefix, { target: { value: 'uploads/*' } });
    expect(taskJson()).not.toContain('/bdu-be:latest');
    fireEvent.change(prefix, { target: { value: '/uploads/2026' } });
    expect(taskJson()).toContain('"S3_PREFIX", "value": "uploads/2026/"');
    tasks.unmount();
    const rdsStep = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-5');
    expect(await screen.findByLabelText('Tên database (DB_NAME)')).toHaveValue('todo_db_7');
    expect(rdsStep.container.textContent).toContain('todo_db_7');
    rdsStep.unmount();
    const cwStep = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-11');
    expect(await screen.findByRole('heading', { name: 'Cấu hình CloudWatch Alarm & Auto Scaling' })).toBeInTheDocument();
    for (const token of ['bdu-fe-cpu-high', 'bdu-fe-cpu-low', 'bdu-be-cpu-high', 'bdu-be-cpu-low', 'fe-scale-out', 'fe-scale-in', 'be-scale-out', 'be-scale-in']) {
      expect(cwStep.container.textContent).toContain(token);
    }
    cwStep.unmount();
    const policy = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-6');
    await screen.findByLabelText('Thư mục ảnh trên S3 (S3_PREFIX)');
    expect(policy.container.textContent).toContain('/uploads/2026/*');
    policy.unmount();
    renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-10');
    await screen.findByLabelText('DNS công khai của ALB Frontend');
    for (const path of ['/', '/api/health', '/api/todos', '/api/images']) {
      expect(screen.getByRole('button', {
        name: `Sao chép http://bdu-alb-fe-123.ap-southeast-1.elb.amazonaws.com${path}`
      })).toBeInTheDocument();
    }
    expect(mocks.getLabResult).not.toHaveBeenCalled();
  });

  it('orders Bài 1, Bài 2, Bài 3 on GuideIndexPage and opens Bài 3 without OS dialog', async () => {
    mockBai3GuideAPIs();
    renderConsoleIndex();
    const titles = (await screen.findAllByRole('heading', { level: 2 })).map((el) => el.textContent);
    expect(titles).toEqual([
      'Bài 1 — Dựng web 3 tầng trên AWS',
      'Bài 2 — Triển khai ứng dụng bằng key',
      BAI_3_LESSON.title
    ]);

    const startLinks = screen.getAllByRole('link', { name: 'Bắt đầu' });
    fireEvent.click(startLinks[1]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Đi tới: /learning/INF1003/guides/bai-3/buoc-1')).toBeInTheDocument();
  });

  it('resetting Bài 3 clears saved quick vars and uses non-CloudShell confirm & redirect', async () => {
    const varsKey = `bdu:guide-vars:24050001:INF1003:bai-3:${BAI_3_LESSON.progressVersion}`;
    window.localStorage.setItem(varsKey, JSON.stringify({ RDS_HOST: 'db.test' }));
    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      lessons: [
        { id: 'bai-3', title: BAI_3_LESSON.title, progressVersion: BAI_3_LESSON.progressVersion, stepIds: ['buoc-1'], doneCount: 2 }
      ]
    });
    const ask = vi.fn().mockResolvedValue(true);
    confirmMocks.impl = ask;
    mocks.resetGuideProgress.mockResolvedValue({ reset: true, deletedSteps: 2, deletedResult: 0 });

    renderConsoleIndex();
    fireEvent.click(await screen.findByRole('button', { name: 'Làm lại từ đầu' }));
    await waitFor(() => expect(mocks.resetGuideProgress).toHaveBeenCalledWith('test-token', 'INF1003', 'bai-3'));
    expect(ask.mock.calls[0][0].message).not.toMatch(/CloudShell/i);
    expect(window.localStorage.getItem(varsKey)).toBeNull();
    expect(await screen.findByText('Đi tới: /learning/INF1003/guides/bai-3/buoc-1')).toBeInTheDocument();
    expect(mocks.notify).toHaveBeenCalledWith(expect.not.stringMatching(/CloudShell/i), 'success');
  });

  it('renders BlockTable, BlockList and BlockArchitecture with clean inline code (no inline copy buttons by default)', () => {
    renderWithClient(
      <>
        <BlockRenderer
          block={{
            type: 'table',
            title: 'Bảng SG',
            headers: ['Security Group', 'Port'],
            rows: [['`bdu-sg-be`', 'TCP `8000`']]
          }}
          workdir=""
        />
        <BlockRenderer
          block={{
            type: 'list',
            ordered: true,
            title: 'Danh sách',
            items: [{ text: 'Chọn VPC `bdu-vpc`', subitems: ['Subnet `bdu-be-a`'] }]
          }}
          workdir=""
        />
        <BlockRenderer block={{ type: 'architecture' }} workdir="" />
      </>
    );

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByText('bdu-sg-be')[0].tagName).toBe('CODE');
    expect(screen.getByText('8000').tagName).toBe('CODE');
    expect(screen.getByRole('region', { name: /Sơ đồ kiến trúc 3 tầng/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sao chép/i })).not.toBeInTheDocument();
  });

  it('switches BlockCodeTabs between Windows CMD and Git Bash and copies active tab command', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } });
    const tabsBlock = {
      type: 'code-tabs',
      title: 'Chọn terminal',
      tabs: [
        {
          id: 'win-cmd',
          label: 'Windows · CMD',
          code: { lang: 'cmd', label: 'CMD', copyLabel: 'Sao chép lệnh CMD', text: 'icacls "key.pem" /inheritance:r' }
        },
        {
          id: 'unix-bash',
          label: 'Git Bash / macOS / Linux',
          code: { lang: 'bash', label: 'Bash', copyLabel: 'Sao chép lệnh Bash', text: 'chmod 400 "key.pem"' }
        }
      ]
    };
    renderWithClient(<BlockRenderer block={tabsBlock} workdir="" vars={{}} usesLabResult={false} />);

    expect(screen.getByRole('tabpanel')).toHaveTextContent('icacls');
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép lệnh CMD' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('icacls')));

    fireEvent.click(screen.getByRole('tab', { name: 'Git Bash / macOS / Linux' }));
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('/inheritance:r');
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép lệnh Bash' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('chmod 400')));
  });

  it('opens Bài 3 step 1 without calling getLabResult and advances to step 2', async () => {
    mockBai3GuideAPIs();
    renderConsoleLesson('/learning/INF1003/guides/bai-3/buoc-1');
    expect(await screen.findByText('CHẶNG 1/27')).toBeInTheDocument();
    expect(screen.getByText('AWS Console · Singapore (ap-southeast-1)')).toBeInTheDocument();
    expect(mocks.getLabResult).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Tôi đã hoàn thành · Sang bước 2/ }));
    await waitFor(() => expect(mocks.saveGuideProgress).toHaveBeenCalledWith(
      'test-token', 'INF1003', 'bai-3', expect.objectContaining({ stepId: 'buoc-1', done: true })
    ));
    expect(await screen.findByText('CHẶNG 2/27')).toBeInTheDocument();
  });

  it('copies inline resource names, CIDRs and nested values without a copy icon', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } });
    mockBai3GuideAPIs();
    const page = renderConsoleLesson('/learning/INF1003/guides/bai-3/buoc-2');
    await screen.findByText('CHẶNG 2/27');
    for (const value of ['bdu-vpc', '10.0.0.0/16', '10.0.1.0/24', 'bdu-public-b', 'bdu-three-tier-alb']) {
      const button = screen.getAllByRole('button', { name: `Sao chép ${value}` })[0];
      expect(button.textContent).toBe(value);
      fireEvent.click(button.querySelector('code'));
      await waitFor(() => expect(button).toHaveClass('is-done'));
      expect(writeText).toHaveBeenLastCalledWith(value);
    }
    page.unmount();
    renderConsoleLesson('/learning/INF1003/guides/bai-3/buoc-8');
    await screen.findByText('CHẶNG 8/27');
    expect(screen.getByText('Chọn phiên bản Ubuntu cho cả BE và FE')).toBeInTheDocument();
    expect(screen.getByText('26.04 LTS')).toBeInTheDocument();
    expect(screen.getAllByText('Ubuntu Server 24.04 LTS')).toHaveLength(2);
    for (const name of ['bdu-fe-ec2', 'bdu-be-ec2', 'bdu-sg-fe', 'bdu-fe-role', 'bdu-be-role']) {
      const button = screen.getAllByRole('button', { name: `Sao chép ${name}` })[0];
      fireEvent.click(button);
      await waitFor(() => expect(button).toHaveClass('is-done'));
      expect(writeText).toHaveBeenLastCalledWith(name);
    }
  });

  it('creates IAM and ALB before pure-SSM EC2 templates and passes saved values to install, launch templates and test URLs', async () => {
    const varsKey = `bdu:guide-vars:24050001:INF1003:bai-3:${BAI_3_LESSON.progressVersion}`;
    window.localStorage.removeItem(varsKey);
    mockBai3GuideAPIs();
    const open = async (number) => {
      const page = renderConsoleLesson(`/learning/INF1003/guides/bai-3/buoc-${number}`);
      await screen.findByText(`CHẶNG ${number}/27`);
      return page;
    };
    const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

    const iam = await open(6);
    fill('Tên S3 Bucket chứa mã nguồn (SRC_S3_BUCKET)', 'bdu-src-code-777');
    fill('Tên S3 Bucket chứa ảnh minh chứng (S3_BUCKET — tùy chọn)', 'bdu-todo-images-888');
    expect(screen.getAllByText('AmazonS3ReadOnlyAccess').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/bdu-(fe|be)-src-read/)).not.toBeInTheDocument();
    expect(screen.getByText(/"arn:aws:s3:::bdu-todo-images-888"/)).toBeInTheDocument();
    fill('Thư mục ảnh (S3_PREFIX)', '/minh-chung/2026');
    expect(screen.getByText(/bdu-todo-images-888\/minh-chung\/2026\/\*/)).toBeInTheDocument();
    iam.unmount();

    const alb = await open(7);
    fill('DNS của ALB nội bộ (bdu-alb-be)', 'http://internal-bdu-alb-be-999.ap-southeast-1.elb.amazonaws.com/');
    fill('DNS của ALB công khai (bdu-alb-fe)', 'http://bdu-alb-fe-999.ap-southeast-1.elb.amazonaws.com/');
    alb.unmount();

    const install = await open(9);
    fill('Cổng Frontend (FE_PORT)', '3680');
    fill('Cổng Backend (BE_PORT)', '9680');
    const beManual = screen.getByText('9.2B · Cài Backend thủ công');
    const feManual = screen.getByText('9.3B · Cài Frontend thủ công');
    const beCommand = screen.getByText('nano /home/ubuntu/backend/.env');
    const feCheck = screen.getByText(/^9\.4 Trên bdu-fe-ec2/);
    expect(beCommand).not.toBeVisible();
    expect(feCheck).not.toBeVisible();
    fireEvent.click(beManual);
    expect(beCommand).toBeVisible();
    expect(feCheck).not.toBeVisible();
    fireEvent.click(beManual);
    fireEvent.click(feManual);
    expect(beCommand).not.toBeVisible();
    expect(feCheck).toBeVisible();
    fireEvent.click(feManual);
    expect(feCheck).not.toBeVisible();
    const scripts = BAI_3_LESSON.steps[8].blocks.flatMap(block => block.blocks ?? [])
      .filter(block => block.lang === 'bash').map(block => block.text);
    const lessonText = JSON.stringify(BAI_3_LESSON);
    expect(lessonText).not.toMatch(/~\/|\$HOME|Path\.home\(\)|--env-file \.env/);
    for (const app of ['backend', 'frontend']) {
      const dir = `/home/ubuntu/${app}`;
      expect(scripts).toContain(`nano ${dir}/.env`);
      expect(scripts.join('\n')).toContain(`mv "$src" "${dir}"`);
      expect(scripts.join('\n')).toContain(`docker build -t todo_${app} ${dir}`);
      expect(scripts.join('\n')).toContain(`--restart unless-stopped --env-file ${dir}/.env`);
    }
    const installers = scripts.filter(script => script.includes('awscli-exe-linux'));
    expect(installers).toHaveLength(2);
    for (const installer of [...installers, ...BAI_3_LESSON.steps[8].blocks.filter(block => block.collapseCode).map(block => block.text)]) {
      expect(installer).toContain('mktemp -d /home/ubuntu/.awscli.XXXXXXXX');
      expect(installer).not.toContain('/tmp/awscli.');
      expect(installer).toContain('unzip -q "$tmp/aws.zip" -d "$tmp" </dev/null');
      expect(installer).not.toMatch(/^sudo -iu ubuntu/m);
      expect(installer).toContain('install -y ca-certificates curl unzip nano python3');
      expect(installer).toContain('aws --version');
    }
    const builds = scripts.filter(text => text.includes('sudo docker build -t'));
    expect(builds).toHaveLength(2);
    for (const script of [...installers, ...builds]) {
      expect(script).toContain('set -e');
      expect(script).toContain('install -y docker.io docker-buildx');
      expect(script).toContain('sudo systemctl enable --now docker');
      expect(script).toContain('sudo docker info');
    }
    for (const script of builds) {
      expect(script.indexOf('sudo docker info')).toBeLessThan(script.indexOf('sudo docker build -t'));
      expect(script.indexOf('sudo docker build -t')).toBeLessThan(script.indexOf('sudo docker rm -f'));
    }
    for (const script of scripts.filter(text => text.includes('aws s3 cp'))) {
      expect(script).toContain('set -e');
      expect(script).toContain('for tool in aws unzip docker');
      expect(script).not.toContain('rm -rf ~/');
      expect(script).toContain('[ -f "$src/Dockerfile" ]');
      expect(script.indexOf('[ -f "$src/Dockerfile" ]')).toBeLessThan(script.indexOf('mv "$src"'));
    }
    expect(screen.getByText(/aws s3 cp s3:\/\/bdu-src-code-777\/backend\.zip/)).toBeInTheDocument();
    const quickFE = () => screen.queryByRole('button', { name: 'Sao chép lệnh cài nhanh Frontend' });
    const feScript = quickFE().closest('.guide-block-code').querySelector('code').textContent;
    expect(feScript).toContain('aws s3 cp s3://bdu-src-code-777/frontend.zip');
    expect(feScript).toContain('BACKEND_URL=http://internal-bdu-alb-be-999.ap-southeast-1.elb.amazonaws.com');
    expect(feScript).toContain('-p 3680:3680 todo_frontend');
    expect(feScript).toContain('http://127.0.0.1:3680/');
    expect(feScript).not.toMatch(/DB_PASSWORD|backend\.zip|\{\{[A-Z_]/);
    expect(feScript).toContain('[ "$status" = 200 ]');
    const checkFE = scripts.find(script => script.includes('Trang chủ FE: HTTP'));
    expect(feScript).toContain(checkFE.replaceAll('{{FE_PORT}}', '3680'));
    expect(checkFE).toContain('true unless-stopped');
    expect(checkFE).not.toContain('docker rm');
    expect(feScript.slice(feScript.indexOf('sudo docker run'))).not.toContain('docker rm');
    fill('Cổng Frontend (FE_PORT)', '65536');
    expect(quickFE()).toBeNull();
    fill('Cổng Frontend (FE_PORT)', '3680');
    fill('DNS của ALB nội bộ (bdu-alb-be)', '');
    expect(quickFE()).toBeNull();
    fill('DNS của ALB nội bộ (bdu-alb-be)', 'internal-bdu-alb-be-999.ap-southeast-1.elb.amazonaws.com');
    expect(quickFE()).toBeInTheDocument();
    expect(screen.getByText(/-p 9680:9680 todo_backend/)).toBeInTheDocument();
    const quick = () => screen.queryByRole('button', { name: 'Sao chép lệnh cài nhanh Backend' });
    expect(quick()).toBeNull();
    expect(screen.getByText(/S3_BUCKET=bdu-todo-images-888\s+S3_PREFIX=minh-chung\/2026\//)).toBeInTheDocument();
    fill('RDS Endpoint (DB_HOST)', 'http://bdu-db.xyz.ap-southeast-1.rds.amazonaws.com:3306/');
    fill('Master username (DB_USER)', 'admin');
    expect(quick()).toBeInTheDocument();
    const setup = () => quick().closest('.guide-block-code').querySelector('code').textContent;
    expect(setup()).toContain('DB_HOST=bdu-db.xyz.ap-southeast-1.rds.amazonaws.com');
    expect(setup()).toContain('DB_NAME=appdb');
    fill('Tên database (DB_NAME)', 'bad-db!');
    expect(quick()).toBeNull();
    fill('Tên database (DB_NAME)', 'todo_db_9');
    expect(quick()).toBeInTheDocument();
    expect(setup()).toContain('DB_NAME=todo_db_9');
    expect(setup()).toContain('S3_PREFIX=minh-chung/2026/');
    expect(setup()).toContain('getpass(');
    expect(setup()).toContain('S3_ENDPOINT_URL=https://s3.ap-southeast-1.amazonaws.com');
    expect(setup()).toContain('-p 9680:9680 todo_backend');
    fill('Thư mục ảnh (S3_PREFIX)', 'images/');
    expect(setup()).toContain('S3_PREFIX=images/');
    fill('Tên S3 Bucket chứa ảnh minh chứng (S3_BUCKET — tùy chọn)', 'bdu-src-code-777');
    expect(quick()).toBeNull();
    fill('Tên S3 Bucket chứa ảnh minh chứng (S3_BUCKET — tùy chọn)', '');
    expect(setup()).toContain('S3_BUCKET=\nS3_PREFIX=images/');
    install.unmount();

    const launch = await open(11);
    expect(screen.queryByText(/S3_BUCKET=/)).not.toBeInTheDocument();
    expect(screen.queryByText(/-p 9680:9680 todo_backend/)).not.toBeInTheDocument();
    expect(screen.queryByText(/User data|docker run|BACKEND_URL=/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('DNS của ALB nội bộ (bdu-alb-be)')).not.toBeInTheDocument();
    expect(screen.getByText(/11\.2 Tạo 2 Launch Template/)).toBeInTheDocument();
    launch.unmount();

    const appCheck = await open(14);
    expect(screen.getByRole('button', { name: 'Sao chép http://bdu-alb-fe-999.ap-southeast-1.elb.amazonaws.com/api/health' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/PEER_FE_IP/)).not.toBeInTheDocument();
    appCheck.unmount();
    for (let step = 15; step <= 22; step++) {
      const page = await open(step);
      expect(screen.queryByLabelText(/PEER_FE_IP/)).toBeNull();
      page.unmount();
    }
    const target = await open(23);
    const peerField = 'IPv4 riêng của Frontend (PEER_FE_IP)';
    fill(peerField, '10.0.10.25');
    target.unmount();
    const peerButton = pc => screen.queryByRole('button', { name: 'Sao chép lệnh cho ' + pc });
    const ping = pc => screen.queryByRole('button', { name: 'Sao chép lệnh ping cho ' + pc });
    const cm = await open(24);
    expect(ping('cm-pc').closest('.guide-block-code').querySelector('code').textContent).toBe('ping -4 -c 4 -W 2 10.0.10.25');
    expect(ping('dn-pc')).toBeNull();
    expect(peerButton('dn-pc')).toBeNull();
    expect(peerButton('cm-pc').closest('.guide-block-code').querySelector('code').textContent).toContain('http://10.0.10.25:3680/');
    fill(peerField, '10.0.20.20');
    expect(ping('cm-pc')).toBeNull();
    expect(peerButton('cm-pc')).toBeNull();
    fill(peerField, '10.0.11.104');
    const command = peerButton('cm-pc').closest('.guide-block-code').querySelector('code').textContent;
    expect(command).toContain('10.1.1.*');
    expect(command).toContain('meta-data/instance-id');
    expect(command).toContain('%{local_ip}');
    expect(command).toContain('%{remote_ip}');
    expect(command).toContain('head -c 600');
    cm.unmount();
    await open(25);
    expect(ping('dn-pc').closest('.guide-block-code').querySelector('code').textContent).toBe('ping -4 -c 4 -W 2 10.0.11.104');
    expect(ping('cm-pc')).toBeNull();
    expect(peerButton('cm-pc')).toBeNull();
    const dn = peerButton('dn-pc').closest('.guide-block-code').querySelector('code').textContent;
    expect(dn).toContain('10.2.1.*');
    expect(dn).toContain('http://10.0.11.104:3680/');
    const routes = BAI_3_LESSON.steps[21].blocks.find(b => b.title?.startsWith('2.2 ·')).rows;
    expect(routes).toHaveLength(6);
    for (const [branch, cidrVar] of [['cm', '{{CM_VPC_CIDR}}'], ['dn', '{{DN_VPC_CIDR}}']]) {
      expect(routes.filter(row => row[2].includes(branch + '-main')).map(row => row[1])).toEqual([
        '`{{VPC_CIDR}}`', '`' + cidrVar + '`', '`' + cidrVar + '`'
      ]);
    }
    window.localStorage.removeItem(varsKey);
  });

  it('uses a single zonal NAT, pure SSM without key pairs or SSH SG, and keeps the two public subnets', () => {
    const { steps } = BAI_3_LESSON;
    expect(JSON.stringify(BAI_3_LESSON)).not.toMatch(/bdu-nat-b|bdu-(fe|be)-template|bdu-key|bdu-sg-ssh-temp/);
    const tables = steps[2].blocks.filter((b) => b.type === 'table');
    expect(tables[0].rows[0][3]).toBe('`bdu-public-a`, `bdu-public-b`');
    expect(tables[1].rows).toHaveLength(1);
    expect(tables[2].rows.slice(0, 2).map((row) => row[1])).toEqual(Array(2).fill('`0.0.0.0/0` → `bdu-nat-a`'));
    expect(tables[2].rows[2][1]).not.toContain('bdu-nat-a');
    expect(steps[9].blocks.find((b) => b.type === 'table').rows.slice(0, 2)).toEqual([
      ['Instance nguồn', '`bdu-be-ec2`', '`bdu-fe-ec2`'],
      ['Image name', '`bdu-ami-be`', '`bdu-ami-fe`']
    ]);
    expect(steps[10].blocks[0].title).toContain('Available');
  });

  it('adaptLesson leaves BAI_3_LESSON untouched in local mode and covers all 27 separated steps', () => {
    expect(adaptLesson(BAI_3_LESSON, 'local', 'windows')).toBe(BAI_3_LESSON);
    expect(BAI_3_LESSON.steps).toHaveLength(27);
    expect(BAI_3_LESSON.steps.map((s) => s.id)).toEqual(
      Array.from({ length: 27 }, (_, index) => `buoc-${index + 1}`)
    );
    expect(BAI_3_LESSON.steps.slice(4, 12).map((s) => s.title)).toEqual([
      'Tạo RDS MySQL riêng tư (bdu-db)',
      'Tạo S3 mã nguồn, IAM Role cho EC2 & S3 ảnh tùy chọn',
      'Tạo Target Group và 2 ALB',
      'Tạo 2 EC2 mẫu thuần SSM (bdu-fe-ec2, bdu-be-ec2)',
      'Cài đặt Backend & Frontend qua SSM Session Manager',
      'Tạo 2 AMI (bdu-ami-be & bdu-ami-fe)',
      'Kiểm tra AMI, dọn máy mẫu và tạo 2 Launch Template',
      'Tạo 2 Auto Scaling Group (bdu-asg-be & bdu-asg-fe)'
    ]);
  });

  it('supports quick src1..src13 selection and manual port overrides in Bài 3 and Bài 4', async () => {
    expect(INF1003_SOURCE_PRESETS).toHaveLength(14);
    const srcPresets = INF1003_SOURCE_PRESETS.filter((item) => item.id !== 'default');
    expect(srcPresets).toHaveLength(13);
    for (const preset of srcPresets) {
      expect(preset.driveUrl).toMatch(/^https:\/\/drive\.google\.com\/drive\/folders\/[A-Za-z0-9_-]{33}$/);
      expect(Number(preset.fePort)).toBeGreaterThanOrEqual(4000);
      expect(Number(preset.bePort)).toBeGreaterThanOrEqual(7000);
    }

    const b3Key = `bdu:guide-vars:24050001:INF1003:bai-3:${BAI_3_LESSON.progressVersion}`;
    const b4Key = `bdu:guide-vars:24050001:INF1003:bai-4:${BAI_4_LESSON.progressVersion}`;
    window.localStorage.removeItem(b3Key);
    window.localStorage.removeItem(b4Key);

    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      courseCode: 'INF1003',
      lessons: [
        { id: 'bai-3', title: BAI_3_LESSON.title, progressVersion: BAI_3_LESSON.progressVersion, stepIds: BAI_3_LESSON.steps.map((s) => s.id), doneCount: 0 },
        { id: 'bai-4', title: BAI_4_LESSON.title, progressVersion: BAI_4_LESSON.progressVersion, stepIds: BAI_4_LESSON.steps.map((s) => s.id), doneCount: 0 }
      ]
    });
    mocks.getGuideProgress.mockResolvedValue({ steps: {}, workdir: '' });

    const renderLesson = (path) => renderWithClient(
      <Routes>
        <Route path="/learning/:courseCode/guides/:lessonId/:stepId" element={<GuideLessonPage />} />
      </Routes>,
      [path]
    );

    // Bài 3: click src6 -> updates inputs, diagram, and Drive link; then manually override FE_PORT
    const b3 = renderLesson('/learning/INF1003/guides/bai-3/buoc-1');
    const src6Btn = await screen.findByRole('button', { name: /src6\s*4620\/7620/i });
    fireEvent.click(src6Btn);
    expect(src6Btn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Cổng Frontend (FE_PORT)')).toHaveValue('4620');
    expect(screen.getByLabelText('Cổng Backend (BE_PORT)')).toHaveValue('7620');
    expect(screen.getByRole('link', { name: /Mở Drive src6/i })).toHaveAttribute(
      'href',
      'https://drive.google.com/drive/folders/1gaw3PaXuq-M7xaUzBhJrhfsPmKeyZr_B'
    );
    const b3Arch = screen.getByRole('region', { name: /Sơ đồ kiến trúc 3 tầng/i });
    expect(b3Arch).toHaveTextContent(':4620');
    expect(b3Arch).toHaveTextContent(':7620');

    // Manual override while keeping src6 selected
    fireEvent.change(screen.getByLabelText('Cổng Frontend (FE_PORT)'), { target: { value: '4699' } });
    expect(screen.getByText(/Đang dùng cổng tùy chỉnh \(4699\/7620\)/)).toBeInTheDocument();
    expect(b3Arch).toHaveTextContent(':4699');
    fireEvent.click(screen.getByRole('button', { name: /Khôi phục cổng src6/i }));
    expect(screen.getByLabelText('Cổng Frontend (FE_PORT)')).toHaveValue('4620');
    b3.unmount();

    // Bài 4: click src7 -> shows keep-alive note, updates diagram & Step 2 script, supports manual override & reset to default
    const b4 = renderLesson('/learning/INF1003/guides/bai-4/buoc-2');
    const src7Btn = await screen.findByRole('button', { name: /src7\s*4710\/7710/i });
    fireEvent.click(src7Btn);
    expect(screen.getByLabelText('Cổng Frontend (FE_PORT)')).toHaveValue('4710');
    expect(screen.getByLabelText('Cổng Backend (BE_PORT)')).toHaveValue('7710');
    expect(screen.getByText(/--timeout-keep-alive 65/)).toBeInTheDocument();
    expect(screen.getByText(/listen 4710;/, { selector: 'code' })).toHaveTextContent('EXPOSE 7710');

    // Manual override on BE_PORT
    fireEvent.change(screen.getByLabelText('Cổng Backend (BE_PORT)'), { target: { value: '7999' } });
    expect(screen.getByText(/listen 4710;/, { selector: 'code' })).toHaveTextContent('EXPOSE 7999');

    // Reset to default
    fireEvent.click(screen.getByRole('button', { name: /Mặc định\s*80\/8000/i }));
    expect(screen.getByLabelText('Cổng Frontend (FE_PORT)')).toHaveValue('');
    expect(screen.getByLabelText('Cổng Backend (BE_PORT)')).toHaveValue('');
    expect(screen.getByText(/listen 80;/, { selector: 'code' })).toHaveTextContent('EXPOSE 8000');
    b4.unmount();

    window.localStorage.removeItem(b3Key);
    window.localStorage.removeItem(b4Key);
  });

  it('always allows configuring VPC and subnet CIDRs in Bài 3 and Bài 4 with auto-derivation and validation', async () => {
    const b3Key = `bdu:guide-vars:24050001:INF1003:bai-3:${BAI_3_LESSON.progressVersion}`;
    const b4Key = `bdu:guide-vars:24050001:INF1003:bai-4:${BAI_4_LESSON.progressVersion}`;
    window.localStorage.removeItem(b3Key);
    window.localStorage.removeItem(b4Key);

    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      courseCode: 'INF1003',
      lessons: [
        { id: 'bai-3', title: BAI_3_LESSON.title, progressVersion: BAI_3_LESSON.progressVersion, stepIds: BAI_3_LESSON.steps.map((s) => s.id), doneCount: 0 },
        { id: 'bai-4', title: BAI_4_LESSON.title, progressVersion: BAI_4_LESSON.progressVersion, stepIds: BAI_4_LESSON.steps.map((s) => s.id), doneCount: 0 }
      ]
    });
    mocks.getGuideProgress.mockResolvedValue({ steps: {}, workdir: '' });

    const renderLesson = (path) => renderWithClient(
      <Routes>
        <Route path="/learning/:courseCode/guides/:lessonId/:stepId" element={<GuideLessonPage />} />
      </Routes>,
      [path]
    );

    // Bài 3 Step 2: change main VPC CIDR -> all 8 subnets auto-derive; override one subnet individually
    const b3 = renderLesson('/learning/INF1003/guides/bai-3/buoc-2');
    const openNetConfig = async () => {
      const summary = await screen.findByText('Tùy chỉnh IP VPC & Subnet');
      fireEvent.click(summary);
    };
    await openNetConfig();
    const vpcInput = await screen.findByLabelText(/VPC chính/i);
    fireEvent.change(vpcInput, { target: { value: '10.50.0.0/16' } });
    expect(screen.getAllByRole('button', { name: 'Sao chép 10.50.0.0/16' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Sao chép 10.50.10.0/24' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sao chép 10.50.31.0/24' })).toBeInTheDocument();

    const feAInput = screen.getByLabelText(/bdu-fe-a/i, { selector: 'input' });
    fireEvent.change(feAInput, { target: { value: '10.50.100.0/24' } });
    expect(screen.getByRole('button', { name: 'Sao chép 10.50.100.0/24' })).toBeInTheDocument();

    // Outside VPC -> shows inline validation error and keeps auto-derived fallback
    fireEvent.change(feAInput, { target: { value: '10.99.10.0/24' } });
    expect(screen.getByText(/nằm ngoài VPC 10\.50\.0\.0\/16/i)).toBeInTheDocument();
    fireEvent.change(feAInput, { target: { value: '10.50.100.0/24' } });

    // Customize Cà Mau peering VPC & subnet
    fireEvent.change(screen.getByLabelText(/VPC Cà Mau/i, { selector: 'input' }), { target: { value: '10.61.0.0/16' } });
    fireEvent.change(screen.getByLabelText(/cm-subnet/i, { selector: 'input' }), { target: { value: '10.61.5.0/24' } });
    b3.unmount();

    // Bài 3 Step 24: peering bash script & PEER_FE_IP validation reflect custom VPC & subnets
    const b3Peer = renderLesson('/learning/INF1003/guides/bai-3/buoc-24');
    const peerInput = await screen.findByLabelText(/IPv4 riêng của Frontend/i);
    expect(peerInput).toHaveAttribute('placeholder', '10.50.100.25');
    fireEvent.change(peerInput, { target: { value: '10.50.100.42' } });
    const cmBtn = screen.getByRole('button', { name: 'Sao chép lệnh cho cm-pc' });
    const cmCode = cmBtn.closest('.guide-block-code').querySelector('code').textContent;
    expect(cmCode).toContain('10.61.5.*');
    expect(cmCode).toContain('http://10.50.100.42:80/');

    // Reset back to default
    await openNetConfig();
    fireEvent.click(screen.getByRole('button', { name: /Khôi phục IP mặc định/i }));
    expect(screen.getByLabelText(/VPC chính/i)).toHaveValue('');
    b3Peer.unmount();

    // Bài 4 Step 1 & Step 3: customize VPC CIDR -> updates architecture diagram and subnet table
    const b4 = renderLesson('/learning/INF1003/guides/bai-4/buoc-1');
    await openNetConfig();
    const b4Vpc = await screen.findByLabelText(/VPC chính/i);
    fireEvent.change(b4Vpc, { target: { value: '172.16.0.0/16' } });
    const b4Arch = screen.getByRole('region', { name: /Sơ đồ Bài 4/i });
    expect(b4Arch).toHaveTextContent('172.16.0.0/16');
    expect(b4Arch).toHaveTextContent('172.16.10.0/24');
    b4.unmount();

    const b4Net = renderLesson('/learning/INF1003/guides/bai-4/buoc-3');
    expect((await screen.findAllByRole('button', { name: 'Sao chép 172.16.0.0/16' })).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Sao chép 172.16.21.0/24' })).toBeInTheDocument();
    b4Net.unmount();

    window.localStorage.removeItem(b3Key);
    window.localStorage.removeItem(b4Key);
  });

  it('switches AWS region in Bài 3 (e.g. ap-southeast-2) and syncs platform label, diagram, AZs, backend .env, peering and cleanup steps', async () => {
    const regionKey = `bdu:guide-region:24050001:INF1003:bai-3:${BAI_3_LESSON.progressVersion}`;
    const varsKey = `bdu:guide-vars:24050001:INF1003:bai-3:${BAI_3_LESSON.progressVersion}`;
    window.localStorage.removeItem(regionKey);
    window.localStorage.removeItem(varsKey);
    mockBai3GuideAPIs();

    const step1 = renderConsoleLesson('/learning/INF1003/guides/bai-3/buoc-1');
    expect(await screen.findByText('AWS Console · Singapore (ap-southeast-1)')).toBeInTheDocument();
    const regionSelect = screen.getByRole('combobox', { name: 'Vùng AWS' });
    expect(regionSelect).toHaveValue('ap-southeast-1');
    fireEvent.change(regionSelect, { target: { value: 'ap-southeast-2' } });
    expect(regionSelect).toHaveValue('ap-southeast-2');
    expect(window.localStorage.getItem(regionKey)).toBe('ap-southeast-2');
    expect(screen.getByText('AWS Console · Sydney (ap-southeast-2)')).toBeInTheDocument();
    const arch = screen.getByRole('region', { name: /Sơ đồ kiến trúc 3 tầng/i });
    expect(arch).toHaveTextContent('ap-southeast-2');
    expect(arch).toHaveTextContent('Sydney');
    expect(arch).toHaveTextContent('ap-southeast-2a');
    expect(arch).toHaveTextContent('ap-southeast-2b');
    step1.unmount();

    const step2 = renderConsoleLesson('/learning/INF1003/guides/bai-3/buoc-2');
    await screen.findByText('CHẶNG 2/27');
    expect(screen.getAllByRole('button', { name: 'Sao chép ap-southeast-2a' }).length).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByRole('button', { name: 'Sao chép ap-southeast-2b' }).length).toBeGreaterThanOrEqual(4);
    fireEvent.click(screen.getByText('Tùy chỉnh IP VPC & Subnet'));
    const netRegionSelect = await screen.findByLabelText('Vùng AWS (Region) cho toàn bài');
    expect(netRegionSelect).toHaveValue('ap-southeast-2');
    step2.unmount();

    const step9 = renderConsoleLesson('/learning/INF1003/guides/bai-3/buoc-9');
    await screen.findByText('CHẶNG 9/27');
    fireEvent.change(screen.getByLabelText('Tên S3 Bucket chứa mã nguồn (SRC_S3_BUCKET)'), { target: { value: 'bdu-src-syd-123' } });
    fireEvent.change(screen.getByLabelText('RDS Endpoint (DB_HOST)'), { target: { value: 'bdu-db.xyz.ap-southeast-2.rds.amazonaws.com' } });
    fireEvent.change(screen.getByLabelText('Master username (DB_USER)'), { target: { value: 'admin' } });
    const quickBtn = screen.getByRole('button', { name: 'Sao chép lệnh cài nhanh Backend' });
    const quickCode = quickBtn.closest('.guide-block-code').querySelector('code').textContent;
    expect(quickCode).toContain('AWS_REGION=ap-southeast-2');
    expect(quickCode).toContain('S3_ENDPOINT_URL=https://s3.ap-southeast-2.amazonaws.com');
    expect(screen.getByLabelText('RDS Endpoint (DB_HOST)')).toHaveAttribute('placeholder', 'bdu-db.xxxxxx.ap-southeast-2.rds.amazonaws.com');
    step9.unmount();

    const step16 = renderConsoleLesson('/learning/INF1003/guides/bai-3/buoc-16');
    await screen.findByText('CHẶNG 16/27');
    expect(screen.getByRole('button', { name: 'Sao chép ap-southeast-2a' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sao chép ap-southeast-2b' })).toBeInTheDocument();
    step16.unmount();

    const step27 = renderConsoleLesson('/learning/INF1003/guides/bai-3/buoc-27');
    await screen.findByText('CHẶNG 27/27');
    expect(screen.getByText(/Xóa đúng Region Sydney/)).toBeInTheDocument();
    expect(screen.getByText(/trong Region ap-southeast-2\./)).toBeInTheDocument();
    step27.unmount();

    window.localStorage.removeItem(regionKey);
    window.localStorage.removeItem(varsKey);
  });

  it('switches AWS region in Bài 4 (e.g. ap-southeast-2) and syncs console links, PowerShell, ECR URI, awslogs-region and AZs', async () => {
    const regionKey = `bdu:guide-region:24050001:INF1003:bai-4:${BAI_4_LESSON.progressVersion}`;
    const varsKey = `bdu:guide-vars:24050001:INF1003:bai-4:${BAI_4_LESSON.progressVersion}`;
    window.localStorage.removeItem(regionKey);
    window.localStorage.removeItem(varsKey);
    mocks.getCourseGuide.mockResolvedValue({
      enabled: true,
      courseCode: 'INF1003',
      lessons: [
        { id: 'bai-4', title: BAI_4_LESSON.title, progressVersion: BAI_4_LESSON.progressVersion, stepIds: BAI_4_LESSON.steps.map((s) => s.id), doneCount: 0 }
      ]
    });
    mocks.getGuideProgress.mockResolvedValue({ steps: {}, workdir: '' });

    const step1 = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-1');
    expect(await screen.findByText('AWS Console · Singapore (ap-southeast-1) · Windows PowerShell')).toBeInTheDocument();
    const select = screen.getByRole('combobox', { name: 'Vùng AWS' });
    fireEvent.change(select, { target: { value: 'ap-southeast-2' } });
    expect(screen.getByText('AWS Console · Sydney (ap-southeast-2) · Windows PowerShell')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'AWS Console Sydney' })).toHaveAttribute(
      'href',
      'https://ap-southeast-2.console.aws.amazon.com/console/home?region=ap-southeast-2'
    );
    expect(screen.getByText(/\$env:AWS_REGION = 'ap-southeast-2'/)).toBeInTheDocument();
    const arch = screen.getByRole('region', { name: /Sơ đồ Bài 4/i });
    expect(arch).toHaveTextContent('Sydney');
    expect(arch).toHaveTextContent('ap-southeast-2a và ap-southeast-2b');
    step1.unmount();

    const step8 = renderConsoleLesson('/learning/INF1003/guides/bai-4/buoc-8');
    await screen.findByText('CHẶNG 8/23');
    const beJsonBtn = screen.getByRole('button', { name: 'Sao chép JSON BE' });
    const beJson = beJsonBtn.closest('.guide-block-code').querySelector('code').textContent;
    expect(beJson).toContain('.dkr.ecr.ap-southeast-2.amazonaws.com/bdu-be:latest');
    expect(beJson).toContain('"awslogs-region": "ap-southeast-2"');
    const feJsonBtn = screen.getByRole('button', { name: 'Sao chép JSON FE' });
    const feJson = feJsonBtn.closest('.guide-block-code').querySelector('code').textContent;
    expect(feJson).toContain('.dkr.ecr.ap-southeast-2.amazonaws.com/bdu-fe:latest');
    expect(feJson).toContain('"awslogs-region": "ap-southeast-2"');
    step8.unmount();

    window.localStorage.removeItem(regionKey);
    window.localStorage.removeItem(varsKey);
  });
});
