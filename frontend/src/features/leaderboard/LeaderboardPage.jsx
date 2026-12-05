import { useCallback, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { getAcademicLeaderboard } from '../../api/academics.js';
import { useAuth } from '../../app/providers.jsx';
import { SkeletonBlock } from '../../components/feedback/Loading.jsx';

const scopes = [
  { id: 'class', label: 'Lớp' },
  { id: 'faculty', label: 'Khoa' },
  { id: 'institute', label: 'Viện' },
  { id: 'school', label: 'Toàn trường' }
];

const metrics = [
  { id: 'gpa', label: 'GPA tích lũy' },
  { id: 'credits', label: 'Tín chỉ tích lũy' },
  { id: 'overall', label: 'Xếp hạng tổng' }
];

const VALID_SCOPES = new Set(scopes.map((s) => s.id));
const VALID_METRICS = new Set(metrics.map((m) => m.id));
const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 429]);
const SKELETON_ROWS = [1, 2, 3, 4, 5];

export const LEADERBOARD_REFRESH_INTERVAL_MS = 60 * 1000;

function firstDefined(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== '');
}

function formatUpdatedAt(value) {
  if (!value) return 'Dữ liệu mới nhất';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `Cập nhật ${date.toLocaleString('vi-VN')}`;
}

export function formatGpa(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return '--';
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toFixed(2) : '--';
}

export function formatCredits(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return '--';
  const numeric = Number(value);
  return Number.isFinite(numeric) ? `${numeric.toLocaleString('vi-VN')} TC` : '--';
}

export function normalizeLeaderboard(data) {
  const raw = data?.data || data || {};
  const items = Array.isArray(raw.students)
    ? raw.students
    : Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.leaderboard)
        ? raw.leaderboard
        : Array.isArray(raw)
          ? raw
          : [];
  return {
    items,
    total: firstDefined(raw.student_count, raw.total, raw.count, Array.isArray(raw) ? raw.length : undefined, items.length),
    myRank: firstDefined(raw.myRank, raw.current_rank, raw.my_rank, items.find((item) => item?.la_sinh_vien_hien_tai)),
    cohort: firstDefined(raw.cohort, raw.khoa_hoc),
    context: raw.context || null,
    scopeName: firstDefined(raw.scopeName, raw.scope_name, 'Toàn trường'),
    updatedAt: formatUpdatedAt(firstDefined(raw.synced_at, raw.updatedAt, raw.updated_at))
  };
}

export function buildBoardTitle(scope, parsed) {
  if (scope === 'class') {
    return parsed?.context?.class_code
      ? `Xếp hạng Lớp ${parsed.context.class_code}`
      : 'Bảng xếp hạng theo lớp';
  }
  if (scope === 'faculty') {
    return parsed?.context?.faculty_code
      ? `Xếp hạng Khoa ${parsed.context.faculty_code}`
      : 'Bảng xếp hạng theo khoa';
  }
  if (scope === 'institute') {
    return parsed?.context?.institute_code
      ? `Xếp hạng Viện ${parsed.context.institute_code}`
      : 'Bảng xếp hạng theo viện';
  }
  return parsed?.cohort
    ? `Xếp hạng Toàn trường · Khóa ${parsed.cohort}`
    : 'Bảng xếp hạng thành tích';
}

function valueForMetric(item, metric) {
  if (!item) return undefined;
  if (metric === 'overall') {
    return firstDefined(item.gpa_tich_luy, item.gpa, item.gia_tri, item.score, item.diem);
  }
  if (metric === 'credits') {
    return firstDefined(item.gia_tri, item.tin_chi_tich_luy, item.credits, item.tin_chi, item.score);
  }
  return firstDefined(item.gia_tri, item.score, item.gpa, item.diem);
}

function creditsFor(item) {
  if (!item) return undefined;
  return firstDefined(item.tin_chi_tich_luy, item.credits, item.tin_chi);
}

export function formatMetricValue(item, metric) {
  if (metric === 'credits') {
    return formatCredits(valueForMetric(item, 'credits'));
  }
  return formatGpa(valueForMetric(item, metric));
}

function getTopRankClass(rank) {
  const numericRank = Number(rank);
  return Number.isInteger(numericRank) && numericRank >= 1 && numericRank <= 3
    ? `is-top-${numericRank}`
    : '';
}

