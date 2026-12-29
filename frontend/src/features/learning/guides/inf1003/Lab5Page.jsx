import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../../app/providers.jsx';
import { getCourseGuide } from '../../../../api/guides.js';
import { request } from '../../../../api/http.js';
import GuideLayout from '../GuideLayout.jsx';

import styles from './Lab5Page.module.css';

const models = [
  ['EC2', 'IP công khai', 'EC2 frontend', 'EC2 backend', 'IP riêng'],
  ['EC2 + ALB', 'ALB public', 'EC2 · ASG', 'EC2 · ASG', 'ALB nội bộ'],
  ['ECR + ECS', 'IP công khai', 'Fargate', 'Fargate', 'Service Connect'],
  ['ECS + ALB', 'ALB public', 'Fargate', 'Fargate', 'ALB nội bộ'],
  ['EC2 + ECS + ALB', '2 ALB public', 'EC2 ASG + Fargate', 'EC2 ASG + Fargate', '2 ALB nội bộ']
];

function ModelPreview() {
  const [selected, setSelected] = useState(1);
  const [, entry, fe, be, route] = models[selected];
  return (
    <section className={styles.preview} aria-label="Xem trước kiến trúc">
      <div className={styles.models} role="group" aria-label="Mô hình triển khai">
        {models.map(([name], i) => (
          <button key={name} type="button" aria-pressed={selected === i} onClick={() => setSelected(i)}>
            {name}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        <div key={selected} className={styles.flow}>
          <div><small>01 / Frontend</small><strong>{fe}</strong><span>{entry}</span></div>
          <div><small>02 / Backend</small><strong>{be}</strong><span>{route}</span></div>
          <div><small>03 / Dữ liệu</small><strong>RDS MySQL</strong><span>S3 lưu ảnh</span></div>
        </div>
        <p>Để dựng mô hình này, chọn mục <strong>{selected + 1}</strong> trong BDU-Deploy.</p>
      </div>
    </section>
  );
}

const root = '/api/learning/courses/INF1003/guides/bai-5';
export default function Lab5Page() {
  const { token, user } = useAuth();
  const [params] = useSearchParams();
  const code = params.get('device');
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState('');
  const [error, setError] = useState('');
  const guide = useQuery({
    queryKey: ['course-guide', 'INF1003', user?.mssv],
    queryFn: ({ signal }) => getCourseGuide(token, 'INF1003', { signal }),
    enabled: Boolean(token), retry: false
  });
  async function submit() {
    setError('');
    setBusy(true);
    try {
      if (code) {
        await request(root + '/approve', { method: 'POST', token, body: { code } });
        setApproved(code);
      } else {
        const blob = await request(root + '/download', { token, responseType: 'blob', defaultMessage: 'Không tải được file. Kiểm tra quyền học và kết nối HTTPS.' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'BDU-Deploy.bat';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  const allowed = guide.data?.enabled && guide.data?.lessons?.some(l => l.id === 'bai-5');
  return (
    <GuideLayout courseCode="INF1003">
      <article className="guide-step">
        <section className="guide-step-card glass-panel">
          <Link to="/learning/INF1003/guides">← Hướng dẫn thực hành</Link>
          <h1 className="guide-step-title">Bài 5 — Tự động triển khai web 3 tầng trên AWS</h1>
          {guide.isLoading ? <p role="status">Đang kiểm tra quyền học…</p> : !allowed ?
            <p role="alert">{guide.error?.message || 'Bài 5 chưa mở hoặc bạn chưa có quyền học INF1003.'}</p> :
            code ? approved === code ? <p role="status">Đã xác nhận. Quay lại cửa sổ BDU-Deploy để tiếp tục.</p> : <>
              <h2>Xác nhận thiết bị dùng AI BDU</h2>
              <p>Chỉ xác nhận nếu bạn vừa mở BDU-Deploy trên máy của mình và thấy đúng mã <strong>{code}</strong>.</p>
              <p>Trong 30 phút, thiết bị được dùng hạn mức của bạn để gửi cấu hình, đoạn mã và log đã lọc tới DeepSeek qua BDU.</p>
              <button type="button" className="btn btn-primary" disabled={busy || !/^[A-F0-9]{10}$/.test(code)} onClick={submit}>Xác nhận mã trên máy của tôi</button>
            </> : <>
              <div className={styles.download}>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Đang tải…' : 'Tải BDU-Deploy.bat'}</button>
                <span>Windows · Một tệp duy nhất · Tự kiểm tra bản vá khi mở</span>
              </div>
              <ModelPreview />
              <h2 className={styles.heading}>Chuẩn bị trước khi chạy</h2>
              <ol className={styles.steps}>
                <li>Dùng tài khoản AWS có quyền tạo mạng, IAM, CloudFormation, RDS, EC2, ECR, ECS, CodeBuild và S3.</li>
                <li>Nhập tên bucket S3 (tạo mới tự động cùng lab hoặc dùng bucket sẵn có) và chọn thư mục/ảnh muốn đẩy lên S3.</li>
                <li>Chọn nhanh mã nguồn có sẵn (<code>src1</code>–<code>src13</code> kèm đúng cổng FE/BE để tự tải và triển khai) hoặc chọn thư mục/ZIP trên máy của bạn.</li>
              </ol>
              <p>Nhấp đúp file, đăng nhập AWS rồi dùng ↑ ↓ và Enter để chọn. Bạn có thể dùng AI BDU, key DeepSeek cá nhân hoặc phân tích cục bộ. Khi dùng AI, các đoạn mã và log đã lọc được gửi tới DeepSeek.</p>
              <details className={styles.help}>
                <summary>Cập nhật và tiếp tục lab</summary>
                <p>Mở lại cùng tệp để nhận bản vá đã ký. Nếu không kết nối được máy chủ cập nhật, chương trình dùng phiên bản đã lưu. Chọn mục 6 trên cùng máy, tài khoản và khu vực để tiếp tục lab.</p>
                <p>Nếu menu chưa có số phiên bản, hãy tải bản mới một lần để bật cập nhật tự động.</p>
              </details>
              <p className={styles.warning}><strong>Chi phí AWS</strong> phát sinh từ lúc tạo tài nguyên, kể cả khi đóng cửa sổ. Website lab dùng HTTP công khai. Mục tiêu dựng trong 10 phút phụ thuộc thời gian cấp RDS và build ứng dụng.</p>
              <p>Khi kết thúc, mở lại file trên cùng máy, chọn <strong>Dọn dẹp tài nguyên</strong> và kiểm tra mã lab trước khi nhập DELETE. Dữ liệu RDS và ảnh của lượt lab sẽ bị xóa vĩnh viễn. Bucket có sẵn và dữ liệu cũ được giữ lại.</p>
            </>}
          {error && <p role="alert">{error}</p>}
        </section>
      </article>
    </GuideLayout>
  );
}
