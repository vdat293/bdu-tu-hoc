/**
 * BDU Tự Học - Backend Express Application (Pure API & Media Proxy Tier)
 * Tầng HTTP backend thuần: middleware, /media/r2/* proxy, mount /api, /deploy và
 * error handler. Không chứa SPA fallback hay phục vụ tài nguyên tĩnh FE.
 */

import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import apiRoutes from './routes/api.routes.js';
import { WordFmtService } from './services/wordfmt.service.js';
import { MediaStorageService } from './services/media-storage.service.js';
import { TrafficService } from './services/traffic.service.js';
import { ServiceLockService } from './services/service-lock.service.js';
import { createServiceLockGuard } from './utils/service-lock-guard.js';
import { attachRequestContext } from './utils/request-context.js';
import { globalLimiter, authLimiter, heavyLimiter, telemetryLimiter } from './utils/rate-limit.js';
import { Inf1003DeployController } from './modules/learning/inf1003-deploy.controller.js';
import { TelemetryController } from './modules/admin/telemetry.controller.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');

const tempDir = process.env.WORDFMT_TEMP_DIR
  ? path.resolve(process.env.WORDFMT_TEMP_DIR)
  : path.join(BACKEND_ROOT, 'temp');
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

export function createApp() {
  const app = express();

  const trustProxy = String(process.env.TRUST_PROXY || '').trim().toLowerCase();
  if (trustProxy === 'false' || trustProxy === '0') {
    app.set('trust proxy', false);
  } else if (/^\d+$/.test(trustProxy)) {
    app.set('trust proxy', Number(trustProxy));
  } else if (trustProxy === 'true' || (!trustProxy && process.env.NODE_ENV === 'production')) {
    app.set('trust proxy', true);
  } else if (trustProxy) {
    app.set('trust proxy', trustProxy);
  }

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(attachRequestContext);
  app.use(TrafficService.middleware());

  // Ảnh/avatar người dùng nằm trên Cloudflare R2 (không ghi file runtime xuống máy chủ).
  app.get('/media/r2/*', async (req, res) => {
    try {
      const object = await MediaStorageService.getObject(req.params[0] || '');
      res.setHeader('Content-Type', object.contentType);
      if (object.contentLength) res.setHeader('Content-Length', String(object.contentLength));
      if (object.etag) res.setHeader('ETag', object.etag);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const body = object.body;
      if (body && typeof body.pipe === 'function') body.pipe(res);
      else Readable.fromWeb(body).pipe(res);
    } catch (error) {
      if (error?.status === 404) {
        return res.status(404).json({ result: false, message: 'Không tìm thấy ảnh.' });
      }
      if (error?.status === 503) {
        return res.status(503).json({ result: false, message: error.message });
      }
      console.error('[media] Lỗi stream ảnh R2:', error.message);
      if (!res.headersSent) return res.status(502).json({ result: false, message: 'Không thể tải ảnh.' });
      res.destroy?.();
    }
  });

  app.use('/media', (req, res) => {
    res.status(404).json({ result: false, message: 'Không tìm thấy ảnh.' });
  });

  app.use('/api/login', authLimiter);
  app.use('/api/rankings', heavyLimiter);
  app.use('/api/odp', heavyLimiter);
  app.post('/api/telemetry/events', telemetryLimiter, TelemetryController.ingestEvents);
  app.use('/api', globalLimiter);
  app.use('/api', createServiceLockGuard({ getStatus: () => ServiceLockService.getStatus() }));

  app.use('/api', apiRoutes);
  app.post('/deploy', globalLimiter, Inf1003DeployController.redeem);

  app.use('/api', (req, res) => {
    res.status(404).json({ result: false, message: 'API Endpoint not found' });
  });

  app.use((req, res) => {
    res.status(404).json({ result: false, message: 'Endpoint not found' });
  });

  const tempCleanupTimer = setInterval(() => {
    WordFmtService.cleanOldTempFiles();
  }, 15 * 60 * 1000);
  tempCleanupTimer.unref?.();

  app.use((err, req, res, next) => {
    if (err.status !== 404) console.error('Unhandled server error:', err);
    if (err.status === 404) {
      return res.status(404).json({ result: false, message: 'Resource not found' });
    }
    const isUploadLimit = err?.code === 'LIMIT_FILE_SIZE';
    res.status(isUploadLimit ? 413 : (err.status || 500)).json({
      result: false,
      message: isUploadLimit ? 'Ảnh vượt quá dung lượng cho phép.' : (err.message || 'Lỗi xử lý máy chủ nội bộ.')
    });
  });

  return app;
}
