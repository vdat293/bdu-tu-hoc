import { isDatabaseConfigured, query } from '../db/database.js';
import { CommunityRealtime } from './community-realtime.service.js';
import { BduIdentityService } from './bdu-identity.service.js';

// Configuration
const BATCH_SIZE = 50;
const FLUSH_INTERVAL_MS = 3000;
const MAX_QUEUE_SIZE = 2000;
const DEFAULT_RETENTION_DAYS = 14;

// User Agent parser helper (lightweight, zero dependency)
function parseUserAgent(uaString = '') {
  const ua = String(uaString || '').toLowerCase();
  let deviceType = 'desktop';
  let os = 'Unknown';
  let browser = 'Unknown';

  if (/bot|crawler|spider|crawling/i.test(ua)) {
    deviceType = 'bot';
  } else if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) {
    deviceType = 'tablet';
  } else if (/mobile|iphone|ipod|android/i.test(ua)) {
    deviceType = 'mobile';
  }

  // OS detection
  if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/windows nt/i.test(ua)) os = 'Windows';
  else if (/mac os x|macintosh/i.test(ua)) os = 'macOS';
  else if (/linux/i.test(ua)) os = 'Linux';
  else if (/cros/i.test(ua)) os = 'ChromeOS';

  // Browser detection
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/opr\/|opera\//i.test(ua)) browser = 'Opera';
  else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/safari/i.test(ua) && !/chrome|crios|android/i.test(ua)) browser = 'Safari';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Browser';

  return { deviceType, os, browser };
}

// Query strings are persisted for the admin audit trail, so credentials or
// one-time codes sent as params must never reach the database.
const SENSITIVE_QUERY_KEYS = new Set([
  'password', 'pass', 'matkhau', 'mat_khau', 'token', 'access_token',
  'refresh_token', 'id_token', 'authorization', 'otp', 'admin_key',
  'api_key', 'secret', 'client_secret', 'code_verifier', 'code', 'state',
  'session', 'sessionid', 'session_id', 'sesskey', 'streamtoken', 'stream_token', 'downloadtoken', 'download_token', 'jwt', 'signature', 'x-amz-signature'
]);
const MAX_QUERY_JSON_LENGTH = 2000;
const MAX_QUERY_VALUE_LENGTH = 200;

function sanitizeQueryValue(key, value, depth = 0) {
  if (SENSITIVE_QUERY_KEYS.has(String(key).toLowerCase())) return '[REDACTED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > MAX_QUERY_VALUE_LENGTH ? value.slice(0, MAX_QUERY_VALUE_LENGTH) : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 2) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => sanitizeQueryValue('', item, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      out[childKey] = sanitizeQueryValue(childKey, childValue, depth + 1);
    }
    return out;
  }
  return String(value).slice(0, MAX_QUERY_VALUE_LENGTH);
}

function sanitizeQueryForLog(queryParams) {
  if (!queryParams || typeof queryParams !== 'object') return null;
  const sanitized = {};
  for (const [key, value] of Object.entries(queryParams)) {
    sanitized[key] = sanitizeQueryValue(key, value);
  }
  let json;
  try {
    json = JSON.stringify(sanitized);
  } catch {
    return null;
  }
  if (!json || json === '{}') return null;
  return json.length > MAX_QUERY_JSON_LENGTH ? json.slice(0, MAX_QUERY_JSON_LENGTH) : json;
}

