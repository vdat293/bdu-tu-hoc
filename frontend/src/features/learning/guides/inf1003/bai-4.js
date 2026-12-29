import { createBranchSteps } from './branch-steps.js';
import { isUsableAwsIpInCidr } from './network-cidr.js';
import { INF1003_SOURCE_PRESETS } from './source-presets.js';

const BAI_4_NETWORK_CONFIG = {
  vpcs: [
    {
      key: "VPC_CIDR",
      name: "bdu-vpc",
      label: "VPC chính",
      defaultCidr: "10.42.0.0/16",
      subnets: [
        { key: "SUBNET_PUBLIC_A", name: "bdu-public-a", az: "{{AZ_A}}", role: "Public ALB + NAT", offset: 0, defaultCidr: "10.42.0.0/24" },
        { key: "SUBNET_PUBLIC_B", name: "bdu-public-b", az: "{{AZ_B}}", role: "Public ALB", offset: 1, defaultCidr: "10.42.1.0/24" },
        { key: "SUBNET_APP_A", name: "bdu-app-a", az: "{{AZ_A}}", role: "Task FE/BE + Internal ALB", offset: 10, defaultCidr: "10.42.10.0/24" },
        { key: "SUBNET_APP_B", name: "bdu-app-b", az: "{{AZ_B}}", role: "Task FE/BE + Internal ALB", offset: 11, defaultCidr: "10.42.11.0/24" },
        { key: "SUBNET_DB_A", name: "bdu-db-a", az: "{{AZ_A}}", role: "RDS AZ A", offset: 20, defaultCidr: "10.42.20.0/24" },
        { key: "SUBNET_DB_B", name: "bdu-db-b", az: "{{AZ_B}}", role: "RDS AZ B", offset: 21, defaultCidr: "10.42.21.0/24" }
      ]
    },
    {
      key: "CM_VPC_CIDR",
      name: "cm-vpc",
      label: "VPC Cà Mau (Peering)",
      defaultCidr: "10.1.0.0/16",
      subnets: [
        { key: "CM_SUBNET_CIDR", name: "cm-subnet", az: "{{AZ_A}}", role: "Máy trạm cm-pc", offset: 1, defaultCidr: "10.1.1.0/24" }
      ]
    },
    {
      key: "DN_VPC_CIDR",
      name: "dn-vpc",
      label: "VPC Đông Nam (Peering)",
      defaultCidr: "10.2.0.0/16",
      subnets: [
        { key: "DN_SUBNET_CIDR", name: "dn-subnet", az: "{{AZ_B}}", role: "Máy trạm dn-pc", offset: 1, defaultCidr: "10.2.1.0/24" }
      ]
    }
  ]
};

const DB_NAME_FIELD = {
  key: "DB_NAME",
  label: "Tên database (DB_NAME)",
  placeholder: "todo_db",
  hint: "Để trống dùng todo_db. Chỉ dùng chữ cái không dấu, số và dấu gạch dưới (_), bắt đầu bằng chữ cái."
};

const S3_PREFIX_FIELD = {
  key: "S3_PREFIX",
  label: "Thư mục ảnh trên S3 (S3_PREFIX)",
  placeholder: "images/",
  hint: "Để trống dùng images/. Có thể nhập uploads/2026/. Nếu đổi thư mục, cập nhật policy ManageLabImages ở bước 6."
};

const PORTS = {
  type: "quick-vars",
  title: "Chọn nhanh mã nguồn (src1–src13) & Cổng ứng dụng FE / BE",
  hint: "Bấm chọn src được giao để tự điền cổng FE/BE và mở link Drive (vẫn sửa tay hai ô cổng bên dưới nếu đề thay đổi). Để trống nếu dùng cổng mặc định 80/8000. Nếu đổi cổng so với mã nguồn, chạy lệnh ở bước 2 trước khi build image. Hai listener ALB vẫn dùng HTTP 80.",
  presets: INF1003_SOURCE_PRESETS,
  fields: [
    { key: "FE_PORT", label: "Cổng Frontend (FE_PORT)", placeholder: "80" },
    { key: "BE_PORT", label: "Cổng Backend (BE_PORT)", placeholder: "8000" }
  ]
};

