import assert from 'node:assert/strict';
import { buildExercises } from '../backend/src/modules/learning/inf0983-exercises.js';
import { attemptView, buildInf0983Exam } from '../backend/src/modules/learning/inf0983-exam.service.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePracticeBankPayload } from '../backend/src/modules/learning/practice-bank.parser.js';
import { PracticeBankInternals, PracticeBankService } from '../backend/src/modules/learning/practice-bank.service.js';
import { PracticeBankController } from '../backend/src/modules/learning/practice-bank.controller.js';
import { BduIdentityService } from '../backend/src/services/bdu-identity.service.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fakeResponse() {
  const state = { statusCode: 200, body: null, headers: {} };
  const res = {
    setHeader(name, value) {
      state.headers[name] = value;
    },
    status(code) {
      state.statusCode = code;
      return res;
    },
    json(body) {
      state.body = body;
      return res;
    }
  };
  return { res, state };
}

// 1. Validate dataset thực tế INF0983.json (695 câu: 300 câu gốc + 95 câu + 300 câu bổ sung across 6 chương).
const datasetPath = path.join(ROOT, 'data', 'practice-banks', 'INF0983.json');
assert.equal(fs.existsSync(datasetPath), true, 'Phải có file data/practice-banks/INF0983.json');
const rawDataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
const parsed = parsePracticeBankPayload(rawDataset, 'inf0983');
const supplementary = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/practice-banks/INF0983-supplementary.json'), 'utf8'));
const byText = new Map([...parsed.questions, ...parsePracticeBankPayload(supplementary, 'INF0983').questions]
  .map(q => [q.question_text, q]));
const examQuestions = await buildInf0983Exam();
{
  const topics = ['quartiles', 'tukey', 'zScore', 'interpolation', 'scalingFormula', 'modelFormula',
    'entropy', 'gain', 'id3', 'bayes', 'activation', 'reinforcement', 'pearson', 'histogram',
    'pie', 'duplicates', 'fill', 'missing', 'filter', 'plot'].sort();
  for (const rng of [() => 0, () => 0.99999, Math.random]) {
    const questions = buildExercises(rng);
    assert.equal(questions.length, 20);
    assert.deepEqual(questions.map(q => q.topic).sort(), topics);
    for (const q of questions) {
      assert.equal(new Set(Object.values(q.options)).size, 4);
      assert.ok(q.options[q.correctAnswer]);
    }
    const now = new Date();
    const attempt = { status: 'active', questions, answers: [], expires_at: new Date(+now + 1200000) };
    const view = attemptView(attempt, now, { includeQuestions: true });
    assert.equal(view.mode, 'exercises');
    assert.equal(view.remainingMs, 1200000);
    assert.deepEqual(view.questions, questions.map(({ text, options }) => ({ text, options })));
    attempt.status = 'submitted';
    attempt.answers = questions.map(q => q.correctAnswer);
    assert.equal(attemptView(attempt, now).score, 10);
  }
}
const simulation = examQuestions.map(q => byText.get(q.text));
{
  const now = new Date();
  const questions = examQuestions.slice(0, 3);
  const answers = [questions[0].correctAnswer, questions[1].correctAnswer === 'A' ? 'B' : 'A'];
  const view = (status, includeQuestions = true) => attemptView({
    status, questions, answers, expires_at: now, finished_at: now, finish_reason: 'time_limit'
  }, now, { includeQuestions });
  assert.equal(view('active').questions[0].correctAnswer, undefined);
  assert.equal(view('active').review, undefined);
  assert.equal(view('invalidated').review, undefined);
  assert.equal(view('submitted', false).review, undefined);
  const result = view('submitted');
  assert.equal(result.correct, 1);
  assert.deepEqual(result.review, questions.map((q, i) => ({ ...q, selectedAnswer: answers[i] ?? null })));
}
assert.equal(new Set(simulation).size, 50);
assert.equal(simulation.filter(q => q.external_id >= 301).length, 40);
assert.deepEqual(parsed.chapters.map(ch => simulation.filter(q => q.chapter_index === ch.index).length).sort(),
  [8, 8, 8, 8, 9, 9]);

