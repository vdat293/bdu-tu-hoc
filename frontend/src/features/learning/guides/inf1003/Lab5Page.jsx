import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../../app/providers.jsx';
import { getCourseGuide } from '../../../../api/guides.js';
import { request } from '../../../../api/http.js';
import GuideLayout from '../GuideLayout.jsx';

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
              <p>Trên Windows, chọn EC2 hoặc ECS Fargate và quyết định có dùng hai bộ cân bằng tải ALB hay không. Cả bốn mô hình dùng RDS MySQL.</p>
              <h2>Chuẩn bị trước khi chạy</h2>
              <ol>
                <li>Dùng tài khoản AWS có quyền tạo mạng, IAM, CloudFormation, RDS, EC2, ECR, ECS, CodeBuild và S3.</li>
                <li>Tạo sẵn bucket S3 lưu ảnh trong vùng triển khai. Mặc định là Singapore.</li>
                <li>Chuẩn bị thư mục hoặc ZIP chứa frontend và backend của bạn. Chỉ dùng mã nguồn tin cậy và dữ liệu mẫu.</li>
              </ol>
              <div className="guide-step-actions">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Đang tải…' : 'Tải BDU-Deploy.bat'}</button>
              </div>
              <p>Nhấp đúp file, đăng nhập AWS rồi dùng ↑ ↓ và Enter để chọn. Bạn có thể dùng AI BDU, key DeepSeek cá nhân hoặc phân tích cục bộ. Khi dùng AI, các đoạn mã và log đã lọc được gửi tới DeepSeek.</p>
              <p><strong>Chi phí AWS</strong> phát sinh từ lúc tạo tài nguyên, kể cả khi đóng cửa sổ. Website lab dùng HTTP công khai. Mục tiêu dựng trong 10 phút phụ thuộc thời gian cấp RDS và build ứng dụng.</p>
              <p>Khi kết thúc, mở lại file trên cùng máy, chọn <strong>Dọn dẹp tài nguyên</strong> và kiểm tra mã lab trước khi nhập DELETE. Dữ liệu RDS và ảnh của lượt lab sẽ bị xóa vĩnh viễn. Bucket có sẵn và dữ liệu cũ được giữ lại.</p>
            </>}
          {error && <p role="alert">{error}</p>}
        </section>
      </article>
    </GuideLayout>
  );
}
