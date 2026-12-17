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
          text: "aws sts get-caller-identity --query Account --output text\ndocker info --format '{{.OSType}}'\nTest-Path .\\ecs-alb-asg\\backend\\Dockerfile\nTest-Path .\\ecs-alb-asg\\frontend\\Dockerfile"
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
      title: "Đưa hai image lên ECR bằng View push commands",
      where: "browser",
      whereLabel: "AWS Console · PowerShell",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Bạn sẽ chuyển qua lại giữa **Chrome** để lấy lệnh do AWS tạo cho tài khoản của bạn và **PowerShell** để chạy từng lệnh. Docker đọc mã nguồn trên máy, đóng gói thành image rồi tải lên kho riêng của AWS. Hoàn thành backend trước để dễ phát hiện sai thư mục."
        },
        {
          type: "table",
          headers: [
            "Lượt",
            "Kho trên ECR",
            "Thư mục phải mở khi build",
            "Dấu hiệu đúng thư mục"
          ],
          rows: [
            [
              "1",
              "`bdu-ecs-be`",
              "`ecs-alb-asg\\backend`",
              "Có `Dockerfile`, `main.py` và `requirements.txt`"
            ],
            [
              "2",
              "`bdu-ecs-fe`",
              "`ecs-alb-asg\\frontend`",
              "Có `Dockerfile`, `index.html` và `nginx.conf`"
            ]
          ]
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Trên Chrome, kiểm tra Region là **Asia Pacific (Singapore)**. Tìm **Elastic Container Registry** hoặc mở [danh sách kho ECR tại Singapore](https://ap-southeast-1.console.aws.amazon.com/ecr/private-registry/repositories?region=ap-southeast-1).",
            "Trong menu bên trái, chọn **Private registry → Repositories**. Nếu đang ở trang giới thiệu, bấm **Get started** hoặc **Create repository** để mở biểu mẫu **Create private repository**.",
            "Tại **Repository name**, nhập đúng `bdu-ecs-be`. AWS đã hiển thị địa chỉ registry ở bên trái. Không nhập lại địa chỉ đó, đường dẫn máy tính hay đuôi `:v1`.",
            "Ở **Image tag mutability**, chọn **Immutable** và để trống phần ngoại lệ. Khi đã có tag `v1`, ECR sẽ từ chối ghi đè tag đó. Bản tiếp theo sẽ dùng `v2`.",
            "Ở **Encryption settings**, giữ **AES-256**. Cuộn xuống bấm **Create repository**.",
            "Quay về **Repositories**, kiểm tra có dòng `bdu-ecs-be`. Nếu vừa tạo xong, danh sách **Images** trong kho trống là bình thường."
          ],
          title: "2.1. Tạo kho riêng cho backend"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Bấm tên **bdu-ecs-be** để vào kho. Ở góc trên bên phải, bấm **View push commands**. Nếu đang ở danh sách kho, bạn cũng có thể chọn nút tròn bên cạnh tên kho rồi bấm **View push commands** khi nút sáng lên.",
            "Kiểm tra tiêu đề cửa sổ có `bdu-ecs-be`. Bạn sẽ thấy bốn mục được đánh số. Mỗi mục có biểu tượng sao chép bên cạnh lệnh.",
            "**Chọn lệnh đăng nhập theo công cụ đã cài.** Bước 1 chuẩn bị AWS CLI v2. Nếu thẻ **Windows** hiện `Get-ECRLoginCommand`, lệnh đó cần thêm AWS Tools for PowerShell. Hãy chuyển sang **macOS / Linux** để lấy dòng bắt đầu bằng `aws ecr get-login-password`. Dòng AWS CLI này dùng được trong PowerShell trên Windows khi viết trên một dòng. Nếu AWS hiển thị dấu `\\` để nối dòng, bỏ dấu đó và ghép các phần bằng khoảng trắng.",
            "Kiểm tra lệnh có `ap-southeast-1` và số tài khoản trùng bước 1. Giữ cửa sổ **View push commands** mở để lần lượt sao chép từng lệnh."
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
            "Sao chép dòng bắt đầu bằng `docker build`. Kiểm tra tên sau `-t` là `bdu-ecs-be` và cuối dòng có dấu chấm.",
            "Dán vào PowerShell rồi Enter. Lần đầu Docker cần tải image Python và cài các thư viện trong `requirements.txt`. Chờ quá trình hoàn thành.",
            "Mở **Docker Desktop → Images → Local**. Tìm `bdu-ecs-be` với tag `latest` nếu lệnh AWS không ghi tag riêng. Lúc này chưa có image trên ECR."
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
            "Dán vào PowerShell, **chưa nhấn Enter**. Giữ nguyên tên nguồn `bdu-ecs-be:latest`. Chỉ đổi đuôi `:latest` **cuối dòng** của tên đích thành `:v1` để khớp với bước 8.",
            "Nhấn Enter. Lệnh thành công thường không in gì. Trong Docker Desktop, bạn có thể thấy cùng một Image ID có thêm tên dài kết thúc bằng `/bdu-ecs-be:v1`."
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
            "Sao chép dòng `docker push`, dán vào PowerShell rồi đổi đuôi `:latest` thành `:v1`. Phần sau `docker push` phải trùng hoàn toàn với tên đích của lệnh 3.",
            "Nhấn Enter. Chờ các lớp image báo `Pushed` hoặc `Layer already exists` và cuối cùng có `digest: sha256:…`.",
            "Quay lại Chrome, đóng **View push commands**, mở **Images** rồi bấm nút làm mới. Tìm dòng có **Image tag = v1**. Chọn dòng đó → **Copy URI** hoặc mở chi tiết image để sao chép **Image URI**.",
            "Lưu URI vào ghi chú với nhãn **BE**. Kiểm tra đuôi `/bdu-ecs-be:v1`. Nút **Copy URI** ở danh sách **repository** có thể chỉ cho địa chỉ kho thiếu tag. Nếu dùng địa chỉ đó, thêm `:v1`."
          ]
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Quay về **Private registry → Repositories → Create repository**. Làm lại mục 2.1 với tên `bdu-ecs-fe`.",
            "Mở kho **bdu-ecs-fe → View push commands**. Lấy bộ lệnh mới từ kho này. Nếu dòng build hoặc push vẫn có `bdu-ecs-be`, bạn đang mở nhầm kho.",
            "Trong **cùng cửa sổ PowerShell**, từ thư mục backend gõ `Set-Location ..\\frontend`. Kiểm tra có `Dockerfile`, `index.html` và `nginx.conf` bằng `Get-ChildItem -Name`.",
            "Chạy lần lượt lệnh 1 và 2 của kho FE. Ở lệnh 3, giữ nguồn `bdu-ecs-fe:latest`, sửa **đích** thành đuôi `/bdu-ecs-fe:v1`. Ở lệnh 4, sửa cùng đuôi đó trước khi Enter.",
            "Làm mới **Images**, mở dòng `v1` và lưu **Image URI** với nhãn **FE**. Gõ `Set-Location ..\\..` để quay lại thư mục chứa bài hướng dẫn."
          ],
          title: "2.4. Lặp lại cho frontend"
        },
        {
          type: "note",
          rich: true,
          text: "**Trước khi sang bước 3**, bạn cần có hai URI khác nhau, cùng tài khoản và Region. Nếu thấy `tag does not exist`, so sánh tên đích ở lệnh 3 với tên ở lệnh 4. Nếu gặp `ImageTagAlreadyExistsException`, kiểm tra bản `v1` đã có. Nếu mã đã thay đổi, dùng tag mới ở cả hai lệnh và ghi lại URI mới cho bước 8."
        },
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Tạo kho và quản lý image trên Console](https://docs.aws.amazon.com/AmazonECR/latest/userguide/getting-started-console.html) · [Đăng nhập bằng AWS CLI hoặc PowerShell](https://docs.aws.amazon.com/AmazonECR/latest/userguide/registry_auth.html) · [Build, tag và push image](https://docs.aws.amazon.com/AmazonECR/latest/userguide/docker-push-ecr-image.html)"
        }
      ]
    },
    {
      id: "buoc-3",
      title: "Tạo mạng cho ba tầng trên VPC Console",
      where: "browser",
      whereLabel: "AWS Console",
      blocks: [
        {
          type: "note",
          rich: true,
          text: "Bạn sẽ tạo **một VPC có sáu subnet**, chia đều cho hai vùng sẵn sàng (Availability Zone, viết tắt là AZ). Trong mỗi AZ có một subnet nhận truy cập từ Internet, một subnet chạy ứng dụng và một subnet dành cho MySQL."
        },
        {
          type: "table",
          headers: [
            "Giai đoạn",
            "Bạn thao tác ở đâu",
            "Kết quả"
          ],
          rows: [
            [
              "3.1–3.3",
              "Create VPC → VPC and more",
              "AWS tạo VPC, 4 subnet, Internet Gateway, NAT Gateway kèm Elastic IP và các bảng định tuyến tương ứng"
            ],
            [
              "3.4",
              "Your VPCs, Internet gateways, NAT gateways",
              "Kiểm tra mạng vừa tạo, ghi lại VPC ID và Elastic IP"
            ],
            [
              "3.5",
              "Subnets → Create subnet",
              "Bạn thêm 2 subnet riêng cho RDS"
            ],
            [
              "3.6",
              "Route tables → Create route table",
              "Bạn tạo 1 bảng chỉ có đường nội bộ, gắn vào 2 subnet DB"
            ],
            [
              "3.7",
              "Subnets → Route table",
              "Đối chiếu đường đi của cả 6 subnet trước khi tạo Security Group"
            ]
          ]
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Trên thanh tìm kiếm AWS, gõ **VPC** → chọn dịch vụ **VPC**. Kiểm tra góc trên bên phải vẫn là **Singapore**.",
            "Trong menu bên trái, mở **Your VPCs** → bấm **Create VPC**.",
            "Ở **Resources to create**, chọn **VPC and more**. Nếu chỉ thấy các ô tên VPC và CIDR, kiểm tra xem bạn có đang chọn **VPC only** không.",
            "Ở **Name tag auto-generation**, giữ dấu chọn **Auto-generate**. Xóa chữ `project` rồi nhập `bdu-ecs`. Nhìn sang **Preview**, tên VPC dự kiến là `bdu-ecs-vpc`. AWS tự thêm phần `-vpc`.",
            "Thay toàn bộ **IPv4 CIDR block** bằng `10.42.0.0/16`. Đây là dải địa chỉ bao trùm cả sáu subnet. Giữ **No IPv6 CIDR block** và **Tenancy → Default**."
          ],
          title: "3.1. Chọn trình tạo VPC và đặt dải mạng"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Tại **Number of Availability Zones (AZs)**, chọn **2**. Mở **Customize AZs** nếu cần chọn cụ thể `ap-southeast-1a` và `ap-southeast-1b`. Nếu tài khoản hiển thị cặp khác, ghi lại hai AZ đang chọn và dùng nhất quán. Bài gọi AZ thứ nhất là **A**, AZ thứ hai là **B**.",
            "Chọn **Number of public subnets = 2** và **Number of private subnets = 2**. Đây là tổng số của hai AZ. Hai subnet DB sẽ tạo riêng ở mục 3.5.",
            "Bấm mũi tên **Customize subnets CIDR blocks**. Xóa giá trị AWS điền sẵn trong từng ô rồi nhập theo **loại subnet và AZ** ở nhãn ô."
          ],
          title: "3.2. Chọn hai AZ và nhập bốn dải subnet"
        },
        {
          type: "table",
          headers: [
            "Nhãn ô nếu dùng AZ 1a và 1b",
            "IPv4 CIDR cần nhập",
            "Tên gọi trong bài",
            "Tài nguyên sẽ đặt ở đây"
          ],
          rows: [
            [
              "Public subnet CIDR block in ap-southeast-1a",
              "`10.42.0.0/24`",
              "Public A",
              "ALB công khai và NAT nếu đặt ở A"
            ],
            [
              "Public subnet CIDR block in ap-southeast-1b",
              "`10.42.1.0/24`",
              "Public B",
              "ALB công khai"
            ],
            [
              "Private subnet CIDR block in ap-southeast-1a",
              "`10.42.10.0/24`",
              "App A",
              "FE, BE và ALB nội bộ"
            ],
            [
              "Private subnet CIDR block in ap-southeast-1b",
              "`10.42.11.0/24`",
              "App B",
              "FE, BE và ALB nội bộ"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "**Kiểm tra** cả bốn ô đều kết thúc bằng `/24`. Nếu đổi lại số AZ hoặc CIDR của VPC, mở lại mục này vì Console có thể điền lại các dải mặc định.",
          tone: "info"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Kéo xuống **NAT gateways ($)**. Chọn **Zonal** rồi **In 1 AZ**. Nếu giao diện chỉ hiện số AZ, chọn **In 1 AZ**. Kiểm tra **Preview** có đúng một NAT Gateway nằm trong subnet public.",
            "Ở **VPC endpoints**, chọn **None**. Nếu **S3 Gateway** đang được chọn sẵn, chuyển sang **None** để làm đúng mô hình của bài.",
            "Ở **DNS options**, bật **Enable DNS hostnames** và **Enable DNS resolution** để ứng dụng dùng tên DNS của các dịch vụ trong VPC.",
            "Kiểm tra **Preview** có tên `bdu-ecs-vpc`, hai AZ, bốn subnet, một Internet Gateway và một NAT Gateway. Các subnet public thường có `public1`, `public2` trong tên. Hai subnet App có `private1`, `private2`.",
            "Bấm **Create VPC** một lần. Chờ màn hình tiến trình hoàn thành rồi chọn **View VPC**. Nếu một mục báo lỗi, mở chi tiết để xem tài nguyên nào đã tạo thành công trước khi thử lại, tránh tạo thêm NAT tính phí."
          ],
          title: "3.3. Chọn cách ra Internet và tạo VPC"
        },
        {
          type: "note",
          rich: true,
          text: "**Vì sao cần hai gateway?** Internet Gateway nối phần mạng public với Internet. Task Fargate ở App A/B không có IP công khai. Khi cần tải image từ ECR hoặc liên hệ dịch vụ AWS qua địa chỉ công khai, task đi qua NAT Gateway rồi ra Internet Gateway. Người dùng vào website qua ALB công khai. Trình tạo VPC đã tạo hai gateway này, bạn không cần tạo thêm bằng tay."
        },
        {
          type: "note",
          rich: true,
          text: "Một NAT dùng chung là lựa chọn tiết kiệm cho lab. Nếu AZ chứa NAT gặp sự cố, cả hai subnet App có thể mất đường ra Internet. Khi cần khả năng chịu lỗi theo AZ, AWS khuyến nghị bố trí NAT riêng trong từng AZ với mô hình Zonal.",
          tone: "warn"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "**Your VPCs** → chọn `bdu-ecs-vpc` → sao chép **VPC ID** dạng `vpc-…`. Dùng ID này để lọc nếu tài khoản có nhiều VPC cùng tên.",
            "Mở **Resource map** của VPC để xem liên kết giữa các subnet và route table. Ở thời điểm này phải có **4 subnet**. Chưa có hai subnet DB.",
            "Trong menu trái, chọn **Internet gateways** → tìm dòng có **VPC ID** vừa lưu. Kiểm tra **State = Attached**.",
            "Chọn **NAT gateways** → lọc theo VPC ID → mở NAT vừa tạo. Chờ **State = Available**. Kiểm tra **Connectivity type = Public** và **Subnet ID** thuộc một trong hai subnet public.",
            "Ghi lại **NAT gateway ID** dạng `nat-…` và địa chỉ **Public IPv4**. Mở **Elastic IPs**, tìm theo địa chỉ đó và lưu **Allocation ID** dạng `eipalloc-…` để giải phóng ở bước 12."
          ],
          title: "3.4. Kiểm tra những tài nguyên AWS vừa tạo"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Trong **VPC → Subnets**, bấm **Create subnet**. Ở **VPC ID**, chọn đúng `bdu-ecs-vpc` đã ghi tại mục 3.4. Kiểm tra dải VPC là `10.42.0.0/16`.",
            "Trong **Subnet settings**, điền cột **DB A** bên dưới. Chọn đích danh AZ, tránh để **No preference**.",
            "Bấm **Add new subnet** ở cuối khối đầu. Trong khối mới, điền cột **DB B**."
          ],
          title: "3.5. Tạo thêm hai subnet dành cho RDS"
        },
        {
          type: "table",
          headers: [
            "Trường",
            "DB A",
            "DB B"
          ],
          rows: [
            [
              "Subnet name",
              "`bdu-ecs-db-a`",
              "`bdu-ecs-db-b`"
            ],
            [
              "Availability Zone",
              "Cùng AZ với App A",
              "Cùng AZ với App B"
            ],
            [
              "IPv4 VPC CIDR block",
              "`10.42.0.0/16`",
              "`10.42.0.0/16`"
            ],
            [
              "IPv4 subnet CIDR block",
              "`10.42.20.0/24`",
              "`10.42.21.0/24`"
            ]
          ]
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Xem lại hai khối, bấm **Create subnet**. Quay về **Subnets**, lọc theo VPC ID. Đếm đủ **6 subnet** ở trạng thái **Available**.",
            "Ghi lại hai **Subnet ID** của DB A/B để chọn ở mục tiếp theo. Nếu báo trùng dải, đối chiếu CIDR thực tế của bốn subnet trước với bảng 3.2."
          ],
          start: 4
        },
        {
          type: "note",
          rich: true,
          text: "Subnet mới dùng bảng định tuyến chính của VPC cho đến khi được gắn vào bảng riêng. Bạn sẽ tạo một bảng để dễ kiểm soát đường đi của hai subnet DB.",
          title: "3.6. Tạo bảng định tuyến riêng cho DB và gắn hai subnet"
        },
        {
          type: "list",
          ordered: true,
          items: [
            "Vào **VPC → Route tables → Create route table**. Nhập **Name** là `bdu-ecs-rt-db`, chọn **VPC** là `bdu-ecs-vpc` → **Create route table**.",
            "Mở bảng vừa tạo → tab **Routes**. Kiểm tra có dòng **Destination** `10.42.0.0/16`, **Target** `local`, **Status** `Active`. Giữ nguyên dòng này để BE kết nối MySQL qua mạng nội bộ. Không thêm `0.0.0.0/0`.",
            "Chuyển sang **Subnet associations** → tại **Explicit subnet associations**, bấm **Edit subnet associations**.",
            "Đánh dấu đúng `bdu-ecs-db-a` và `bdu-ecs-db-b` theo ID đã ghi. Kiểm tra chỉ có hai dòng được chọn rồi bấm **Save associations**.",
            "Quay lại tab **Subnet associations**, kiểm tra **Explicit subnet associations (2)**. Nếu vẫn là 0, kiểm tra bạn đã lưu đúng bảng `bdu-ecs-rt-db`."
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Vào **VPC → Subnets**, lọc theo VPC ID. Chọn **một** subnet, mở tab **Route table** ở khung dưới. Xem cột **Destination** và **Target**. Bỏ chọn dòng hiện tại rồi kiểm tra lần lượt năm subnet còn lại.",
          title: "3.7. Kiểm tra đường đi của cả sáu subnet"
        },
        {
          type: "table",
          headers: [
            "Subnet",
            "Route nội bộ",
            "Route `0.0.0.0/0` cần thấy"
          ],
          rows: [
            [
              "Public A và Public B",
              "`10.42.0.0/16 → local`",
              "Trỏ đến `igw-…` đã gắn vào VPC"
            ],
            [
              "App A và App B",
              "`10.42.0.0/16 → local`",
              "Cả hai trỏ đến cùng `nat-…` ở mục 3.4"
            ],
            [
              "DB A và DB B",
              "`10.42.0.0/16 → local`",
              "Không có dòng này"
            ]
          ]
        },
        {
          type: "note",
          rich: true,
          text: "Nếu sai, kiểm tra **Subnet associations** trước khi sửa route. Một route table có thể dùng chung cho nhiều subnet. Nếu chỉ một subnet bị gắn nhầm, vào **Subnets → chọn subnet → Route table → Edit route table association**, chọn bảng đúng rồi lưu. Không đổi route của cả bảng để sửa một subnet."
        },
        {
          type: "note",
          rich: true,
          text: "**Hoàn thành bước 3** khi cả sáu subnet khớp bảng trên. Bước 5 chọn **DB A/B** cho RDS, bước 7 chọn **Public A/B** cho ALB công khai và **App A/B** cho ALB nội bộ, bước 9 chọn **App A/B** cho cả hai service."
        },
        {
          type: "note",
          rich: true,
          text: "Tài liệu AWS · [Tạo VPC và tài nguyên mạng](https://docs.aws.amazon.com/vpc/latest/userguide/create-vpc.html) · [Tạo subnet](https://docs.aws.amazon.com/vpc/latest/userguide/create-subnets.html) · [Quản lý route table](https://docs.aws.amazon.com/vpc/latest/userguide/WorkWithRouteTables.html) · [Mạng cho Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)"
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
          ],
          start: 3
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
              "Mở View push commands và chạy lại lệnh 1 ở mục 2.3. Token có hiệu lực 12 giờ"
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
