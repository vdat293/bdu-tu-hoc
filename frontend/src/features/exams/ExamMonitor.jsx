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
  const [reminder, setReminder] = useState(null);
  const lastShown = useRef(null);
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
      setReminder(null);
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
    const day = examDay();
    const today = data.items.filter(item => item.date === day)
      .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const marker = `bdu:exam-day:${student}:${data.semester}`;
    if (!today.length) setReminder(null);
    else if (!document.hidden) {
      let seen = lastShown.current;
      try { seen = localStorage.getItem(marker) || seen; } catch { /* In-memory fallback. */ }
      if (seen !== day) {
        lastShown.current = day;
        setReminder({ day, items: today });
        try { localStorage.setItem(marker, day); } catch { /* Storage is optional. */ }
      } else {
        setReminder(previous => previous?.day === day ? { day, items: today } : null);
      }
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
    if ((reminder || changes.length) && !dialog.current.open) dialog.current.showModal();
  }, [changes, reminder]);

  return <ExamContext.Provider value={{ query, storageError }}>
    {children}
    {(reminder || changes.length > 0) && (
      <dialog ref={dialog} className="exam-dialog" aria-labelledby="exam-alert" onClose={() => { setChanges([]); setReminder(null); }}>
        <h2 id="exam-alert">{reminder ? 'Lịch thi hôm nay · ' + reminder.day : 'Lịch thi có thay đổi'}</h2>
        {reminder && <>
          {reminder.items.map((item, index) => (
            <div className="exam-change" key={item.key + ':' + index}>
              <strong>{item.subject}</strong>
              <p>Giờ thi: {display(item.time)} · Phòng thi: {display(item.room)}</p>
              <p>Địa điểm: {display(item.location)}</p>
            </div>
          ))}
          <p className="exam-change">Chúc {user?.name?.trim() || 'bạn'} bình tĩnh, tự tin và thi thật tốt nhé!</p>
          {changes.length > 0 && <h3 className="exam-change">Lịch thi có thay đổi</h3>}
        </>}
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
