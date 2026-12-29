import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDatabaseConfigured, query, transaction } from '../../db/database.js';
import { BduService, profileRecordFromPayload } from '../../services/bdu.service.js';
import { findAccessibleCourse } from '../../services/learning.service.js';
import { SystemSettingsService } from '../../services/system-settings.service.js';
import { parsePracticeBankPayload } from './practice-bank.parser.js';
import { selectBalancedExamQuestions } from './practice-bank.service.js';
import { buildExercises, EXERCISE_COUNT } from './inf0983-exercises.js';

const COURSE_CODE = 'INF0983';
const ANTI_CHEAT_SETTING_KEY = 'inf0983_exam_anti_cheat';
const DEFAULT_ANTI_CHEAT_ENABLED = false;
const BANK_FILES = ['INF0983.json', 'INF0983-supplementary.json'];
const MIN_BANK_SIZE = 300;
const EXAM_SIZE = 50;
const DURATION_SECONDS = 25 * 60;
const modes = [
  { id: 'standard', total: EXAM_SIZE, durationSeconds: DURATION_SECONDS },
  { id: 'exercises', total: EXERCISE_COUNT, durationSeconds: 20 * 60 }
];
const LOCK_SECONDS = 10;
const PASSING_SCORE = 5;
const VALID_CHOICES = new Set(['A', 'B', 'C', 'D']);
const VIOLATIONS = new Set(['hidden', 'blur', 'devtools', 'split-screen', 'fullscreen', 'back', 'shortcut']);
let questionBanks;

function examError(message, status, code) {
  return Object.assign(new Error(message), { status, code });
}

async function isAntiCheatEnabled() {
  const value = await SystemSettingsService.get(ANTI_CHEAT_SETTING_KEY, null);
  if (value && typeof value.enabled === 'boolean') return value.enabled;
  return DEFAULT_ANTI_CHEAT_ENABLED;
}

function normalizedText(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
}

async function readAccountIdentity(account, db = { query }) {
  const { rows: [student] } = await db.query('SELECT full_name, class_code FROM students WHERE mssv = $1', [account]);
  return { name: normalizedText(student?.full_name), mssv: account, className: normalizedText(student?.class_code).toUpperCase() };
}

async function verifyExamIdentity(account, body, authorization, snapshot) {
  const mssv = normalizedText(body.mssv).toUpperCase();
  if (mssv !== account) throw examError('MSSV phải khớp với tài khoản BDU đang đăng nhập.', 400, 'EXAM_IDENTITY_MISMATCH');
  const className = normalizedText(body.className).toUpperCase();
  if (!className) throw examError('Vui lòng chọn lớp.', 400, 'EXAM_IDENTITY_MISMATCH');

  const identity = snapshot || await readAccountIdentity(account);
  if (!identity.name || !identity.className) {
    const profile = profileRecordFromPayload(await BduService.getProfile(authorization));
    identity.name ||= normalizedText(profile?.ho_ten || profile?.ho_va_ten || profile?.ten_day_du || profile?.ten_sinh_vien || profile?.name);
    identity.className ||= normalizedText(profile?.lop || profile?.ma_lop || profile?.class_code || profile?.lop_hanh_chinh
      || profile?.ten_lop || profile?.ten_lop_hanh_chinh).toUpperCase();
  }
  if (!identity.name || identity.name.length > 100 || !identity.className || identity.className.length > 30
      || !/^[A-Z0-9-]{1,20}$/.test(account) || /[\p{Cc}]/u.test(identity.name + identity.className)) {
    throw examError('Chưa xác minh được họ tên hoặc lớp từ hồ sơ BDU. Vui lòng thử lại.', 409, 'EXAM_IDENTITY_UNAVAILABLE');
  }
  if (normalizedText(body.name).toLocaleUpperCase('vi') !== identity.name.toLocaleUpperCase('vi')) {
    throw examError('Họ tên phải khớp với tài khoản BDU đang đăng nhập.', 400, 'EXAM_IDENTITY_MISMATCH');
  }
  if (className !== identity.className) {
    throw examError(`Lớp không khớp với hồ sơ BDU. Lớp của bạn là ${identity.className}.`, 400, 'EXAM_IDENTITY_MISMATCH');
  }
  return identity;
}

