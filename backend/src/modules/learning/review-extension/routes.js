import { createHash, randomBytes } from 'node:crypto';
import { predict, predictBatch } from './client/solve.js';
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

const publicSolver = Symbol('public-review-solver');
const publicScope = 'review-extension:public-solve:v1';
const publicName = 'n-bypass-p';

export async function extensionZip({ publicEdition = false } = {}) {
  const zip = new AdmZip();
  for (const file of ['manifest.json', 'popup.html', 'popup.css', 'popup.js', 'worker.js', 'solve.js', 'reader.js', 'acb-main.js']) {
    let content = await readFile(new URL('./client/' + file, import.meta.url));
    if (publicEdition && file === 'manifest.json') {
      const manifest = JSON.parse(content);
      manifest.name = publicName;
      manifest.action.default_title = publicName;
      manifest.version_name = manifest.version + ' Public';
      content = Buffer.from(JSON.stringify(manifest, null, 2));
    }
    if (publicEdition && file === 'popup.html') {
      content = Buffer.from(content.toString().replaceAll('BDU Trắc nghiệm', publicName));
    }
    if (publicEdition && file === 'worker.js') {
      // A fresh, solve-only credential per ZIP. Never package the provider secret.
      const key = 'bdu_public_' + seal(publicScope);
      content = Buffer.from('const publicSolverKey = ' + JSON.stringify(key) + ';\n' + content);
    }
    zip.addFile(file, content);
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

function checkQuota(account) {
  if (!allowRequest('review-ai:' + account, { limit: 50, windowMs: 86400000 }) ||
      !allowRequest('review-ai:global', { limit: 1000, windowMs: 86400000 })) reject(429, 'Đã hết lượt AI hôm nay.');
}

async function explain(req, account) {
  await checkReview();
  const questions = await submitted(account, req.body?.id);
  const index = req.body?.index;
  if (!Number.isInteger(index) || !questions[index]) reject(400, 'Chọn câu cần giải thích.');
  const { question, choices, answer } = questions[index];
  const { rows: [config] } = await query('SELECT * FROM review_extension_ai WHERE id=1');
  if (!config?.enabled || !config.secret) reject(503, 'Quản trị viên chưa bật AI BDU.');
  checkQuota(account);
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

function sendZip(res, data, filename = 'bypass-pro.zip') {
  return res.attachment(filename).type('application/zip').send(data);
}

export async function downloadPublicExtension(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    return sendZip(res, await extensionZip({ publicEdition: true }), publicName + '.zip');
  } catch {
    return res.status(500).json({ result: false, message: 'Không thể tạo gói tiện ích.' });
  }
}

const digest = key => createHash('sha256').update(key).digest('hex');
async function issueKey(req, account) {
  const key = 'bdu_' + randomBytes(32).toString('hex');
  await query(`INSERT INTO review_extension_keys(account_mssv,digest) VALUES ($1,$2)
    ON CONFLICT(account_mssv) DO UPDATE SET digest=excluded.digest`, [account, digest(key)]);
  return { key };
}

async function keyOwner(header = '') {
  const packaged = /^Bearer bdu_public_([A-Za-z0-9+/]{40,128}={0,2})$/.exec(header);
  if (packaged) {
    try {
      if (unseal(packaged[1]) === publicScope) return publicSolver;
    } catch { /* Invalid or obsolete package. */ }
    reject(401, 'Khóa tiện ích không hợp lệ. Hãy tải lại bản công khai.');
  }
  if (!/^Bearer bdu_[a-f0-9]{64}$/.test(header)) reject(401, 'Khóa BDU không hợp lệ.');
  const { rows } = await query('SELECT account_mssv FROM review_extension_keys WHERE digest=$1', [digest(header.slice(7))]);
  if (!rows.length) reject(401, 'Khóa BDU đã bị thu hồi hoặc không hợp lệ.');
  return rows[0].account_mssv;
}

async function solve(req, account) {
  const batch = req.body?.items !== undefined;
  const items = batch ? req.body.items : [req.body];
  if (!Array.isArray(items) || !items.length || items.length > 10) reject(400, 'Mỗi lần chỉ nhận 1–10 câu.');
  const valid = x => typeof x === 'string' && x.length <= 2000 && normalize(x);
  const records = items.map(item => {
    const { question, choices } = item || {};
    if (!valid(question) || !Array.isArray(choices) || choices.length < 2 || choices.length > 10 ||
        !choices.every(valid) || new Set(choices.map(normalize)).size !== choices.length) reject(400, 'Câu hỏi không hợp lệ.');
    return bankRow({ text: question, options: choices, correctAnswer: 0 });
  });
  const { ai } = await checkReview();
  const { rows } = await query(`SELECT DISTINCT ON (fingerprint) fingerprint, answer FROM (
    SELECT fingerprint, answer, 0 AS priority FROM review_extension_questions WHERE fingerprint=ANY($1::text[])
    UNION ALL SELECT fingerprint, answer, 1 AS priority FROM review_extension_predictions WHERE fingerprint=ANY($1::text[])
    AND created_at > now() - interval '30 days') AS hits ORDER BY fingerprint, priority`,
    [records.map(row => row.fingerprint)]);
  const known = new Map(rows.map(row => [row.fingerprint, row.answer]));
  const indices = records.map((row, i) => items[i].choices.map(normalize).indexOf(known.get(row.fingerprint)));
  const missing = indices.flatMap((n, i) => n < 0 ? [i] : []);
  const result = () => batch ? { indices: indices.map(n => n < 0 ? null : n) } : { index: indices[0] };
  if (!missing.length) return result();
  if (!ai) {
    if (batch) return result();
    reject(404, 'Kho chưa có câu này và AI BDU đang tắt.');
  }
  const { rows: [config] } = await query('SELECT model,secret FROM review_extension_ai WHERE id=1 AND enabled AND review_enabled');
  if (!config?.secret) reject(503, 'AI BDU đang tắt.');
  if (account !== publicSolver) checkQuota(account);
  const pending = missing.map(i => items[i]);
  let predicted;
  try {
    const key = unseal(config.secret);
    predicted = pending.length === 1
      ? [await predict(key, config.model, pending[0].question, pending[0].choices)]
      : await predictBatch(key, config.model, pending);
  } catch { reject(502, 'AI BDU chưa xác định được đáp án.'); }
  for (const [position, index] of predicted.entries()) {
    if (index == null) continue;
    const i = missing[position];
    indices[i] = index;
    const row = records[i];
    await query(`INSERT INTO review_extension_predictions(fingerprint,question,choices,answer)
      VALUES ($1,$2,$3,$4) ON CONFLICT(fingerprint) DO UPDATE SET answer=excluded.answer, created_at=now()
      WHERE review_extension_predictions.created_at <= now() - interval '30 days'`,
      [row.fingerprint, row.question, JSON.stringify(row.choices), normalize(items[i].choices[index])]);
  }
  return result();
}

function endpoint(fn, admin = false, identify = header => BduIdentityService.resolveVerifiedMssv(header)) {
  return async (req, res) => {
    res.set('Cache-Control','private, no-store').vary('Authorization');
    try {
      if (!canIssueKeyOverConnection(req)) reject(400, 'Cần kết nối HTTPS.');
      const account = admin ? null : await identify(req.get('authorization'));
      if (!admin && !account) reject(401, 'Đăng nhập lại để tiếp tục.');
      if (!admin && account !== publicSolver && !allowRequest('review-ext:' + account, { limit: 30, windowMs: 60000 })) reject(429, 'Thử lại sau một phút.');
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
  router.post(root + '/solve', endpoint(solve, false, keyOwner));
  router.post(root + '/key', endpoint(issueKey));
  router.delete(root + '/key', endpoint(async (_req, account) => {
    await query('DELETE FROM review_extension_keys WHERE account_mssv=$1', [account]);
    return { revoked: true };
  }));
  router.get(root + '/version', async (_req, res, next) => {
    try {
      const { version } = JSON.parse(await readFile(new URL('./client/manifest.json', import.meta.url), 'utf8'));
      res.set('Cache-Control', 'no-store').json({ version });
    } catch (error) { next(error); }
  });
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
  router.get(root + '/download', endpoint(() => extensionZip()));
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
