import { request, unwrap } from './http.js';

export async function formatDocx(token, formData, { signal } = {}) {
  const data = await request('/api/wordfmt/format', { method: 'POST', token, body: formData, signal, defaultMessage: 'Định dạng file thất bại.' });
  return data;
}

export async function scanDocxCover(token, formData, { signal } = {}) {
  const data = await request('/api/wordfmt/scan-cover', {
    method: 'POST',
    token,
    body: formData,
    signal,
    defaultMessage: 'Không thể quét trang bìa file Word.'
  });
  return data?.cover || null;
}

export async function previewDocxStructure(token, formData, { signal } = {}) {
  const data = await request('/api/wordfmt/preview', { method: 'POST', token, body: formData, signal, defaultMessage: 'Không thể phân tích cấu trúc file.' });
  return data?.preview || null;
}

export async function getFormattedDocxPreview(token, downloadUrlOrFilename, { signal } = {}) {
  const raw = String(downloadUrlOrFilename || '').trim();
  const filename = raw.includes('/') ? raw.split('/').pop().split('?')[0] : raw;
  if (!filename) return null;
  const data = await request(`/api/wordfmt/preview/${encodeURIComponent(decodeURIComponent(filename))}`, {
    token,
    signal,
    defaultMessage: 'Không thể tải bản xem thực tế của file đã chuẩn hóa.'
  });
  return data?.preview || null;
}

export async function downloadWordFmt(token, url, { signal } = {}) {
  return request(url, { token, responseType: 'blob', signal, defaultMessage: 'Không thể tải file Word đã chuẩn hóa.' });
}

export async function getSurveyForms(token, { signal } = {}) {
  const data = await request('/api/survey/forms', {
    token,
    signal,
    defaultMessage: 'Không thể tải danh sách môn khảo sát.'
  });
  return unwrap(data, data)?.items || [];
}

export async function createSurveyRun(token, options, { signal } = {}) {
  const data = await request('/api/survey/runs', {
    method: 'POST',
    token,
    body: options,
    signal,
    defaultMessage: 'Không thể khởi chạy khảo sát.'
  });
  return unwrap(data, data);
}

export async function getSurveyRunStatus(token, runId, { signal } = {}) {
  const data = await request(`/api/survey/runs/${encodeURIComponent(runId)}`, {
    token,
    signal,
    defaultMessage: 'Không thể kiểm tra trạng thái khảo sát.'
  });
  return unwrap(data, data);
}

export async function getTrainingSemesters(token, { signal } = {}) {
  const data = await request('/api/training-score/semesters', {
    token,
    signal,
    defaultMessage: 'Không thể tải danh sách học kỳ điểm rèn luyện.'
  });
  return unwrap(data, data)?.items || [];
}

export async function getTrainingCriteria(token, hocKy, { signal } = {}) {
  const data = await request(`/api/training-score/criteria?hocKy=${encodeURIComponent(hocKy)}`, {
    token,
    signal,
    defaultMessage: 'Không thể tải tiêu chí điểm rèn luyện.'
  });
  return unwrap(data, data);
}

export async function syncTraining616(token, payload, { signal } = {}) {
  const data = await request('/api/training-score/cds-sync', {
    method: 'POST',
    token,
    body: payload,
    signal,
    defaultMessage: 'Không thể lấy danh sách sự kiện cho tiêu chí 6.16.'
  });
  return unwrap(data, data);
}

export async function submitTrainingScore(token, payload, { signal } = {}) {
  const data = await request('/api/training-score/submit', {
    method: 'POST',
    token,
    body: payload,
    signal,
    defaultMessage: 'Không thể lưu điểm rèn luyện.'
  });
  return unwrap(data, data);
}

export async function loginEnglish(token, credentials, { signal } = {}) {
  const data = await request('/api/english/login', { method: 'POST', token, body: credentials, signal, defaultMessage: 'Không thể đăng nhập Moodle.' });
  return unwrap(data, data);
}

export async function getEnglishCourses(token, sessionId, { signal } = {}) {
  const data = await request(`/api/english/${encodeURIComponent(sessionId)}/courses`, { token, signal, defaultMessage: 'Không thể tải danh sách khóa học.' });
  return unwrap(data, data);
}

export async function getEnglishActivities(token, sessionId, courseId, { signal } = {}) {
  const data = await request(`/api/english/${encodeURIComponent(sessionId)}/activities?courseId=${encodeURIComponent(courseId)}`, { token, signal, defaultMessage: 'Không thể quét danh sách bài tập.' });
  return unwrap(data, data);
}

export async function startEnglishExercise(token, sessionId, options) {
  const data = await request(`/api/english/${encodeURIComponent(sessionId)}/start`, { method: 'POST', token, body: options, defaultMessage: 'Không thể khởi chạy bài tập.' });
  return unwrap(data, data);
}

export async function startEnglishCourseFinish(token, sessionId, options) {
  const data = await request(`/api/english/${encodeURIComponent(sessionId)}/finish-course`, { method: 'POST', token, body: options, defaultMessage: 'Không thể khởi chạy tự động hoàn thành khóa học.' });
  return unwrap(data, data);
}

export async function stopEnglishExercise(token, sessionId) { return request(`/api/english/${encodeURIComponent(sessionId)}/stop`, { method: 'POST', token, defaultMessage: 'Không thể dừng tiến trình.' }); }
export async function closeEnglishSession(token, sessionId) { return request(`/api/english/${encodeURIComponent(sessionId)}`, { method: 'DELETE', token, defaultMessage: 'Không thể đóng phiên Moodle.' }); }
export async function getEnglishAnswers(token) { const data = await request('/api/english/answers', { token, defaultMessage: 'Không thể tải ngân hàng đáp án.' }); return unwrap(data, []); }
export async function saveEnglishAnswer(token, question, correctAnswer) { const data = await request('/api/english/answers', { method: 'POST', token, body: { question, correctAnswer }, defaultMessage: 'Không thể lưu đáp án.' }); return unwrap(data, data); }
export async function deleteEnglishAnswer(token, id) { return request(`/api/english/answers/${encodeURIComponent(id)}`, { method: 'DELETE', token, defaultMessage: 'Không thể xóa đáp án.' }); }

export function createEventStream(path, { onMessage, onError, onOpen } = {}) {
  const source = new EventSource(path);
  if (onMessage) source.onmessage = onMessage;
  if (onError) source.onerror = onError;
  if (onOpen) source.onopen = onOpen;
  return () => source.close();
}