async function correctAttemptIdentity(client, attempt, { name, mssv, className }) {
  if (attempt.student_name === name && attempt.student_number === mssv && attempt.class_name === className) return attempt;
  const { rows: [updated] } = await client.query(`
    UPDATE inf0983_exam_attempts SET student_name = $2, student_number = $3, class_name = $4
    WHERE id = $1 RETURNING *`, [attempt.id, name, mssv, className]);
  return updated;
}

export async function buildInf0983Exam() {
  questionBanks ??= Promise.all(BANK_FILES.map(async (file) => {
    const fileUrl = new URL(`../../../../data/practice-banks/${file}`, import.meta.url);
    const { questions } = parsePracticeBankPayload(JSON.parse(await readFile(fileUrl, 'utf8')), COURSE_CODE);
    if (questions.length < MIN_BANK_SIZE) throw new Error(`Unexpected INF0983 question count in ${file}`);
    return questions;
  })).catch((error) => {
    questionBanks = undefined;
    throw error;
  });
  const banks = await questionBanks;
  const picked = selectBalancedExamQuestions(banks.flat(), EXAM_SIZE, Math.random, COURSE_CODE);
  return picked.map(({ question_text, options, correct_answer }) => ({
    text: question_text, options, correctAnswer: correct_answer
  }));
}

export function attemptView(attempt, now, { includeQuestions = false } = {}) {
  const summary = {
    id: attempt.id,
    mode: attempt.questions[0]?.mode ?? 'standard',
    status: attempt.status,
    name: attempt.student_name,
    mssv: attempt.student_number,
    className: attempt.class_name,
    total: attempt.questions.length,
    answered: attempt.answers.length,
    remainingMs: Math.max(0, attempt.expires_at.getTime() - now.getTime())
  };
  if (attempt.status === 'active') return includeQuestions ? {
    ...summary,
    questions: attempt.questions.map(({ text, options }) => ({ text, options })),
    answers: attempt.answers
  } : summary;
  if (attempt.status === 'invalidated') {
    const until = lockUntil(attempt);
    return { ...summary, violation: attempt.violation, lockedUntil: until.toISOString(), lockRemainingMs: Math.max(0, until - now) };
  }
  const correct = attempt.answers.filter((answer, index) => answer === attempt.questions[index].correctAnswer).length;
  const score = Number((correct * 10 / summary.total).toFixed(2));
  return {
    ...summary,
    correct,
    score,
    diem: score,
    dat: score >= PASSING_SCORE,
    diem_dat: PASSING_SCORE,
    reason: attempt.finish_reason,
    ...(includeQuestions && attempt.status === 'submitted' && {
      review: attempt.questions.map(({ text, options, correctAnswer }, index) => ({
        text, options, correctAnswer, selectedAnswer: attempt.answers[index] ?? null
      }))
    })
  };
}

function lockUntil(attempt) {
  return new Date(attempt.finished_at.getTime() + LOCK_SECONDS * 1000);
}

async function finish(client, attempt, now, reason, violation = null) {
  const status = violation ? 'invalidated' : 'submitted';
  const { rows: [updated] } = await client.query(`
    UPDATE inf0983_exam_attempts
    SET status = $2, finish_reason = $3, finished_at = $4, violation = $5, answers = $6
    WHERE id = $1 RETURNING *`,
  [attempt.id, status, reason, now, violation, JSON.stringify(attempt.answers)]);
  return updated;
}

async function withAttempt(account, operation, attemptId = null) {
  if (!isDatabaseConfigured()) throw examError('Phòng thi cần kết nối PostgreSQL.', 503, 'EXAM_DATABASE_UNAVAILABLE');
  return transaction(async (client) => {
    if (!attemptId) {
      // Serialize starts for the same account, including when it has no attempt yet.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [COURSE_CODE, account]);
      await findAccessibleCourse(account, COURSE_CODE, client);
    }
    const { rows: [attempt] } = await client.query(`
      SELECT *, clock_timestamp() AS db_now FROM inf0983_exam_attempts
      WHERE account_mssv = $1 ${attemptId ? 'AND id = $2' : ''}
      ORDER BY started_at DESC LIMIT 1 FOR UPDATE`, attemptId ? [account, attemptId] : [account]);
    if (attemptId && !attempt) throw examError('Không tìm thấy bài thi.', 404, 'EXAM_NOT_FOUND');
    const now = attempt?.db_now ?? (await client.query('SELECT clock_timestamp() AS now')).rows[0].now;
    const current = attempt?.status === 'active' && attempt.expires_at <= now
      ? await finish(client, attempt, now, 'time_limit')
      : attempt;
    return operation(client, current, now);
  });
}