assert.equal(parsed.courseCode, 'INF0983');
assert.equal(parsed.questions.length, 695, 'INF0983 phải có đúng 695 câu');
assert.equal(parsed.chapters.length, 6, 'INF0983 phải có đúng 6 chương');
const expectedChapterCounts = [115, 116, 118, 119, 113, 114];
for (const ch of parsed.chapters) {
  assert.equal(
    ch.count,
    expectedChapterCounts[ch.index - 1],
    `Chương ${ch.index} phải có đúng ${expectedChapterCounts[ch.index - 1]} câu`
  );
}
for (const q of parsed.questions) {
  assert.ok(['A', 'B', 'C', 'D'].includes(q.correct_answer));
  assert.ok(q.explanation.length > 0, `Câu #${q.external_id} phải có giải thích`);
}

// 2. Reject invalid parser payloads.
assert.throws(
  () => parsePracticeBankPayload({ title: 'Test', questions: [{ id: 1, chapter: 'Chương 1', question: 'Q', options: { A: '1', B: '2', C: '3', D: '4' }, answer: 'E' }] }, 'INF0983'),
  /không hợp lệ/
);
assert.throws(
  () => parsePracticeBankPayload({
    title: 'Test',
    questions: [
      { id: 1, chapter: 'Chương 1', question: 'Q1', options: { A: '1', B: '2', C: '3', D: '4' }, answer: 'A' },
      { id: 1, chapter: 'Chương 1', question: 'Q2', options: { A: '1', B: '2', C: '3', D: '4' }, answer: 'B' }
    ]
  }, 'INF0983'),
  /Trùng mã câu hỏi/
);

// 3. Test balanced exam sampling & grading helpers.
const sampleRows = [];
for (let ch = 1; ch <= 6; ch += 1) {
  for (let i = 1; i <= 20; i += 1) {
    const id = (ch - 1) * 20 + i;
    sampleRows.push({
      id,
      external_id: id,
      chapter_index: ch,
      chapter_title: `Chương ${ch}`,
      question_text: `Câu ${id}`,
      options: { A: 'A', B: 'B', C: 'C', D: 'D' },
      correct_answer: 'A',
      explanation: `Giải thích ${id}`
    });
  }
}

const drawInf0983 = (count, rng, rows = parsed.questions) =>
  PracticeBankInternals.selectBalancedExamQuestions(rows, count, rng, 'INF0983');
for (const count of [10, 18, 50, 100]) {
  for (const rng of [() => 0, () => 0.999]) {
    const exam = drawInf0983(count, rng);
    assert.equal(exam.length, count);
    assert.equal(new Set(exam.map(q => q.external_id)).size, count);
    assert.equal(exam.filter(q => q.external_id >= 301).length, Math.round(count * 0.8));
    const sizes = parsed.chapters.map(ch => exam.filter(q => q.chapter_index === ch.index).length);
    assert.equal(Math.max(...sizes) - Math.min(...sizes) <= 1, true);
  }
}
const chapterOne = parsed.questions.filter(q => q.chapter_index === 1);
const limited = drawInf0983(100, () => 0, chapterOne);
assert.equal(limited.length, 100);
assert.equal(limited.filter(q => q.external_id >= 301).length, 65);
const boundary = [297, 298, 299, 300, 301, 302, 303, 304].map(external_id => ({ external_id, chapter_index: 1 }));
assert.equal(drawInf0983(5, () => 0, boundary).filter(q => q.external_id >= 301).length, 4);
assert.notEqual(drawInf0983(50, () => 0).filter(q => q.chapter_index === 1).length,
  drawInf0983(50, () => 0.999).filter(q => q.chapter_index === 1).length);

const picked = PracticeBankInternals.selectBalancedExamQuestions(sampleRows, 18, () => 0.5);
assert.equal(picked.length, 18);
assert.equal(PracticeBankInternals.DEFAULT_MOCK_EXAM_COUNT, 50, 'Mặc định thi thử phải là 50 câu');
assert.equal(PracticeBankInternals.computeExamTimeLimitSeconds(50), 1500, 'Thi thử 50 câu phải có giới hạn 25 phút (1500s)');
assert.equal(PracticeBankInternals.computeExamTimeLimitSeconds(20), 600, 'Thi thử 20 câu phải có giới hạn 10 phút (600s)');
const chapterCounts = new Map();
for (const row of picked) {
  chapterCounts.set(row.chapter_index, (chapterCounts.get(row.chapter_index) || 0) + 1);
}
assert.equal(chapterCounts.size, 6, 'Đề thi thử 18 câu phải phủ đều 6 chương');
for (let ch = 1; ch <= 6; ch += 1) {
  assert.equal(chapterCounts.get(ch), 3, `Mỗi chương nên có 3 câu khi chọn 18 câu / 6 chương`);
}