function sanitizePathForLog(value) {
  return String(value || '').split(/[?#]/, 1)[0].slice(0, 500);
}

function sanitizeReferrerForLog(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return `${parsed.origin}${parsed.pathname}`.slice(0, 500);
  } catch {
    return raw.split(/[?#]/, 1)[0].slice(0, 500) || null;
  }
}

// Express exposes the matched pattern only after routing, which is exactly when
// this runs (response finish). Unmatched routes (404) fall back to the raw path
// without the query string so the admin can still group by endpoint.
function resolveRoutePattern(req) {
  const base = req?.baseUrl || '';
  const routePath = req?.route?.path;
  let full = '';
  if (typeof routePath === 'string' && routePath) {
    full = `${base}${routePath}`;
  } else if (Array.isArray(routePath) && routePath.length > 0) {
    full = `${base}${routePath[0]}`;
  } else {
    full = String(req?.path || req?.originalUrl || req?.url || '').split('?')[0];
  }
  return full.length > 255 ? full.slice(0, 255) : full;
}

function parseQueryJson(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// In-memory batch queue
let queue = [];
let flushTimer = null;
let purgeTimer = null;
let isFlushing = false;

// Export named để tầng phân tích (traffic-insights.service.js) dùng chung đúng
// một định nghĩa mốc thời gian, tránh hai nơi tự khai interval rồi lệch nhau.
export function getTimeRangeInterval(timeRange) {
  switch (timeRange) {
    case '1h': return "INTERVAL '1 hour'";
    case '6h': return "INTERVAL '6 hours'";
    case '24h': return "INTERVAL '24 hours'";
    case '7d': return "INTERVAL '7 days'";
    case '30d': return "INTERVAL '30 days'";
    case 'all': return null;
    default: return "INTERVAL '24 hours'";
  }
}

export const TrafficService = {
  parseUserAgent,

  start() {
    if (!flushTimer) {
      flushTimer = setInterval(() => {
        TrafficService.flush().catch((err) => {
          console.error('[TrafficService] Lỗi flush log định kỳ:', err.message);
        });
      }, FLUSH_INTERVAL_MS);
      flushTimer.unref?.();
    }

    // Run log retention purge once every 24 hours
    if (!purgeTimer) {
      purgeTimer = setInterval(() => {
        TrafficService.purgeLogs({ olderThanDays: DEFAULT_RETENTION_DAYS }).catch((err) => {
          console.error('[TrafficService] Lỗi dọn dẹp log định kỳ:', err.message);
        });
      }, 24 * 60 * 60 * 1000);
      purgeTimer.unref?.();
    }
  },

  stop() {
    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
    if (purgeTimer) {
      clearInterval(purgeTimer);
      purgeTimer = null;
    }
  },

  enqueue(entry) {
    if (queue.length >= MAX_QUEUE_SIZE) {
      // Drop oldest 100 entries to prevent memory leak on the server
      queue.splice(0, 100);
    }
    queue.push(entry);

    if (queue.length >= BATCH_SIZE) {
      TrafficService.flush().catch((err) => {
        console.error('[TrafficService] Lỗi flush log khi đầy hàng đợi:', err.message);
      });
    }
  },

  async flush() {
    if (isFlushing || queue.length === 0 || !isDatabaseConfigured()) return;
    isFlushing = true;
    const batch = queue.splice(0, BATCH_SIZE * 2);

    try {
      const values = [];
      const placeholders = [];
      let paramIndex = 1;

      for (const item of batch) {
        placeholders.push(`($${paramIndex}, $${paramIndex + 1}, $${paramIndex + 2}, $${paramIndex + 3}, $${paramIndex + 4}, $${paramIndex + 5}, $${paramIndex + 6}, $${paramIndex + 7}, $${paramIndex + 8}, $${paramIndex + 9}, $${paramIndex + 10}, $${paramIndex + 11}, $${paramIndex + 12}, $${paramIndex + 13}, $${paramIndex + 14}, $${paramIndex + 15})`);
        values.push(
          item.method,
          item.path,
          item.statusCode,
          item.responseTimeMs,
          item.mssv || null,
          item.fullName || null,
          item.ip || null,
          item.userAgent || null,
          item.deviceType || 'desktop',
          item.os || 'Unknown',
          item.browser || 'Unknown',
          item.referrer || null,
          item.errorMessage || null,
          item.createdAt || new Date(),
          item.route || null,
          item.queryJson || null
        );
        paramIndex += 16;
      }

      const sql = `
        INSERT INTO traffic_logs (
          method, path, status_code, response_time_ms, mssv, full_name,
          ip_address, user_agent, device_type, os, browser, referrer,
          error_message, created_at, route, query_json
        ) VALUES ${placeholders.join(', ')};
      `;

      await query(sql, values);
    } catch (err) {
      console.error('[TrafficService] Lỗi ghi batch logs vào database:', err.message);
      // If failed, re-queue unwritten logs (up to limit)
      if (queue.length < MAX_QUEUE_SIZE) {
        queue.unshift(...batch.slice(0, 50));
      }
    } finally {
      isFlushing = false;
    }
  },

  middleware() {
    return (req, res, next) => {
      const startHr = process.hrtime.bigint();
      const reqPath = req.originalUrl || req.url || '';

      // Skip asset requests from cluttering database logs
      const cleanReqPath = reqPath.split(/[?#]/, 1)[0];
      const isStaticAsset = (
        reqPath.startsWith('/app-assets/') ||
        reqPath.startsWith('/media/avatars/') ||
        /\.(js|css|map|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf)$/i.test(cleanReqPath)
      );
      const isInternalTelemetryOrAdminPoll = (
        cleanReqPath === '/api/telemetry' ||
        cleanReqPath.startsWith('/api/telemetry/') ||
        cleanReqPath === '/api/admin/dashboard' ||
        cleanReqPath.startsWith('/api/admin/dashboard/')
      );

      // Intercept response finish
      res.on('finish', () => {
        try {
          // Log all API endpoints, HTML pages, and all error responses, while keeping
          // admin dashboard auto-refresh and UI telemetry traffic out of traffic_logs.
          if (isStaticAsset && res.statusCode < 400) return;
          if (isInternalTelemetryOrAdminPoll && res.statusCode < 500) return;

          const durationNs = process.hrtime.bigint() - startHr;
          const responseTimeMs = Math.round(Number(durationNs) / 1e4) / 100; // 2 decimal places

          const rawUa = req.headers['user-agent'] || '';
          const { deviceType, os, browser } = parseUserAgent(rawUa);

          // Resolve client IP (supporting reverse proxies / AWS CloudFront / Nginx)
          const ip = (
            req.headers['cf-connecting-ip'] ||
            req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
            req.socket?.remoteAddress ||
            req.ip ||
            ''
          );

          // Extract MSSV from request state or auth header if present. The
          // identity cache is populated by whichever controller verified the
          // token during this same request, so peeking never calls BDU here.
          let mssv = req.verifiedMssv || req.identityAdminMssv || null;
          const fullName = req.studentName || null;
          if (!mssv && req.headers.authorization) {
            mssv = BduIdentityService.peek(req.headers.authorization);
          }
          if (!mssv && req.body && typeof req.body.token === 'string') {
            mssv = BduIdentityService.peek(req.body.token);
          }
          if (!mssv && req.query && typeof req.query.token === 'string') {
            mssv = BduIdentityService.peek(req.query.token);
          }
          if (!mssv && req.body && typeof req.body.username === 'string' && /^[0-9]{7,15}$/.test(req.body.username.trim())) {
            mssv = req.body.username.trim();
          }

          const logItem = {
            method: req.method,
            path: sanitizePathForLog(reqPath),
            statusCode: res.statusCode,
            responseTimeMs,
            route: resolveRoutePattern(req),
            queryJson: sanitizeQueryForLog(req.query),
            mssv: mssv ? String(mssv).toUpperCase() : null,
            fullName: fullName ? String(fullName).slice(0, 255) : null,
            ip: ip ? String(ip).slice(0, 64) : null,
            userAgent: rawUa ? String(rawUa).slice(0, 500) : null,
            deviceType,
            os,
            browser,
            referrer: sanitizeReferrerForLog(req.headers.referer),
            errorMessage: res.locals?.errorMessage || req._trafficError || null,
            createdAt: new Date()
          };

          TrafficService.enqueue(logItem);
        } catch (error) {
          // Ignore any logging errors to never impact application response
        }
      });

      next();
    };
  },

  // -------------------------------------------------------------
  // Analytics & Aggregation Queries
  // -------------------------------------------------------------

  async getOverviewStats({ timeRange = '24h' } = {}) {
    if (!isDatabaseConfigured()) {
      return { totalRequests: 0, uniqueUsers: 0, avgResponseTime: 0, errorRate: 0, statusBreakdown: {} };
    }

    const intervalSql = getTimeRangeInterval(timeRange);
    const timeFilter = intervalSql ? `WHERE created_at >= NOW() - ${intervalSql}` : '';

    const statsSql = `
      SELECT
        COUNT(*)::int AS total_requests,
        COUNT(DISTINCT COALESCE(mssv, ip_address))::int AS unique_users,
        COUNT(DISTINCT mssv)::int AS unique_mssv,
        COALESCE(ROUND(AVG(response_time_ms)::numeric, 1), 0)::float AS avg_response_time,
        COUNT(*) FILTER (WHERE status_code >= 200 AND status_code < 300)::int AS count_2xx,
        COUNT(*) FILTER (WHERE status_code >= 300 AND status_code < 400)::int AS count_3xx,
        COUNT(*) FILTER (WHERE status_code >= 400 AND status_code < 500)::int AS count_4xx,
        COUNT(*) FILTER (WHERE status_code >= 500)::int AS count_5xx
      FROM traffic_logs
      ${timeFilter};
    `;

    // Compare with previous period for trends (not meaningful for "all time")
    const prevStatsSql = intervalSql ? `
      SELECT COUNT(*)::int AS prev_total_requests
      FROM traffic_logs
      WHERE created_at >= NOW() - (${intervalSql} * 2)
        AND created_at < NOW() - ${intervalSql};
    ` : null;

    const [currentRes, prevRes] = await Promise.all([
      query(statsSql),
      prevStatsSql ? query(prevStatsSql) : Promise.resolve({ rows: [] })
    ]);

    const row = currentRes.rows[0] || {};
    const prevTotal = prevRes.rows[0]?.prev_total_requests || 0;
    const totalRequests = row.total_requests || 0;
    const totalErrors = (row.count_4xx || 0) + (row.count_5xx || 0);
    const errorRate = totalRequests > 0 ? Math.round((totalErrors / totalRequests) * 1000) / 10 : 0;

    let requestGrowth = 0;
    if (prevTotal > 0) {
      requestGrowth = Math.round(((totalRequests - prevTotal) / prevTotal) * 100);
    }

    return {
      totalRequests,
      uniqueUsers: row.unique_users || 0,
      uniqueMssv: row.unique_mssv || 0,
      avgResponseTime: row.avg_response_time || 0,
      errorRate,
      statusBreakdown: {
        '2xx': row.count_2xx || 0,
        '3xx': row.count_3xx || 0,
        '4xx': row.count_4xx || 0,
        '5xx': row.count_5xx || 0
      },
      requestGrowth,
      prevTotalRequests: prevTotal
    };
  },

  async getTimeline({ timeRange = '24h' } = {}) {
    if (!isDatabaseConfigured()) return [];
    const intervalSql = getTimeRangeInterval(timeRange);
    const timeFilter = intervalSql ? `WHERE created_at >= NOW() - ${intervalSql}` : '';

    const isHourly = ['1h', '6h', '24h'].includes(timeRange);
    const truncUnit = isHourly ? 'hour' : 'day';

    const sql = `
      SELECT
        date_trunc('${truncUnit}', created_at) AS time_bucket,
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status_code < 400)::int AS success,
        COUNT(*) FILTER (WHERE status_code >= 400)::int AS error,
        COALESCE(ROUND(AVG(response_time_ms)::numeric, 1), 0)::float AS avg_latency
      FROM traffic_logs
      ${timeFilter}
      GROUP BY time_bucket
      ORDER BY time_bucket ASC;
    `;

    const result = await query(sql);
    return result.rows.map((r) => ({
      time: r.time_bucket,
      total: r.total,
      success: r.success,
      error: r.error,
      avgLatency: r.avg_latency
    }));
  },

  async getTopEndpoints({ timeRange = '24h', limit = 10 } = {}) {
    if (!isDatabaseConfigured()) return [];
    const intervalSql = getTimeRangeInterval(timeRange);
    const timeFilter = intervalSql ? `WHERE created_at >= NOW() - ${intervalSql}` : '';

    const sql = `
      SELECT
        COALESCE(route, split_part(path, '?', 1)) AS endpoint,
        method,
        COUNT(*)::int AS count,
        COALESCE(ROUND(AVG(response_time_ms)::numeric, 1), 0)::float AS avg_latency,
        COUNT(*) FILTER (WHERE status_code >= 400)::int AS error_count
      FROM traffic_logs
      ${timeFilter}
      GROUP BY endpoint, method
      ORDER BY count DESC
      LIMIT $1;
    `;

    const result = await query(sql, [Math.max(1, Math.min(50, Number(limit) || 10))]);
    return result.rows.map((r) => ({
      path: r.endpoint,
      route: r.endpoint,
      method: r.method,
      count: r.count,
      avgLatency: r.avg_latency,
      errorCount: r.error_count
    }));
  },

  async getTopUsers({ timeRange = '24h', limit = 15 } = {}) {
    if (!isDatabaseConfigured()) return [];
    const intervalSql = getTimeRangeInterval(timeRange);
    const timeFilter = intervalSql ? `AND t.created_at >= NOW() - ${intervalSql}` : '';
    const subTimeFilter = intervalSql ? `AND t2.created_at >= NOW() - ${intervalSql}` : '';

    const sql = `
      WITH top_users AS (
        SELECT
          t.mssv,
          COALESCE(MAX(t.full_name), MAX(st.full_name)) AS full_name,
          COUNT(*)::int AS request_count,
          COUNT(*) FILTER (WHERE t.status_code >= 400)::int AS error_count,
          MAX(t.created_at) AS last_active
        FROM traffic_logs t
        LEFT JOIN students st ON st.mssv = t.mssv
        WHERE t.mssv IS NOT NULL ${timeFilter}
        GROUP BY t.mssv
        ORDER BY request_count DESC
        LIMIT $1
      )
      SELECT
        u.mssv,
        u.full_name,
        u.request_count,
        u.error_count,
        u.last_active,
        tp.top_path
      FROM top_users u
      LEFT JOIN LATERAL (
        SELECT COALESCE(t2.route, split_part(t2.path, '?', 1)) AS top_path
        FROM traffic_logs t2
        WHERE t2.mssv = u.mssv ${subTimeFilter}
        GROUP BY COALESCE(t2.route, split_part(t2.path, '?', 1))
        ORDER BY COUNT(*) DESC
        LIMIT 1
      ) tp ON TRUE
      ORDER BY u.request_count DESC;
    `;

    const result = await query(sql, [Math.max(1, Math.min(50, Number(limit) || 15))]);
    return result.rows.map((r) => ({
      mssv: r.mssv,
      fullName: r.full_name || 'Sinh viên BDU',
      requestCount: r.request_count,
      errorCount: r.error_count,
      lastActive: r.last_active,
      topPath: r.top_path || '/'
    }));
  },

  async getDeviceStats({ timeRange = '24h' } = {}) {
    if (!isDatabaseConfigured()) {
      return { devices: [], os: [], browsers: [] };
    }
    const intervalSql = getTimeRangeInterval(timeRange);
    const timeFilter = intervalSql ? `WHERE created_at >= NOW() - ${intervalSql}` : '';

    const res = await query(`
      SELECT
        GROUPING(device_type, os, browser) AS grp,
        device_type,
        os,
        browser,
        COUNT(*)::int AS count
      FROM traffic_logs
      ${timeFilter}
      GROUP BY GROUPING SETS ((device_type), (os), (browser));
    `);

    const devices = [];
    const os = [];
    const browsers = [];
    for (const row of res.rows) {
      const grp = Number(row.grp);
      if (grp === 3) devices.push({ name: row.device_type, count: row.count });
      else if (grp === 5) os.push({ name: row.os, count: row.count });
      else if (grp === 6) browsers.push({ name: row.browser, count: row.count });
    }
    devices.sort((a, b) => b.count - a.count);
    os.sort((a, b) => b.count - a.count);
    browsers.sort((a, b) => b.count - a.count);

    return {
      devices,
      os: os.slice(0, 6),
      browsers: browsers.slice(0, 6)
    };
  },

  async getDetailedLogs({
    page = 1,
    limit = 50,
    mssv = null,
    ip = null,
    status = 'all',
    path = null,
    route = null,
    method = null,
    search = null,
    hideNoise = false,
    timeRange = '24h'
  } = {}) {
    if (!isDatabaseConfigured()) {
      return { logs: [], pagination: { total: 0, page: 1, limit: 50, totalPages: 0 } };
    }

    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(10, Math.min(200, Number(limit) || 50));
    const offset = (safePage - 1) * safeLimit;

    const conditions = [];
    const params = [];

    if (timeRange && timeRange !== 'all') {
      const intervalSql = getTimeRangeInterval(timeRange);
      if (intervalSql) conditions.push(`tl.created_at >= NOW() - ${intervalSql}`);
    }

    if (hideNoise === true || hideNoise === 'true' || hideNoise === '1') {
      conditions.push(`NOT (
        COALESCE(tl.route, split_part(tl.path, '?', 1)) IN (
          '/api/version', '/api/health', '/api/status', '/api/queue-status', '/api/ttcds/capabilities'
        )
        OR COALESCE(tl.route, split_part(tl.path, '?', 1)) LIKE '/api/service-lock%'
        OR COALESCE(tl.route, split_part(tl.path, '?', 1)) LIKE '/api/notifications/unread%'
        OR COALESCE(tl.route, split_part(tl.path, '?', 1)) LIKE '/api/identity/catalog%'
        OR COALESCE(tl.route, split_part(tl.path, '?', 1)) LIKE '/api/admin/dashboard%'
        OR COALESCE(tl.route, split_part(tl.path, '?', 1)) LIKE '/api/telemetry%'
      )`);
    }

    if (mssv) {
      params.push(String(mssv).trim().toUpperCase());
      conditions.push(`tl.mssv = $${params.length}`);
    }

    if (ip) {
      params.push(`%${String(ip).trim()}%`);
      conditions.push(`tl.ip_address ILIKE $${params.length}`);
    }

    if (status && status !== 'all') {
      if (status === '2xx') conditions.push(`tl.status_code >= 200 AND tl.status_code < 300`);
      else if (status === '3xx') conditions.push(`tl.status_code >= 300 AND tl.status_code < 400`);
      else if (status === '4xx') conditions.push(`tl.status_code >= 400 AND tl.status_code < 500`);
      else if (status === '5xx') conditions.push(`tl.status_code >= 500`);
      else if (/^\d{3}$/.test(status)) {
        params.push(Number(status));
        conditions.push(`tl.status_code = $${params.length}`);
      }
    }

    if (method && method !== 'all') {
      params.push(String(method).trim().toUpperCase());
      conditions.push(`tl.method = $${params.length}`);
    }

    if (path) {
      params.push(`%${String(path).trim()}%`);
      conditions.push(`tl.path ILIKE $${params.length}`);
    }

    if (route) {
      params.push(String(route).trim());
      conditions.push(`COALESCE(tl.route, split_part(tl.path, '?', 1)) = $${params.length}`);
    }

    if (search) {
      params.push(`%${String(search).trim()}%`);
      const pIdx = params.length;
      conditions.push(`(
        tl.path ILIKE $${pIdx} OR
        tl.route ILIKE $${pIdx} OR
        tl.mssv ILIKE $${pIdx} OR
        COALESCE(tl.full_name, s.full_name) ILIKE $${pIdx} OR
        tl.ip_address ILIKE $${pIdx} OR
        tl.error_message ILIKE $${pIdx}
      )`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countFromClause = search
      ? 'FROM traffic_logs tl LEFT JOIN students s ON s.mssv = tl.mssv'
      : 'FROM traffic_logs tl';

    const countSql = `
      SELECT COUNT(*)::int AS total
      ${countFromClause}
      ${whereClause};
    `;

    const dataSql = `
      SELECT
        tl.id, tl.method, tl.path, tl.status_code, tl.response_time_ms,
        tl.mssv, COALESCE(tl.full_name, s.full_name) AS full_name,
        tl.ip_address, tl.user_agent, tl.device_type, tl.os, tl.browser,
        tl.referrer, tl.error_message, tl.created_at, tl.route, tl.query_json
      FROM traffic_logs tl
      LEFT JOIN students s ON s.mssv = tl.mssv
      ${whereClause}
      ORDER BY tl.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2};
    `;

    const [countRes, dataRes] = await Promise.all([
      query(countSql, params),
      query(dataSql, [...params, safeLimit, offset])
    ]);
    const total = countRes.rows[0]?.total || 0;

    return {
      logs: dataRes.rows.map((r) => ({
        id: r.id,
        method: r.method,
        path: r.path,
        route: r.route || null,
        query: parseQueryJson(r.query_json),
        statusCode: r.status_code,
        responseTimeMs: Number(r.response_time_ms),
        mssv: r.mssv,
        fullName: r.full_name,
        ipAddress: r.ip_address,
        userAgent: r.user_agent,
        deviceType: r.device_type,
        os: r.os,
        browser: r.browser,
        referrer: r.referrer,
        errorMessage: r.error_message,
        createdAt: r.created_at
      })),
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit) || 1
      }
    };
  },

  async getDistinctRoutes({ timeRange = '7d' } = {}) {
    if (!isDatabaseConfigured()) return [];
    const intervalSql = getTimeRangeInterval(timeRange);
    const timeFilter = intervalSql ? `AND created_at >= NOW() - ${intervalSql}` : '';

    const sql = `
      SELECT
        COALESCE(route, split_part(path, '?', 1)) AS route,
        method,
        COUNT(*)::int AS count
      FROM traffic_logs
      WHERE route IS NOT NULL ${timeFilter}
      GROUP BY COALESCE(route, split_part(path, '?', 1)), method
      ORDER BY count DESC
      LIMIT 300;
    `;

    const result = await query(sql);
    return result.rows.map((r) => ({
      route: r.route,
      method: r.method,
      count: r.count
    }));
  },

  async getUserActivity({ mssv = null, timeRange = '24h' } = {}) {
    const cleanMssv = String(mssv || '').trim().toUpperCase();
    if (!isDatabaseConfigured() || !cleanMssv) return null;

    const intervalSql = getTimeRangeInterval(timeRange);
    const timeFilter = intervalSql ? `AND created_at >= NOW() - ${intervalSql}` : '';

    const [studentRes, summaryRes, routesRes, devicesRes, ipsRes] = await Promise.all([
      query(`
        SELECT mssv, full_name, class_code, faculty_code, cohort, avatar_url,
               first_login_at, last_login_at, is_active
        FROM students
        WHERE mssv = $1;
      `, [cleanMssv]),
      query(`
        SELECT
          COUNT(*)::int AS total_requests,
          COUNT(*) FILTER (WHERE status_code >= 400)::int AS error_count,
          MIN(created_at) AS first_seen,
          MAX(created_at) AS last_seen,
          COALESCE(ROUND(AVG(response_time_ms)::numeric, 1), 0)::float AS avg_latency
        FROM traffic_logs
        WHERE mssv = $1 ${timeFilter};
      `, [cleanMssv]),
      query(`
        SELECT
          COALESCE(route, split_part(path, '?', 1)) AS route,
          method,
          COUNT(*)::int AS count,
          COUNT(*) FILTER (WHERE status_code >= 400)::int AS error_count,
          MAX(created_at) AS last_called,
          COALESCE(ROUND(AVG(response_time_ms)::numeric, 1), 0)::float AS avg_latency
        FROM traffic_logs
        WHERE mssv = $1 ${timeFilter}
        GROUP BY COALESCE(route, split_part(path, '?', 1)), method
        ORDER BY count DESC
        LIMIT 100;
      `, [cleanMssv]),
      query(`
        SELECT device_type AS name, COUNT(*)::int AS count
        FROM traffic_logs
        WHERE mssv = $1 ${timeFilter}
        GROUP BY device_type
        ORDER BY count DESC;
      `, [cleanMssv]),
      query(`
        SELECT ip_address, COUNT(*)::int AS count, MAX(created_at) AS last_seen
        FROM traffic_logs
        WHERE mssv = $1 AND ip_address IS NOT NULL ${timeFilter}
        GROUP BY ip_address
        ORDER BY count DESC
        LIMIT 5;
      `, [cleanMssv])
    ]);

    const studentRow = studentRes.rows[0] || null;
    const summaryRow = summaryRes.rows[0] || {};

    return {
      student: studentRow ? {
        mssv: studentRow.mssv,
        fullName: studentRow.full_name || 'Sinh viên BDU',
        classCode: studentRow.class_code,
        facultyCode: studentRow.faculty_code,
        cohort: studentRow.cohort,
        avatarUrl: studentRow.avatar_url,
        isActive: studentRow.is_active,
        firstLoginAt: studentRow.first_login_at,
        lastLoginAt: studentRow.last_login_at
      } : null,
      summary: {
        totalRequests: summaryRow.total_requests || 0,
        errorCount: summaryRow.error_count || 0,
        firstSeen: summaryRow.first_seen,
        lastSeen: summaryRow.last_seen,
        avgLatency: summaryRow.avg_latency || 0
      },
      routes: routesRes.rows.map((r) => ({
        route: r.route,
        method: r.method,
        count: r.count,
        errorCount: r.error_count,
        lastCalled: r.last_called,
        avgLatency: r.avg_latency
      })),
      devices: devicesRes.rows,
      ips: ipsRes.rows.map((r) => ({
        ip: r.ip_address,
        count: r.count,
        lastSeen: r.last_seen
      }))
    };
  },

  async purgeLogs({ olderThanDays = 14 } = {}) {
    if (!isDatabaseConfigured()) return { deletedCount: 0 };
    const days = Math.max(1, Math.min(365, Number(olderThanDays) || 14));

    const sql = `
      DELETE FROM traffic_logs
      WHERE created_at < NOW() - ($1 || ' days')::interval;
    `;
    const res = await query(sql, [days]);
    return { deletedCount: res.rowCount || 0 };
  },

  getBufferQueueSize() {
    return queue.length;
  },

  async getSystemMetrics() {
    const memory = process.memoryUsage();
    const realtimeStatus = CommunityRealtime.getStatus();

    let dbStats = { totalLogs: 0, tableSizeBytes: 0 };
    if (isDatabaseConfigured()) {
      try {
        const countRes = await query('SELECT COUNT(*)::int AS total FROM traffic_logs;');
        dbStats.totalLogs = countRes.rows[0]?.total || 0;
      } catch {}
    }

    return {
      server: {
        uptimeSeconds: Math.floor(process.uptime()),
        nodeVersion: process.version,
        platform: process.platform,
        pid: process.pid
      },
      memory: {
        rssMb: Math.round((memory.rss / (1024 * 1024)) * 10) / 10,
        heapUsedMb: Math.round((memory.heapUsed / (1024 * 1024)) * 10) / 10,
        heapTotalMb: Math.round((memory.heapTotal / (1024 * 1024)) * 10) / 10,
        externalMb: Math.round((memory.external / (1024 * 1024)) * 10) / 10
      },
      realtime: realtimeStatus,
      database: dbStats,
      bufferQueueSize: queue.length
    };
  },

  /**
   * Lấy danh sách và thống kê sinh viên đã truy cập web từ bảng students
   */
  async getVisitedStudents({
    page = 1,
    limit = 25,
    search = '',
    filter = 'active', // 'active' | 'all'
    sortBy = 'last_login_at', // 'last_login_at' | 'first_login_at' | 'total_requests' | 'mssv' | 'full_name'
    sortDir = 'desc'
  } = {}) {
    if (!isDatabaseConfigured()) {
      return {
        stats: { totalStudents: 0, visitedStudents: 0, visitedToday: 0, visited7Days: 0 },
        students: [],
        pagination: { total: 0, page: 1, limit: 25, totalPages: 0 }
      };
    }

    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(10, Math.min(100, Number(limit) || 25));
    const offset = (safePage - 1) * safeLimit;

    // 1. Overall stats SQL
    const statsSql = `
      SELECT
        COUNT(*)::int AS total_students,
        COUNT(*) FILTER (WHERE is_active = TRUE)::int AS visited_students,
        COUNT(*) FILTER (WHERE is_active = TRUE AND last_login_at >= CURRENT_DATE)::int AS visited_today,
        COUNT(*) FILTER (WHERE is_active = TRUE AND last_login_at >= NOW() - INTERVAL '7 days')::int AS visited_7days
      FROM students;
    `;

    // 2. Query conditions
    const conditions = [];
    const params = [];

    if (filter === 'active') {
      conditions.push('s.is_active = TRUE');
    }

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      conditions.push(`(s.mssv ILIKE $${params.length} OR s.full_name ILIKE $${params.length} OR s.class_code ILIKE $${params.length})`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `
      SELECT COUNT(*)::int AS total
      FROM students s
      ${whereClause};
    `;

    // Sorting
    const safeSortDir = String(sortDir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    let sortColumn = 's.last_login_at';
    if (sortBy === 'first_login_at') sortColumn = 's.first_login_at';
    else if (sortBy === 'mssv') sortColumn = 's.mssv';
    else if (sortBy === 'full_name') sortColumn = 's.full_name';
    else if (sortBy === 'total_requests') sortColumn = 'total_requests';

    const listParams = [...params, safeLimit, offset];
    const limitPlaceholder = `$${listParams.length - 1}`;
    const offsetPlaceholder = `$${listParams.length}`;

    // Khi không sort theo total_requests, phân trang bảng students trước rồi chỉ
    // aggregate traffic_logs cho đúng tập sinh viên trên trang hiện tại.
    const listSql = sortBy === 'total_requests'
      ? `
        SELECT
          s.mssv,
          s.full_name,
          s.is_active,
          s.first_login_at,
          s.last_login_at,
          s.class_code,
          s.faculty_code,
          s.cohort,
          s.avatar_url,
          COALESCE(tl.request_count, 0)::int AS total_requests,
          tl.last_request_at
        FROM students s
        LEFT JOIN (
          SELECT mssv, COUNT(*)::int AS request_count, MAX(created_at) AS last_request_at
          FROM traffic_logs
          WHERE mssv IS NOT NULL
          GROUP BY mssv
        ) tl ON tl.mssv = s.mssv
        ${whereClause}
        ORDER BY ${sortColumn} ${safeSortDir} NULLS LAST, s.mssv ASC
        LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder};
      `
      : `
        WITH paged_students AS (
          SELECT
            s.mssv,
            s.full_name,
            s.is_active,
            s.first_login_at,
            s.last_login_at,
            s.class_code,
            s.faculty_code,
            s.cohort,
            s.avatar_url
          FROM students s
          ${whereClause}
          ORDER BY ${sortColumn} ${safeSortDir} NULLS LAST, s.mssv ASC
          LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}
        ),
        tl_agg AS (
          SELECT mssv, COUNT(*)::int AS request_count, MAX(created_at) AS last_request_at
          FROM traffic_logs
          WHERE mssv IN (SELECT mssv FROM paged_students)
          GROUP BY mssv
        )
        SELECT
          s.mssv,
          s.full_name,
          s.is_active,
          s.first_login_at,
          s.last_login_at,
          s.class_code,
          s.faculty_code,
          s.cohort,
          s.avatar_url,
          COALESCE(tl.request_count, 0)::int AS total_requests,
          tl.last_request_at
        FROM paged_students s
        LEFT JOIN tl_agg tl ON tl.mssv = s.mssv
        ORDER BY ${sortColumn} ${safeSortDir} NULLS LAST, s.mssv ASC;
      `;

    const [statsRes, countRes, listRes] = await Promise.all([
      query(statsSql).catch((err) => {
        console.error('[TrafficService] Lỗi tính stats sinh viên:', err.message);
        return null;
      }),
      query(countSql, params),
      query(listSql, listParams)
    ]);

    const statsRow = statsRes?.rows?.[0] || {};
    const stats = {
      totalStudents: statsRow.total_students || 0,
      visitedStudents: statsRow.visited_students || 0,
      visitedToday: statsRow.visited_today || 0,
      visited7Days: statsRow.visited_7days || 0
    };
    const total = countRes.rows[0]?.total || 0;
    const totalPages = Math.ceil(total / safeLimit);

    return {
      stats,
      students: listRes.rows,
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages
      }
    };
  }
};

export const TrafficServiceInternals = {
  sanitizeQueryForLog,
  sanitizePathForLog,
  sanitizeReferrerForLog,
  resolveRoutePattern,
  getTimeRangeInterval,
  parseQueryJson
};
