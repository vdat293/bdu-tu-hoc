import { clearStoredSession, readStoredSession } from '../../auth/session.js';

const ENDPOINT = '/api/learning/courses/INF0983/exam-simulation';
const EXAM_PATH = '/learning/INF0983/mo-phong';
const CHOICES = ['A', 'B', 'C', 'D'];

function requireLogin() {
  window.location.replace(`/login?returnTo=${encodeURIComponent(EXAM_PATH)}`);
}

export function readExamSession() {
  const session = readStoredSession();
  if (session?.token) return session;
  requireLogin();
  return null;
}

export function createExamApi(token) {
  async function send(path, body, { timeout = 10000, keepalive = false } = {}) {
    const controller = new window.AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(`${ENDPOINT}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
        body: body ? JSON.stringify(body) : undefined,
        keepalive,
        signal: controller.signal
      });
      if (response.status === 401 && !keepalive) {
        clearStoredSession();
        requireLogin();
      }
      return response;
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function unpack(response) {
    const body = await response.json();
    if (!response.ok) throw Object.assign(new Error(body.message || `HTTP ${response.status}`), { status: response.status, code: body.code });
    return body.data;
  }

  return {
    async leaderboard() {
      return unpack(await send('/leaderboard'));
    },
    async config() {
      return unpack(await send(''));
    },
    async validate(identity) {
      return unpack(await send('/validate', identity, { timeout: 25000 }));
    },
    async start(identity, resumeId) {
      const body = resumeId ? { ...identity, action: 'resume' } : identity;
      return unpack(await send(resumeId ? `/${resumeId}` : '', body, { timeout: 25000 }));
    },
    answer(attemptId, position, choice) {
      return send(`/${attemptId}`, { action: 'answer', position, choice: CHOICES[choice] });
    },
    finish(attemptId, answers, { keepalive = false } = {}) {
      const body = { action: 'submit', answers: answers.map((answer) => CHOICES[answer] ?? null) };
      return send(`/${attemptId}`, body, { timeout: 15000, keepalive });
    },
    async block(attemptId, violation) {
      const path = attemptId ? `/${attemptId}` : '/block';
      return unpack(await send(path, { action: 'violation', violation }, { keepalive: true }));
    },
    reload(attemptId) {
      return send(`/${attemptId}`, { action: 'reload' }, { keepalive: true });
    }
  };
}
