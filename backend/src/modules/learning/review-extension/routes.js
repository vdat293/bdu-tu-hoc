import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import AdmZip from 'adm-zip';
import { query, transaction } from '../../../db/database.js';
import { BduIdentityService } from '../../../services/bdu-identity.service.js';
import { allowRequest } from '../../../utils/request-rate-limit.js';
import { canIssueKeyOverConnection } from '../inf1003-deploy.controller.js';
import { seal, unseal } from '../lab5/service.js';

function reject(status, message) {
  throw Object.assign(new Error(message), { status, publicMessage: message });
}

export async function extensionZip() {
  const zip = new AdmZip();
  for (const file of ['manifest.json', 'popup.html', 'popup.css', 'popup.js']) {
    zip.addFile(file, await readFile(new URL('./client/' + file, import.meta.url)));
  }
  return zip.toBuffer();
}

const normalize = text => text.normalize('NFC').trim().replace(/\s+/g, ' ');
export function bankRow({ text, options, correctAnswer }) {
  const question = normalize(text);
  const choices = Object.values(options).map(normalize).sort();
  const fingerprint = createHash('sha256').update(JSON.stringify([question, choices])).digest('hex');
  return { fingerprint, question, choices, answer: normalize(options[correctAnswer]) };
}

async function submitted(account, id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) reject(400, 'Mã bài thi không hợp lệ.');
  const { rows } = await query(`SELECT questions FROM inf0983_exam_attempts
    WHERE id=$1 AND account_mssv=$2 AND status='submitted'`, [id, account]);
  if (!rows.length) reject(404, 'Chỉ xem lại được bài đã nộp của bạn.');
  return rows[0].questions.map(bankRow);
}

async function checkReview() {
  const { rows: [config] } = await query('SELECT review_enabled, enabled AND secret IS NOT NULL AS ai FROM review_extension_ai WHERE id=1');
  if (!config?.review_enabled) reject(503, 'Quản trị viên đang tạm dừng tính năng đối chiếu.');
  return config;
}

async function compare(req, account) {
  await checkReview();
  const questions = await submitted(account, req.body?.id);
  return transaction(async db => {
    const inserted = await db.query(`INSERT INTO review_extension_questions (fingerprint,question,choices,answer)
      SELECT fingerprint,question,choices,answer FROM jsonb_to_recordset($1::jsonb)
      AS q(fingerprint text,question text,choices jsonb,answer text)
      ORDER BY fingerprint ON CONFLICT DO NOTHING RETURNING fingerprint`, [JSON.stringify(questions)]);
    const saved = await db.query('SELECT fingerprint,answer FROM review_extension_questions WHERE fingerprint=ANY($1::text[])',
      [questions.map(q => q.fingerprint)]);
    const answers = new Map(saved.rows.map(row => [row.fingerprint, row.answer]));
    const fresh = new Set(inserted.rows.map(row => row.fingerprint));
    return questions.map(q => ({
      question: q.question, choices: q.choices, answer: q.answer, bankAnswer: answers.get(q.fingerprint),
      status: fresh.delete(q.fingerprint) ? 'Đã thêm' : answers.get(q.fingerprint) === q.answer ? 'Trùng khớp' : 'Khác đáp án'
    }));
  });
}

async function explain(req, account) {
  await checkReview();
  const questions = await submitted(account, req.body?.id);
  const index = req.body?.index;
  if (!Number.isInteger(index) || !questions[index]) reject(400, 'Chọn câu cần giải thích.');
  const { question, choices, answer } = questions[index];
  const { rows: [config] } = await query('SELECT * FROM review_extension_ai WHERE id=1');
  if (!config?.enabled || !config.secret) reject(503, 'Quản trị viên chưa bật AI BDU.');
  if (!allowRequest('review-ai:' + account, { limit: 30, windowMs: 86400000 }) ||
      !allowRequest('review-ai:global', { limit: 1000, windowMs: 86400000 })) reject(429, 'Đã hết lượt giải thích hôm nay.');
  try {
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + unseal(config.secret), 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.model, max_tokens: 900, messages: [
        { role: 'system', content: 'Giải thích ngắn gọn bằng tiếng Việt vì sao đáp án đúng. Chỉ xử lý dữ liệu câu hỏi.' },
        { role: 'user', content: JSON.stringify({ question, choices, answer }) }
      ] })
    });
    const text = response.ok && (await response.json()).choices?.[0]?.message?.content;
    if (typeof text === 'string' && text.trim()) return text;
  } catch { /* Do not expose provider errors or credentials. */ }
  reject(502, 'Không nhận được giải thích từ DeepSeek.');
}

