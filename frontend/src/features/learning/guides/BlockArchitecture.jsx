import RichText from './RichText.jsx';

function FargateArchitecture({ title, vars }) {
  const vpcCidr = vars?.VPC_CIDR ?? '10.42.0.0/16';
  const appA = vars?.SUBNET_APP_A ?? '10.42.10.0/24';
  const appB = vars?.SUBNET_APP_B ?? '10.42.11.0/24';
  const dbA = vars?.SUBNET_DB_A ?? '10.42.20.0/24';
  const dbB = vars?.SUBNET_DB_B ?? '10.42.21.0/24';
  const regionName = vars?.AWS_REGION_NAME ?? 'Singapore';
  const azA = vars?.AZ_A ?? 'ap-southeast-1a';
  const azB = vars?.AZ_B ?? 'ap-southeast-1b';
  return (
    <section className="guide-arch" aria-label={title}>
      <header className="guide-arch-head">
        <p className="guide-arch-title">{title}</p>
        <p className="guide-arch-sub"><RichText text={`${regionName} · VPC \`bdu-vpc\` (\`${vpcCidr}\`) · ${azA} và ${azB}`} /></p>
      </header>
      <div className="guide-arch-flow">
        <div className="guide-arch-node is-client">
          <strong>Trình duyệt</strong>
          <span>HTTP từ IP của bạn đến DNS công khai</span>
        </div>
        <div className="guide-arch-arrow">↓ HTTP :80</div>
        <div className="guide-arch-vpc">
          <div className="guide-arch-node is-alb is-center">
            <strong>ALB công khai · Public A/B</strong>
            <RichText text="`bdu-alb-fe` → `bdu-tg-fe`" />
          </div>
          <div className="guide-arch-arrow">↓ HTTP :{vars?.FE_PORT ?? 80} · kiểm tra /</div>
          <div className="guide-arch-tier">
            <span className="guide-arch-tier-tag"><RichText text={`ECS Fargate · App A (\`${appA}\`) / B (\`${appB}\`) · IP riêng`} /></span>
            <div className="guide-arch-node is-ec2 is-center">
              <strong>Frontend · Nginx :{vars?.FE_PORT ?? 80}</strong>
              <RichText text="`bdu-svc-fe` phục vụ HTML, CSS và JavaScript" />
            </div>
            <div className="guide-arch-arrow">↓ /api/*</div>
            <div className="guide-arch-node is-alb is-center">
              <strong>ALB nội bộ :80</strong>
              <RichText text="`bdu-alb-be` → `bdu-tg-be`" />
            </div>
            <div className="guide-arch-arrow">↓ HTTP :{vars?.BE_PORT ?? 8000} · kiểm tra /api/health</div>
            <div className="guide-arch-node is-ec2 is-center">
              <strong>Backend · FastAPI :{vars?.BE_PORT ?? 8000}</strong>
              <RichText text="`bdu-svc-be` xử lý công việc và ảnh" />
            </div>
          </div>
          <div className="guide-arch-arrow">↓ Dữ liệu ứng dụng</div>
          <div className="guide-arch-pair">
            <div className="guide-arch-node is-db">
              <strong>RDS MySQL · TCP 3306</strong>
              <RichText text={`DB subnet group (\`${dbA}\`, \`${dbB}\`) · \`todo_db\` lưu công việc`} />
            </div>
            <div className="guide-arch-node is-s3">
              <strong>Amazon S3 · HTTPS</strong>
              <RichText text="Dịch vụ ngoài VPC · ảnh trên S3" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function BlockArchitecture({ block, vars }) {
  if (block?.variant === 'fargate') return <FargateArchitecture title={block.title} vars={vars} />;
  const title = block?.title || 'Sơ đồ kiến trúc 3 tầng trên AWS (bdu-vpc)';
  const vpcCidr = vars?.VPC_CIDR ?? '10.0.0.0/16';
  const feA = vars?.SUBNET_FE_A ?? '10.0.10.0/24';
  const feB = vars?.SUBNET_FE_B ?? '10.0.11.0/24';
  const beA = vars?.SUBNET_BE_A ?? '10.0.20.0/24';
  const beB = vars?.SUBNET_BE_B ?? '10.0.21.0/24';
  const awsRegion = vars?.AWS_REGION ?? 'ap-southeast-1';
  const regionName = vars?.AWS_REGION_NAME ?? 'Singapore';
  const azA = vars?.AZ_A ?? 'ap-southeast-1a';
  const azB = vars?.AZ_B ?? 'ap-southeast-1b';
  return (
    <section className="guide-arch" aria-label={title}>
      <header className="guide-arch-head">
        <p className="guide-arch-title">{title}</p>
        <p className="guide-arch-sub">
          <RichText text={`VPC \`bdu-vpc\` (\`${vpcCidr}\`) · Region \`${awsRegion}\` (${regionName}) · 2 Availability Zone (\`${azA}\` & \`${azB}\`)`} />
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
                <strong><RichText text={`FE 1 — AZ A \`:${vars?.FE_PORT ?? 80}\``} /></strong>
                <span><RichText text={`Subnet \`bdu-fe-a\` (\`${feA}\`)`} /></span>
                <span><RichText text="Container `todo_frontend` (Nginx)" /></span>
              </div>
              <div className="guide-arch-node is-ec2">
                <strong><RichText text={`FE 2 — AZ B \`:${vars?.FE_PORT ?? 80}\``} /></strong>
                <span><RichText text={`Subnet \`bdu-fe-b\` (\`${feB}\`)`} /></span>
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
                <strong><RichText text={`BE 1 — AZ A \`:${vars?.BE_PORT ?? 8000}\``} /></strong>
                <span><RichText text={`Subnet \`bdu-be-a\` (\`${beA}\`) · SG \`bdu-sg-be\``} /></span>
                <span><RichText text="Container `todo_backend` (FastAPI)" /></span>
              </div>
              <div className="guide-arch-node is-ec2">
                <strong><RichText text={`BE 2 — AZ B \`:${vars?.BE_PORT ?? 8000}\``} /></strong>
                <span><RichText text={`Subnet \`bdu-be-b\` (\`${beB}\`) · SG \`bdu-sg-be\``} /></span>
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
                <span><RichText text={`Bucket riêng tại ${regionName} (\`${awsRegion}\`)`} /></span>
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