const qMap = new Map(sampleRows.slice(0, 4).map((r) => [String(r.id), r]));
const graded = PracticeBankInternals.gradeExamSubmission(
  [
    { questionId: '1', selectedAnswer: 'A' },
    { questionId: '2', selectedAnswer: 'B' },
    { questionId: '3', selectedAnswer: 'A' },
    { questionId: '4', selectedAnswer: null }
  ],
  qMap
);
assert.equal(graded.total_questions, 4);
assert.equal(graded.correct_count, 2);
assert.equal(graded.wrong_count, 1);
assert.equal(graded.skipped_count, 1);
assert.equal(graded.score_percent, 50);
assert.equal(graded.chapter_breakdown.length, 1);
assert.equal(graded.chapter_breakdown[0].accuracy_percent, 50);

// 3b. Verify mapQuestionRow anti-spoiler behavior for normal vs wrong-retry mode.
const answeredWrongRow = {
  id: 99,
  external_id: 12,
  chapter_index: 2,
  chapter_title: 'Chương 2',
  question_text: 'Câu hỏi từng làm sai?',
  options: { A: 'Đáp A', B: 'Đáp B', C: 'Đáp C', D: 'Đáp D' },
  correct_answer: 'C',
  explanation: 'Giải thích đáp án C.',
  selected_answer: 'B',
  is_correct: false,
  is_bookmarked: true,
  attempts: 3,
  wrong_count: 2,
  last_answered_at: '2026-11-30T10:00:00.000Z'
};

const normalMapped = PracticeBankInternals.mapQuestionRow(answeredWrongRow);
assert.equal(normalMapped.correct_answer, 'C');
assert.equal(normalMapped.explanation, 'Giải thích đáp án C.');
assert.equal(normalMapped.progress.selected_answer, 'B');
assert.equal(normalMapped.progress.is_correct, false);

const hiddenMapped = PracticeBankInternals.mapQuestionRow(answeredWrongRow, { hideAnswer: true });
assert.equal(hiddenMapped.correct_answer, null);
assert.equal(hiddenMapped.explanation, null);
assert.equal(hiddenMapped.progress.selected_answer, null);
assert.equal(hiddenMapped.progress.is_correct, null);
assert.equal(hiddenMapped.progress.is_bookmarked, true);
assert.equal(hiddenMapped.progress.attempts, 3);
assert.equal(hiddenMapped.progress.wrong_count, 2);

// 3c. Verify selectBankForRequest restricts mock exam to primary bank only.
const primaryBank = { id: 1, bank_key: 'primary', is_primary: true };
const supplementaryBank = { id: 2, bank_key: 'supplementary', is_primary: false };
assert.equal(
  PracticeBankInternals.selectBankForRequest([primaryBank, supplementaryBank], {
    bankKey: 'supplementary',
    primaryOnly: true
  }),
  primaryBank
);
assert.equal(
  PracticeBankInternals.selectBankForRequest([supplementaryBank], { primaryOnly: true }),
  null
);
assert.equal(
  PracticeBankInternals.selectBankForRequest([primaryBank, supplementaryBank], {
    bankKey: 'supplementary'
  }),
  supplementaryBank
);

// 4. Verify migration 077 & learning routes isolation.
const migrationSql = fs.readFileSync(path.join(ROOT, 'database', 'migrations', '077_course_practice_bank.sql'), 'utf8');
assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS course_practice_banks/);
assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS course_practice_questions/);
assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS course_practice_progress/);
assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS course_practice_exam_attempts/);
const migrationStatements = migrationSql
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
assert.equal(/course_quiz_sets|course_quiz_progress/i.test(migrationStatements), false, 'Migration 077 không được chạm bảng quiz cũ');

const routesSrc = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'routes', 'learning.routes.js'), 'utf8');
assert.match(routesSrc, /\/learning\/courses\/:courseCode\/practice-bank/);
assert.match(routesSrc, /\/learning\/courses\/:courseCode\/practice-bank\/questions\/:questionId\/answer/);
assert.match(routesSrc, /\/learning\/courses\/:courseCode\/practice-bank\/exam\/submit/);

