import { createBranchSteps } from './branch-steps.js';
import { isUsableAwsIpInCidr } from './network-cidr.js';
import { INF1003_SOURCE_PRESETS } from './source-presets.js';

const BAI_3_NETWORK_CONFIG = {
  vpcs: [
    {
      key: 'VPC_CIDR',
      name: 'bdu-vpc',
      label: 'VPC chính',
      defaultCidr: '10.0.0.0/16',
      subnets: [
        { key: 'SUBNET_PUBLIC_A', name: 'bdu-public-a', az: '{{AZ_A}}', role: 'Public ALB + NAT', offset: 0, defaultCidr: '10.0.0.0/24' },
        { key: 'SUBNET_PUBLIC_B', name: 'bdu-public-b', az: '{{AZ_B}}', role: 'Public ALB', offset: 1, defaultCidr: '10.0.1.0/24' },
        { key: 'SUBNET_FE_A', name: 'bdu-fe-a', az: '{{AZ_A}}', role: 'Private EC2 FE', offset: 10, defaultCidr: '10.0.10.0/24' },
        { key: 'SUBNET_FE_B', name: 'bdu-fe-b', az: '{{AZ_B}}', role: 'Private EC2 FE', offset: 11, defaultCidr: '10.0.11.0/24' },
        { key: 'SUBNET_BE_A', name: 'bdu-be-a', az: '{{AZ_A}}', role: 'Private EC2 BE + Internal ALB', offset: 20, defaultCidr: '10.0.20.0/24' },
        { key: 'SUBNET_BE_B', name: 'bdu-be-b', az: '{{AZ_B}}', role: 'Private EC2 BE + Internal ALB', offset: 21, defaultCidr: '10.0.21.0/24' },
        { key: 'SUBNET_DB_A', name: 'bdu-db-a', az: '{{AZ_A}}', role: 'RDS AZ A', offset: 30, defaultCidr: '10.0.30.0/24' },
        { key: 'SUBNET_DB_B', name: 'bdu-db-b', az: '{{AZ_B}}', role: 'RDS AZ B', offset: 31, defaultCidr: '10.0.31.0/24' }
      ]
    },
    {
      key: 'CM_VPC_CIDR',
      name: 'cm-vpc',
      label: 'VPC Cà Mau (Peering)',
      defaultCidr: '10.1.0.0/16',
      subnets: [
        { key: 'CM_SUBNET_CIDR', name: 'cm-subnet', az: '{{AZ_A}}', role: 'Máy trạm cm-pc', offset: 1, defaultCidr: '10.1.1.0/24' }
      ]
    },
    {
      key: 'DN_VPC_CIDR',
      name: 'dn-vpc',
      label: 'VPC Đông Nam (Peering)',
      defaultCidr: '10.2.0.0/16',
      subnets: [
        { key: 'DN_SUBNET_CIDR', name: 'dn-subnet', az: '{{AZ_B}}', role: 'Máy trạm dn-pc', offset: 1, defaultCidr: '10.2.1.0/24' }
      ]
    }
  ]
};

const BAI_3_CONFIG_QUICK_VARS = {
  type: 'quick-vars',
  title: 'Mục 0 · Chọn nhanh src (src1–src13), S3 mã nguồn và cổng FE / BE (tự cập nhật toàn bài)',
  hint: 'Chọn nhanh bộ mã nguồn được giao (src1–src13) để tự điền cổng Frontend/Backend và mở link Drive, hoặc sửa tay trực tiếp hai ô cổng nếu đề thay đổi. Điền thêm tên S3 Bucket chứa mã nguồn.',
  presets: INF1003_SOURCE_PRESETS,
  fields: [
    {
      key: 'SRC_S3_BUCKET',
      label: 'Tên S3 Bucket chứa mã nguồn (SRC_S3_BUCKET)',
      placeholder: 'bdu-src-code-123456',
      hint: 'Bucket riêng chứa backend.zip và frontend.zip (khác với bucket lưu ảnh minh chứng).'
    },
    {
      key: 'FE_PORT',
      label: 'Cổng Frontend (FE_PORT)',
      placeholder: '80 (hoặc vd 4620)',
      hint: 'Mặc định 80. Nhập đúng cổng web của mã nguồn.'
    },
    {
      key: 'BE_PORT',
      label: 'Cổng Backend (BE_PORT)',
      placeholder: '8000 (hoặc vd 7620)',
      hint: 'Mặc định 8000. Nhập đúng cổng API của mã nguồn.'
    }
  ]
};

const REQUIRE_UBUNTU = `[ "$(id -un)" = ubuntu ] || { echo "Chạy riêng sudo -iu ubuntu rồi dán lại khối này."; exit 1; }`;

const ENSURE_DOCKER = `if ! command -v docker >/dev/null || ! sudo docker buildx version >/dev/null 2>&1; then
  sudo apt-get -o Acquire::Retries=3 update
  if dpkg-query -W -f='\${Status}' docker-ce 2>/dev/null | grep -q 'install ok installed'; then
    sudo apt-get -o Acquire::Retries=3 install -y docker-ce-cli docker-buildx-plugin
  else
    sudo apt-get -o Acquire::Retries=3 install -y docker.io docker-buildx
  fi
fi
sudo systemctl enable --now docker
sudo docker info >/dev/null
sudo docker buildx version
echo "Docker OK"`;

const INSTALL_EC2_TOOLS = `(
set -e
${REQUIRE_UBUNTU}
sudo apt-get -o Acquire::Retries=3 update
sudo apt-get -o Acquire::Retries=3 install -y ca-certificates curl unzip nano python3
${ENSURE_DOCKER}
if ! aws --version >/dev/null 2>&1; then
  tmp=$(mktemp -d /home/ubuntu/.awscli.XXXXXXXX)
  trap 'rm -rf -- "$tmp"' EXIT
  case "$(uname -m)" in
    x86_64|aarch64) arch=$(uname -m) ;;
    *) echo "Kiến trúc CPU không hỗ trợ"; exit 1 ;;
  esac
  curl -fsSL --retry 3 "https://awscli.amazonaws.com/awscli-exe-linux-$arch.zip" -o "$tmp/aws.zip"
  if ! unzip -q "$tmp/aws.zip" -d "$tmp" </dev/null; then
    echo "Không giải nén được AWS CLI. Kiểm tra dung lượng và inode:"
    df -h /home/ubuntu /usr/local
    df -i /home/ubuntu /usr/local
    exit 1
  fi
  rm -f -- "$tmp/aws.zip"
  sudo "$tmp/aws/install" --update
fi
command -v unzip
aws --version
echo "Cài đặt hoàn tất"
)`;

function buildContainer(app, port) {
  return `(
set -e
${REQUIRE_UBUNTU}
[ -f /home/ubuntu/${app}/Dockerfile ] && [ -s /home/ubuntu/${app}/.env ] || { echo "Kiểm tra Dockerfile và .env trong /home/ubuntu/${app}"; exit 1; }
chmod 600 /home/ubuntu/${app}/.env
${ENSURE_DOCKER}
sudo docker build -t todo_${app} /home/ubuntu/${app}
existing=$(sudo docker ps -aq --filter 'name=^/todo_${app}$')
if [ -n "$existing" ]; then sudo docker rm -f todo_${app}; fi
sudo docker run -d --name todo_${app} --restart unless-stopped --env-file /home/ubuntu/${app}/.env -p ${port}:${port} todo_${app}
sudo docker ps -a --filter 'name=^/todo_${app}$'
sudo docker logs --tail 50 todo_${app}
)`;
}

function downloadSource(app, configure) {
  return `(
set -e
${REQUIRE_UBUNTU}
for tool in aws unzip docker; do
  command -v "$tool" >/dev/null || { echo "Thiếu $tool. Chạy lại khối cài công cụ trên máy này."; exit 1; }
done
tmp=$(mktemp -d "/home/ubuntu/.download.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
aws s3 cp s3://{{SRC_S3_BUCKET}}/${app}.zip "$tmp/source.zip"
unzip -q "$tmp/source.zip" -d "$tmp/src"
src="$tmp/src"
if [ -d "$src/${app}" ]; then src="$src/${app}"; fi
[ -f "$src/Dockerfile" ] || { echo "Không tìm thấy Dockerfile trong ${app}.zip"; exit 1; }
${configure}
if [ -e "/home/ubuntu/${app}" ]; then
  backup=$(mktemp -d "/home/ubuntu/${app}.backup.XXXXXXXX")
  mv "/home/ubuntu/${app}" "$backup/"
  echo "Đã giữ bản cũ tại $backup/${app}"
fi
mv "$src" "/home/ubuntu/${app}"
ls -la "/home/ubuntu/${app}"
)`;
}

const DOWNLOAD_BACKEND = downloadSource('backend',
  'sed -i -E \'s/"--port",[[:space:]]*"[0-9]+"/"--port", "{{BE_PORT}}"/\' "$src/Dockerfile"\n' +
  'sed -i -E \'s/^EXPOSE[[:space:]]+[0-9]+/EXPOSE {{BE_PORT}}/\' "$src/Dockerfile"\n' +
  'grep -q -- \'--timeout-keep-alive\' "$src/Dockerfile" || sed -i \'s/\\]$/, "--timeout-keep-alive", "65"]/\' "$src/Dockerfile"\n' +
  'grep -E "EXPOSE|uvicorn" "$src/Dockerfile"');

const CHECK_BACKEND = `(
set -e
curl -fsiS --retry 6 --retry-connrefused --retry-delay 2 http://127.0.0.1:{{BE_PORT}}/api/health
curl -fsiS http://127.0.0.1:{{BE_PORT}}/api/todos
systemctl is-enabled docker
)`;

const BACKEND_ENV = `DB_HOST={{RDS_HOST}}
DB_PORT=3306
DB_NAME={{DB_NAME}}
DB_USER={{DB_USER}}
DB_PASSWORD=<MASTER_PASSWORD>

{{IMAGE_BUCKET_LINE}}
S3_PREFIX={{S3_PREFIX}}
AWS_REGION={{AWS_REGION}}
S3_ENDPOINT_URL=https://s3.{{AWS_REGION}}.amazonaws.com`;

const DB_NAME_FIELD = {
  key: 'DB_NAME',
  label: 'Tên database (DB_NAME)',
  placeholder: 'appdb',
  hint: 'Để trống dùng appdb. Chỉ dùng chữ cái không dấu, số và dấu gạch dưới (_), bắt đầu bằng chữ cái.'
};

const IMAGE_PREFIX_FIELD = {
  key: 'S3_PREFIX',
  label: 'Thư mục ảnh (S3_PREFIX)',
  placeholder: 'anh/',
  hint: 'Ví dụ images/ hoặc uploads/2026/. Để trống dùng anh/. Nếu đổi thư mục, cập nhật policy ở bước 6.'
};

function setupVars(vars, inputs) {
  const invalidPort = key => {
    const value = String(inputs?.[key] ?? '').trim();
    return value && (!/^\d{1,5}$/.test(value) || Number(value) !== Number(vars[key]));
  };
  const message = fields => fields.length ? 'Điền hoặc sửa ' + fields.join(', ') + ' ở đầu bước 9 để sao chép lệnh.' : '';
  const frontend = [];
  if (vars.SRC_S3_BUCKET.startsWith('<')) frontend.push('bucket mã nguồn');
  if (invalidPort('FE_PORT')) frontend.push('cổng Frontend');
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(vars.ALB_BE_DNS)) frontend.push('DNS của ALB nội bộ');
  const prefix = String(inputs?.S3_PREFIX ?? '').trim().replace(/^\/+|\/+$/g, '') || 'anh';
  const validPrefix = /^[\p{L}\p{N}_. -]+(?:\/[\p{L}\p{N}_. -]+)*$/u.test(prefix)
    && !prefix.split('/').some(part => part === '.' || part === '..');
  const bucket = String(inputs?.S3_BUCKET ?? '').trim();
  const rawDbName = String(inputs?.DB_NAME ?? '').trim();
  const dbName = rawDbName || 'appdb';
  const validDbName = /^[a-z][a-z0-9_]{0,63}$/i.test(dbName);
  const missing = [];
  if (!validPrefix && bucket) missing.push('thư mục ảnh');
  if (vars.SRC_S3_BUCKET.startsWith('<')) missing.push('bucket mã nguồn');
  if (!/^[a-z0-9.-]+$/i.test(vars.RDS_HOST)) missing.push('RDS Endpoint');
  if (!validDbName) missing.push('tên database (DB_NAME)');
  if (!/^[a-z][a-z0-9_]{0,31}$/i.test(vars.DB_USER)) missing.push('Master username');
  if (invalidPort('BE_PORT')) missing.push('cổng Backend');
  const feSubnetA = vars.SUBNET_FE_A || '10.0.10.0/24';
  const feSubnetB = vars.SUBNET_FE_B || '10.0.11.0/24';
  const validPeerIP = isUsableAwsIpInCidr(vars.PEER_FE_IP, feSubnetA) || isUsableAwsIpInCidr(vars.PEER_FE_IP, feSubnetB);
  const invalidBucket = bucket && (bucket !== vars.S3_BUCKET || bucket === vars.SRC_S3_BUCKET || bucket.startsWith('<'));
  if (invalidBucket) missing.push('bucket ảnh hợp lệ và khác bucket mã nguồn');
  const bucketError = invalidBucket || (bucket && !validPrefix) ? 'Kiểm tra tên bucket và thư mục ảnh hoặc xóa bucket để tắt S3.' : '';
  const dbNameError = rawDbName && !validDbName ? 'Sửa DB_NAME. Chỉ dùng chữ cái không dấu, số và dấu gạch dưới (_), bắt đầu bằng chữ cái.' : '';
  return {
    DB_NAME: validDbName ? dbName : '<DB_NAME>',
    S3_PREFIX: validPrefix ? prefix + '/' : 'anh/',
    BUCKET_ERROR: bucketError,
    ENV_ERROR: [bucketError, dbNameError].filter(Boolean).join(' '),
    IMAGE_BUCKET_LINE: 'S3_BUCKET=' + (invalidBucket ? '<KIEM_TRA_BUCKET_ANH>' : bucket),
    SETUP_ERROR: message(missing),
    FE_SETUP_ERROR: message(frontend),
    PING_ERROR: validPeerIP ? '' : 'Nhập IPv4 riêng của FE ở đầu bước để sao chép lệnh ping.',
    PEER_ERROR: validPeerIP && !invalidPort('FE_PORT')
      ? '' : `Nhập IP riêng của FE trong ${feSubnetA} hoặc ${feSubnetB} và cổng từ 1 đến 65535.`
  };
}

const QUICK_BACKEND = `(
set -e
${INSTALL_EC2_TOOLS}
${DOWNLOAD_BACKEND}
python3 - <<'PY'
from getpass import getpass
from pathlib import Path
from urllib.parse import quote
from tempfile import NamedTemporaryFile

target = Path("/home/ubuntu/backend/.env")
password = getpass("Mật khẩu RDS: ")
if not password:
    raise SystemExit("Chưa nhập mật khẩu RDS.")
config = """${BACKEND_ENV}
"""
with NamedTemporaryFile(mode="w", dir=target.parent, delete=False) as file:
    file.write(config.replace("<MASTER_PASSWORD>", quote(password, safe="")))
Path(file.name).replace(target)
PY
${buildContainer('backend', '{{BE_PORT}}')}
${CHECK_BACKEND}
)`;

const DOWNLOAD_FRONTEND = downloadSource('frontend',
  'sed -i -E \'s/listen[[:space:]]+[0-9]+;/listen {{FE_PORT}};/\' "$src/nginx.conf"\n' +
  'sed -i -E \'s/^EXPOSE[[:space:]]+[0-9]+/EXPOSE {{FE_PORT}}/\' "$src/Dockerfile"\n' +
  'grep -E "listen " "$src/nginx.conf"\ngrep -E "^EXPOSE" "$src/Dockerfile"');