export function leaderboardRowKey(item, index) {
  // MSSV của sinh viên khác đã được che trên API (vd. 24••••25), nên không thể
  // dùng riêng giá trị đó làm React key: rất nhiều sinh viên sẽ bị trùng key.
  // Hàng không có state riêng, vì vậy chỉ số của danh sách đã sắp xếp là định
  // danh an toàn và luôn duy nhất cho lần render hiện tại.
  return `leaderboard-row-${index}-${firstDefined(item.hang, item.rank, 'unranked')}`;
}

export function leaderboardQueryOptions({ token, mssv, scope, metric }) {
  return {
    queryKey: ['leaderboard', mssv, scope, metric],
    queryFn: ({ signal }) => getAcademicLeaderboard(token, { scope, metric, signal }),
    enabled: Boolean(token),
    staleTime: LEADERBOARD_REFRESH_INTERVAL_MS,
    retry: (failureCount, error) => !NON_RETRYABLE_STATUSES.has(error?.status) && failureCount < 1,
    refetchInterval: LEADERBOARD_REFRESH_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true
  };
}

export default function LeaderboardPage() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const tableScrollRef = useRef(null);
  const currentRankRef = useRef(null);
  const myRowRef = useRef(null);

  const rawScope = params.get('scope');
  const rawMetric = params.get('metric');
  const scope = VALID_SCOPES.has(rawScope) ? rawScope : 'school';
  const metric = VALID_METRICS.has(rawMetric) ? rawMetric : 'gpa';

  const setScope = useCallback((val) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('scope', val);
      return next;
    }, { replace: true });
  }, [setParams]);

  const setMetric = useCallback((val) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('metric', val);
      return next;
    }, { replace: true });
  }, [setParams]);

  const handleTableScroll = useCallback((event) => {
    if (currentRankRef.current && currentRankRef.current.scrollLeft !== event.currentTarget.scrollLeft) {
      currentRankRef.current.scrollLeft = event.currentTarget.scrollLeft;
    }
  }, []);

  const handleCurrentRankScroll = useCallback((event) => {
    if (tableScrollRef.current && tableScrollRef.current.scrollLeft !== event.currentTarget.scrollLeft) {
      tableScrollRef.current.scrollLeft = event.currentTarget.scrollLeft;
    }
  }, []);

  const scrollToMyRow = useCallback(() => {
    myRowRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, []);

  const handleCurrentRankKeyDown = useCallback((event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      scrollToMyRow();
    }
  }, [scrollToMyRow]);

  const query = useQuery(leaderboardQueryOptions({ token: auth.token, mssv: auth.user?.mssv, scope, metric }));

  const parsed = useMemo(() => normalizeLeaderboard(query.data), [query.data]);
  const activeScopeLabel = scopes.find((s) => s.id === scope)?.label || 'Toàn trường';
  const activeMetricLabel = metrics.find((m) => m.id === metric)?.label || 'GPA tích lũy';
  const isOverall = metric === 'overall';
  const showCredits = isOverall;
  const hasItems = parsed.items.length > 0;
  const boardTitle = buildBoardTitle(scope, parsed);

  const isNotReadyError = query.error?.status === 404 || query.error?.code === 'LEADERBOARD_NOT_READY';
  const isClientMessageError = query.error?.status === 400 || query.error?.status === 429;
  const errorHeading = isNotReadyError
    ? 'Chưa có dữ liệu bảng xếp hạng.'
    : 'Không thể tải bảng xếp hạng.';
  const errorDetail = isNotReadyError
    ? (query.error?.message || 'Chưa có dữ liệu xếp hạng. Vui lòng quay lại sau lần cập nhật tiếp theo.')
    : isClientMessageError
      ? (query.error?.message || 'Dữ liệu chưa được tải. Vui lòng thử lại.')
      : 'Dữ liệu chưa được tải. Vui lòng thử lại.';

  const myRankPosition = firstDefined(parsed.myRank?.rank, parsed.myRank?.hang, '--');
  const myTopRankClass = getTopRankClass(myRankPosition);
  const tableClassName = `leaderboard-table${isOverall ? ' is-overall' : ''}`;

  return (
    <section id="tab-leaderboard" className="tab-pane active">
      <div className="section-header-box glass-panel leaderboard-header-box">
        <img className="brand-watermark" src="/assets/images/logo-bdu-eng.png" alt="" aria-hidden="true" />
        <div className="header-split">
          <div>
            <h2 className="section-title">Bảng Xếp Hạng Học Tập</h2>
            <p id="leaderboard-context-description" className="section-desc">
              {isOverall
                ? 'Xếp hạng tổng hợp kết hợp GPA tích lũy và số tín chỉ đạt trong cùng khóa'
                : 'So sánh thành tích học tập theo phạm vi bạn chọn'}
            </p>
          </div>
        </div>
      </div>

      <div className="leaderboard-toolbar glass-panel">
        <div className="leaderboard-switch-group" role="group" aria-label="Phạm vi xếp hạng">
          <span className="leaderboard-switch-label">Phạm vi</span>
          <div className="leaderboard-segments" id="leaderboard-scope-buttons">
            {scopes.map((s) => (
              <button
                key={s.id}
                type="button"
                className={scope === s.id ? 'active' : ''}
                aria-pressed={scope === s.id}
                onClick={() => setScope(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="leaderboard-switch-group" role="group" aria-label="Chỉ số xếp hạng">
          <span className="leaderboard-switch-label">Thành tích</span>
          <div className="leaderboard-segments" id="leaderboard-metric-buttons">
            {metrics.map((m) => (
              <button
                key={m.id}
                type="button"
                className={metric === m.id ? 'active' : ''}
                aria-pressed={metric === m.id}
                onClick={() => setMetric(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <section className="leaderboard-board glass-panel">
        <div className="leaderboard-board-head">
          <div>
            <span id="leaderboard-eyebrow" className="leaderboard-eyebrow">
              {activeScopeLabel.toUpperCase()} · {activeMetricLabel.toUpperCase()}
            </span>
            <h3 id="leaderboard-title">{boardTitle}</h3>
          </div>
          <div className="leaderboard-board-meta">
            <strong id="leaderboard-student-count">{parsed.total ?? parsed.items.length} sinh viên</strong>
            <span id="leaderboard-updated-at">{parsed.updatedAt}</span>
            {query.isFetching && !query.isLoading && <span className="leaderboard-refreshing" role="status">Đang cập nhật…</span>}
          </div>
        </div>

        {query.isLoading ? (
          <div id="leaderboard-table-wrap" className="leaderboard-table-wrap" aria-busy="true" aria-label="Đang tải bảng xếp hạng">
            <div className="leaderboard-table-scroll">
              <table className={tableClassName} aria-labelledby="leaderboard-title">
                <thead>
                  <tr>
                    <th scope="col">Hạng</th>
                    <th scope="col">Sinh viên</th>
                    <th scope="col">Lớp</th>
                    <th scope="col" className="leaderboard-value-heading">{isOverall ? 'GPA tích lũy' : activeMetricLabel}</th>
                    {showCredits && <th scope="col" className="leaderboard-credit-heading">Tín chỉ</th>}
                  </tr>
                </thead>
                <tbody>
                  {SKELETON_ROWS.map((row) => (
                    <tr key={row} aria-hidden="true">
                      <td className="leaderboard-rank-cell"><SkeletonBlock className="skeleton-line short" /></td>
                      <td className="leaderboard-student-cell"><SkeletonBlock className="skeleton-line heading" /></td>
                      <td className="leaderboard-group-cell"><SkeletonBlock className="skeleton-line medium" /></td>
                      <td className="leaderboard-score-cell leaderboard-value-cell"><SkeletonBlock className="skeleton-line short" /></td>
                      {showCredits && <td className="leaderboard-score-cell leaderboard-credit-cell"><SkeletonBlock className="skeleton-line short" /></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : query.isError && !hasItems ? (
          <div id="leaderboard-error" className="leaderboard-message leaderboard-error" role="alert">
            <strong>{errorHeading}</strong>
            <span>{errorDetail}</span>
            <button type="button" className="leaderboard-retry" onClick={() => query.refetch()}>Thử lại</button>
          </div>
        ) : !hasItems ? (
          <div id="leaderboard-empty" className="leaderboard-message" role="status">
            Chưa có dữ liệu cho khóa này. Hãy quay lại sau lần cập nhật tiếp theo.
          </div>
        ) : (
          <div id="leaderboard-table-wrap" className="leaderboard-table-wrap">
            {query.isError && (
              <div className="leaderboard-refresh-error" role="status">
                {isClientMessageError && query.error?.message
                  ? query.error.message
                  : 'Chưa thể cập nhật dữ liệu mới. Đang hiển thị lần tải thành công gần nhất.'}
                <button type="button" className="leaderboard-retry" onClick={() => query.refetch()}>Thử lại</button>
              </div>
            )}
            <div id="leaderboard-table-scroll" ref={tableScrollRef} className="leaderboard-table-scroll" onScroll={handleTableScroll}>
              <table className={tableClassName} aria-labelledby="leaderboard-title">
                <thead>
                  <tr>
                    <th scope="col">Hạng</th>
                    <th scope="col">Sinh viên</th>
                    <th id="leaderboard-group-heading" scope="col">Lớp</th>
                    <th scope="col" className="leaderboard-value-heading">{isOverall ? 'GPA tích lũy' : activeMetricLabel}</th>
                    {showCredits && <th id="leaderboard-credit-heading" scope="col" className="leaderboard-credit-heading">Tín chỉ</th>}
                  </tr>
                </thead>
                <tbody id="leaderboard-table-body">
                  {parsed.items.map((item, idx) => {
                    const rank = firstDefined(item.rank, item.hang, idx + 1);
                    const isMe = Boolean(item.la_sinh_vien_hien_tai || (auth.user?.mssv && item.mssv === auth.user.mssv));
                    const topRankClass = getTopRankClass(rank);
                    const rowClassName = [isMe && 'is-current-student', topRankClass].filter(Boolean).join(' ') || undefined;
                    const credits = creditsFor(item);
                    return (
                      <tr key={leaderboardRowKey(item, idx)} ref={isMe ? myRowRef : undefined} className={rowClassName}>
                        <td className="leaderboard-rank-cell">
                          <span className="leaderboard-rank-badge">
                            #{rank}
                          </span>
                        </td>
                        <td className="leaderboard-student-cell">
                          <div className="leaderboard-student-identity">
                            <strong>{item.name || item.ho_ten || 'Sinh viên'}</strong>
                            <span>{item.mssv || '---'}</span>
                            {isMe && <em>Bạn</em>}
                          </div>
                        </td>
                        <td className="leaderboard-group-cell">
                          {firstDefined(item.ma_lop, item.className, item.lop, item.ma_khoa, item.faculty, '--')}
                        </td>
                        <td className="leaderboard-score-cell leaderboard-value-cell">
                          <strong>{formatMetricValue(item, metric)}</strong>
                        </td>
                        {showCredits && (
                          <td className="leaderboard-score-cell leaderboard-credit-cell">
                            {formatCredits(credits)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {parsed.myRank && (
              <div
                id="leaderboard-current-rank"
                ref={currentRankRef}
                className={['leaderboard-current-rank', isOverall && 'is-overall', myTopRankClass].filter(Boolean).join(' ')}
                role="status"
                tabIndex={0}
                title="Cuộn tới vị trí của bạn trong bảng"
                onClick={scrollToMyRow}
                onKeyDown={handleCurrentRankKeyDown}
                onScroll={handleCurrentRankScroll}
              >
                <div className="leaderboard-current-rank-row">
                  <div className="leaderboard-current-rank-cell">
                    <span id="leaderboard-current-position" className="leaderboard-rank-badge">
                      #{myRankPosition}
                    </span>
                  </div>
                  <div className="leaderboard-current-student-cell">
                    <div className="leaderboard-student-identity">
                      <strong id="leaderboard-current-name">
                        {firstDefined(parsed.myRank.ho_ten, parsed.myRank.name, auth.user?.name, 'Bạn')}
                      </strong>
                      <span id="leaderboard-current-mssv">
                        {firstDefined(parsed.myRank.mssv, auth.user?.mssv, '---')}
                      </span>
                      <em>Bạn</em>
                    </div>
                  </div>
                  <div id="leaderboard-current-group" className="leaderboard-current-group-cell leaderboard-group-cell">
                    {firstDefined(parsed.myRank.ma_lop, parsed.myRank.className, parsed.myRank.lop, parsed.context?.class_code, '--')}
                  </div>
                  <div id="leaderboard-current-value" className="leaderboard-current-value-cell leaderboard-score-cell">
                    {formatMetricValue(parsed.myRank, metric)}
                  </div>
                  {showCredits && (
                    <div id="leaderboard-current-credit" className="leaderboard-current-credit-cell leaderboard-score-cell">
                      {formatCredits(creditsFor(parsed.myRank))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </section>
  );
}
