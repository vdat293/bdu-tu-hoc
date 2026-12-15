import { useQuery } from '@tanstack/react-query';
import { getInf0983Leaderboard } from '../../../api/practice-bank.js';
import { useAuth } from '../../../app/providers.jsx';

export default function ExamLeaderboard() {
  const { token, user } = useAuth();
  const { data, isError, refetch } = useQuery({
    queryKey: ['inf0983-exam-leaderboard', user?.mssv],
    queryFn: ({ signal }) => getInf0983Leaderboard(token, signal),
    enabled: Boolean(token),
    staleTime: 0,
    refetchOnMount: 'always'
  });
  const me = data?.find(row => row.mine);
  return (
    <section className="clay-pb-recent-exams" aria-label="Bảng xếp hạng thi mô phỏng">
      <h2 className="clay-pb-section-title">Bảng xếp hạng thi mô phỏng</h2>
      {isError && !data ? (
        <button className="clay-pb-btn clay-pb-btn-secondary" type="button" onClick={() => refetch()}>
          Tải lại bảng xếp hạng
        </button>
      ) : !data ? <span>Đang tải thứ hạng…</span> : (
        <>
          <div className="clay-pb-hub-sub">
            {me ? `Bạn đang xếp hạng ${me.rank} · ${me.points} điểm sau ${me.attempts} lượt thi`
              : 'Nộp bài thi mô phỏng đầu tiên để có tên trên bảng xếp hạng.'}
          </div>
          {data.length > 0 && (
            <details className="clay-pb-ranking">
              <summary>Xem 10 hạng đầu</summary>
              <table>
                <thead><tr><th>Hạng</th><th>Sinh viên</th><th>Lượt thi</th><th>Điểm</th></tr></thead>
                <tbody>
                  {data.filter(row => row.rank <= 10).map((row, index) => (
                    <tr key={index} className={row.mine ? 'is-me' : undefined}>
                      <td>{row.rank}</td><td>{row.name}{row.mine && ' (Bạn)'}</td>
                      <td>{row.attempts}</td><td><strong>{row.points}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </>
      )}
    </section>
  );
}
