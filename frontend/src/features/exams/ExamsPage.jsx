import { useContext } from 'react';
import { ExamContext } from './ExamMonitor.jsx';
import { fields, display } from './exams.js';

function sortKey(item) {
  return (item.date ? item.date.split('/').reverse().join('') : '99999999') + (item.time || '99:99');
}

export default function ExamsPage() {
  const { query, storageError } = useContext(ExamContext);
  const items = [...(query.data?.items || [])].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  return <section className="tab-pane active exam-page">
    <div className="section-header-box glass-panel header-split">
      <div>
        <h2 className="section-title">Lịch thi cuối kỳ</h2>
        {query.data && <p className="section-desc">Học kỳ {query.data.semester} · {items.length} môn</p>}
      </div>
      <button className="exam-button" disabled={query.isFetching} onClick={() => query.refetch()}>
        {query.isFetching ? 'Đang kiểm tra…' : 'Kiểm tra lại'}
      </button>
    </div>
    {storageError && <p role="alert">Trình duyệt không lưu được lịch để so sánh lần sau.</p>}
    {query.isError && <p role="alert">Không thể cập nhật lịch thi. Vui lòng thử lại.</p>}
    {query.isSuccess && !items.length && <p>BDU chưa công bố lịch thi học kỳ này.</p>}
    {items.map((item, index) => (
      <article className="glass-panel exam-row" key={item.key + ':' + index}>
        <h3>{item.subject}</h3>
        <dl>
          {Object.entries(fields).map(([key, label]) => (
            <div key={key}><dt>{label}</dt><dd>{display(item[key])}</dd></div>
          ))}
        </dl>
      </article>
    ))}
  </section>;
}
