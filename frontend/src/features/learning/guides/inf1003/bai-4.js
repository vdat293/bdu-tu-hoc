export const BAI_4_LESSON = {
  id: "bai-4",
  order: 4,
  progressVersion: "ecs-fargate-v1",
  copyCode: true,
  usesLabResult: false,
  skipPlatformDialog: true,
  platformLabel: "AWS Console · Singapore (ap-southeast-1) · Windows PowerShell",
  title: "Bài 4 — Dựng website Todo ba tầng với ECS Fargate và ALB",
  summary: "Đẩy hai image lên ECR, chạy Nginx và FastAPI trên ECS Fargate qua hai ALB, lưu dữ liệu trong RDS MySQL và ảnh trên S3. Kiểm thử Auto Scaling rồi dọn tài nguyên.",
  steps: [
    {
      id: "buoc-1",
      title: "Kiểm tra máy trước khi thuê tài nguyên",
      where: "browser",
      whereLabel: "AWS Console · PowerShell",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Bạn sẽ mở website bằng một địa chỉ duy nhất, tạo công việc, đính kèm ảnh rồi tải lại trang để kiểm tra dữ liệu. Bài dùng mã trong `ecs-alb-asg`, với Nginx ở tầng giao diện (FE), FastAPI ở tầng ứng dụng (BE) và MySQL ở tầng dữ liệu. S3 giữ ảnh."
        },
        {
          type: "code",
          lang: "text",
          text: "Chrome → ALB công khai :80 → FE Nginx :80 → trả HTML, CSS, JS\n                                 │\n                                 └─ /api/* → ALB nội bộ :80 → BE FastAPI :8000\n                                                               ├─ RDS MySQL :3306\n                                                               └─ S3 (ảnh)"
        },
        {
          type: "note",
          rich: true,
          text: "**Nếu đang kẹt ở Create service**, xem bước 7 để kiểm tra loại target và bước 9 để chọn listener. Nếu bắt đầu từ tài khoản trống, làm theo thứ tự từ bước 1."
        },
        {
          type: "note",
          rich: true,
          text: "**Chi phí và dữ liệu.** NAT Gateway, hai ALB, IPv4 công khai, RDS, Fargate và lưu trữ có thể phát sinh phí. Đóng Chrome vẫn tính phí. Xem bước 12 trước khi tạo. Bài dùng HTTP, tài khoản DB dành cho lab và API cho phép sửa, xóa dữ liệu. Chỉ cho IP của bạn truy cập, dùng ảnh và nội dung thử nghiệm.",
          tone: "warn"
        },
        {
          type: "download",
          href: "/guides/inf1003/ecs-alb-asg.zip",
          filename: "ecs-alb-asg.zip",
          label: "Tải mã nguồn ecs-alb-asg.zip"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Vào [AWS Console Singapore](https://ap-southeast-1.console.aws.amazon.com/console/home?region=ap-southeast-1). Giữ **Asia Pacific (Singapore)** ở góc trên. Dùng ô **Search** để mở từng dịch vụ. IAM hiển thị Global là bình thường.",
            "Dùng tài khoản lab có quyền tạo mạng, RDS, S3, ECR, ECS, ALB, CloudWatch, Parameter Store, IAM role và `iam:PassRole`. Lần đầu dùng ECS và Auto Scaling có thể cần quyền tạo service-linked role.",
            "Mở [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) ở chế độ Linux containers và [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html). Nếu dùng IAM Identity Center, chạy `aws configure sso` lần đầu, sau đó `aws sso login --profile ten-profile` và `$env:AWS_PROFILE = \"ten-profile\"` với tên thật.",
            "Trong File Explorer, mở thư mục **chứa thư mục `ecs-alb-asg` sau khi giải nén**, gõ `powershell` trên thanh địa chỉ rồi Enter. Giữ cửa sổ này đến hết bước 2."
          ]
        },
        {
          type: "code",
          lang: "powershell",
          text: "$Region = \"ap-southeast-1\"\n$Account = aws sts get-caller-identity --query Account --output text\n$Account\ndocker info --format '{{.OSType}}'\nTest-Path .\\ecs-alb-asg\\backend\\Dockerfile\nTest-Path .\\ecs-alb-asg\\frontend\\Dockerfile"
        },
        {
          type: "note",
          rich: true,
          text: "**Chỉ đi tiếp khi** số tài khoản trùng với menu tài khoản trên Console, Docker trả `linux` và hai dòng cuối đều là `True`. Dùng thư mục ngoài cùng dù có thư mục con trùng tên. Giữ `.env` trong `backend/.dockerignore`. Không chạy `deploy_ecs.bat` trong bài thủ công này."
        }
      ]
    },
    {
      id: "buoc-2",
      title: "Đưa hai image lên ECR",
      where: "browser",
      whereLabel: "AWS Console · PowerShell",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Đẩy image lên ECR](https://docs.aws.amazon.com/AmazonECR/latest/userguide/docker-push-ecr-image.html)"
        },
        {
          type: "note",
          rich: true,
          text: "ECR lưu bản đóng gói của ứng dụng. ECS sẽ lấy đúng bản có nhãn `v1` để chạy."
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Vào [ECR → Private registry → Repositories](https://ap-southeast-1.console.aws.amazon.com/ecr/private-registry/repositories?region=ap-southeast-1) → **Create repository**.",
            "Ở **Repository name**, nhập `bdu-ecs-be`. Chọn **Immutable** để tránh ghi đè phiên bản, giữ **AES-256** → **Create repository**.",
            "Lặp lại với `bdu-ecs-fe`. Quay về PowerShell ở bước 1. Đây là phần cần chạy trên máy vì hai Dockerfile nằm trên máy bạn."
          ]
        },
        {
          type: "code",
          lang: "powershell",
          text: "$Registry = \"$Account.dkr.ecr.$Region.amazonaws.com\"\n$BeImage = \"$Registry/bdu-ecs-be:v1\"\n$FeImage = \"$Registry/bdu-ecs-fe:v1\"\naws ecr get-login-password --region $Region | docker login --username AWS --password-stdin $Registry\nif ($LASTEXITCODE) { throw \"Lỗi đăng nhập ECR\" }\ndocker build --platform linux/amd64 -t $BeImage .\\ecs-alb-asg\\backend\nif ($LASTEXITCODE) { throw \"Lỗi build BE\" }\ndocker push $BeImage\nif ($LASTEXITCODE) { throw \"Lỗi push BE\" }\ndocker build --platform linux/amd64 -t $FeImage .\\ecs-alb-asg\\frontend\nif ($LASTEXITCODE) { throw \"Lỗi build FE\" }\ndocker push $FeImage\nif ($LASTEXITCODE) { throw \"Lỗi push FE\" }\n$BeImage\n$FeImage"
        },
        {
          type: "note",
          rich: true,
          text: "**Kiểm tra** bằng cách mở từng repository → **Images**. Mỗi kho phải có dòng tag `v1`. Lưu hai dòng URI cuối cùng để dán vào bước 8. Nếu mở lại PowerShell, chạy lại bước 1 để khôi phục biến. Nếu một kho đã có `v1`, chỉ chạy lại phần bị lỗi hoặc dùng tag mới cho bản đã sửa.",
          tone: "info"
        }
      ]
    },
    {
      id: "buoc-3",
      title: "Tạo mạng cho ba tầng",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Tạo VPC](https://docs.aws.amazon.com/vpc/latest/userguide/create-vpc.html) · [Mạng Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)"
        },
        {
          type: "note",
          rich: true,
          text: "Vào **VPC → Your VPCs → Create VPC**. Tại **Resources to create**, bấm **VPC and more** để hiện các ô bên dưới.",
          title: "3.1. Tạo VPC, đường ra Internet và bốn subnet trong một lần"
        },
        {
          type: "table",
          headers: [
            "Ô trên màn hình",
            "Chọn hoặc nhập"
          ],
          rows: [
            [
              "Name tag auto-generation",
              "Giữ Auto-generate, thay `project` bằng `bdu-ecs`"
            ],
            [
              "IPv4 CIDR block",
              "`10.42.0.0/16`"
            ],
            [
              "IPv6 / Tenancy",
              "No IPv6 CIDR block / Default"
            ],
            [
              "Number of Availability Zones (AZs)",
              "2, ví dụ `ap-southeast-1a` và `ap-southeast-1b`"
            ],
            [
              "Number of public subnets / private subnets",
              "2 / 2"
            ],
            [
              "Customize subnets CIDR blocks",
              "Public A `10.42.0.0/24`, public B `10.42.1.0/24`"
            ],
            [
              "Cũng trong mục trên",
              "Private A `10.42.10.0/24`, private B `10.42.11.0/24`"
            ],
            [
              "NAT gateways ($)",
              "**Zonal → In 1 AZ**"
            ],
            [
              "VPC endpoints",
              "None để dễ kiểm tra đường đi qua NAT"
            ],
            [
              "DNS options",
              "Bật cả Enable DNS hostnames và Enable DNS resolution"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Đối chiếu **Preview** có 2 public, 2 private, 1 Internet Gateway và 1 NAT Gateway. Bấm **Create VPC** → chờ hoàn thành → **View VPC**. Một NAT dùng chung giúp giảm chi phí lab nhưng cả hai AZ phụ thuộc vào AZ đặt NAT để ra Internet."
        },
        {
          type: "note",
          rich: true,
          text: "Từ đây, **public A/B** là hai subnet có `public1` và `public2` trong tên. **App A/B** là hai subnet có `private1` và `private2`. Nếu tên khác, đối chiếu CIDR. Không cần đổi tên."
        },
        {
          type: "list",
          ordered: true,
          items: [
            "**VPC → Subnets → Create subnet** → chọn `bdu-ecs-vpc`.",
            "Nhập `bdu-ecs-db-a`, chọn AZ của public A, nhập **IPv4 subnet CIDR block** `10.42.20.0/24`.",
            "Bấm **Add new subnet**, nhập `bdu-ecs-db-b`, chọn AZ của public B và `10.42.21.0/24` → **Create subnet**.",
            "**Route tables → Create route table** → nhập `bdu-ecs-rt-db`, chọn VPC vừa tạo → **Create route table**. Mở bảng này → **Subnet associations → Edit subnet associations** → chỉ đánh dấu hai subnet DB → **Save associations**. Giữ nguyên route `local`."
          ],
          title: "3.2. Thêm hai subnet cô lập cho MySQL"
        },
        {
          type: "note",
          rich: true,
          text: "**Kiểm tra** trong **Subnets** bằng cách chọn lần lượt từng subnet rồi mở tab **Route table**.",
          tone: "info"
        },
        {
          type: "table",
          headers: [
            "Hai subnet",
            "Đích của route `0.0.0.0/0`",
            "Dùng cho"
          ],
          rows: [
            [
              "Public A/B",
              "`igw-…`",
              "ALB công khai, NAT ở một AZ"
            ],
            [
              "App A/B",
              "`nat-…` đang Available",
              "Cả hai service và ALB nội bộ"
            ],
            [
              "DB A/B",
              "Không có route này",
              "RDS"
            ]
          ]
        }
      ]
    },
    {
      id: "buoc-4",
      title: "Mở đúng cổng giữa các tầng",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Vào **VPC → Security groups → Create security group**. Làm lần lượt từ trên xuống. Mỗi lần nhập tên, mô tả ngắn bằng tiếng Anh, chọn `bdu-ecs-vpc`, bấm **Add rule** trong **Inbound rules**, giữ outbound mặc định rồi bấm **Create security group**."
        },
        {
          type: "table",
          headers: [
            "Security group",
            "Type / Port",
            "Source"
          ],
          rows: [
            [
              "`bdu-ecs-sg-alb-fe`",
              "HTTP / 80",
              "My IP"
            ],
            [
              "`bdu-ecs-sg-fe`",
              "HTTP / 80",
              "`bdu-ecs-sg-alb-fe`"
            ],
            [
              "`bdu-ecs-sg-alb-be`",
              "HTTP / 80",
              "`bdu-ecs-sg-fe`"
            ],
            [
              "`bdu-ecs-sg-be`",
              "Custom TCP / 8000",
              "`bdu-ecs-sg-alb-be`"
            ],
            [
              "`bdu-ecs-sg-db`",
              "MySQL/Aurora / 3306",
              "`bdu-ecs-sg-be`"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Từ dòng 2, chọn **Custom** rồi tìm nhóm ở dòng trước bằng ID `sg-…`. Nếu không thấy, kiểm tra VPC. Chỉ dòng đầu nhận kết nối từ máy của bạn."
        }
      ]
    },
    {
      id: "buoc-5",
      title: "Tạo MySQL và lưu mật khẩu",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [DB subnet group](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html) · [Parameter Store](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-ssm-paramstore.html)"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Mở **Aurora and RDS → Subnet groups → Create DB subnet group**. Nhập `bdu-ecs-db-subnets`, mô tả `Private MySQL`, chọn VPC của bài, chọn cả hai AZ rồi chọn đúng hai subnet `10.42.20.0/24` và `10.42.21.0/24` → **Create**.",
            "Chọn **Databases → Create database → Standard create → MySQL**. Điền bảng sau."
          ]
        },
        {
          type: "table",
          headers: [
            "Mục",
            "Giá trị"
          ],
          rows: [
            [
              "Engine / Template",
              "MySQL Community 8.4 nếu có, Dev/Test hoặc Sandbox nếu phù hợp"
            ],
            [
              "Availability",
              "Single DB instance, Single-AZ"
            ],
            [
              "DB instance identifier / Master username",
              "`bdu-ecs-db` / `bduadmin`"
            ],
            [
              "Credentials management",
              "Self managed, tự nhập mật khẩu ngẫu nhiên 32 chữ và số do trình quản lý mật khẩu tạo"
            ],
            [
              "Instance / Storage",
              "Burstable `db.t4g.micro` nếu có, gp3 20 GiB nếu được hỗ trợ"
            ],
            [
              "Connectivity",
              "Don't connect to an EC2 compute resource, `bdu-ecs-vpc`, `bdu-ecs-db-subnets`"
            ],
            [
              "Public access / VPC security group",
              "No, Choose existing, bỏ default và chỉ giữ `bdu-ecs-sg-db`"
            ],
            [
              "Database port",
              "`3306`"
            ],
            [
              "Additional configuration → Initial database name",
              "`todo_db`"
            ]
          ]
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Xem chi phí dự kiến → **Create database**. Tên instance `bdu-ecs-db` dùng tìm trên AWS. Tên `todo_db` dùng trong ứng dụng. Mã `backend/main.py` ghép mật khẩu vào URL kết nối nên tránh ký tự phân cách như `@` và `/`.",
            "Trong lúc chờ, vào **Systems Manager → Parameter Store → Create parameter**. Name `/bdu-ecs/db-password`, tier **Standard**, type **SecureString**, key mặc định `alias/aws/ssm`. Dán đúng mật khẩu vào **Value** → **Create parameter**. Mở tham số, sao chép **ARN**.",
            "Khi RDS **Available**, mở **Databases → bdu-ecs-db → Connectivity & security → Endpoint & port**. Lưu **Endpoint** kết thúc bằng `.rds.amazonaws.com`, bỏ giao thức và cổng."
          ]
        }
      ]
    },
    {
      id: "buoc-6",
      title: "Chuẩn bị nơi lưu ảnh, nhật ký và quyền truy cập",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Quyền execution role](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_execution_IAM_role.html) · [URL ký sẵn](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)"
        },
        {
          type: "list",
          ordered: false,
          items: [
            "**S3 → General purpose buckets → Create bucket**. Chọn Singapore, nhập tên duy nhất như `bdu-ecs-anh-` kèm chuỗi chữ thường và số riêng. Giữ **ACLs disabled**, **Block all public access** và mã hóa mặc định → **Create bucket**. Lưu tên bucket. BE tự tạo khóa dưới `anh/` và cấp URL ký sẵn để trình duyệt xem ảnh.",
            "**CloudWatch → Logs → Log groups** (hoặc **Log Management**) → **Create log group**. Nhập `/ecs/bdu-ecs`, chọn retention **1 week (7 days)** → **Create**. ECS sẽ tạo từng log stream khi task chạy."
          ],
          title: "6.1. S3 và CloudWatch"
        },
        {
          type: "note",
          rich: true,
          text: "Mở **IAM → Roles → Create role → AWS service → Elastic Container Service → Elastic Container Service Task**. Kiểm tra principal `ecs-tasks.amazonaws.com`. Bấm **Next** và tạo hai role riêng theo bảng, lặp lại quy trình cho dòng thứ hai.",
          title: "6.2. Hai IAM role cho hai mục đích"
        },
        {
          type: "table",
          headers: [
            "Role name",
            "Ở bước Add permissions",
            "Ai dùng"
          ],
          rows: [
            [
              "`bdu-ecs-execution`",
              "Tìm và chọn `AmazonECSTaskExecutionRolePolicy`",
              "ECS kéo image, ghi log và lấy tham số khi khởi động"
            ],
            [
              "`bdu-ecs-be-task`",
              "Bỏ trống rồi Next",
              "FastAPI gọi S3"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Sau khi tạo, mở **từng role → Permissions → Add permissions → Create inline policy → JSON**. Thay toàn bộ nội dung bằng khối tương ứng, thay chữ viết hoa trong Resource rồi **Next** → đặt tên policy → **Create policy**."
        },
        {
          type: "note",
          rich: true,
          text: "**Role bdu-ecs-execution** — policy `ReadDbPassword`. Thay `PARAMETER_ARN` bằng ARN đầy đủ ở bước 5. Quyền này bổ sung phần đọc mật khẩu."
        },
        {
          type: "code",
          lang: "json",
          text: "{\n  \"Version\": \"2012-10-17\",\n  \"Statement\": [\n    {\"Effect\": \"Allow\", \"Action\": \"ssm:GetParameters\", \"Resource\": \"PARAMETER_ARN\"}\n  ]\n}"
        },
        {
          type: "note",
          rich: true,
          text: "**Role bdu-ecs-be-task** — policy `ManageLabImages`. Thay cả hai chữ `BUCKET_NAME` bằng tên bucket, giữ nguyên `/anh/*` ở cuối."
        },
        {
          type: "code",
          lang: "json",
          text: "{\n  \"Version\": \"2012-10-17\",\n  \"Statement\": [\n    {\"Effect\": \"Allow\", \"Action\": \"s3:ListBucket\", \"Resource\": \"arn:aws:s3:::BUCKET_NAME\"},\n    {\n      \"Effect\": \"Allow\",\n      \"Action\": [\"s3:GetObject\", \"s3:PutObject\", \"s3:DeleteObject\"],\n      \"Resource\": \"arn:aws:s3:::BUCKET_NAME/anh/*\"\n    }\n  ]\n}"
        }
      ]
    },
    {
      id: "buoc-7",
      title: "Tạo hai đường chuyển tiếp HTTP",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [ALB cho ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/alb.html) · [Health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html)"
        },
        {
          type: "note",
          rich: true,
          text: "**Target group** là danh sách đích mà ALB chuyển yêu cầu tới. **Listener** là cổng nhận yêu cầu của ALB. Trên đường nội bộ, ALB nhận ở cổng **80** rồi mới chuyển đến BE ở cổng **8000**."
        },
        {
          type: "note",
          rich: true,
          text: "Vào **EC2 → Load Balancing → Target Groups → Create target group**. Ngay thẻ đầu tiên, chuyển từ **Instances** sang **IP addresses**. Đây là bước bắt buộc với Fargate dùng `awsvpc`. Mỗi service có một nhóm riêng.",
          title: "7.1. Tạo hai target group trống"
        },
        {
          type: "table",
          headers: [
            "Tên nhóm",
            "Protocol / Port",
            "Health check path",
            "Success codes"
          ],
          rows: [
            [
              "`bdu-ecs-tg-be`",
              "HTTP / **8000**",
              "`/api/health`",
              "200"
            ],
            [
              "`bdu-ecs-tg-fe`",
              "HTTP / **80**",
              "`/`",
              "200"
            ]
          ]
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Điền dòng BE trước. Chọn **IPv4**, `bdu-ecs-vpc`, **HTTP1**. Ở **Health checks**, chọn HTTP, nhập path đúng dòng, giữ **Traffic port**.",
            "Bấm **Next**. Tại **Register targets**, để trống địa chỉ IP, cuộn xuống **Create target group**. ECS tự đăng ký IP khi task chạy.",
            "Lặp lại cho FE. Mở từng nhóm, kiểm tra **Target type = IP**. Lúc này có 0 target là đúng."
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Vào **EC2 → Load Balancers → Create load balancer → Application Load Balancer → Create**. Làm hai lần, mỗi lần đọc một cột từ trên xuống.",
          title: "7.2. Tạo hai Application Load Balancer"
        },
        {
          type: "table",
          headers: [
            "Ô cần điền",
            "BE",
            "FE"
          ],
          rows: [
            [
              "Load balancer name",
              "`bdu-ecs-alb-be`",
              "`bdu-ecs-alb-fe`"
            ],
            [
              "Scheme",
              "**Internal**",
              "**Internet-facing**"
            ],
            [
              "IP address type / VPC",
              "IPv4 / bdu-ecs-vpc",
              "IPv4 / bdu-ecs-vpc"
            ],
            [
              "Network mapping",
              "App A/B",
              "Public A/B"
            ],
            [
              "Security groups, bỏ default",
              "`bdu-ecs-sg-alb-be`",
              "`bdu-ecs-sg-alb-fe`"
            ],
            [
              "Listener",
              "HTTP 80",
              "HTTP 80"
            ],
            [
              "Default action → Forward to target groups",
              "`bdu-ecs-tg-be`",
              "`bdu-ecs-tg-fe`"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Ở **Network mapping**, đánh dấu hai AZ mới chọn được subnet từng AZ. Bấm **Create load balancer**. Chờ cả hai **Active**. Mở từng ALB → **Listeners and rules** để kiểm tra đích của HTTP:80. Sao chép **DNS name** trong phần chi tiết, lưu riêng hai dòng."
        },
        {
          type: "list",
          ordered: false,
          items: [
            "**DNS nội bộ** thường bắt đầu bằng `internal-`. Dán vào cấu hình Nginx ở bước 8.",
            "**DNS công khai** dùng mở Chrome ở bước 10. Nếu thử ngay có thể gặp 503 vì ECS chưa chạy."
          ]
        }
      ]
    },
    {
      id: "buoc-8",
      title: "Tạo cluster và hai bản cấu hình chạy container",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Task definition trên Console](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/create-task-definition.html)"
        },
        {
          type: "note",
          rich: true,
          text: "**Cluster** gom các service. **Task definition** ghi cách chạy container. **Task** là một bản đang chạy. **Service** duy trì số task mong muốn."
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Vào [ECS → Clusters](https://ap-southeast-1.console.aws.amazon.com/ecs/v2/clusters?region=ap-southeast-1) → **Create cluster**. Nhập `bdu-ecs-cluster`, chọn **Fargate only** nếu có lựa chọn hạ tầng. Giữ các mục khác mặc định → **Create**. Chờ **Active**.",
            "Mở [Task definitions](https://ap-southeast-1.console.aws.amazon.com/ecs/v2/task-definitions?region=ap-southeast-1) → **Create new task definition**. Dùng biểu mẫu. Làm hết bước 8 cho BE, sau đó lặp lại cho FE."
          ]
        },
        {
          type: "table",
          headers: [
            "Ô",
            "BE",
            "FE"
          ],
          rows: [
            [
              "Task definition family",
              "`bdu-ecs-be`",
              "`bdu-ecs-fe`"
            ],
            [
              "Launch type / OS / Architecture",
              "AWS Fargate, Linux/X86_64",
              "AWS Fargate, Linux/X86_64"
            ],
            [
              "Network mode",
              "awsvpc",
              "awsvpc"
            ],
            [
              "Task size → CPU / Memory",
              "0.5 vCPU / 1 GB",
              "0.25 vCPU / 0.5 GB"
            ],
            [
              "Task role",
              "`bdu-ecs-be-task`",
              "Để trống (`-`)"
            ],
            [
              "Task execution role",
              "`bdu-ecs-execution`",
              "`bdu-ecs-execution`"
            ],
            [
              "Container → Name",
              "`backend`",
              "`frontend`"
            ],
            [
              "Image URI",
              "URI kết thúc bằng `/bdu-ecs-be:v1`",
              "URI kết thúc bằng `/bdu-ecs-fe:v1`"
            ],
            [
              "Port mappings → Container port / Protocol",
              "**8000 / TCP**",
              "**80 / TCP**"
            ]
          ],
          title: "8.1. Thông tin chung và container"
        },
        {
          type: "note",
          rich: true,
          text: "Giữ **Essential** bật. Nếu có sẵn dòng port, sửa trực tiếp. Nếu trống, bấm **Add port mapping**. Chỉ cần một dòng cho mỗi container. Đặt CPU và RAM ở **Task size**, để trống giới hạn riêng của container nếu có thể."
        },
        {
          type: "note",
          rich: true,
          text: "Mở **Add individually → Add environment variable**. Mỗi dòng bảng là một lần bấm. Không nhập dấu nháy quanh giá trị.",
          title: "8.2. Environment variables – optional"
        },
        {
          type: "note",
          rich: true,
          text: "**Chỉ cho backend**"
        },
        {
          type: "table",
          headers: [
            "Key",
            "Value type",
            "Value"
          ],
          rows: [
            [
              "`DB_HOST`",
              "Value",
              "Endpoint RDS từ bước 5"
            ],
            [
              "`DB_PORT`",
              "Value",
              "`3306`"
            ],
            [
              "`DB_NAME`",
              "Value",
              "`todo_db`"
            ],
            [
              "`DB_USER`",
              "Value",
              "`bduadmin`"
            ],
            [
              "`DB_PASSWORD`",
              "**ValueFrom**",
              "ARN của `/bdu-ecs/db-password`"
            ],
            [
              "`S3_BUCKET`",
              "Value",
              "Tên bucket, bỏ `s3://`"
            ],
            [
              "`S3_PREFIX`",
              "Value",
              "`anh/`"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "ECS cung cấp `AWS_REGION` cho task. Không thêm access key. Nếu đổi mật khẩu, cập nhật cả RDS và tham số, sau đó **Update service → Force new deployment** cho BE để task mới đọc lại giá trị."
        },
        {
          type: "note",
          rich: true,
          text: "**Chỉ cho frontend**"
        },
        {
          type: "table",
          headers: [
            "Key",
            "Value type",
            "Value"
          ],
          rows: [
            [
              "`BACKEND_URL`",
              "Value",
              "`http://` ghép với DNS **nội bộ** ở bước 7"
            ],
            [
              "`API_CACHE_SECONDS`",
              "Value",
              "`0` để quan sát request đến BE"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Ví dụ định dạng là `http://internal-bdu-ecs-alb-be-123456.ap-southeast-1.elb.amazonaws.com`. Thay bằng DNS thật của bạn. Bỏ `/api` và `:8000` vì Nginx chuyển tiếp đường dẫn đến listener cổng 80."
        },
        {
          type: "note",
          rich: true,
          text: "Bật **Use log collection**, chọn **Amazon CloudWatch** với driver `awslogs`. Đặt các dòng sau.",
          title: "8.3. Logging – optional"
        },
        {
          type: "table",
          headers: [
            "Key",
            "BE",
            "FE"
          ],
          rows: [
            [
              "`awslogs-group`",
              "`/ecs/bdu-ecs`",
              "`/ecs/bdu-ecs`"
            ],
            [
              "`awslogs-region`",
              "`ap-southeast-1`",
              "`ap-southeast-1`"
            ],
            [
              "`awslogs-stream-prefix`",
              "`be`",
              "`fe`"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Nếu có `awslogs-create-group`, bấm **Remove** ở đúng dòng đó. Nhóm đã có từ bước 6. Để trống **HealthCheck** của container trong bài này vì đã cấu hình kiểm tra tại ALB. Bấm **Create**."
        },
        {
          type: "note",
          rich: true,
          text: "**Kiểm tra** trong Task definitions có hai family với revision **ACTIVE**. Mở revision BE → **JSON**, tìm `DB_PASSWORD`. Nó phải nằm trong `secrets` với `valueFrom` là ARN. Nếu thấy mật khẩu rõ trong `environment`, đổi mật khẩu và sửa revision trước khi chạy.",
          tone: "info"
        }
      ]
    },
    {
      id: "buoc-9",
      title: "Chạy backend trước rồi mới chạy frontend",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Triển khai ECS service](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/create-service-console-v2.html)"
        },
        {
          type: "note",
          rich: true,
          text: "Vào **ECS → Clusters → bdu-ecs-cluster → Services → Create**. Đọc cột BE trước. Khi BE đã Healthy, quay lại đây tạo service thứ hai theo cột FE."
        },
        {
          type: "table",
          headers: [
            "Mục",
            "Backend",
            "Frontend"
          ],
          rows: [
            [
              "Service details → Task definition family",
              "`bdu-ecs-be`",
              "`bdu-ecs-fe`"
            ],
            [
              "Task definition revision",
              "Revision vừa kiểm tra",
              "Revision vừa kiểm tra"
            ],
            [
              "Service name",
              "`bdu-ecs-svc-be`",
              "`bdu-ecs-svc-fe`"
            ],
            [
              "Environment → Existing cluster",
              "`bdu-ecs-cluster`",
              "`bdu-ecs-cluster`"
            ],
            [
              "Deployment configuration → Scheduling strategy",
              "Replica",
              "Replica"
            ],
            [
              "Desired tasks / Health check grace period",
              "1 / 120 giây",
              "1 / 120 giây"
            ],
            [
              "Networking → VPC",
              "`bdu-ecs-vpc`",
              "`bdu-ecs-vpc`"
            ],
            [
              "Subnets",
              "**App A/B**",
              "**App A/B**"
            ],
            [
              "Use an existing security group",
              "`bdu-ecs-sg-be`",
              "`bdu-ecs-sg-fe`"
            ],
            [
              "Public IP",
              "**Turned off**",
              "**Turned off**"
            ]
          ],
          title: "9.1. Điền từ trên xuống theo màn hình Create service"
        },
        {
          type: "note",
          rich: true,
          text: "Trong **Compute configuration – advanced**, nếu đã thấy **Capacity provider strategy → Use custom (Advanced) → FARGATE**, giữ Base 0, Weight 1, Platform version LATEST. Hoặc chọn **Launch type → FARGATE**. Giữ **Rolling update** và bật AZ rebalancing. Trong **Networking**, bấm dấu × để bỏ các subnet thừa và nhóm default."
        },
        {
          type: "note",
          rich: true,
          text: "Đánh dấu **Use load balancing → Application Load Balancer**. Bỏ qua Service Connect, Service discovery, Gateway và VPC Lattice.",
          title: "9.2. Mở Load balancing – optional"
        },
        {
          type: "table",
          headers: [
            "Thứ tự",
            "Backend",
            "Frontend"
          ],
          rows: [
            [
              "1. Container",
              "`backend 8000:8000`",
              "`frontend 80:80`"
            ],
            [
              "2. Use an existing load balancer",
              "`bdu-ecs-alb-be`",
              "`bdu-ecs-alb-fe`"
            ],
            [
              "3. **Use an existing listener**",
              "HTTP:80",
              "HTTP:80"
            ],
            [
              "4. **Use an existing target group**",
              "`bdu-ecs-tg-be`",
              "`bdu-ecs-tg-fe`"
            ],
            [
              "5. Kiểm tra health check path",
              "`/api/health`",
              "`/`"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "**Điểm dễ bỏ sót trên Chrome.** Sau khi chọn ALB có sẵn, ô **Create new listener** vẫn có thể đang được chọn. Chuyển sang **Use an existing listener**. Nếu Console tự điền target group theo listener, kiểm tra tên nhóm. Nếu ô path bị khóa, chỉnh trong EC2 → Target Groups → Health checks → Edit.",
          tone: "warn"
        },
        {
          type: "note",
          rich: true,
          text: "Giữ **Service auto scaling – optional** tắt đến bước 11 để dễ tìm lỗi khi chạy lần đầu. Bấm **Create**."
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Mở service → **Tasks**. Chờ **Running = 1**, **Desired = 1**. Nếu task dừng, mở task → xem **Stopped reason** và **Logs**.",
            "**EC2 → Target Groups → chọn nhóm tương ứng → Targets**. Chờ một IP private **Healthy**, cổng BE 8000 hoặc FE 80. Trong 120 giây đầu ECS tạm bỏ qua kết quả không khỏe khi quyết định thay task. ALB vẫn kiểm tra bình thường.",
            "BE khỏe thì quay lại đầu bước 9 tạo FE. FE khỏe thì sang bước 10."
          ],
          title: "9.3. Xác nhận một service trước khi tiếp tục"
        },
        {
          type: "note",
          rich: true,
          text: "**Nếu báo “Target type is instance but must be ip”** — tạo nhóm mới theo bước 7.1, thêm `-ip` vào tên. Mở đúng ALB → **Listeners and rules → HTTP:80 → Edit listener** → đổi **Forward to** sang nhóm mới → lưu. Trở lại ECS, làm mới danh sách rồi chọn lại listener và nhóm. Chỉ xóa nhóm cũ sau khi xác nhận không còn service hoặc listener sử dụng.",
          tone: "warn"
        }
      ]
    },
    {
      id: "buoc-10",
      title: "Kiểm thử từ Chrome và tìm lỗi",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Dán `http://` kèm **DNS công khai** vào Chrome. Mở lần lượt các đường dẫn trên cùng địa chỉ đó."
        },
        {
          type: "table",
          headers: [
            "Đường dẫn",
            "Kết quả cần thấy",
            "Thành phần đã kiểm tra"
          ],
          rows: [
            [
              "`/`",
              "Trang web có phần Danh sách công việc",
              "ALB công khai và FE"
            ],
            [
              "`/api/health`",
              "`{\"status\":\"ok\"}`",
              "Nginx → ALB nội bộ → FastAPI"
            ],
            [
              "`/api/todos`",
              "Mảng JSON, có thể có bài mẫu",
              "Đọc MySQL"
            ],
            [
              "`/api/images`",
              "Danh sách ảnh, có thể rỗng",
              "Liệt kê S3"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "**Kiểm tra ghi dữ liệu** bằng cách tạo công việc tên `Thử ECS`, đính kèm một ảnh nhỏ, bấm **Thêm** rồi tải lại trang. Kiểm tra công việc còn đó, ảnh mở được và S3 có đối tượng trong `anh/`. Đánh dấu hoàn tất rồi tải lại. Cuối cùng xóa riêng công việc thử. Chỉ kiểm tra `/api/health` sẽ bỏ sót lỗi MySQL và S3.",
          tone: "info"
        },
        {
          type: "table",
          headers: [
            "Hiện tượng",
            "Kiểm tra đầu tiên"
          ],
          rows: [
            [
              "Docker báo no basic auth credentials",
              "Chạy lại dòng đăng nhập ECR ở bước 2. Token có hiệu lực 12 giờ"
            ],
            [
              "Task dừng với CannotPullContainerError",
              "URI, tag, Linux/X86_64, execution role, route App → NAT → Internet Gateway"
            ],
            [
              "ResourceInitializationError",
              "Đọc chi tiết lỗi. Kiểm tra ARN, quyền `ssm:GetParameters`, kết nối ra cổng 443 và tên log group"
            ],
            [
              "Target Unhealthy",
              "Mở Targets → Health status details. Timeout thường cần kiểm tra SG và port. Mã 404 cần kiểm tra path"
            ],
            [
              "Chrome timeout",
              "Kiểm tra HTTP, DNS công khai, subnet public, My IP hiện tại và listener 80"
            ],
            [
              "HTTP 503",
              "Mở listener xem đích, kiểm tra có IP đã đăng ký và AZ được bật"
            ],
            [
              "Trang chủ chạy, API lỗi 502/504",
              "Mở log FE, tìm `frontend: /api ->`, kiểm tra DNS nội bộ và target BE"
            ],
            [
              "Access denied for user hoặc lỗi kết nối DB",
              "Kiểm tra username, tham số, deployment mới, endpoint và SG DB nhận 3306 từ BE"
            ],
            [
              "Ảnh lỗi 403",
              "Tải lại để lấy URL mới. Kiểm tra task role BE, tên bucket và prefix. Giữ bucket riêng tư"
            ]
          ]
        }
      ]
    },
    {
      id: "buoc-11",
      title: "Cân bằng tải và Auto Scaling",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Target tracking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-autoscaling-targettracking.html)"
        },
        {
          type: "note",
          rich: true,
          text: "Trong từng service → **Update service** → đặt **Desired tasks = 2** → **Update**. Chờ mỗi nhóm có hai IP Healthy. So sánh IP với **Tasks → chọn task → Networking**. Tải lại `/api/todos` nhiều lần rồi mở **CloudWatch → Log groups → /ecs/bdu-ecs** để xem request ở các stream khác nhau. Không cần số request bằng nhau.",
          title: "11.1. Xem hai task cùng phục vụ"
        },
        {
          type: "note",
          rich: true,
          text: "Với từng service, mở **Update service → Service auto scaling – optional → Use service auto scaling**. Nếu Console tách trang quản lý, vào **Service details → Service auto scaling**, đặt giới hạn rồi tạo **Scaling policy → Target tracking**.",
          title: "11.2. Tự tăng giảm số task theo CPU"
        },
        {
          type: "table",
          headers: [
            "Trường",
            "Giá trị dùng cho lab"
          ],
          rows: [
            [
              "Minimum / Maximum number of tasks",
              "2 / 4 cho mỗi service"
            ],
            [
              "Policy name",
              "`be-cpu-50` cho BE, `fe-cpu-50` cho FE"
            ],
            [
              "Metric",
              "ECSServiceAverageCPUUtilization (ECS service average CPU utilization)"
            ],
            [
              "Target value",
              "50, tương ứng 50% CPU trung bình của service"
            ],
            [
              "Scale-out / Scale-in cooldown",
              "60 / 300 giây"
            ],
            [
              "Disable scale-in",
              "Để trống để cho phép giảm task"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Lưu thay đổi. Đây là mức thử nghiệm, tối đa 8 task theo hai policy khi hoạt động ổn định. Trong lúc triển khai bản mới, số task có thể tạm thời cao hơn. Fargate tự cấp tài nguyên chạy task, bạn không cần tạo EC2 Auto Scaling Group."
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Mở **CloudWatch → Metrics → All metrics → ECS**. Chọn `CPUUtilization` theo **ClusterName, ServiceName**. Theo dõi từng service riêng.",
            "Khi có tải thử được phép trên website lab, xem **Service auto scaling → Scaling activities** và **Desired / Running**. Bằng chứng scale-out là sự kiện của policy tăng Desired, tiếp theo là IP Healthy mới. Vài lần F5 thường chưa đủ.",
            "Khi tải giảm, quan sát scale-in về tối thiểu 2 nếu điều kiện cho phép. Thiếu dữ liệu không có nghĩa là CPU thấp. Không sửa alarm do target tracking tạo.",
            "Nếu dừng một task và ECS tạo task khác trong khi Desired vẫn là 2, đó là tự phục hồi. Chỉ kết luận Auto Scaling đã chạy khi có sự kiện của policy."
          ]
        },
        {
          type: "list",
          ordered: false,
          items: [
            "**Đổi mã** — build và push riêng image cần đổi với tag `v2`. Vào **Task definitions → family → Create new revision**, đổi Image URI, lưu. Trong **Update service**, chọn revision mới. Kiểm tra lại bước 10. Nếu lỗi, chọn lại revision cũ khi image cũ vẫn còn.",
            "**Đưa lên tên miền** — trước khi dùng dữ liệu thực, bổ sung xác thực và phân quyền cho API. Xin chứng chỉ ACM tại Singapore cho tên miền của bạn, xác thực DNS, thêm listener HTTPS 443 trên ALB công khai chuyển đến nhóm FE, mở 443 cho nguồn được phép và trỏ DNS tới ALB. Thử HTTPS thành công rồi chuyển HTTP 80 sang redirect HTTPS. Không đưa ALB nội bộ ra Internet."
          ],
          title: "11.3. Cập nhật, quay lại bản trước và HTTPS"
        }
      ]
    },
    {
      id: "buoc-12",
      title: "Dọn tài nguyên sau buổi lab",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "**Chỉ xóa tài nguyên thuộc bài này.** Sao lưu dữ liệu cần giữ trước khi xóa. Đối chiếu tên, VPC và Region ở mỗi màn hình.",
          tone: "warn"
        },
        {
          type: "list",
          ordered: false,
          items: [
            "ECS → từng service → gỡ scaling policy, hạ Desired về 0 rồi xóa service. Chờ task dừng, xóa cluster. Deregister các revision của lab rồi xóa revision nếu không cần dùng lại.",
            "EC2 → xóa hai ALB, chờ listener được gỡ rồi xóa hai target group.",
            "RDS → xóa DB. Nếu cần giữ dữ liệu, tạo final snapshot. Nếu chỉ có dữ liệu thử và chấp nhận mất dữ liệu, bỏ final snapshot và retained backups. Chờ DB xóa xong rồi xóa DB subnet group. Kiểm tra **Snapshots** vì bản lưu có thể tiếp tục tính phí.",
            "VPC → NAT gateways → ghi lại Allocation ID rồi xóa NAT. Chờ **Deleted** → Elastic IPs → chọn đúng IP đã tách → **Release Elastic IP addresses**.",
            "S3 → Empty rồi xóa bucket lab. ECR → xóa image và hai repository. Xóa log group và tham số `/bdu-ecs/db-password`.",
            "VPC → Your VPCs → chọn `bdu-ecs-vpc` → **Delete VPC**. Rà danh sách phụ thuộc. Nếu bị chặn, kiểm tra **EC2 → Network Interfaces** để tìm dịch vụ còn giữ mạng.",
            "IAM → xóa hai role riêng của lab nếu không dùng chung. Nếu đã thêm HTTPS, kiểm tra riêng DNS và chứng chỉ đã tạo.",
            "Kiểm tra lại ECS, RDS, Load Balancers, NAT gateways, Elastic IPs và **Billing → Bills**. Dữ liệu chi phí có độ trễ."
          ]
        }
      ]
    }
  ]
};