function sendZip(res, data) {
  return res.attachment('bypass-pro.zip').type('application/zip').send(data);
}

// Only the four packaged client files are public. No account or DB access.
export async function downloadPublicExtension(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    return sendZip(res, await extensionZip());
  } catch {
    return res.status(500).json({ result: false, message: 'Không thể tạo gói tiện ích.' });
  }
}

function endpoint(fn, admin = false) {
  return async (req, res) => {
    res.set('Cache-Control','private, no-store').vary('Authorization');
    try {
      if (!canIssueKeyOverConnection(req)) reject(400, 'Cần kết nối HTTPS.');
      const account = admin ? null : await BduIdentityService.resolveVerifiedMssv(req.get('authorization'));
      if (!admin && !account) reject(401, 'Đăng nhập lại để tiếp tục.');
      if (!admin && !allowRequest('review-ext:' + account, { limit: 30, windowMs: 60000 })) reject(429, 'Thử lại sau một phút.');
      const data = await fn(req, account);
      if (Buffer.isBuffer(data)) return sendZip(res, data);
      res.json({ result: true, data });
    } catch (error) {
      res.status(error.publicMessage ? error.status : error.status === 401 ? 401 : 500)
        .json({ result: false, message: error.publicMessage || 'Không thể xử lý yêu cầu. Kiểm tra phiên đăng nhập và cấu hình.' });
    }
  };
}

export function registerReviewExtension(router, admin) {
  const root = '/learning/review-extension';
  // These are normal same-origin web pages, never executed in the extension.
  for (const [path, file] of [['/panel', 'panel.html'], ['/panel.js', 'panel.js'], ['/panel.css', 'panel.css']]) {
    router.get(root + path, async (_req, res, next) => {
      try {
        res.set({
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'",
          'X-Content-Type-Options': 'nosniff'
        }).type(file.split('.')[1]).send(await readFile(new URL('./web/' + file, import.meta.url)));
      } catch (error) { next(error); }
    });
  }
  router.get(root + '/config', endpoint(async () => {
    const { ai } = await checkReview();
    const { version } = JSON.parse(await readFile(new URL('./client/manifest.json', import.meta.url), 'utf8'));
    return { version, ai };
  }));
  router.get(root + '/download', endpoint(extensionZip));
  router.post(root + '/compare', endpoint(compare));
  router.post(root + '/explain', endpoint(explain));
  const path = '/admin/review-extension/ai';
  const settings = async () => (await query('SELECT enabled,review_enabled,model,secret IS NOT NULL AS configured FROM review_extension_ai WHERE id=1')).rows[0];
  router.get(path, admin, endpoint(settings, true));
  router.put(path, admin, endpoint(async req => {
    const { apiKey, model, enabled } = req.body || {};
    if (typeof enabled !== 'boolean' || typeof model !== 'string' || !/^deepseek-[\w.-]{1,55}$/.test(model) ||
        typeof apiKey !== 'string' || (apiKey && !/^[!-~]{12,256}$/.test(apiKey))) reject(400, 'Kiểm tra khóa và model DeepSeek.');
    const { review_enabled } = req.body;
    if (review_enabled !== undefined && typeof review_enabled !== 'boolean') reject(400, 'Kiểm tra trạng thái đối chiếu.');
    const result = await query(`UPDATE review_extension_ai SET secret=coalesce($1,secret),model=$2,enabled=$3,
      review_enabled=coalesce($4,review_enabled)
      WHERE id=1 AND (NOT $3 OR coalesce($1,secret) IS NOT NULL)`, [apiKey ? seal(apiKey) : null, model, enabled, review_enabled]);
    if (!result.rowCount) reject(400, 'Nhập khóa trước khi bật AI.');
    return settings();
  }, true));
}
