import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  answerPracticeQuestion,
  getPracticeBankQuestions,
  getPracticeBankSummary,
  resetPracticeProgress,
  startPracticeMockExam,
  submitPracticeMockExam,
  togglePracticeBookmark
} from '../../../api/practice-bank.js';
import { useAuth, useToasts } from '../../../app/providers.jsx';
import { useConfirm } from '../../../components/feedback/ConfirmDialog.jsx';
import PracticeChapterGrid from './PracticeChapterGrid.jsx';
import PracticeExamSummary from './PracticeExamSummary.jsx';
import PracticeRunner from './PracticeRunner.jsx';
import { inf1073Summary } from './inf1073.js';
import './practice-bank.css';

const DISCLAIMER_STORAGE_PREFIX = 'bdu_practice_disclaimer_ack_v1';

export function buildPracticeDisclaimerKey(mssv, courseCode) {
  const cleanUser = String(mssv || 'guest').trim().toUpperCase();
  const cleanCourse = String(courseCode || '').trim().toUpperCase();
  return `${DISCLAIMER_STORAGE_PREFIX}:${cleanUser}:${cleanCourse}`;
}

function readPracticeDisclaimerAck(mssv, courseCode) {
  try {
    return window.localStorage.getItem(buildPracticeDisclaimerKey(mssv, courseCode)) === '1';
  } catch {
    return false;
  }
}

function writePracticeDisclaimerAck(mssv, courseCode) {
  try {
    window.localStorage.setItem(buildPracticeDisclaimerKey(mssv, courseCode), '1');
  } catch {
    // Bỏ qua lỗi lưu trữ trong chế độ ẩn danh hoặc hạn ngạch trình duyệt.
  }
}

export default function PracticeBankPage() {
  const { courseCode } = useParams();
  if (courseCode?.toUpperCase() !== 'INF1073') return <ActivePracticeBankPage />;

  const courseUrl = '/learning/INF1073';
  return (
    <section className="clay-pb-scope clay-pb-page">
      <nav className="clay-pb-breadcrumb" aria-label="Đường dẫn phòng ôn tập">
        <Link className="clay-pb-breadcrumb-link" to="/learning">Kho Tài Liệu</Link>
        <span aria-hidden="true">/</span>
        <Link className="clay-pb-breadcrumb-link" to={courseUrl}>INF1073</Link>
        <span aria-hidden="true">/</span>
        <span>Phòng Ôn Tập Trắc Nghiệm</span>
      </nav>
      <PracticeChapterGrid summary={inf1073Summary} simulationPath="/learning/mo-phong" />
    </section>
  );
}

