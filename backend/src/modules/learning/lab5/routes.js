import { BduIdentityService } from '../../../services/bdu-identity.service.js';
import { canIssueKeyOverConnection } from '../inf1003-deploy.controller.js';
import * as lab from './service.js';

function endpoint(handler) {
  return async (req,res) => {
    res.set('Cache-Control','private, no-store').vary('Authorization');
    try {
      if (!canIssueKeyOverConnection(req)) lab.fail(400,'Bài 5 yêu cầu HTTPS.');
      const data = await handler(req,res);
      if (!res.headersSent) res.json({ result:true, data });
    } catch (error) {
      res.status(error.status || 500).json({ result:false,
        message: error.status ? error.message : 'Không thể xử lý yêu cầu Bài 5.' });
    }
  };
}
async function student(req) {
  const id = await BduIdentityService.resolveVerifiedMssv(req.get('authorization'));
  if (!id) lab.fail(401,'Cần đăng nhập.');
  await lab.checkLesson(id);
  return id;
}
function bearer(req) {
  const key = req.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!key) lab.fail(401,'Thiếu mã thiết bị.');
  return key;
}
export function registerLab5(router, admin) {
  const root = '/learning/courses/INF1003/guides/bai-5';
  router.get(root + '/download', endpoint(async (req,res) => {
    await student(req);
    const origin = process.env.PUBLIC_APP_URL || req.protocol + '://' + req.get('host');
    if (process.env.NODE_ENV === 'production' && !origin.startsWith('https://')) {
      lab.fail(503,'Cần cấu hình PUBLIC_APP_URL qua HTTPS.');
    }
    const file = await lab.launcher(new URL(origin).origin);
    res.attachment('BDU-Deploy.bat').type('application/octet-stream')
      .set('X-Content-Type-Options','nosniff').send(Buffer.from(file));
  }));
  router.post(root + '/updates', endpoint(req => lab.patch(bearer(req),req.body?.version)));
  router.get(root + '/presets/:id', endpoint(async (req,res) => {
    const data = await lab.presetZip(bearer(req), req.params.id);
    res.attachment(`${req.params.id}.zip`).type('application/zip')
      .set('X-Content-Type-Options','nosniff').send(data);
  }));
  router.post(root + '/device', endpoint(lab.startDevice));
  router.post(root + '/approve', endpoint(async req => lab.approve(await student(req), req.body?.code)));
  router.post(root + '/token', endpoint(req => lab.poll(bearer(req))));
  router.post(root + '/analyze', endpoint(req => lab.analyze(bearer(req),req.body?.evidence,req.body?.task)));
  const path = '/admin/inf1003/ai';
  router.get(path, admin, endpoint(lab.overview));
  router.put(path, admin, endpoint(req => lab.saveSettings(req.body || {})));
  router.post(path + '/test', admin, endpoint(lab.testConnection));
  router.delete(path, admin, endpoint(lab.revoke));
}
