import { WordFmtService } from '../../services/wordfmt.service.js';
import { CommunityRealtime } from '../../services/community-realtime.service.js';
import { ServiceLockService } from '../../services/service-lock.service.js';

// Ở kiến trúc 3 tầng, endpoint GET /api/version cho trình duyệt do tầng Frontend (Nginx)
// trả trực tiếp từ build.json. Hàm này chỉ giữ tương thích khi gọi thẳng backend (test/dev).
function resolveBuildId() {
  return String(process.env.BUILD_ID || '').trim() || null;
}

export const MetaController = {
  // 10. System: Queue Status & Metrics
  getQueueStatus(req, res) {
    return res.json({
      result: true,
      timestamp: new Date().toISOString(),
      wordFmtQueue: WordFmtService.getQueueStats(),
      communityRealtime: CommunityRealtime.getStatus()
    });
  },

  // 10a. System: deployed build id (fallback when queried directly on backend)
  getVersion(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ result: true, build_id: resolveBuildId() });
  },

  // 10b. System: trạng thái khóa dịch vụ bảo trì theo nhóm (endpoint công khai /api/status).
  async getServiceStatus(req, res) {
    const status = await ServiceLockService.getStatus();
    return res.json({
      result: true,
      data: {
        groups: status.groups
      }
    });
  },
};