function ActivePracticeBankPage() {
  const { courseCode } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const auth = useAuth();
  const { notify } = useToasts();
  const client = useQueryClient();
  const [confirmUI, askConfirm] = useConfirm();

  const initialChapterParam = searchParams.get('chapter');
  const initialModeParam = searchParams.get('mode');
  const bankParam = searchParams.get('bank') || '';
  const activeBankKey = bankParam || undefined;

  const userMssv = auth.user?.mssv;
  const [disclaimerAcked, setDisclaimerAcked] = useState(() =>
    readPracticeDisclaimerAck(userMssv, courseCode)
  );

  useEffect(() => {
    setDisclaimerAcked(readPracticeDisclaimerAck(userMssv, courseCode));
  }, [userMssv, courseCode]);

  const [view, setView] = useState(() => (initialChapterParam ? 'practice' : 'hub'));
  const [practiceScope, setPracticeScope] = useState(() => ({
    chapter: initialChapterParam || 'all',
    filter: 'all',
    search: '',
    title: initialChapterParam ? `Chương ${initialChapterParam}` : 'Ôn tập trắc nghiệm'
  }));
  const [checkingKey, setCheckingKey] = useState(null);
  const [resettingTarget, setResettingTarget] = useState(null);
  const [wrongSessionNonce, setWrongSessionNonce] = useState(0);
  const [practiceSessionNonce, setPracticeSessionNonce] = useState(0);
  const [examSession, setExamSession] = useState(null);
  const [examSummary, setExamSummary] = useState(null);

  const summaryQuery = useQuery({
    queryKey: ['practice-bank-summary', courseCode, userMssv, bankParam],
    queryFn: ({ signal }) => getPracticeBankSummary(auth.token, courseCode, { bank: activeBankKey, signal }),
    enabled: Boolean(auth.token && courseCode),
    retry: false
  });

  const courseUrl = `/learning/${encodeURIComponent(courseCode || '')}`;
  const showDisclaimerModal = Boolean(summaryQuery.data?.enabled && !disclaimerAcked);

  const handleConfirmDisclaimer = useCallback(() => {
    writePracticeDisclaimerAck(userMssv, courseCode);
    setDisclaimerAcked(true);
  }, [userMssv, courseCode]);

  const handleDeclineDisclaimer = useCallback(() => {
    navigate(courseUrl, { replace: true });
  }, [navigate, courseUrl]);

  useEffect(() => {
    if (!showDisclaimerModal) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleDeclineDisclaimer();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showDisclaimerModal, handleDeclineDisclaimer]);

  // Đồng bộ tiêu đề chương thật khi summary tải xong nếu mở qua query ?chapter=N
  useEffect(() => {
    if (!initialChapterParam || !summaryQuery.data?.chapters) return;
    const match = summaryQuery.data.chapters.find(
      (ch) => String(ch.chapter_index) === String(initialChapterParam)
    );
    if (match) {
      setPracticeScope((prev) => (
        prev.chapter === initialChapterParam && prev.title !== match.chapter_title
          ? { ...prev, title: match.chapter_title }
          : prev
      ));
    }
  }, [initialChapterParam, summaryQuery.data]);

  const [debouncedSearch, setDebouncedSearch] = useState(practiceScope.search);

  useEffect(() => {
    const raw = practiceScope.search;
    if (!raw) {
      setDebouncedSearch('');
      return undefined;
    }
    const timer = window.setTimeout(() => setDebouncedSearch(raw), 250);
    return () => window.clearTimeout(timer);
  }, [practiceScope.search]);

  const questionsQuery = useQuery({
    queryKey: [
      'practice-bank-questions',
      courseCode,
      userMssv,
      bankParam,
      practiceScope.chapter,
      practiceScope.filter,
      debouncedSearch,
      practiceScope.filter === 'wrong' ? wrongSessionNonce : 0
    ],
    queryFn: ({ signal }) => getPracticeBankQuestions(auth.token, courseCode, {
      bank: activeBankKey,
      chapter: practiceScope.chapter,
      filter: practiceScope.filter,
      search: debouncedSearch,
      signal
    }),
    staleTime: practiceScope.filter === 'wrong' ? 0 : undefined,
    enabled: Boolean(auth.token && courseCode && view === 'practice')
  });

  const answerMutation = useMutation({
    mutationFn: ({ questionId, selectedAnswer }) => answerPracticeQuestion(
      auth.token,
      courseCode,
      questionId,
      selectedAnswer,
      ...(activeBankKey ? [{ bank: activeBankKey }] : [])
    ),
    onSuccess: (res, { questionId }) => {
      client.setQueriesData(
        { queryKey: ['practice-bank-questions', courseCode, userMssv, bankParam] },
        (old) => {
          if (!old?.questions) return old;
          return {
            ...old,
            questions: old.questions.map((q) => (
              String(q.id) === String(questionId)
                ? {
                    ...q,
                    correct_answer: res.correct_answer,
                    explanation: res.explanation,
                    progress: {
                      ...q.progress,
                      selected_answer: res.selected_answer,
                      is_correct: res.is_correct,
                      attempts: res.attempts,
                      wrong_count: res.wrong_count,
                      is_bookmarked: res.is_bookmarked
                    }
                  }
                : q
            ))
          };
        }
      );
      client.invalidateQueries({
        queryKey: ['practice-bank-summary', courseCode],
        refetchType: view === 'hub' ? 'active' : 'none'
      });
    },
    onError: (err) => {
      notify(err?.message || 'Không thể lưu câu trả lời.', 'error');
    },
    onSettled: () => setCheckingKey(null)
  });

  const bookmarkMutation = useMutation({
    mutationFn: ({ questionId, bookmarked }) => togglePracticeBookmark(
      auth.token,
      courseCode,
      questionId,
      bookmarked,
      ...(activeBankKey ? [{ bank: activeBankKey }] : [])
    ),
    onSuccess: (res, { questionId }) => {
      client.setQueriesData(
        { queryKey: ['practice-bank-questions', courseCode, userMssv, bankParam] },
        (old) => {
          if (!old?.questions) return old;
          return {
            ...old,
            questions: old.questions.map((q) => (
              String(q.id) === String(questionId)
                ? { ...q, progress: { ...q.progress, is_bookmarked: res.is_bookmarked } }
                : q
            ))
          };
        }
      );
      client.invalidateQueries({
        queryKey: ['practice-bank-summary', courseCode],
        refetchType: view === 'hub' ? 'active' : 'none'
      });
    },
    onError: (err) => notify(err?.message || 'Không thể cập nhật đánh dấu.', 'error')
  });

  const startExamMutation = useMutation({
    mutationFn: ({ count, chapters }) => startPracticeMockExam(
      auth.token,
      courseCode,
      { count, chapters }
    ),
    onSuccess: (data) => {
      setExamSession(data);
      setExamSummary(null);
      setView('exam');
    },
    onError: (err) => notify(err?.message || 'Không thể khởi tạo bài thi thử.', 'error')
  });

  const submitExamMutation = useMutation({
    mutationFn: ({ answers, durationSeconds }) => submitPracticeMockExam(auth.token, courseCode, {
      answers,
      durationSeconds,
      chapterIndex: examSession?.chapter_index ?? null
    }),
    onSuccess: (data) => {
      setExamSummary(data);
      setView('exam-summary');
      client.invalidateQueries({ queryKey: ['practice-bank-summary', courseCode] });
      client.invalidateQueries({ queryKey: ['practice-bank-questions', courseCode] });
    },
    onError: (err) => notify(err?.message || 'Không thể nộp bài thi thử.', 'error')
  });

  const resetMutation = useMutation({
    mutationFn: ({ chapter }) => resetPracticeProgress(
      auth.token,
      courseCode,
      activeBankKey ? { chapter, keepBookmarks: true, bank: activeBankKey } : { chapter, keepBookmarks: true }
    ),
    onSuccess: (_data, { label }) => {
      client.invalidateQueries({ queryKey: ['practice-bank-summary', courseCode] });
      client.invalidateQueries({ queryKey: ['practice-bank-questions', courseCode] });
      notify(`Đã đặt lại tiến độ ${label} (giữ lại câu đánh dấu).`, 'success');
    },
    onError: (err) => notify(err?.message || 'Không thể đặt lại tiến độ.', 'error'),
    onSettled: () => setResettingTarget(null)
  });

  const handleStartPractice = useCallback(({ chapter = 'all', filter = 'all', title = 'Ôn tập trắc nghiệm' }) => {
    setPracticeSessionNonce((n) => n + 1);
    if (filter === 'wrong') {
      setWrongSessionNonce((n) => n + 1);
    }
    setPracticeScope({ chapter, filter, search: '', title });
    setView('practice');
  }, []);

  const handleRestartWrongSession = useCallback(() => {
    setWrongSessionNonce((n) => n + 1);
  }, []);

  const handleResetChapter = useCallback(async (chapter, label) => {
    const ok = await askConfirm({
      title: 'Làm lại từ đầu?',
      message: `Tiến độ đã trả lời của ${label} sẽ được đặt lại về 0 (các câu bạn đã gắn sao đánh dấu vẫn được giữ lại).`,
      confirmText: 'Làm lại',
      danger: true
    });
    if (!ok) return;
    setResettingTarget(chapter === null ? 'all' : chapter);
    resetMutation.mutate({ chapter, label });
  }, [askConfirm, resetMutation]);

  const handleAnswer = useCallback(async (questionId, selectedAnswer) => {
    setCheckingKey(`${questionId}:${selectedAnswer}`);
    try {
      return await answerMutation.mutateAsync({ questionId, selectedAnswer });
    } catch {
      return null;
    }
  }, [answerMutation]);

  const handleExitToHub = useCallback(() => {
    setView('hub');
    client.refetchQueries({ queryKey: ['practice-bank-summary', courseCode], stale: true, type: 'active' });
    if (searchParams.has('chapter') || searchParams.has('mode')) {
      const next = new URLSearchParams();
      if (bankParam) next.set('bank', bankParam);
      setSearchParams(next, { replace: true });
    }
  }, [bankParam, client, courseCode, searchParams, setSearchParams]);

  const handleSelectBank = useCallback((nextBankKey) => {
    setView('hub');
    setExamSession(null);
    setExamSummary(null);
    const next = new URLSearchParams();
    if (nextBankKey && nextBankKey !== 'primary') {
      next.set('bank', nextBankKey);
    }
    setSearchParams(next, { replace: true });
  }, [setSearchParams]);

  const isSpecificChapterPractice = practiceScope.chapter !== 'all'
    && practiceScope.chapter !== null
    && practiceScope.chapter !== undefined
    && String(practiceScope.chapter).trim() !== '';

  const breadcrumb = (
    <nav className="clay-pb-breadcrumb" aria-label="Đường dẫn phòng ôn tập">
      <Link className="clay-pb-breadcrumb-link" to="/learning">Kho Tài Liệu</Link>
      <span aria-hidden="true">/</span>
      <Link className="clay-pb-breadcrumb-link" to={courseUrl}>{courseCode}</Link>
      <span aria-hidden="true">/</span>
      <span>Phòng Ôn Tập Trắc Nghiệm</span>
    </nav>
  );

  if (summaryQuery.isLoading && !summaryQuery.data) {
    return (
      <section className="clay-pb-scope clay-pb-page">
        {breadcrumb}
        <div className="clay-pb-state-card">
          <div className="spinner" />
          <p>Đang tải phòng ôn tập trắc nghiệm...</p>
        </div>
      </section>
    );
  }

  if (summaryQuery.isError) {
    return (
      <section className="clay-pb-scope clay-pb-page">
        {breadcrumb}
        <div className="clay-pb-state-card" role="alert">
          <h2>Không thể mở phòng ôn tập</h2>
          <p>{summaryQuery.error?.message || 'Bạn không có quyền truy cập học phần này hoặc dữ liệu chưa sẵn sàng.'}</p>
          <button
            type="button"
            className="clay-pb-btn clay-pb-btn-secondary"
            onClick={() => navigate(courseUrl)}
          >
            ← Về không gian môn {courseCode}
          </button>
        </div>
      </section>
    );
  }

  if (!summaryQuery.data?.enabled) {
    return (
      <section className="clay-pb-scope clay-pb-page">
        {breadcrumb}
        <div className="clay-pb-state-card">
          <h2>Môn học chưa có phòng ôn tập riêng</h2>
          <p>Học phần {courseCode} hiện chưa được cấu hình ngân hàng ôn tập trắc nghiệm.</p>
          <button
            type="button"
            className="clay-pb-btn clay-pb-btn-primary"
            onClick={() => navigate(courseUrl)}
          >
            ← Quay lại môn {courseCode}
          </button>
        </div>
      </section>
    );
  }

  const disclaimerModal = showDisclaimerModal
    ? createPortal(
        <div className="clay-pb-scope clay-pb-disclaimer-backdrop">
          <section
            className="clay-pb-disclaimer-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clay-pb-disclaimer-title"
            aria-describedby="clay-pb-disclaimer-desc"
          >
            <span className="clay-pb-disclaimer-badge">⚠️ Lưu ý ôn tập</span>
            <h2 id="clay-pb-disclaimer-title" className="clay-pb-disclaimer-title">
              Xác nhận trước khi vào ôn tập
            </h2>
            <p id="clay-pb-disclaimer-desc" className="clay-pb-disclaimer-text">
              Bài ôn sau đây chỉ mang tính chất tham khảo không phải là đề ôn chính thức
            </p>
            <div className="clay-pb-disclaimer-actions">
              <button
                type="button"
                className="clay-pb-btn clay-pb-btn-secondary"
                onClick={handleDeclineDisclaimer}
              >
                Quay lại
              </button>
              <button
                type="button"
                className="clay-pb-btn clay-pb-btn-primary"
                onClick={handleConfirmDisclaimer}
                autoFocus
              >
                Đã hiểu, bắt đầu ôn
              </button>
            </div>
          </section>
        </div>,
        document.body
      )
    : null;

  return (
    <section className="clay-pb-scope clay-pb-page" aria-label="Phòng ôn tập trắc nghiệm">
      {breadcrumb}

      {view === 'hub' && (
        <>
          {(summaryQuery.data?.banks?.length || 0) > 1 && (
            <div className="clay-pb-bank-switcher" role="tablist" aria-label="Chọn bộ câu hỏi ôn tập">
              {summaryQuery.data.banks.map((b) => {
                const isActive = String(b.bank_key) === String(summaryQuery.data.bank?.bank_key || 'primary');
                return (
                  <button
                    key={b.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`clay-pb-btn clay-pb-btn-sm ${isActive ? 'clay-pb-btn-primary' : 'clay-pb-btn-secondary'}`}
                    onClick={() => handleSelectBank(b.bank_key)}
                    title={b.title}
                  >
                    {b.is_primary ? `✨ Bộ trọng tâm (${b.question_count} câu)` : `📚 Ôn tập phụ (${b.question_count} câu)`}
                  </button>
                );
              })}
            </div>
          )}
          <PracticeChapterGrid
            summary={summaryQuery.data}
            simulationPath={courseCode?.toUpperCase() === 'INF0983' ? '/learning/mo-phong' : undefined}
            initialExamMode={initialModeParam === 'exam'}
            startingExam={startExamMutation.isPending}
            resettingChapter={resettingTarget}
            onStartPractice={handleStartPractice}
            onStartExam={({ count, chapters }) => startExamMutation.mutate({ count, chapters })}
            onResetChapter={handleResetChapter}
          />
        </>
      )}

      {view === 'practice' && (
        <PracticeRunner
          mode="practice"
          title={practiceScope.title}
          questions={questionsQuery.data?.questions || []}
          loading={questionsQuery.isLoading}
          error={questionsQuery.error}
          filter={practiceScope.filter}
          search={practiceScope.search}
          alwaysShuffle={isSpecificChapterPractice}
          sessionKey={practiceScope.filter === 'wrong' ? wrongSessionNonce : practiceSessionNonce}
          checkingQuestionId={checkingKey}
          onFilterChange={(nextFilter) => {
            if (nextFilter === 'wrong') {
              setWrongSessionNonce((n) => n + 1);
            }
            setPracticeScope((prev) => ({ ...prev, filter: nextFilter }));
          }}
          onSearchChange={(nextSearch) => setPracticeScope((prev) => ({ ...prev, search: nextSearch }))}
          onAnswerQuestion={handleAnswer}
          onToggleBookmark={(questionId, bookmarked) => bookmarkMutation.mutate({ questionId, bookmarked })}
          onRestartWrongSession={handleRestartWrongSession}
          onExit={handleExitToHub}
        />
      )}

      {view === 'exam' && examSession && (
        <PracticeRunner
          mode="exam"
          title={(summaryQuery.data?.banks?.length || 0) > 1
            ? `Thi thử tổng hợp · Bộ trọng tâm (${examSession.total_questions} câu)`
            : `Thi thử tổng hợp (${examSession.total_questions} câu)`}
          questions={examSession.questions || []}
          timeLimitSeconds={examSession.time_limit_seconds}
          submittingExam={submitExamMutation.isPending}
          onSubmitExam={(payload) => submitExamMutation.mutate(payload)}
          onAskConfirm={askConfirm}
          onExit={handleExitToHub}
        />
      )}

      {view === 'exam-summary' && examSummary && (
        <PracticeExamSummary
          result={examSummary}
          onReviewWrong={() => {
            if (bankParam) {
              const next = new URLSearchParams(searchParams);
              next.delete('bank');
              setSearchParams(next, { replace: true });
            }
            handleStartPractice({ chapter: 'all', filter: 'wrong', title: 'Ôn lại câu làm sai' });
          }}
          onRetakeExam={() => startExamMutation.mutate({ count: examSummary.total_questions })}
          onBackToHub={handleExitToHub}
        />
      )}

      {disclaimerModal}
      {confirmUI}
    </section>
  );
}
