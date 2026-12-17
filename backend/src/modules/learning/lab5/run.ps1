function Select-Bucket {
    while ($true) {
        $buckets=[ordered]@{}
        $available=Aws @('s3api','list-buckets','--bucket-region',$region)
        foreach ($bucket in $available.Buckets) {
            if ($bucket.Name -like 'bdu-lab5-*-build-stage-*') { continue }
            try { $null=Aws @('s3api','head-bucket','--bucket',$bucket.Name,'--expected-bucket-owner',$account) }
            catch {
                if ($_.Exception.Message -match '403|404|Forbidden|AccessDenied|Not Found') { continue }
                throw
            }
            $buckets[$bucket.Name]=$bucket.Name
        }
        if ($buckets.Count -eq 1) { return @($buckets.Keys)[0] }
        if ($buckets.Count) { return Read-Choice "Chọn bucket S3 lưu ảnh · $region" $buckets }
        Write-Host "Tạo trước bucket lưu ảnh trong $region tại https://s3.console.aws.amazon.com/s3/buckets"
        if ((Read-Host 'Enter kiểm tra lại · 0 quay lại') -eq '0') { return }
    }
}
function Get-Placement {
    $available=(Aws @('ec2','describe-instance-type-offerings','--location-type','availability-zone','--filters','Name=instance-type,Values=t3.micro')).InstanceTypeOfferings.Location
    foreach ($db in 'db.t3.micro','db.t4g.micro') {
        $offers=(Aws @('rds','describe-orderable-db-instance-options','--engine','mysql','--db-instance-class',$db,'--vpc')).OrderableDBInstanceOptions
        $zones=@($offers.AvailabilityZones.Name | Where-Object { $_ -in $available } | Sort-Object -Unique | Select-Object -First 2)
        if ($zones.Count -eq 2) { break }
    }
    if ($zones.Count -ne 2) { throw 'Cần hai AZ có EC2 t3.micro và RDS MySQL micro.' }
    $ami=(Aws @('ssm','get-parameter','--name','/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64')).Parameter.Value
    return @{db=$db;zones=$zones;ami=$ami}
}
function Get-Addresses($compute,$tier) {
    $public=$tier -eq 'Fe'
    if ($state.ecs) {
        $tasks=(Aws @('ecs','list-tasks','--cluster',$compute.Cluster,'--service-name',$compute."${tier}Service",'--desired-status','RUNNING')).taskArns
        if (!$tasks) { return }
        $info=(Aws (@('ecs','describe-tasks','--cluster',$compute.Cluster,'--tasks')+@($tasks))).tasks
        $ids=@($info.attachments.details | Where-Object name -eq 'networkInterfaceId' | Select-Object -ExpandProperty value)
        if (!$ids.Count) { return }
        $nics=(Aws (@('ec2','describe-network-interfaces','--network-interface-ids')+$ids)).NetworkInterfaces
        if ($public) { $nics.Association.PublicIp } else { $nics.PrivateIpAddress }
    } else {
        $ids=@($compute."${tier}Instance")
        if ($state.alb) {
            $groups=(Aws @('autoscaling','describe-auto-scaling-groups','--auto-scaling-group-names',$compute."${tier}Group")).AutoScalingGroups
            $ids=@($groups.Instances | Where-Object LifecycleState -eq 'InService' | Select-Object -ExpandProperty InstanceId)
        }
        if (!$ids.Count) { return }
        $instances=(Aws (@('ec2','describe-instances','--instance-ids')+$ids)).Reservations.Instances
        if ($public) { $instances.PublicIpAddress } else { $instances.PrivateIpAddress }
    }
}
function Get-Website($base,$compute) {
    if ($state.alb) { return "http://$($base.FeAlb)" }
    $ip=Get-Addresses $compute Fe | Select-Object -First 1
    if (!$ip) { throw 'Frontend chưa có IP.' }
    return "http://${ip}:$($state.plan.frontendPort)"
}
function Test-App($base,$compute) {
    $db=Aws @('rds','describe-db-instances','--db-instance-identifier',(Get-Name $state.config.Db))
    if ($db.DBInstances[0].DBInstanceStatus -ne 'available' -or $db.DBInstances[0].Endpoint.Address -ne $base.Database) {
        throw 'RDS chưa sẵn sàng hoặc endpoint không trùng với lab.'
    }
    $until=(Get-Date).AddMinutes(5)
    $p=$state.plan
    do {
        try {
            $url=Get-Website $base $compute
            if ($state.alb) {
                foreach ($tier in 'Fe','Be') {
                    $targets=(Aws @('elbv2','describe-target-health','--target-group-arn',$base."${tier}Target")).TargetHealthDescriptions
                    if ($targets.TargetHealth.State -notcontains 'healthy') { throw "$tier chưa healthy." }
                }
            }
            foreach ($path in @('/',$p.health,$p.dbProbe,$p.s3Probe) | Where-Object { $_ } | Select-Object -Unique) {
                $result=Invoke-WebRequest -UseBasicParsing -Uri "$url$path" -TimeoutSec 10 -MaximumRedirection 0
                if ($result.StatusCode -ne 200 -or !$result.Content) { throw "HTTP $path chưa sẵn sàng." }
                if ($path -ne '/' -and $result.Headers['Content-Type'] -match 'text/html') { throw "$path trả trang HTML. Kiểm tra proxy." }
                if ($result.Headers['Content-Type'] -match 'json') {
                    $json=ConvertFrom-Json -InputObject $result.Content
                    if ($json.status -in 'error','failed','unhealthy' -or $json.success -eq $false) { throw "$path báo lỗi." }
                }
            }
            $null=Aws @('s3api','list-objects-v2','--bucket',$state.bucket,'--prefix',(Get-Prefix),'--max-keys','1','--no-paginate','--expected-bucket-owner',$account)
            return $url
        } catch {
            $reason=$_.Exception.Message
            Write-Stage "Chờ ứng dụng · $reason"
            Start-Sleep 8
        }
    } while ((Get-Date) -lt $until)
    throw "Frontend / Backend · $reason"
}
function Send-Samples {
    $folder=Get-ChildItem -LiteralPath "$work\raw" -Directory -Recurse | Where-Object Name -eq 'sample-images' | Sort-Object { $_.FullName.Length } | Select-Object -First 1
    $seed=Join-Path $work "$($state.revision)\be\seed"
    foreach ($dir in $folder.FullName,$seed) {
        if (!$dir -or !(Test-Path -LiteralPath $dir -PathType Container)) { continue }
        $null=Aws @('s3','sync',$dir,"s3://$($state.bucket)/$(Get-Prefix)",'--only-show-errors','--no-follow-symlinks',
            '--exclude','*','--include','*.jpg','--include','*.jpeg','--include','*.png','--include','*.webp','--include','*.gif','--no-overwrite')
    }
}
function Set-RunPaths($id) {
    if ($id -cnotmatch '^[a-f0-9]{10}$') { throw 'Mã lab không hợp lệ.' }
    $dir=Join-Path $homeLab $id
    $script:stateFile=Join-Path $dir 'state.json'
    $script:work=Join-Path $dir 'work'
}
function Start-Lab($mode) {
    $choice=Read-Choice 'Cách triển khai' ([ordered]@{'1'='1. Chạy tự động';'2'='2. Cấu hình lại'})
    if (!$choice) { return }
    $config=if ($choice -eq '2') { Edit-Settings $mode } else { Get-Defaults $mode }
    if (!$config) { return }
    if (Test-Overlap $config.Cidr @(Get-Networks)) {
        Write-Warning "Mạng $($config.Cidr) đã trùng VPC hiện có. Chọn dải khác."
        do {
            $config=Edit-Settings $mode
            if (!$config) { return }
        } while (Test-Overlap $config.Cidr @(Get-Networks))
    }
    $bucket=Select-Bucket
    if (!$bucket) { return }
    $path=(Read-Host 'Kéo thả thư mục hoặc ZIP của bạn vào đây').Trim().Trim('"')
    if (!$path) { return }
    $source=(Get-Item -LiteralPath $path).FullName
    $ai=Read-Choice "Phân tích source · AI sẽ nhận cấu hình, đoạn mã và log đã lọc.`n  Chỉ dùng mã tin cậy. Không cung cấp thông tin bí mật." ([ordered]@{
        '1'='1. AI của BDU Tự Học';'2'='2. API key DeepSeek cá nhân';'3'='3. Không sử dụng AI'
    })
    if (!$ai) { return }
    $placement=Get-Placement
    $id=[guid]::NewGuid().ToString('N').Substring(0,10)
    $prefixCheck=Aws @('s3api','list-object-versions','--bucket',$bucket,'--prefix',"bdu-lab/$id/images/",'--expected-bucket-owner',$account,'--max-keys','1','--no-paginate')
    if ($prefixCheck.Versions -or $prefixCheck.DeleteMarkers) { throw 'Prefix của lượt lab đã có dữ liệu. Hãy tạo lượt khác.' }
    Write-Host "AWS $account · $region · $id · $($config.Cidr) · S3 $bucket"
    Write-Warning 'Website HTTP công khai. RDS, NAT, IPv4, CodeBuild, ECR, máy chủ và ALB có thể phát sinh phí cho tới khi dọn.'
    if ((Read-Host 'Nhập YES để triển khai') -cne 'YES') { return }
    Set-RunPaths $id
    [void][IO.Directory]::CreateDirectory($work)
    $script:state=[pscustomobject]@{
        account=$account;region=$region;runId=$id;config=$config;source=$source;bucket=$bucket;ai=$ai
        mode=$mode;alb=($mode -in 2,4);ecs=($mode -gt 2);phase='prepare';plan=$null;ami=$placement.ami
        dbClass=$placement.db;zones=$placement.zones;revision='r0';retries=0;feBuild='';beBuild='';built=$false
        stacks=[pscustomobject]@{registry='';build='';base='';compute='';link=''};url='';elapsed='';started=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    }
    Save-State
    return $true
}
function Select-Lab {
    $choices=[ordered]@{}
    foreach ($dir in Get-ChildItem -LiteralPath $homeLab -Directory | Sort-Object LastWriteTime -Descending) {
        if ($dir.Name -cnotmatch '^[a-f0-9]{10}$') { continue }
        $path=Join-Path $dir.FullName 'state.json'
        if (![IO.File]::Exists($path)) { continue }
        $s=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($path))
        if ($s.account -eq $account -and $s.region -eq $region -and $s.phase -ne 'cleaned' -and $s.runId -ceq $dir.Name) {
            $choices[$s.runId]="$($s.runId) · mô hình $($s.mode) · $($s.phase) · $($s.config.Vpc)"
        }
    }
    if (!$choices.Count) { Write-Host "Không có lab được lưu trên máy này tại $region."; return }
    $id=Read-Choice "Chọn lượt lab · $account · $region" $choices
    if (!$id) { return }
    Set-RunPaths $id
    $script:state=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($stateFile))
    if ($state.runId -cne $id -or $state.account -ne $account -or $state.region -ne $region) { throw 'Sai thông tin lượt lab.' }
    return $true
}
function Invoke-Deployment {
    $timer=[Diagnostics.Stopwatch]::StartNew()
    if (!$state.plan) {
        Clear-Work
        [void][IO.Directory]::CreateDirectory($work)
        Prepare-Source
    }
    $state.phase='deploy'
    Save-State
    Start-Stack base (New-Base)
    Start-Stack registry (New-Registry)
    $repos=Wait-Stack registry
    $base=$null
    while ($true) {
        if (!$state.built) {
            Start-Stack build (New-Build $repos)
            $build=Wait-Stack build
            Send-Samples
        }
        try {
            if (!$state.built) {
                Start-Builds $build $repos
                $state.built=$true
                Save-State
            }
            if (!$base) { $base=Wait-Stack base }
            Start-Stack compute (New-Compute $base $repos)
            $compute=Wait-Stack compute
            $state.url=Test-App $base $compute
            break
        } catch {
            $failure=$_.Exception.Message
            if ($state.retries -ge 2 -or $failure -notmatch '^(Build (fe|be):|Frontend / Backend|compute · ROLLBACK_COMPLETE.*Service)') { throw }
            $state.retries++
            Write-Stage "Phân tích lỗi và thử lại $($state.retries)/2"
            Write-Warning (Hide-Secrets $failure)
            if ($state.ecs -and $compute.Logs) {
                $logs=Aws @('logs','filter-log-events','--log-group-name',$compute.Logs,'--limit','20','--no-paginate')
                $failure+="`n"+($logs.events.message -join "`n")
            }
            Remove-Stack compute
            $state.built=$false
            $state.feBuild='';$state.beBuild=''
            $state.revision="r$($state.retries)"
            $original=$state.plan
            $state.plan=$null
            Save-State
            Prepare-Source $failure.Substring(0,[Math]::Min(6000,$failure.Length))
            if ($original.port -ne $state.plan.port -or $original.frontendPort -ne $state.plan.frontendPort -or $original.health -ne $state.plan.health) {
                Update-AppPorts
                $base=Wait-Stack base
            }
        }
    }
    Remove-Build
    Clear-Work
    $state.phase='complete'
    $state.elapsed=[timespan]::FromSeconds([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()-$state.started).ToString('hh\:mm\:ss')
    Save-State
}
function Show-Lab {
    if ($state.phase -eq 'cleanup') { Remove-Lab; return }
    if ($state.phase -ne 'complete') { Invoke-Deployment }
    $base=Wait-Stack base
    $compute=Wait-Stack compute
    while ($true) {
        try { $state.url=Get-Website $base $compute }
        catch { $state.url=''; Write-Warning 'Chưa lấy được địa chỉ frontend. Thử kiểm tra lại hệ thống.' }
        Save-State
        $title="✓ Đã triển khai · $($state.runId) · $region · $($state.elapsed)`n  $($state.url)`n  DB $($state.plan.dbProbe) · S3 $($state.bucket)"
        $choice=Read-Choice $title ([ordered]@{
            '1'='1. Mở website';'2'='2. Thêm VPC Peering';'3'='3. Thêm Transit Gateway'
            '4'='4. Kiểm tra hệ thống';'5'='5. Dọn dẹp toàn bộ tài nguyên';'0'='0. Thoát và giữ tài nguyên'
        })
        switch ($choice) {
            '1' { Start-Process (Get-Website $base $compute); continue }
            '2' { Connect-Lab peer $base $compute }
            '3' { Connect-Lab transit $base $compute }
            '4' {
                $url=Test-App $base $compute
                Write-Stage "Kiểm tra thành công · $url"
                $link=Get-Outputs (Get-Stack link)
                if ($link.Probe) { Test-Link $link $compute }
            }
            '5' { Remove-Lab; return }
            default { return }
        }
        [void](Read-Host 'Enter để quay lại')
    }
}
# ENTRYPOINT
try {
    [void][IO.Directory]::CreateDirectory($homeLab)
    Initialize-Cli
    if (!(Select-Account)) { return }
    while ($true) {
        $choice=Read-Choice "AWS $account · $region" ([ordered]@{
            '1'='1. EC2                 Không ALB';'2'='2. EC2                 Có ALB'
            '3'='3. ECR + ECS           Không ALB';'4'='4. ECR + ECS           Có ALB'
            '5'='5. Quản lý hoặc tiếp tục lab';'6'='6. Dọn dẹp tài nguyên';'7'='7. Đổi tài khoản hoặc Region';'0'='0. Thoát'
        })
        if (!$choice -or $choice -eq '0') { break }
        try {
            $script:state=$null
            if ($choice -eq '7') { if (!(Select-Account)) { break }; continue }
            if ($choice -in '5','6') {
                if (Select-Lab) { if ($choice -eq '6') { Remove-Lab } else { Show-Lab } }
            } elseif (Start-Lab ([int]$choice)) { Show-Lab }
        } catch {
            Write-Warning (Hide-Secrets $_.Exception.Message)
            Write-Host 'Chọn 5 để tiếp tục hoặc 6 để dọn. Nếu AWS hết phiên, chọn 7 và đăng nhập lại.'
        } finally { $script:personal=$null; $script:access=$null }
        [void](Read-Host 'Enter để quay lại menu chính')
    }
} catch { Write-Warning $_.Exception.Message; exit 1 }
