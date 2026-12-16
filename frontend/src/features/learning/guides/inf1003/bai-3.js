export const BAI_3_LESSON = {
  id: 'bai-3',
  order: 3,
  progressVersion: 'three-tier-alb-v2',
  copyCode: true,
  usesLabResult: false,
  skipPlatformDialog: true,
  platformLabel: 'AWS Console · Singapore (ap-southeast-1)',
  title: 'Bài 3 — Web 3 tầng có cân bằng tải (ALB + ASG)',
  summary:
    'Dựng website ba tầng trên AWS Console với mã nguồn ecs-alb-asg (Ubuntu 24.04 + Docker + AMI + 2 ALB + 2 ASG + RDS MySQL + CloudWatch Alarm), quản trị bằng SSM Session Manager.',
  duration: '90–150 phút',
  costNote:
    'Phát sinh phí EC2/EBS, AMI/Snapshot, 2 ALB, 1 NAT Gateway, public IPv4, RDS, CloudWatch Detailed Monitoring (và S3/Secrets Manager nếu bật); hoàn tất bước 16 để dọn sạch tài nguyên.',
  prerequisites: [
    'Tài khoản AWS có quyền tạo VPC, EC2, AMI, ELB, Auto Scaling, RDS, IAM role (và S3/Secrets Manager nếu dùng)',
    'Region Asia Pacific (Singapore) ap-southeast-1',
    'Thư mục mã nguồn ecs-alb-asg (gồm frontend/ và backend/) trên máy cá nhân',
    'Terminal có ssh/scp (Windows CMD, Git Bash, macOS hoặc Linux)'
  ],
  varDefaults: {
    RDS_HOST: '<ENDPOINT_RDS_CUA_BAN>',
    DB_USER: '<MASTER_USERNAME>',
    S3_BUCKET: '<TEN_BUCKET>',
    ALB_BE_DNS: '<DNS_CUA_BDU_ALB_BE>',
    ALB_FE_DNS: '<DNS_CUA_BDU_ALB_FE>',
    FE_PUBLIC_IP: '<PUBLIC_IP_FE>',
    BE_PRIVATE_IP: '<PRIVATE_IP_BE>',
    KEY_PATH: '<duong-dan-den-file-key>',
    SRC_DIR: '<duong-dan-den-thu-muc-ma-nguon>'
  },
  steps: [
    {
      id: 'buoc-1',
      title: 'Tổng quan kiến trúc & Chuẩn bị',
      where: 'browser',
      whereLabel: 'AWS Console · Tổng quan',
      goal: 'Nắm luồng triển khai 3 tầng chuẩn AWS không cần Git, kiểm tra quota vCPU và chi phí trước khi dựng hạ tầng.',
      blocks: [
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Giới thiệu luồng triển khai (Region ap-southeast-1)',
          text:
            'Hướng dẫn này dùng trực tiếp mã nguồn ứng dụng **Todo + minh chứng ảnh** trong thư mục `ecs-alb-asg/` (Frontend Nginx tĩnh + Backend Python/FastAPI chạy bằng Docker trên **Ubuntu Server 24.04 LTS**), kết nối **RDS MySQL** (tùy chọn lưu ảnh trên **S3**) và triển khai chuẩn kiến trúc 3 tầng của AWS không cần Git:\n' +
            '• Sau khi tạo RDS, khởi chạy cả `bdu-fe-ec2` và `bdu-be-ec2` ở bước 6. Cài và kiểm tra ứng dụng trên cả hai máy ở bước 7.\n' +
            '• Bước 8, tạo `bdu-ami-be` và `bdu-ami-fe` liên tiếp. Trong lúc AWS tạo ảnh, làm bước 9 (IAM, S3 tùy chọn) và bước 10 (Target Group, ALB).\n' +
            '• Bước 11, kiểm tra cả hai AMI đã **Available**, dọn máy mẫu và tạo hai Launch Template. Bước 12, dùng Auto Scaling Group để chạy FE và BE trong các subnet riêng tư.\n' +
            'Quy ước đặt tên xuyên suốt bài: tiền tố `bdu-`, tầng Frontend dùng `fe`, tầng Backend dùng `be`, tầng Database dùng `db`.'
        },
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
            'Tầng FE: 2 EC2 Ubuntu chạy container `todo_frontend` (Nginx, cổng `80`) trong private subnets `bdu-fe-a`/`bdu-fe-b`, thuộc `bdu-asg-fe` nhân bản từ AMI `bdu-ami-fe`.',
            'Tầng BE: 2 EC2 Ubuntu chạy container `todo_backend` (FastAPI/Uvicorn, cổng `8000`) trong private subnets `bdu-be-a`/`bdu-be-b`, thuộc `bdu-asg-be` nhân bản từ AMI `bdu-ami-be`.',
            'RDS MySQL riêng tư (`bdu-db`) trong `bdu-db-a`/`bdu-db-b`; bản đầy đủ dùng Multi-AZ DB instance với một standby.',
            '1 NAT Gateway loại **Public, Zonal** (`bdu-nat-a`) trong `bdu-public-a` cho các máy FE và BE ở cả hai AZ đi ra Internet.',
            'Quản trị EC2 chạy thật qua **Systems Manager Session Manager** (không mở SSH, không cấp Public IP cho EC2 chạy thật).',
            'Tùy chọn: Amazon S3 bucket để backend nạp ảnh mẫu và cho phép đính kèm ảnh minh chứng.'
          ]
        },
        {
          type: 'list',
          ordered: true,
          title: 'Mục 0 — Chuẩn bị tài khoản, Quota và chi phí',
          items: [
            'Đăng nhập AWS Console bằng danh tính có quyền tạo VPC, EC2, AMI, ELB, Auto Scaling, RDS, IAM role (và S3/Secrets Manager nếu dùng); chọn Region **Singapore (`ap-southeast-1`)** ở góc trên.',
            'Nếu dùng AWS Academy/Learner Lab, các quyền IAM và dịch vụ có thể bị giới hạn. Dùng role/profile được môi trường học cấp khi đủ quyền; nếu gặp `AccessDenied`, liên hệ quản trị viên/phụ trách lab.',
            'Mở **Service Quotas → AWS services → Amazon EC2**, kiểm tra **Running On-Demand Standard (A, C, D, H, I, M, R, T, Z) instances**. Bốn máy `t3.micro` cần 8 vCPU; khi hai ASG mở rộng lên 4 máy mỗi tầng cần 16 vCPU. Máy mẫu và các máy khác đang chạy cũng dùng quota; kiểm tra phần còn trống trước khi tạo.',
            'Bài lab phát sinh phí cho EC2/EBS, AMI/Snapshot, ALB, NAT Gateway, public IPv4, RDS, CloudWatch Detailed Monitoring (và S3/Secrets Manager nếu bật). Nhớ dọn tài nguyên ở bước 16 sau khi học xong. IAM role và instance profile là tài nguyên toàn tài khoản; kiểm tra tên trước khi tạo hoặc xóa nếu đang dùng ở lab khác.',
            'Bản đầu chạy HTTP để kiểm tra bằng DNS của `bdu-alb-fe`, Security Group công khai chỉ cho phép IP của bạn. Bước 15 hướng dẫn HTTPS với tên miền.'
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
        'Đã đăng nhập AWS Console tại Region ap-southeast-1 (Singapore), kiểm tra đủ quota vCPU (tối thiểu 16 vCPU nếu thử scale-out lên 4 máy mỗi tầng) và chuẩn bị sẵn thư mục ecs-alb-asg trên máy cá nhân.'
      ],
      errors: []
    },
    {
      id: 'buoc-2',
      title: 'Tạo VPC và 8 Subnet',
      where: 'browser',
      whereLabel: 'AWS Console · VPC',
      goal: 'Tạo VPC `bdu-vpc` (`10.0.0.0/16`), bật DNS resolution/hostnames và chia 8 subnet cho 4 tầng trên 2 AZ.',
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
            ['IPv4 CIDR', '`10.0.0.0/16`']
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
            ['`bdu-public-a`', '`ap-southeast-1a`', '`10.0.0.0/24`', 'Public ALB (`bdu-alb-fe`) + NAT Gateway (`bdu-nat-a`)'],
            ['`bdu-public-b`', '`ap-southeast-1b`', '`10.0.1.0/24`', 'Public ALB (`bdu-alb-fe`)'],
            ['`bdu-fe-a`', '`ap-southeast-1a`', '`10.0.10.0/24`', 'Private EC2 FE AZ A'],
            ['`bdu-fe-b`', '`ap-southeast-1b`', '`10.0.11.0/24`', 'Private EC2 FE AZ B'],
            ['`bdu-be-a`', '`ap-southeast-1a`', '`10.0.20.0/24`', 'Private EC2 BE + Internal ALB (`bdu-alb-be`) AZ A'],
            ['`bdu-be-b`', '`ap-southeast-1b`', '`10.0.21.0/24`', 'Private EC2 BE + Internal ALB (`bdu-alb-be`) AZ B'],
            ['`bdu-db-a`', '`ap-southeast-1a`', '`10.0.30.0/24`', 'Private cô lập cho RDS AZ A'],
            ['`bdu-db-b`', '`ap-southeast-1b`', '`10.0.31.0/24`', 'Private cô lập cho RDS AZ B']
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
        'Điểm kiểm tra: Tám subnet đều thuộc bdu-vpc, không trùng CIDR, mỗi tầng có đúng 1 subnet ở ap-southeast-1a và 1 subnet ở ap-southeast-1b.'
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
          caption: 'Chờ `bdu-nat-a` chuyển sang **Available**. Ghi lại Elastic IP allocation ID để giải phóng ở bước 16.'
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
          title: 'Vì sao máy Private vẫn cài được Docker?',
          text: 'Nhờ `bdu-rt-private-a` trỏ về `bdu-nat-a`, máy BE nằm trong private subnet `bdu-be-a` có thể tự đi ra Internet (outbound) để chạy `apt`, cài Docker và tải Docker image mà không cần Public IP (theo chuẩn [AWS VPC NAT Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-example-private-subnets-nat.html)).'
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
      title: 'Tạo 5 Security Group & SG SSH tạm',
      where: 'browser',
      whereLabel: 'AWS Console · Security Groups',
      goal: 'Thiết lập tường lửa theo chuỗi tham chiếu từng tầng (Public ALB → FE → Internal ALB → BE :8000 → DB :3306) và tạo SG SSH tạm.',
      blocks: [
        {
          type: 'note',
          rich: true,
          title: '4.1 Tạo 5 Security Group chính thức trong bdu-vpc',
          text: 'Vào **VPC hoặc EC2 → Security Groups → Create security group**. Tạo trước cả năm SG chính thức trong `bdu-vpc`, sau đó chỉnh Inbound rule để tham chiếu SG của tầng đứng trước làm Source:'
        },
        {
          type: 'table',
          title: '5 Security Group chính thức',
          headers: ['Security Group', 'Inbound Type / Port', 'Source'],
          rows: [
            ['`bdu-sg-public-alb`', 'HTTP, TCP `80`', 'My IP — IP công khai của bạn/32'],
            ['`bdu-sg-fe`', 'HTTP, TCP `80`', '`bdu-sg-public-alb`'],
            ['`bdu-sg-internal-alb`', 'HTTP, TCP `80`', '`bdu-sg-fe`'],
            ['`bdu-sg-be`', '**Custom TCP, `8000`**', '`bdu-sg-internal-alb`'],
            ['`bdu-sg-db`', 'MySQL/Aurora, TCP `3306`', '`bdu-sg-be`']
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Lưu ý cổng Backend là 8000 (không phải 8080)',
          text: 'Mã nguồn `ecs-alb-asg/backend` (FastAPI/Uvicorn) lắng nghe ở cổng `8000`, nên `bdu-sg-be` phải mở **TCP `8000`** (không phải `8080`).'
        },
        {
          type: 'table',
          title: '4.2 Tạo thêm 1 Security Group SSH tạm (sẽ xóa ở bước 11)',
          headers: ['Security Group (tạm)', 'Inbound Type / Port', 'Source'],
          rows: [
            ['`bdu-sg-ssh-temp`', 'SSH, TCP `22`', 'My IP — IP công khai của bạn/32']
          ],
          caption: 'Dùng `scp`/`ssh` đẩy mã nguồn vào `bdu-fe-ec2` và sẽ xóa ở bước 11 sau khi đóng gói xong 2 AMI.'
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Quy tắc nhảy SSH tạm FE → BE và Outbound mặc định',
          text: 'Riêng ở bước dựng và cài BE mẫu (khi nhảy SSH/SCP từ FE mẫu sang BE private), ta sẽ mở tạm thêm 1 rule `SSH, TCP 22` từ `bdu-sg-fe` trên `bdu-sg-be`, rồi gỡ ở bước 11 sau khi tạo 2 AMI. Giữ Outbound mặc định (`Allow all IPv4`) trên tất cả SG để EC2 cài Docker, tải image, chạy Session Manager và kết nối S3/RDS.'
        }
      ],
      explain: [
        'Tham chiếu Source bằng Security Group ID giúp dù Auto Scaling tạo thêm hay thay thế EC2 với IP mới thì quyền kết nối giữa các tầng vẫn tự động khớp mà không cần sửa rule.'
      ],
      expect: [
        'Có đủ 5 SG chính thức và 1 SG tạm bdu-sg-ssh-temp trong bdu-vpc; bdu-sg-be mở Custom TCP 8000 từ bdu-sg-internal-alb.'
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
            'Chọn 2 AZ đã dùng (`ap-southeast-1a`, `ap-southeast-1b`) và đúng 2 subnet `bdu-db-a`, `bdu-db-b` → bấm **Create**.'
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
            ['Credentials management', '**Self managed** (tự đặt mật khẩu dễ điền vào `backend/.env`) hoặc **Managed in AWS Secrets Manager**'],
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
            ['Initial database name (trong Additional configuration)', '`appdb`'],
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
                'Nếu chọn **Managed in AWS Secrets Manager**: trong **Connectivity & security**, chọn **View in Secrets Manager** cạnh Master credentials ARN (hoặc mở Secrets Manager tại Singapore và chọn secret `rds!db-...`) → bấm **Retrieve secret value** để xem `username` và `password` điền vào `backend/.env`.'
              ]
            },
            '**Database name**: `appdb` (nếu lỡ quên tạo ở Additional configuration, mã nguồn `backend/main.py` cũng có sẵn hàm `ensure_database()` tự chạy `CREATE DATABASE IF NOT EXISTS`).'
          ]
        },
        {
          type: 'quick-vars',
          title: 'Điền nhanh thông số RDS của bạn (tùy chọn)',
          hint: 'Điền Endpoint và Username vào đây để file backend/.env ở bước 7 tự điền sẵn (mật khẩu RDS không nhập trên web để đảm bảo an toàn).',
          fields: [
            {
              key: 'RDS_HOST',
              label: 'RDS Endpoint (DB_HOST)',
              placeholder: 'bdu-db.xxxxxx.ap-southeast-1.rds.amazonaws.com',
              hint: 'Chỉ lấy hostname, không kèm http:// hay :3306.'
            },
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
        'RDS bdu-db đạt trạng thái Available, có Endpoint và tài khoản quản trị (admin / appdb).'
      ],
      errors: []
    },
    {
      id: 'buoc-6',
      title: 'Tạo Key Pair và 2 EC2 mẫu (bdu-fe-ec2, bdu-be-ec2)',
      where: 'browser',
      whereLabel: 'AWS Console · EC2',
      goal: 'Tạo `bdu-key.pem`, dựng máy mẫu FE tạm ở `bdu-public-a` và máy mẫu BE trong private subnet `bdu-be-a`.',
      blocks: [
        {
          type: 'list',
          ordered: true,
          title: 'Từ hai EC2 mẫu đến hai Auto Scaling Group',
          items: [
            'Bước 6 (bước này): tạo `bdu-key.pem`, dựng `bdu-fe-ec2` ở `bdu-public-a` và `bdu-be-ec2` **ngay trong private subnet `bdu-be-a`** (đi Internet qua `bdu-nat-a`).',
            'Bước 7: `scp` mã nguồn lên FE → nhảy `scp`/`ssh` sang BE cài Docker + Backend + test `/api/todos` → `exit` về FE → **xóa sạch `~/bdu-key.pem` và `~/backend` trên FE** → cài Docker và kiểm tra trang chủ FE.',
            'Bước 8: tạo cả hai AMI `bdu-ami-be` và `bdu-ami-fe`. Giữ lại cả hai máy mẫu cho tới khi kiểm tra ảnh ở bước 11.',
            'Bước 9–10: tạo IAM role, S3 nếu dùng, Target Group và ALB trong lúc chờ hai AMI.',
            'Bước 11–12: dọn máy mẫu và SSH tạm, tạo 2 Launch Template (`bdu-lt-be`, `bdu-lt-fe`) rồi tạo 2 Auto Scaling Group (`bdu-asg-be`, `bdu-asg-fe`).'
          ]
        },
        {
          type: 'list',
          title: '6.1 Tạo Key Pair cho SSH/SCP (EC2 → Key pairs → Create key pair)',
          items: [
            'Name: `bdu-key`',
            'Key pair type: `RSA`',
            'Private key file format: `.pem`',
            'Bấm **Create key pair**, lưu file `bdu-key.pem` về máy (ví dụ `C:\\Users\\<TenBan>\\Downloads\\bdu-key.pem`).'
          ]
        },
        {
          type: 'table',
          title: '6.2 Tạo máy Ubuntu FE mẫu (bdu-fe-ec2) ở bdu-public-a',
          headers: ['Trường', 'Giá trị'],
          rows: [
            ['Name', '`bdu-fe-ec2`'],
            ['AMI', '**Ubuntu Server 24.04 LTS (HVM), SSD Volume Type (64-bit x86)**'],
            ['Instance type', '`t3.micro`'],
            ['Key pair', '`bdu-key`'],
            ['VPC', '`bdu-vpc`'],
            ['Subnet', '`bdu-public-a` (đặt tạm ở public subnet để nhận `scp` từ máy tính cá nhân)'],
            ['Auto-assign public IP', '**Enable**'],
            ['Security groups', 'Chọn **cả 2 SG**: `bdu-sg-ssh-temp` (để `scp`/`ssh`) **và `bdu-sg-fe`** (để SSH sang BE theo rule ở mục 6.3)'],
            ['Storage (Root EBS)', '`15` GiB `gp3`'],
            ['Advanced details → IAM instance profile', '**None** (gắn role cho máy chạy thật ở bước 11)'],
            ['Metadata version', 'V2 only (IMDSv2 required)']
          ],
          caption: 'Trong Quick Start → Ubuntu, chọn rõ **24.04 LTS** trong danh sách AMI. Kiểm tra subnet, Public IP và SG rồi bấm **Launch instance**. Trong lúc FE khởi động, làm ngay mục 6.3 và 6.4 để tạo BE.'
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: '6.3 Mở tạm quyền SSH cho FE vào bdu-sg-be trước khi tạo BE mẫu',
          text: 'Vào **Security Groups → `bdu-sg-be` → Edit inbound rules → Add rule**: Type `SSH`, Port `22`, Source = `bdu-sg-fe` → **Save rules**. (Ta sẽ xóa rule tạm này ở bước 11 sau khi tạo xong 2 AMI.)'
        },
        {
          type: 'table',
          title: '6.4 Tạo máy Ubuntu BE mẫu (bdu-be-ec2) ngay trong Private Subnet bdu-be-a',
          headers: ['Trường', 'Giá trị'],
          rows: [
            ['Name', '`bdu-be-ec2`'],
            ['AMI', '**Ubuntu Server 24.04 LTS (HVM), SSD Volume Type (64-bit x86)**'],
            ['Instance type', '`t3.micro`'],
            ['Key pair', '`bdu-key`'],
            ['VPC', '`bdu-vpc`'],
            ['Subnet', '`bdu-be-a` (Private subnet — đi Internet qua `bdu-nat-a`)'],
            ['Auto-assign public IP', '**Disable**'],
            ['Security group', 'Existing → `bdu-sg-be`'],
            ['Storage (Root EBS)', '`15` GiB `gp3`'],
            ['Advanced details → IAM instance profile', '**None** (gắn role cho máy chạy thật ở bước 11)'],
            ['Metadata version', 'V2 only (IMDSv2 required)']
          ],
          caption: 'Bấm **Launch instance**. Khi cả hai máy đều **Running**, lấy **Public IPv4 address** của `bdu-fe-ec2` và **Private IPv4 address** của `bdu-be-ec2` (dạng `10.0.20.x`).'
        },
        {
          type: 'quick-vars',
          title: 'Điền nhanh IP của 2 máy mẫu (tùy chọn)',
          hint: 'Dùng để điền sẵn vào toàn bộ lệnh scp/ssh ở bước 7.',
          fields: [
            {
              key: 'FE_PUBLIC_IP',
              label: 'Public IPv4 của bdu-fe-ec2',
              placeholder: '13.212.xxx.xxx'
            },
            {
              key: 'BE_PRIVATE_IP',
              label: 'Private IPv4 của bdu-be-ec2',
              placeholder: '10.0.20.xxx'
            }
          ]
        }
      ],
      explain: [
        'BE dùng đường ra Internet qua bdu-nat-a. FE có Public IP tạm để bạn chuyển mã nguồn. Các máy FE do Auto Scaling tạo sau này sẽ nằm trong subnet riêng tư.'
      ],
      expect: [
        'Cả bdu-fe-ec2 (có Public IP) và bdu-be-ec2 (chỉ có Private IP 10.0.20.x) đều đang Running.'
      ],
      errors: []
    },
    {
      id: 'buoc-7',
      title: 'Cài đặt Backend & Frontend trên 2 EC2 mẫu',
      where: 'local',
      whereLabel: 'Terminal · Local → FE → BE',
      goal: 'Chép mã nguồn lên FE, nhảy SSH sang BE cài Docker + Backend, xóa dấu vết BE/key trên FE rồi cài và kiểm tra trang chủ FE trước khi tạo AMI.',
      blocks: [
        {
          type: 'quick-vars',
          title: 'Điền nhanh đường dẫn & thông số kết nối (tùy chọn)',
          hint: 'Nhập đường dẫn file bdu-key.pem, thư mục ecs-alb-asg, IP của hai máy và thông tin RDS để copy lệnh/cấu hình trực tiếp cho cả Backend và Frontend (lệnh không lưu mật khẩu RDS).',
          fields: [
            {
              key: 'KEY_PATH',
              label: 'Đường dẫn đến file key (.pem)',
              placeholder: 'C:\\Users\\TenBan\\Downloads\\bdu-key.pem'
            },
            {
              key: 'SRC_DIR',
              label: 'Đường dẫn đến thư mục ecs-alb-asg',
              placeholder: 'C:\\BDU\\ecs-alb-asg'
            },
            {
              key: 'FE_PUBLIC_IP',
              label: 'Public IPv4 của bdu-fe-ec2',
              placeholder: '13.212.xxx.xxx'
            },
            {
              key: 'BE_PRIVATE_IP',
              label: 'Private IPv4 của bdu-be-ec2',
              placeholder: '10.0.20.xxx'
            },
            {
              key: 'RDS_HOST',
              label: 'RDS Endpoint (DB_HOST)',
              placeholder: 'bdu-db.xxxxxx.ap-southeast-1.rds.amazonaws.com'
            },
            {
              key: 'DB_USER',
              label: 'Master username (DB_USER)',
              placeholder: 'admin'
            }
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: '7.1 Đối chiếu IP và kiểm tra file ẩn trước khi chép mã nguồn',
          text: 'SSH từ máy cá nhân vào FE qua `{{FE_PUBLIC_IP}}`, rồi từ FE sang BE qua `{{BE_PRIVATE_IP}}`. Nếu còn thấy dấu <...>, điền thông tin ở trên hoặc thay trực tiếp trong lệnh. Trước khi sao chép, kiểm tra hai thư mục nguồn (`frontend` và `backend`): `scp -r` cũng sao chép cả file ẩn như `.env`, vì vậy hãy tránh mang theo khóa hay bí mật của môi trường khác (với mã nguồn mẫu có sẵn `.env`, ta sẽ mở kiểm tra và sửa lại trực tiếp trên từng máy ở bên dưới).'
        },
        {
          type: 'code-tabs',
          title: 'Bước A — Phân quyền key, chép frontend + backend + key lên FE và SSH vào FE',
          tabs: [
            {
              id: 'win-cmd',
              label: 'Windows · CMD',
              noteTone: 'info',
              note:
                'Hai lệnh `icacls` bên dưới dùng để phân quyền chứng thực file khóa `.pem` dành riêng cho người dùng **Windows chạy bằng `CMD`** (biến `%username%` là cú pháp của CMD). **Nếu bạn dùng Git Bash thì chuyển sang tab Git Bash / macOS / Linux bên cạnh** — không chạy 2 lệnh `icacls` này.',
              code: {
                lang: 'cmd',
                label: 'Máy local · Windows CMD → Chép code & SSH vào FE',
                copyLabel: 'Sao chép lệnh CMD',
                text:
                  'icacls "{{KEY_PATH}}" /inheritance:r\n' +
                  'icacls "{{KEY_PATH}}" /grant:r "%username%":"(R)"\n\n' +
                  'scp -i "{{KEY_PATH}}" -r "{{SRC_DIR}}\\frontend" "{{SRC_DIR}}\\backend" "{{KEY_PATH}}" ubuntu@{{FE_PUBLIC_IP}}:/home/ubuntu/\n' +
                  'ssh -i "{{KEY_PATH}}" ubuntu@{{FE_PUBLIC_IP}}'
              }
            },
            {
              id: 'unix-bash',
              label: 'Git Bash / macOS / Linux',
              noteTone: 'info',
              note: 'Chạy trên Git Bash (Windows), macOS Terminal hoặc Linux Terminal (không chạy 2 lệnh `icacls`).',
              code: {
                lang: 'bash',
                label: 'Máy local · Git Bash / macOS / Linux → Chép code & SSH vào FE',
                copyLabel: 'Sao chép lệnh Bash',
                text:
                  'chmod 400 "{{KEY_PATH}}"\n' +
                  'scp -i "{{KEY_PATH}}" -r "{{SRC_DIR}}/frontend" "{{SRC_DIR}}/backend" "{{KEY_PATH}}" ubuntu@{{FE_PUBLIC_IP}}:/home/ubuntu/\n' +
                  'ssh -i "{{KEY_PATH}}" ubuntu@{{FE_PUBLIC_IP}}'
              }
            }
          ]
        },
        {
          type: 'troubleshoot',
          title: '+ Gặp hỏi xác nhận host hoặc lỗi Permissions are too open?',
          blocks: [
            {
              type: 'note',
              rich: true,
              text: 'Nếu lần đầu kết nối hiện `Are you sure you want to continue connecting (yes/no)?`, gõ `yes` rồi nhấn Enter. Nếu Windows báo lỗi *Permissions are too open*, hãy mở **CMD** chạy đúng 2 lệnh `icacls` ở tab Windows CMD (hoặc chuột phải file `.pem` → **Properties → Security → Advanced → Disable inheritance** → chỉ giữ lại user Windows hiện tại với quyền Read).'
            }
          ]
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Bước B · Trong SSH của bdu-fe-ec2 → Chép backend sang Private IP BE & SSH sang BE',
          text:
            'chmod 400 ~/bdu-key.pem\n' +
            'scp -i ~/bdu-key.pem -r ~/backend ubuntu@{{BE_PRIVATE_IP}}:/home/ubuntu/\n' +
            'ssh -i ~/bdu-key.pem ubuntu@{{BE_PRIVATE_IP}}'
        },
        {
          type: 'note',
          rich: true,
          title: '7.2 Cài Docker & Backend trên bdu-be-ec2 (qua NAT Gateway)',
          text: 'Lúc này bạn đang ở trong terminal của `bdu-be-ec2` (private subnet `bdu-be-a`). Chạy cài Docker CE và Docker Compose từ kho chính thức của Docker (traffic đi ra Internet qua `bdu-nat-a`, tránh lỗi `503` từ mirror Ubuntu EC2):'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-be-ec2 · Cài Docker CE & Docker Compose',
          text:
            'sudo apt update\n' +
            'sudo apt install -y ca-certificates curl\n' +
            'sudo install -m 0755 -d /etc/apt/keyrings\n' +
            'sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc\n' +
            'sudo chmod a+r /etc/apt/keyrings/docker.asc\n' +
            'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null\n' +
            'sudo apt update\n' +
            'sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin\n' +
            'sudo systemctl enable --now docker\n' +
            'sudo usermod -aG docker "$USER"\n' +
            'sudo docker --version\n' +
            'sudo docker compose version'
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Lưu ý bảo mật DB_PASSWORD và cấu trúc thư mục backend/',
          text:
            'Backend ghép `DB_PASSWORD` trực tiếp vào URL MySQL. Với mật khẩu có ký tự đặc biệt, dùng bước mã hóa `python3` ngay dưới khi đã tạo `.env`; không đưa mật khẩu vào lịch sử lệnh. File `.env` và mật khẩu vẫn nằm trong AMI/snapshot BE, vì vậy chỉ cấp quyền truy cập cho người được phép. Nếu Secrets Manager tự xoay mật khẩu, `.env` không tự cập nhật: phải cập nhật cấu hình và tạo AMI mới.\n' +
            'Hướng dẫn dưới đây áp dụng trực tiếp cho thư mục mã nguồn mẫu có sẵn (`~/backend`). Nếu dùng dự án khác, hãy đi vào đúng thư mục chứa file cấu hình tương ứng của dự án đó.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-be-ec2 · Mở thư mục backend và chỉnh sửa .env',
          text:
            'cd ~/backend\n' +
            'ls -la\n' +
            'nano .env',
          caption: 'Nếu `ls -la` chỉ thấy `.env.example` mà chưa có `.env`, chạy `cp .env.example .env` trước rồi mới chạy `nano .env`.'
        },
        {
          type: 'code',
          lang: 'dotenv',
          label: 'Nội dung ~/backend/.env trên máy mẫu (luôn để trống S3_BUCKET, bật S3 ở bước 11 nếu cần)',
          copyLabel: 'Sao chép .env',
          text:
            'DB_HOST={{RDS_HOST}}\n' +
            'DB_PORT=3306\n' +
            'DB_NAME=appdb\n' +
            'DB_USER={{DB_USER}}\n' +
            'DB_PASSWORD=<MASTER_PASSWORD>\n\n' +
            'S3_BUCKET=\n' +
            'AWS_REGION=ap-southeast-1',
          caption: 'Lưu và thoát `nano`: nhấn `Ctrl + O` → `Enter` để lưu, sau đó `Ctrl + X` để thoát.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-be-ec2 · Giới hạn quyền đọc file .env',
          text: 'chmod 600 .env'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Chỉ chạy nếu mật khẩu RDS có ký tự đặc biệt (URL-encode an toàn)',
          text: 'python3 -c \'import getpass, pathlib, urllib.parse; p=getpass.getpass("Mật khẩu RDS: "); f=pathlib.Path(".env"); lines=f.read_text().splitlines(); f.write_text("\\n".join("DB_PASSWORD="+urllib.parse.quote(p, safe="") if x.startswith("DB_PASSWORD=") else x for x in lines)+"\\n"); f.chmod(0o600)\'',
          caption: 'Để `DB_PASSWORD` bất kỳ trong `.env` rồi chạy lệnh trên và nhập **mật khẩu gốc** khi được hỏi; lệnh sẽ ghi giá trị đã URL-encode vào `.env`.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-be-ec2 · Build và chạy container Backend',
          text:
            'sudo docker compose up -d --build\n' +
            'sudo docker ps\n' +
            'sudo docker update --restart unless-stopped todo_backend\n' +
            'sudo docker logs todo_backend --tail 50'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-be-ec2 · Kiểm tra cục bộ API và RDS',
          text:
            'curl -i http://127.0.0.1:8000/api/health\n' +
            'curl -i http://127.0.0.1:8000/api/todos\n' +
            'systemctl is-enabled docker',
          caption: 'Kết quả đạt: `/api/health` trả `HTTP/1.1 200 OK` (`{"status":"ok"}`), `/api/todos` trả `HTTP/1.1 200 OK` cùng 10 bài lab mẫu, và `systemctl is-enabled docker` trả `enabled`.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-be-ec2 · Thoát quay lại cửa sổ bdu-fe-ec2',
          text: 'exit'
        },
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: '7.3 Bảo mật: Xóa sạch bdu-key.pem và ~/backend trên bdu-fe-ec2',
          text: 'Sau khi gõ `exit`, bạn đã quay về cửa sổ SSH của `bdu-fe-ec2`. Chạy ngay khối lệnh dưới để xóa sạch private key và mã Backend trước khi cài Frontend hay đóng gói AMI `bdu-ami-fe`, bảo đảm máy Frontend không giữ bất kỳ khóa hay thông tin kết nối RDS nào.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-fe-ec2 · Xóa sạch key và mã Backend',
          text:
            'rm -f ~/bdu-key.pem\n' +
            'rm -rf ~/backend\n' +
            'ls -la ~'
        },
        {
          type: 'note',
          rich: true,
          title: '7.4 Cài Docker & Frontend trên bdu-fe-ec2',
          text: 'Nếu vẫn đang mở cửa sổ SSH của `bdu-fe-ec2`, bỏ qua lệnh SSH lại bên dưới và chạy thẳng khối cài Docker. Nếu đã lỡ đóng cửa sổ SSH trước đó, dùng lệnh SSH lại vào `bdu-fe-ec2`.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Chỉ dùng nếu đã đóng SSH · Kết nối lại bdu-fe-ec2',
          text: 'ssh -i "{{KEY_PATH}}" ubuntu@{{FE_PUBLIC_IP}}'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-fe-ec2 · Cài Docker CE & Docker Compose',
          text:
            'sudo apt update\n' +
            'sudo apt install -y ca-certificates curl\n' +
            'sudo install -m 0755 -d /etc/apt/keyrings\n' +
            'sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc\n' +
            'sudo chmod a+r /etc/apt/keyrings/docker.asc\n' +
            'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null\n' +
            'sudo apt update\n' +
            'sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin\n' +
            'sudo systemctl enable --now docker\n' +
            'sudo usermod -aG docker "$USER"\n' +
            'sudo docker --version\n' +
            'sudo docker compose version'
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Cấu hình ~/frontend/.env',
          text: 'Hướng dẫn dưới áp dụng trực tiếp cho thư mục mã nguồn mẫu có sẵn (`~/frontend`). Vào thư mục `~/frontend`, kiểm tra file `.env` rồi mở chỉnh sửa bằng `nano`:'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-fe-ec2 · Mở ~/frontend/.env',
          text:
            'cd ~/frontend\n' +
            'ls -la\n' +
            'nano .env',
          caption: 'Nếu `ls -la` chỉ thấy `.env.example` mà chưa có `.env`, chạy `cp .env.example .env` trước rồi mới chạy `nano .env`.'
        },
        {
          type: 'code',
          lang: 'dotenv',
          label: 'Nội dung cần điền trong ~/frontend/.env',
          copyLabel: 'Sao chép .env',
          text:
            'BACKEND_URL=http://127.0.0.1:8000\n' +
            'API_CACHE_SECONDS=0',
          caption: 'Đây là địa chỉ tạm để kiểm tra trang tĩnh. Lưu bằng `Ctrl + O` → `Enter` → `Ctrl + X`. Bước 11 sẽ ghi DNS thật của ALB nội bộ khi khởi chạy từng máy FE.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Trên bdu-fe-ec2 · Build và chạy container Frontend (cổng 80:80)',
          text:
            'sudo docker compose up -d --build\n' +
            'sudo docker ps\n' +
            'sudo docker logs todo_frontend --tail 30',
          caption: 'FE chưa kết nối với BE nên log có thể cảnh báo không gọi được `/api/todos`. Chỉ kiểm tra trang chủ lúc này. Bước 14 sẽ kiểm tra API qua cả hai ALB.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: '7.5 Trên bdu-fe-ec2 · Kiểm tra Frontend cục bộ trước khi đóng gói AMI',
          text:
            'curl -I http://127.0.0.1/\n' +
            'systemctl is-enabled docker\n' +
            'ls -la ~',
          caption: 'Kết quả đạt: `curl -I http://127.0.0.1/` trả `HTTP/1.1 200 OK`, `systemctl is-enabled docker` trả `enabled`, và `ls -la ~` chỉ còn thư mục `frontend` (không còn `bdu-key.pem` hay `backend`). Kiểm tra `/api/health` và `/api/todos` qua ALB sẽ thực hiện ở bước 14 sau khi dựng xong cả 2 ASG.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: '7.6 Trên bdu-fe-ec2 · Gỡ container dùng địa chỉ tạm, giữ Docker image cho AMI',
          text: 'cd ~/frontend && sudo docker compose down\nsudo docker image ls\nexit',
          caption: 'Lệnh `down` gỡ container FE nhưng giữ image để khởi động lại bằng DNS thật ở bước 11. Giữ nguyên container BE với `restart: unless-stopped` để Docker tự chạy BE từ AMI.'
        }
      ],
      explain: [
        'Máy BE đã kết nối RDS. Máy FE chỉ cần có Docker image và mã nguồn sạch để tạo AMI trước khi có ALB.'
      ],
      expect: [
        'BE trả 200 cho /api/health và /api/todos. Trang chủ FE đã trả 200 trước khi dừng container. Cả hai máy bật Docker lúc khởi động và FE không còn bdu-key.pem hay ~/backend.'
      ],
      errors: [
        {
          symptom: 'bdu-be-ec2 không chạy được apt update hoặc lỗi 503 từ ec2.archive.ubuntu.com.',
          cause: 'Route table private chưa trỏ NAT Gateway, hoặc mirror Ubuntu theo Region EC2 gặp sự cố tạm thời.',
          fix: 'Kiểm tra bdu-be-a gắn bdu-rt-private-a (0.0.0.0/0 → bdu-nat-a). Nếu lỗi 503 khi cài ca-certificates/curl, chạy sudo apt update && sudo apt install -y --fix-missing ca-certificates curl hoặc đổi mirror trong /etc/apt/sources.list.d/ubuntu.sources sang archive.ubuntu.com.'
        }
      ]
    },
    {
      id: 'buoc-8',
      title: 'Tạo 2 AMI (bdu-ami-be & bdu-ami-fe)',
      where: 'browser',
      whereLabel: 'AWS Console · EC2 & AMIs',
      goal: 'Gửi cả hai yêu cầu tạo AMI liên tiếp rồi chuyển ngay sang IAM và ALB trong lúc AWS xử lý.',
      blocks: [
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Kiểm tra nhanh trước khi chụp AMI',
          text: 'Đảm bảo ở bước 7 bạn đã thấy `bdu-be-ec2` trả `200 OK` cho `/api/todos`, `bdu-fe-ec2` trả `200 OK` cho `http://127.0.0.1/` trước khi chạy `docker compose down`, đã xóa `~/bdu-key.pem` + `~/backend` trên FE, và cả 2 máy đều có `systemctl is-enabled docker` trả về `enabled`.'
        },
        {
          type: 'table',
          title: '8.1 Tạo 2 AMI trong EC2 → Instances (Actions → Image and templates → Create image)',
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
          title: '8.2 Chuyển ngay sang bước 9 khi đã gửi cả hai yêu cầu',
          text: 'Bấm **Create image** cho `bdu-be-ec2` rồi làm ngay cho `bdu-fe-ec2`. Mở **EC2 → AMIs → Owned by me** và ghi lại ID theo tên của từng ảnh. Khi cả hai đã hiện **Pending** hoặc **Available**, giữ nguyên hai EC2 mẫu và làm tiếp bước 9–10. Nếu ảnh nào **Failed**, xem nguyên nhân và tạo lại ảnh đó từ máy mẫu tương ứng.'
        }
      ],
      explain: [
        'AWS tạo AMI ở chế độ nền. Bạn có thể chuẩn bị IAM và ALB ngay vì hai bước này chưa dùng AMI.'
      ],
      expect: [
        'Đã ghi lại hai AMI ID khác nhau cho bdu-ami-be và bdu-ami-fe. Chưa terminate máy mẫu.'
      ],
      errors: []
    },
    {
      id: 'buoc-9',
      title: 'Tạo IAM Role cho EC2 & S3 tùy chọn',
      where: 'browser',
      whereLabel: 'AWS Console · IAM & S3',
      goal: 'Trong lúc AWS tạo hai AMI, tạo `bdu-fe-role` và `bdu-be-role` gắn AmazonSSMManagedInstanceCore để quản trị qua Session Manager (và cấp quyền S3 nếu bật tính năng ảnh).',
      blocks: [
        {
          type: 'note',
          rich: true,
          title: '9.1 Tạo FE role (bdu-fe-role)',
          text: '**IAM → Roles → Create role → AWS service → EC2**. Attach policy `AmazonSSMManagedInstanceCore`, đặt tên `bdu-fe-role`, bấm tạo role.'
        },
        {
          type: 'list',
          title: '9.2 Tạo BE role (bdu-be-role) và cấu hình S3 tùy chọn',
          intro: 'Tạo role tương tự cho EC2, đặt tên `bdu-be-role`, attach `AmazonSSMManagedInstanceCore`. Sau đó chọn 1 trong 2 nhánh:',
          items: [
            '**Nếu KHÔNG dùng tính năng ảnh S3**: bạn chỉ cần `AmazonSSMManagedInstanceCore` là đủ (giữ trống User data của `bdu-lt-be` ở bước 11).',
            {
              text: '**Nếu CÓ dùng S3 lưu ảnh minh chứng**:',
              subitems: [
                'Tạo một S3 bucket riêng ở Region **Singapore (`ap-southeast-1`)**, ví dụ `bdu-todo-images-<so-ngau-nhien>` (giữ nguyên **Block all public access** bật — backend tự tạo Presigned URL an toàn để trình duyệt xem ảnh).',
                'Mở role `bdu-be-role` → **Permissions → Add permissions → Create inline policy → JSON**, thay `<TEN_BUCKET>` (hoặc nhập tên bucket vào ô bên dưới để tự thay sẵn) rồi lưu policy với tên `bdu-be-s3-images`.'
              ]
            }
          ]
        },
        {
          type: 'quick-vars',
          title: 'Điền tên S3 Bucket nếu có dùng tính năng ảnh (tùy chọn)',
          hint: 'Nhập tên bucket để JSON inline policy và User data của bdu-lt-be ở bước 11 tự điền sẵn. Bỏ trống nếu không dùng S3.',
          fields: [
            {
              key: 'S3_BUCKET',
              label: 'Tên S3 Bucket (S3_BUCKET)',
              placeholder: 'bdu-todo-images-123456'
            }
          ]
        },
        {
          type: 'code',
          lang: 'json',
          label: 'IAM Inline Policy · bdu-be-s3-images',
          copyLabel: 'Sao chép JSON',
          text:
            '{\n' +
            '  "Version": "2012-10-17",\n' +
            '  "Statement": [\n' +
            '    {\n' +
            '      "Sid": "ListDedicatedBucket",\n' +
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
            '      "Resource": "arn:aws:s3:::{{S3_BUCKET}}/anh/*"\n' +
            '    }\n' +
            '  ]\n' +
            '}'
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Giải thích quyền S3 và Secrets Manager',
          text:
            'Policy trên cho role liệt kê **tên object trong toàn bộ bucket**, còn đọc/ghi/xóa object chỉ trong `anh/`; vì vậy dùng bucket riêng cho lab. Backend dùng `HeadObject` khi seed: nếu object chưa tồn tại mà thiếu `s3:ListBucket`, S3 có thể trả 403 thay vì 404, khiến seed dừng (xem [HeadObject permissions](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html)). Khi dùng SSE-KMS với khóa do khách hàng quản lý, cần cấp thêm quyền KMS phù hợp.\n' +
            'Backend đọc DB từ `.env`, không tự gọi Secrets Manager và không tự cập nhật khi secret xoay vòng.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Tham khảo (tùy chọn) · Sinh policy từ mã nguồn rồi rà soát giới hạn ARN',
          copyLabel: 'Sao chép lệnh',
          text: 'uvx iam-policy-autopilot@latest generate-policies ecs-alb-asg/backend/main.py --region ap-southeast-1 --service-hints s3 --pretty',
          caption: 'Kết quả tạo tự động có thể gồm quyền rộng hơn nhu cầu lab; luôn rà soát và giới hạn ARN theo bucket riêng trước khi dùng.'
        }
      ],
      explain: [
        'Gắn AmazonSSMManagedInstanceCore cho cả FE và BE giúp bạn mở terminal trực tiếp trên trình duyệt qua SSM Session Manager mà không cần mở cổng SSH 22 trên các máy chạy thật.'
      ],
      expect: [
        'Có đủ 2 IAM role bdu-fe-role và bdu-be-role (có thêm inline policy bdu-be-s3-images và bucket S3 nếu dùng tính năng ảnh).'
      ],
      errors: []
    },
    {
      id: 'buoc-10',
      title: 'Tạo Target Group và 2 ALB',
      where: 'browser',
      whereLabel: 'AWS Console · Load Balancing',
      goal: 'Tạo Target Group `bdu-tg-be` (:8000), `bdu-tg-fe` (:80), Internal ALB `bdu-alb-be` và Internet-facing ALB `bdu-alb-fe`.',
      blocks: [
        {
          type: 'note',
          rich: true,
          title: '10.1 Tạo 2 Target Group (EC2 → Target Groups → Create target group)',
          text: 'Tạo từng nhóm theo bảng (Target type `Instances`, VPC `bdu-vpc`; ở bước Register targets chưa chọn máy nào, bấm **Next**, kiểm tra **Review and create** rồi **Create target group**; chỉ thay các trường trong bảng, còn lại giữ mặc định):'
        },
        {
          type: 'table',
          title: 'Cấu hình Target Group BE và FE',
          headers: ['Trường', 'BE (Backend)', 'FE (Frontend)'],
          rows: [
            ['Name', '`bdu-tg-be`', '`bdu-tg-fe`'],
            ['Port', '**`8000`**', '**`80`**'],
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
            '• Backend (`ecs-alb-asg/backend/main.py`) chạy cổng `8000` và health check path là `/api/health` (không truy vấn DB/S3 sau khi ứng dụng khởi động). Khi khởi động, backend vẫn cần kết nối DB thành công trước khi phục vụ health check.\n' +
            '• Frontend (`ecs-alb-asg/frontend/nginx.conf`) không có route `/health`, nên health check path của `bdu-tg-fe` là `/`.'
        },
        {
          type: 'table',
          title: '10.2 Tạo 2 ALB (EC2 → Load Balancers → Create load balancer → Application Load Balancer)',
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
          hint: 'Dán DNS name của bdu-alb-be (internal-bdu-alb-be-...elb.amazonaws.com) và bdu-alb-fe để tự điền vào User data của bdu-lt-fe (bước 11) và URL kiểm thử (bước 14).',
          fields: [
            {
              key: 'ALB_BE_DNS',
              label: 'DNS của ALB nội bộ (bdu-alb-be)',
              placeholder: 'internal-bdu-alb-be-123456.ap-southeast-1.elb.amazonaws.com'
            },
            {
              key: 'ALB_FE_DNS',
              label: 'DNS của ALB công khai (bdu-alb-fe)',
              placeholder: 'bdu-alb-fe-123456.ap-southeast-1.elb.amazonaws.com'
            }
          ]
        }
      ],
      explain: [
        'Tất cả các máy FE và BE chạy thật sau này đều nhận lưu lượng thông qua hai Target Group này nên chưa cần register target thủ công.'
      ],
      expect: [
        'Cả bdu-alb-be và bdu-alb-fe ở trạng thái Active và đã ghi lại DNS name của cả hai.'
      ],
      errors: []
    },
    {
      id: 'buoc-11',
      title: 'Kiểm tra AMI, dọn máy mẫu và tạo 2 Launch Template',
      where: 'browser',
      whereLabel: 'AWS Console · Launch Templates',
      goal: 'Kiểm tra cả hai AMI, dọn EC2 mẫu và SSH tạm rồi tạo `bdu-lt-be` và `bdu-lt-fe` với cấu hình chạy thật.',
      blocks: [
        {
          type: 'list',
          ordered: true,
          title: '11.1 Chỉ dọn máy mẫu khi cả hai AMI đã Available',
          items: [
            'Mở **EC2 → AMIs → Owned by me**, đối chiếu hai ID ở bước 8. Nếu còn **Pending**, chờ tại đây. Nếu **Failed**, giữ máy nguồn và tạo lại ảnh bị lỗi. Chỉ tiếp tục khi cả `bdu-ami-fe` và `bdu-ami-be` đều **Available**.',
            'Trong **EC2 → Instances**, chọn đúng `bdu-fe-ec2` và `bdu-be-ec2` rồi **Terminate** cả hai.',
            'Trong `bdu-sg-be`, gỡ rule SSH cổng `22` có nguồn `bdu-sg-fe`. Khi hai máy đã **Terminated**, xóa `bdu-sg-ssh-temp`. Giữ các rule HTTP và cổng `8000` của ứng dụng.'
          ]
        },
        {
          type: 'quick-vars',
          title: 'Kiểm tra thông số trước khi sao chép User data',
          hint: 'Điền DNS nội bộ từ bước 10. Chỉ nhập tên bucket nếu đã cấp quyền ở bước 9. Thay mọi giá trị trong dấu <...> trước khi dán vào AWS.',
          fields: [
            { key: 'ALB_BE_DNS', label: 'DNS của ALB nội bộ (bdu-alb-be)', placeholder: 'internal-bdu-alb-be-123456.ap-southeast-1.elb.amazonaws.com' },
            { key: 'S3_BUCKET', label: 'Tên S3 Bucket (bỏ trống nếu không dùng)', placeholder: 'bdu-todo-images-123456' }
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
            ['Detailed CloudWatch monitoring', '**Enable** (gửi metric CPU mỗi 1 phút cho CloudWatch Alarm ở bước 13)', '**Enable** (gửi metric CPU mỗi 1 phút cho CloudWatch Alarm ở bước 13)'],
            ['Advanced details → User data', 'Để trống nếu không dùng S3. Nếu dùng S3, dán khối BE ở mục 11.3.', '**Bắt buộc** dán khối FE ở mục 11.4 để kết nối ALB nội bộ.']
          ]
        },
        {
          type: 'note',
          rich: true,
          tone: 'info',
          title: 'Cách điền User data',
          text: 'Dán nội dung dạng văn bản, giữ dòng `#!/bin/bash` ở đầu và bỏ chọn **User data has already been base64 encoded**. Không dán mật khẩu RDS hay khóa vào User data. Kiểm tra đúng khối lệnh cho từng máy trước khi bấm **Create launch template**. [Cách EC2 chạy User data](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/user-data.html).'
        },
        {
          type: 'code',
          lang: 'bash',
          label: '11.3 bdu-lt-be · Chỉ dùng khi đã cấu hình S3',
          text:
            '#!/bin/bash\n' +
            'set -eu\n' +
            'cd /home/ubuntu/backend\n' +
            'systemctl start docker\n' +
            'sed -i "s/^S3_BUCKET=.*/S3_BUCKET={{S3_BUCKET}}/" .env\n' +
            'docker compose up -d --no-build --force-recreate',
          caption: 'Máy BE không dùng S3 sẽ tự chạy container có sẵn trong AMI. Khi bật S3, lệnh trên cập nhật đúng dòng `S3_BUCKET` và tạo lại container để đọc cấu hình mới.'
        },
        {
          type: 'code',
          lang: 'bash',
          label: '11.4 bdu-lt-fe · Bắt buộc cho mọi máy FE',
          text:
            '#!/bin/bash\n' +
            'set -eu\n' +
            'cd /home/ubuntu/frontend\n' +
            'systemctl start docker\n' +
            'cat > .env <<\'EOF\'\n' +
            'BACKEND_URL=http://{{ALB_BE_DNS}}\n' +
            'API_CACHE_SECONDS=0\n' +
            'EOF\n' +
            'docker compose up -d --no-build',
          caption: 'Đối chiếu `BACKEND_URL` với DNS của `bdu-alb-be`. Mỗi EC2 mới sẽ dùng Docker image đã có trong AMI và kết nối đến ALB nội bộ trên cổng `80`.'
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
        'Đã tạo xong hai Launch Template bdu-lt-be và bdu-lt-fe với đúng AMI, IAM role, Security Group và Detailed Monitoring. FE có User data chứa DNS thật của ALB nội bộ. BE chỉ cần User data khi dùng S3.'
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
          intro: 'Vào dịch vụ **CloudWatch (Region Singapore) → Alarms → Create alarm → Select metric**:',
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
      title: 'Kiểm thử toàn tuyến, Cân bằng tải & Auto Scaling',
      where: 'browser',
      whereLabel: 'Trình duyệt & SSM Session Manager',
      goal: 'Nghiệm thu đủ 4 bài kiểm thử cốt lõi: toàn tuyến 3 tầng, cân bằng tải 2 tầng, tự phục hồi (Self-healing) và co giãn CPU (Scale-out/Scale-in).',
      blocks: [
        {
          type: 'list',
          ordered: true,
          title: '4 bài kiểm thử của kiến trúc 3 tầng',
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
            'Trên AWS Console (Region Singapore), vào **EC2 → Instances**.',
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
            '• Nếu nút Connect bị mờ: đợi 1–2 phút sau khi máy boot để SSM Agent đăng ký rồi bấm F5; nếu vẫn mờ, xem bảng chẩn đoán ở bước 15.'
        },
        {
          type: 'quick-vars',
          title: 'Điền DNS của ALB công khai (bdu-alb-fe) để copy link kiểm thử',
          hint: 'Dán DNS name của bdu-alb-fe đã ghi ở bước 10.',
          fields: [
            {
              key: 'ALB_FE_DNS',
              label: 'DNS của ALB công khai (bdu-alb-fe)',
              placeholder: 'bdu-alb-fe-123456.ap-southeast-1.elb.amazonaws.com'
            }
          ]
        },
        {
          type: 'list',
          ordered: true,
          title: '14.1 Kiểm tra ứng dụng (toàn tuyến 3 tầng)',
          items: [
            '**Lấy địa chỉ website**: vào **EC2 → Load Balancers → `bdu-alb-fe`** → mục **Details**, copy **DNS name**. (Nếu mạng nhà/trường vừa đổi IP công khai, vào `bdu-sg-public-alb` cập nhật lại **My IP** trước khi mở web.)',
            '**Mở website**: dán `http://{{ALB_FE_DNS}}/` vào trình duyệt — bắt buộc gõ rõ `http://`, không dùng `https://` vì chưa gắn chứng chỉ SSL (xem bước 15 nếu muốn bật HTTPS).',
            '**Kiểm tra dữ liệu đọc từ RDS**: trang web Todo hiển thị đầy đủ kèm **10 bài lab mẫu** được backend tự nạp sẵn vào `bdu-db`.',
            '**Kiểm tra ghi dữ liệu bền vững**: thêm 1 công việc mới (nếu đã cấu hình S3 ở bước 9 và 11 thì đính kèm thử 1 ảnh nhỏ ≤ 5 MB), đánh dấu hoàn thành, rồi bấm **F5** (hoặc mở ở cửa sổ ẩn danh) → công việc vẫn còn nguyên vì lưu tập trung trên `bdu-db`.',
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
    {
      id: 'buoc-15',
      title: 'HTTPS tên miền (tùy chọn) & Chẩn đoán nhanh',
      where: 'browser',
      whereLabel: 'AWS Console & SSM Session Manager',
      goal: 'Bật HTTPS 443 nếu có tên miền riêng và dùng lệnh/bảng chẩn đoán để xử lý sự cố nhanh.',
      blocks: [
        {
          type: 'list',
          ordered: true,
          title: '15.1 HTTPS và tên miền — sau khi HTTP hoạt động (tùy chọn nếu có domain)',
          items: [
            '**AWS Certificate Manager**, Region Singapore → **Request public certificate** cho hostname (vd. `app.example.com`) → **DNS validation**.',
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
          title: '15.2 Chẩn đoán nhanh qua SSM Session Manager',
          text: 'Kết nối vào máy chạy thật qua **EC2 → Instances → Connect → In web browser → SSM Session Manager → Connect** (giao diện cũ có tab Session Manager). Session Manager thường đăng nhập bằng `ssm-user`; thư mục `/home/ubuntu` có thể không cho user này truy cập trực tiếp. Dùng `sudo` khi cần chạy lệnh quản trị hoặc chuyển sang user `ubuntu`.'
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
          label: 'Kiểm tra trên máy Backend (bdu-be)',
          text:
            'sudo docker logs todo_backend --tail 100\n' +
            'curl -i http://127.0.0.1:8000/api/health\n' +
            'curl -i http://127.0.0.1:8000/api/todos'
        },
        {
          type: 'code',
          lang: 'bash',
          label: 'Kiểm tra trên máy Frontend (bdu-fe)',
          text:
            'sudo docker logs todo_frontend --tail 100\n' +
            'curl -I http://127.0.0.1/\n' +
            'curl -i http://127.0.0.1/api/health'
        },
        {
          type: 'table',
          title: 'Bảng xử lý nhanh 13 triệu chứng thường gặp',
          headers: ['Triệu chứng', 'Kiểm tra theo thứ tự'],
          rows: [
            ['`bdu-be-ec2` không chạy được `apt update`', 'Kiểm tra `bdu-be-a` đã gắn `bdu-rt-private-a` có route `0.0.0.0/0 → bdu-nat-a`; kiểm tra `bdu-nat-a` đang **Available** ở `bdu-public-a`; kiểm tra `bdu-rt-public` có `0.0.0.0/0 → bdu-igw`.'],
            ['`apt install` báo `503 Service Unavailable` từ `ec2.archive.ubuntu.com`', 'Mirror Ubuntu theo Region EC2 gặp lỗi tạm thời khi cài gói phụ thuộc (`ca-certificates`/`curl`): thử chạy `sudo apt update && sudo apt install -y --fix-missing ca-certificates curl`; nếu vẫn lỗi 503 thì kiểm tra hostname mirror trong `/etc/apt/sources.list.d/ubuntu.sources`, thay bằng `archive.ubuntu.com` rồi chạy lại.'],
            ['Không `scp`/`ssh` từ FE sang `bdu-be-ec2` được', 'Đã mở tạm `SSH TCP 22` (Source `bdu-sg-fe`) trên `bdu-sg-be` chưa; đã chạy `chmod 400 ~/bdu-key.pem` chưa; dùng đúng **Private IP** của BE (`10.0.20.x`) và user `ubuntu`.'],
            ['Session Manager không hiện Connect', 'IAM instance profile (`bdu-be-role` / `bdu-fe-role`) đã gắn `AmazonSSMManagedInstanceCore`; route table private trỏ về NAT; `sudo snap services amazon-ssm-agent` đang chạy.'],
            ['`bdu-tg-be` báo Unhealthy', 'Container `todo_backend` có đang `Up` không (`sudo docker ps`); cổng Target Group & `bdu-sg-be` phải là `8000`; Health check path phải là `/api/health`; Source của `bdu-sg-be` là `bdu-sg-internal-alb`.'],
            ['`bdu-tg-fe` báo Unhealthy', 'Container `todo_frontend` có đang `Up` cổng `80` không; Health check path của `bdu-tg-fe` phải là `/` (không phải `/health`); Source của `bdu-sg-fe` là `bdu-sg-public-alb`.'],
            ['Timeout khi mở ALB công khai', 'Mở đúng `http://`; `bdu-alb-fe` đặt đúng ở `bdu-public-a`/`bdu-public-b` (không chọn nhầm `bdu-fe-a`/`bdu-fe-b`); `bdu-rt-public` có `0.0.0.0/0 → bdu-igw`; IP hiện tại có trong `bdu-sg-public-alb`.'],
            ['ALB trả `503 Service Temporarily Unavailable`', 'Kiểm tra target đã đăng ký, listener và trạng thái health. Không phải mọi trường hợp target unhealthy đều trả `503`: ALB có thể fail open khi tất cả target đã đăng ký đều unhealthy.'],
            ['FE không lên sau khi tạo ASG', 'Qua Session Manager, xem `sudo tail -n 60 /var/log/cloud-init-output.log` và `sudo docker ps -a`. Kiểm tra User data ở mục 11.4. Nếu sửa Launch Template, cập nhật phiên bản trên ASG và chạy Instance refresh để áp dụng cho máy mới.'],
            ['Web mở được nhưng `/api/todos` lỗi `502`/`504`', 'Kiểm tra User data của `bdu-lt-fe` và `BACKEND_URL=http://<DNS_BDU_ALB_BE>` trong `frontend/.env`; kiểm tra `bdu-sg-internal-alb` cho `bdu-sg-fe` cổng `80`; kiểm tra `bdu-tg-be` Healthy.'],
            ['`todo_backend` restart liên tục / không nối được RDS', 'Xem `sudo docker logs todo_backend`; kiểm tra `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` trong `backend/.env`; kiểm tra `bdu-sg-db` cho `bdu-sg-be` cổng `3306`; kiểm tra `bdu-db` đã **Available**.'],
            ['Không tải/xem được ảnh S3', 'Kiểm tra `S3_BUCKET`, `AWS_REGION` trong `backend/.env`; kiểm tra inline policy S3 trên `bdu-be-role`; hoặc để trống `S3_BUCKET=` nếu không dùng S3.'],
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
      id: 'buoc-16',
      title: 'Dọn tài nguyên & Mốc hoàn thành',
      where: 'browser',
      whereLabel: 'AWS Console · Dọn dẹp',
      goal: 'Xóa sạch toàn bộ tài nguyên theo đúng thứ tự phụ thuộc trong Region Singapore để tránh phát sinh phí ẩn và đối chiếu các mốc hoàn thành.',
      blocks: [
        {
          type: 'note',
          rich: true,
          tone: 'warn',
          title: 'Xóa đúng Region Singapore và đúng thứ tự phụ thuộc',
          text: 'Chỉ xóa tài nguyên do bài lab tạo trong Region **Singapore (`ap-southeast-1`)**. Dùng tag `Project=bdu-three-tier-alb`, tên, VPC ID và thời gian tạo để đối chiếu; một số tài nguyên có thể chưa được gắn tag. Thực hiện đúng thứ tự bên dưới để không vướng phụ thuộc và tránh phát sinh phí ẩn.'
        },
        {
          type: 'list',
          ordered: true,
          title: '16.1 Thứ tự 8 bước dọn tài nguyên sau khi học xong',
          items: [
            'Xóa hai ASG (`bdu-asg-fe`, `bdu-asg-be`) — hoặc đưa min/desired về `0` rồi xóa. Xóa thêm các máy mẫu (`bdu-fe-ec2`, `bdu-be-ec2`) nếu còn chạy và xóa 4 **CloudWatch Alarms** đã tạo (`bdu-fe-cpu-high`, `bdu-fe-cpu-low`, `bdu-be-cpu-high`, `bdu-be-cpu-low`).',
            'Vào **EC2 → Images → AMIs**: **Deregister** hai AMI `bdu-ami-fe` và `bdu-ami-be`. Sau đó vào **EC2 → Elastic Block Store → Snapshots** xóa các snapshot đi kèm hai AMI đó (snapshot vẫn tính phí nếu không xóa).',
            'Xóa hai ALB (`bdu-alb-fe`, `bdu-alb-be`), sau đó xóa hai Target Group (`bdu-tg-fe`, `bdu-tg-be`) và hai Launch Template (`bdu-lt-fe`, `bdu-lt-be`).',
            'Xóa RDS `bdu-db` (với dữ liệu demo chọn bỏ final snapshot và bỏ retained automated backups để không còn phí lưu trữ).',
            'Xóa NAT Gateway `bdu-nat-a`. Chờ trạng thái **Deleted** rồi vào **Elastic IPs → Release** để giải phóng đúng Elastic IP đã ghi ở bước 3. Nếu đã làm theo bản cũ, kiểm tra thêm NAT và Elastic IP còn sót của riêng VPC lab.',
            'Sau khi RDS, ALB, NAT và EC2 đã xóa xong: xóa DB subnet group `bdu-db-subgr`. Xóa các subnet; xóa các route table riêng (`bdu-rt-private-a`, `bdu-rt-private-b`, `bdu-rt-db`, `bdu-rt-public`) sau khi đã bỏ association còn lại; **detach** Internet Gateway `bdu-igw` khỏi VPC rồi xóa gateway. Xóa các Security Group theo thứ tự phụ thuộc: `bdu-sg-db` → `bdu-sg-be` → `bdu-sg-internal-alb` → `bdu-sg-fe` → `bdu-sg-public-alb`, rồi `bdu-sg-ssh-temp` nếu còn. Xóa key pair `bdu-key` và VPC `bdu-vpc`.',
            'Xóa S3 bucket nếu đã tạo và dữ liệu không còn cần thiết. Với `bdu-fe-role` và `bdu-be-role`, kiểm tra tài nguyên ở **mọi Region** trước khi xóa vì IAM là toàn tài khoản. Gỡ role khỏi instance profile, xóa instance profile, gỡ các policy đã gắn (kể cả inline policy S3 nếu có), rồi xóa role; không xóa role đang dùng ở Region hoặc dự án khác.',
            'Kiểm tra **Billing / Cost Explorer** sau 1 ngày để chắc chắn không còn tài nguyên nào đang chạy.'
          ]
        },
        {
          type: 'table',
          title: 'Mốc hoàn thành toàn bài',
          headers: ['Mốc', 'Kết quả cần đạt'],
          rows: [
            ['Mạng', '8 subnet, `bdu-igw`, 1 NAT `bdu-nat-a` dùng chung cho FE/BE ở cả hai AZ, 4 route table và 5 SG đúng bảng (`bdu-sg-be` mở cổng `8000`)'],
            ['Dữ liệu', 'RDS MySQL `bdu-db` ở trạng thái Available, private, có `appdb`'],
            ['Máy mẫu & AMI', 'BE dựng ngay trong `bdu-be-a` (dùng NAT) → `bdu-ami-be`; FE xóa sạch `.pem` + `backend/` → `bdu-ami-fe`'],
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
        'Toàn bộ EC2, NAT Gateway, Elastic IP, ALB, RDS, AMI, EBS Snapshot và CloudWatch Alarm của bài đã được xóa sạch trong Region ap-southeast-1.'
      ],
      errors: []
    }
  ]
};
