import crypto from 'node:crypto';
import { TrafficService } from '../../services/traffic.service.js';
import { BduIdentityService } from '../../services/bdu-identity.service.js';
import { IdentityAdminService } from '../../services/identity-admin.service.js';
import { BduService } from '../../services/bdu.service.js';
import { AcademicRankingService } from '../../services/academic-ranking.service.js';
import { OdpSyncService } from '../../services/odp-sync.service.js';
import { RankingSchedulerService } from '../../services/ranking-scheduler.service.js';
import { SystemSettingsService } from '../../services/system-settings.service.js';
import { ServiceLockService } from '../../services/service-lock.service.js';
import { TrafficInsightsService } from './traffic-insights.service.js';
import { InteractionTelemetryService } from './interaction-telemetry.service.js';
import { VpsMonitorService } from './vps-monitor.service.js';
import { describeApiAction, featureLabelForId } from './action-translator.js';
import { CommunityRealtime } from '../../services/community-realtime.service.js';
import { isDatabaseConfigured, query } from '../../db/database.js';

function normalizeMssv(value) {
  return String(value || '').trim().toUpperCase();
}

// The owner MSSV is an identifier, never a credential. Key access must use the
// dedicated ADMIN_DASHBOARD_KEY secret so leaking an MSSV grants nothing.
function isSecretMatch(provided, expected) {
  if (!expected) return false;
  const providedBuffer = Buffer.from(String(provided));
  const expectedBuffer = Buffer.from(String(expected));
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const MAX_LOGIN_FAILURE_ENTRIES = 1000;
const loginFailures = new Map();

function clientIp(req) {
  // Chỉ tin proxy header khi Express đã cấu hình trust proxy (app.set('trust proxy', ...)).
  // Dùng req.ip để tránh attacker spoof x-forwarded-for nhằm đổi bucket rate limit.
  return String(req?.ip || req?.socket?.remoteAddress || 'unknown');
}

function getLoginThrottle(req) {
  const key = clientIp(req);
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) {
    loginFailures.delete(key);
    return { blocked: false };
  }
  if (entry.count >= LOGIN_MAX_FAILURES) {
    return {
      blocked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.firstAt + LOGIN_WINDOW_MS - now) / 1000))
    };
  }
  return { blocked: false };
}

