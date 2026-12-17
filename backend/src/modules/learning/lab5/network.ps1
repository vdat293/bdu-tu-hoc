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
function Connect-Lab($mode,$base,$compute) {
    $current=Get-Outputs (Get-Stack link)
    if ($current.Method -ne $mode) {
        Write-Warning "Máy kiểm thử, IPv4 và Transit Gateway có thể phát sinh phí. Đường mạng cũ của lab $($state.runId) sẽ bị thay thế."
        if ((Read-Host "Nhập $mode để tiếp tục") -ne $mode) { return }
        Start-Board "Kết nối VPC · $mode"
        Remove-Stack link
        $nets=@(Get-Networks)
        $cidr=200..0 | ForEach-Object { "10.$_.0.0/16" } | Where-Object { !(Test-Overlap $_ $nets) } | Select-Object -First 1
        if (!$cidr) { throw 'Không có dải private /16 trống.' }
        Start-Stack link (New-Link $base $mode $cidr)
        $current=Wait-Stack link
    }
    Test-Link $current $compute
}
