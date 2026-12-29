function Test-Overlap($cidr,$networks) {
    $parts=$cidr.Split('.')
    foreach ($network in $networks) {
        $block,$bits=$network.Split('/')
        $b=$block.Split('.')
        $shift=16-[math]::Min(16,[int]$bits)
        if ((([int]$b[0]*256+[int]$b[1]) -shr $shift) -eq (([int]$parts[0]*256+[int]$parts[1]) -shr $shift)) { return $true }
    }
    return $false
}
function Get-Networks {
    foreach ($vpc in (Aws @('ec2','describe-vpcs')).Vpcs) {
        foreach ($assoc in $vpc.CidrBlockAssociationSet) { $assoc.CidrBlock }
    }
}
function New-Link($base,$mode,$cidr) {
    $t=New-Template
    Resource Admin EC2::VPC @{CidrBlock=$cidr;EnableDnsSupport=$true;EnableDnsHostnames=$true;Tags=(Tags 'BDU-Admin')}
    Resource AdminTable EC2::RouteTable @{VpcId=(Ref Admin)}
    Add-Internet (Ref Admin) (Ref AdminTable)
    foreach ($z in 'A','B') {
        Resource "Admin$z" EC2::Subnet @{VpcId=(Ref Admin);AvailabilityZone=$state.zones[[int]($z -eq 'B')];CidrBlock=(Get-Subnet $cidr Public $z)}
        Resource "Assoc$z" EC2::SubnetRouteTableAssociation @{SubnetId=(Ref "Admin$z");RouteTableId=(Ref AdminTable)}
    }
    Add-Role ProbeRole ec2 @() @('arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore')
    Resource ProbeProfile IAM::InstanceProfile @{Roles=@((Ref ProbeRole))}
    Resource ProbeSg EC2::SecurityGroup @{VpcId=(Ref Admin);GroupDescription='Outbound only'}
    Resource Probe EC2::Instance @{
        ImageId=$state.ami;InstanceType='t3.micro';IamInstanceProfile=(Ref ProbeProfile);Tags=(Tags 'BDU-Probe')
        NetworkInterfaces=@(@{DeviceIndex='0';AssociatePublicIpAddress=$true;SubnetId=(Ref AdminA);GroupSet=@((Ref ProbeSg))})
    } @('Internet','AssocA')
    $deps=@()
    if ($mode -eq 'peer') {
        Resource Peer EC2::VPCPeeringConnection @{VpcId=(Ref Admin);PeerVpcId=$base.Vpc}
        $target=@{VpcPeeringConnectionId=(Ref Peer)}
    } else {
        Resource Transit EC2::TransitGateway @{DefaultRouteTableAssociation='enable';DefaultRouteTablePropagation='enable'}
        Resource AppAttach EC2::TransitGatewayAttachment @{TransitGatewayId=(Ref Transit);VpcId=$base.Vpc;SubnetIds=@($base.BeA,$base.BeB)}
        Resource AdminAttach EC2::TransitGatewayAttachment @{TransitGatewayId=(Ref Transit);VpcId=(Ref Admin);SubnetIds=@((Ref AdminA),(Ref AdminB))}
        $deps=@('AppAttach','AdminAttach')
        $target=@{TransitGatewayId=(Ref Transit)}
    }
    Resource ToApp EC2::Route ($target+@{RouteTableId=(Ref AdminTable);DestinationCidrBlock=$state.config.Cidr}) $deps
    Resource ToAdmin EC2::Route ($target+@{RouteTableId=$base.AppTable;DestinationCidrBlock=$cidr}) $deps
    if ($base.AppTableB) {
        Resource ToAdminB EC2::Route ($target+@{RouteTableId=$base.AppTableB;DestinationCidrBlock=$cidr}) $deps
    }
    Resource ProbeIngress EC2::SecurityGroupIngress @{
        GroupId=$base.BeSg;IpProtocol='tcp';FromPort=$state.plan.port;ToPort=$state.plan.port
        CidrIp=@{'Fn::Join'=@('',@((Attr Probe PrivateIp),'/32'))}
    }
    Output Probe (Ref Probe)
    Output Method $mode
    return $t
}
function Test-Link($link,$compute) {
    $targets=@(Get-Addresses $compute Be)
    if (!$targets.Count) { throw 'Không có địa chỉ backend.' }
    $commands=@('set -eu')
    foreach ($ip in $targets) {
        if ($ip -notmatch '^\d+\.\d+\.\d+\.\d+$' -or $state.plan.health -notmatch '^/[A-Za-z0-9/_-]+$') { throw 'Địa chỉ không hợp lệ.' }
        $commands+="curl -fsS --retry 5 --retry-all-errors --max-time 8 -o /dev/null http://${ip}:$($state.plan.port)$($state.plan.health) && echo $ip || exit 1"
    }
    $deadline=(Get-Date).AddMinutes(5)
    do {
        $online=Aws @('ssm','describe-instance-information','--filters',"Key=InstanceIds,Values=$($link.Probe)")
        if ($online.InstanceInformationList.PingStatus -contains 'Online') { break }
        Wait-Refresh 5 'Chờ máy kiểm thử kết nối SSM'
    } while ((Get-Date) -lt $deadline)
    $cmd=Send-Aws ssm send-command @{InstanceIds=@($link.Probe);DocumentName='AWS-RunShellScript';Parameters=@{commands=$commands}}
    do {
        Wait-Refresh 4 'Kiểm tra kết nối private'
        $result=Aws @('ssm','get-command-invocation','--instance-id',$link.Probe,'--command-id',$cmd.Command.CommandId) 'InvocationDoesNotExist'
        if ($result.Status -eq 'Success') { Write-Stage "Kết nối private $($link.Method) thành công · $($targets -join ', ')"; return }
        if ($result.Status -in 'Failed','TimedOut','Cancelled') { break }
    } while ((Get-Date) -lt $deadline)
    throw "Kiểm tra mạng thất bại $($result.StandardErrorContent)"
}
function Resolve-Topology($raw,$existingNets) {
    $mainName=$state.config.Vpc
    $mainCidr=$state.config.Cidr
    $nets=[Collections.Generic.List[string]]::new()
    foreach ($n in $existingNets) { if ($n) { $nets.Add($n) } }
    if (!$nets.Contains($mainCidr)) { $nets.Add($mainCidr) }
    $vpcs=@()
    $seen=@{$mainName.ToLowerInvariant()=$mainName}
    foreach ($v in @($raw.vpcs)) {
        if (!$v -or !$v.name) { continue }
        $name=([string]$v.name).Trim()
        if ($name -notmatch '^[a-zA-Z0-9][a-zA-Z0-9-]{1,23}$') { throw "Tên VPC không hợp lệ: $name" }
        $key=$name.ToLowerInvariant()
        if ($seen.ContainsKey($key)) { continue }
        $cidr=if ($v.cidr) { ([string]$v.cidr).Trim() } else { '' }
        if ($cidr) {
            Assert-Setting Cidr $cidr
            if (Test-Overlap $cidr $nets) { throw "CIDR $cidr của $name bị trùng với VPC hiện có." }
        } else {
            $cidr=200..0 | ForEach-Object { "10.$_.0.0/16" } | Where-Object { !(Test-Overlap $_ $nets) } | Select-Object -First 1
            if (!$cidr) { throw 'Không còn dải private /16 trống.' }
        }
        $nets.Add($cidr)
        $seen[$key]=$name
        $vpcs+=[pscustomobject]@{name=$name;cidr=$cidr}
    }
    if (!$vpcs.Count -or $vpcs.Count -gt 5) { throw 'Cần từ 1 đến 5 VPC mới.' }
    $links=@()
    $pairSet=@{}
    foreach ($pair in @($raw.links)) {
        if (@($pair).Count -ne 2) { continue }
        $a=$seen[([string]$pair[0]).Trim().ToLowerInvariant()]
        $b=$seen[([string]$pair[1]).Trim().ToLowerInvariant()]
        if (!$a -or !$b -or $a -ceq $b) { continue }
        $sig=(@($a,$b) | Sort-Object) -join '|'
        if (!$pairSet.ContainsKey($sig)) { $pairSet[$sig]=$true; $links+=,@($a,$b) }
    }
    if (!$links.Count) { throw 'Chưa xác định được cặp VPC cần nối.' }
    $blocked=@()
    foreach ($pair in @($raw.blocked)) {
        if (@($pair).Count -ne 2) { continue }
        $a=$seen[([string]$pair[0]).Trim().ToLowerInvariant()]
        $b=$seen[([string]$pair[1]).Trim().ToLowerInvariant()]
        if (!$a -or !$b -or $a -ceq $b) { continue }
        $sig=(@($a,$b) | Sort-Object) -join '|'
        if (!$pairSet.ContainsKey($sig)) { $blocked+=,@($a,$b) }
    }
    return [pscustomobject]@{summary=[string]$raw.summary;vpcs=$vpcs;links=$links;blocked=$blocked}
}
function Initialize-LinkKeyPairs($topo) {
    $dir=if ($env:BDU_BATCH_FILE -and (Test-Path -LiteralPath $env:BDU_BATCH_FILE)) { Split-Path -Parent $env:BDU_BATCH_FILE } else { Split-Path -Parent $stateFile }
    $existing=@()
    try { $existing=@(Aws @('ec2','describe-key-pairs','--query','KeyPairs[].KeyName')) } catch {}
    $keys=@()
    foreach ($v in $topo.vpcs) {
        $short=($v.name -replace '(?i)-vpc$','').ToLowerInvariant()
        $baseName="$short-key"
        $keyName=if ($baseName -in $existing) { "$baseName-$($state.runId)" } else { $baseName }
        $pem=Join-Path $dir "$keyName.pem"
        Write-Stage "Tạo Key Pair $keyName -> $pem"
        $resp=Aws @('ec2','create-key-pair','--key-name',$keyName,'--key-type','rsa','--key-format','pem')
        [IO.File]::WriteAllText($pem,$resp.KeyMaterial.Replace("`r",''),$utf8)
        try {
            $null=Invoke-Native icacls.exe @($pem,'/inheritance:r')
            $null=Invoke-Native icacls.exe @($pem,'/grant:r',"$($env:USERNAME):(R)")
        } catch {}
        $v | Add-Member -Force -NotePropertyName keyName -NotePropertyValue $keyName
        $v | Add-Member -Force -NotePropertyName keyFile -NotePropertyValue $pem
        $keys+=[pscustomobject]@{vpc=$v.name;name=$keyName;file=$pem}
    }
    $state | Add-Member -Force -NotePropertyName linkKeys -NotePropertyValue $keys
    Save-State
}
function Remove-LinkKeyPairs {
    foreach ($k in @($state.linkKeys)) {
        if (!$k) { continue }
        if ($k.name) {
            Write-Stage "Xóa Key Pair $($k.name)"
            $null=Aws @('ec2','delete-key-pair','--key-name',$k.name) 'InvalidKeyPair'
        }
        if ($k.file) { Remove-PemFile $k.file }
    }
    $state | Add-Member -Force -NotePropertyName linkKeys -NotePropertyValue @()
    Save-State
}
function New-Topology($base,$mode,$topo) {
    $t=New-Template "INF1003 custom multi-VPC $mode topology"
    $mainName=$state.config.Vpc
    $mainCidr=$state.config.Cidr
    $nodes=@{}
    $nodes[$mainName]=@{
        isMain=$true;name=$mainName;cidr=$mainCidr;vpcId=$base.Vpc
        tables=@(if ($base.PublicTable) { $base.PublicTable })+@($base.AppTable)+@(if ($base.AppTableB) { $base.AppTableB })
        subnets=@($base.BeA,$base.BeB)
    }
    Add-Role ProbeRole ec2 @() @('arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore')
    Resource ProbeProfile IAM::InstanceProfile @{Roles=@((Ref ProbeRole))}
    for ($i=0; $i -lt $topo.vpcs.Count; $i++) {
        $v=$topo.vpcs[$i]
        $short=($v.name -replace '(?i)-vpc$','').ToLowerInvariant()
        $id="Vpc$i"
        Resource $id EC2::VPC @{CidrBlock=$v.cidr;EnableDnsSupport=$true;EnableDnsHostnames=$true;Tags=(Tags $v.name)}
        Resource "${id}Rt" EC2::RouteTable @{VpcId=(Ref $id);Tags=(Tags "$short-rt")}
        Resource "${id}Igw" EC2::InternetGateway @{Tags=(Tags "$short-igw")}
        Resource "${id}IgwAttach" EC2::VPCGatewayAttachment @{VpcId=(Ref $id);InternetGatewayId=(Ref "${id}Igw")}
        Resource "${id}Inet" EC2::Route @{RouteTableId=(Ref "${id}Rt");DestinationCidrBlock='0.0.0.0/0';GatewayId=(Ref "${id}Igw")} "${id}IgwAttach"
        Resource "${id}Sub" EC2::Subnet @{VpcId=(Ref $id);AvailabilityZone=$state.zones[0];CidrBlock=(Get-Subnet $v.cidr Public A);Tags=(Tags "$short-subnet")}
        Resource "${id}Assoc" EC2::SubnetRouteTableAssociation @{SubnetId=(Ref "${id}Sub");RouteTableId=(Ref "${id}Rt")}
        Resource "${id}Sg" EC2::SecurityGroup @{
            VpcId=(Ref $id);GroupDescription="ICMP, SSH and probe for $($v.name)";Tags=(Tags "$short-sg")
            SecurityGroupIngress=@(@{IpProtocol='tcp';FromPort=22;ToPort=22;CidrIp='0.0.0.0/0'})
        }
        $ec2Props=@{
            ImageId=$state.ami;InstanceType='t3.micro';IamInstanceProfile=(Ref ProbeProfile);Tags=(Tags "$short-ec2")
            NetworkInterfaces=@(@{DeviceIndex='0';AssociatePublicIpAddress=$true;SubnetId=(Ref "${id}Sub");GroupSet=@((Ref "${id}Sg"))})
        }
        if ($v.keyName) { $ec2Props.KeyName=$v.keyName }
        Resource "${id}Probe" EC2::Instance $ec2Props @("${id}Inet","${id}Assoc")
        Output "Probe${i}Name" $v.name
        Output "Probe${i}Id" (Ref "${id}Probe")
        Output "Probe${i}Ip" (Attr "${id}Probe" PrivateIp)
        Output "Probe${i}PubIp" (Attr "${id}Probe" PublicIp)
        $nodes[$v.name]=@{
            isMain=$false;index=$i;id=$id;name=$v.name;cidr=$v.cidr;vpcId=(Ref $id)
            tables=@((Ref "${id}Rt"));subnets=@((Ref "${id}Sub"));sg=(Ref "${id}Sg");probe="${id}Probe"
        }
    }
    if ($mode -eq 'transit') {
        Resource Transit EC2::TransitGateway @{DefaultRouteTableAssociation='enable';DefaultRouteTablePropagation='enable';Tags=(Tags 'bdu-tgw')}
        foreach ($key in $nodes.Keys) {
            $n=$nodes[$key]
            $att=if ($n.isMain) { 'MainAttach' } else { "$($n.id)Attach" }
            Resource $att EC2::TransitGatewayAttachment @{TransitGatewayId=(Ref Transit);VpcId=$n.vpcId;SubnetIds=$n.subnets}
            $n.attach=$att
        }
    }
    $mainIcmpAdded=@{}
    for ($k=0; $k -lt $topo.links.Count; $k++) {
        $a=$nodes[$topo.links[$k][0]]
        $b=$nodes[$topo.links[$k][1]]
        $deps=@()
        if ($mode -eq 'peer') {
            $peerId="Peer$k"
            Resource $peerId EC2::VPCPeeringConnection @{VpcId=$a.vpcId;PeerVpcId=$b.vpcId;Tags=(Tags "$($a.name)-$($b.name)")}
            $target=@{VpcPeeringConnectionId=(Ref $peerId)}
        } else {
            $deps=@($a.attach,$b.attach)
            $target=@{TransitGatewayId=(Ref Transit)}
        }
        $rIdx=0
        foreach ($rt in $a.tables) {
            Resource "Rt${k}A${rIdx}" EC2::Route ($target+@{RouteTableId=$rt;DestinationCidrBlock=$b.cidr}) $deps
            $rIdx++
        }
        $rIdx=0
        foreach ($rt in $b.tables) {
            Resource "Rt${k}B${rIdx}" EC2::Route ($target+@{RouteTableId=$rt;DestinationCidrBlock=$a.cidr}) $deps
            $rIdx++
        }
        foreach ($pair in @(@($a,$b),@($b,$a))) {
            $dst=$pair[0]; $src=$pair[1]
            if ($dst.isMain) {
                if (!$mainIcmpAdded.ContainsKey($src.cidr)) {
                    $mainIcmpAdded[$src.cidr]=$true
                    Resource "MainIcmp$($src.index)" EC2::SecurityGroupIngress @{GroupId=$base.BeSg;IpProtocol='icmp';FromPort=-1;ToPort=-1;CidrIp=$src.cidr}
                    Resource "MainFeIcmp$($src.index)" EC2::SecurityGroupIngress @{GroupId=$base.FeSg;IpProtocol='icmp';FromPort=-1;ToPort=-1;CidrIp=$src.cidr}
                    Resource "MainApp$($src.index)" EC2::SecurityGroupIngress @{
                        GroupId=$base.BeSg;IpProtocol='tcp';FromPort=$state.plan.port;ToPort=$state.plan.port
                        CidrIp=@{'Fn::Join'=@('',@((Attr $src.probe PrivateIp),'/32'))}
                    }
                }
            } else {
                Resource "Icmp${k}$($dst.id)$($src.name -replace '[^a-zA-Z0-9]','')" EC2::SecurityGroupIngress @{
                    GroupId=$dst.sg;IpProtocol='icmp';FromPort=-1;ToPort=-1;CidrIp=$src.cidr
                }
            }
        }
    }
    Output ProbeCount ([string]$topo.vpcs.Count)
    Output Method $mode
    return $t
}
function Invoke-SsmCheck($instanceId,$commands) {
    $deadline=(Get-Date).AddMinutes(5)
    do {
        $online=Aws @('ssm','describe-instance-information','--filters',"Key=InstanceIds,Values=$instanceId")
        if ($online.InstanceInformationList.PingStatus -contains 'Online') { break }
        Wait-Refresh 5 "Chờ SSM trên $instanceId"
    } while ((Get-Date) -lt $deadline)
    $cmd=Send-Aws ssm send-command @{InstanceIds=@($instanceId);DocumentName='AWS-RunShellScript';Parameters=@{commands=$commands}}
    do {
        Wait-Refresh 3 "Kiểm tra ping từ $instanceId"
        $res=Aws @('ssm','get-command-invocation','--instance-id',$instanceId,'--command-id',$cmd.Command.CommandId) 'InvocationDoesNotExist'
        if ($res.Status -in 'Success','Failed','TimedOut','Cancelled') { return $res }
    } while ((Get-Date) -lt $deadline)
    throw "SSM timeout trên $instanceId"
}
function Test-Topology($link,$compute) {
    $topo=$state.linkTopo
    $mainName=$state.config.Vpc
    $byName=@{}
    $count=[int]$link.ProbeCount
    for ($i=0; $i -lt $count; $i++) {
        $name=$link."Probe${i}Name"
        $byName[$name]=@{id=$link."Probe${i}Id";ip=$link."Probe${i}Ip"}
    }
    $beIp=Get-Addresses $compute Be | Select-Object -First 1
    if ($beIp) { $byName[$mainName]=@{id=$null;ip=$beIp} }
    $cmdsByNode=@{}
    foreach ($pair in @($topo.links)) {
        foreach ($dir in @(@($pair[0],$pair[1]),@($pair[1],$pair[0]))) {
            $src=$byName[$dir[0]]; $dst=$byName[$dir[1]]
            if (!$src -or !$src.id -or !$dst -or !$dst.ip) { continue }
            if (!$cmdsByNode.ContainsKey($dir[0])) { $cmdsByNode[$dir[0]]=@('set -eu') }
            $cmdsByNode[$dir[0]]+="ping -c 2 -W 2 $($dst.ip) >/dev/null && echo 'OK:$($dir[0])->$($dir[1])' || { echo 'FAIL:$($dir[0])->$($dir[1])'; exit 1; }"
        }
    }
    foreach ($pair in @($topo.blocked)) {
        foreach ($dir in @(@($pair[0],$pair[1]),@($pair[1],$pair[0]))) {
            $src=$byName[$dir[0]]; $dst=$byName[$dir[1]]
            if (!$src -or !$src.id -or !$dst -or !$dst.ip) { continue }
            if (!$cmdsByNode.ContainsKey($dir[0])) { $cmdsByNode[$dir[0]]=@('set -eu') }
            $cmdsByNode[$dir[0]]+="if ping -c 2 -W 2 $($dst.ip) >/dev/null 2>&1; then echo 'UNEXPECTED_REACH:$($dir[0])->$($dir[1])'; exit 1; else echo 'BLOCKED_OK:$($dir[0])->$($dir[1])'; fi"
        }
    }
    foreach ($name in $cmdsByNode.Keys) {
        $res=Invoke-SsmCheck $byName[$name].id $cmdsByNode[$name]
        if ($res.Status -ne 'Success') { throw "Kiểm tra mạng từ $name thất bại:`n$($res.StandardOutputContent)`n$($res.StandardErrorContent)" }
        foreach ($line in ($res.StandardOutputContent -split '\r?\n' | Where-Object { $_ })) { Write-Stage $line }
    }
    Write-Stage "Kiểm tra toàn bộ ma trận ping ($($link.Method)) thành công!"
    Write-Host ''
    Write-Host '  === Lệnh SSH vào từng máy EC2 mới tạo ===' -ForegroundColor Cyan
    for ($i=0; $i -lt $count; $i++) {
        $n=$link."Probe${i}Name"
        $pub=$link."Probe${i}PubIp"
        $priv=$link."Probe${i}Ip"
        $k=@($state.linkKeys) | Where-Object vpc -eq $n | Select-Object -First 1
        if ($k -and $pub) {
            Write-Host "  $n (Private $priv): ssh -i `"$($k.file)`" ubuntu@$pub" -ForegroundColor White
        } elseif ($pub) {
            Write-Host "  $n (Private $priv · Public $pub · SSM Online)" -ForegroundColor White
        }
    }
    if ($beIp) { Write-Host "  $mainName (Backend Private IP): $beIp" -ForegroundColor DarkGray }
}
function Read-NetworkPlan($mode) {
    $mainName=$state.config.Vpc
    $mainCidr=$state.config.Cidr
    $nets=@(Get-Networks)
    Write-Host ''
    Write-Host "  Mô tả yêu cầu $mode bằng tiếng Việt (Enter = tạo mặc định 1 VPC BDU-Admin · 0 = hủy):" -ForegroundColor Cyan
    Write-Host "  Ví dụ: tạo thêm 3 vpc phcm-vpc (10.10.0.0/16), admin-vpc (10.20.0.0/16), phbt-vpc (10.30.0.0/16);" -ForegroundColor DarkGray
    Write-Host "         admin-vpc ping được $mainName, phcm-vpc, phbt-vpc nhưng các nhánh không ping nhau." -ForegroundColor DarkGray
    $first=(Read-Host '  Yêu cầu của bạn').Trim()
    if ($first -eq '0') { return @{cancel=$true} }
    if (!$first) { return @{default=$true} }
    $history="Mode: $mode`nMain existing VPC: $mainName ($mainCidr)`nExisting CIDRs in account: $($nets -join ', ')`nStudent request: $first"
    for ($turn=0; $turn -lt 5; $turn++) {
        Write-Stage 'DeepSeek đang phân tích mô hình mạng…'
        $resp=Get-Advice $history 'network'
        if (!$resp) { throw 'Không kết nối được DeepSeek để lập kế hoạch mạng.' }
        if ($resp.ready -eq $true) {
            try {
                $topo=Resolve-Topology $resp $nets
            } catch {
                Write-Warning $_.Exception.Message
                $fix=(Read-Host '  Nhập bổ sung để sửa (0 = hủy)').Trim()
                if (!$fix -or $fix -eq '0') { return @{cancel=$true} }
                $history+="`nValidation error: $($_.Exception.Message)`nStudent clarification: $fix"
                continue
            }
            Write-Host ''
            Write-Host "  Kế hoạch DeepSeek: $($topo.summary)" -ForegroundColor Green
            foreach ($v in $topo.vpcs) { Write-Host "   + VPC $($v.name) · $($v.cidr)" }
            foreach ($p in $topo.links) { Write-Host "   ↔ Cho phép ping: $($p[0]) <-> $($p[1])" -ForegroundColor Cyan }
            foreach ($p in $topo.blocked) { Write-Host "   ✕ Chặn ping:     $($p[0]) X $($p[1])" -ForegroundColor Yellow }
            $ok=(Read-Host '  Nhập YES để tạo theo kế hoạch này (hoặc gõ góp ý chỉnh sửa, 0 = hủy)').Trim()
            if ($ok -eq '0') { return @{cancel=$true} }
            if ($ok -ceq 'YES') { return @{topo=$topo} }
            $history+="`nAI proposed: $(ConvertTo-Json $resp -Depth 6 -Compress)`nStudent feedback: $ok"
            continue
        }
        $q=if ($resp.question) { $resp.question } else { 'Vui lòng nêu rõ tên các VPC, CIDR (nếu muốn chỉ định) và cặp nào được ping nhau.' }
        Write-Host "  DeepSeek hỏi: $q" -ForegroundColor Yellow
        $ans=(Read-Host '  Trả lời (0 = hủy)').Trim()
        if (!$ans -or $ans -eq '0') { return @{cancel=$true} }
        $history+="`nAI question: $q`nStudent answer: $ans"
    }
    throw 'Chưa chốt được kế hoạch mạng sau 5 lượt trao đổi.'
}
function New-BranchLink($base,$mode,$cmCidr,$dnCidr) {
    $t=New-Template "INF1003 Cau 2 VPC $mode (Ca Mau & Dong Nam -> $($state.config.Vpc))"
    $cmParts=$cmCidr.Split('.')
    $dnParts=$dnCidr.Split('.')
    $cmSubCidr="$($cmParts[0]).$($cmParts[1]).1.0/24"
    $dnSubCidr="$($dnParts[0]).$($dnParts[1]).1.0/24"
    Add-Role BranchRole ec2 @() @('arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore')
    Resource BranchProfile IAM::InstanceProfile @{Roles=@((Ref BranchRole))}
    $branches=@(
        @{key='Cm';vpc='cm-vpc';sub='cm-subnet';igw='cm-igw';rt='cm-rt';sg='cm-sg';desc='Ca Mau workstation';pc='cm-pc';peer='cm-main';cidr=$cmCidr;subCidr=$cmSubCidr;az=$state.zones[0]}
        @{key='Dn';vpc='dn-vpc';sub='dn-subnet';igw='dn-igw';rt='dn-rt';sg='dn-sg';desc='Dong Nam workstation';pc='dn-pc';peer='dn-main';cidr=$dnCidr;subCidr=$dnSubCidr;az=$state.zones[1]}
    )
    foreach ($b in $branches) {
        $k=$b.key
        Resource "${k}Vpc" EC2::VPC @{CidrBlock=$b.cidr;EnableDnsSupport=$true;EnableDnsHostnames=$true;Tags=(Tags $b.vpc)}
        Resource "${k}Igw" EC2::InternetGateway @{Tags=(Tags $b.igw)}
        Resource "${k}IgwAttach" EC2::VPCGatewayAttachment @{VpcId=(Ref "${k}Vpc");InternetGatewayId=(Ref "${k}Igw")}
        Resource "${k}Rt" EC2::RouteTable @{VpcId=(Ref "${k}Vpc");Tags=(Tags $b.rt)}
        Resource "${k}Inet" EC2::Route @{RouteTableId=(Ref "${k}Rt");DestinationCidrBlock='0.0.0.0/0';GatewayId=(Ref "${k}Igw")} "${k}IgwAttach"
        Resource "${k}Sub" EC2::Subnet @{VpcId=(Ref "${k}Vpc");AvailabilityZone=$b.az;CidrBlock=$b.subCidr;Tags=(Tags $b.sub)}
        Resource "${k}Assoc" EC2::SubnetRouteTableAssociation @{SubnetId=(Ref "${k}Sub");RouteTableId=(Ref "${k}Rt")}
        Resource "${k}Sg" EC2::SecurityGroup @{VpcId=(Ref "${k}Vpc");GroupDescription=$b.desc;Tags=(Tags $b.sg)}
        Resource "${k}Pc" EC2::Instance @{
            ImageId=$state.ami;InstanceType='t3.micro';IamInstanceProfile=(Ref BranchProfile);Tags=(Tags $b.pc)
            MetadataOptions=@{HttpEndpoint='enabled';HttpTokens='required'}
            NetworkInterfaces=@(@{DeviceIndex='0';AssociatePublicIpAddress=$true;SubnetId=(Ref "${k}Sub");GroupSet=@((Ref "${k}Sg"))})
        } @("${k}Inet","${k}Assoc")
        Output "${k}Id" (Ref "${k}Pc")
        Output "${k}Ip" (Attr "${k}Pc" PrivateIp)
        Output "${k}Cidr" $b.cidr
    }
    $mainTables=@($base.AppTable)+@(if ($base.AppTableB) { $base.AppTableB })+@(if ($base.PublicTable) { $base.PublicTable })
    if ($mode -eq 'transit') {
        Resource Transit EC2::TransitGateway @{DefaultRouteTableAssociation='enable';DefaultRouteTablePropagation='enable';Tags=(Tags 'bdu-tgw')}
        Resource MainAttach EC2::TransitGatewayAttachment @{TransitGatewayId=(Ref Transit);VpcId=$base.Vpc;SubnetIds=@($base.BeA,$base.BeB)}
        foreach ($b in $branches) {
            $k=$b.key
            Resource "${k}Attach" EC2::TransitGatewayAttachment @{TransitGatewayId=(Ref Transit);VpcId=(Ref "${k}Vpc");SubnetIds=@((Ref "${k}Sub"))}
            $deps=@('MainAttach',"${k}Attach")
            Resource "${k}ToMain" EC2::Route @{RouteTableId=(Ref "${k}Rt");DestinationCidrBlock=$state.config.Cidr;TransitGatewayId=(Ref Transit)} $deps
            $rIdx=0
            foreach ($rt in $mainTables) {
                Resource "MainTo${k}${rIdx}" EC2::Route @{RouteTableId=$rt;DestinationCidrBlock=$b.cidr;TransitGatewayId=(Ref Transit)} $deps
                $rIdx++
            }
            Resource "FeHttp${k}" EC2::SecurityGroupIngress @{GroupId=$base.FeSg;IpProtocol='tcp';FromPort=$state.plan.frontendPort;ToPort=$state.plan.frontendPort;CidrIp=$b.cidr}
            Resource "FeIcmp${k}" EC2::SecurityGroupIngress @{GroupId=$base.FeSg;IpProtocol='icmp';FromPort=-1;ToPort=-1;CidrIp=$b.cidr}
        }
    } else {
        foreach ($b in $branches) {
            $k=$b.key
            Resource "${k}Main" EC2::VPCPeeringConnection @{VpcId=(Ref "${k}Vpc");PeerVpcId=$base.Vpc;Tags=(Tags $b.peer)}
            Resource "${k}ToMain" EC2::Route @{RouteTableId=(Ref "${k}Rt");DestinationCidrBlock=$state.config.Cidr;VpcPeeringConnectionId=(Ref "${k}Main")}
            $rIdx=0
            foreach ($rt in $mainTables) {
                Resource "MainTo${k}${rIdx}" EC2::Route @{RouteTableId=$rt;DestinationCidrBlock=$b.cidr;VpcPeeringConnectionId=(Ref "${k}Main")}
                $rIdx++
            }
            Resource "FeHttp${k}" EC2::SecurityGroupIngress @{GroupId=$base.FeSg;IpProtocol='tcp';FromPort=$state.plan.frontendPort;ToPort=$state.plan.frontendPort;SourceSecurityGroupId=(Ref "${k}Sg")} "${k}Main"
            Resource "FeIcmp${k}" EC2::SecurityGroupIngress @{GroupId=$base.FeSg;IpProtocol='icmp';FromPort=-1;ToPort=-1;SourceSecurityGroupId=(Ref "${k}Sg")} "${k}Main"
        }
    }
    Output BranchMode 'c2'
    Output Method $mode
    return $t
}
function Test-BranchLink($link,$compute,$ecsCompute=$null) {
    $feIps=@(Get-Addresses $compute Fe $ecsCompute -Private)
    if (!$feIps.Count) { throw 'Không lấy được IP riêng của Frontend.' }
    $feIp=$feIps[0]
    $fePort=$state.plan.frontendPort
    $nodes=@(
        @{label='Cà Mau';name='cm-pc';id=$link.CmId;ip=$link.CmIp}
        @{label='Đông Nam';name='dn-pc';id=$link.DnId;ip=$link.DnIp}
    )
    foreach ($n in $nodes) {
        $cmds=@(
            'set -e'
            "echo '$($n.label) | $($n.name) | $($n.id) | $($n.ip)'"
            "curl --noproxy '*' -fsS --retry 5 --retry-all-errors --connect-timeout 5 --max-time 10 -o /dev/null -w 'HTTP %{http_code} -> %{remote_ip}:%{remote_port}\n' http://${feIp}:${fePort}/"
            "ping -4 -c 2 -W 2 ${feIp} >/dev/null && echo 'PING_OK:${feIp}' || echo 'PING_SKIP'"
        )
        $res=Invoke-SsmCheck $n.id $cmds
        if ($res.Status -ne 'Success') { throw "Kiểm thử từ $($n.name) ($($n.label)) thất bại:`n$($res.StandardOutputContent)`n$($res.StandardErrorContent)" }
        foreach ($line in ($res.StandardOutputContent -split '\r?\n' | Where-Object { $_ })) { Write-Stage "$($n.name) · $line" }
    }
    Write-Stage "Kiểm thử Câu 2 ($($link.Method)) thành công · FE riêng ${feIp}:${fePort}"
    Write-Host ''
    Write-Host '  === Thông tin Câu 2 (mở EC2 → Session Manager để chụp minh chứng) ===' -ForegroundColor Cyan
    Write-Host "  Frontend Private IP : http://${feIp}:${fePort}/" -ForegroundColor White
    Write-Host "  Phân hiệu Cà Mau    : cm-pc ($($link.CmId)) · Private $($link.CmIp) · VPC cm-vpc ($($link.CmCidr))" -ForegroundColor White
    Write-Host "  Cơ sở Đông Nam      : dn-pc ($($link.DnId)) · Private $($link.DnIp) · VPC dn-vpc ($($link.DnCidr))" -ForegroundColor White
}
function Connect-Lab($mode,$base,$compute,$ecsCompute=$null) {
    $current=Get-Outputs (Get-Stack link)
    $label=if ($mode -eq 'peer') { 'VPC Peering' } else { 'Transit Gateway' }
    if ($current.Method -ne $mode -or $current.BranchMode -ne 'c2') {
        $nets=@(Get-Networks)
        $cmCidr=if (!(Test-Overlap '10.1.0.0/16' $nets)) { '10.1.0.0/16' } else { 1..200 | ForEach-Object { "10.$_.0.0/16" } | Where-Object { !(Test-Overlap $_ $nets) } | Select-Object -First 1 }
        if (!$cmCidr) { throw 'Không còn dải private /16 trống cho cm-vpc.' }
        $netsWithCm=@($nets)+@($cmCidr)
        $dnCidr=if (!(Test-Overlap '10.2.0.0/16' $netsWithCm)) { '10.2.0.0/16' } else { 2..200 | ForEach-Object { "10.$_.0.0/16" } | Where-Object { !(Test-Overlap $_ $netsWithCm) } | Select-Object -First 1 }
        if (!$dnCidr) { throw 'Không còn dải private /16 trống cho dn-vpc.' }
        Write-Host ''
        Write-Host "  Mô hình Câu 2 ($label · tự động, không cần DeepSeek):" -ForegroundColor Cyan
        Write-Host "   + cm-vpc ($cmCidr) · cm-subnet · cm-igw · cm-rt · cm-sg · cm-pc (SSM)" -ForegroundColor White
        Write-Host "   + dn-vpc ($dnCidr) · dn-subnet · dn-igw · dn-rt · dn-sg · dn-pc (SSM)" -ForegroundColor White
        Write-Host "   + Kết nối cm-main & dn-main -> $($state.config.Vpc) ($($state.config.Cidr)), mở cổng FE $($state.plan.frontendPort) + ICMP trên bdu-sg-fe" -ForegroundColor White
        Write-Warning "Hai EC2 chi nhánh (cm-pc, dn-pc), IPv4 và $label có thể phát sinh phí. Đường mạng cũ của lab $($state.runId) sẽ bị thay thế."
        if ((Read-Host '  Nhập YES để tạo mô hình Câu 2') -cne 'YES') { return }
        Start-Board "Câu 2 · $label"
        Remove-Stack link
        Remove-LinkKeyPairs
        $state | Add-Member -Force -NotePropertyName linkTopo -NotePropertyValue $null
        Save-State
        Start-Stack link (New-BranchLink $base $mode $cmCidr $dnCidr)
        $current=Wait-Stack link
    }
    Test-BranchLink $current $compute $ecsCompute
}