function recordLoginFailure(req) {
  const key = clientIp(req);
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) {
    loginFailures.delete(key);
    if (loginFailures.size >= MAX_LOGIN_FAILURE_ENTRIES) {
      for (const [ip, state] of loginFailures) {
        if (now - state.firstAt > LOGIN_WINDOW_MS) loginFailures.delete(ip);
      }
    }
    while (loginFailures.size >= MAX_LOGIN_FAILURE_ENTRIES) {
      const oldestKey = loginFailures.keys().next().value;
      if (oldestKey === undefined) break;
      loginFailures.delete(oldestKey);
    }
    loginFailures.set(key, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
}

function clearLoginFailures(req) {
  loginFailures.delete(clientIp(req));
}

const RANKING_SETTING_KEY = 'ranking_sync';

/**
 * Trạng thái công tắc đồng bộ xếp hạng cho /admin.
 * - enabled: công tắc admin lưu trong system_settings (mặc định bật)
 * - env_enabled: công tắc cứng cấp deploy RANKING_SYNC_ENABLED
 * - effective_enabled: chỉ chạy khi cả hai cùng bật
 */
async function buildRankingSyncStatus() {
  const envEnabled = process.env.RANKING_SYNC_ENABLED !== 'false';
  const [record, status] = await Promise.all([
    SystemSettingsService.getRecord(RANKING_SETTING_KEY).catch(() => null),
    AcademicRankingService.getStatus().catch(() => ({
      configured: false,
      latestRun: null
    }))
  ]);
  const adminEnabled = record && typeof record.value?.enabled === 'boolean'
    ? record.value.enabled
    : true;
  const latest = status.latestRun;
  return {
    enabled: adminEnabled,
    env_enabled: envEnabled,
    effective_enabled: envEnabled && adminEnabled,
    configured: status.configured,
    scheduler_started: RankingSchedulerService.isStarted(),
    sync_hour: Number.parseInt(process.env.RANKING_SYNC_HOUR || '3', 10),
    next_run_at: RankingSchedulerService.getNextRunAt(),
    setting_updated_at: record?.updated_at || null,
    setting_updated_by: record?.updated_by || null,
    latest_run: latest ? {
      status: latest.status,
      trigger_source: latest.trigger_source,
      started_at: latest.started_at,
      completed_at: latest.completed_at,
      target_nkhk: latest.target_nkhk,
      student_count: latest.student_count,
      has_warnings: Array.isArray(latest.metadata?.warnings) && latest.metadata.warnings.length > 0
    } : null
  };
}

export const AdminDashboardController = {
  /**
   * Đăng nhập Admin Dashboard bằng một trong hai cách:
   * 1. MSSV + mật khẩu tài khoản BDU của quản trị viên (owner/identity_admin)
   * 2. Mã khóa kỹ thuật ADMIN_DASHBOARD_KEY (dành cho ops/script)
   * MSSV owner không bao giờ là mật khẩu.
   */
  async login(req, res) {
    try {
      const throttle = getLoginThrottle(req);
      if (throttle.blocked) {
        res.setHeader('Retry-After', String(throttle.retryAfterSeconds));
        return res.status(429).json({
          result: false,
          message: 'Quá nhiều lần đăng nhập sai. Vui lòng thử lại sau ít phút.'
        });
      }

      const { username, password, key } = req.body || {};
      const ownerMssv = normalizeMssv(process.env.SYSTEM_OWNER_MSSV);
      const configuredKey = process.env.ADMIN_DASHBOARD_KEY || process.env.SYSTEM_ADMIN_KEY;

      // 1. Technical key only. Never the owner MSSV.
      if (key) {
        if (!isSecretMatch(String(key).trim(), configuredKey)) {
          recordLoginFailure(req);
          return res.status(401).json({
            result: false,
            message: 'Thông tin đăng nhập quản trị không hợp lệ.'
          });
        }
        clearLoginFailures(req);
        return res.json({
          result: true,
          adminKey: String(key).trim(),
          message: 'Mở khóa Admin Dashboard thành công!'
        });
      }

      // 2. MSSV + mật khẩu tài khoản BDU (chỉ owner/identity_admin)
      // Xác thực mật khẩu BDU TRƯỚC khi kiểm tra quyền quản trị và trả cùng HTTP 401
      // chung cho cả sai mật khẩu lẫn không đủ quyền để không lộ danh sách MSSV admin.
      if (username && password) {
        const cleanUser = normalizeMssv(username);
        let data;
        try {
          data = await BduService.login(cleanUser, password);
        } catch (loginErr) {
          recordLoginFailure(req);
          const status = loginErr?.status && loginErr.status >= 500 ? loginErr.status : 401;
          return res.status(status).json({
            result: false,
            message: status >= 500
              ? (loginErr.message || 'Lỗi kết nối xác thực BDU.')
              : 'Thông tin đăng nhập quản trị không hợp lệ.'
          });
        }

        const verifiedMssv = normalizeMssv(data?.mssv || cleanUser);
        const isOwner = Boolean(ownerMssv) && verifiedMssv === ownerMssv;
        const isRoleAdmin = isOwner
          || (await Promise.all([
            IdentityAdminService.hasRole(verifiedMssv, 'owner'),
            IdentityAdminService.hasRole(verifiedMssv, 'identity_admin')
          ])).some(Boolean);

        if (!isRoleAdmin) {
          recordLoginFailure(req);
          return res.status(401).json({
            result: false,
            message: 'Thông tin đăng nhập quản trị không hợp lệ.'
          });
        }

        BduIdentityService.register(data.token, verifiedMssv, { expiresIn: data.expires_in });
        req.verifiedMssv = verifiedMssv;
        clearLoginFailures(req);

        return res.json({
          result: true,
          token: data.token,
          mssv: verifiedMssv,
          name: data.name,
          message: `Xin chào Quản trị viên ${data.name || verifiedMssv}!`
        });
      }

      return res.status(400).json({
        result: false,
        message: 'Vui lòng đăng nhập bằng MSSV + mật khẩu BDU hoặc mã khóa kỹ thuật.'
      });
    } catch (err) {
      recordLoginFailure(req);
      return res.status(err.status || 500).json({
        result: false,
        message: err.message || 'Lỗi đăng nhập quản trị.'
      });
    }
  },

  /**
   * Middleware kiểm tra quyền truy cập Admin Dashboard:
   * 1. Header `x-admin-key` khớp ADMIN_DASHBOARD_KEY/SYSTEM_ADMIN_KEY (ops/script)
   * 2. Hoặc Bearer token BDU của tài khoản owner/identity_admin
   */
  async requireAdmin(req, res, next) {
    try {
      const ownerMssv = normalizeMssv(process.env.SYSTEM_OWNER_MSSV);
      const configuredKey = process.env.ADMIN_DASHBOARD_KEY || process.env.SYSTEM_ADMIN_KEY;
      const providedKey = req.headers['x-admin-key'];

      if (providedKey) {
        const throttle = getLoginThrottle(req);
        if (throttle.blocked) {
          res.setHeader?.('Retry-After', String(throttle.retryAfterSeconds));
          return res.status(429).json({
            result: false,
            message: 'Quá nhiều lần xác thực quản trị sai. Vui lòng thử lại sau ít phút.'
          });
        }
        if (isSecretMatch(String(providedKey).trim(), configuredKey)) {
          clearLoginFailures(req);
          req.isAdminKeyAuthorized = true;
          // Never persist the configured dashboard key as an identity in logs.
          req.identityAdminMssv = 'ADMIN_KEY';
          return next();
        }
        recordLoginFailure(req);
        return res.status(401).json({
          result: false,
          message: 'Thông tin đăng nhập quản trị không hợp lệ.'
        });
      }

      const authHeader = req.headers.authorization;
      if (!authHeader) {
        return res.status(401).json({
          result: false,
          message: 'Yêu cầu quyền quản trị viên. Vui lòng đăng nhập.'
        });
      }

      const actor = await BduIdentityService.resolveVerifiedMssv(authHeader);
      const isEnvOwner = Boolean(ownerMssv && actor === ownerMssv);
      const isAuthorizedAdmin = isEnvOwner
        || (await Promise.all([
          IdentityAdminService.hasRole(actor, 'owner'),
          IdentityAdminService.hasRole(actor, 'identity_admin')
        ])).some(Boolean);

      if (!isAuthorizedAdmin) {
        return res.status(403).json({
          result: false,
          message: 'Tài khoản không có quyền quản trị.'
        });
      }

      req.identityAdminMssv = actor;
      return next();
    } catch (err) {
      return res.status(err.status || 500).json({
        result: false,
        message: err.message || 'Lỗi xác thực quyền quản trị.'
      });
    }
  },

  async getOverview(req, res) {
    try {
      const { timeRange } = req.query;
      const data = await TrafficService.getOverviewStats({ timeRange });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getOverview:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy dữ liệu tổng quan lưu lượng.' });
    }
  },

  async getTimeline(req, res) {
    try {
      const { timeRange } = req.query;
      const data = await TrafficService.getTimeline({ timeRange });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getTimeline:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy dữ liệu biểu đồ lưu lượng.' });
    }
  },

  async getEndpoints(req, res) {
    try {
      const { timeRange, limit } = req.query;
      const data = await TrafficService.getTopEndpoints({ timeRange, limit });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getEndpoints:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy danh sách top endpoints.' });
    }
  },

  async getUsers(req, res) {
    try {
      const { timeRange, limit } = req.query;
      const data = await TrafficService.getTopUsers({ timeRange, limit });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getUsers:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy danh sách top sinh viên hoạt động.' });
    }
  },

  async getVisitedStudents(req, res) {
    try {
      const { page, limit, search, filter, sortBy, sortDir } = req.query;
      const data = await TrafficService.getVisitedStudents({ page, limit, search, filter, sortBy, sortDir });
      const mssvList = Array.isArray(data?.students) ? data.students.map((s) => s.mssv).filter(Boolean) : [];
      if (isDatabaseConfigured() && mssvList.length > 0) {
        try {
          const uiRes = await query(`
            SELECT
              mssv,
              COUNT(*) FILTER (WHERE event_type IN ('page_view', 'click', 'action', 'search'))::int AS interaction_count,
              (ARRAY_AGG(feature_id ORDER BY created_at DESC) FILTER (WHERE feature_id <> 'other'))[1] AS recent_feature,
              MAX(created_at) AS last_interaction_at
            FROM user_interaction_events
            WHERE mssv = ANY($1::text[])
            GROUP BY mssv;
          `, [mssvList]);
          const uiMap = new Map((uiRes.rows ?? []).map((r) => [r.mssv, r]));
          data.students = data.students.map((s) => {
            const ui = uiMap.get(s.mssv);
            const featureId = ui?.recent_feature || null;
            return {
              ...s,
              interaction_count: ui?.interaction_count || 0,
              recent_feature: featureId,
              recent_feature_label: featureId ? featureLabelForId(featureId) : null,
              last_interaction_at: ui?.last_interaction_at || null
            };
          });
        } catch {
          // Bỏ qua êm nếu bảng user_interaction_events chưa được migrate
        }
      }
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getVisitedStudents:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy danh sách sinh viên đã vào web.' });
    }
  },

  async getDevices(req, res) {
    try {
      const { timeRange } = req.query;
      const data = await TrafficService.getDeviceStats({ timeRange });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getDevices:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy thông kê thiết bị.' });
    }
  },

  async getLogs(req, res) {
    try {
      const { page, limit, mssv, ip, status, path, route, method, search, hideNoise, timeRange } = req.query;
      const data = await TrafficService.getDetailedLogs({
        page,
        limit,
        mssv,
        ip,
        status,
        path,
        route,
        method,
        search,
        hideNoise,
        timeRange
      });
      if (Array.isArray(data?.logs)) {
        data.logs = data.logs.map((log) => {
          const translated = describeApiAction(log.method, log.route || log.path);
          return {
            ...log,
            actionLabel: translated.label,
            featureId: translated.featureId,
            featureLabel: translated.featureLabel,
            isNoise: translated.isNoise
          };
        });
      }
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getLogs:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể tải danh sách nhật ký truy cập.' });
    }
  },

  async getRoutes(req, res) {
    try {
      const { timeRange } = req.query;
      const data = await TrafficService.getDistinctRoutes({ timeRange });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getRoutes:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể tải danh sách API.' });
    }
  },

  async getUserActivity(req, res) {
    try {
      const { timeRange } = req.query;
      const data = await TrafficService.getUserActivity({
        mssv: req.params.mssv,
        timeRange
      });
      if (!data) {
        return res.status(404).json({ result: false, message: 'Không tìm thấy dữ liệu hoạt động của sinh viên này.' });
      }
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getUserActivity:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể tải dấu vết hoạt động của sinh viên.' });
    }
  },

  async getSystem(req, res) {
    try {
      const data = await TrafficService.getSystemMetrics();
      data.telemetry = InteractionTelemetryService.getBufferStats();
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getSystem:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy thông số hệ thống.' });
    }
  },

  async purgeLogs(req, res) {
    try {
      const { olderThanDays, scope = 'all' } = req.body || {};
      const purgeTraffic = scope === 'all' || scope === 'traffic';
      const purgeInteractions = scope === 'all' || scope === 'interactions';
      const [trafficRes, interactionRes] = await Promise.all([
        purgeTraffic ? TrafficService.purgeLogs({ olderThanDays }) : Promise.resolve({ deletedCount: 0 }),
        purgeInteractions ? InteractionTelemetryService.purgeEvents({ olderThanDays }) : Promise.resolve({ deletedCount: 0 })
      ]);
      const trafficDeletedCount = trafficRes.deletedCount || 0;
      const interactionDeletedCount = interactionRes.deletedCount || 0;
      const deletedCount = trafficDeletedCount + interactionDeletedCount;
      return res.json({
        result: true,
        message: `Đã dọn dẹp ${trafficDeletedCount} HTTP logs và ${interactionDeletedCount} sự kiện tương tác cũ.`,
        data: { deletedCount, trafficDeletedCount, interactionDeletedCount }
      });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi purgeLogs:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể thực hiện dọn dẹp log.' });
    }
  },

  /**
   * Công tắc đồng bộ xếp hạng: bật/tắt chỉ ảnh hưởng lần chạy 03:00 kế tiếp,
   * không kích hoạt đồng bộ ngay. Dữ liệu snapshot cũ vẫn được phục vụ.
   */
  async getRankingSync(req, res) {
    try {
      const data = await buildRankingSyncStatus();
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getRankingSync:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể đọc trạng thái đồng bộ xếp hạng.' });
    }
  },

  async updateRankingSync(req, res) {
    try {
      const { enabled } = req.body || {};
      if (typeof enabled !== 'boolean') {
        return res.status(400).json({
          result: false,
          message: 'Trường enabled phải là true hoặc false.'
        });
      }
      if (!isDatabaseConfigured()) {
        return res.status(503).json({
          result: false,
          message: 'Chưa cấu hình database nên không lưu được cấu hình.'
        });
      }
      await SystemSettingsService.set(
        RANKING_SETTING_KEY,
        { enabled },
        req.identityAdminMssv || null
      );
      console.log(
        `[AdminDashboard] ranking_sync.enabled=${enabled} bởi ${req.identityAdminMssv || 'unknown'}`
      );
      const data = await buildRankingSyncStatus();
      return res.json({
        result: true,
        message: enabled
          ? 'Đã bật đồng bộ xếp hạng: sẽ chạy vào 03:00 kế tiếp.'
          : 'Đã tắt đồng bộ xếp hạng: các lần chạy 03:00 sẽ bị bỏ qua.',
        data
      });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi updateRankingSync:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lưu cấu hình đồng bộ xếp hạng.' });
    }
  },

  /**
   * Kho ODP (tab riêng của /admin): lần chạy đồng bộ gần nhất từ bảng
   * `odp_sync_runs` + giờ/lần chạy kế tiếp của lịch 03:00 (dùng chung
   * `RankingSchedulerService`). Chỉ ĐỌC — không kích hoạt đồng bộ.
   */
  async getOdpSync(req, res) {
    try {
      // Lỗi DB ở một endpoint trạng thái không được làm trắng cả tab: trả
      // `latest_run: null` để panel hiện "chưa có lần chạy" thay vì 500.
      let latestRun = null;
      try {
        latestRun = await OdpSyncService.getLatestRun();
      } catch (error) {
        console.error('[AdminDashboard] Lỗi đọc odp_sync_runs:', error.message);
      }
      return res.json({
        result: true,
        data: {
          ready: OdpSyncService.isReady(),
          configured: isDatabaseConfigured(),
          sync_hour: Number.parseInt(process.env.RANKING_SYNC_HOUR || '3', 10),
          next_run_at: RankingSchedulerService.getNextRunAt(),
          latest_run: latestRun
        }
      });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getOdpSync:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể đọc trạng thái kho ODP.' });
    }
  },

  /**
   * Nút "Chạy ngay": kéo kho ODP thủ công (`triggerSource: 'manual'`).
   * `OdpSyncService.sync` đã bọc advisory lock nên gọi trùng sẽ trả `skipped`;
   * lỗi từng bảng không ném ra ngoài mà nằm trong `data.errors`.
   */
  async runOdpSync(req, res) {
    try {
      if (!isDatabaseConfigured()) {
        return res.status(503).json({
          result: false,
          message: 'Chưa cấu hình database nên không chạy được đồng bộ kho ODP.'
        });
      }
      const data = await OdpSyncService.sync({ triggerSource: 'manual' });
      if (data.skipped) {
        return res.json({
          result: true,
          message: 'Một tiến trình khác đang đồng bộ kho ODP; bỏ qua lần này.',
          data
        });
      }
      const errorCount = Array.isArray(data.errors) ? data.errors.length : 0;
      return res.json({
        result: true,
        message: errorCount > 0
          ? `Đồng bộ kho ODP xong nhưng ${errorCount} bảng lỗi (giữ nguyên dữ liệu cũ).`
          : `Đã đồng bộ kho ODP xong (${Object.keys(data.counts || {}).length} bảng).`,
        data
      });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi runOdpSync:', err.message);
      const status = err.status || 500;
      return res.status(status).json({
        result: false,
        message: status < 500
          ? (err.message || 'Không chạy được đồng bộ kho ODP.')
          : 'Không chạy được đồng bộ kho ODP.'
      });
    }
  },

  /**
   * Công tắc khóa dịch vụ bảo trì theo nhóm cho /admin.
   *
   * GET chỉ đọc trạng thái đầy đủ (groups + catalog + updated_at/updated_by) từ
   * ServiceLockService.getAdminStatus(); controller KHÔNG tự biết key/shape của
   * bảng setting. PUT ghi ĐÚNG một nhóm qua setGroupStatus rồi, chỉ khi nhóm
   * `community` chuyển sang khóa mới đóng mọi WebSocket đang mở để tab online
   * nhận màn hình bảo trì ngay (khóa nhóm khác không đụng tới realtime).
   */
  async getServiceLock(req, res) {
    try {
      const data = await ServiceLockService.getAdminStatus();
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getServiceLock:', err.message);
      return res.status(err.status || 500).json({
        result: false,
        message: 'Không thể đọc trạng thái khóa dịch vụ.'
      });
    }
  },

  async setServiceLock(req, res) {
    try {
      const { group, locked, title, message } = req.body || {};

      // Chặn ngay tại controller (như updateRankingSync) để payload sai không
      // chạm tới service và luôn trả 400 nhất quán. Chỉ kiểm tra kiểu sơ bộ
      // (group là chuỗi, locked là boolean); service sẽ từ chối group lạ,
      // portal hoặc nội dung quá dài bằng lỗi 400 chi tiết.
      if (typeof group !== 'string' || typeof locked !== 'boolean') {
        return res.status(400).json({
          result: false,
          message: 'Trường group phải là chuỗi và locked phải là true hoặc false.'
        });
      }

      // ServiceLockService coi null là dữ liệu sai (400) nhưng undefined/'' là
      // "dùng nội dung mặc định". Ô nhập trống của form gửi '' nên giữ nguyên;
      // tuyệt đối không đổi giá trị rỗng thành null ở đây.
      const data = await ServiceLockService.setGroupStatus(
        { group, locked, title, message },
        req.identityAdminMssv || 'ADMIN_KEY'
      );

      // Chỉ đóng realtime khi nhóm community chuyển sang trạng thái khóa; mở
      // khóa hoặc khóa nhóm khác không đụng tới client đang kết nối vì các
      // tính năng đó không dùng kênh WebSocket cộng đồng.
      if (group === 'community' && locked === true) {
        CommunityRealtime.disconnectAllForMaintenance();
      } else if (group === 'games' && locked === true) {
        CommunityRealtime.evictGameRoomsForMaintenance?.();
      }

      // Hiển thị tên nhóm bằng label tiếng Việt từ catalog của
      // getAdminStatus/setGroupStatus thay vì lộ id kỹ thuật (vd `vocab`);
      // thiếu catalog (bản ghi cũ) thì rơi về id để message không rỗng.
      const catalog = Array.isArray(data?.catalog) ? data.catalog : [];
      const label = catalog.find((item) => item?.id === group)?.label || group;

      return res.json({
        result: true,
        message: locked
          ? `Đã khóa nhóm ${label} để bảo trì.`
          : `Đã mở khóa nhóm ${label}.`,
        data
      });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi setServiceLock:', err.message);
      const status = err.status || 500;
      // Lỗi validate (4xx) cần giữ thông báo cụ thể cho admin; lỗi hệ thống
      // (5xx) trả chuỗi cố định để không lộ chi tiết bảng/cột Postgres.
      return res.status(status).json({
        result: false,
        message: status < 500
          ? (err.message || 'Dữ liệu khóa dịch vụ không hợp lệ.')
          : 'Không thể lưu trạng thái khóa dịch vụ.'
      });
    }
  },

  /**
   * 5 endpoint phân tích hành vi cho tab Insights (/admin).
   *
   * Vì sao bọc try/catch theo cùng một khuôn: service để lỗi DB nổi lên nên
   * controller phải đổi mọi lỗi lạ thành 500 với chuỗi cố định, tránh lộ chi
   * tiết SQL ra cho client; chỉ lỗi có `status` 4xx mới giữ message gốc.
   */
  async getInsightsFeatures(req, res) {
    try {
      const { timeRange } = req.query || {};
      const data = await TrafficInsightsService.getFeatures({ timeRange });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInsightsFeatures:', err.message);
      const status = err.status || 500;
      return res.status(status).json({
        result: false,
        message: status < 500
          ? (err.message || 'Tham số phân tích tính năng không hợp lệ.')
          : 'Không thể lấy dữ liệu phân tích tính năng.'
      });
    }
  },

  async getInsightsHours(req, res) {
    try {
      const { timeRange } = req.query || {};
      const data = await TrafficInsightsService.getHourHeatmap({ timeRange });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInsightsHours:', err.message);
      const status = err.status || 500;
      return res.status(status).json({
        result: false,
        message: status < 500
          ? (err.message || 'Tham số khung giờ không hợp lệ.')
          : 'Không thể lấy dữ liệu khung giờ truy cập.'
      });
    }
  },

  async getInsightsCohort(req, res) {
    try {
      const { timeRange } = req.query || {};
      const data = await TrafficInsightsService.getCohort({ timeRange });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInsightsCohort:', err.message);
      const status = err.status || 500;
      return res.status(status).json({
        result: false,
        message: status < 500
          ? (err.message || 'Tham số cohort không hợp lệ.')
          : 'Không thể lấy dữ liệu cohort người dùng.'
      });
    }
  },

  async getInsightsQuality(req, res) {
    try {
      const { timeRange } = req.query || {};
      const data = await TrafficInsightsService.getQuality({ timeRange });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInsightsQuality:', err.message);
      const status = err.status || 500;
      return res.status(status).json({
        result: false,
        message: status < 500
          ? (err.message || 'Tham số chất lượng không hợp lệ.')
          : 'Không thể lấy dữ liệu chất lượng dịch vụ.'
      });
    }
  },

  /**
   * Hành trình một sinh viên. Vì sao luôn 200 khi thiếu student: tài khoản có
   * thể đã bị xoá nhưng log còn, và spec coi "mssv lạ" là hành trình biên rỗng
   * chứ không phải 404.
   */
  async getInsightsJourney(req, res) {
    try {
      const { timeRange, limit } = req.query || {};
      // Chuẩn hoá MSSV ngay tại controller để service luôn nhận mã viết hoa,
      // dù client gõ thường; service cũng tự chuẩn hoá lại nên gọi trực tiếp
      // service vẫn đúng (lũy đẳng).
      const data = await TrafficInsightsService.getUserJourney({
        mssv: normalizeMssv(req.params?.mssv),
        timeRange,
        limit
      });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInsightsJourney:', err.message);
      const status = err.status || 500;
      return res.status(status).json({
        result: false,
        message: status < 500
          ? (err.message || 'Tham số hành trình không hợp lệ.')
          : 'Không thể lấy hành trình người dùng.'
      });
    }
  },

  async getLive(req, res) {
    try {
      const data = await InteractionTelemetryService.getLiveSnapshot();
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getLive:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy trạng thái người dùng trực tuyến.' });
    }
  },

  async getInteractionsSummary(req, res) {
    try {
      const { timeRange } = req.query || {};
      const data = await InteractionTelemetryService.getInteractionSummary({ timeRange });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInteractionsSummary:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy tổng quan tương tác người dùng.' });
    }
  },

  async getInteractionsPages(req, res) {
    try {
      const { timeRange, featureId, limit } = req.query || {};
      const data = await InteractionTelemetryService.getTopPages({ timeRange, featureId, limit });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInteractionsPages:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy thống kê trang được xem.' });
    }
  },

  async getInteractionsElements(req, res) {
    try {
      const { timeRange, featureId, pagePath, eventType, limit } = req.query || {};
      const data = await InteractionTelemetryService.getTopElements({
        timeRange,
        featureId,
        pagePath,
        eventType,
        limit
      });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInteractionsElements:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy thống kê nút và thao tác.' });
    }
  },

  async getInteractionsFlows(req, res) {
    try {
      const { timeRange, limit } = req.query || {};
      const data = await InteractionTelemetryService.getNavigationFlows({ timeRange, limit });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInteractionsFlows:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể lấy luồng di chuyển trên website.' });
    }
  },

  async getInteractionsStream(req, res) {
    try {
      const { timeRange, eventType, featureId, mssv, search, page, limit } = req.query || {};
      const data = await InteractionTelemetryService.getInteractionStream({
        timeRange,
        eventType,
        featureId,
        mssv,
        search,
        page,
        limit
      });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getInteractionsStream:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể tải dòng sự kiện tương tác.' });
    }
  },

  async getUserUnifiedTimeline(req, res) {
    try {
      const { timeRange, includeNoise, limit } = req.query || {};
      const data = await InteractionTelemetryService.getUnifiedUserTimeline({
        mssv: normalizeMssv(req.params?.mssv),
        timeRange,
        includeNoise: includeNoise === 'true' || includeNoise === '1',
        limit
      });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getUserUnifiedTimeline:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể tải dòng thời gian tương tác của sinh viên.' });
    }
  },

  async getAutomationTools(req, res) {
    try {
      const { timeRange, toolId, status, search, limit } = req.query || {};
      const data = await InteractionTelemetryService.getAutomationToolUsage({
        timeRange,
        toolId,
        status,
        search,
        limit
      });
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getAutomationTools:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể thống kê mức độ sử dụng bộ công cụ tự động.' });
    }
  },

  async getVpsMetrics(req, res) {
    try {
      const data = await VpsMonitorService.getSnapshot();
      return res.json({ result: true, data });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi getVpsMetrics:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể đọc thông số tài nguyên VPS & RAM.' });
    }
  },

  async flushVpsBuffers(req, res) {
    try {
      const data = await VpsMonitorService.flushRuntimeBuffers();
      return res.json({
        result: true,
        data,
        message: 'Đã xả toàn bộ hàng đợi log & telemetry trong RAM xuống database.'
      });
    } catch (err) {
      console.error('[AdminDashboard] Lỗi flushVpsBuffers:', err.message);
      return res.status(500).json({ result: false, message: 'Không thể xả bộ đệm RAM xuống database.' });
    }
  }
};