export const BAI_4_LESSON = {
  networkConfig: BAI_4_NETWORK_CONFIG,
  id: "bai-4",
  order: 4,
  progressVersion: "ecs-fargate-v2",
  copyCode: true,
  usesLabResult: false,
  skipPlatformDialog: true,
  supportsRegionSwitch: true,
  platformLabel: "AWS Console · {{AWS_REGION_NAME}} ({{AWS_REGION}}) · Windows PowerShell",
  title: "Bài 4 — Dựng website Todo ba tầng với ECS Fargate và ALB",
  summary: "Đẩy hai image lên ECR, chạy Nginx và FastAPI trên ECS Fargate qua hai ALB, lưu dữ liệu trong RDS MySQL và ảnh trên S3. Kiểm thử Auto Scaling và truy cập Frontend từ Cà Mau, Đông Nam qua VPC Peering.",
  costNote: "NAT Gateway, hai ALB, hai EC2 chi nhánh, IPv4 công khai, Fargate, RDS và lưu trữ có thể phát sinh phí. Dọn tài nguyên ở bước 23.",
  prerequisites: [
    "Máy Windows có PowerShell, Docker Desktop chạy Linux containers và AWS CLI v2.",
    "Tài khoản AWS lab có quyền triển khai ECS Fargate (mặc định Singapore ap-southeast-1, có thể đổi vùng ở bước 1).",
    "Tải và giải nén ecs-alb-asg.zip ở bước 1."
  ],
  deriveVars({ PEER_FE_IP, SUBNET_APP_A, SUBNET_APP_B } = {}, inputs) {
    const invalid = ["FE_PORT", "BE_PORT"].filter(key => {
      const value = String(inputs?.[key] ?? "").trim();
      return value && (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535);
    });
    const portError = invalid.length ? `Sửa ${invalid.join(", ")} ở bước 2. Cổng phải từ 1 đến 65535.` : "";
    const appA = SUBNET_APP_A || "10.42.10.0/24";
    const appB = SUBNET_APP_B || "10.42.11.0/24";
    const valid = isUsableAwsIpInCidr(PEER_FE_IP, appA) || isUsableAwsIpInCidr(PEER_FE_IP, appB);
    const prefix = String(inputs?.S3_PREFIX ?? "").trim().replace(/^\/+|\/+$/g, "");
    const validPrefix = prefix.split("/").every(part => /^[a-zA-Z0-9_.-]+$/.test(part) && part !== "." && part !== "..");
    const prefixError = inputs?.S3_PREFIX?.trim() && !validPrefix;
    const prefixErrorMsg = prefixError ? "Sửa S3_PREFIX. Dùng chữ không dấu, số, dấu chấm, gạch ngang hoặc gạch dưới. Ngăn cách thư mục bằng /." : "";
    const rawDbName = String(inputs?.DB_NAME ?? "").trim();
    const dbName = rawDbName || "todo_db";
    const validDbName = /^[a-z][a-z0-9_]{0,63}$/i.test(dbName);
    const dbNameError = rawDbName && !validDbName ? "Sửa DB_NAME. Chỉ dùng chữ cái không dấu, số và dấu gạch dưới (_), bắt đầu bằng chữ cái." : "";
    return {
      DB_NAME: validDbName ? dbName : "<DB_NAME>",
      S3_PREFIX: prefixError ? "<S3_PREFIX>" : prefix ? prefix + "/" : "images/",
      PREFIX_ERROR: prefixErrorMsg,
      BE_ENV_ERROR: [prefixErrorMsg, dbNameError].filter(Boolean).join(" "),
      PORT_ERROR: portError,
      PEER_ERROR: portError || (valid ? "" : `Nhập IPv4 riêng của task FE Healthy thuộc ${appA} hoặc ${appB} ở bước 20.`)
    };
  },
  varDefaults: {
    FE_PORT: "80",
    BE_PORT: "8000",
    AWS_ACCOUNT_ID: "<AWS_ACCOUNT_ID>",
    RDS_HOST: "<ENDPOINT_RDS>",
    DB_NAME: "todo_db",
    DB_USER: "bduadmin",
    DB_PASSWORD: "<MAT_KHAU_RDS>",
    S3_BUCKET: "<TEN_BUCKET_ANH>",
    PEER_FE_IP: "<IP_TASK_FE>",
    ALB_BE_DNS: "<DNS_ALB_NOI_BO>",
    ALB_FE_DNS: "<DNS_ALB_CONG_KHAI>"
  },
  steps: [
    {
      id: "buoc-1",
      title: "Chuẩn bị mã nguồn, Docker và tài khoản AWS",
      where: "browser",
      whereLabel: "AWS Console · Windows PowerShell",
      goal: "Hiểu đường đi của yêu cầu qua hai ALB và kiểm tra máy đã sẵn sàng đóng gói Backend, Frontend trước khi tạo tài nguyên.",
      blocks: [
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "Bạn sẽ làm được gì sau bài này?",
          text: "Mở một địa chỉ web, tạo công việc, đính kèm ảnh rồi tải lại trang. Nginx phục vụ giao diện và chuyển các yêu cầu `/api/*` tới FastAPI. MySQL lưu công việc, S3 lưu ảnh. Với Fargate, bạn đóng gói mã thành hai Docker image trên máy Windows. ECS dùng các image đó để chạy ứng dụng trong mạng riêng."
        },
        {
          type: "region",
          id: "bai4-region",
          title: "Chọn vùng AWS (Region) cho toàn bài 4",
          hint: "Mặc định là Asia Pacific (Singapore) — ap-southeast-1. Bạn có thể đổi sang Sydney (ap-southeast-2) hoặc vùng khác; toàn bộ link Console, lệnh PowerShell, URI ảnh ECR, JSON Task Definition (awslogs-region), tên AZ và bước Peering sẽ tự đồng bộ.",
          currentPrefix: "Toàn bộ hướng dẫn, link Console, ECR, Task Definition và tên AZ của bài đang dùng"
        },
        PORTS,
        {
          type: "architecture",
          variant: "fargate",
          title: "Sơ đồ Bài 4 · ECS Fargate trên hai vùng sẵn sàng"
        },
        {
          type: "table",
          title: "Lộ trình 23 bước",
          headers: ["Bước", "Việc cần làm", "Kết quả cần giữ"],
          rows: [
            ["1–2", "Kiểm tra công cụ, build và đẩy image lên ECR", "Hai Image URI có tag `latest`"],
            ["3–4", "Tạo VPC, subnet, route và Security Group", "Sáu subnet, năm SG"],
            ["5–6", "Tạo MySQL, S3, log và IAM", "Endpoint RDS và tên bucket"],
            ["7–9", "Tạo ALB, task definition và service", "Hai DNS của ALB, hai target Healthy"],
            ["10–11", "Thử ứng dụng, kiểm tra tải và cấu hình co giãn", "Ảnh kết quả và trạng thái service"],
            ["12–17", "Tạo mạng và máy trạm ở hai chi nhánh", "Hai phiên Session Manager"],
            ["18–20", "Tạo peering, thêm route hai chiều và mở TCP {{FE_PORT}}", "Hai peering Active và IP riêng của task FE"],
            ["21–22", "Kiểm thử từ Cà Mau và Đông Nam", "Hai ảnh có nguồn, đích và phản hồi HTTP"],
            ["23", "Dọn tài nguyên", "Kiểm tra lại các dịch vụ còn tính phí"]
          ]
        },
        {
          type: "note",
          tone: "warn",
          rich: true,
          title: "Đọc trước bước 23 để tránh phát sinh phí",
          text: "Đóng trình duyệt vẫn để các dịch vụ chạy. NAT Gateway, hai ALB, hai EC2 chi nhánh, IPv4 công khai, RDS, Fargate và lưu trữ đều có thể phát sinh phí. Bài dùng HTTP và cho phép sửa, xóa dữ liệu. Chỉ mở ALB công khai cho **My IP** và dùng dữ liệu thử."
        },
        {
          type: "list",
          ordered: true,
          title: "1.1 Chọn tài khoản và Region trên AWS Console",
          items: [
            "Đăng nhập [AWS Console {{AWS_REGION_NAME}}](https://{{AWS_REGION}}.console.aws.amazon.com/console/home?region={{AWS_REGION}}). Chọn **{{AWS_REGION_LABEL}}** (`{{AWS_REGION}}`) ở góc trên. IAM hiển thị Global là bình thường.",
            "Mở menu tài khoản, ghi lại **Account ID** để so với PowerShell ở mục 1.4.",
            "Kiểm tra tài khoản lab được phép dùng VPC, RDS, S3, ECR, ECS, ALB, CloudWatch và IAM. Cần `iam:PassRole` để gán role cho task. Lần đầu dùng ECS hoặc Auto Scaling có thể cần quyền tạo service-linked role."
          ]
        },
        {
          type: "list",
          ordered: true,
          title: "1.2 Tải và giải nén mã nguồn trên Windows",
          items: [
            "Tải tệp ZIP bên dưới. Trong File Explorer, nhấp phải vào tệp → **Extract All…**. Ví dụ, chọn thư mục đích `C:\\Lab4`.",
            "Mở thư mục vừa giải nén. Tìm `ecs-alb-asg` chứa cả `backend` và `frontend`. Nếu có hai lớp trùng tên, chọn đúng lớp chứa trực tiếp hai thư mục này.",
            "Quay lên **một cấp** để nhìn thấy thư mục `ecs-alb-asg`. Bấm thanh địa chỉ, gõ `powershell` rồi nhấn **Enter**. Giữ nguyên cửa sổ này đến bước 2."
          ]
        },
        {
          type: "download",
          href: "/guides/inf1003/ecs-alb-asg.zip",
          filename: "ecs-alb-asg.zip",
          label: "Tải mã nguồn ecs-alb-asg.zip"
        },
        {
          type: "code",
          lang: "powershell",
          label: "PowerShell · Kiểm tra đúng thư mục làm việc",
          text: "Get-Location\nTest-Path .\\ecs-alb-asg\\backend\\Dockerfile\nTest-Path .\\ecs-alb-asg\\frontend\\Dockerfile",
          caption: "Hai dòng cuối đều phải là `True`. Nếu thấy `False`, chạy `Get-ChildItem -Name` và kiểm tra lại vị trí thư mục. Chưa chuyển vào backend ở bước này."
        },
        {
          type: "list",
          ordered: true,
          title: "1.3 Kiểm tra Docker Desktop và AWS CLI",
          items: [
            "Cài và mở [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/). Chọn Linux containers, chờ Docker Engine khởi động xong.",
            "Cài [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) nếu chưa có. Sau khi cài, mở lại PowerShell tại vị trí ở mục 1.2."
          ]
        },
        {
          type: "code",
          lang: "powershell",
          label: "PowerShell · Kiểm tra phiên bản và loại container",
          text: "aws --version\ndocker --version\ndocker info --format '{{.OSType}}'",
          caption: "Tìm `aws-cli/2`, phiên bản Docker và dòng cuối `linux`. Nếu Docker chỉ in phiên bản nhưng không trả `linux`, kiểm tra Docker Engine."
        },
        {
          type: "note",
          rich: true,
          title: "1.4 Xác nhận PowerShell dùng đúng tài khoản",
          text: "Nếu đã có phiên AWS CLI, kiểm tra ngay bằng lệnh bên dưới. Nếu dùng IAM Identity Center, mở phần đăng nhập SSO trước. Với tài khoản lab được cấp phiên tạm thời, làm theo hướng dẫn đăng nhập của phòng lab. Không dán khóa bí mật vào trang hướng dẫn."
        },
        {
          type: "troubleshoot",
          title: "Đăng nhập bằng IAM Identity Center (SSO)",
          blocks: [
            {
              type: "list",
              ordered: true,
              items: [
                "Nếu chưa có profile, chạy `aws configure sso`. Điền thông tin do đơn vị cấp, chọn tài khoản và role, đặt tên profile, ví dụ `bdu-lab`.",
                "Nếu đã có profile, dùng tên hiện có. Khi trình duyệt mở, hoàn tất đăng nhập rồi quay lại PowerShell."
              ]
            },
            {
              type: "code",
              lang: "powershell",
              label: "Thay bdu-lab bằng tên profile của bạn",
              text: "$env:AWS_PROFILE = 'bdu-lab'\naws sso login --profile $env:AWS_PROFILE"
            }
          ]
        },
        {
          type: "code",
          lang: "powershell",
          label: "PowerShell · Đặt Region cho phiên hiện tại và kiểm tra Account ID",
          text: "$env:AWS_REGION = '{{AWS_REGION}}'\naws sts get-caller-identity --query Account --output text",
          caption: "So sánh 12 chữ số với Account ID ở mục 1.1. Nếu khác tài khoản, dừng trước khi tạo kho ECR."
        },
        {
          type: "note",
          rich: true,
          title: "Trước khi chuyển sang bước 2",
          text: "Giữ `.env` trong `backend/.dockerignore` để mật khẩu không đi vào Docker image. Bài này triển khai từng bước trên Console nên bỏ qua `deploy_ecs.bat`."
        }
      ],
      expect: [
        "PowerShell đang ở thư mục cha của ecs-alb-asg. Hai Dockerfile đều trả True.",
        "AWS CLI v2 trả đúng Account ID trên Console. Docker Engine trả linux."
      ],
      errors: [
        { symptom: "Một hoặc cả hai dòng Test-Path trả False.", cause: "Sai cấp thư mục hoặc đang mở trực tiếp tệp ZIP.", fix: "Giải nén, tìm thư mục chứa backend và frontend, quay lên một cấp rồi mở lại PowerShell." },
        { symptom: "docker info báo không kết nối được daemon.", cause: "Docker Engine chưa chạy.", fix: "Mở Docker Desktop, chờ Engine chạy và thử lại mục 1.3." },
        { symptom: "Unable to locate credentials hoặc ExpiredToken.", cause: "AWS CLI chưa đăng nhập hoặc phiên lab đã hết hạn.", fix: "Đăng nhập lại theo mục 1.4 và kiểm tra Account ID trong cùng cửa sổ." }
      ]
    },
    {
      id: "buoc-2",
      title: "Đưa hai image lên ECR bằng View push commands",
      where: "browser",
      whereLabel: "AWS Console · PowerShell",
      goal: "Tạo hai kho ECR riêng, đẩy image với tag `latest` và giữ lại đúng URI cho từng container.",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Bạn sẽ chuyển qua lại giữa **Chrome** để lấy lệnh do AWS tạo cho tài khoản của bạn và **PowerShell** để chạy từng lệnh. Docker đọc mã nguồn trên máy, đóng gói thành image rồi tải lên kho riêng của AWS. Hoàn thành backend trước để dễ phát hiện sai thư mục."
        },
        PORTS,
        {
          type: "code",
          lang: "powershell",
          label: "Cập nhật cổng trước khi build · chỉ áp dụng cho mã Todo trong ZIP",
          errorVar: "PORT_ERROR",
          text: String.raw`& {
  $ErrorActionPreference = 'Stop'
  $utf8 = [Text.UTF8Encoding]::new($false)
  $be = (Resolve-Path .\ecs-alb-asg\backend\Dockerfile).Path
  $fe = (Resolve-Path .\ecs-alb-asg\frontend\Dockerfile).Path
  $nginx = (Resolve-Path .\ecs-alb-asg\frontend\nginx.conf).Path
  $api = [IO.File]::ReadAllText($be)
  $web = [IO.File]::ReadAllText($fe)
  $conf = [IO.File]::ReadAllText($nginx)
  $expose = '(?m)^EXPOSE[ \t]+\d+\b'
  $port = '"--port",\s*"\d+"'
  $listen = '\blisten\s+\d+;'
  if ($api -notmatch $port -or $api -notmatch $expose -or $web -notmatch $expose -or $conf -notmatch $listen) {
    throw 'Kiem tra lai Dockerfile va nginx.conf. Chua ghi file.'
  }
  $api = $api -replace $port, '"--port", "{{BE_PORT}}"' -replace $expose, 'EXPOSE {{BE_PORT}}'
  if ($api -notmatch '--timeout-keep-alive') { $api = $api -replace '\](\s*)$', ', "--timeout-keep-alive", "65"]$1' }
  $web = $web -replace $expose, 'EXPOSE {{FE_PORT}}' -replace '(http://(?:todo_backend_\d+|backend)):\d+', '$1:{{BE_PORT}}'
  $conf = $conf -replace $listen, 'listen {{FE_PORT}};'
  [IO.File]::WriteAllText($be, $api, $utf8)
  [IO.File]::WriteAllText($fe, $web, $utf8)
  [IO.File]::WriteAllText($nginx, $conf, $utf8)
  Select-String -Path $be,$fe,$nginx -Pattern '^EXPOSE','--port','^\s*listen '
}`,
          caption: "Chạy từ thư mục cha của ecs-alb-asg. Lệnh sửa trực tiếp hai Dockerfile và nginx.conf. Kiểm tra Nginx listen {{FE_PORT}}, Uvicorn --port {{BE_PORT}} và EXPOSE tương ứng. Nếu dùng mã đề thi, kiểm tra cấu hình khởi động thực tế của từng ứng dụng."
        },
        {
          type: "note", rich: true, tone: "warn",
          text: "Nếu đổi cổng sau khi đã triển khai, build và push lại image với tag `latest`. Cập nhật SG, Target Group, revision Task Definition và ánh xạ cổng của Service ở bước 4, 7–9. Chờ target Healthy rồi lấy lại IP ở bước 20."
        },
        {
          type: "table",
          title: "Đối chiếu tên kho và thư mục build",
          headers: [
            "Lượt",
            "Kho trên ECR",
            "Thư mục phải mở khi build",
            "Dấu hiệu đúng thư mục"
          ],
          rows: [
            [
              "1",
              "`bdu-be`",
              "`ecs-alb-asg\\backend`",
              "Có `Dockerfile`, `main.py` và `requirements.txt`"
            ],
            [
              "2",
              "`bdu-fe`",
              "`ecs-alb-asg\\frontend`",
              "Có `Dockerfile`, `index.html` và `nginx.conf`"
            ]
          ]
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Trên Chrome, kiểm tra Region là **{{AWS_REGION_LABEL}}**. Tìm **Elastic Container Registry** hoặc mở [danh sách kho ECR tại {{AWS_REGION_NAME}}](https://{{AWS_REGION}}.console.aws.amazon.com/ecr/private-registry/repositories?region={{AWS_REGION}}).",
            "Trong menu bên trái, chọn **Private registry → Repositories**. Nếu đang ở trang giới thiệu, bấm **Get started** hoặc **Create repository** để mở biểu mẫu **Create private repository**.",
            "Tại **Repository name**, nhập đúng `bdu-be`. AWS đã hiển thị địa chỉ registry ở bên trái. Không nhập lại địa chỉ đó, đường dẫn máy tính hay đuôi `:latest`.",
            "Ở **Image tag mutability**, chọn **Mutable** để có thể cập nhật tag `latest` khi build lại trong lab.",
            "Ở **Encryption settings**, giữ **AES-256**. Cuộn xuống bấm **Create repository**.",
            "Quay về **Repositories**, kiểm tra có dòng `bdu-be`. Nếu vừa tạo xong, danh sách **Images** trong kho trống là bình thường."
          ],
          title: "2.1. Tạo kho riêng cho backend"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Bấm tên **bdu-be** để vào kho. Ở góc trên bên phải, bấm **View push commands**. Nếu đang ở danh sách kho, bạn cũng có thể chọn nút tròn bên cạnh tên kho rồi bấm **View push commands** khi nút sáng lên.",
            "Kiểm tra tiêu đề cửa sổ có `bdu-be`. Bạn sẽ thấy bốn mục được đánh số. Mỗi mục có biểu tượng sao chép bên cạnh lệnh.",
            "**Chọn lệnh đăng nhập theo công cụ đã cài.** Bước 1 chuẩn bị AWS CLI v2. Nếu thẻ **Windows** hiện `Get-ECRLoginCommand`, lệnh đó cần thêm AWS Tools for PowerShell. Hãy chuyển sang **macOS / Linux** để lấy dòng bắt đầu bằng `aws ecr get-login-password`. Dòng AWS CLI này dùng được trong PowerShell trên Windows khi viết trên một dòng. Nếu AWS hiển thị dấu `\\` để nối dòng, bỏ dấu đó và ghép các phần bằng khoảng trắng.",
            "Kiểm tra lệnh có `{{AWS_REGION}}` và số tài khoản trùng bước 1. Giữ cửa sổ **View push commands** mở để lần lượt sao chép từng lệnh."
          ],
          title: "2.2. Mở đúng cửa sổ lệnh của AWS"
        },
        {
          type: "note",
          rich: true,
          text: "Trong PowerShell đang mở từ bước 1, gõ `Set-Location .\\ecs-alb-asg\\backend` rồi Enter. Gõ `Get-ChildItem -Name` để kiểm tra có đủ ba file ở dòng backend trong bảng trên. Dấu chấm cuối lệnh build của AWS có nghĩa là **lấy thư mục hiện tại làm nguồn**. Nếu đứng ở thư mục cha của `ecs-alb-asg`, Docker sẽ không tìm thấy Dockerfile.",
          title: "2.3. Chạy bốn lệnh cho backend"
        },
        {
          type: "note",
          rich: true,
          text: "**Lệnh 1 · Đăng nhập Docker vào ECR**"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Sao chép **toàn bộ** lệnh số 1 trên AWS, kể cả phần sau dấu `|`. Dán vào PowerShell rồi Enter.",
            "Chờ thông báo `Login Succeeded`. Nếu chỉ thấy một chuỗi ký tự dài, bạn đã chạy thiếu phần `docker login`. Không chia sẻ chuỗi đó. Sao chép lại toàn bộ dòng.",
            "Nếu báo `Unable to locate credentials` hoặc `ExpiredToken`, kiểm tra lại profile hoặc đăng nhập lại SSO ở bước 1 rồi chạy lại lệnh số 1."
          ]
        },
        {
          type: "note",
          rich: true,
          text: "**Lệnh 2 · Đóng gói backend trên máy**"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Sao chép dòng bắt đầu bằng `docker build`. Kiểm tra tên sau `-t` là `bdu-be` và cuối dòng có dấu chấm.",
            "Dán vào PowerShell rồi Enter. Lần đầu Docker cần tải image Python và cài các thư viện trong `requirements.txt`. Chờ quá trình hoàn thành.",
            "Mở **Docker Desktop → Images → Local**. Tìm `bdu-be` với tag `latest` nếu lệnh AWS không ghi tag riêng. Lúc này chưa có image trên ECR."
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Bước 8 dùng Linux/X86_64. Nếu Docker chạy trên máy ARM, thêm `--platform linux/amd64` ngay sau `docker build` ở cả hai lượt. Với Docker Linux x86_64, giữ lệnh build AWS cung cấp.",
          tone: "warn"
        },
        {
          type: "note",
          rich: true,
          text: "**Lệnh 3 · Gắn địa chỉ kho cho image**"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Sao chép dòng `docker tag`. Dòng này có hai tên image. Tên ngắn đầu tiên chỉ image trên máy. Tên dài thứ hai chứa số tài khoản, Region và tên kho AWS.",
            "Dán vào PowerShell. Giữ nguyên tag `latest` cho cả nguồn và đích. Kiểm tra tên đích kết thúc bằng `/bdu-be:latest`.",
            "Nhấn Enter. Lệnh thành công thường không in gì. Trong Docker Desktop, bạn có thể thấy cùng một Image ID có thêm tên dài kết thúc bằng `/bdu-be:latest`."
          ]
        },
        {
          type: "note",
          rich: true,
          text: "**Lệnh 4 · Tải image lên ECR**"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Sao chép dòng `docker push` vào PowerShell. Kiểm tra tên image và tag `:latest` trùng với đích ở lệnh 3.",
            "Nhấn Enter. Chờ các lớp image báo `Pushed` hoặc `Layer already exists` và cuối cùng có `digest: sha256:…`.",
            "Quay lại Chrome, đóng **View push commands**, mở **Images** rồi bấm nút làm mới. Tìm dòng có **Image tag = latest**. Chọn dòng đó → **Copy URI** hoặc mở chi tiết image để sao chép **Image URI**.",
            "Lưu URI vào ghi chú với nhãn **BE**. Kiểm tra đuôi `/bdu-be:latest`. Nút **Copy URI** ở danh sách **repository** có thể chỉ cho địa chỉ kho thiếu tag. Nếu dùng địa chỉ đó, thêm `:latest`."
          ]
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Quay về **Private registry → Repositories → Create repository**. Làm lại mục 2.1 với tên `bdu-fe`.",
            "Mở kho **bdu-fe → View push commands**. Lấy bộ lệnh mới từ kho này. Nếu dòng build hoặc push vẫn có `bdu-be`, bạn đang mở nhầm kho.",
            "Trong **cùng cửa sổ PowerShell**, từ thư mục backend gõ `Set-Location ..\\frontend`. Kiểm tra có `Dockerfile`, `index.html` và `nginx.conf` bằng `Get-ChildItem -Name`.",
            "Chạy `Get-Location` và xác nhận đường dẫn kết thúc bằng `frontend`. Nếu vẫn ở `backend`, Docker sẽ đóng gói BE dù tên kho là FE. Chạy lần lượt cả 4 lệnh của kho FE. Kiểm tra tên đích ở lệnh 3 và tên image ở lệnh 4 đều kết thúc bằng `/bdu-fe:latest`.",
            "Làm mới **Images**, mở dòng `latest` và lưu **Image URI** với nhãn **FE**. Gõ `Set-Location ..\\..` để quay lại thư mục chứa bài hướng dẫn."
          ],
          title: "2.4. Lặp lại cho frontend"
        },
        {
          type: "note",
          rich: true,
          text: "Trước khi sang bước 3, kiểm tra hai URI cùng tài khoản và Region, đúng kho FE và BE, cùng tag `latest`. Nếu thấy `tag does not exist`, đối chiếu tên đích ở lệnh 3 với tên ở lệnh 4."
        },
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Tạo kho và quản lý image trên Console](https://docs.aws.amazon.com/AmazonECR/latest/userguide/getting-started-console.html) · [Đăng nhập bằng AWS CLI hoặc PowerShell](https://docs.aws.amazon.com/AmazonECR/latest/userguide/registry_auth.html) · [Build, tag và push image](https://docs.aws.amazon.com/AmazonECR/latest/userguide/docker-push-ecr-image.html)"
        }
      ],
      expect: ["Hai kho bdu-be và bdu-fe đều có tag latest. Đã lưu hai Image URI cho bước 8."],
      errors: [{"symptom": "Docker báo no basic auth credentials", "cause": "Docker chưa đăng nhập đúng registry hoặc phiên đã hết hạn.", "fix": "Mở View push commands của kho tại {{AWS_REGION_NAME}}, chạy lại lệnh đăng nhập rồi push lại."}]
    },
    {
      id: "buoc-3",
      title: "Tạo VPC, 6 Subnet và cấu hình định tuyến",
      where: "browser",
      whereLabel: "AWS Console · VPC",
      goal: "Tạo `bdu-vpc` (`{{VPC_CIDR}}`) ở {{AWS_REGION_NAME}}. Chia mỗi AZ thành ba subnet Public, App và DB.",
      blocks: [
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "3.1 Tạo VPC `bdu-vpc`",
          text: "Vào **VPC → Your VPCs → Create VPC**. Chọn **VPC only** để tự tạo các subnet ở mục 3.2. Bấm vào từng giá trị trong bảng để sao chép."
        },
        {
          type: "table",
          title: "Thông số tạo VPC",
          headers: ["Trường", "Giá trị"],
          rows: [
            ["Resources to create", "`VPC only`"],
            ["Name tag", "`bdu-vpc`"],
            ["IPv4 CIDR manual input", "`{{VPC_CIDR}}`"],
            ["IPv6 CIDR block", "No IPv6 CIDR block"],
            ["Tenancy", "Default"]
          ]
        },
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "Bật DNS và gắn tag quản lý",
          text: "Bấm **Create VPC**. Chọn `bdu-vpc` → **Actions → Edit VPC settings** → bật **DNS resolution** và **DNS hostnames** → **Save changes**. Ghi lại VPC ID. Gắn tag `Project` = `bdu-bai4`. Bài 3 và Bài 4 dùng cùng tên tài nguyên. Kiểm tra VPC ID và CIDR `{{VPC_CIDR}}` trước khi chọn hoặc xóa tài nguyên."
        },
        {
          type: "table",
          title: "3.2 Tạo đủ 6 Subnet (VPC → Subnets → Create subnet)",
          headers: ["Tên subnet", "AZ", "IPv4 CIDR", "Vai trò"],
          rows: [
            ["`bdu-public-a`", "`{{AZ_A}}`", "`{{SUBNET_PUBLIC_A}}`", "ALB công khai và NAT Gateway"],
            ["`bdu-public-b`", "`{{AZ_B}}`", "`{{SUBNET_PUBLIC_B}}`", "ALB công khai"],
            ["`bdu-app-a`", "`{{AZ_A}}`", "`{{SUBNET_APP_A}}`", "Task FE, BE và ALB nội bộ"],
            ["`bdu-app-b`", "`{{AZ_B}}`", "`{{SUBNET_APP_B}}`", "Task FE, BE và ALB nội bộ"],
            ["`bdu-db-a`", "`{{AZ_A}}`", "`{{SUBNET_DB_A}}`", "RDS · DB subnet group"],
            ["`bdu-db-b`", "`{{AZ_B}}`", "`{{SUBNET_DB_B}}`", "RDS · DB subnet group"]
          ],
          caption: "Chọn VPC ID của `bdu-vpc`. Trong **Subnet settings**, nhập tên, chọn AZ và điền **IPv4 subnet CIDR block** theo dòng đầu. Bấm **Add new subnet** năm lần để nhập các dòng còn lại rồi bấm **Create subnet**."
        },
        {
          type: "note",
          rich: true,
          tone: "warn",
          title: "Kiểm tra trước khi tạo gateway",
          text: "Lọc **Subnets** theo VPC ID. Mỗi AZ phải có một Public, một App và một DB. Với bốn subnet App và DB, vào **Actions → Edit subnet settings** và kiểm tra **Enable auto-assign public IPv4 address** đang tắt. Nếu đã tạo đủ mạng bằng trình tạo tự động, đối chiếu CIDR để dùng lại các subnet tương ứng."
        },
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "3.3 Tạo và gắn Internet Gateway",
          text: "**VPC → Internet gateways → Create internet gateway** → nhập `bdu-igw` → **Create internet gateway**. Chọn gateway vừa tạo → **Actions → Attach to a VPC** → chọn `bdu-vpc` → **Attach internet gateway**. Chờ trạng thái **Attached**."
        },
        {
          type: "table",
          title: "3.4 Route table công khai (VPC → Route tables → Create route table)",
          headers: ["Route table", "VPC", "Routes → Edit routes → Add route", "Subnet associations"],
          rows: [
            ["`bdu-rt-public`", "`bdu-vpc`", "`0.0.0.0/0` → Internet Gateway `bdu-igw`", "`bdu-public-a`, `bdu-public-b`"]
          ],
          caption: "Nhập Name và chọn VPC → **Create route table**. Thêm route như bảng → **Save changes**. Mở **Subnet associations → Edit subnet associations**, tick hai subnet Public → **Save associations**. Giữ route `local`."
        },
        {
          type: "table",
          title: "3.5 Tạo 1 NAT Gateway (VPC → NAT gateways → Create NAT gateway)",
          headers: ["Tên", "Subnet", "Connectivity type", "Elastic IP"],
          rows: [
            ["`bdu-nat-a`", "`bdu-public-a`", "Public", "Allocate Elastic IP"]
          ],
          caption: "Chọn **Zonal** nếu có lựa chọn phạm vi. Bấm **Create NAT gateway** và chờ **Available**. Ghi lại Allocation ID để giải phóng ở bước 23. Hai AZ dùng chung một NAT cho bài lab."
        },
        {
          type: "table",
          title: "3.6 Tạo các Route Table riêng tư trong bdu-vpc",
          headers: ["Route table", "Route bổ sung", "Subnet associations"],
          rows: [
            ["`bdu-rt-private-a`", "`0.0.0.0/0` → NAT Gateway `bdu-nat-a`", "`bdu-app-a`"],
            ["`bdu-rt-private-b`", "`0.0.0.0/0` → NAT Gateway `bdu-nat-a`", "`bdu-app-b`"],
            ["`bdu-rt-db`", "Chỉ giữ `{{VPC_CIDR}}` → `local`", "`bdu-db-a`, `bdu-db-b`"]
          ],
          caption: "Lặp lại thao tác ở mục 3.4 cho từng dòng. Hai bảng App chọn **NAT Gateway** làm Target. Với bảng DB, bỏ qua bước thêm route và gắn thẳng hai subnet DB."
        },
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "3.7 Đối chiếu đường đi của sáu subnet",
          text: "Trong **VPC → Subnets**, chọn từng subnet → tab **Route table**. Public đi qua IGW, App đi qua NAT để task tải image và gửi log, DB chỉ có route nội bộ. Nếu sai, sửa **Subnet associations** của bảng tương ứng."
        }
      ],
      expect: ["Có sáu subnet trên hai AZ. Hai subnet Public ra IGW, hai subnet App dùng chung một NAT, hai subnet DB chỉ có route local."],
      errors: [
        {
          symptom: "Không chọn được Internet Gateway",
          cause: "Gateway chưa gắn vào VPC.",
          fix: "Gắn bdu-igw vào bdu-vpc ở mục 3.3."
        },
        {
          symptom: "Task không kéo được image",
          cause: "Thiếu đường ra từ App hoặc NAT nằm sai subnet.",
          fix: "Kiểm tra route App → NAT, NAT ở Public A và route Public A → IGW."
        }
      ]
    },
    {
      id: "buoc-4",
      title: "Tạo 5 Security Group và cấu hình Inbound rules",
      where: "browser",
      whereLabel: "AWS Console · Security Groups",
      goal: "Cho phép đúng đường đi từ IP của bạn qua ALB công khai → FE → ALB nội bộ → BE → RDS.",
      blocks: [
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "4.1 Tạo 5 Security Group trong `bdu-vpc`",
          text: "Vào **EC2 → Security Groups → Create security group**. Tạo đủ năm nhóm theo bảng dưới. Mỗi lần nhập **Security group name**, mô tả ngắn bằng tiếng Anh và chọn VPC `bdu-vpc`. Tạm để trống inbound, giữ outbound mặc định → **Create security group**. Ghi lại từng ID `sg-…`."
        },
        {
          type: "table",
          title: "4.2 Cấu hình Inbound cho 5 Security Group",
          headers: ["Security Group", "Inbound Type / Port", "Source"],
          rows: [
            ["`bdu-sg-public-alb`", "HTTP · TCP `80`", "My IP · IPv4 công khai của bạn /32"],
            ["`bdu-sg-fe`", "Custom TCP · `{{FE_PORT}}`", "`bdu-sg-public-alb`"],
            ["`bdu-sg-internal-alb`", "HTTP · TCP `80`", "`bdu-sg-fe`"],
            ["`bdu-sg-be`", "Custom TCP · `{{BE_PORT}}`", "`bdu-sg-internal-alb`"],
            ["`bdu-sg-db`", "MySQL/Aurora · TCP `3306`", "`bdu-sg-be`"]
          ],
          caption: "Chọn từng nhóm → **Inbound rules → Edit inbound rules → Add rule**. Điền Type và Port. Dòng đầu chọn **My IP**. Bốn dòng còn lại chọn **Custom**, dán ID của SG ở cột Source, chọn kết quả rồi bấm **Save rules**."
        },
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "Phân biệt cổng ALB và cổng container",
          text: "Hai ALB đều nhận HTTP cổng `80`. ALB công khai chuyển đến Nginx cổng `{{FE_PORT}}`. ALB nội bộ chuyển tiếp đến FastAPI cổng `{{BE_PORT}}`. Vì vậy `bdu-sg-internal-alb` nhận `80` từ FE và `bdu-sg-be` nhận `{{BE_PORT}}` từ ALB nội bộ."
        },
        {
          type: "note",
          rich: true,
          tone: "warn",
          title: "Kiểm tra nguồn trước khi sang RDS",
          text: "Không mở SSH hoặc cho toàn Internet vào task và MySQL. Khi đổi mạng, cập nhật **My IP** tại `bdu-sg-public-alb`. Nếu Console tự gắn SG `default` vào tài nguyên ở các bước sau, bỏ nhóm đó và chỉ giữ SG được chỉ định."
        }
      ],
      expect: ["Có năm SG trong bdu-vpc. Chỉ ALB công khai nhận My IP. MySQL chỉ nhận TCP 3306 từ SG Backend."],
      errors: [
        {
          symptom: "Không tìm thấy SG nguồn",
          cause: "Hai nhóm khác VPC hoặc nhập sai ID.",
          fix: "Đối chiếu VPC ID, chọn Custom và tìm bằng ID sg-… của nhóm ở cột Source."
        }
      ]
    },
    {
      id: "buoc-5",
      title: "Tạo RDS MySQL riêng tư",
      where: "browser",
      whereLabel: "AWS Console",
      goal: "Tạo database {{DB_NAME}} và lấy Endpoint để điền trực tiếp vào biến môi trường (key-value) ở bước 8.",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [DB subnet group](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)"
        },
        {
          type: "list",
          title: "5.1 Tạo DB subnet group và mở trình tạo MySQL",
          ordered: true,
          items: [
            "Mở **Aurora and RDS → Subnet groups → Create DB subnet group**. Nhập `bdu-db-subgr`, mô tả `Private MySQL`, chọn VPC của bài, chọn cả hai AZ rồi chọn `bdu-db-a` (`{{SUBNET_DB_A}}`) và `bdu-db-b` (`{{SUBNET_DB_B}}`) → **Create**.",
            "Chọn **Databases → Create database → Standard create → MySQL**. Điền bảng sau."
          ]
        },
        {
          type: "table",
          title: "5.2 Cấu hình database bdu-db",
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
              "`bdu-db` / `bduadmin`"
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
              "Don't connect to an EC2 compute resource, `bdu-vpc`, `bdu-db-subgr`"
            ],
            [
              "Public access / VPC security group",
              "No, Choose existing, bỏ default và chỉ giữ `bdu-sg-db`"
            ],
            [
              "Database port",
              "`3306`"
            ],
            [
              "Additional configuration → Initial database name",
              "`{{DB_NAME}}`"
            ]
          ]
        },
        {
          type: "list",
          title: "5.3 Ghi lại Endpoint và mật khẩu DB",
          ordered: true,
          items: [
            "Xem chi phí dự kiến → **Create database**. Tên instance `bdu-db` dùng tìm trên AWS. Tên `{{DB_NAME}}` dùng trong ứng dụng. Mã `backend/main.py` ghép mật khẩu vào URL kết nối nên tránh ký tự phân cách như `@` và `/`.",
            "Khi RDS **Available**, mở **Databases → bdu-db → Connectivity & security → Endpoint & port**. Lưu **Endpoint** kết thúc bằng `.rds.amazonaws.com`, bỏ giao thức và cổng. Ghi nhớ mật khẩu để điền trực tiếp ở bước 8."
          ],
          start: 3
        },
        {
          type: "quick-vars",
          title: "Điền nhanh thông số RDS (tự điền vào JSON bước 8)",
          hint: "Nhập Endpoint RDS, tên database (DB_NAME), username và mật khẩu để bảng & JSON biến môi trường ở bước 8 tự điền sẵn.",
          fields: [
            { key: "RDS_HOST", label: "RDS Endpoint (DB_HOST)", placeholder: "bdu-db.xxxxxx.{{AWS_REGION}}.rds.amazonaws.com" },
            DB_NAME_FIELD,
            { key: "DB_USER", label: "Master username (DB_USER)", placeholder: "bduadmin" },
            { key: "DB_PASSWORD", label: "Mật khẩu RDS (DB_PASSWORD)", placeholder: "MatKhauRDS123456" }
          ]
        }
      ],
      expect: ["bdu-db ở trạng thái Available, Public access là No. Đã lưu Endpoint và mật khẩu DB."],
      errors: [{"symptom": "Task báo Unknown database {{DB_NAME}}", "cause": "Thiếu Initial database name khi tạo RDS.", "fix": "Kiểm tra tên database trong MySQL và đối chiếu DB_NAME ở bước 8."}]
    },
    {
      id: "buoc-6",
      title: "Tạo S3, CloudWatch Logs và hai IAM role",
      where: "browser",
      whereLabel: "AWS Console",
      goal: "Tách quyền ECS dùng khi khởi động task khỏi quyền Backend dùng để lưu ảnh.",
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
            "**S3 → General purpose buckets → Create bucket**. Chọn {{AWS_REGION_NAME}}, nhập tên duy nhất như `bdu-todo-images-` kèm chuỗi chữ thường và số riêng. Giữ **ACLs disabled**, **Block all public access** và mã hóa mặc định → **Create bucket**. Lưu tên bucket. BE tự tạo khóa dưới `{{S3_PREFIX}}` và cấp URL ký sẵn để trình duyệt xem ảnh.",
            "**CloudWatch → Logs → Log groups** (hoặc **Log Management**) → **Create log group**. Nhập `/ecs/bdu-bai4`, chọn retention **1 week (7 days)** → **Create**. ECS sẽ tạo từng log stream khi task chạy."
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
          title: "Chọn policy cho từng role",
          headers: [
            "Role name",
            "Ở bước Add permissions",
            "Ai dùng"
          ],
          rows: [
            [
              "`bdu-execution`",
              "Tìm và chọn `AmazonECSTaskExecutionRolePolicy`",
              "ECS kéo image và ghi log khi khởi động (không cần thêm inline policy)"
            ],
            [
              "`bdu-be-task`",
              "Bỏ trống rồi Next",
              "FastAPI gọi S3"
            ]
          ]
        },
        {
          type: "quick-vars",
          title: "Điền tên bucket và thư mục ảnh (tự điền vào JSON policy và bước 8)",
          hint: "Nhập đúng tên bucket ảnh vừa tạo để copy thẳng JSON bên dưới mà không cần sửa tay.",
          fields: [
            { key: "S3_BUCKET", label: "Tên S3 Bucket ảnh (S3_BUCKET)", placeholder: "bdu-todo-images-123456" },
            S3_PREFIX_FIELD
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Chỉ cần thêm inline policy cho **Role `bdu-be-task`** (`bdu-execution` đã đủ quyền từ `AmazonECSTaskExecutionRolePolicy`). Mở **`bdu-be-task` → Permissions → Add permissions → Create inline policy → JSON**, dán khối bên dưới rồi **Next** → đặt tên `ManageLabImages` → **Create policy**."
        },
        {
          type: "code",
          label: "6.3 bdu-be-task · ManageLabImages",
          errorVar: "PREFIX_ERROR",
          copyLabel: "Sao chép JSON S3 Policy",
          lang: "json",
          text: "{\n  \"Version\": \"2012-10-17\",\n  \"Statement\": [\n    {\"Effect\": \"Allow\", \"Action\": \"s3:ListBucket\", \"Resource\": \"arn:aws:s3:::{{S3_BUCKET}}\"},\n    {\n      \"Effect\": \"Allow\",\n      \"Action\": [\"s3:GetObject\", \"s3:PutObject\", \"s3:DeleteObject\"],\n      \"Resource\": \"arn:aws:s3:::{{S3_BUCKET}}/{{S3_PREFIX}}*\"\n    }\n  ]\n}"
        }
      ],
      expect: ["Có bucket ảnh riêng tư, log group /ecs/bdu-bai4 và hai role với policy tương ứng."],
      errors: [{"symptom": "Backend báo AccessDenied khi tải ảnh", "cause": "Sai bucket, prefix hoặc role.", "fix": "So khớp S3_BUCKET, prefix {{S3_PREFIX}} và policy ManageLabImages của task role."}]
    },
    {
      id: "buoc-7",
      title: "Tạo Target Group và 2 Application Load Balancer",
      where: "browser",
      whereLabel: "AWS Console · EC2 · Load Balancing",
      goal: "Tạo hai nhóm đích kiểu IP cho ECS Fargate, ghép mỗi ALB với đúng subnet, Security Group và listener.",
      blocks: [
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "7.1 Tạo 2 Target Group (EC2 → Target Groups → Create target group)",
          text: "Chọn **IP addresses** cho cả hai nhóm. Tạo BE trước, sau đó quay lại **Create target group** để tạo FE. Mỗi lần chỉ điền một cột trong bảng."
        },
        {
          type: "table",
          title: "Cấu hình Target Group BE và FE",
          headers: ["Trường", "BE (Backend)", "FE (Frontend)"],
          rows: [
            ["Target type", "**IP addresses**", "**IP addresses**"],
            ["Target group name", "`bdu-tg-be`", "`bdu-tg-fe`"],
            ["Protocol / Port", "HTTP · `{{BE_PORT}}`", "HTTP · `{{FE_PORT}}`"],
            ["IP address type", "IPv4", "IPv4"],
            ["VPC", "`bdu-vpc`", "`bdu-vpc`"],
            ["Protocol version", "HTTP1", "HTTP1"],
            ["Health check protocol", "HTTP", "HTTP"],
            ["Health check path", "`/api/health`", "`/`"],
            ["Advanced → Health check port", "Traffic port", "Traffic port"],
            ["Healthy threshold", "`2`", "`2`"],
            ["Interval", "`15` giây", "`15` giây"],
            ["Success codes", "`200`", "`200`"]
          ],
          caption: "Trong **Health checks → Advanced health check settings**, đối chiếu các dòng cuối. Bấm **Next → Register targets**, để trống danh sách IP và bấm **Create target group**. Nếu có trang Review, kiểm tra lại trước khi tạo."
        },
        {
          type: "note",
          rich: true,
          tone: "warn",
          title: "Vì sao hiện 0 target ở cả hai nhóm?",
          text: "Fargate dùng `awsvpc`. ECS tự đăng ký IP riêng của task khi tạo service ở bước 9. Nếu đã chọn **Instances**, tạo lại nhóm kiểu **IP addresses** trước khi gắn ALB. Kiểm tra BE dùng `/api/health` ở cổng `{{BE_PORT}}` và FE dùng `/` ở cổng `{{FE_PORT}}`."
        },
        {
          type: "table",
          title: "7.2 Tạo 2 ALB (EC2 → Load Balancers → Create load balancer → Application Load Balancer)",
          headers: ["Trường", "ALB nội bộ (BE)", "ALB công khai (FE)"],
          rows: [
            ["Load balancer name", "`bdu-alb-be`", "`bdu-alb-fe`"],
            ["Scheme", "**Internal**", "**Internet-facing**"],
            ["IP address type", "IPv4", "IPv4"],
            ["VPC", "`bdu-vpc`", "`bdu-vpc`"],
            ["Network mapping · {{AZ_A}}", "`bdu-app-a`", "`bdu-public-a`"],
            ["Network mapping · {{AZ_B}}", "`bdu-app-b`", "`bdu-public-b`"],
            ["Security groups của ALB", "`bdu-sg-internal-alb`", "`bdu-sg-public-alb`"],
            ["Listener", "HTTP `80`", "HTTP `80`"],
            ["Default action", "Forward to `bdu-tg-be`", "Forward to `bdu-tg-fe`"]
          ],
          caption: "Tạo theo cột BE trước. Trong **Network mapping**, tick hai AZ rồi chọn đúng subnet ở từng AZ. Trong **Listeners and routing**, chọn **Forward to target groups**, chọn nhóm đích → **Create load balancer**. Lặp lại cho FE."
        },
        {
          type: "note",
          rich: true,
          tone: "warn",
          title: "Kiểm tra subnet và Security Group trước khi bấm Create",
          text: "Bỏ SG `default`. ALB nội bộ dùng hai subnet App. ALB công khai dùng hai subnet Public có route ra IGW. Không dùng subnet DB cho ALB. Nếu Console cảnh báo thiếu đường ra Internet, kiểm tra lại mục 3.4."
        },
        {
          type: "quick-vars",
          title: "7.3 Ghi lại DNS của cả hai ALB",
          hint: "Trong EC2 → Load Balancers, chờ cả hai ALB Active. Chọn từng ALB → Details → DNS name. Dán tên DNS vào đúng ô để tự điền BACKEND_URL ở bước 8 và địa chỉ kiểm thử ở bước 10.",
          fields: [
            {
              key: "ALB_BE_DNS",
              label: "DNS của ALB nội bộ (bdu-alb-be)",
              placeholder: "internal-bdu-alb-be-123456.{{AWS_REGION}}.elb.amazonaws.com"
            },
            {
              key: "ALB_FE_DNS",
              label: "DNS của ALB công khai (bdu-alb-fe)",
              placeholder: "bdu-alb-fe-123456.{{AWS_REGION}}.elb.amazonaws.com"
            }
          ]
        }
      ],
      expect: ["Hai ALB Active, mỗi listener HTTP 80 chuyển tiếp đúng Target Group kiểu IP. Hai nhóm còn trống cho đến khi tạo service."],
      errors: [
        {
          symptom: "Không chọn được Target Group",
          cause: "Nhóm đích khác VPC hoặc đã gắn ALB khác.",
          fix: "Kiểm tra VPC và liên kết của nhóm trong EC2 → Target Groups."
        }
      ]
    },
    {
      id: "buoc-8",
      title: "Tạo ECS cluster và hai Task Definition",
      where: "browser",
      whereLabel: "AWS Console",
      goal: "Khai báo image, cổng, tài nguyên, biến môi trường và log cho từng container Fargate.",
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
          title: "Tạo cluster và mở Create new task definition",
          ordered: true,
          items: [
            "Vào [ECS → Clusters](https://{{AWS_REGION}}.console.aws.amazon.com/ecs/v2/clusters?region={{AWS_REGION}}) → **Create cluster**. Nhập `bdu-cluster`, chọn **Fargate only** nếu có lựa chọn hạ tầng. Giữ các mục khác mặc định → **Create**. Chờ **Active**.",
            "Mở [Task definitions](https://{{AWS_REGION}}.console.aws.amazon.com/ecs/v2/task-definitions?region={{AWS_REGION}}) → chọn **Create new task definition with JSON** (mục **8.1b**) hoặc **Create new task definition** (điền biểu mẫu theo **8.1–8.3**). Làm cho BE rồi lặp lại cho FE."
          ]
        },
        {
          type: "quick-vars",
          title: "Điền nhanh thông số để sinh sẵn JSON Task Definition (8.1b) & bảng Key – Value",
          hint: "Nhập Account ID (12 số ở góc trên phải Console), RDS Endpoint, mật khẩu RDS, S3 Bucket ảnh và DNS ALB nội bộ để copy thẳng 2 file JSON hoàn chỉnh bên dưới.",
          fields: [
            { key: "AWS_ACCOUNT_ID", label: "AWS Account ID (12 chữ số)", placeholder: "123456789012" },
            { key: "RDS_HOST", label: "RDS Endpoint (DB_HOST)", placeholder: "bdu-db.xxxxxx.{{AWS_REGION}}.rds.amazonaws.com" },
            DB_NAME_FIELD,
            { key: "DB_USER", label: "Master username (DB_USER)", placeholder: "bduadmin" },
            { key: "DB_PASSWORD", label: "Mật khẩu RDS (DB_PASSWORD)", placeholder: "MatKhauRDS123456" },
            { key: "S3_BUCKET", label: "Tên S3 Bucket ảnh (S3_BUCKET)", placeholder: "bdu-todo-images-123456" },
            S3_PREFIX_FIELD,
            { key: "ALB_BE_DNS", label: "DNS ALB nội bộ (bdu-alb-be)", placeholder: "internal-bdu-alb-be-123456.{{AWS_REGION}}.elb.amazonaws.com" }
          ]
        },
        {
          type: "note",
          rich: true,
          title: "Kiểm tra nhóm log trước khi dùng JSON",
          tone: "warn",
          text: "Mở **CloudWatch → Logs → Log groups** tại **{{AWS_REGION_NAME}} ({{AWS_REGION}})**. Tìm đúng tên `/ecs/bdu-bai4` ở bước 6.1. Nếu thiếu, chọn **Create log group**, nhập `/ecs/bdu-bai4`, chọn **1 week (7 days)** rồi bấm **Create**. Cả BE và FE chỉ tạo log stream trong nhóm này. Nếu thiếu nhóm, Task Definition vẫn có thể hiện **ACTIVE** nhưng task sẽ dừng khi khởi động."
        },
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "8.1b · Cách nhanh: Tạo Task Definition bằng file JSON",
          text: "Vào **ECS → Task definitions → Create new task definition → Create new task definition with JSON**. Xóa hết JSON mẫu trên màn hình, dán nguyên khối **Backend** bên dưới → bấm **Create**. Sau đó mở lại **Create new task definition with JSON**, dán nguyên khối **Frontend** → bấm **Create**. Dùng cách này thì **bỏ qua 8.1, 8.2, 8.3** và sang thẳng bước 9."
        },
        {
          type: "code",
          lang: "json",
          label: "8.1b · JSON Task Definition Backend (bdu-be · cổng {{BE_PORT}})",
          errorVar: "BE_ENV_ERROR",
          copyLabel: "Sao chép JSON BE",
          text:
            '{\n' +
            '  "family": "bdu-be",\n' +
            '  "networkMode": "awsvpc",\n' +
            '  "requiresCompatibilities": ["FARGATE"],\n' +
            '  "cpu": "512",\n' +
            '  "memory": "1024",\n' +
            '  "runtimePlatform": {\n' +
            '    "cpuArchitecture": "X86_64",\n' +
            '    "operatingSystemFamily": "LINUX"\n' +
            '  },\n' +
            '  "executionRoleArn": "arn:aws:iam::{{AWS_ACCOUNT_ID}}:role/bdu-execution",\n' +
            '  "taskRoleArn": "arn:aws:iam::{{AWS_ACCOUNT_ID}}:role/bdu-be-task",\n' +
            '  "containerDefinitions": [\n' +
            '    {\n' +
            '      "name": "backend",\n' +
            '      "image": "{{AWS_ACCOUNT_ID}}.dkr.ecr.{{AWS_REGION}}.amazonaws.com/bdu-be:latest",\n' +
            '      "essential": true,\n' +
            '      "portMappings": [\n' +
            '        {\n' +
            '          "containerPort": {{BE_PORT}},\n' +
            '          "hostPort": {{BE_PORT}},\n' +
            '          "protocol": "tcp"\n' +
            '        }\n' +
            '      ],\n' +
            '      "environment": [\n' +
            '        { "name": "DB_HOST", "value": "{{RDS_HOST}}" },\n' +
            '        { "name": "DB_PORT", "value": "3306" },\n' +
            '        { "name": "DB_NAME", "value": "{{DB_NAME}}" },\n' +
            '        { "name": "DB_USER", "value": "{{DB_USER}}" },\n' +
            '        { "name": "DB_PASSWORD", "value": "{{DB_PASSWORD}}" },\n' +
            '        { "name": "S3_BUCKET", "value": "{{S3_BUCKET}}" },\n' +
            '        { "name": "S3_PREFIX", "value": "{{S3_PREFIX}}" }\n' +
            '      ],\n' +
            '      "logConfiguration": {\n' +
            '        "logDriver": "awslogs",\n' +
            '        "options": {\n' +
            '          "awslogs-group": "/ecs/bdu-bai4",\n' +
            '          "awslogs-region": "{{AWS_REGION}}",\n' +
            '          "awslogs-stream-prefix": "be"\n' +
            '        }\n' +
            '      }\n' +
            '    }\n' +
            '  ]\n' +
            '}'
        },
        {
          type: "code",
          lang: "json",
          label: "8.1b · JSON Task Definition Frontend (bdu-fe · cổng {{FE_PORT}})",
          copyLabel: "Sao chép JSON FE",
          text:
            '{\n' +
            '  "family": "bdu-fe",\n' +
            '  "networkMode": "awsvpc",\n' +
            '  "requiresCompatibilities": ["FARGATE"],\n' +
            '  "cpu": "256",\n' +
            '  "memory": "512",\n' +
            '  "runtimePlatform": {\n' +
            '    "cpuArchitecture": "X86_64",\n' +
            '    "operatingSystemFamily": "LINUX"\n' +
            '  },\n' +
            '  "executionRoleArn": "arn:aws:iam::{{AWS_ACCOUNT_ID}}:role/bdu-execution",\n' +
            '  "containerDefinitions": [\n' +
            '    {\n' +
            '      "name": "frontend",\n' +
            '      "image": "{{AWS_ACCOUNT_ID}}.dkr.ecr.{{AWS_REGION}}.amazonaws.com/bdu-fe:latest",\n' +
            '      "essential": true,\n' +
            '      "portMappings": [\n' +
            '        {\n' +
            '          "containerPort": {{FE_PORT}},\n' +
            '          "hostPort": {{FE_PORT}},\n' +
            '          "protocol": "tcp"\n' +
            '        }\n' +
            '      ],\n' +
            '      "environment": [\n' +
            '        { "name": "BACKEND_URL", "value": "http://{{ALB_BE_DNS}}" },\n' +
            '        { "name": "API_CACHE_SECONDS", "value": "0" }\n' +
            '      ],\n' +
            '      "logConfiguration": {\n' +
            '        "logDriver": "awslogs",\n' +
            '        "options": {\n' +
            '          "awslogs-group": "/ecs/bdu-bai4",\n' +
            '          "awslogs-region": "{{AWS_REGION}}",\n' +
            '          "awslogs-stream-prefix": "fe"\n' +
            '        }\n' +
            '      }\n' +
            '    }\n' +
            '  ]\n' +
            '}'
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
              "`bdu-be`",
              "`bdu-fe`"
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
              "`bdu-be-task`",
              "Để trống (`-`)"
            ],
            [
              "Task execution role",
              "`bdu-execution`",
              "`bdu-execution`"
            ],
            [
              "Container → Name",
              "`backend`",
              "`frontend`"
            ],
            [
              "Image URI",
              "URI kết thúc bằng `/bdu-be:latest`",
              "URI kết thúc bằng `/bdu-fe:latest`"
            ],
            [
              "Port mappings → Container port / Protocol",
              "**{{BE_PORT}} / TCP**",
              "**{{FE_PORT}} / TCP**"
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
          text: "Mở **Add individually → Add environment variable** để nhập từng cặp **Key – Value** (tất cả chọn kiểu `Value`). Nếu đã dùng file JSON ở **8.1b**, bỏ qua mục này.",
          title: "8.2. Environment variables (Key – Value)"
        },
        {
          type: "note",
          rich: true,
          text: "**Chỉ cho backend**"
        },
        {
          type: "table",
          title: "Backend · thông số MySQL và S3 (Key – Value)",
          headers: [
            "Key",
            "Value type",
            "Value"
          ],
          rows: [
            [
              "`DB_HOST`",
              "Value",
              "`{{RDS_HOST}}`"
            ],
            [
              "`DB_PORT`",
              "Value",
              "`3306`"
            ],
            [
              "`DB_NAME`",
              "Value",
              "`{{DB_NAME}}`"
            ],
            [
              "`DB_USER`",
              "Value",
              "`{{DB_USER}}`"
            ],
            [
              "`DB_PASSWORD`",
              "Value",
              "`{{DB_PASSWORD}}`"
            ],
            [
              "`S3_BUCKET`",
              "Value",
              "`{{S3_BUCKET}}` (bỏ `s3://`, để trống nếu tắt ảnh)"
            ],
            [
              "`S3_PREFIX`",
              "Value",
              "`{{S3_PREFIX}}`"
            ]
          ]
        },
        {
          type: "code",
          lang: "json",
          label: "JSON environment sẵn cho container backend",
          errorVar: "BE_ENV_ERROR",
          copyLabel: "Sao chép JSON env Backend",
          text: "{\n  \"environment\": [\n    {\"name\": \"DB_HOST\", \"value\": \"{{RDS_HOST}}\"},\n    {\"name\": \"DB_PORT\", \"value\": \"3306\"},\n    {\"name\": \"DB_NAME\", \"value\": \"{{DB_NAME}}\"},\n    {\"name\": \"DB_USER\", \"value\": \"{{DB_USER}}\"},\n    {\"name\": \"DB_PASSWORD\", \"value\": \"{{DB_PASSWORD}}\"},\n    {\"name\": \"S3_BUCKET\", \"value\": \"{{S3_BUCKET}}\"},\n    {\"name\": \"S3_PREFIX\", \"value\": \"{{S3_PREFIX}}\"}\n  ]\n}"
        },
        {
          type: "note",
          rich: true,
          text: "ECS cung cấp `AWS_REGION` cho task. Không thêm access key. Nếu đổi mật khẩu RDS, tạo revision mới cập nhật `DB_PASSWORD` rồi **Update service → Force new deployment** cho BE."
        },
        {
          type: "note",
          rich: true,
          text: "**Chỉ cho frontend**"
        },
        {
          type: "table",
          title: "Frontend · địa chỉ API nội bộ (Key – Value)",
          headers: [
            "Key",
            "Value type",
            "Value"
          ],
          rows: [
            [
              "`BACKEND_URL`",
              "Value",
              "`http://{{ALB_BE_DNS}}`"
            ],
            [
              "`API_CACHE_SECONDS`",
              "Value",
              "`0` để quan sát request đến BE"
            ]
          ]
        },
        {
          type: "code",
          lang: "json",
          label: "JSON environment sẵn cho container frontend",
          copyLabel: "Sao chép JSON env Frontend",
          text: "{\n  \"environment\": [\n    {\"name\": \"BACKEND_URL\", \"value\": \"http://{{ALB_BE_DNS}}\"},\n    {\"name\": \"API_CACHE_SECONDS\", \"value\": \"0\"}\n  ]\n}"
        },
        {
          type: "note",
          rich: true,
          text: "Nếu còn thấy <DNS_ALB_NOI_BO>, quay lại mục 7.3 và điền DNS nội bộ. Chỉ dùng DNS, bỏ `/api` và phần cổng container vì Nginx chuyển tiếp đường dẫn đến listener cổng 80."
        },
        {
          type: "note",
          rich: true,
          text: "Bật **Use log collection**, chọn **Amazon CloudWatch** với driver `awslogs`. Đặt các dòng sau.",
          title: "8.3. Cấu hình CloudWatch Logs khi điền biểu mẫu"
        },
        {
          type: "table",
          title: "Gửi log của hai container về CloudWatch",
          headers: [
            "Key",
            "BE",
            "FE"
          ],
          rows: [
            [
              "`awslogs-group`",
              "`/ecs/bdu-bai4`",
              "`/ecs/bdu-bai4`"
            ],
            [
              "`awslogs-region`",
              "`{{AWS_REGION}}`",
              "`{{AWS_REGION}}`"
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
          text: "**Kiểm tra** trong Task definitions có hai family với revision **ACTIVE**. Mở revision BE → **JSON**, đối chiếu mảng `environment` đã có đủ `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `S3_BUCKET`, `S3_PREFIX` đúng giá trị (không còn placeholder `<...>`).",
          tone: "info"
        }
      ],
      expect: ["Có hai revision Active. BE dùng cổng đã chọn ở bước 2 và biến môi trường key-value. FE dùng cổng đã chọn và DNS ALB nội bộ."],
      errors: [{"symptom": "Không thấy log stream", "cause": "Task chưa chạy hoặc cấu hình log sai.", "fix": "Sau khi tạo service, kiểm tra log group, Region và execution role."}]
    },
    {
      id: "buoc-9",
      title: "Tạo ECS Service cho Backend rồi Frontend",
      where: "browser",
      whereLabel: "AWS Console",
      goal: "Chạy mỗi service một task trong App A/B và gắn vào listener đã tạo ở bước 7.",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Triển khai ECS service](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/create-service-console-v2.html)"
        },
        {
          type: "note",
          rich: true,
          tone: "warn",
          title: "Nếu service đã tạo nhưng có 0 task chạy",
          text: "Mở **Service → Events**. Nếu thấy `ResourceInitializationError` kèm `The specified log group does not exist`, tạo nhóm `/ecs/bdu-bai4` tại {{AWS_REGION_NAME}} theo bước 6.1. Với mỗi service đã **FAILED**, chọn **Update service → Force new deployment → Update**. Nếu ECS đang thử lại, theo dõi task mới trong **Tasks**. Không cần tạo lại Task Definition khi tên nhóm và Region đã đúng."
        },
        {
          type: "note",
          rich: true,
          text: "Vào **ECS → Clusters → bdu-cluster → Services → Create**. Đọc cột BE trước. Khi BE đã Healthy, quay lại đây tạo service thứ hai theo cột FE."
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
              "`bdu-be`",
              "`bdu-fe`"
            ],
            [
              "Task definition revision",
              "Revision vừa kiểm tra",
              "Revision vừa kiểm tra"
            ],
            [
              "Service name",
              "`bdu-svc-be`",
              "`bdu-svc-fe`"
            ],
            [
              "Environment → Existing cluster",
              "`bdu-cluster`",
              "`bdu-cluster`"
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
              "`bdu-vpc`",
              "`bdu-vpc`"
            ],
            [
              "Subnets",
              "`bdu-app-a`, `bdu-app-b`",
              "`bdu-app-a`, `bdu-app-b`"
            ],
            [
              "Use an existing security group",
              "`bdu-sg-be`",
              "`bdu-sg-fe`"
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
          text: "Trong **Compute configuration – advanced**, giữ mặc định **Capacity provider strategy → FARGATE** (Base 0, Weight 1, Platform version LATEST) hoặc chọn **Launch type → FARGATE**. Giữ **Rolling update** và bật AZ rebalancing. Trong **Networking**, bấm dấu × để bỏ các subnet thừa và security group `default`.\n\n**Chưa bấm Create vội** — cuộn tiếp xuống mục **Load balancing – optional** ở bước **9.2** ngay bên dưới để gắn ALB và Target Group."
        },
        {
          type: "note",
          rich: true,
          text: "Ngay trên màn hình đó, mở **Load balancing – optional**, tích chọn **Use load balancing** → chọn **Application Load Balancer**. Bỏ qua *Service Connect*, *Service discovery*, *Gateway* và *VPC Lattice*.",
          title: "9.2. Gắn Load Balancer (Load balancing – optional)"
        },
        {
          type: "table",
          title: "Chọn lần lượt 4 ô từ trên xuống trong Load balancer - 1",
          headers: [
            "Ô trên AWS Console",
            "Backend (`bdu-svc-be`)",
            "Frontend (`bdu-svc-fe`)"
          ],
          rows: [
            [
              "1. **Container**",
              "`backend {{BE_PORT}}:{{BE_PORT}}`",
              "`frontend {{FE_PORT}}:{{FE_PORT}}`"
            ],
            [
              "2. **Load balancer** *(chọn cái đã tạo ở bước 7)*",
              "`bdu-alb-be` *(internal)*",
              "`bdu-alb-fe` *(internet-facing)*"
            ],
            [
              "3. **Listener**",
              "`HTTP:80`",
              "`HTTP:80`"
            ],
            [
              "4. **Target group** *(Target type: IP)*",
              "`bdu-tg-be`",
              "`bdu-tg-fe`"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "**Nếu lỡ bấm Create trước khi gắn Load Balancer:** không cần xóa service! Vào lại service đó → bấm **Update service** → mở **Load balancing – optional** → tích **Use load balancing**, chọn đúng 4 ô như bảng trên rồi bấm **Update**. Nếu giao diện AWS có nút radio cho Listener/Target group, nhớ chọn **Use an existing listener** và **Use an existing target group** (không tạo mới).",
          tone: "warn"
        },
        {
          type: "note",
          rich: true,
          text: "Giữ **Service auto scaling – optional** tắt (sẽ bật ở bước 11 để dễ tìm lỗi lúc chạy lần đầu). Cuối cùng bấm **Create** (hoặc **Update**)."
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Mở service vừa tạo → tab **Tasks**. Chờ **Running = 1 / Desired = 1** (nếu task tự dừng, bấm vào task xem **Stopped reason** và tab **Logs**).",
            "Vào **EC2 → Target Groups → chọn `bdu-tg-be` (hoặc `bdu-tg-fe`) → tab Targets**. Chờ hiện **1 IP private trạng thái `Healthy`** (tầm 1–2 phút, cổng BE `{{BE_PORT}}` hoặc FE `{{FE_PORT}}`).",
            "Khi **Backend** đã `Healthy`, quay lại đầu bước 9 tạo tiếp **Frontend** theo cột Frontend. Khi cả hai đều `Healthy` thì sang **Bước 10**."
          ],
          title: "9.3. Kiểm tra Service chạy và Target Healthy"
        },
        {
          type: "note",
          rich: true,
          text: "**Nếu báo “Target type is instance but must be ip”** — tạo nhóm mới theo bước 7.1, thêm `-ip` vào tên. Mở đúng ALB → **Listeners and rules → HTTP:80 → Edit listener** → đổi **Forward to** sang nhóm mới → lưu. Trở lại ECS, làm mới danh sách rồi chọn lại listener và nhóm. Chỉ xóa nhóm cũ sau khi xác nhận không còn service hoặc listener sử dụng.",
          tone: "warn"
        }
      ],
      expect: ["Mỗi service có một task Running và một IP Healthy ở đúng target group."],
      errors: [{"symptom": "Target type is instance but must be ip", "cause": "Fargate dùng awsvpc và cần target loại IP.", "fix": "Tạo lại target group kiểu IP và cập nhật listener trước khi chọn lại trong service."}]
    },
    {
      id: "buoc-10",
      title: "Kiểm thử website, API, MySQL và S3",
      where: "browser",
      whereLabel: "AWS Console",
      goal: "Dùng DNS công khai để xác nhận cả đường đọc lẫn đường ghi dữ liệu.",
      blocks: [
        {
          type: "note",
          title: "10.1 Truy cập từ máy có IP được phép",
          rich: true,
          text: "Dán `http://` kèm **DNS công khai** vào Chrome. Mở lần lượt các đường dẫn trên cùng địa chỉ đó."
        },
        {
          type: "quick-vars",
          title: "Điền DNS của bdu-alb-fe",
          hint: "Vào EC2 → Load Balancers → bdu-alb-fe → DNS name. Sao chép tên DNS công khai ở bước 7.",
          fields: [{ key: "ALB_FE_DNS", label: "DNS công khai của ALB Frontend", placeholder: "bdu-alb-fe-123456.{{AWS_REGION}}.elb.amazonaws.com" }]
        },
        {
          type: "list",
          ordered: true,
          title: "Bấm từng địa chỉ để sao chép rồi mở trong Chrome",
          items: [
            "Giao diện · `http://{{ALB_FE_DNS}}/`",
            "Backend · `http://{{ALB_FE_DNS}}/api/health`",
            "MySQL · `http://{{ALB_FE_DNS}}/api/todos`",
            "Ảnh S3 · `http://{{ALB_FE_DNS}}/api/images`"
          ]
        },
        {
          type: "table",
          title: "10.2 Đối chiếu từng phản hồi",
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
          title: "10.3 Kiểm tra dữ liệu sau khi tải lại trang",
          rich: true,
          text: "**Kiểm tra ghi dữ liệu** bằng cách tạo công việc tên `Thử ECS`, đính kèm một ảnh nhỏ, bấm **Thêm** rồi tải lại trang. Kiểm tra công việc còn đó, ảnh mở được và S3 có đối tượng trong `{{S3_PREFIX}}`. Đánh dấu hoàn tất rồi tải lại. Cuối cùng xóa riêng công việc thử. Chỉ kiểm tra `/api/health` sẽ bỏ sót lỗi MySQL và S3.",
          tone: "info"
        },
        {
          type: "table",
          title: "10.4 Khoanh vùng sự cố theo triệu chứng",
          headers: [
            "Hiện tượng",
            "Kiểm tra đầu tiên"
          ],
          rows: [
            [
              "Docker báo no basic auth credentials",
              "Mở View push commands và chạy lại lệnh 1 ở mục 2.3. Token có hiệu lực 12 giờ"
            ],
            [
              "Task dừng với CannotPullContainerError",
              "URI, tag, Linux/X86_64, execution role, route App → NAT → Internet Gateway"
            ],
            [
              "ResourceInitializationError",
              "Đọc chi tiết lỗi. Kiểm tra execution role, kết nối ra cổng 443 và tên log group"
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
              "Kiểm tra username, mật khẩu trong environment, deployment mới, endpoint và SG DB nhận 3306 từ BE"
            ],
            [
              "Ảnh lỗi 403",
              "Tải lại để lấy URL mới. Kiểm tra task role BE, tên bucket và prefix. Giữ bucket riêng tư"
            ]
          ]
        }
      ],
      expect: ["Tải lại trang vẫn thấy công việc và mở được ảnh đã tải lên."],
      errors: [{"symptom": "Trang chủ mở được nhưng API lỗi", "cause": "FE chưa gọi được Backend.", "fix": "Đối chiếu BACKEND_URL với DNS nội bộ, target BE và SG cổng BE ở bước 4."}]
    },
    {
      id: "buoc-11",
      title: "Cấu hình CloudWatch Alarm & Auto Scaling",
      where: "browser",
      whereLabel: "AWS Console · CloudWatch & ECS",
      goal: "Tăng số task lên 2, tạo 4 CloudWatch Alarm (Period 1 phút) và gắn 4 Step scaling policy cho cả `bdu-svc-fe` và `bdu-svc-be`.",
      blocks: [
        {
          type: "note",
          rich: true,
          tone: "info",
          title: "Kiến thức nền: CloudWatch Alarm + ECS Service Auto Scaling (Step scaling)",
          text: "Dùng **CloudWatch Alarm + Step scaling** cho cả FE và BE: mỗi ECS service có một alarm tăng task và một alarm giảm task. Thời gian phản ứng phụ thuộc metric, cooldown và thời gian khởi động task Fargate. Fargate tự cấp tài nguyên chạy task nên không cần tạo EC2 Auto Scaling Group. Bảo đảm cả `bdu-svc-fe` và `bdu-svc-be` có `Min = 2`, `Max = 4` và **không** gắn đồng thời Target tracking policy trên cùng service. Tài liệu AWS · [Step scaling](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-autoscaling-stepscaling.html) · [Target tracking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-autoscaling-targettracking.html)."
        },
        {
          type: "note",
          rich: true,
          text: "Trong từng service (`bdu-svc-fe` và `bdu-svc-be`) → **Update service** → đặt **Desired tasks = 2** → **Update**. Chờ mỗi Target Group có **2 IP Healthy**. Tải lại `/api/todos` nhiều lần rồi mở **CloudWatch → Log groups → `/ecs/bdu-bai4`** để xác nhận log (`be/...` và `fe/...`) chạy trên các stream khác nhau.",
          title: "11.1 Chạy 2 task và kiểm tra CloudWatch Logs"
        },
        {
          type: "list",
          title: "11.2 Tạo 4 CloudWatch Alarm (2 cho FE, 2 cho BE)",
          intro: "Vào dịch vụ **CloudWatch (Region {{AWS_REGION_NAME}}) → Alarms → Create alarm → Select metric**:",
          items: [
            "Chọn **ECS → ClusterName, ServiceName** → tick `CPUUtilization` của đúng service tương ứng (`bdu-cluster` / `bdu-svc-fe` hoặc `bdu-cluster` / `bdu-svc-be`) → **Select metric**.",
            "Đặt **Statistic**: `Average`, **Period**: `1 minute`.",
            "Ở bước Configure actions, bấm **Remove** ở phần Notification nếu không cần SNS. Khi Console hỏi, chọn **Proceed without actions**; action Auto Scaling sẽ được gắn ở phần 11.3 bên dưới. Sau đó nhập tên, **Next → Create alarm**. Nếu sao chép alarm, kiểm tra lại dimension và xóa action cũ trước khi tạo bản mới."
          ]
        },
        {
          type: "table",
          title: "Bảng 4 CloudWatch Alarm cần tạo",
          headers: [
            "Tầng / Loại",
            "Metric (ClusterName, ServiceName)",
            "Period",
            "Threshold type",
            "Condition",
            "Datapoints to alarm (Additional configuration)",
            "Tên Alarm"
          ],
          rows: [
            [
              "**FE — Scale-out**",
              "`CPUUtilization` của `bdu-cluster` / `bdu-svc-fe`",
              "`1 minute`",
              "Static",
              "Greater/Equal `50`",
              "`1` out of `1`",
              "`bdu-fe-cpu-high`"
            ],
            [
              "**FE — Scale-in**",
              "`CPUUtilization` của `bdu-cluster` / `bdu-svc-fe`",
              "`1 minute`",
              "Static",
              "Lower/Equal `20`",
              "`2` out of `2` (hoặc `1` out of `1`)",
              "`bdu-fe-cpu-low`"
            ],
            [
              "**BE — Scale-out**",
              "`CPUUtilization` của `bdu-cluster` / `bdu-svc-be`",
              "`1 minute`",
              "Static",
              "Greater/Equal `50`",
              "`1` out of `1`",
              "`bdu-be-cpu-high`"
            ],
            [
              "**BE — Scale-in**",
              "`CPUUtilization` của `bdu-cluster` / `bdu-svc-be`",
              "`1 minute`",
              "Static",
              "Lower/Equal `20`",
              "`2` out of `2` (hoặc `1` out of `1`)",
              "`bdu-be-cpu-low`"
            ]
          ]
        },
        {
          type: "table",
          title: "11.3 Gắn 4 Step scaling policy (ECS → Clusters → bdu-cluster → chọn từng service → Update service → Service auto scaling – optional → Use service auto scaling, Min = 2, Max = 4)",
          headers: [
            "ECS Service",
            "Policy type",
            "Scaling policy name",
            "CloudWatch alarm",
            "Scaling action",
            "Cooldown period"
          ],
          rows: [
            [
              "`bdu-svc-fe`",
              "Step scaling",
              "`fe-scale-out`",
              "`bdu-fe-cpu-high`",
              "`Add` `1` `tasks`",
              "`60` seconds"
            ],
            [
              "`bdu-svc-fe`",
              "Step scaling",
              "`fe-scale-in`",
              "`bdu-fe-cpu-low`",
              "`Remove` `1` `tasks`",
              "`60` seconds"
            ],
            [
              "`bdu-svc-be`",
              "Step scaling",
              "`be-scale-out`",
              "`bdu-be-cpu-high`",
              "`Add` `1` `tasks`",
              "`60` seconds"
            ],
            [
              "`bdu-svc-be`",
              "Step scaling",
              "`be-scale-in`",
              "`bdu-be-cpu-low`",
              "`Remove` `1` `tasks`",
              "`60` seconds"
            ]
          ],
          caption: "Ở mục CloudWatch alarm chọn **Use an existing alarm**, bấm **Add scaling policy** đủ 2 policy cho mỗi service rồi bấm **Update**. Nếu service đang có sẵn Target tracking policy thì xóa trước để tránh xung đột."
        },
        {
          type: "note",
          rich: true,
          tone: "warn",
          title: "Kiểm tra chéo tránh gắn nhầm Alarm",
          text: "Policy của `bdu-svc-fe` chỉ gắn cặp alarm `bdu-fe-*` (đo trên `bdu-svc-fe`); policy của `bdu-svc-be` chỉ gắn cặp alarm `bdu-be-*` (đo trên `bdu-svc-be`).\nCác ngưỡng `1/1` và cooldown `60` giây được chọn để demo nhanh, có thể gây dao động. Với hệ thống thật, cân nhắc **target tracking** hoặc chỉnh thời gian cooldown và điều kiện dựa trên tải thực tế."
        },
        {
          type: "list",
          title: "Kiểm tra biểu đồ, Alarm và sự kiện co giãn",
          ordered: true,
          items: [
            "Mở **CloudWatch → Alarms → All alarms** để xác nhận đủ 4 alarm (`bdu-fe-cpu-high`, `bdu-fe-cpu-low`, `bdu-be-cpu-high`, `bdu-be-cpu-low`) và **CloudWatch → Metrics → ECS → ClusterName, ServiceName → `CPUUtilization`**.",
            "Trong từng ECS service, mở tab **Service auto scaling** (hoặc **Configuration and networking**) để xác nhận giới hạn **Min 2 / Max 4** và cả 2 policy **Step scaling** (`fe-scale-out`/`fe-scale-in` và `be-scale-out`/`be-scale-in`) đã gắn.",
            "Khi có tải thử làm CPU ≥ 50%, theo dõi **Scaling activities** và **Desired / Running** tăng thêm task và xuất hiện IP Healthy mới; khi CPU hạ ≤ 20%, task tự giảm về tối thiểu 2.",
            "Nếu dừng một task và ECS tạo task khác trong khi Desired vẫn là 2, đó là tự phục hồi. Chỉ kết luận Auto Scaling đã chạy khi có sự kiện của policy."
          ]
        },
        {
          type: "list",
          ordered: false,
          items: [
            "**Đổi mã** — build và push lại image với tag `latest`. Mở service tương ứng → **Update service → Force new deployment**. Chờ task mới Healthy rồi kiểm tra lại bước 10.",
            "**Đưa lên tên miền** — trước khi dùng dữ liệu thực, bổ sung xác thực và phân quyền cho API. Xin chứng chỉ ACM tại {{AWS_REGION_NAME}} cho tên miền của bạn, xác thực DNS, thêm listener HTTPS 443 trên ALB công khai chuyển đến nhóm FE, mở 443 cho nguồn được phép và trỏ DNS tới ALB. Thử HTTPS thành công rồi chuyển HTTP 80 sang redirect HTTPS. Không đưa ALB nội bộ ra Internet."
          ],
          title: "11.4 Cập nhật, quay lại bản trước và HTTPS"
        }
      ],
      explain: [
        "CloudWatch Alarm sẽ chuyển sang In alarm khi CPU vượt ngưỡng và kích hoạt Step scaling policy để ECS thêm hoặc bớt task trong khoảng Min = 2 đến Max = 4."
      ],
      expect: ["4 CloudWatch Alarm (Period 1 phút: bdu-fe-cpu-high, bdu-fe-cpu-low, bdu-be-cpu-high, bdu-be-cpu-low) đã tạo, gắn đúng 4 Step scaling policy vào bdu-svc-fe và bdu-svc-be (Min 2 / Max 4) và đã kiểm tra CloudWatch Logs."],
      errors: [{"symptom": "Có task mới nhưng Desired không đổi", "cause": "ECS có thể đang thay task lỗi.", "fix": "Kiểm tra Scaling activities và xem Desired có thay đổi do policy hay không."}]
    },
    ...createBranchSteps({ first: 12, ecs: true }),
    {
      id: "buoc-23",
      title: "Dọn tài nguyên và kiểm tra chi phí",
      where: "browser",
      whereLabel: "AWS Console",
      goal: "Xóa đúng tài nguyên của Bài 4 theo thứ tự phụ thuộc, giữ lại dữ liệu cần dùng.",
      blocks: [
        {
          type: "note",
          title: "23.1 Xác nhận phạm vi trước khi xóa",
          rich: true,
          text: "**Chỉ xóa tài nguyên thuộc bài này.** Sao lưu dữ liệu cần giữ trước khi xóa. Đối chiếu tên, VPC và Region ở mỗi màn hình.",
          tone: "warn"
        },
        {
          type: "list",
          title: "23.2 Thứ tự dọn tài nguyên",
          ordered: false,
          items: [
            "Lưu ảnh kiểm thử rồi terminate cm-pc và dn-pc. Gỡ hai rule của cm-sg và dn-sg khỏi bdu-sg-fe. Xóa sáu route peering ở bước 19, sau đó xóa cm-main và dn-main.",
            "Khi ENI của hai máy đã được giải phóng, xóa cm-vpc và dn-vpc cùng subnet, SG, bảng định tuyến và IGW tương ứng. Chỉ xóa instance profile và role bdu-branch-ssm nếu không dùng chung.",
            "ECS → từng service → gỡ scaling policy, hạ Desired về 0 rồi xóa service. Xóa 4 CloudWatch Alarms (`bdu-fe-cpu-high`, `bdu-fe-cpu-low`, `bdu-be-cpu-high`, `bdu-be-cpu-low`). Chờ task dừng, xóa cluster. Deregister các revision của lab rồi xóa revision nếu không cần dùng lại.",
            "EC2 → xóa hai ALB, chờ listener được gỡ rồi xóa hai target group.",
            "RDS → xóa DB. Nếu cần giữ dữ liệu, tạo final snapshot. Nếu chỉ có dữ liệu thử và chấp nhận mất dữ liệu, bỏ final snapshot và retained backups. Chờ DB xóa xong rồi xóa DB subnet group. Kiểm tra **Snapshots** vì bản lưu có thể tiếp tục tính phí.",
            "VPC → NAT gateways → ghi lại Allocation ID rồi xóa NAT. Chờ **Deleted** → Elastic IPs → chọn đúng IP đã tách → **Release Elastic IP addresses**.",
            "S3 → Empty rồi xóa bucket lab. ECR → xóa image và hai repository. Xóa log group.",
            "VPC → Your VPCs → chọn `bdu-vpc` → **Delete VPC**. Rà danh sách phụ thuộc. Nếu bị chặn, kiểm tra **EC2 → Network Interfaces** để tìm dịch vụ còn giữ mạng.",
            "IAM → xóa hai role riêng của lab nếu không dùng chung. Nếu đã thêm HTTPS, kiểm tra riêng DNS và chứng chỉ đã tạo.",
            "Kiểm tra lại ECS, RDS, Load Balancers, NAT gateways, Elastic IPs và **Billing → Bills**. Dữ liệu chi phí có độ trễ."
          ]
        }
      ],
      expect: ["Đã kiểm tra service, RDS, ALB, NAT, Elastic IP, snapshot và các tài nguyên lưu trữ còn lại."],
      errors: [{"symptom": "Delete VPC báo còn tài nguyên phụ thuộc", "cause": "Một dịch vụ còn giữ network interface.", "fix": "Tra Description của ENI để tìm dịch vụ, chờ dịch vụ xóa xong rồi thử lại."}]
    }
  ]
};
