import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getCourseGuide, resetGuideProgress } from '../../../api/guides.js';
import { useAuth, useToasts } from '../../../app/providers.jsx';
import { useConfirm } from '../../../components/feedback/ConfirmDialog.jsx';
import GuideLayout, { getLocalGuides } from './GuideLayout.jsx';
import GuidePlatformDialog from './GuidePlatformDialog.jsx';

export default function GuideIndexPage() {
  const { courseCode } = useParams();
  const { token, user } = useAuth();
  const { notify } = useToasts();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [confirmUI, askConfirm] = useConfirm();
  const [platformTarget, setPlatformTarget] = useState(null);

  const guideQuery = useQuery({
    queryKey: ['course-guide', courseCode, user?.mssv],
    queryFn: ({ signal }) => getCourseGuide(token, courseCode, { signal }),
    enabled: Boolean(token && courseCode)
  });

  const guide = guideQuery.data;
  const enabled = Boolean(guide?.enabled);
  const lessons = getLocalGuides(courseCode);
  const serverLessons = Array.isArray(guide?.lessons) ? guide.lessons : [];
  const enabledIds = new Set(serverLessons.map((item) => item.id));
  const visibleLocalLessons = lessons.filter((lesson) => enabledIds.has(lesson.id));
  const doneByLesson = new Map(serverLessons.map((item) => [item.id, Number(item.doneCount || 0)]));
  const deployments = serverLessons.filter((item) => ['bai-2', 'bai-5'].includes(item.id) && courseCode?.toUpperCase() === 'INF1003');
  const indexItems = [
    ...visibleLocalLessons.map((lesson) => ({ kind: 'local', order: lesson.order ?? 99, lesson })),
    ...deployments.map(lesson => ({ kind: 'deploy', order: Number(lesson.id.slice(4)), lesson }))
  ].sort((a, b) => a.order - b.order || String(a.lesson.id).localeCompare(String(b.lesson.id)));

  useEffect(() => {
    if (guideQuery.isLoading || guideQuery.isError) return;
    if (!guide || !enabled || (visibleLocalLessons.length === 0 && !deployments.length)) {
      notify('Môn học chưa có hướng dẫn thực hành.', 'warning');
      navigate(`/learning/${encodeURIComponent(courseCode || '')}`, { replace: true });
    }
  }, [guideQuery.isLoading, guideQuery.isError, guide, enabled, visibleLocalLessons.length, deployments.length, notify, navigate, courseCode]);

  const reset = useMutation({
    mutationFn: ({ lessonId }) => resetGuideProgress(token, courseCode, lessonId),
    onSuccess: (_data, { lessonId, firstStep, skipPlatformDialog }) => {
      try {
        const storage = window.localStorage;
        const prefix = `bdu:guide-setup:${user?.mssv ?? ''}:${courseCode}:${lessonId}:`;
        const varsPrefix = `bdu:guide-vars:${user?.mssv ?? ''}:${courseCode}:${lessonId}:`;
        const regionPrefix = `bdu:guide-region:${user?.mssv ?? ''}:${courseCode}:${lessonId}:`;
        for (let index = storage.length - 1; index >= 0; index--) {
          const key = storage.key(index);
          if (key?.startsWith(prefix) || key?.startsWith(varsPrefix) || key?.startsWith(regionPrefix)) storage.removeItem(key);
        }
      } catch { /* The reset URL explicitly selects CloudShell if storage is blocked. */ }
      client.invalidateQueries({ queryKey: ['course-guide', courseCode] });
      client.invalidateQueries({ queryKey: ['guide-progress', courseCode, lessonId] });
      client.removeQueries({ queryKey: ['guide-lab-result', courseCode, lessonId] });
      notify(
        skipPlatformDialog
          ? 'Đã xóa tiến độ và các thông số đã điền, bắt đầu lại từ đầu.'
          : 'Đã xóa tiến độ, bắt đầu lại từ đầu với CloudShell.',
        'success'
      );
      if (firstStep) {
        const targetPath = `/learning/${encodeURIComponent(courseCode)}/guides/${encodeURIComponent(lessonId)}/${encodeURIComponent(firstStep)}`;
        if (skipPlatformDialog) {
          navigate(targetPath);
        } else {
          setPlatformTarget({ path: targetPath, setup: 'cloudshell' });
        }
      }
    },
    onError: (error) => {
      notify(error?.message || 'Không thể làm lại từ đầu.', 'error');
    }
  });

  const handleReset = async (lesson) => {
    const ok = await askConfirm({
      title: 'Làm lại từ đầu?',
      message: lesson?.skipPlatformDialog
        ? 'Các chặng đã hoàn thành và các thông số đã điền nhanh của bài này sẽ bị xóa và không thể khôi phục.'
        : 'Các chặng đã hoàn thành, thư mục đã lưu và kết quả lab đã lưu của bài này sẽ bị xóa và không thể khôi phục. Bài học sẽ trở về hướng dẫn dùng CloudShell.',
      confirmText: 'Làm lại từ đầu',
      danger: true
    });
    if (!ok) return;
    reset.mutate({
      lessonId: lesson.id,
      firstStep: lesson.steps?.[0]?.id,
      skipPlatformDialog: Boolean(lesson?.skipPlatformDialog)
    });
  };

  if (guideQuery.isLoading || !guide) {
    return (
      <GuideLayout courseCode={courseCode}>
        <p className="guide-page-loading">Đang tải hướng dẫn thực hành...</p>
      </GuideLayout>
    );
  }

  if (guideQuery.isError) {
    return (
      <GuideLayout courseCode={courseCode}>
        <section className="guide-page-error" role="alert">
          <p>{guideQuery.error?.message || 'Không thể tải hướng dẫn thực hành.'}</p>
          <button type="button" className="btn btn-secondary" onClick={() => guideQuery.refetch()}>
            Tải lại
          </button>
        </section>
      </GuideLayout>
    );
  }

  if (!enabled || indexItems.length === 0) return null;

  return (
    <GuideLayout courseCode={courseCode}>
      <section className="guide-index glass-panel" aria-label="Danh sách bài hướng dẫn">
        <h1 className="guide-index-title">Hướng dẫn thực hành</h1>
        <p className="guide-index-sub">Làm theo từng chặng, xác nhận khi xong để lưu tiến độ theo tài khoản của bạn.</p>
        <ul className="guide-index-list">
          {indexItems.map((item) => {
            if (item.kind === 'deploy') {
              return (
                <li key={item.lesson.id} className="guide-index-item">
                  <div className="guide-index-item-text">
                    <h2 className="guide-index-item-title">{item.lesson.title}</h2>
                    <p className="guide-index-item-summary">{item.order === 5 ? 'Tải một file Windows để dựng web trên EC2 hoặc ECS, có hoặc không có ALB.' : 'Chọn script và lấy key dùng một lần.'}</p>
                  </div>
                  <div className="guide-index-item-actions">
                    <Link className="btn btn-primary btn-sm" to={`/learning/INF1003/guides/${item.lesson.id}`}>Mở Bài {item.order}</Link>
                  </div>
                </li>
              );
            }
            const lesson = item.lesson;
            const firstStep = lesson.steps?.[0]?.id;
            const done = doneByLesson.get(lesson.id) || 0;
            const total = lesson.steps?.length || 0;
            // Sequential gating guarantees completed steps form a prefix, so
            // doneCount is exactly the first incomplete index; when everything
            // is done (or the count overshoots) fall back to the first step.
            const targetStep = (done < total ? lesson.steps?.[done]?.id : null) || firstStep;
            return (
              <li key={lesson.id} className="guide-index-item">
                <div className="guide-index-item-text">
                  <h2 className="guide-index-item-title">{lesson.title}</h2>
                  {lesson.summary && <p className="guide-index-item-summary">{lesson.summary.replace('một cửa sổ CMD', 'một cửa sổ CMD trên Windows hoặc Terminal trên macOS')}</p>}
                  <p className="guide-index-item-meta">
                    {[lesson.duration && `${lesson.duration}`, total ? `Đã xong ${done}/${total}` : null].filter(Boolean).join(' · ')}
                  </p>
                </div>
                {targetStep && (
                  <div className="guide-index-item-actions">
                    <Link
                      className="btn btn-primary btn-sm"
                      to={`/learning/${encodeURIComponent(courseCode)}/guides/${encodeURIComponent(lesson.id)}/${encodeURIComponent(targetStep)}`}
                      onClick={(event) => {
                        if (lesson?.skipPlatformDialog) return;
                        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                        event.preventDefault();
                        setPlatformTarget({ path: event.currentTarget.getAttribute('href') });
                      }}
                    >
                      {done > 0 ? 'Học tiếp' : 'Bắt đầu'}
                    </Link>
                    {done > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleReset(lesson)}
                        disabled={reset.isPending && reset.variables?.lessonId === lesson.id}
                      >
                        Làm lại từ đầu
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {confirmUI}
      {platformTarget && (
        <GuidePlatformDialog
          onClose={() => setPlatformTarget(null)}
          onSelect={(platform) => {
            const params = new URLSearchParams({ os: platform });
            if (platformTarget.setup) params.set('setup', platformTarget.setup);
            navigate(`${platformTarget.path}?${params}`);
          }}
        />
      )}
    </GuideLayout>
  );
}
