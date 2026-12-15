import { request, unwrap } from './http.js';

export async function getInf0983Leaderboard(token, signal) {
  const data = await request('/api/learning/courses/INF0983/exam-simulation/leaderboard', {
    token, signal, defaultMessage: 'Không thể tải bảng xếp hạng.'
  });
  return unwrap(data, []);
}

function courseBase(courseCode) {
  return `/api/learning/courses/${encodeURIComponent(courseCode || '')}/practice-bank`;
}

export async function getPracticeBankSummary(token, courseCode, { bank, signal } = {}) {
  const params = new URLSearchParams();
  if (bank) params.set('bank', String(bank));
  const qs = params.toString();
  const data = await request(`${courseBase(courseCode)}${qs ? `?${qs}` : ''}`, {
    token,
    signal,
    defaultMessage: 'Không thể tải thông tin phòng ôn tập trắc nghiệm.'
  });
  return unwrap(data, { enabled: false });
}

export async function getPracticeBankQuestions(token, courseCode, { chapter = 'all', filter = 'all', search = '', bank, signal } = {}) {
  const params = new URLSearchParams();
  if (bank) {
    params.set('bank', String(bank));
  }
  if (chapter !== undefined && chapter !== null && chapter !== 'all') {
    params.set('chapter', String(chapter));
  }
  if (filter && filter !== 'all') {
    params.set('filter', String(filter));
  }
  if (search && String(search).trim()) {
    params.set('search', String(search).trim());
  }
  const qs = params.toString();
  const data = await request(`${courseBase(courseCode)}/questions${qs ? `?${qs}` : ''}`, {
    token,
    signal,
    defaultMessage: 'Không thể tải danh sách câu hỏi ôn tập.'
  });
  return unwrap(data, { questions: [] });
}

export async function answerPracticeQuestion(token, courseCode, questionId, selectedAnswer, { bank } = {}) {
  const body = bank ? { selectedAnswer, bank } : { selectedAnswer };
  const data = await request(`${courseBase(courseCode)}/questions/${encodeURIComponent(questionId)}/answer`, {
    method: 'POST',
    token,
    body,
    defaultMessage: 'Không thể lưu câu trả lời ôn tập.'
  });
  return unwrap(data, data);
}

export async function togglePracticeBookmark(token, courseCode, questionId, bookmarked, { bank } = {}) {
  const body = typeof bookmarked === 'boolean' ? { bookmarked } : {};
  if (bank) body.bank = bank;
  const data = await request(`${courseBase(courseCode)}/questions/${encodeURIComponent(questionId)}/bookmark`, {
    method: 'POST',
    token,
    body,
    defaultMessage: 'Không thể cập nhật đánh dấu câu hỏi.'
  });
  return unwrap(data, data);
}

export async function startPracticeMockExam(token, courseCode, { count = 50, chapters = [], bank } = {}) {
  const body = bank ? { count, chapters, bank } : { count, chapters };
  const data = await request(`${courseBase(courseCode)}/exam/start`, {
    method: 'POST',
    token,
    body,
    defaultMessage: 'Không thể khởi tạo bài thi thử.'
  });
  return unwrap(data, data);
}

export async function submitPracticeMockExam(token, courseCode, { answers, durationSeconds, chapterIndex = null, bank } = {}) {
  const body = bank ? { answers, durationSeconds, chapterIndex, bank } : { answers, durationSeconds, chapterIndex };
  const data = await request(`${courseBase(courseCode)}/exam/submit`, {
    method: 'POST',
    token,
    body,
    defaultMessage: 'Không thể nộp bài thi thử.'
  });
  return unwrap(data, data);
}

export async function resetPracticeProgress(token, courseCode, { chapter = null, keepBookmarks = true, bank } = {}) {
  const params = new URLSearchParams();
  if (bank) {
    params.set('bank', String(bank));
  }
  if (chapter !== null && chapter !== undefined && chapter !== 'all') {
    params.set('chapter', String(chapter));
  }
  params.set('keepBookmarks', keepBookmarks ? 'true' : 'false');
  const data = await request(`${courseBase(courseCode)}/progress?${params.toString()}`, {
    method: 'DELETE',
    token,
    defaultMessage: 'Không thể đặt lại tiến độ ôn tập.'
  });
  return unwrap(data, data);
}
