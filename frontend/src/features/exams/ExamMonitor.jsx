import { createContext, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { getExams } from '../../api/academics.js';
import { useAuth } from '../../app/providers.jsx';
import { compareExams, display, examDay } from './exams.js';
import './exams.css';

export const ExamContext = createContext(null);

export function ExamMonitor({ children }) {
  const { token, user } = useAuth();
  const student = user?.mssv || user?.idsv;
  const navigate = useNavigate();
  const dialog = useRef(null);
  const [reminders, setReminders] = useState([]);
  const lastShown = useRef(new Map());
  const [changes, setChanges] = useState([]);
  const [storageError, setStorageError] = useState(false);
  const query = useQuery({
    queryKey: ['exams', student],
    enabled: Boolean(token && student),
    queryFn: ({ signal }) => getExams(token, { signal }),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    gcTime: 0,
    retry: 1
  });
  const { data, dataUpdatedAt, refetch } = query;

  useEffect(() => {
    function onShow(event) {
      if (event.persisted && token && student) refetch({ cancelRefetch: false });
    }
    let day = examDay();
    const timer = window.setInterval(() => {
      const today = examDay();
      if (today === day) return;
      day = today;
      setReminders([]);
      if (token && student && !document.hidden) refetch({ cancelRefetch: false });
    }, 60000);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pageshow', onShow);
    };
  }, [refetch, student, token]);

  useEffect(() => {
    if (!student || !data?.semester || !Array.isArray(data.items) || query.isFetching || query.isError) return;
    if (!document.hidden) {
      const now = Date.now();
      const day = examDay(now);
      const groups = [
        { date: day, label: 'hôm nay', type: 'exam-day' },
        { date: examDay(now + 86_400_000), label: 'ngày mai', type: 'exam-tomorrow' }
      ];
      const available = [];
      for (const group of groups) {
        const items = data.items.filter(item => item.date === group.date)
          .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
        if (!items.length) continue;
        const marker = `bdu:${group.type}:${student}:${data.semester}`;
        let seen = lastShown.current.get(marker);
        try { seen = localStorage.getItem(marker) || seen; } catch { /* In-memory fallback. */ }
        if (seen !== day) {
          lastShown.current.set(marker, day);
          try { localStorage.setItem(marker, day); } catch { /* Storage is optional. */ }
        }
        available.push({ ...group, items, marker, unseen: seen !== day });
      }
      // Keep an open reminder up to date without reopening a dismissed one.
      setReminders(previous => available.filter(group => group.unseen ||
        previous.some(old => old.marker === group.marker && old.date === group.date)));
    }
    const key = `bdu:exams:v1:${student}:${data.semester}`;
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        try {
          const old = JSON.parse(raw);
          if (Array.isArray(old)) {
            const diff = compareExams(old, data.items);
            if (diff.length) setChanges(diff);
          }
        } catch { /* Replace damaged snapshots with the verified response. */ }
      }
      localStorage.setItem(key, JSON.stringify(data.items));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [data, dataUpdatedAt, student, query.isFetching, query.isError]);

  useEffect(() => {
    if ((reminders.length > 0 || changes.length) && !dialog.current.open) dialog.current.showModal();
  }, [changes, reminders]);

  return <ExamContext.Provider value={{ query, storageError }}>
    {children}
    {(reminders.length > 0 || changes.length > 0) && (
      <dialog ref={dialog} className="exam-dialog" aria-labelledby="exam-alert" onClose={() => { setChanges([]); setReminders([]); }}>
        {reminders.map(({ marker, type, label, date, items }, index) => {
          const Heading = index === 0 ? 'h2' : 'h3';
          return <section key={marker}>
            <Heading id={index === 0 ? 'exam-alert' : undefined} className={index ? 'exam-change' : undefined}>
              Lịch thi {label} · {date}
            </Heading>
            {items.map((item, i) => (
              <div className="exam-change" key={item.key + ':' + i}>
                <strong>{item.subject}</strong>
                <p>Giờ thi: {display(item.time)} · Phòng thi: {display(item.room)}</p>
                <p>Địa điểm: {display(item.location)}</p>
              </div>
            ))}
            <p className="exam-change">{type === 'exam-day'
              ? `Chúc ${user?.name?.trim() || 'bạn'} bình tĩnh, tự tin và thi thật tốt nhé!`
              : 'Bạn nhớ chuẩn bị giấy tờ và dụng cụ cần thiết cho buổi thi ngày mai nhé!'}</p>
          </section>;
        })}
        {reminders.length === 0
          ? <h2 id="exam-alert">Lịch thi có thay đổi</h2>
          : changes.length > 0 && <h3 className="exam-change">Lịch thi có thay đổi</h3>}
        {changes.map(({ subject, lines }, index) => (
          <div className="exam-change" key={index}>
            <strong>{subject}</strong>
            {lines.map(line => <p key={line}>{line}</p>)}
          </div>
        ))}
        <form method="dialog">
          <button className="exam-button" type="submit">Đã hiểu</button>
          <button className="exam-button" type="button" onClick={() => {
            dialog.current.close();
            navigate('/exams');
          }}>Xem lịch thi</button>
        </form>
      </dialog>
    )}
  </ExamContext.Provider>;
}