const FRONTEND_ENV = `BACKEND_URL=http://{{ALB_BE_DNS}}
API_CACHE_SECONDS=0`;

const CHECK_FRONTEND = `(
set -e
status=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 --retry 6 --retry-connrefused --retry-delay 2 http://127.0.0.1:{{FE_PORT}}/)
echo "Trang chủ FE: HTTP $status"
[ "$status" = 200 ] || { echo "Kiểm tra sudo docker logs todo_frontend"; exit 1; }
systemctl is-enabled docker
state=$(sudo docker inspect --format '{{.State.Running}} {{.HostConfig.RestartPolicy.Name}}' todo_frontend)
[ "$state" = "true unless-stopped" ] || { echo "Kiểm tra container FE và chính sách khởi động lại."; exit 1; }
echo "FE sẵn sàng tạo AMI ở bước 10."
)`;

const QUICK_FRONTEND = `(
set -e
${INSTALL_EC2_TOOLS}
${DOWNLOAD_FRONTEND}
cat > /home/ubuntu/frontend/.env <<'EOF'
${FRONTEND_ENV}
EOF
${buildContainer('frontend', '{{FE_PORT}}')}
${CHECK_FRONTEND}
)`;

const BRANCH_STEPS = createBranchSteps({ first: 15 });

export const BAI_3_LESSON = {
  networkConfig: BAI_3_NETWORK_CONFIG,
  deriveVars: setupVars,
  id: 'bai-3',
  order: 3,
  progressVersion: 'three-tier-alb-v3',
  copyCode: true,
  usesLabResult: false,
  skipPlatformDialog: true,
  supportsRegionSwitch: true,
  platformLabel: 'AWS Console · {{AWS_REGION_NAME}} ({{AWS_REGION}})',
  title: 'Bài 3 — Web 3 tầng có cân bằng tải (ALB + ASG)',
  summary:
    'Dựng website ba tầng trên AWS Console với mã nguồn Todo (Ubuntu 24.04 + Docker + S3 mã nguồn + AMI + 2 ALB + 2 ASG + RDS MySQL + CloudWatch Alarm), quản trị 100% bằng SSM Session Manager (không dùng Key Pair hay SSH).',
  duration: '90–150 phút',
  costNote:
    'Phát sinh phí EC2/EBS, AMI/Snapshot, 2 ALB, 1 NAT Gateway, public IPv4, RDS, CloudWatch Detailed Monitoring (và S3/Secrets Manager nếu bật); hoàn tất bước 27 để dọn sạch tài nguyên.',
  prerequisites: [
    'Tài khoản AWS có quyền tạo VPC, EC2, AMI, ELB, Auto Scaling, RDS, S3, IAM role (và Secrets Manager nếu dùng)',
    'Vùng AWS hỗ trợ đầy đủ dịch vụ của bài (mặc định Asia Pacific (Singapore) ap-southeast-1, có thể đổi sang ap-southeast-2 hoặc vùng khác ở bước 1)',
    'Hai file nén backend.zip và frontend.zip của mã nguồn được giao trên máy cá nhân để upload lên S3 mã nguồn',
    'Trình duyệt web hiện đại (toàn bộ thao tác cấu hình và mở terminal vào EC2 thực hiện trực tiếp qua AWS Console & SSM Session Manager, không cần Key Pair hay SSH/SCP)'
  ],
  varDefaults: {
    SRC_S3_BUCKET: '<TEN_BUCKET_SRC>',
    FE_PORT: '80',
    BE_PORT: '8000',
    RDS_HOST: '<ENDPOINT_RDS_CUA_BAN>',
    DB_NAME: 'appdb',
    DB_USER: '<MASTER_USERNAME>',
    S3_BUCKET: '<TEN_BUCKET_ANH>',
    ALB_BE_DNS: '<DNS_CUA_BDU_ALB_BE>',
    ALB_FE_DNS: '<DNS_CUA_BDU_ALB_FE>'
  },
  steps: [
    {
      id: 'buoc-1',
      title: 'Tổng quan kiến trúc & Chuẩn bị',
      where: 'browser',
      whereLabel: 'AWS Console · Tổng quan',
      goal: 'Nắm luồng triển khai 3 tầng chuẩn AWS thuần SSM (không cần Git, không cần Key Pair/SSH), kiểm tra quota vCPU và chi phí trước khi dựng hạ tầng.',
      blocks: [
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Giới thiệu luồng triển khai thuần SSM (Region {{AWS_REGION}})',
          text:
            'Hướng dẫn này dùng trực tiếp mã nguồn ứng dụng **Todo + minh chứng ảnh** (`backend.zip` và `frontend.zip` upload lên một **S3 Bucket mã nguồn riêng**, tách biệt hoàn toàn với S3 Bucket lưu ảnh), chạy Docker trên **Ubuntu Server 24.04 LTS**, kết nối **RDS MySQL** và triển khai chuẩn kiến trúc 3 tầng của AWS không cần Git, không cần Key Pair:\n' +
            '• Bước 2–5: dựng hạ tầng mạng (`bdu-vpc`, 8 subnet, IGW, NAT Gateway, Route Table, đúng 5 Security Group không mở cổng SSH 22) và tạo RDS MySQL riêng tư (`bdu-db`).\n' +
            '• Bước 6–7: tạo **S3 Bucket mã nguồn riêng** (upload `backend.zip`, `frontend.zip`), tạo sẵn **IAM Role** (`bdu-fe-role`, `bdu-be-role`, S3 ảnh tùy chọn) và **Target Group + 2 ALB** (`bdu-alb-be`, `bdu-alb-fe`).\n' +
            '• Bước 8–9: khởi chạy cả `bdu-fe-ec2` (trong `bdu-fe-a`) và `bdu-be-ec2` (trong `bdu-be-a`) **không dùng Key Pair, không cấp Public IP**, gắn sẵn IAM Role rồi mở **SSM Session Manager** trên trình duyệt để kéo mã nguồn từ S3, build Docker và kiểm tra ứng dụng.\n' +
            '• Bước 10–12: đóng gói 2 AMI `bdu-ami-be` và `bdu-ami-fe`, kiểm tra **Available**, dọn máy mẫu, tạo 2 Launch Template (`bdu-lt-be`, `bdu-lt-fe`) và 2 Auto Scaling Group (`bdu-asg-be`, `bdu-asg-fe`).\n' +
            'Quy ước đặt tên xuyên suốt bài: tiền tố `bdu-`, tầng Frontend dùng `fe`, tầng Backend dùng `be`, tầng Database dùng `db`.'
        },
        {
          type: 'region',
          id: 'bai3-region',
          title: 'Chọn vùng AWS (Region) cho toàn bài 3',
          hint: 'Mặc định là Asia Pacific (Singapore) — ap-southeast-1. Bạn có thể đổi sang Sydney (ap-southeast-2) hoặc vùng khác nếu cần tránh hết quota/thiếu năng lực AZ; toàn bộ AZ, sơ đồ, file .env và bảng hướng dẫn sẽ tự đồng bộ theo vùng đã chọn.',
          currentPrefix: 'Toàn bộ hướng dẫn, tên AZ, sơ đồ và file .env của bài đang dùng'
        },
        BAI_3_CONFIG_QUICK_VARS,
        {
          type: 'architecture',
          title: 'Sơ đồ kiến trúc 3 tầng có 2 ALB & 2 ASG (bdu-vpc)'
        },
        {
          type: 'list',
          title: 'Kết quả cần đạt sau bài thực hành',
          items: [
            '1 VPC (`bdu-vpc`), 2 Availability Zone (AZ), 8 subnet (2 public, 2 FE, 2 BE, 2 DB).',
            '1 Application Load Balancer (ALB) công khai (`bdu-alb-fe`, Internet-facing) đặt ở `bdu-public-a`/`bdu-public-b`; 1 ALB nội bộ (`bdu-alb-be`, Internal) đặt ở `bdu-be-a`/`bdu-be-b`.',
            'Tầng FE: 2 EC2 Ubuntu chạy container `todo_frontend` (Nginx, cổng `{{FE_PORT}}`) trong private subnets `bdu-fe-a`/`bdu-fe-b`, thuộc `bdu-asg-fe` nhân bản từ AMI `bdu-ami-fe`.',
            'Tầng BE: 2 EC2 Ubuntu chạy container `todo_backend` (FastAPI/Uvicorn, cổng `{{BE_PORT}}`) trong private subnets `bdu-be-a`/`bdu-be-b`, thuộc `bdu-asg-be` nhân bản từ AMI `bdu-ami-be`.',
            'RDS MySQL riêng tư (`bdu-db`) trong `bdu-db-a`/`bdu-db-b`; bản đầy đủ dùng Multi-AZ DB instance với một standby.',
            '1 NAT Gateway loại **Public, Zonal** (`bdu-nat-a`) trong `bdu-public-a` cho các máy FE và BE ở cả hai AZ đi ra Internet.',
            'Quản trị toàn bộ EC2 (cả máy mẫu lẫn máy chạy thật) thuần qua **Systems Manager Session Manager** (không tạo Key Pair, không mở SSH cổng `22`, không cấp Public IP cho bất kỳ EC2 nào).',
            'Tùy chọn: Amazon S3 bucket để backend nạp ảnh mẫu và cho phép đính kèm ảnh minh chứng.'
          ]
        },
        {
          type: 'list',
          ordered: true,
          title: 'Mục 0 — Chuẩn bị tài khoản, Quota và chi phí',
          items: [
            'Đăng nhập AWS Console bằng danh tính có quyền tạo VPC, EC2, AMI, ELB, Auto Scaling, RDS, IAM role (và S3/Secrets Manager nếu dùng); chọn Region **{{AWS_REGION_NAME}} (`{{AWS_REGION}}`)** ở góc trên.',
            'Nếu dùng AWS Academy/Learner Lab, các quyền IAM và dịch vụ có thể bị giới hạn. Dùng role/profile được môi trường học cấp khi đủ quyền; nếu gặp `AccessDenied`, liên hệ quản trị viên/phụ trách lab.',
            'Mở **Service Quotas → AWS services → Amazon EC2**, kiểm tra **Running On-Demand Standard (A, C, D, H, I, M, R, T, Z) instances**. Bốn máy `t3.micro` cần 8 vCPU; khi hai ASG mở rộng lên 4 máy mỗi tầng cần 16 vCPU. Máy mẫu và các máy khác đang chạy cũng dùng quota; kiểm tra phần còn trống trước khi tạo.',
            'Bài lab phát sinh phí cho EC2/EBS, AMI/Snapshot, ALB, NAT Gateway, public IPv4, RDS, CloudWatch Detailed Monitoring (và S3/Secrets Manager nếu bật). Nhớ dọn tài nguyên ở bước 27 sau khi học xong. IAM role và instance profile là tài nguyên toàn tài khoản; kiểm tra tên trước khi tạo hoặc xóa nếu đang dùng ở lab khác.',
            'Bản đầu chạy HTTP để kiểm tra bằng DNS của `bdu-alb-fe`, Security Group công khai chỉ cho phép IP của bạn. Bước 26 hướng dẫn HTTPS với tên miền.'
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Lựa chọn giảm chi phí khi tự học ngắn hạn',
          text: 'Bài lab dùng chung `bdu-nat-a` để giảm phí theo giờ. Lưu lượng từ AZ B qua NAT ở AZ A có thể phát sinh phí liên AZ. Nếu AZ A gặp sự cố, FE và BE ở AZ B cũng mất đường ra Internet. Vẫn giữ `bdu-public-b` cho ALB công khai. Có thể chọn RDS Single-AZ nếu chỉ học ngắn hạn.'
        }
      ],
      explain: [
        'Bấm trực tiếp vào tên, địa chỉ IP hoặc CIDR được tô nền để sao chép. Với khối lệnh, dùng nút Sao chép để lấy toàn bộ nội dung.'
      ],
      expect: [
        'Đã đăng nhập AWS Console tại Region {{AWS_REGION}} ({{AWS_REGION_NAME}}) và kiểm tra đủ quota vCPU (tối thiểu 16 vCPU nếu thử scale-out lên 4 máy mỗi tầng).'
      ],
      errors: []
    },
    {
      id: 'buoc-2',
      title: 'Tạo VPC và 8 Subnet',
      where: 'browser',
      whereLabel: 'AWS Console · VPC',
      goal: 'Tạo VPC `bdu-vpc` (`{{VPC_CIDR}}`), bật DNS resolution/hostnames và chia 8 subnet cho 4 tầng trên 2 AZ.',
      blocks: [
        {
          type: 'note',
          rich: true,
          title: '2.1 Tạo VPC `bdu-vpc`',
          text: 'Vào **VPC → Your VPCs → Create VPC** và điền thông số theo bảng dưới (bấm vào từng giá trị để sao chép):'
        },
        {
          type: 'table',
          title: 'Thông số tạo VPC',
          headers: ['Trường', 'Giá trị'],
          rows: [
            ['Resources to create', '`VPC only`'],
            ['Name tag', '`bdu-vpc`'],
            ['IPv4 CIDR', '`{{VPC_CIDR}}`']
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Bật DNS và gắn Tag quản lý',
          text: 'Tạo xong, chọn `bdu-vpc` → **Actions → Edit VPC settings**: bật **DNS resolution** và **DNS hostnames**. Dùng tag `Project=bdu-three-tier-alb` (Key `Project`, Value `bdu-three-tier-alb`) cho các tài nguyên để dễ quản lý và dọn dẹp.'
        },
        {
          type: 'table',
          title: '2.2 Tạo đủ 8 Subnet trong bdu-vpc (VPC → Subnets → Create subnet)',
          headers: ['Tên subnet', 'AZ', 'IPv4 CIDR', 'Vai trò'],
          rows: [
            ['`bdu-public-a`', '`{{AZ_A}}`', '`{{SUBNET_PUBLIC_A}}`', 'Public ALB (`bdu-alb-fe`) + NAT Gateway (`bdu-nat-a`)'],
            ['`bdu-public-b`', '`{{AZ_B}}`', '`{{SUBNET_PUBLIC_B}}`', 'Public ALB (`bdu-alb-fe`)'],
            ['`bdu-fe-a`', '`{{AZ_A}}`', '`{{SUBNET_FE_A}}`', 'Private EC2 FE AZ A'],
            ['`bdu-fe-b`', '`{{AZ_B}}`', '`{{SUBNET_FE_B}}`', 'Private EC2 FE AZ B'],
            ['`bdu-be-a`', '`{{AZ_A}}`', '`{{SUBNET_BE_A}}`', 'Private EC2 BE + Internal ALB (`bdu-alb-be`) AZ A'],
            ['`bdu-be-b`', '`{{AZ_B}}`', '`{{SUBNET_BE_B}}`', 'Private EC2 BE + Internal ALB (`bdu-alb-be`) AZ B'],
            ['`bdu-db-a`', '`{{AZ_A}}`', '`{{SUBNET_DB_A}}`', 'Private cô lập cho RDS AZ A'],
            ['`bdu-db-b`', '`{{AZ_B}}`', '`{{SUBNET_DB_B}}`', 'Private cô lập cho RDS AZ B']
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Tắt tự động cấp Public IPv4 cho các subnet riêng tư',
          text: 'Trong **Actions → Edit subnet settings**, bảo đảm **Enable auto-assign public IPv4 address** tắt cho cả sáu subnet `fe`/`be`/`db` (có thể tắt ở cả hai subnet `public` vì ALB và NAT tự quản lý địa chỉ public). Giữ Network ACL mặc định của VPC.'
        }
      ],
      explain: [
        'Tách 4 tầng subnet theo 2 AZ giúp ALB và RDS đạt High Availability (HA) và cô lập hoàn toàn tầng Backend/Database khỏi Internet trực tiếp.'
      ],
      expect: [
        'Điểm kiểm tra: Tám subnet đều thuộc bdu-vpc, không trùng CIDR, mỗi tầng có đúng 1 subnet ở {{AZ_A}} và 1 subnet ở {{AZ_B}}.'
      ],
      errors: []
    },
    {
      id: 'buoc-3',
      title: 'Internet Gateway, NAT Gateway & Route Table',
      where: 'browser',
      whereLabel: 'AWS Console · VPC',
      goal: 'Tạo `bdu-igw`, 1 NAT Gateway zonal (`bdu-nat-a`) và phân luồng route cho public, private FE/BE và DB.',
      blocks: [
        {
          type: 'note',
          rich: true,
          title: '3.1 Tạo và gắn Internet Gateway',
          text: '**VPC → Internet gateways → Create internet gateway** → tên `bdu-igw` → **Create** → **Actions → Attach to VPC** → chọn `bdu-vpc`.'
        },
        {
          type: 'table',
          title: '3.2 Route table công khai (VPC → Route tables → Create route table)',
          headers: ['Route table', 'VPC', 'Routes → Edit routes → Add route', 'Subnet associations'],
          rows: [
            ['`bdu-rt-public`', '`bdu-vpc`', '`0.0.0.0/0` → Internet Gateway `bdu-igw`', '`bdu-public-a`, `bdu-public-b`']
          ]
        },
        {
          type: 'table',
          title: '3.3 Tạo 1 NAT Gateway (VPC → NAT gateways → Create NAT gateway → Zonal)',
          headers: ['Tên', 'Subnet', 'Connectivity type', 'Elastic IP'],
          rows: [
            ['`bdu-nat-a`', '`bdu-public-a`', 'Public', 'Allocate Elastic IP']
          ],
          caption: 'Chờ `bdu-nat-a` chuyển sang **Available**. Ghi lại Elastic IP allocation ID để giải phóng ở bước 27.'
        },
        {
          type: 'table',
          title: '3.4 Tạo 3 Route table riêng tư trong bdu-vpc (giữ route local mặc định)',
          headers: ['Route table', 'Route bổ sung', 'Subnet associations'],
          rows: [
            ['`bdu-rt-private-a`', '`0.0.0.0/0` → `bdu-nat-a`', '`bdu-fe-a`, `bdu-be-a`'],
            ['`bdu-rt-private-b`', '`0.0.0.0/0` → `bdu-nat-a`', '`bdu-fe-b`, `bdu-be-b`'],
            ['`bdu-rt-db`', 'Không thêm default route; chỉ `local`', '`bdu-db-a`, `bdu-db-b`']
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Vì sao máy Private vẫn vào được SSM và cài được Docker?',
          text: 'Nhờ `bdu-rt-private-a` trỏ về `bdu-nat-a`, cả hai máy mẫu `bdu-fe-ec2` (`bdu-fe-a`) và `bdu-be-ec2` (`bdu-be-a`) đều có đường đi ra Internet (outbound) để SSM Agent đăng ký với AWS Systems Manager, kéo mã nguồn từ S3 (`{{SRC_S3_BUCKET}}`), chạy `apt`, cài Docker và tải Docker image mà không cần Public IP (theo chuẩn [AWS VPC NAT Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-example-private-subnets-nat.html)).'
        }
      ],
      explain: [
        'Cả hai bảng định tuyến FE/BE đều chuyển lưu lượng Internet tới bdu-nat-a. Giữ hai bảng riêng để sau này có thể đổi tuyến của AZ B mà không ảnh hưởng AZ A.'
      ],
      expect: [
        'Điểm kiểm tra: Mỗi subnet có explicit association đúng bảng. bdu-public-a/b có default route đi bdu-igw; bdu-fe-* và bdu-be-* đều có default route đi bdu-nat-a; bdu-db-* chỉ có route local.'
      ],
      errors: []
    },
    {
      id: 'buoc-4',
      title: 'Tạo 5 Security Group',
      where: 'browser',
      whereLabel: 'AWS Console · Security Groups',
      goal: 'Thiết lập tường lửa theo chuỗi tham chiếu từng tầng (Public ALB → FE → Internal ALB → BE :8000 → DB :3306), không mở cổng SSH 22.',
      blocks: [
        {
          type: 'note',
          rich: true,
          title: '4.1 Tạo 5 Security Group chính thức trong bdu-vpc',
          text: 'Vào **VPC hoặc EC2 → Security Groups → Create security group**. Tạo trước cả năm SG trong `bdu-vpc`, sau đó chỉnh Inbound rule để tham chiếu SG của tầng đứng trước làm Source:'
        },
        {
          type: 'table',
          title: '5 Security Group chính thức',
          headers: ['Security Group', 'Inbound Type / Port', 'Source'],
          rows: [
            ['`bdu-sg-public-alb`', 'HTTP, TCP `80`', 'My IP — IP công khai của bạn/32'],
            ['`bdu-sg-fe`', '**Custom TCP, `{{FE_PORT}}`**', '`bdu-sg-public-alb`'],
            ['`bdu-sg-internal-alb`', 'HTTP, TCP `80`', '`bdu-sg-fe`'],
            ['`bdu-sg-be`', '**Custom TCP, `{{BE_PORT}}`**', '`bdu-sg-internal-alb`'],
            ['`bdu-sg-db`', 'MySQL/Aurora, TCP `3306`', '`bdu-sg-be`']
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Lưu ý cổng FE (`{{FE_PORT}}`) và cổng BE (`{{BE_PORT}}`)',
          text: 'Hai ALB (`bdu-alb-fe` và `bdu-alb-be`) vẫn giữ Listener **HTTP `80`** rồi forward sang Target Group theo đúng cổng ứng dụng: `bdu-sg-fe` mở **TCP `{{FE_PORT}}`** từ `bdu-sg-public-alb`, `bdu-sg-be` mở **TCP `{{BE_PORT}}`** từ `bdu-sg-internal-alb`. Nếu cổng chưa khớp đề của bạn, quay lại **Mục 0 ở Bước 1** để nhập đúng `FE_PORT` và `BE_PORT`.'
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Thuần SSM — Không mở cổng SSH 22 và giữ Outbound mặc định',
          text: 'Toàn bộ EC2 trong bài (kể cả 2 máy mẫu) được quản trị qua **AWS Systems Manager Session Manager**, hoạt động bằng kết nối HTTPS đi ra ngoài (outbound) tới endpoint của AWS nên **không cần mở bất kỳ rule Inbound SSH cổng `22` nào**. Giữ Outbound mặc định (`Allow all IPv4`) trên tất cả SG để EC2 chạy Session Manager, tải mã nguồn, cài Docker và kết nối S3/RDS.'
        }
      ],
      explain: [
        'Tham chiếu Source bằng Security Group ID giúp dù Auto Scaling tạo thêm hay thay thế EC2 với IP mới thì quyền kết nối giữa các tầng vẫn tự động khớp mà không cần sửa rule.'
      ],
      expect: [
        'Có đủ 5 Security Group chính thức trong bdu-vpc theo đúng chuỗi tham chiếu, không mở cổng SSH 22; bdu-sg-be mở Custom TCP 8000 từ bdu-sg-internal-alb.'
      ],
      errors: []
    },
    {
      id: 'buoc-5',
      title: 'Tạo RDS MySQL riêng tư (bdu-db)',
      where: 'browser',
      whereLabel: 'AWS Console · RDS',
      goal: 'Khởi tạo DB subnet group `bdu-db-subgr`, RDS MySQL 8.4 riêng tư `bdu-db` và ghi lại thông số kết nối.',
      blocks: [
        {
          type: 'list',
          title: '5.1 Tạo DB subnet group (RDS → Subnet groups → Create DB subnet group)',
          items: [
            'Name: `bdu-db-subgr`',
            'Description: `Private database subnets for BDU three-tier`',
            'VPC: `bdu-vpc`',
            'Chọn 2 AZ đã dùng (`{{AZ_A}}`, `{{AZ_B}}`) và đúng 2 subnet `bdu-db-a`, `bdu-db-b` → bấm **Create**.'
          ]
        },
        {
          type: 'table',
          title: '5.2 Tạo RDS MySQL (RDS → Databases → Create database → Full configuration / Standard create → MySQL)',
          headers: ['Nhóm / Trường', 'Giá trị cho bài lab'],
          rows: [
            ['Engine', 'MySQL'],
            ['Engine version', 'MySQL `8.4`, chọn minor version còn hỗ trợ trên Console'],
            ['Template', 'Dev/Test, rồi chỉnh các trường bên dưới'],
            ['Availability & durability', 'Multi-AZ DB instance deployment (hoặc Single-AZ để giảm chi phí học)'],
            ['DB instance identifier', '`bdu-db`'],
            ['Master username', '`admin` (ghi lại để điền vào `.env`)'],
            ['Credentials management', '**Self managed** (tự đặt mật khẩu dễ điền vào `/home/ubuntu/backend/.env`) hoặc **Managed in AWS Secrets Manager**'],
            ['DB instance class', '`db.t3.micro` hoặc `db.t4g.micro`'],
            ['Storage', 'General Purpose SSD `gp3`, `20` GiB'],
            ['Storage autoscaling', 'Tắt cho bài lab'],
            ['Compute resource', "Don't connect to an EC2 compute resource"],
            ['VPC', '`bdu-vpc`'],
            ['DB subnet group', '`bdu-db-subgr`'],
            ['Public access', '**No**'],
            ['Existing VPC Security Group', 'Chỉ `bdu-sg-db`'],
            ['Database port', '`3306`'],
            ['Database authentication', 'Password authentication'],
            ['Initial database name (trong Additional configuration)', '`{{DB_NAME}}`'],
            ['Storage encryption', 'Bật (khóa AWS-managed mặc định)'],
            ['Backup retention', '`1 day` cho bài lab'],
            ['Deletion protection', 'Tắt cho database demo để dọn dễ']
          ],
          caption: 'Bấm **Create database** và chờ trạng thái chuyển sang **Available**.'
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Chọn MySQL 8.4 để tránh phí Extended Support',
          text: 'MySQL 8.0 đã hết hỗ trợ tiêu chuẩn của RDS từ 31/07/2026 và có thể phát sinh phí Extended Support; xem [lịch hỗ trợ RDS MySQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/MySQL.Concepts.VersionMgmt.html).'
        },
        {
          type: 'list',
          ordered: true,
          title: '5.3 Ghi lại thông tin kết nối DB khi bdu-db đã Available',
          items: [
            '**Connectivity & security → Connect using → Endpoints**: chép hostname làm `DB_HOST` (không kèm `http://` hay `:3306`). Nếu giao diện đã hiện sẵn Endpoint thì chép trực tiếp.',
            {
              text: '**Username & Password**:',
              subitems: [
                'Nếu chọn **Self managed**: dùng đúng username và mật khẩu bạn đã đặt.',
                'Nếu chọn **Managed in AWS Secrets Manager**: trong **Connectivity & security**, chọn **View in Secrets Manager** cạnh Master credentials ARN (hoặc mở Secrets Manager tại {{AWS_REGION_NAME}} và chọn secret `rds!db-...`) → bấm **Retrieve secret value** để xem `username` và `password` điền vào `/home/ubuntu/backend/.env`.'
              ]
            },
            '**Database name**: `{{DB_NAME}}` (nếu lỡ quên tạo ở Additional configuration, mã nguồn `backend/main.py` cũng có sẵn hàm `ensure_database()` tự chạy `CREATE DATABASE IF NOT EXISTS`).'
          ]
        },
        {
          type: 'quick-vars',
          title: 'Điền nhanh thông số RDS của bạn (tùy chọn)',
          hint: 'Điền Endpoint, tên database (DB_NAME) và Username vào đây để file /home/ubuntu/backend/.env ở bước 9 tự điền sẵn (mật khẩu RDS không nhập trên web để đảm bảo an toàn).',
          fields: [
            {
              key: 'RDS_HOST',
              label: 'RDS Endpoint (DB_HOST)',
              placeholder: 'bdu-db.xxxxxx.{{AWS_REGION}}.rds.amazonaws.com',
              hint: 'Chỉ lấy hostname, không kèm http:// hay :3306.'
            },
            DB_NAME_FIELD,
            {
              key: 'DB_USER',
              label: 'Master username (DB_USER)',
              placeholder: 'admin'
            }
          ]
        }
      ],
      explain: [
        'Database đặt trong bdu-db-a/b và Public access = No nên chỉ nhận kết nối nội bộ từ Security Group bdu-sg-be qua cổng 3306.'
      ],
      expect: [
        'RDS bdu-db đạt trạng thái Available, có Endpoint và tài khoản quản trị (admin / {{DB_NAME}}).'
      ],
      errors: []
    },
    {
      id: 'buoc-6',
      title: 'Tạo S3 mã nguồn, IAM Role cho EC2 & S3 ảnh tùy chọn',
      where: 'browser',
      whereLabel: 'AWS Console · S3 & IAM',
      goal: 'Tạo S3 Bucket riêng chứa mã nguồn (`backend.zip`, `frontend.zip`), tạo `bdu-fe-role` và `bdu-be-role` có quyền SSM + đọc S3 mã nguồn (và cấp quyền S3 ảnh riêng nếu bật tính năng ảnh).',
      blocks: [
        {
          type: 'list',
          ordered: true,
          title: '6.1 Tạo S3 Bucket riêng chứa mã nguồn (tách biệt với S3 ảnh)',
          items: [
            'Vào **S3 → Create bucket** tại Region **{{AWS_REGION_NAME}} (`{{AWS_REGION}}`)**, đặt tên duy nhất toàn cầu (ví dụ `bdu-src-code-<so-ngau-nhien>`), giữ nguyên **Block all public access** bật → bấm **Create bucket**.',
            'Mở bucket vừa tạo → bấm **Upload** → kéo thả 2 file **`backend.zip`** và **`frontend.zip`** (từ bộ mã nguồn được giao trên máy cá nhân) lên thẳng thư mục gốc của bucket → bấm **Upload**.',
            'Điền đúng tên bucket vừa tạo vào ô **SRC_S3_BUCKET** bên dưới (hoặc ở Mục 0 Bước 1) để các lệnh `aws s3 cp` ở bước 9 tự điền sẵn.'
          ]
        },
        {
          type: 'quick-vars',
          title: 'Điền tên 2 S3 Bucket (mã nguồn riêng, ảnh riêng)',
          hint: 'SRC_S3_BUCKET chứa backend.zip & frontend.zip (bắt buộc). S3_BUCKET là bucket riêng cho ảnh minh chứng (bỏ trống nếu không dùng tính năng ảnh).',
          fields: [
            {
              key: 'SRC_S3_BUCKET',
              label: 'Tên S3 Bucket chứa mã nguồn (SRC_S3_BUCKET)',
              placeholder: 'bdu-src-code-123456'
            },
            {
              key: 'S3_BUCKET',
              label: 'Tên S3 Bucket chứa ảnh minh chứng (S3_BUCKET — tùy chọn)',
              placeholder: 'bdu-todo-images-123456'
            },
            IMAGE_PREFIX_FIELD
          ]
        },
        {
          type: 'list',
          ordered: true,
          title: '6.2 Tạo FE role (bdu-fe-role) — quyền SSM + đọc frontend.zip từ S3 mã nguồn',
          items: [
            'Vào **IAM → Roles → Create role → AWS service**, chọn **EC2** làm use case rồi bấm **Next**.',
            'Ở **Add permissions**, tìm và tích chọn cả `AmazonSSMManagedInstanceCore` và `AmazonS3ReadOnlyAccess`. Bấm **Next**, đặt tên `bdu-fe-role` rồi bấm **Create role**.'
          ]
        },
        {
          type: 'list',
          title: '6.3 Tạo BE role (bdu-be-role) — quyền SSM + đọc backend.zip (+ S3 ảnh riêng tùy chọn)',
          intro: 'Lặp lại bước 6.2 với tên `bdu-be-role`. Kiểm tra tab **Permissions** của cả hai role đều có `AmazonSSMManagedInstanceCore` để kết nối Session Manager và `AmazonS3ReadOnlyAccess` để tải mã nguồn.',
          items: [
            '**Nếu KHÔNG dùng tính năng ảnh S3**: dừng tại đây là đủ (giữ trống `S3_BUCKET=` ở bước 9).',
            {
              text: '**Nếu CÓ dùng S3 lưu ảnh minh chứng (bucket riêng, KHÔNG dùng chung bucket mã nguồn)**:',
              subitems: [
                'Tạo một **S3 bucket riêng thứ 2** ở Region **{{AWS_REGION_NAME}} (`{{AWS_REGION}}`)**, ví dụ `bdu-todo-images-<so-ngau-nhien>` (giữ nguyên **Block all public access** bật — backend tự tạo Presigned URL an toàn để trình duyệt xem ảnh).',
                '`AmazonS3ReadOnlyAccess` không cho phép tải ảnh lên hoặc xóa ảnh. Mở role `bdu-be-role` → **Permissions → Add permissions → Create inline policy → JSON**, dán policy `bdu-be-s3-images` bên dưới rồi lưu lại.'
              ]
            }
          ]
        },
        {
          type: 'code',
          lang: 'json',
          errorVar: 'BUCKET_ERROR',
          label: 'IAM Inline Policy tùy chọn cho bdu-be-role (S3 ảnh riêng) · bdu-be-s3-images',
          copyLabel: 'Sao chép JSON S3 Ảnh',
          text:
            '{\n' +
            '  "Version": "2012-10-17",\n' +
            '  "Statement": [\n' +
            '    {\n' +
            '      "Sid": "ListDedicatedImageBucket",\n' +
            '      "Effect": "Allow",\n' +
            '      "Action": "s3:ListBucket",\n' +
            '      "Resource": "arn:aws:s3:::{{S3_BUCKET}}"\n' +
            '    },\n' +
            '    {\n' +
            '      "Sid": "ReadWriteDeleteImages",\n' +
            '      "Effect": "Allow",\n' +
            '      "Action": [\n' +
            '        "s3:GetObject",\n' +
            '        "s3:PutObject",\n' +
            '        "s3:DeleteObject"\n' +
            '      ],\n' +
            '      "Resource": "arn:aws:s3:::{{S3_BUCKET}}/{{S3_PREFIX}}*"\n' +
            '    }\n' +
            '  ]\n' +
            '}'
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Phạm vi đọc S3 trong bài lab',
          text:
            '• **Mã nguồn (`{{SRC_S3_BUCKET}}`)**: `AmazonS3ReadOnlyAccess` cho phép cả hai role đọc cả hai file ZIP và các bucket khác trong tài khoản, kể cả bucket ảnh, nếu không có chính sách khác chặn. Chỉ dùng cách này trong tài khoản lab riêng. Với tài khoản dùng chung, giới hạn `s3:GetObject` cho FE ở `frontend.zip` và BE ở `backend.zip`. Sau bước 10, nếu không cần tải lại mã nguồn, gỡ `AmazonS3ReadOnlyAccess` khỏi cả hai role.\n' +
            '• **S3 ảnh (`{{S3_BUCKET}}`)** chứa dữ liệu ảnh minh chứng của người dùng (đọc/ghi/xóa trong `{{S3_PREFIX}}` và `s3:ListBucket` để backend seed `HeadObject` không gặp 403). Tách 2 bucket giúp tránh lẫn dữ liệu ứng dụng với mã nguồn triển khai.'
        }
      ],
      explain: [
        'Tạo sẵn S3 mã nguồn và 2 IAM Role trước bước dựng EC2 giúp bạn gắn sẵn bdu-fe-role và bdu-be-role ngay lúc tạo hai máy mẫu ở bước 8, vào terminal qua SSM Session Manager và kéo code trực tiếp từ S3 mà không cần Key Pair hay SSH.'
      ],
      expect: [
        'Có S3 bucket mã nguồn chứa backend.zip và frontend.zip; có đủ 2 IAM role bdu-fe-role và bdu-be-role đã gắn AmazonSSMManagedInstanceCore và AmazonS3ReadOnlyAccess (thêm S3 ảnh riêng nếu dùng).'
      ],
      errors: []
    },
    {
      id: 'buoc-7',
      title: 'Tạo Target Group và 2 ALB',
      where: 'browser',
      whereLabel: 'AWS Console · Load Balancing',
      goal: 'Tạo Target Group `bdu-tg-be` (:8000), `bdu-tg-fe` (:80), Internal ALB `bdu-alb-be` và Internet-facing ALB `bdu-alb-fe` trước khi dựng EC2 để có sẵn DNS nội bộ.',
      blocks: [
        {
          type: 'note',
          rich: true,
          title: '7.1 Tạo 2 Target Group (EC2 → Target Groups → Create target group)',
          text: 'Tạo từng nhóm theo bảng (Target type `Instances`, VPC `bdu-vpc`; ở bước Register targets chưa chọn máy nào, bấm **Next**, kiểm tra **Review and create** rồi **Create target group**; chỉ thay các trường trong bảng, còn lại giữ mặc định):'
        },
        {
          type: 'table',
          title: 'Cấu hình Target Group BE và FE',
          headers: ['Trường', 'BE (Backend)', 'FE (Frontend)'],
          rows: [
            ['Name', '`bdu-tg-be`', '`bdu-tg-fe`'],
            ['Port', '**`{{BE_PORT}}`**', '**`{{FE_PORT}}`**'],
            ['Health check path', '**`/api/health`**', '**`/`**'],
            ['Interval', '`15` giây', '`15` giây'],
            ['Healthy threshold', '`2`', '`2`']
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Chú ý quan trọng về Port và Health check path',
          text:
            '• Backend (`backend/main.py`) chạy cổng `{{BE_PORT}}` và health check path là `/api/health` (không truy vấn DB/S3 sau khi ứng dụng khởi động). Khi khởi động, backend vẫn cần kết nối DB thành công trước khi phục vụ health check.\n' +
            '• Frontend (`/home/ubuntu/frontend/nginx.conf`) chạy cổng `{{FE_PORT}}` và không có route `/health`, nên health check path của `bdu-tg-fe` là `/`.'
        },
        {
          type: 'table',
          title: '7.2 Tạo 2 ALB (EC2 → Load Balancers → Create load balancer → Application Load Balancer)',
          headers: ['Trường', 'ALB nội bộ (BE)', 'ALB công khai (FE)'],
          rows: [
            ['Name', '`bdu-alb-be`', '`bdu-alb-fe`'],
            ['Scheme', '**`Internal`**', '**`Internet-facing`**'],
            ['VPC', '`bdu-vpc`', '`bdu-vpc`'],
            ['Network mapping', '**`bdu-be-a`, `bdu-be-b`**', '**`bdu-public-a`, `bdu-public-b`**'],
            ['Security groups', 'Chỉ `bdu-sg-internal-alb`', 'Chỉ `bdu-sg-public-alb`'],
            ['Listener', 'HTTP `80`', 'HTTP `80`'],
            ['Default action', 'Forward `bdu-tg-be`', 'Forward `bdu-tg-fe`']
          ],
          caption: 'Chờ cả hai ALB chuyển sang trạng thái **Active**, sau đó ghi lại **DNS name** của từng ALB.'
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Tránh Console tự chọn nhầm Subnet hoặc Security Group default',
          text: 'Console có thể tự chọn subnet đầu tiên của mỗi AZ: kiểm tra và chọn đúng từng subnet trong bảng, kể cả với ALB nội bộ. Bỏ `default` Security Group nếu Console tự chọn. Với ALB công khai, kiểm tra từng subnet có route ra IGW và không còn cảnh báo về khả năng truy cập; nếu có cảnh báo, đọc chi tiết về subnet, route table và network ACL.'
        },
        {
          type: 'quick-vars',
          title: 'Ghi lại DNS của cả hai ALB',
          hint: 'Dán DNS name của bdu-alb-be (internal-bdu-alb-be-...elb.amazonaws.com) và bdu-alb-fe để tự điền vào cấu hình FE (bước 9) và URL kiểm thử (bước 14).',
          fields: [
            {
              key: 'ALB_BE_DNS',
              label: 'DNS của ALB nội bộ (bdu-alb-be)',
              placeholder: 'internal-bdu-alb-be-123456.{{AWS_REGION}}.elb.amazonaws.com'
            },
            {
              key: 'ALB_FE_DNS',
              label: 'DNS của ALB công khai (bdu-alb-fe)',
              placeholder: 'bdu-alb-fe-123456.{{AWS_REGION}}.elb.amazonaws.com'
            }
          ]
        }
      ],
      explain: [
        'Tạo sẵn hai Target Group và hai ALB trước bước EC2 giúp bạn có ngay DNS nội bộ bdu-alb-be để cấu hình cho tầng Frontend, và sau này Auto Scaling Group chỉ cần gắn thẳng vào hai Target Group này.'
      ],
      expect: [
        'Cả bdu-alb-be và bdu-alb-fe ở trạng thái Active và đã ghi lại DNS name của cả hai.'
      ],
      errors: []
    },
    {
      id: 'buoc-8',
      title: 'Tạo 2 EC2 mẫu thuần SSM (bdu-fe-ec2, bdu-be-ec2)',
      where: 'browser',
      whereLabel: 'AWS Console · EC2',
      goal: 'Khởi chạy `bdu-be-ec2` trong `bdu-be-a` và `bdu-fe-ec2` trong `bdu-fe-a`, không dùng Key Pair, không cấp Public IP và gắn sẵn IAM Role cho SSM Session Manager.',
      blocks: [
        {
          type: 'list',
          ordered: true,
          title: 'Luồng từ hai EC2 mẫu thuần SSM đến hai Auto Scaling Group',
          items: [
            'Bước 8 (bước này): dựng `bdu-be-ec2` ở private subnet `bdu-be-a` (gắn `bdu-be-role`) và `bdu-fe-ec2` ở private subnet `bdu-fe-a` (gắn `bdu-fe-role`) — **không tạo Key Pair, không cấp Public IP**, cả hai đi Internet qua `bdu-nat-a`.',
            'Bước 9: mở **SSM Session Manager** ngay trên trình duyệt cho từng máy để kéo `backend.zip`/`frontend.zip` từ S3 mã nguồn (`{{SRC_S3_BUCKET}}`), cài Docker và kiểm tra ứng dụng cục bộ.',
            'Bước 10: tạo cả hai AMI `bdu-ami-be` và `bdu-ami-fe`. Giữ lại cả hai máy mẫu cho tới khi kiểm tra ảnh đã **Available** ở bước 11.',
            'Bước 11–12: dọn 2 máy mẫu, tạo 2 Launch Template (`bdu-lt-be`, `bdu-lt-fe`) rồi tạo 2 Auto Scaling Group (`bdu-asg-be`, `bdu-asg-fe`).'
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Chọn phiên bản Ubuntu cho cả BE và FE',
          text: 'Trong **Quick Start → Ubuntu**, mở danh sách AMI và chọn **Ubuntu Server 24.04 LTS (x86_64)** cho cả hai máy để làm theo bài. Nếu Console chọn sẵn **26.04 LTS**, kiểm tra lại phiên bản trước khi bấm **Launch instance**.\n\nNếu đã tạo máy 26.04, chạy `cat /etc/os-release` trong Session Manager để xem phiên bản. Trên máy nhỏ, `/tmp` có thể là `tmpfs` và hết chỗ khi giải nén AWS CLI dù EBS còn trống. Hãy thử khối cài công cụ ở bước 9 trước khi tạo máy mới. Lệnh đã chuyển sang giải nén trong `/home/ubuntu`.'
        },
        {
          type: 'table',
          title: '8.1 Tạo máy Ubuntu BE mẫu (bdu-be-ec2) trong Private Subnet bdu-be-a',
          headers: ['Trường', 'Giá trị'],
          rows: [
            ['Name', '`bdu-be-ec2`'],
            ['AMI', '**Ubuntu Server 24.04 LTS** (khuyến nghị) · HVM, SSD, 64-bit x86'],
            ['Instance type', '`t3.micro`'],
            ['Key pair (login)', '**`Proceed without a key pair (Not recommended)`** (quản trị thuần bằng SSM)'],
            ['VPC', '`bdu-vpc`'],
            ['Subnet', '`bdu-be-a` (Private subnet — đi Internet qua `bdu-nat-a`)'],
            ['Auto-assign public IP', '**Disable**'],
            ['Security group', 'Existing → `bdu-sg-be`'],
            ['Storage (Root EBS)', '`15` GiB `gp3`'],
            ['Advanced details → IAM instance profile', '**`bdu-be-role`** (đã tạo ở bước 6)'],
            ['Metadata version', 'V2 only (IMDSv2 required); nếu dùng S3 đặt Metadata response hop limit = `2`']
          ],
          caption: 'Kiểm tra kỹ Subnet, IAM instance profile và Security Group rồi bấm **Launch instance**.'
        },
        {
          type: 'table',
          title: '8.2 Tạo máy Ubuntu FE mẫu (bdu-fe-ec2) trong Private Subnet bdu-fe-a',
          headers: ['Trường', 'Giá trị'],
          rows: [
            ['Name', '`bdu-fe-ec2`'],
            ['AMI', '**Ubuntu Server 24.04 LTS** (khuyến nghị) · HVM, SSD, 64-bit x86'],
            ['Instance type', '`t3.micro`'],
            ['Key pair (login)', '**`Proceed without a key pair (Not recommended)`** (quản trị thuần bằng SSM)'],
            ['VPC', '`bdu-vpc`'],
            ['Subnet', '`bdu-fe-a` (Private subnet — đi Internet qua `bdu-nat-a`)'],
            ['Auto-assign public IP', '**Disable**'],
            ['Security group', 'Existing → `bdu-sg-fe`'],
            ['Storage (Root EBS)', '`15` GiB `gp3`'],
            ['Advanced details → IAM instance profile', '**`bdu-fe-role`** (đã tạo ở bước 6)'],
            ['Metadata version', 'V2 only (IMDSv2 required)']
          ],
          caption: 'Bấm **Launch instance**. Cả hai máy mẫu đều nằm hoàn toàn trong Private Subnet và không cần Public IP.'
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Chờ SSM Agent đăng ký (khoảng 1–2 phút sau khi Running)',
          text: 'Ubuntu 24.04 AMI trên AWS có sẵn `amazon-ssm-agent`. Sau khi `bdu-be-ec2` và `bdu-fe-ec2` chuyển sang **Running**, chờ khoảng 1–2 phút rồi chọn từng máy → bấm **Connect → Session Manager** (nút **Connect** màu cam sáng lên là sẵn sàng sang bước 9). Nếu nút còn mờ, kiểm tra lại `bdu-be-role`/`bdu-fe-role` đã gắn chưa và `bdu-rt-private-a` có route `0.0.0.0/0 → bdu-nat-a` chưa.'
        }
      ],
      explain: [
        'Cả bdu-be-ec2 và bdu-fe-ec2 đều đặt trong Private Subnet ngay từ đầu, gắn sẵn IAM role có quyền SSM và đi Internet qua bdu-nat-a nên không cần Key Pair, không cần mở cổng SSH 22 và không cần máy trung gian.'
      ],
      expect: [
        'Cả bdu-be-ec2 (Private IP {{BE_SUBNET_A_SAMPLE}}, gắn bdu-be-role) và bdu-fe-ec2 (Private IP {{FE_SUBNET_A_SAMPLE}}, gắn bdu-fe-role) đều đang Running và mở được nút Connect trong tab Session Manager.'
      ],
      errors: []
    },
    {
      id: 'buoc-9',
      title: 'Cài đặt Backend & Frontend qua SSM Session Manager',
      where: 'browser',
      whereLabel: 'AWS Console · SSM Session Manager',
      goal: 'Mở SSM Session Manager trực tiếp trên trình duyệt cho `bdu-be-ec2` và `bdu-fe-ec2`, kéo `backend.zip`/`frontend.zip` từ S3 mã nguồn (`{{SRC_S3_BUCKET}}`), cài Docker và kiểm tra ứng dụng trước khi tạo AMI.',
      blocks: [
        {
          type: 'quick-vars',
          title: 'Thông số cài nhanh Backend và Frontend',
          hint: 'Có thể chọn nhanh src1–src13 để tự điền cổng FE/BE hoặc sửa tay bên dưới. Backend dùng {{DB_NAME}}, cổng MySQL 3306 và Region {{AWS_REGION}}. Điền bucket ảnh để bật S3 ngay hoặc để trống để tắt. Chỉ nhập mật khẩu RDS trong terminal. DNS ALB nội bộ dùng cho FE.',
          presets: INF1003_SOURCE_PRESETS,
          fields: [
            {
              key: 'SRC_S3_BUCKET',
              label: 'Tên S3 Bucket chứa mã nguồn (SRC_S3_BUCKET)',
              placeholder: 'bdu-src-code-123456'
            },
            {
              key: 'S3_BUCKET',
              label: 'Tên S3 Bucket chứa ảnh minh chứng (S3_BUCKET — tùy chọn)',
              placeholder: 'bdu-todo-images-123456',
              hint: 'Nếu dùng S3, kiểm tra quyền ghi ở bước 6 và hop limit 2 ở bước 8.'
            },
            IMAGE_PREFIX_FIELD,
            {
              key: 'FE_PORT',
              label: 'Cổng Frontend (FE_PORT)',
              placeholder: '80 (hoặc vd 4620)'
            },
            {
              key: 'BE_PORT',
              label: 'Cổng Backend (BE_PORT)',
              placeholder: '8000 (hoặc vd 7620)'
            },
            {
              key: 'RDS_HOST',
              label: 'RDS Endpoint (DB_HOST)',
              placeholder: 'bdu-db.xxxxxx.{{AWS_REGION}}.rds.amazonaws.com'
            },
            DB_NAME_FIELD,
            {
              key: 'DB_USER',
              label: 'Master username (DB_USER)',
              placeholder: 'admin'
            },
            {
              key: 'ALB_BE_DNS',
              label: 'DNS của ALB nội bộ (bdu-alb-be)',
              placeholder: 'internal-bdu-alb-be-123456.{{AWS_REGION}}.elb.amazonaws.com'
            }
          ]
        },
        {
          type: 'list',
          ordered: true,
          title: '9.1 Mở SSM Session Manager trên trình duyệt',
          items: [
            'Vào **EC2 → Instances**, tick chọn **`bdu-be-ec2`** → bấm nút **Connect** ở thanh trên cùng.',
            'Chọn tab **Session Manager** (hoặc **In web browser → SSM Session Manager**) → bấm nút cam **Connect**.',
            'Nếu thấy `ssm-user`, chạy riêng `sudo -iu ubuntu` rồi đợi dấu nhắc `ubuntu`. Nếu đã là `ubuntu`, bỏ qua lệnh này.'
          ]
        },
        {
          type: 'note',
          rich: true,
          title: '9.2 Cài Docker, AWS CLI & Backend trên bdu-be-ec2 (qua NAT Gateway)',
          text: 'Chọn **một** trong hai cách. Cài nhanh sẽ tải lại `backend.zip`, giữ thư mục cũ trong `/home/ubuntu/backend.backup.XXXXXXXX` nếu có, tạo `.env`, build và kiểm tra API. Nhập mật khẩu RDS gốc khi terminal hỏi. Nếu đã có mã nguồn và muốn giữ nguyên, dùng cách thủ công bên dưới từ phần tạo `.env`. Mật khẩu nằm trong AMI và bản sao lưu, chỉ cấp quyền truy cập cho người được phép.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: '9.2A · Cài nhanh Backend trên bdu-be-ec2 (cổng {{BE_PORT}})',
          copyLabel: 'Sao chép lệnh cài nhanh Backend',
          errorVar: 'SETUP_ERROR',
          collapseCode: true,
          text: QUICK_BACKEND,
          caption: 'Dán cả khối trong phiên ubuntu. Khi /api/health và /api/todos trả 200, sang mục 9.3. Nếu dùng S3, kiểm tra thêm thao tác đính kèm ảnh ở bước 14.'
        },
        {
          type: 'troubleshoot',
          title: '9.2B · Cài Backend thủ công',
          blocks: [
            {
              type: 'note',
              text: 'Chạy lần lượt từng khối. Chờ dòng Cài đặt hoàn tất trước khi tải mã nguồn.'
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-be-ec2 · Cài công cụ · chờ dòng “Cài đặt hoàn tất”',
              text: INSTALL_EC2_TOOLS
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-be-ec2 · Kéo backend.zip từ S3 mã nguồn & đồng bộ cổng {{BE_PORT}}',
              text: DOWNLOAD_BACKEND,
              caption: 'Nếu `backend.zip` đã có sẵn cổng `{{BE_PORT}}` thì lệnh `sed` giữ nguyên; nếu khác cổng, lệnh tự sửa khớp `{{BE_PORT}}` và đảm bảo có `--timeout-keep-alive 65`.'
            },
            {
              type: 'note',
              rich: true,
              tone: 'warn',
              title: 'Lưu ý bảo mật DB_PASSWORD và file /home/ubuntu/backend/.env',
              text:
                'Backend ghép `DB_PASSWORD` trực tiếp vào URL MySQL. Với mật khẩu có ký tự đặc biệt, dùng bước mã hóa `python3` ngay dưới khi đã tạo `.env`; không đưa mật khẩu vào lịch sử lệnh. File `.env` và mật khẩu vẫn nằm trong AMI/snapshot BE, vì vậy chỉ cấp quyền truy cập cho người được phép. Nếu Secrets Manager tự xoay mật khẩu, `.env` không tự cập nhật: phải cập nhật cấu hình và tạo AMI mới.'
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-be-ec2 · Tạo và chỉnh sửa file /home/ubuntu/backend/.env',
              text:
                'nano /home/ubuntu/backend/.env'
            },
            {
              type: 'code',
              lang: 'dotenv',
              label: 'Nội dung /home/ubuntu/backend/.env · bật S3 ngay khi có bucket ảnh',
              copyLabel: 'Sao chép .env',
              errorVar: 'ENV_ERROR',
              text: BACKEND_ENV,
              caption: 'Thay `<MASTER_PASSWORD>` bằng mật khẩu RDS. Lưu và thoát `nano`: nhấn `Ctrl + O` → `Enter` để lưu, sau đó `Ctrl + X` để thoát.'
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-be-ec2 · Giới hạn quyền đọc file .env',
              text: 'chmod 600 /home/ubuntu/backend/.env'
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Chỉ chạy nếu mật khẩu RDS có ký tự đặc biệt (URL-encode an toàn)',
              text: 'python3 -c \'import getpass, pathlib, urllib.parse; p=getpass.getpass("Mật khẩu RDS: "); f=pathlib.Path("/home/ubuntu/backend/.env"); lines=f.read_text().splitlines(); f.write_text("\\n".join("DB_PASSWORD="+urllib.parse.quote(p, safe="") if x.startswith("DB_PASSWORD=") else x for x in lines)+"\\n"); f.chmod(0o600)\'',
              caption: 'Để `DB_PASSWORD` bất kỳ trong `.env` rồi chạy lệnh trên và nhập **mật khẩu gốc** khi được hỏi; lệnh sẽ ghi giá trị đã URL-encode vào `.env`.'
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-be-ec2 · Build image và chạy container Backend (cổng {{BE_PORT}})',
              text: buildContainer('backend', '{{BE_PORT}}')
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-be-ec2 · Kiểm tra cục bộ API và RDS (cổng {{BE_PORT}})',
              text: CHECK_BACKEND,
              caption: 'Kết quả đạt: `/api/health` trả `HTTP/1.1 200 OK` (`{"status":"ok"}`), `/api/todos` trả `HTTP/1.1 200 OK` cùng 10 bài lab mẫu, và `systemctl is-enabled docker` trả `enabled`. Đóng phiên SSM của `bdu-be-ec2` sau khi kiểm tra xong.'
            }
          ]
        },
        {
          type: 'note',
          rich: true,
          title: '9.3 Cài Docker, AWS CLI & Frontend trên bdu-fe-ec2 (qua SSM Session Manager)',
          text: 'Mở Session Manager cho `bdu-fe-ec2`. Nếu đang ở `ssm-user`, chạy riêng `sudo -iu ubuntu` và đợi dấu nhắc `ubuntu`. Chọn một cách bên dưới. Cài nhanh dùng bucket mã nguồn, cổng FE và DNS nội bộ của `bdu-alb-be` ở đầu bước 9. Nếu đã có thư mục `/home/ubuntu/frontend`, lệnh sẽ giữ bản cũ trong `/home/ubuntu/frontend.backup.XXXXXXXX` trước khi thay mã nguồn.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: '9.3A · Cài nhanh Frontend trên bdu-fe-ec2 (cổng {{FE_PORT}})',
          copyLabel: 'Sao chép lệnh cài nhanh Frontend',
          errorVar: 'FE_SETUP_ERROR',
          collapseCode: true,
          text: QUICK_FRONTEND,
          caption: 'Dán cả khối vào terminal của máy FE. Lệnh cài công cụ, tải frontend.zip, chỉnh cổng, tạo .env, build và chạy thử. Lệnh kiểm tra HTTP 200 và giữ container FE đang chạy để tạo AMI. Khi thấy “FE sẵn sàng tạo AMI”, sang bước 10.'
        },
        {
          type: 'troubleshoot',
          title: '9.3B · Cài Frontend thủ công',
          blocks: [
            {
              type: 'note',
              text: 'Nếu làm từng khối, chờ dòng Cài đặt hoàn tất trước khi tải mã nguồn. Sau khi build, chạy mục 9.4 để kiểm tra trang chủ và chế độ tự khởi động.'
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-fe-ec2 · Cài công cụ · chờ dòng “Cài đặt hoàn tất”',
              text: INSTALL_EC2_TOOLS
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-fe-ec2 · Kéo frontend.zip từ S3 mã nguồn & đồng bộ cổng {{FE_PORT}}',
              text: DOWNLOAD_FRONTEND,
              caption: 'Hai lệnh `sed` tự đồng bộ cổng Nginx trong `nginx.conf` và `EXPOSE` trong `Dockerfile` sang đúng `{{FE_PORT}}`.'
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-fe-ec2 · Tạo file /home/ubuntu/frontend/.env',
              text:
                'nano /home/ubuntu/frontend/.env'
            },
            {
              type: 'code',
              lang: 'dotenv',
              label: 'Nội dung cần điền trong /home/ubuntu/frontend/.env',
              copyLabel: 'Sao chép .env',
              text: FRONTEND_ENV,
              caption: 'Vì đã tạo `bdu-alb-be` ở bước 7 nên bạn điền luôn DNS nội bộ thật. Lưu bằng `Ctrl + O` → `Enter` → `Ctrl + X`.'
            },
            {
              type: 'code',
              lang: 'bash',
              label: 'Trên bdu-fe-ec2 · Build image và chạy thử container Frontend (cổng {{FE_PORT}}:{{FE_PORT}})',
              text: buildContainer('frontend', '{{FE_PORT}}'),
              caption: 'Lúc này `bdu-tg-be` chưa có target nên log có thể cảnh báo chưa gọi được `/api/todos` — hoàn toàn bình thường. Chỉ kiểm tra trang chủ ở lệnh dưới; kiểm tra API qua 2 ALB sẽ làm ở bước 14.'
            },
            {
              type: 'code',
              lang: 'bash',
              label: '9.4 Trên bdu-fe-ec2 · Kiểm tra trang chủ cục bộ (cổng {{FE_PORT}}) và chế độ tự khởi động',
              text: CHECK_FRONTEND,
              caption: 'Khi thấy “FE sẵn sàng tạo AMI”, giữ nguyên cả hai container đang chạy và sang bước 10.'
            }
          ]
        }
      ],
      explain: [
        'Cả hai máy mẫu đều cài đặt độc lập qua SSM Session Manager mà không cần chuyển file qua máy trung gian hay mở cổng SSH 22.'
      ],
      expect: [
        'BE trả 200 cho /api/health và /api/todos. Trang chủ FE trả 200 và cả hai container đang chạy với --restart unless-stopped.'
      ],
      errors: [
        {
          symptom: 'Cài AWS CLI báo write error (disk full?) khi giải nén vào /tmp.',
          cause: 'Thư mục /tmp có thể nằm trên tmpfs với dung lượng riêng. Ổ đĩa cũng có thể hết chỗ hoặc hết inode.',
          fix: 'Nếu thấy Continue?, nhập n để dừng. Kiểm tra df -h /tmp /home/ubuntu /usr/local và df -i /tmp /home/ubuntu /usr/local. Khi /home/ubuntu và /usr/local còn đủ chỗ, chạy lại khối cài công cụ đã cập nhật ở 9.2B hoặc 9.3B. Bộ cài mới giải nén trong /home/ubuntu và tự dọn khi thoát.'
        },
        {
          symptom: 'sudo: docker: command not found hoặc sh: docker: not found',
          cause: 'Docker chưa cài xong trên máy hiện tại. Mỗi EC2 cần cài riêng.',
          fix: 'Kiểm tra hostname và whoami. Nếu chưa ở user ubuntu, chạy riêng sudo -iu ubuntu. Nếu đã có Dockerfile và .env, dán lại cả khối build tương ứng. Khối này cài Docker nếu thiếu và kiểm tra Docker trước khi build. Nếu apt báo lỗi, dừng và xử lý lỗi đầu tiên.'
        },
        {
          symptom: 'bdu-be-ec2 hoặc bdu-fe-ec2 không chạy được apt update / curl hoặc lỗi 503 từ ec2.archive.ubuntu.com.',
          cause: 'Route table private chưa trỏ NAT Gateway, hoặc mirror Ubuntu theo Region EC2 gặp sự cố tạm thời.',
          fix: 'Kiểm tra bdu-be-a và bdu-fe-a đã gắn bdu-rt-private-a (0.0.0.0/0 → bdu-nat-a). Nếu lỗi 503 khi cài ca-certificates/curl, chạy sudo apt update && sudo apt install -y --fix-missing ca-certificates curl unzip hoặc đổi mirror trong /etc/apt/sources.list.d/ubuntu.sources sang archive.ubuntu.com.'
        }
      ]
    },
    {
      id: 'buoc-10',
      title: 'Tạo 2 AMI (bdu-ami-be & bdu-ami-fe)',
      where: 'browser',
      whereLabel: 'AWS Console · EC2 & AMIs',
      goal: 'Gửi cả hai yêu cầu tạo AMI `bdu-ami-be` và `bdu-ami-fe` liên tiếp từ hai EC2 mẫu trước khi chuyển sang tạo Launch Template.',
      blocks: [
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Kiểm tra nhanh trước khi chụp AMI',
          text: 'Trước khi tạo AMI, chạy `sudo docker ps` trên từng máy. Kiểm tra `todo_backend` và `todo_frontend` đều ở trạng thái `Up` trên máy tương ứng. Nếu đã gỡ container FE theo hướng dẫn cũ, chạy lại khối build ở 9.3B và kiểm tra ở 9.4. Giữ cả hai container đang chạy khi tạo AMI.'
        },
        {
          type: 'table',
          title: '10.1 Tạo 2 AMI trong EC2 → Instances (Actions → Image and templates → Create image)',
          headers: ['Thông số', 'AMI Backend (bdu-ami-be)', 'AMI Frontend (bdu-ami-fe)'],
          rows: [
            ['Instance nguồn', '`bdu-be-ec2`', '`bdu-fe-ec2`'],
            ['Image name', '`bdu-ami-be`', '`bdu-ami-fe`'],
            ['Reboot instance', '**Tick chọn Reboot instance** (để đồng bộ sạch ổ đĩa trước khi chụp)', '**Tick chọn Reboot instance** (để đồng bộ sạch ổ đĩa trước khi chụp)'],
            ['Ổ đĩa EBS / thiết lập khác', 'Giữ mặc định (`15 GiB gp3`, Delete on termination = Yes)', 'Giữ mặc định (`15 GiB gp3`, Delete on termination = Yes)']
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: '10.2 Ghi lại 2 AMI ID và chờ chuyển sang Available',
          text: 'Bấm **Create image** cho `bdu-be-ec2` rồi làm ngay cho `bdu-fe-ec2`. Mở **EC2 → AMIs → Owned by me** và ghi lại ID theo tên của từng ảnh. Giữ nguyên hai EC2 mẫu cho tới khi cả hai AMI chuyển sang **Available** ở bước 11. Nếu ảnh nào **Failed**, xem nguyên nhân và tạo lại ảnh đó từ máy mẫu tương ứng.'
        }
      ],
      explain: [
        'Đóng gói hai AMI riêng biệt giúp Auto Scaling Group khởi tạo nhanh máy mới đã có sẵn Docker và image ứng dụng mà không phải build lại từ đầu.'
      ],
      expect: [
        'Đã ghi lại hai AMI ID khác nhau cho bdu-ami-be và bdu-ami-fe. Chưa terminate máy mẫu cho tới khi cả hai AMI Available.'
      ],
      errors: []
    },
    {
      id: 'buoc-11',
      title: 'Kiểm tra AMI, dọn máy mẫu và tạo 2 Launch Template',
      where: 'browser',
      whereLabel: 'AWS Console · Launch Templates',
      goal: 'Kiểm tra cả hai AMI đã Available, dọn 2 EC2 mẫu rồi tạo `bdu-lt-be` và `bdu-lt-fe` với cấu hình chạy thật.',
      blocks: [
        {
          type: 'list',
          ordered: true,
          title: '11.1 Chỉ dọn máy mẫu khi cả hai AMI đã Available',
          items: [
            'Mở **EC2 → AMIs → Owned by me**, đối chiếu hai ID ở bước 10. Nếu còn **Pending**, chờ tại đây. Nếu **Failed**, giữ máy nguồn và tạo lại ảnh bị lỗi. Chỉ tiếp tục khi cả `bdu-ami-fe` và `bdu-ami-be` đều **Available**.',
            'Nếu đã tạo AMI FE sau khi gỡ `todo_frontend` theo hướng dẫn cũ, **giữ máy FE**, chạy lại khối build ở 9.3B và kiểm tra ở 9.4. Tạo lại AMI FE theo bước 10 và chờ ảnh mới **Available** trước khi tiếp tục.',
            'Trong **EC2 → Instances**, chọn đúng `bdu-fe-ec2` và `bdu-be-ec2` rồi **Terminate** cả hai để tiết kiệm chi phí (các Security Group đã chuẩn sẵn từ bước 4 nên không cần gỡ rule tạm nào).'
          ]
        },
        {
          type: 'table',
          title: '11.2 Tạo 2 Launch Template (EC2 → Launch Templates → Create launch template)',
          headers: ['Trường', 'Launch Template BE (bdu-lt-be)', 'Launch Template FE (bdu-lt-fe)'],
          rows: [
            ['Name', '`bdu-lt-be`', '`bdu-lt-fe`'],
            ['Auto Scaling guidance', 'Bật nếu có', 'Bật nếu có'],
            ['AMI', '**My AMIs → Owned by me → `bdu-ami-be`**', '**My AMIs → Owned by me → `bdu-ami-fe`**'],
            ['Instance type', '`t3.micro`', '`t3.micro`'],
            ['Key pair', "Don't include in launch template", "Don't include in launch template"],
            ['Subnet', "Don't include in launch template", "Don't include in launch template"],
            ['Security Group', '`bdu-sg-be`', '`bdu-sg-fe`'],
            ['Storage (Volumes)', 'Giữ nguyên từ AMI (`15 GiB gp3`, Delete on termination = Yes)', 'Giữ nguyên từ AMI (`15 GiB gp3`, Delete on termination = Yes)'],
            ['Advanced details → IAM instance profile', '`bdu-be-role`', '`bdu-fe-role`'],
            ['Metadata version', 'V2 only (IMDSv2 required); nếu backend dùng S3, đặt metadata response hop limit `2` để container lấy được role', 'V2 only (IMDSv2 required)'],
            ['Detailed CloudWatch monitoring', '**Enable** (gửi metric CPU mỗi 1 phút cho CloudWatch Alarm ở bước 13)', '**Enable** (gửi metric CPU mỗi 1 phút cho CloudWatch Alarm ở bước 13)']
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Lưu ý Key pair & Subnet khi tạo Launch Template',
          text: 'Luôn để `Don\'t include in launch template` cho cả **Key pair** và **Subnet** để Auto Scaling Group ở bước sau toàn quyền phân bổ instance đều qua các Private Subnet thuộc 2 AZ và quản trị an toàn qua Session Manager.'
        }
      ],
      explain: [
        'Bật Detailed CloudWatch monitoring trên cả 2 Launch Template giúp hệ thống Auto Scaling ở bước 13 theo dõi metric CPUUtilization theo chu kỳ 1 phút.'
      ],
      expect: [
        'Đã tạo xong hai Launch Template bdu-lt-be và bdu-lt-fe với đúng AMI, IAM role, Security Group và Detailed Monitoring.'
      ],
      errors: []
    },
    {
      id: 'buoc-12',
      title: 'Tạo 2 Auto Scaling Group (bdu-asg-be & bdu-asg-fe)',
      where: 'browser',
      whereLabel: 'AWS Console · Auto Scaling',
      goal: 'Khởi chạy tầng Backend (`bdu-asg-be`) trước rồi đến tầng Frontend (`bdu-asg-fe`) trên 2 AZ và kiểm tra 4 target Healthy.',
      blocks: [
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Thứ tự tạo: tạo bdu-asg-be trước, sau đó tạo bdu-asg-fe',
          text: 'Làm cột BE trước. Khi `bdu-tg-be` đã có hai máy **Healthy**, quay lại bảng để tạo `bdu-asg-fe` theo cột FE. Cả hai ASG đều đặt `Min = 2`, `Desired = 2`, `Max = 4` và `Default instance warmup = 60` giây.'
        },
        {
          type: 'table',
          title: '12.1 Tạo 2 Auto Scaling Group (EC2 → Auto Scaling Groups → Create Auto Scaling group)',
          headers: ['Trường / Khối', 'ASG Backend (bdu-asg-be)', 'ASG Frontend (bdu-asg-fe)'],
          rows: [
            ['Name', '`bdu-asg-be`', '`bdu-asg-fe`'],
            ['Launch template', '`bdu-lt-be` (chọn version vừa tạo)', '`bdu-lt-fe` (chọn version vừa tạo)'],
            ['VPC', '`bdu-vpc`', '`bdu-vpc`'],
            ['Subnets', '**`bdu-be-a`, `bdu-be-b`**', '**`bdu-fe-a`, `bdu-fe-b`**'],
            ['Load balancing', '**Attach to an existing load balancer** → **Choose from your load balancer target groups** → `bdu-tg-be` | HTTP', '**Attach to an existing load balancer** → **Choose from your load balancer target groups** → `bdu-tg-fe` | HTTP'],
            ['Health checks', 'Bật **Elastic Load Balancing health checks**', 'Bật **Elastic Load Balancing health checks**'],
            ['Health check grace period', '`300` giây', '`300` giây'],
            ['Desired / Minimum / Maximum capacity', '`2` / `2` / `4`', '`2` / `2` / `4`'],
            ['Monitoring', 'Tùy chọn bật **Enable group metrics collection within CloudWatch** để xem số lượng instance của ASG', 'Tùy chọn bật **Enable group metrics collection within CloudWatch** để xem số lượng instance của ASG'],
            ['Default instance warmup', '**`60`** giây (AMI đã có sẵn Docker nên máy mới lên nhanh)', '**`60`** giây (AMI đã có sẵn Docker nên máy mới lên nhanh)'],
            ['Dynamic scaling', 'Chưa thêm; cấu hình CloudWatch Alarm + Simple scaling ở bước 13', 'Chưa thêm; cấu hình CloudWatch Alarm + Simple scaling ở bước 13'],
            ['Tag `Name` (propagate to instances)', '`bdu-be`', '`bdu-fe`'],
            ['Tag `Project` (propagate to instances)', '`bdu-three-tier-alb`', '`bdu-three-tier-alb`']
          ]
        },
        {
          type: 'list',
          ordered: true,
          title: '12.2 Kiểm tra Target Group Healthy ở cả 2 tầng',
          items: [
            'Vào **EC2 → Target Groups → `bdu-tg-be` → Targets**, chờ đủ **2 máy `bdu-be`** chuyển sang **Healthy** và kiểm tra phân bố qua 2 AZ (Balanced best effort có thể tạm chạy lệch AZ nếu một AZ thiếu năng lực tạm thời).',
            'Vào **EC2 → Target Groups → `bdu-tg-fe` → Targets**, chờ đủ **2 máy `bdu-fe`** chuyển sang **Healthy**.'
          ]
        }
      ],
      explain: [
        'Từ thời điểm này trở đi, toàn bộ 4 EC2 thực tế (2 FE + 2 BE) đều chạy hoàn toàn trong private subnets, không còn máy nào có Public IP hay mở cổng SSH 22.'
      ],
      expect: [
        'Cả 2 target trong bdu-tg-be và 2 target trong bdu-tg-fe đều đạt trạng thái Healthy.'
      ],
      errors: []
    },
    {
      id: 'buoc-13',
      title: 'Cấu hình CloudWatch Alarm & Auto Scaling',
      where: 'browser',
      whereLabel: 'AWS Console · CloudWatch & ASG',
      goal: 'Tạo 4 CloudWatch Alarm (Period 1 phút) và gắn 4 Simple scaling policy cho cả `bdu-asg-fe` và `bdu-asg-be`.',
      blocks: [
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Kiến thức nền: EC2 Detailed Monitoring + CloudWatch Alarm + Simple scaling',
          text: 'Dùng **EC2 Detailed Monitoring + CloudWatch Alarm + Simple scaling** cho cả FE và BE: mỗi ASG có một alarm tăng máy và một alarm giảm máy. Thời gian phản ứng phụ thuộc metric, cooldown và khởi động instance. Ở bước 11, bạn đã bật **Detailed CloudWatch monitoring** để EC2 gửi CPU mỗi phút. Group metrics là tùy chọn để theo dõi số máy ASG; nó không phải điều kiện để có metric CPU của EC2. Bảo đảm cả `bdu-asg-fe` và `bdu-asg-be` có `Min = 2`, `Max = 4` và **không** gắn đồng thời Target tracking policy trên cùng ASG.'
        },
        {
          type: 'troubleshoot',
          title: '+ Nếu tạo Launch Template / ASG trước đó mà chưa bật Detailed Monitoring',
          blocks: [
            {
              type: 'list',
              ordered: true,
              items: [
                '**EC2 → Instances**: chọn các máy `bdu-fe` và `bdu-be` → **Actions → Monitor and troubleshoot → Manage detailed monitoring** → **Enable** → Save.',
                '**Launch Template (`bdu-lt-fe`, `bdu-lt-be`)**: **Actions → Modify template (Create new version)** → Advanced details → **Detailed CloudWatch monitoring = Enable**, tạo version mới và cập nhật ASG dùng version đó. Instance đang chạy không tự đổi theo; bật monitoring trực tiếp ở mục 1 hoặc dùng instance refresh.',
                'Nếu muốn xem số lượng máy theo thời gian, bật **group metrics collection** tại tab **Monitoring** của ASG.'
              ]
            }
          ]
        },
        {
          type: 'list',
          title: '13.1 Tạo 4 CloudWatch Alarm (2 cho FE, 2 cho BE)',
          intro: 'Vào dịch vụ **CloudWatch (Region {{AWS_REGION_NAME}}) → Alarms → Create alarm → Select metric**:',
          items: [
            'Chọn **EC2 → By Auto Scaling Group** → tick `CPUUtilization` của đúng ASG tương ứng (`bdu-asg-fe` hoặc `bdu-asg-be`) → **Select metric**.',
            'Đặt **Statistic**: `Average`, **Period**: `1 minute` (dùng detailed monitoring để có dữ liệu mỗi phút).',
            'Ở bước Configure actions, bấm **Remove** ở phần Notification nếu không cần SNS. Khi Console hỏi, chọn **Proceed without actions**; action Auto Scaling sẽ được gắn ở phần 13.2 bên dưới. Sau đó nhập tên, **Next → Create alarm**. Nếu sao chép alarm, kiểm tra lại dimension và xóa action cũ trước khi tạo bản mới.'
          ]
        },
        {
          type: 'table',
          title: 'Bảng 4 CloudWatch Alarm cần tạo',
          headers: ['Tầng / Loại', 'Metric (AutoScalingGroupName)', 'Period', 'Threshold type', 'Condition', 'Datapoints to alarm (Additional configuration)', 'Tên Alarm'],
          rows: [
            ['**FE — Scale-out**', '`CPUUtilization` của `bdu-asg-fe`', '`1 minute`', 'Static', 'Greater/Equal `50`', '`1` out of `1`', '`bdu-fe-cpu-high`'],
            ['**FE — Scale-in**', '`CPUUtilization` của `bdu-asg-fe`', '`1 minute`', 'Static', 'Lower/Equal `20`', '`2` out of `2` (hoặc `1` out of `1`)', '`bdu-fe-cpu-low`'],
            ['**BE — Scale-out**', '`CPUUtilization` của `bdu-asg-be`', '`1 minute`', 'Static', 'Greater/Equal `50`', '`1` out of `1`', '`bdu-be-cpu-high`'],
            ['**BE — Scale-in**', '`CPUUtilization` của `bdu-asg-be`', '`1 minute`', 'Static', 'Lower/Equal `20`', '`2` out of `2` (hoặc `1` out of `1`)', '`bdu-be-cpu-low`']
          ]
        },
        {
          type: 'table',
          title: '13.2 Gắn 4 Simple scaling policy (EC2 → Auto Scaling Groups → Automatic scaling → Dynamic scaling policies)',
          headers: ['ASG', 'Policy type', 'Scaling policy name', 'CloudWatch alarm', 'Take the action', 'And then wait (cooldown)'],
          rows: [
            ['`bdu-asg-fe`', 'Simple scaling', '`fe-scale-out`', '`bdu-fe-cpu-high`', '`Add` `1` `capacity units`', '`60` seconds'],
            ['`bdu-asg-fe`', 'Simple scaling', '`fe-scale-in`', '`bdu-fe-cpu-low`', '`Remove` `1` `capacity units`', '`60` seconds'],
            ['`bdu-asg-be`', 'Simple scaling', '`be-scale-out`', '`bdu-be-cpu-high`', '`Add` `1` `capacity units`', '`60` seconds'],
            ['`bdu-asg-be`', 'Simple scaling', '`be-scale-in`', '`bdu-be-cpu-low`', '`Remove` `1` `capacity units`', '`60` seconds']
          ],
          caption: 'Nếu ASG đang có sẵn Target tracking policy thì xóa trước để tránh xung đột.'
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Kiểm tra chéo tránh gắn nhầm Alarm',
          text:
            'Policy của `bdu-asg-fe` chỉ gắn cặp alarm `bdu-fe-*` (đo trên `bdu-asg-fe`); policy của `bdu-asg-be` chỉ gắn cặp alarm `bdu-be-*` (đo trên `bdu-asg-be`).\n' +
            'Các ngưỡng `1/1` và cooldown `60` giây được chọn để demo nhanh, có thể gây dao động. Với hệ thống thật, cân nhắc **target tracking** hoặc **step scaling**, chọn thời gian warmup và điều kiện dựa trên tải thực tế.'
        }
      ],
      explain: [
        'CloudWatch Alarm sẽ chuyển sang In alarm khi CPU vượt ngưỡng và kích hoạt Simple scaling policy để ASG thêm hoặc bớt EC2 trong khoảng Min = 2 đến Max = 4.'
      ],
      expect: [
        '4 CloudWatch Alarm (Period 1 phút) đã tạo và gắn đúng 4 Simple scaling policy vào bdu-asg-fe và bdu-asg-be.'
      ],
      errors: []
    },
    {
      id: 'buoc-14',
      title: 'Câu 1 · Kiểm thử ứng dụng, cân bằng tải và Auto Scaling',
      where: 'browser',
      whereLabel: 'Trình duyệt & SSM Session Manager',
      goal: 'Nghiệm thu đủ 4 bài kiểm thử cốt lõi: toàn tuyến 3 tầng, cân bằng tải 2 tầng, tự phục hồi (Self-healing) và co giãn CPU (Scale-out/Scale-in).',
      blocks: [
        {
          type: 'list',
          ordered: true,
          title: 'Các mục kiểm thử ứng dụng',
          items: [
            '**14.1 — Toàn tuyến ứng dụng**: kiểm chứng trình duyệt → `bdu-alb-fe` → FE → `bdu-alb-be` → BE → RDS (`bdu-db`).',
            '**14.2 — Cân bằng tải**: kiểm chứng lưu lượng thật sự được chia tới nhiều EC2 ở cả tầng FE và BE.',
            '**14.3 — Tự phục hồi (Self-healing)**: giả lập 1 EC2 bị tắt đột ngột xem ASG có tự dựng máy mới mà không mất dữ liệu hay không.',
            '**14.4 — Co giãn tự động theo CPU (Scale-out & Scale-in)**: giả lập tải CPU tăng/giảm để kiểm chứng CloudWatch Alarm và Simple scaling.'
          ]
        },
        {
          type: 'list',
          ordered: true,
          title: 'Làm quen nhanh: Cách mở SSM Session Manager vào EC2 Private',
          intro: 'Toàn bộ máy chạy thật (`bdu-fe` và `bdu-be`) nằm trong private subnet (không Public IP, không SSH `22`, không `.pem`). Dùng **Systems Manager Session Manager** để mở terminal ngay trên trình duyệt:',
          items: [
            'Trên AWS Console (Region {{AWS_REGION_NAME}}), vào **EC2 → Instances**.',
            'Trong danh sách máy đang `Running`, tick vào ô vuông bên trái **1 máy** cần xem (1 trong 2 máy `bdu-fe` hoặc `bdu-be`).',
            'Trên thanh công cụ phía trên bảng, bấm nút **Connect** (cạnh Instance state).',
            'Chọn mục **Session Manager** (giao diện mới là **In web browser → SSM Session Manager**) → bấm nút cam **Connect**.',
            'Trình duyệt mở tab terminal mới với dấu nhắc `$` (user mặc định `ssm-user`).'
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Mẹo thao tác trên màn hình Session Manager',
          text:
            '• **Luôn thêm `sudo`** trước các lệnh `docker` (`sudo docker ps`, `sudo docker logs ...`) vì `ssm-user` không thuộc nhóm `docker`.\n' +
            '• **Dán lệnh (Paste)**: chuột phải → **Paste** hoặc `Ctrl + Shift + V`.\n' +
            '• **Dừng xem log trực tiếp (`-f`)**: nhấn `Ctrl + C`.\n' +
            '• **Đóng phiên**: bấm nút **Terminate** (góc trên bên phải cửa sổ Session Manager) hoặc gõ `exit`.\n' +
            '• Nếu nút Connect bị mờ: đợi 1–2 phút sau khi máy boot để SSM Agent đăng ký rồi bấm F5; nếu vẫn mờ, xem bảng chẩn đoán ở bước 26.'
        },
        {
          type: 'quick-vars',
          title: 'Điền DNS của ALB công khai (bdu-alb-fe) để copy link kiểm thử',
          hint: 'Dán DNS name của bdu-alb-fe đã ghi ở bước 7.',
          fields: [
            {
              key: 'ALB_FE_DNS',
              label: 'DNS của ALB công khai (bdu-alb-fe)',
              placeholder: 'bdu-alb-fe-123456.{{AWS_REGION}}.elb.amazonaws.com'
            }
          ]
        },
        {
          type: 'list',
          ordered: true,
          title: '14.1 Kiểm tra ứng dụng (toàn tuyến 3 tầng)',
          items: [
            '**Lấy địa chỉ website**: vào **EC2 → Load Balancers → `bdu-alb-fe`** → mục **Details**, copy **DNS name**. (Nếu mạng nhà/trường vừa đổi IP công khai, vào `bdu-sg-public-alb` cập nhật lại **My IP** trước khi mở web.)',
            '**Mở website**: dán `http://{{ALB_FE_DNS}}/` vào trình duyệt — bắt buộc gõ rõ `http://`, không dùng `https://` vì chưa gắn chứng chỉ SSL (xem bước 26 nếu muốn bật HTTPS).',
            '**Kiểm tra dữ liệu đọc từ RDS**: trang web Todo hiển thị đầy đủ kèm **10 bài lab mẫu** được backend tự nạp sẵn vào `bdu-db`.',
            '**Kiểm tra ghi dữ liệu bền vững**: thêm 1 công việc mới (nếu đã cấu hình S3 ở bước 6 và 9 thì đính kèm thử 1 ảnh nhỏ ≤ 5 MB), đánh dấu hoàn thành, rồi bấm **F5** (hoặc mở ở cửa sổ ẩn danh) → công việc vẫn còn nguyên vì lưu tập trung trên `bdu-db`.',
            '**Kiểm tra endpoint API**: mở `http://{{ALB_FE_DNS}}/api/health` → trả về `{"status":"ok"}`, xác nhận Nginx ở FE đã proxy `/api/*` qua `bdu-alb-be` tới FastAPI.'
          ]
        },
        {
          type: 'code',
          lang: 'url',
          label: 'URL kiểm thử website và API qua ALB công khai',
          copyLabel: 'Sao chép URL',
          text:
            'http://{{ALB_FE_DNS}}/\n' +
            'http://{{ALB_FE_DNS}}/api/health'
        },
        {
          type: 'list',
          ordered: true,
          title: '14.2 Quan sát cân bằng tải ở hai tầng — Cách 1: Xem log trực tiếp trên 2 máy bằng Session Manager',
          items: [
            'Mở **2 tab Session Manager** cho 2 máy cùng tầng (2 máy `bdu-fe` hoặc 2 máy `bdu-be`).',
            'Gõ `sudo docker ps` để xác nhận container `Up`, sau đó chạy lệnh `docker logs -f` tương ứng bên dưới trên cả 2 tab.',
            'Quay lại tab đang mở website, nhấn **F12** mở DevTools → tab **Network** → tick **Disable cache**.',
            'Nhấn **F5** tải lại trang liên tục **5–10 lần** (hoặc bấm tải lại/thêm công việc trên web).',
            'Đọc kết quả: trên 2 máy `bdu-fe` thấy `GET / ... 200`, `GET /api/todos ... 200` xuất hiện ở **cả 2 tab**; trên 2 máy `bdu-be` thấy `INFO: ... "GET /api/todos HTTP/1.1" 200 OK` ở **cả 2 tab** (bỏ qua dòng `GET /api/health` mỗi 15 giây từ ALB). Chỉ cần **cả 2 máy đều nhận request** là cân bằng tải đã hoạt động; nhấn `Ctrl + C` để dừng xem log.'
          ]
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên 2 tab Session Manager của bdu-fe',
          text:
            'sudo docker ps\n' +
            'sudo docker logs -f --tail 10 todo_frontend'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên 2 tab Session Manager của bdu-be',
          text:
            'sudo docker ps\n' +
            'sudo docker logs -f --tail 10 todo_backend',
          caption: 'Nếu chỉ muốn xem 20 dòng cuối rồi thoát ngay (không dùng `-f`), chạy `sudo docker logs --tail 20 todo_frontend` hoặc `sudo docker logs --tail 20 todo_backend`.'
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: '14.2 Cách 2 — Xem biểu đồ thống kê trên AWS Console',
          text: 'Vào **EC2 → Target Groups → `bdu-tg-fe` → tab Monitoring** (và kiểm tra tương tự với `bdu-tg-be`). Kiểm tra biểu đồ **Healthy host count** hiển thị `2` và **Request count** tăng lên (biểu đồ CloudWatch thường trễ 1–2 phút).'
        },
        {
          type: 'list',
          ordered: true,
          title: '14.3 Kiểm tra tự phục hồi (Self-healing) của Auto Scaling',
          items: [
            'Đảm bảo bạn đã thêm ít nhất 1 công việc mới trên website (ở mục 14.1) để đối chiếu sau khi thử nghiệm.',
            '**Giả lập sập 1 máy**: vào **EC2 → Instances**, tick chọn **1 máy `bdu-be`** (hoặc **1 máy `bdu-fe`**) đang chạy → **Instance state → Terminate (delete) instance** → xác nhận **Terminate** (giữ nguyên `Desired capacity = 2` trong ASG).',
            '**Kiểm tra website không bị gián đoạn**: ngay lúc máy vừa chọn đang tắt, quay lại trình duyệt bấm **F5** → website vẫn chạy bình thường nhờ máy còn lại ở AZ kia.',
            '**Theo dõi ASG tự dựng máy mới**: vào **Auto Scaling Groups → `bdu-asg-be` (hoặc `bdu-asg-fe`) → tab Activity** thấy ASG tự động **Launching a new EC2 instance** từ AMI; vào **Target Groups → tab Targets** thấy máy mới chuyển từ `Initial` sang `Healthy` sau khoảng 1–2 phút (tổng `Healthy` về `2`).',
            '**Kiểm tra dữ liệu**: tải lại website (**F5**) → toàn bộ công việc (gồm cả việc mới thêm) vẫn còn nguyên trên `bdu-db`.'
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: '14.4 Vì sao phải tạo tải CPU trên CẢ 2 máy?',
          text: 'CloudWatch Alarm ở bước 13 đo **CPU trung bình (`Average`) của toàn bộ ASG**. Nếu chỉ chạy tải trên 1 máy (100%) trong khi máy còn lại nhàn rỗi (~0%), mức trung bình chỉ khoảng ~50% nên rất sát ngưỡng và dễ không kích hoạt alarm. Do đó cần mở tải đồng thời trên **cả 2 máy** của tầng muốn kiểm thử (ví dụ trên `bdu-asg-fe`, hoặc tương tự trên 2 máy `bdu-be`).'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Phần A · Chạy trên CẢ 2 tab Session Manager (bdu-fe hoặc bdu-be) để đẩy tải CPU',
          text: 'timeout 300 sh -c \'yes >/dev/null & yes >/dev/null & wait\' >/dev/null 2>&1 &',
          caption: '`yes >/dev/null` đẩy tải cả 2 vCPU của `t3.micro`; `timeout 300` tự tắt sau 5 phút tránh quên dừng tải; `&` chạy nền để gõ tiếp.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Tùy chọn · Kiểm tra CPU đang ở mức ~95–100% (nhấn q để thoát top)',
          text: 'top'
        },
        {
          type: 'list',
          ordered: true,
          title: 'Theo dõi quá trình Scale-out (chờ khoảng 1–3 phút)',
          items: [
            'Vào **CloudWatch → Alarms → All alarms**: theo dõi `bdu-fe-cpu-high` (hoặc `bdu-be-cpu-high`) chuyển từ `OK` sang **In alarm** (màu đỏ) khi CPU trung bình `>= 50%`.',
            'Vào **EC2 → Auto Scaling Groups → `bdu-asg-fe` (hoặc `bdu-asg-be`) → tab Activity**: thấy policy `fe-scale-out` (hoặc `be-scale-out`) tăng `Desired capacity` từ `2` lên `3` (và lên `4` nếu CPU vẫn cao sau 60s cooldown) và khởi chạy EC2 mới từ AMI.',
            'Kiểm tra **Target Groups → Targets**: máy mới khởi động xong tự đăng ký và chuyển sang `Healthy`.'
          ]
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Phần B · Dừng tải ngay trên cả 2 máy & kiểm tra đã tắt sạch (hoặc chờ hết 300s)',
          text:
            'pkill -u "$(id -un)" -x yes\n' +
            'pgrep -a yes',
          caption: '`pgrep -a yes` không in ra dòng nào là tiến trình `yes` của user hiện tại đã dừng sạch.'
        },
        {
          type: 'list',
          ordered: true,
          title: 'Theo dõi quá trình Scale-in về 2 máy (chờ khoảng 2–5 phút)',
          items: [
            'Vào **CloudWatch → Alarms → All alarms**: khi CPU trung bình giảm xuống `<= 20%` trong 2 phút liên tiếp (`2 out of 2`), alarm `bdu-fe-cpu-low` (hoặc `bdu-be-cpu-low`) chuyển sang **In alarm**.',
            'Vào **ASG → tab Activity**: thấy policy `fe-scale-in` (hoặc `be-scale-in`) giảm `Desired capacity` từng bước `1` máy (cách nhau 60s cooldown) và terminate bớt EC2 dư cho đến khi về đúng `Min = 2`.'
          ]
        }
      ],
      explain: [
        'Bốn bài kiểm thử chứng minh đầy đủ khả năng phân tải qua 2 AZ, lưu trữ bền vững trên RDS, tự phục hồi khi mất EC2 và tự co giãn theo CPU.'
      ],
      expect: [
        'Website mở được qua DNS bdu-alb-fe, log hiện ở cả 2 máy mỗi tầng, terminate 1 EC2 được ASG dựng lại tự động, Scale-out lên 3–4 máy và Scale-in về 2 máy hoạt động đúng.'
      ],
      errors: []
    },
    ...BRANCH_STEPS,
    {
      id: 'buoc-26',
      title: 'HTTPS tên miền (tùy chọn) & Chẩn đoán nhanh',
      where: 'browser',
      whereLabel: 'AWS Console & SSM Session Manager',
      goal: 'Bật HTTPS 443 nếu có tên miền riêng và dùng lệnh/bảng chẩn đoán để xử lý sự cố nhanh.',
      blocks: [
        {
          type: 'list',
          ordered: true,
          title: '26.1 HTTPS và tên miền — sau khi HTTP hoạt động (tùy chọn nếu có domain)',
          items: [
            '**AWS Certificate Manager**, Region {{AWS_REGION_NAME}} → **Request public certificate** cho hostname (vd. `app.example.com`) → **DNS validation**.',
            'Tạo bản ghi **CNAME validation** tại nhà cung cấp DNS; chờ certificate chuyển **Issued**.',
            '`bdu-alb-fe` → **Listeners and rules → Add listener**: HTTPS `443`, chọn certificate vừa cấp, Forward `bdu-tg-fe`.',
            'Thêm Inbound TCP `443` từ IP được phép vào `bdu-sg-public-alb`.',
            'Trỏ DNS domain (Route 53 A Alias hoặc CNAME) về DNS name của `bdu-alb-fe`.',
            'Kiểm tra `https://<hostname>` hoạt động rồi sửa listener HTTP `80` thành redirect sang HTTPS `443`.'
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: '26.2 Chẩn đoán nhanh qua SSM Session Manager',
          text: 'Kết nối vào máy chạy thật qua **EC2 → Instances → Connect → In web browser → SSM Session Manager → Connect** (giao diện cũ có tab Session Manager). Session Manager thường đăng nhập bằng `ssm-user`; thư mục `/home/ubuntu` có thể không cho user này truy cập trực tiếp. Dùng `sudo` khi cần chạy lệnh quản trị hoặc chạy `sudo -iu ubuntu` để chuyển sang user `ubuntu`.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Kiểm tra Docker và SSM Agent (cả FE và BE)',
          text:
            'sudo systemctl status docker --no-pager\n' +
            'sudo docker ps -a\n' +
            'sudo snap services amazon-ssm-agent'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Kiểm tra trên máy Backend (bdu-be · cổng {{BE_PORT}})',
          text:
            'sudo docker logs todo_backend --tail 100\n' +
            'curl -i http://127.0.0.1:{{BE_PORT}}/api/health\n' +
            'curl -i http://127.0.0.1:{{BE_PORT}}/api/todos'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Kiểm tra trên máy Frontend (bdu-fe · cổng {{FE_PORT}})',
          text:
            'sudo docker logs todo_frontend --tail 100\n' +
            'curl -I http://127.0.0.1:{{FE_PORT}}/\n' +
            'curl -i http://127.0.0.1:{{FE_PORT}}/api/health'
        },
        {
          type: 'table',
          title: 'Bảng xử lý nhanh 12 triệu chứng thường gặp',
          headers: ['Triệu chứng', 'Kiểm tra theo thứ tự'],
          rows: [
            ['`aws` hoặc `unzip` báo `command not found`', 'Chạy lại khối cài công cụ ở 9.2 trên BE hoặc 9.3 trên FE. Khi thấy đủ đường dẫn unzip và phiên bản AWS CLI, Docker, chạy lại toàn bộ khối tải ZIP.'],
            ['`bdu-be-ec2` hoặc `bdu-fe-ec2` không chạy được `apt update` / `aws s3 cp`', 'Kiểm tra `bdu-be-a` và `bdu-fe-a` đã gắn `bdu-rt-private-a` có route `0.0.0.0/0 → bdu-nat-a`; kiểm tra `bdu-nat-a` đang **Available** ở `bdu-public-a`; kiểm tra role của từng EC2 đã gắn `AmazonS3ReadOnlyAccess`, kiểm tra tên bucket `{{SRC_S3_BUCKET}}` và tên file `backend.zip` / `frontend.zip`.'],
            ['`apt install` báo `503 Service Unavailable` từ `ec2.archive.ubuntu.com`', 'Mirror Ubuntu theo Region EC2 gặp lỗi tạm thời khi cài gói phụ thuộc (`ca-certificates`/`curl`/`unzip`): thử chạy `sudo apt update && sudo apt install -y --fix-missing ca-certificates curl unzip`; nếu vẫn lỗi 503 thì kiểm tra hostname mirror trong `/etc/apt/sources.list.d/ubuntu.sources`, thay bằng `archive.ubuntu.com` rồi chạy lại.'],
            ['Session Manager không hiện Connect', 'IAM instance profile (`bdu-be-role` / `bdu-fe-role`) đã gắn `AmazonSSMManagedInstanceCore` (bước 6 & bước 8); route table private trỏ về NAT; đợi 1–2 phút sau khi boot rồi bấm F5; kiểm tra `sudo snap services amazon-ssm-agent` đang chạy.'],
            ['`bdu-tg-be` báo Unhealthy', 'Container `todo_backend` có đang `Up` không (`sudo docker ps`); cổng Target Group & `bdu-sg-be` phải là `{{BE_PORT}}`; Health check path phải là `/api/health`; Source của `bdu-sg-be` là `bdu-sg-internal-alb`.'],
            ['`bdu-tg-fe` báo Unhealthy', 'Container `todo_frontend` có đang `Up` cổng `{{FE_PORT}}` không; Health check path của `bdu-tg-fe` phải là `/` (không phải `/health`); Source của `bdu-sg-fe` là `bdu-sg-public-alb`.'],
            ['Timeout khi mở ALB công khai', 'Mở đúng `http://`; `bdu-alb-fe` đặt đúng ở `bdu-public-a`/`bdu-public-b` (không chọn nhầm `bdu-fe-a`/`bdu-fe-b`); `bdu-rt-public` có `0.0.0.0/0 → bdu-igw`; IP hiện tại có trong `bdu-sg-public-alb`.'],
            ['ALB trả `503 Service Temporarily Unavailable`', 'Kiểm tra target đã đăng ký, listener và trạng thái health. Không phải mọi trường hợp target unhealthy đều trả `503`: ALB có thể fail open khi tất cả target đã đăng ký đều unhealthy.'],
            ['FE không lên sau khi tạo ASG', 'Qua Session Manager, chạy `sudo docker ps -a` và `systemctl is-enabled docker`. Nếu AMI thiếu container `todo_frontend`, tạo lại AMI theo bước 9–10, cập nhật Launch Template và phiên bản trên ASG rồi chạy Instance refresh.'],
            ['Web mở được nhưng `/api/todos` lỗi `502`/`504`', 'Kiểm tra `BACKEND_URL=http://<DNS_BDU_ALB_BE>` trong `/home/ubuntu/frontend/.env`; kiểm tra `bdu-sg-internal-alb` cho `bdu-sg-fe` cổng `80`; kiểm tra `bdu-tg-be` Healthy.'],
            ['`todo_backend` restart liên tục / không nối được RDS', 'Xem `sudo docker logs todo_backend`; kiểm tra `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` trong `/home/ubuntu/backend/.env`; kiểm tra `bdu-sg-db` cho `bdu-sg-be` cổng `3306`; kiểm tra `bdu-db` đã **Available**.'],
            ['Không tải/xem được ảnh S3', 'Kiểm tra `S3_BUCKET`, `AWS_REGION` trong `/home/ubuntu/backend/.env`; kiểm tra inline policy S3 trên `bdu-be-role`; hoặc để trống `S3_BUCKET=` nếu không dùng S3.'],
            ['Đã sửa code/env nhưng ASG tạo máy mới vẫn chạy bản cũ', 'Sửa trên 1 máy chạy tay không tự nhân bản sang ASG: cần tạo **AMI mới** → tạo **Launch Template version mới** chọn AMI mới → chọn version mới ở ASG và chạy **Instance refresh**.'],
            ['Giả lập tải CPU nhưng ASG không Scale-out hoặc Scale-in quá chậm', 'Kiểm tra CloudWatch Alarm có đang chọn đúng `AutoScalingGroupName` (vd. `bdu-asg-fe`, không chọn nhầm `bdu-asg-be`), `Period` đã đặt `1 minute` chưa, và các EC2/Launch Template đã bật Detailed Monitoring chưa.']
          ]
        }
      ],
      explain: [
        'Tất cả lỗi kết nối giữa các tầng thường xuất phát từ 3 điểm: Security Group nguồn/đích, sai cổng 8000/80 hoặc chưa gắn đúng Subnet/Route Table.'
      ],
      expect: [
        'Nắm được cách bật HTTPS khi có domain riêng và cách kiểm tra log qua Session Manager khi cần gỡ lỗi.'
      ],
      errors: []
    },
    {
      id: 'buoc-27',
      title: 'Dọn tài nguyên & Mốc hoàn thành',
      where: 'browser',
      whereLabel: 'AWS Console · Dọn dẹp',
      goal: 'Xóa sạch toàn bộ tài nguyên theo đúng thứ tự phụ thuộc trong Region {{AWS_REGION_NAME}} để tránh phát sinh phí ẩn và đối chiếu các mốc hoàn thành.',
      blocks: [
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Xóa đúng Region {{AWS_REGION_NAME}} và đúng thứ tự phụ thuộc',
          text: 'Chỉ xóa tài nguyên do bài lab tạo trong Region **{{AWS_REGION_NAME}} (`{{AWS_REGION}}`)**. Dùng tag `Project=bdu-three-tier-alb`, tên, VPC ID và thời gian tạo để đối chiếu; một số tài nguyên có thể chưa được gắn tag. Thực hiện đúng thứ tự bên dưới để không vướng phụ thuộc và tránh phát sinh phí ẩn.'
        },
        {
          type: 'note',
          title: 'Nếu đã làm Câu 2, dọn hai chi nhánh trước',
          text: 'Sau khi lưu minh chứng, terminate cm-pc và dn-pc. Gỡ các rule TCP và ICMP (nếu có) của hai chi nhánh khỏi bdu-sg-fe và sáu route peering ở bước 22. Xóa cm-main, dn-main. Khi các máy và ENI đã được giải phóng, xóa cm-vpc, dn-vpc cùng subnet, SG, route table và IGW tương ứng. Gỡ instance profile và role bdu-branch-ssm nếu chỉ dùng cho bài này.'
        },
        {
          type: 'list',
          ordered: true,
          title: '27.1 Thứ tự 8 bước dọn tài nguyên sau khi học xong',
          items: [
            'Xóa hai ASG (`bdu-asg-fe`, `bdu-asg-be`) — hoặc đưa min/desired về `0` rồi xóa. Xóa thêm các máy mẫu (`bdu-fe-ec2`, `bdu-be-ec2`) nếu còn chạy và xóa 4 **CloudWatch Alarms** đã tạo (`bdu-fe-cpu-high`, `bdu-fe-cpu-low`, `bdu-be-cpu-high`, `bdu-be-cpu-low`).',
            'Vào **EC2 → Images → AMIs**: **Deregister** hai AMI `bdu-ami-fe` và `bdu-ami-be`. Sau đó vào **EC2 → Elastic Block Store → Snapshots** xóa các snapshot đi kèm hai AMI đó (snapshot vẫn tính phí nếu không xóa).',
            'Xóa hai ALB (`bdu-alb-fe`, `bdu-alb-be`), sau đó xóa hai Target Group (`bdu-tg-fe`, `bdu-tg-be`) và hai Launch Template (`bdu-lt-fe`, `bdu-lt-be`).',
            'Xóa RDS `bdu-db` (với dữ liệu demo chọn bỏ final snapshot và bỏ retained automated backups để không còn phí lưu trữ).',
            'Xóa NAT Gateway `bdu-nat-a`. Chờ trạng thái **Deleted** rồi vào **Elastic IPs → Release** để giải phóng đúng Elastic IP đã ghi ở bước 3. Nếu đã làm theo bản cũ, kiểm tra thêm NAT và Elastic IP còn sót của riêng VPC lab.',
            'Sau khi RDS, ALB, NAT và EC2 đã xóa xong: xóa DB subnet group `bdu-db-subgr`. Xóa các subnet; xóa các route table riêng (`bdu-rt-private-a`, `bdu-rt-private-b`, `bdu-rt-db`, `bdu-rt-public`) sau khi đã bỏ association còn lại; **detach** Internet Gateway `bdu-igw` khỏi VPC rồi xóa gateway. Xóa 5 Security Group theo thứ tự phụ thuộc: `bdu-sg-db` → `bdu-sg-be` → `bdu-sg-internal-alb` → `bdu-sg-fe` → `bdu-sg-public-alb`, rồi xóa VPC `bdu-vpc`.',
            'Xóa S3 bucket chứa mã nguồn (`{{SRC_S3_BUCKET}}`) và S3 bucket chứa ảnh minh chứng (`{{S3_BUCKET}}`, nếu đã tạo) sau khi đã làm rỗng (Empty bucket). Với `bdu-fe-role` và `bdu-be-role`, kiểm tra tài nguyên ở **mọi Region** trước khi xóa vì IAM là toàn tài khoản. Gỡ role khỏi instance profile, xóa instance profile, gỡ các policy đã gắn (kể cả inline policy S3), rồi xóa role; không xóa role đang dùng ở Region hoặc dự án khác.',
            'Kiểm tra **Billing / Cost Explorer** sau 1 ngày để chắc chắn không còn tài nguyên nào đang chạy.'
          ]
        },
        {
          type: 'table',
          title: 'Mốc hoàn thành toàn bài',
          headers: ['Mốc', 'Kết quả cần đạt'],
          rows: [
            ['Mạng', '8 subnet, `bdu-igw`, 1 NAT `bdu-nat-a` dùng chung cho FE/BE ở cả hai AZ, 4 route table và 5 SG đúng bảng (`bdu-sg-fe` mở `{{FE_PORT}}`, `bdu-sg-be` mở `{{BE_PORT}}`, không mở SSH `22`)'],
            ['Dữ liệu', 'RDS MySQL `bdu-db` ở trạng thái Available, private, có `{{DB_NAME}}`'],
            ['IAM & ALB', '2 IAM role (`bdu-fe-role`, `bdu-be-role`) có quyền SSM và đọc S3 (ghi/xóa ảnh tùy chọn cho BE); 2 Target Group và 2 ALB (`bdu-alb-be`, `bdu-alb-fe`) Active'],
            ['Máy mẫu & AMI', 'Cả `bdu-be-ec2` (`bdu-be-a`) và `bdu-fe-ec2` (`bdu-fe-a`) cài thuần qua SSM (không Key Pair, không Public IP) → đóng gói `bdu-ami-be` và `bdu-ami-fe`'],
            ['Backend', '2 target trong `bdu-tg-be` Healthy qua `/api/health`, vào được SSM'],
            ['Frontend', '2 target trong `bdu-tg-fe` Healthy qua `/`, vào được SSM'],
            ['Toàn tuyến', 'Mở DNS `bdu-alb-fe`, xem 10 bài lab mẫu, thêm/sửa/xóa Todo lưu vào `bdu-db` thành công'],
            ['Cân bằng tải & Phục hồi', 'Log request chia qua nhiều máy; terminate 1 EC2 thì ASG tự tạo lại máy mới từ AMI và dữ liệu RDS còn nguyên'],
            ['CloudWatch & Auto Scaling', '4 CloudWatch Alarm (`bdu-fe-cpu-high`/`low`, `bdu-be-cpu-high`/`low`, Period 1 phút) gắn 4 Simple scaling policy cho cả 2 ASG; giả lập tải `yes` tự Scale-out lên 3–4 máy và dừng tải rồi quan sát Scale-in về 2 máy']
          ]
        }
      ],
      explain: [],
      expect: [
        'Toàn bộ EC2, NAT Gateway, Elastic IP, ALB, RDS, AMI, EBS Snapshot và CloudWatch Alarm của bài đã được xóa sạch trong Region {{AWS_REGION}}.'
      ],
      errors: []
    }
  ]
};
