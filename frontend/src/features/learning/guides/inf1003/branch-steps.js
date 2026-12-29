export function createBranchSteps({ first, ecs = false }) {
  const main = 'bdu-vpc';
  const route = 'bdu-rt-private';
  const subnetName = ecs ? 'bdu-app' : 'bdu-fe';
  const feSubnetAVar = ecs ? 'SUBNET_APP_A' : 'SUBNET_FE_A';
  const feSubnetBVar = ecs ? 'SUBNET_APP_B' : 'SUBNET_FE_B';
  const group = 'bdu-sg-fe';
  const albGroup = 'bdu-sg-public-alb';
  const exam = ecs ? '02' : '01';

  function branchEvidence(section, branch, name, subnetGlobVar, subnetSampleVar, sourceGroup) {
    return [
      {
        type: 'list',
        ordered: true,
        title: `${section} · ${branch} — kiểm thử từ ${name} (0,5 điểm)`,
        items: [
          `Vào **EC2 → Instances**, chọn **${name}**. Đối chiếu Private IPv4 thuộc {{${subnetSampleVar}}}. Ghi lại Instance ID để khớp với ảnh chụp.`,
          `Bấm **Connect → Session Manager → Connect**. Trong tab của ${name}, dán lệnh ngay bên dưới. Giữ tab này để chụp riêng kết quả của ${branch}.`
        ]
      },
      {
        type: 'code',
        lang: 'bash',
        label: `${name} → Frontend qua IP riêng`,
        copyLabel: `Sao chép lệnh cho ${name}`,
        errorVar: 'PEER_ERROR',
        text: `(
  set -e
  meta=http://169.254.169.254/latest
  token=$(curl --noproxy '*' -fsS --max-time 5 -X PUT "$meta/api/token" -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')
  instance=$(curl --noproxy '*' -fsS --max-time 5 -H "X-aws-ec2-metadata-token: $token" "$meta/meta-data/instance-id")
  ip=$(curl --noproxy '*' -fsS --max-time 5 -H "X-aws-ec2-metadata-token: $token" "$meta/meta-data/local-ipv4")
  case "$ip" in
    {{${subnetGlobVar}}}) echo "${branch} | ${name} | $instance | $ip" ;;
    *) echo "Sai máy: $instance ($ip). Mở Session Manager của ${name}."; exit 1 ;;
  esac
  url="http://{{PEER_FE_IP}}:{{FE_PORT}}/"
  echo "Frontend: $url"
  body=$(mktemp)
  trap 'rm -f "$body"' EXIT
  curl --noproxy '*' -sS --connect-timeout 5 --max-time 15 -o "$body" -w 'Nguồn: %{local_ip} → Đích: %{remote_ip}:%{remote_port} | HTTP %{http_code}\\n' "$url"
  grep -io '<title[^>]*>[^<]*</title>' "$body" | head -n 1
  head -c 600 "$body"
  echo
  )`,
        caption: `Ảnh ${section} · ${branch}: chụp cùng khung hình dòng ${name} kèm Instance ID và IP {{${subnetSampleVar}}}, đích {{PEER_FE_IP}}:{{FE_PORT}}, HTTP 200 và nội dung trang trả về. Nếu đích là IP công khai, kiểm tra lại ô địa chỉ FE.`
      },
      ...(ecs ? [] : [{
        type: 'note',
        rich: true,
        title: 'Kiểm tra thêm bằng ping (tùy chọn)',
        text: `Trong **EC2 → Security Groups → \`${group}\` → Edit inbound rules**, nếu chưa có rule ở bước ${first + 8}, chọn **Add rule → Custom ICMP - IPv4 → Echo Request**. Ở **Source → Custom**, chọn ID của \`${sourceGroup}\` → **Save rules**. Quay lại tab Session Manager của \`${name}\` và chạy lệnh sau. Ping chỉ dùng IP riêng, không thêm cổng FE.`
      },
      {
        type: 'code',
        lang: 'bash',
        label: `Ping từ ${name} đến Frontend · 4 gói ICMP`,
        copyLabel: `Sao chép lệnh ping cho ${name}`,
        errorVar: 'PING_ERROR',
        text: 'ping -4 -c 4 -W 2 {{PEER_FE_IP}}',
        caption: 'Mong đợi `4 received` và `0% packet loss`. Nếu HTTP vẫn trả 200 nhưng ping mất cả 4 gói, kiểm tra rule ICMP và tường lửa trên FE. Nếu thiếu lệnh ping, cài bằng `sudo apt-get update && sudo apt-get install -y iputils-ping`. Vẫn cần ảnh phản hồi ứng dụng ở trên để nộp bài.'
      }])
    ];
  }

  const troubleshooting = [
    ['CIDR trùng nhau', 'VPC chi nhánh dùng lại dải của cơ sở chính.', 'Đối chiếu ba CIDR trước khi tạo subnet.'],
    ['Không tạo được subnet', 'Dải /24 nằm ngoài VPC đã chọn.', 'Kiểm tra VPC ID và CIDR theo từng chi nhánh.'],
    ['IGW vẫn Detached', 'Chưa gắn gateway vào VPC.', 'Chọn Attach to a VPC và kiểm tra VPC ID.'],
    ['Subnet thiếu đường ra', 'Subnet đang dùng bảng mặc định.', 'Kiểm tra Explicit subnet associations và route đến IGW.'],
    ['Không thấy role khi tạo EC2', 'Role thiếu instance profile hoặc dùng sai dịch vụ.', 'Kiểm tra role dành cho EC2 và quyền AmazonSSMManagedInstanceCore.'],
    ['Session Manager chưa kết nối', 'SSM Agent chưa liên lạc được với AWS.', 'Kiểm tra role, IPv4 công khai, IGW và outbound HTTPS.'],
    ['Peering Pending acceptance', 'VPC chính chưa chấp nhận.', 'Chọn từng yêu cầu rồi bấm Actions → Accept request.'],
    ['Route Blackhole', 'Peering chưa Active hoặc đã bị xóa.', 'Đối chiếu ID pcx và trạng thái của từng kết nối.'],
    ['Không có target Healthy', 'Task FE chưa sẵn sàng.', 'Kiểm tra service, log Nginx và health check / ở cổng của task FE.'],
    ...['cm-main', 'dn-main'].map(name => ['curl timeout', `Có thể thiếu route qua ${name} hoặc rule TCP của FE.`, 'Kiểm tra IP task hiện tại, route hai chiều và SG nguồn.'])
  ];

  function branchStep(number, title, whereLabel, goal, blocks, result) {
    const [symptom, cause, fix] = troubleshooting[number - first];
    return {
      id: `buoc-${number}`, title, where: 'browser', whereLabel, goal, blocks,
      expect: [result], explain: [], errors: ecs ? [{ symptom, cause, fix }] : []
    };
  }

  function instructions(title, ...items) {
    return { type: 'list', ordered: true, title, items };
  }

  function branchTable(title, rows) {
    return { type: 'table', title, headers: ['Trường', 'Cà Mau', 'Đông Nam'], rows };
  }

  const PEER_TARGET = ecs ? {
    type: 'quick-vars',
    title: 'Đích kiểm thử chung cho hai chi nhánh',
    hint: 'Dán IP riêng của task FE Healthy trong bdu-tg-fe. Lệnh dùng cổng FE đã chọn ở bước 2.',
    fields: [{ key: 'PEER_FE_IP', label: 'IPv4 riêng của task Frontend (PEER_FE_IP)', placeholder: '{{FE_IP_EXAMPLE}}' }]
  } : {
    type: 'quick-vars',
    title: 'Đích kiểm thử chung cho hai chi nhánh',
    hint: 'Dùng IP thật ở bdu-fe-a hoặc bdu-fe-b và cổng target FE. Nếu đổi cổng, kiểm tra lại cả hai rule ở bdu-sg-fe.',
    fields: [
      { key: 'PEER_FE_IP', label: 'IPv4 riêng của Frontend (PEER_FE_IP)', placeholder: '{{FE_IP_EXAMPLE}}' },
      { key: 'FE_PORT', label: 'Cổng Frontend (FE_PORT)', placeholder: '80' }
    ]
  };

  return [
    branchStep(first, 'Câu 2 · Tạo VPC Cà Mau và Đông Nam', 'VPC · Your VPCs',
      `Tạo hai VPC mới ở {{AWS_REGION_NAME}}, cùng tài khoản với ${main}. Dùng ba dải IPv4 không chồng lấn.`, [
      {
        type: 'note',
        rich: true,
        title: `Đề ${exam} CLO3 · 3 điểm · 20 phút`,
        text: `${ecs ? "Khi luyện với Bài 4, dùng trang Todo và thử thêm /api/todos. " : ""}Khi thi, chỉ tạo tài nguyên sau hiệu lệnh. Dùng Web Tuyển sinh được cấp ở Câu 1. Chờ target FE Healthy. Cần hai ảnh phản hồi ứng dụng qua IP riêng, mỗi chi nhánh một ảnh. Ping hoặc mở trang qua Internet không đủ. Mỗi chi nhánh kết nối thẳng đến \`${main}\` (\`{{VPC_CIDR}}\`) trong cùng tài khoản và Region {{AWS_REGION_NAME}}. Giữ nguyên hai ALB của Câu 1.`
      },
      branchTable(`${first}.1 · VPC → Your VPCs → Create VPC`, [
        ['Resources to create', 'VPC only', 'VPC only'],
        ['Name tag', '`cm-vpc`', '`dn-vpc`'],
        ['IPv4 CIDR manual input', '`{{CM_VPC_CIDR}}`', '`{{DN_VPC_CIDR}}`'],
        ['IPv6 CIDR / Tenancy', 'No IPv6 CIDR block / Default', 'No IPv6 CIDR block / Default']
      ]),
      instructions(`${first}.2 · Lưu và kiểm tra từng VPC`,
        `Chọn Region \`{{AWS_REGION}}\`. Kiểm tra VPC chính \`${main}\` có CIDR \`{{VPC_CIDR}}\`. Ghi lại VPC ID của cơ sở chính.`,
        'Nhập cột Cà Mau → **Create VPC**. Chờ **Available**. Quay lại **Your VPCs → Create VPC** và nhập cột Đông Nam.',
        'Chọn lần lượt từng VPC mới → **Actions → Edit VPC settings**. Bật **DNS resolution**, lưu thay đổi. Ghi lại hai ID `vpc-…`.',
        `Chụp danh sách ba VPC có Name, VPC ID, IPv4 CIDR và State. Sang bước ${first + 1} để tạo subnet trong từng VPC.`)
    ], 'Ba VPC Available. Hai VPC chi nhánh chưa cần NAT Gateway.'),
    branchStep(first + 1, 'Tạo subnet cho hai máy trạm', 'VPC · Subnets',
      'Tạo một subnet trong mỗi VPC chi nhánh để đặt EC2 kiểm thử.', [
      instructions(`${first + 1}.1 · Tạo subnet Cà Mau`,
        'Vào **VPC → Subnets → Create subnet**. Ở **VPC ID**, chọn `cm-vpc`. Kiểm tra CIDR của VPC là `{{CM_VPC_CIDR}}`.',
        'Trong **Subnet settings**, đặt **Subnet name** là `cm-subnet`, chọn **Availability Zone** `{{AZ_A}}`.',
        'Điền **IPv4 subnet CIDR block** `{{CM_SUBNET_CIDR}}` → **Create subnet**. Ghi lại Subnet ID.'),
      instructions(`${first + 1}.2 · Tạo subnet Đông Nam`,
        'Quay lại **Subnets → Create subnet** để đổi VPC. Chọn `dn-vpc` có CIDR `{{DN_VPC_CIDR}}`.',
        'Đặt **Subnet name** là `dn-subnet`, chọn `{{AZ_B}}`, nhập `{{DN_SUBNET_CIDR}}` → **Create subnet**.',
        `Lọc tên hai subnet, đối chiếu cột VPC ID và IPv4 CIDR. Giữ thiết lập cấp IP mặc định. Bước ${first + 5} sẽ bật IPv4 công khai riêng cho từng máy trạm.`)
    ], 'cm-subnet thuộc cm-vpc, dn-subnet thuộc dn-vpc. Cả hai ở trạng thái Available.'),
    branchStep(first + 2, 'Tạo và gắn hai Internet Gateway', 'VPC · Internet gateways',
      `Chuẩn bị đường ra cho Session Manager. Đường truy cập ứng dụng dùng VPC Peering ở bước ${first + 6}–${first + 7}.`, [
      instructions(`${first + 2}.1 · Gắn cm-igw vào cm-vpc`,
        'Mở **Internet gateways → Create internet gateway**. Nhập **Name tag** `cm-igw` rồi bấm **Create internet gateway**.',
        `Chọn \`cm-igw\` → **Actions → Attach to a VPC**. Trong **Available VPCs**, chọn \`cm-vpc\` theo ID bước ${first} → **Attach internet gateway**.`),
      instructions(`${first + 2}.2 · Gắn dn-igw vào dn-vpc`,
        'Quay lại **Internet gateways → Create internet gateway**, nhập `dn-igw` rồi tạo.',
        'Chọn **Actions → Attach to a VPC → dn-vpc → Attach internet gateway**. Đối chiếu cột Attached VPC ID của cả hai dòng.',
        'Nếu còn **Detached**, hoàn tất thao tác Attach trước khi thêm route. Giữ nguyên IGW của VPC chính.')
    ], 'cm-igw và dn-igw đều Attached đúng VPC, mỗi VPC một IGW.'),
    branchStep(first + 3, 'Tạo Route Table và gắn subnet', 'VPC · Route tables',
      'Tạo bảng định tuyến riêng cho từng chi nhánh. Gắn đúng subnet để các route thực sự có hiệu lực.', [
      branchTable(`${first + 3}.1 · Giá trị cho từng lần tạo`, [
        ['Name / VPC', '`cm-rt` / `cm-vpc`', '`dn-rt` / `dn-vpc`'],
        ['Subnet associations', '`cm-subnet`', '`dn-subnet`'],
        ['Destination', '`0.0.0.0/0`', '`0.0.0.0/0`'],
        ['Target → Internet Gateway', '`cm-igw`', '`dn-igw`']
      ]),
      instructions(`${first + 3}.2 · Hoàn tất cột Cà Mau trước, sau đó làm lại cho Đông Nam`,
        '**Route tables → Create route table**. Điền Name, chọn VPC cùng cột rồi bấm **Create route table**.',
        'Chọn bảng vừa tạo → **Subnet associations → Edit subnet associations**. Tick đúng một subnet trong bảng trên → **Save associations**.',
        'Mở **Routes → Edit routes → Add route**. Nhập `0.0.0.0/0`, chọn **Internet Gateway** và ID của IGW vừa gắn → **Save changes**. Giữ nguyên dòng `local`.',
        `Mở lại bảng, kiểm tra **Explicit subnet associations** có đúng subnet. Nếu danh sách IGW trống, kiểm tra VPC và trạng thái Attached ở bước ${first + 2}.`)
    ], 'Mỗi bảng có một subnet được gắn rõ ràng, một route local và một route mặc định Active đến IGW.'),
    branchStep(first + 4, 'Tạo IAM role và Security Group cho máy trạm', 'IAM · EC2',
      'Dùng một role cho Session Manager và hai Security Group riêng để nhận diện nguồn truy cập.', [
      instructions(`${first + 4}.1 · Tạo role dùng chung một lần`,
        '**IAM → Roles → Create role → AWS service**. Chọn dịch vụ **EC2**, use case **EC2** → **Next**.',
        'Tìm và tick `AmazonSSMManagedInstanceCore` → **Next**. Đặt **Role name** `bdu-branch-ssm` → **Create role**. Máy trạm không cần quyền đọc bucket mã nguồn.'),
      branchTable(`${first + 4}.2 · EC2 → Security Groups → Create security group`, [
        ['Security group name', '`cm-sg`', '`dn-sg`'],
        ['Description', '`Ca Mau workstation`', '`Dong Nam workstation`'],
        ['VPC', '`cm-vpc`', '`dn-vpc`'],
        ['Inbound rules', 'Không thêm rule', 'Không thêm rule'],
        ['Outbound rules', 'Giữ All traffic → `0.0.0.0/0`', 'Giữ All traffic → `0.0.0.0/0`']
      ]),
      instructions(`${first + 4}.3 · Lưu hai SG`,
        'Xóa lựa chọn VPC mặc định trong ô VPC rồi chọn đúng VPC của cột đang làm. Bấm **Create security group**. Lặp lại cho cột thứ hai.',
        `Ghi lại hai **Security group ID** \`sg-…\`. Bước ${first + 8} dùng chính hai ID này làm nguồn cho phép vào FE. Không mở SSH.`)
    ], 'Có bdu-branch-ssm và hai SG ở hai VPC khác nhau.'),
    branchStep(first + 5, 'Khởi chạy EC2 cm-pc và dn-pc', 'EC2 · Instances',
      'Tạo hai máy trạm riêng và xác nhận có thể mở terminal trên từng máy.', [
      {
        type: 'table',
        title: 'EC2 → Instances → Launch instances · tạo từng máy một',
        headers: ['Trường', 'Lần 1 · Cà Mau', 'Lần 2 · Đông Nam'],
        rows: [
          ['Name / Number of instances', '`cm-pc` · 1', '`dn-pc` · 1'],
          ['AMI / Instance type', 'Ubuntu Server 24.04 LTS x86_64 · `t3.micro`', 'Ubuntu Server 24.04 LTS x86_64 · `t3.micro`'],
          ['Key pair', 'Proceed without a key pair', 'Proceed without a key pair'],
          ['Network settings → Edit → VPC / Subnet', '`cm-vpc` / `cm-subnet`', '`dn-vpc` / `dn-subnet`'],
          ['Auto-assign public IP', 'Enable', 'Enable'],
          ['Select existing security group', '`cm-sg`', '`dn-sg`'],
          ['Advanced details → IAM instance profile', '`bdu-branch-ssm`', '`bdu-branch-ssm`'],
          ['Metadata', 'Enabled · IMDSv2 required', 'Enabled · IMDSv2 required']
        ],
        caption: 'Bấm Launch instance cho mỗi máy. IPv4 công khai có phí và dùng để kết nối SSM qua IGW. Yêu cầu HTTP đến ứng dụng phải dùng IP riêng qua peering.'
      },
      instructions(`${first + 5}.1 · Tạo lần lượt theo hai cột`,
        'Vào **EC2 → Instances → Launch instances**, điền cột lần 1. Trong **Network settings → Edit**, chọn VPC trước rồi chọn subnet. Bật **Auto-assign public IP**.',
        'Chọn **Select existing security group**, chỉ chọn SG của chi nhánh. Mở **Advanced details**, chọn instance profile `bdu-branch-ssm`, bật metadata và yêu cầu IMDSv2. Kiểm tra Summary có một máy → **Launch instance**.',
        'Quay lại **Instances → Launch instances** và làm lại theo cột lần 2. Không nhân đôi máy trong cùng subnet.'),
      instructions(`${first + 5}.2 · Xác nhận đúng máy nguồn`,
        'Chờ **Running** và status checks đạt. Chụp Name, Instance ID và Private IPv4 của cả hai máy. `cm-pc` phải có IP `{{CM_SUBNET_SAMPLE}}`, `dn-pc` phải có IP `{{DN_SUBNET_SAMPLE}}`.',
        `Chọn từng máy → **Connect → Session Manager → Connect**. Mở hai tab riêng, giữ lại để kiểm thử ở bước ${first + 9} và ${first + 10}. Nếu chưa kết nối được, kiểm tra IP công khai, route IGW, role và outbound HTTPS 443.`)
    ], 'Mở được hai phiên SSM. Hai Instance ID khác nhau và IP nguồn đúng subnet.'),
    branchStep(first + 6, 'Tạo và chấp nhận hai VPC Peering', 'VPC · Peering connections',
      `Mục 2.1 · Kết nối từng chi nhánh trực tiếp với ${main}.`, [
      branchTable(`${first + 6}.1 · VPC → Peering connections → Create peering connection`, [
        ['Name', '`cm-main`', '`dn-main`'],
        ['VPC ID (Requester)', '`cm-vpc`', '`dn-vpc`'],
        ['Account / Region', 'My account / This Region', 'My account / This Region'],
        ['VPC ID (Accepter)', `\`${main}\``, `\`${main}\``]
      ]),
      instructions(`${first + 6}.2 · Chấp nhận từng yêu cầu`,
        'Nhập cột Cà Mau → **Create peering connection**. Quay lại danh sách, chọn `cm-main` đang **Pending acceptance**.',
        'Chọn **Actions → Accept request**. Đối chiếu VPC yêu cầu và VPC nhận → **Accept request**. Đợi **Active**.',
        `Lặp lại toàn bộ với \`dn-main\`. Chụp hai dòng Active có Requester, Accepter và ID. Ghi riêng hai ID \`pcx-…\` để chọn đúng ở bước ${first + 7}.`)
    ], `Hai peering Active cùng có Accepter là ${main}. Cần thêm route hai chiều trước khi thử HTTP.`),
    branchStep(first + 7, 'Định tuyến hai chiều qua Peering', 'VPC · Route tables',
      'Mục 2.2 · Thêm hai route đi và bốn route về để FE ở cả hai AZ đều trả lời được.', [
      {
        type: 'table',
        title: '2.2 · Route tables → chọn bảng → Routes → Edit routes → Add route → Save changes',
        headers: ['Bảng định tuyến', 'Destination', 'Target · Peering connection'],
        rows: [
          ['`cm-rt`', '`{{VPC_CIDR}}`', 'ID của `cm-main`'],
          ['`dn-rt`', '`{{VPC_CIDR}}`', 'ID của `dn-main`'],
          [`\`${route}-a\``, '`{{CM_VPC_CIDR}}`', 'ID của `cm-main`'],
          [`\`${route}-a\``, '`{{DN_VPC_CIDR}}`', 'ID của `dn-main`'],
          [`\`${route}-b\``, '`{{CM_VPC_CIDR}}`', 'ID của `cm-main`'],
          [`\`${route}-b\``, '`{{DN_VPC_CIDR}}`', 'ID của `dn-main`']
        ],
        caption: 'Hai route đi và bốn route về để FE ở cả hai AZ đều trả lời được. Giữ các route mặc định. Kiểm tra Subnet associations và chụp các route đã lưu.'
      },
      instructions(`${first + 7}.1 · Chiều đi từ máy trạm`,
        'Chọn `cm-rt` → **Routes → Edit routes → Add route**. Destination `{{VPC_CIDR}}`, Target **Peering Connection** → ID `cm-main`. Bấm **Save changes**.',
        'Mở `dn-rt`, thêm cùng Destination, chọn ID `dn-main`. Giữ nguyên route mặc định đi IGW.'),
      instructions(`${first + 7}.2 · Chiều về từ hai subnet FE`,
        `Với \`${route}-a\`, thêm hai dòng tương ứng trong bảng rồi lưu. Làm lại cả hai dòng cho \`${route}-b\`. Giữ nguyên route NAT.`,
        `Kiểm tra **Subnet associations** của hai bảng chính có \`${subnetName}-a\` và \`${subnetName}-b\` tương ứng. Nếu có dòng **Blackhole**, đối chiếu lại ID peering và trạng thái Active. Chụp route của cả bốn bảng.`)
    ], 'Có sáu route Active. Mỗi dải chi nhánh đi qua đúng peering của chi nhánh đó.'),
    branchStep(first + 8, 'Mở cổng FE và lấy IP riêng của Frontend', 'EC2 · Security Groups & Target Groups',
      'Cho phép hai máy trạm truy cập đúng cổng ứng dụng. Chọn một FE đang Healthy để kiểm thử.', [
      instructions(`${first + 8}.1 · EC2 → Security Groups → ${group} → Edit inbound rules`,
        `Giữ rule từ \`${albGroup}\`. Bấm **Add rule** hai lần. Mỗi dòng chọn **Custom TCP**, port \`{{FE_PORT}}\`, Source **Custom**.`,
        'Dán ID `sg-…` của `cm-sg` cho dòng đầu, `dn-sg` cho dòng thứ hai. Chọn đúng kết quả → **Save rules**. Chụp cả hai nguồn. Không mở `0.0.0.0/0` và không thay SG của BE, RDS.'),
      ...(ecs ? [
        instructions(`${first + 8}.2 · Lấy IP riêng của task Frontend`,
          '**EC2 → Target Groups → bdu-tg-fe → Targets**. Chọn một IP **Healthy** ở cổng `{{FE_PORT}}`. Đối chiếu với **ECS → Clusters → Services → bdu-svc-fe → Tasks → chọn task Running → Networking → Private IP**.',
          'Dán IP vào ô bên dưới. Yêu cầu đi thẳng đến Nginx qua peering. Không dùng DNS ALB công khai hoặc ALB nội bộ của Backend. Nếu ECS thay task khi triển khai hoặc co giãn, lấy lại IP Healthy và thử lại ở cả hai máy.')
      ] : [
      instructions(`${first + 8}.2 · Chọn FE đích`,
        '**EC2 → Target Groups → bdu-tg-fe → Targets**. Chọn một target **Healthy** của `bdu-asg-fe`. Ghi lại Instance ID và cổng target.',
        'Bấm Instance ID → **Networking → Private IPv4 address**. Chụp IP và ID, điền vào ô bên dưới. Không dùng DNS ALB công khai hoặc địa chỉ Backend. Nếu ASG thay máy, lấy lại IP trước khi kiểm thử.'),
      instructions(`${first + 8}.3 · Nếu muốn ping từ hai chi nhánh`,
        `Vào **${group} → Edit inbound rules**. Giữ các rule TCP. Thêm hai rule **Custom ICMP - IPv4 → Echo Request**. Chọn **Source → Custom**, một dòng dùng ID \`cm-sg\`, dòng còn lại dùng ID \`dn-sg\`. Bấm **Save rules**. Chỉ thêm nguồn của chi nhánh muốn ping.`)
      ]),
      PEER_TARGET
    ], `Có hai rule TCP từ cm-sg và dn-sg. IP đích thuộc {{${feSubnetAVar}}} hoặc {{${feSubnetBVar}}}.`),
    branchStep(first + 9, 'Kiểm thử từ Phân hiệu Cà Mau', 'EC2 · Session Manager',
      'Mục 2.3 · Chụp minh chứng truy cập Frontend qua cm-main từ máy cm-pc.', [
      PEER_TARGET,
      ...branchEvidence('2.3', 'Phân hiệu Cà Mau', 'cm-pc', 'CM_SUBNET_GLOB', 'CM_SUBNET_SAMPLE', 'cm-sg')
    ], 'Ảnh Cà Mau có Instance ID của cm-pc, IP nguồn {{CM_SUBNET_SAMPLE}}, IP và cổng FE, HTTP 200 cùng nội dung ứng dụng.'),
    branchStep(first + 10, 'Kiểm thử từ Cơ sở Đông Nam và nộp minh chứng', 'EC2 · Session Manager',
      'Mục 2.4 · Đổi sang máy dn-pc. Dùng cùng địa chỉ FE như lần kiểm thử tại Cà Mau.', [
      PEER_TARGET,
      ...branchEvidence('2.4', 'Cơ sở Đông Nam', 'dn-pc', 'DN_SUBNET_GLOB', 'DN_SUBNET_SAMPLE', 'dn-sg'),
      {
        type: 'note',
        rich: true,
        tone: 'warn',
        title: 'Kiểm tra hai ảnh trước khi nộp',
        text: `Đặt hai ảnh cạnh nhau. Instance ID và IP nguồn phải khác nhau. Cả hai phải có phản hồi nhận diện được Web Tuyển sinh. ${ecs ? "Khi luyện với Todo, thêm /api/todos vào URL để xem dữ liệu qua Nginx. " : ""}Nếu chỉ thấy HTML khung hoặc trang mặc định Nginx, mở DevTools → Network trên ứng dụng Câu 1, tìm yêu cầu GET tra cứu đã thành công. Chép phần đường dẫn và query sau tên miền vào cuối URL riêng trong lệnh, giữ nguyên IP và cổng FE. Chạy lại ở cả hai máy để chụp dữ liệu mẫu trả về. Không đưa cookie, mật khẩu hoặc token vào ảnh.`
      },
      {
        type: 'note',
        rich: true,
        title: 'Nộp minh chứng Câu 2',
        text: `Nếu timeout, kiểm tra đúng IP hiện tại, trạng thái Active, route hai chiều và SG. Nếu bị từ chối kết nối, kiểm tra ${ecs ? "cổng {{FE_PORT}} và trạng thái task trong bdu-tg-fe" : "cổng FE và `sudo docker ps` trên FE"}. Gộp ảnh Câu 1 và 2 vào một PDF hoặc Word, ghi họ tên, MSSV, lớp và mã đề ở đầu. Nộp lên Google Classroom với tên \`INF1003_27TH01_MSSV_HoTen_De${exam}.pdf\` hoặc \`.docx\`, thay MSSV và HoTen.`
      }
    ], 'Có hai ảnh từ hai máy nguồn khác nhau, đều hiển thị IP đích riêng và kết quả Web Tuyển sinh.')
  ];
}
