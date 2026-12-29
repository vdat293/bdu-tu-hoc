import { BduIdentityService } from '../../services/bdu-identity.service.js';
import { allowRequest } from '../../utils/request-rate-limit.js';
import { Inf0983ExamService } from './inf0983-exam.service.js';

function examHandler(operation, fallbackMessage, limit) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.vary('Authorization');
    try {
      const authorization = req.headers.authorization;
      const account = await BduIdentityService.resolveVerifiedMssv(authorization);
      if (!allowRequest(`inf0983-exam:${operation}:${account}`, { limit, windowMs: 60_000 })) {
        return res.status(429).json({ result: false, message: 'Bạn thao tác quá nhanh, vui lòng thử lại.' });
      }
      const body = req.body || {};
      const data = operation === 'update'
        ? await Inf0983ExamService.update(account, req.params.attemptId, body, authorization)
        : await Inf0983ExamService[operation](account, body, authorization);
      if (operation === 'update' && body.action === 'reload') return res.sendStatus(204);
      return res.json({ result: true, data });
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) console.error(`[inf0983-exam] ${operation}:`, error.message);
      return res.status(status).json({ result: false, code: error.code, message: status >= 500 ? fallbackMessage : error.message });
    }
  };
}

export const Inf0983ExamController = {
  leaderboard: examHandler('leaderboard', 'Không thể tải bảng xếp hạng.', 60),
  get: examHandler('get', 'Không thể tải phòng thi. Vui lòng thử lại.', 60),
  validate: examHandler('validate', 'Chưa thể xác minh thông tin BDU. Vui lòng thử lại.', 30),
  start: examHandler('start', 'Không thể tạo đề thi. Vui lòng thử lại.', 15),
  block: examHandler('block', 'Không thể ghi nhận vi phạm.', 20),
  update: examHandler('update', 'Máy chủ chưa ghi nhận thao tác. Vui lòng thử lại.', 120),

  async getAdminSettings(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.vary('Authorization');
    try {
      const data = await Inf0983ExamService.getAdminSettings();
      return res.json({ result: true, data });
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) console.error('[inf0983-exam] getAdminSettings:', error.message);
      return res.status(status).json({
        result: false,
        code: error.code,
        message: status >= 500 ? 'Không thể tải cài đặt phòng thi INF0983.' : error.message
      });
    }
  },

  async updateAdminSettings(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.vary('Authorization');
    try {
      const data = await Inf0983ExamService.updateAdminSettings(
        req.body || {},
        req.identityAdminMssv || null
      );
      return res.json({ result: true, data });
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) console.error('[inf0983-exam] updateAdminSettings:', error.message);
      return res.status(status).json({
        result: false,
        code: error.code,
        message: status >= 500 ? 'Không thể cập nhật cài đặt phòng thi INF0983.' : error.message
      });
    }
  }
};
