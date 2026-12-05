import rateLimit from 'express-rate-limit';

// Global limiter: broad protection against abuse / accidental floods.
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { result: false, message: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.' }
});

// Stricter limiter for authentication endpoints (brute-force protection).
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { result: false, message: 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau 15 phút.' }
});

// Limiter for heavy / expensive endpoints (ODP sync). Vocab progress
// is a per-click write and must NOT use this 30 req/15 min bucket.
export const heavyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { result: false, message: 'Endpoint nặng: vui lòng thử lại sau.' }
});

// Dedicated bucket for academic ranking reads (/api/rankings/*): allows
// frequent scope/metric switching and foreground refreshes without tripping
// the strict 30 req/15 min heavyLimiter bucket.
export const rankingReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { result: false, message: 'Quá nhiều yêu cầu xem bảng xếp hạng. Vui lòng thử lại sau.' }
});

// Dedicated bucket for batched UI interaction telemetry so analytics traffic
// never competes with student academic API quotas.
export const telemetryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { result: false, message: 'Quá nhiều sự kiện telemetry. Vui lòng thử lại sau.' }
});

// Dedicated bucket for unauthenticated /media/r2/* proxy reads.
export const mediaReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { result: false, message: 'Quá nhiều yêu cầu tải ảnh. Vui lòng thử lại sau.' }
});