// 5. Controller contract checks (auth + cache headers + error status propagation).
const originalResolve = BduIdentityService.resolveVerifiedMssv;
const originalGetSummary = PracticeBankService.getSummary;
const originalAnswerQuestion = PracticeBankService.answerQuestion;
const originalStartMockExam = PracticeBankService.startMockExam;
const originalSubmitMockExam = PracticeBankService.submitMockExam;

try {
  BduIdentityService.resolveVerifiedMssv = async () => '24050001';
  PracticeBankService.getSummary = async (mssv, courseCode, opts = {}) => {
    assert.equal(mssv, '24050001');
    assert.equal(courseCode, 'INF0983');
    assert.equal(opts.bankKey, undefined);
    return { enabled: true, bank: { course_code: 'INF0983' } };
  };

  const okSummary = fakeResponse();
  await PracticeBankController.getPracticeBankSummary(
    { headers: { authorization: 'Bearer ok' }, params: { courseCode: 'INF0983' } },
    okSummary.res
  );
  assert.equal(okSummary.state.statusCode, 200);
  assert.equal(okSummary.state.headers['Cache-Control'], 'private, no-store');
  assert.equal(okSummary.state.headers.Vary, 'Authorization');
  assert.equal(okSummary.state.body.result, true);
  assert.equal(okSummary.state.body.data.enabled, true);

  PracticeBankService.getSummary = async () => {
    const err = new Error('Môn học này không có trong dữ liệu học phần BDU của bạn.');
    err.status = 403;
    throw err;
  };
  const forbidden = fakeResponse();
  await PracticeBankController.getPracticeBankSummary(
    { headers: { authorization: 'Bearer ok' }, params: { courseCode: 'INF0983' } },
    forbidden.res
  );
  assert.equal(forbidden.state.statusCode, 403);
  assert.equal(forbidden.state.body.result, false);

  PracticeBankService.answerQuestion = async (_mssv, _courseCode, questionId, selectedAnswer) => ({
    question_id: questionId,
    selected_answer: selectedAnswer,
    is_correct: true,
    correct_answer: 'D',
    explanation: 'Đúng rồi.'
  });
  const ansRes = fakeResponse();
  await PracticeBankController.answerPracticeBankQuestion(
    {
      headers: { authorization: 'Bearer ok' },
      params: { courseCode: 'INF0983', questionId: '1' },
      body: { selectedAnswer: 'D' }
    },
    ansRes.res
  );
  assert.equal(ansRes.state.statusCode, 200);
  assert.equal(ansRes.state.body.data.is_correct, true);

  PracticeBankService.startMockExam = async (_mssv, _courseCode, opts = {}) => {
    assert.equal('bankKey' in opts, false, 'startMockExam không được nhận bankKey từ request');
    return { bank_id: '1', bank_key: 'primary', total_questions: 50, questions: [] };
  };
  const examStartRes = fakeResponse();
  await PracticeBankController.startPracticeMockExam(
    {
      headers: { authorization: 'Bearer ok' },
      params: { courseCode: 'INF0983' },
      query: { bank: 'supplementary' },
      body: { count: 50, bank: 'supplementary' }
    },
    examStartRes.res
  );
  assert.equal(examStartRes.state.statusCode, 200);
  assert.equal(examStartRes.state.body.data.bank_key, 'primary');

  PracticeBankService.submitMockExam = async (_mssv, _courseCode, opts = {}) => {
    assert.equal('bankKey' in opts, false, 'submitMockExam không được nhận bankKey từ request');
    return { total_questions: 1, correct_count: 1 };
  };
  const examSubmitRes = fakeResponse();
  await PracticeBankController.submitPracticeMockExam(
    {
      headers: { authorization: 'Bearer ok' },
      params: { courseCode: 'INF0983' },
      query: { bank: 'supplementary' },
      body: { answers: [{ questionId: '1', selectedAnswer: 'A' }], durationSeconds: 30, bank: 'supplementary' }
    },
    examSubmitRes.res
  );
  assert.equal(examSubmitRes.state.statusCode, 200);
} finally {
  BduIdentityService.resolveVerifiedMssv = originalResolve;
  PracticeBankService.getSummary = originalGetSummary;
  PracticeBankService.answerQuestion = originalAnswerQuestion;
  PracticeBankService.startMockExam = originalStartMockExam;
  PracticeBankService.submitMockExam = originalSubmitMockExam;
}

console.log('✅ Practice bank parser, helpers, migration isolation & controller tests passed.');