export const Inf0983ExamService = {
  async leaderboard(account) {
    await findAccessibleCourse(account, COURSE_CODE);
    const { rows } = await query(`
      WITH totals AS (
        SELECT account_mssv, sum(ranking_points)::int AS points, count(*)::int AS attempts
        FROM inf0983_exam_attempts
        WHERE status = 'submitted'
        GROUP BY account_mssv
      ), ranked AS (
        SELECT *, rank() OVER (ORDER BY points DESC)::int AS rank
        FROM totals
      )
      SELECT r.rank, r.points, r.attempts, r.account_mssv = $1 AS mine,
             COALESCE(NULLIF(trim(s.full_name), ''), 'Sinh viên') AS name
      FROM ranked r JOIN students s ON s.mssv = r.account_mssv
      WHERE r.rank <= 10 OR r.account_mssv = $1
      ORDER BY r.rank, r.account_mssv`, [account]);
    return rows;
  },

  async getAdminSettings() {
    if (!isDatabaseConfigured()) throw examError('Phòng thi cần kết nối PostgreSQL.', 503, 'EXAM_DATABASE_UNAVAILABLE');
    const record = await SystemSettingsService.getRecord(ANTI_CHEAT_SETTING_KEY);
    return {
      antiCheatEnabled: typeof record?.value?.enabled === 'boolean'
        ? record.value.enabled
        : DEFAULT_ANTI_CHEAT_ENABLED,
      updatedAt: record?.updated_at ?? null,
      updatedBy: record?.updated_by ?? null
    };
  },

  async updateAdminSettings(body, updatedBy = null) {
    if (!isDatabaseConfigured()) throw examError('Phòng thi cần kết nối PostgreSQL.', 503, 'EXAM_DATABASE_UNAVAILABLE');
    if (typeof body?.antiCheatEnabled !== 'boolean') {
      throw examError('Giá trị bật/tắt anti-cheat không hợp lệ.', 400, 'EXAM_SETTING_INVALID');
    }
    const saved = await SystemSettingsService.set(
      ANTI_CHEAT_SETTING_KEY,
      { enabled: body.antiCheatEnabled },
      updatedBy
    );
    return {
      antiCheatEnabled: Boolean(saved?.value?.enabled),
      updatedAt: saved?.updated_at ?? null,
      updatedBy: saved?.updated_by ?? null
    };
  },

  async get(account) {
    const antiCheatEnabled = await isAntiCheatEnabled();
    return withAttempt(account, async (client, attempt, now) => {
      const visibleAttempt = attempt && (antiCheatEnabled || attempt.status !== 'invalidated')
        ? attemptView(attempt, now)
        : null;
      return {
        total: EXAM_SIZE,
        durationSeconds: DURATION_SECONDS,
        modes,
        lockSeconds: LOCK_SECONDS,
        antiCheatEnabled,
        identity: await readAccountIdentity(account, client),
        attempt: visibleAttempt
      };
    });
  },

  async validate(account, body, authorization) {
    const config = await this.get(account);
    if (config.attempt?.lockRemainingMs > 0) return config;
    const identity = await verifyExamIdentity(account, body, authorization, config.identity);
    return { ...config, identity };
  },

  async start(account, body, authorization) {
    const mode = modes.find(item => item.id === (body.mode ?? 'standard'));
    if (!mode) throw examError('Môn thi không hợp lệ.', 400, 'EXAM_MODE_INVALID');
    const [identity, antiCheatEnabled] = await Promise.all([
      verifyExamIdentity(account, body, authorization),
      isAntiCheatEnabled()
    ]);
    return withAttempt(account, async (client, attempt, now) => {
      if (attempt?.status === 'active') {
        const corrected = await correctAttemptIdentity(client, attempt, identity);
        return { ...attemptView(corrected, now, { includeQuestions: true }), resumed: true };
      }
      if (antiCheatEnabled && attempt?.status === 'invalidated' && lockUntil(attempt) > now) {
        return attemptView(attempt, now);
      }
      const { name, mssv, className } = identity;
      const questions = mode.id === 'exercises' ? buildExercises() : await buildInf0983Exam();
      const { rows: [created] } = await client.query(`
        INSERT INTO inf0983_exam_attempts (id, account_mssv, student_name, student_number, class_name, questions, started_at, expires_at)
        SELECT $1, $2, $3, $4, $5, $6, deadline.started_at, deadline.started_at + $7 * interval '1 second'
        FROM (SELECT clock_timestamp() AS started_at) deadline RETURNING *`,
      [randomUUID(), account, name, mssv, className, JSON.stringify(questions), mode.durationSeconds]);
      return attemptView(created, created.started_at, { includeQuestions: true });
    });
  },

  async block(account, { violation }) {
    if (!VIOLATIONS.has(violation)) throw examError('Vi phạm không hợp lệ.', 400, 'EXAM_ACTION_INVALID');
    if (!(await isAntiCheatEnabled())) {
      return { ignored: true, antiCheatEnabled: false };
    }
    return withAttempt(account, async (client, attempt, now) => {
      if (attempt?.status === 'active') {
        return attemptView(await finish(client, attempt, now, 'violation', violation), now);
      }
      if (attempt?.status === 'invalidated' && lockUntil(attempt) > now) return attemptView(attempt, now);

      const { rows: [locked] } = await client.query(`
        INSERT INTO inf0983_exam_attempts (id, account_mssv, student_name, student_number, questions,
          status, finish_reason, violation, started_at, expires_at, finished_at)
        VALUES ($1, $2, '', $3, '[]'::jsonb, 'invalidated', 'violation', $4, $5, $5, $5) RETURNING *`,
      [randomUUID(), account, account.slice(0, 20), violation, now]);
      return attemptView(locked, now);
    });
  },

  async update(account, attemptId, body, authorization) {
    validateAttemptId(attemptId);
    const { action, position, choice, violation, answers = [] } = body;
    if (action === 'reload') {
      return withAttempt(account, async (client, attempt) => {
        if (attempt.status === 'active') {
          await client.query('UPDATE inf0983_exam_attempts SET reload_count = reload_count + 1 WHERE id = $1', [attempt.id]);
        }
      }, attemptId);
    }
    const validSubmission = action === 'submit' && Array.isArray(answers)
      && answers.length <= EXAM_SIZE
      && answers.every((answer) => answer === null || VALID_CHOICES.has(answer));
    if (action !== 'resume' && !validSubmission && !(action === 'violation' && VIOLATIONS.has(violation))
      && !(action === 'answer' && Number.isInteger(position) && position >= 0 && VALID_CHOICES.has(choice))) {
      throw examError('Thao tác làm bài không hợp lệ.', 400, 'EXAM_ACTION_INVALID');
    }
    const identity = action === 'resume' ? await verifyExamIdentity(account, body, authorization) : null;
    return withAttempt(account, async (client, attempt, now) => {
      if (attempt.status !== 'active') {
        return attemptView(attempt, now, { includeQuestions: action === 'submit' || action === 'resume' });
      }
      if (identity) {
        const corrected = await correctAttemptIdentity(client, attempt, identity);
        return attemptView(corrected, now, { includeQuestions: true });
      }
      if (action === 'violation') {
        if (!(await isAntiCheatEnabled())) return attemptView(attempt, now);
        return attemptView(await finish(client, attempt, now, 'violation', violation), now);
      }
      if (action === 'submit') {
        while (attempt.answers.length < attempt.questions.length && VALID_CHOICES.has(answers[attempt.answers.length])) {
          attempt.answers.push(answers[attempt.answers.length]);
        }
        const reason = attempt.answers.length === attempt.questions.length ? 'completed' : 'submitted';
        return attemptView(await finish(client, attempt, now, reason), now, { includeQuestions: true });
      }
      if (position < attempt.answers.length) return attemptView(attempt, now);
      if (position !== attempt.answers.length || position >= attempt.questions.length) {
        throw examError('Chưa ghi nhận câu trả lời trước đó.', 409, 'EXAM_ANSWER_OUT_OF_ORDER');
      }
      attempt.answers.push(choice);
      await client.query('UPDATE inf0983_exam_attempts SET answers = $2 WHERE id = $1', [attempt.id, JSON.stringify(attempt.answers)]);
      return attemptView(attempt, now);
    }, attemptId);
  }
};

function validateAttemptId(id) {
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) {
    throw examError('Mã bài thi không hợp lệ.', 400, 'EXAM_ID_INVALID');
  }
}
