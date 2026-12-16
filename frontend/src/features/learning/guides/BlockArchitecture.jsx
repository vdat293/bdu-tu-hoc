import RichText from './RichText.jsx';

export default function BlockArchitecture({ block }) {
  const title = block?.title || 'Sơ đồ kiến trúc 3 tầng trên AWS (bdu-vpc)';
  return (
    <section className="guide-arch" aria-label={title}>
      <header className="guide-arch-head">
        <p className="guide-arch-title">{title}</p>
        <p className="guide-arch-sub">
          <RichText text="VPC `bdu-vpc` (`10.0.0.0/16`) · Region `ap-southeast-1` (Singapore) · 2 Availability Zone (`ap-southeast-1a` & `ap-southeast-1b`)" />
        </p>
      </header>

      <div className="guide-arch-flow">
        <div className="guide-arch-node is-client">
          <strong>Trình duyệt người dùng</strong>
          <span><RichText text="HTTP `:80` (hoặc HTTPS `:443` ở bước nâng cao)" /></span>
        </div>

        <div className="guide-arch-arrow" aria-hidden="true">↓</div>

        <div className="guide-arch-vpc">
          <div className="guide-arch-tier">
            <span className="guide-arch-tier-tag"><RichText text="Tầng Public · `bdu-public-a`, `bdu-public-b`" /></span>
            <div className="guide-arch-pair">
              <div className="guide-arch-node is-alb">
                <strong><RichText text="ALB công khai `bdu-alb-fe` `:80`" /></strong>
                <span><RichText text="Internet-facing · `bdu-public-a`, `bdu-public-b`" /></span>
                <span><RichText text="SG: `bdu-sg-public-alb`" /></span>
              </div>
              <div className="guide-arch-node is-nat">
                <strong><RichText text="1 NAT Gateway `bdu-nat-a`" /></strong>
                <span><RichText text="`bdu-public-a` · FE và BE ở cả hai AZ dùng chung" /></span>
                <span><RichText text="Route qua `bdu-igw`" /></span>
              </div>
            </div>
          </div>

          <div className="guide-arch-arrow"><RichText text="↓ Forward `bdu-tg-fe` (`/`)" /></div>

          <div className="guide-arch-tier">
            <span className="guide-arch-tier-tag"><RichText text="Tầng Frontend (Private) · `bdu-asg-fe` · `bdu-ami-fe` · SG `bdu-sg-fe`" /></span>
            <div className="guide-arch-pair">
              <div className="guide-arch-node is-ec2">
                <strong><RichText text="FE 1 — AZ A `:80`" /></strong>
                <span><RichText text="Subnet `bdu-fe-a` (`10.0.10.0/24`)" /></span>
                <span><RichText text="Container `todo_frontend` (Nginx)" /></span>
              </div>
              <div className="guide-arch-node is-ec2">
                <strong><RichText text="FE 2 — AZ B `:80`" /></strong>
                <span><RichText text="Subnet `bdu-fe-b` (`10.0.11.0/24`)" /></span>
                <span><RichText text="Container `todo_frontend` (Nginx)" /></span>
              </div>
            </div>
          </div>

          <div className="guide-arch-arrow"><RichText text="↓ Proxy `/api/*` tới `bdu-alb-be` `:80`" /></div>

          <div className="guide-arch-tier">
            <span className="guide-arch-tier-tag"><RichText text="Tầng Backend (Private) · `bdu-be-a`, `bdu-be-b` · `bdu-asg-be` · `bdu-ami-be`" /></span>
            <div className="guide-arch-node is-alb is-center">
              <strong><RichText text="ALB nội bộ `bdu-alb-be` `:80`" /></strong>
              <span><RichText text="Internal · SG `bdu-sg-internal-alb` → Forward `bdu-tg-be` (`/api/health`)" /></span>
            </div>
            <div className="guide-arch-arrow" aria-hidden="true">↓</div>
            <div className="guide-arch-pair">
              <div className="guide-arch-node is-ec2">
                <strong><RichText text="BE 1 — AZ A `:8000`" /></strong>
                <span><RichText text="Subnet `bdu-be-a` (`10.0.20.0/24`) · SG `bdu-sg-be`" /></span>
                <span><RichText text="Container `todo_backend` (FastAPI)" /></span>
              </div>
              <div className="guide-arch-node is-ec2">
                <strong><RichText text="BE 2 — AZ B `:8000`" /></strong>
                <span><RichText text="Subnet `bdu-be-b` (`10.0.21.0/24`) · SG `bdu-sg-be`" /></span>
                <span><RichText text="Container `todo_backend` (FastAPI)" /></span>
              </div>
            </div>
          </div>

          <div className="guide-arch-split-arrows">
            <span><RichText text="↓ TCP `:3306` (`bdu-sg-db`)" /></span>
            <span className="is-optional"><RichText text="⇣ Tùy chọn (Presigned URL)" /></span>
          </div>

          <div className="guide-arch-tier">
            <span className="guide-arch-tier-tag"><RichText text="Tầng Dữ liệu & Lưu trữ" /></span>
            <div className="guide-arch-pair">
              <div className="guide-arch-node is-db">
                <strong><RichText text="RDS MySQL `bdu-db` `:3306`" /></strong>
                <span><RichText text="Subnet `bdu-db-a`, `bdu-db-b` (`bdu-db-subgr`)" /></span>
                <span><RichText text="Multi-AZ (hoặc Single-AZ) · DB `appdb` · Private" /></span>
              </div>
              <div className="guide-arch-node is-s3">
                <strong>Amazon S3 (Tùy chọn)</strong>
                <span><RichText text="Bucket riêng tại Singapore (`ap-southeast-1`)" /></span>
                <span><RichText text="Lưu ảnh minh chứng trong `anh/` qua `bdu-be-role`" /></span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <p className="guide-arch-foot">
        <RichText text="Quản trị toàn bộ EC2 chạy thật qua **SSM Session Manager** (`AmazonSSMManagedInstanceCore`) — không mở cổng SSH `22`, không cấp Public IP." />
      </p>
    </section>
  );
}
