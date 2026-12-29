function Select-Bucket($runId='') {
    $defaultName=if ($runId) { "bdu-lab5-$runId-$($account.Substring([Math]::Max(0,$account.Length-4)))" } else { "bdu-lab5-$($account.Substring([Math]::Max(0,$account.Length-4)))" }
    while ($true) {
        $raw=(Read-Host "Tên bucket S3 mới hoặc đã có [Enter = $defaultName · 0 quay lại]").Trim().ToLowerInvariant()
        if ($raw -eq '0') { return }
        $name=if ($raw) { $raw } else { $defaultName }
        if ($name -cnotmatch '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$' -or $name -match '\.\.|^\d+\.\d+\.\d+\.\d+$') {
            Write-Warning 'Tên bucket S3 dài 3–63 ký tự, chỉ dùng chữ thường, số, gạch nối hoặc dấu chấm.'
            continue
        }
        try {
            $null=Aws @('s3api','head-bucket','--bucket',$name)
            try { $null=Aws @('s3api','head-bucket','--bucket',$name,'--expected-bucket-owner',$account) }
            catch {
                Write-Warning "Bucket $name đã thuộc tài khoản AWS khác. Hãy chọn tên khác."
                continue
            }
            $loc=(Aws @('s3api','get-bucket-location','--bucket',$name)).LocationConstraint
            $bucketRegion=if ($loc) { $loc } else { 'us-east-1' }
            if ($bucketRegion -ne $region) {
                Write-Warning "Bucket $name đang ở vùng $bucketRegion, khác vùng triển khai $region."
                continue
            }
            return @{name=$name;managed=$false}
        } catch {
            if ($_.Exception.Message -match '404|Not Found|NoSuchBucket') {
                return @{name=$name;managed=$true}
            }
            if ($_.Exception.Message -match '403|Forbidden|AccessDenied') {
                Write-Warning "Bucket $name đã tồn tại ở tài khoản khác hoặc không đủ quyền. Hãy chọn tên khác."
                continue
            }
            throw
        }
    }
}
function Select-Media {
    while ($true) {
        $raw=(Read-Host 'Thư mục hoặc file ảnh muốn đẩy lên S3 [Enter = ảnh mẫu trong nguồn · 0 quay lại]').Trim().Trim('"')
        if ($raw -eq '0') { return $null }
        if (!$raw) { return '' }
        $item=Get-Item -LiteralPath $raw -ErrorAction SilentlyContinue
        if (!$item) {
            Write-Warning 'Không tìm thấy thư mục hoặc file ảnh.'
            continue
        }
        if ($item.PSIsContainer -or $item.Extension -match '^\.(jpg|jpeg|png|webp|gif)$') {
            return $item.FullName
        }
        Write-Warning 'Chỉ hỗ trợ thư mục hoặc file ảnh (.jpg, .jpeg, .png, .webp, .gif).'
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
    $ami=(Aws @('ssm','get-parameter','--name','/aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id')).Parameter.Value
    return @{db=$db;zones=$zones;ami=$ami}
}
function Get-Addresses($compute,$tier,$ecsCompute=$null,[switch]$Private) {
    $public=($tier -eq 'Fe') -and !$Private
    $ips=@()
    if ((Has-Ec2) -and $compute) {
        $ids=@($compute."${tier}Instance")
        if ($state.alb) {
            $groups=(Aws @('autoscaling','describe-auto-scaling-groups','--auto-scaling-group-names',$compute."${tier}Group")).AutoScalingGroups
            $ids=@($groups.Instances | Where-Object LifecycleState -eq 'InService' | Select-Object -ExpandProperty InstanceId)
        }
        if ($ids.Count) {
            $instances=(Aws (@('ec2','describe-instances','--instance-ids')+$ids)).Reservations.Instances
            $ips+=@(if ($public) { $instances.PublicIpAddress } else { $instances.PrivateIpAddress })
        }
    }
    $ecsOut=if (Is-Dual) { $ecsCompute } elseif (Has-Ecs) { $compute } else { $null }
    if ((Has-Ecs) -and $ecsOut -and $ecsOut.Cluster) {
        $tasks=(Aws @('ecs','list-tasks','--cluster',$ecsOut.Cluster,'--service-name',$ecsOut."${tier}Service",'--desired-status','RUNNING')).taskArns
        if ($tasks) {
            $info=(Aws (@('ecs','describe-tasks','--cluster',$ecsOut.Cluster,'--tasks')+@($tasks))).tasks
            $ids=@($info.attachments.details | Where-Object name -eq 'networkInterfaceId' | Select-Object -ExpandProperty value)
            if ($ids.Count) {
                $nics=(Aws (@('ec2','describe-network-interfaces','--network-interface-ids')+$ids)).NetworkInterfaces
                $ips+=@(if ($public) { $nics.Association.PublicIp } else { $nics.PrivateIpAddress })
            }
        }
    }
    return @($ips | Where-Object { $_ })
}
function Get-Website($base,$compute,$variant='') {
    if ($variant -eq 'ecs' -and (Is-Dual)) { return "http://$($base.EcsFeAlb)" }
    if ($state.alb) { return "http://$($base.FeAlb)" }
    $ip=Get-Addresses $compute Fe | Select-Object -First 1
    if (!$ip) { throw 'Frontend chưa có IP.' }
    return "http://${ip}:$($state.plan.frontendPort)"
}
function Test-App($base,$compute,$ecsCompute=$null) {
    Set-Job 'Kiểm tra dịch vụ' 'MySQL'
    Write-Stage 'Kiểm tra kết nối RDS'
    $db=Aws @('rds','describe-db-instances','--db-instance-identifier',(Get-Name $state.config.Db))
    if ($db.DBInstances[0].DBInstanceStatus -ne 'available' -or $db.DBInstances[0].Endpoint.Address -ne $base.Database) {
        throw 'RDS chưa sẵn sàng hoặc endpoint không trùng với lab.'
    }
    $until=(Get-Date).AddMinutes(5)
    $p=$state.plan
    do {
        try {
            $url=Get-Website $base $compute
            $endpoints=if (Is-Dual) {
                @(@{label='EC2';url=$url;tgPrefix=''},@{label='ECS';url=(Get-Website $base $compute 'ecs');tgPrefix='Ecs'})
            } else {
                @(@{label='';url=$url;tgPrefix=''})
            }
            if ($state.alb) {
                foreach ($ep in $endpoints) {
                    foreach ($tier in 'Fe','Be') {
                        $targets=(Aws @('elbv2','describe-target-health','--target-group-arn',$base."$($ep.tgPrefix)${tier}Target")).TargetHealthDescriptions
                        $tag=if ($ep.label) { "$($ep.label) $tier" } else { $tier }
                        if ($targets.TargetHealth.State -notcontains 'healthy') { throw "$tag chưa healthy." }
                    }
                }
            }
            foreach ($ep in $endpoints) {
                $prefix=if ($ep.label) { "$($ep.label) " } else { '' }
                foreach ($path in @('/',$p.health,$p.dbProbe,$p.s3Probe) | Where-Object { $_ } | Select-Object -Unique) {
                    Set-Job 'Kiểm tra dịch vụ' "${prefix}GET $path"
                    Write-Stage "Kiểm tra ${prefix}GET $path"
                    $result=Invoke-WebRequest -UseBasicParsing -Uri "$($ep.url)$path" -TimeoutSec 10 -MaximumRedirection 0
                    if ($result.StatusCode -ne 200 -or !$result.Content) { throw "${prefix}HTTP $path chưa sẵn sàng." }
                    if ($path -ne '/' -and $result.Headers['Content-Type'] -match 'text/html') { throw "${prefix}$path trả trang HTML. Kiểm tra proxy." }
                    if ($result.Headers['Content-Type'] -match 'json') {
                        $json=ConvertFrom-Json -InputObject $result.Content
                        if ($json.status -in 'error','failed','unhealthy' -or $json.success -eq $false) { throw "${prefix}$path báo lỗi." }
                    }
                }
            }
            $null=Aws @('s3api','list-objects-v2','--bucket',$state.bucket,'--prefix',(Get-Prefix),'--max-keys','1','--no-paginate','--expected-bucket-owner',$account)
            Set-Job 'Kiểm tra dịch vụ' 'Xong'
            Write-Stage 'Đã kiểm tra web, API, MySQL và S3'
            return $url
        } catch {
            $reason=$_.Exception.Message
            Write-Stage "Chờ ứng dụng · $reason"
            Wait-Refresh 8 'Chờ ứng dụng khởi động'
        }
    } while ((Get-Date) -lt $until)
    throw "Frontend / Backend · $reason"
}
function Send-Samples {
    $prefix=Get-Prefix
    if ($state.media -and (Test-Path -LiteralPath $state.media)) {
        $item=Get-Item -LiteralPath $state.media
        if ($item.PSIsContainer) {
            $null=Aws @('s3','sync',$item.FullName,"s3://$($state.bucket)/$prefix",'--only-show-errors','--no-follow-symlinks',
                '--exclude','*','--include','*.jpg','--include','*.jpeg','--include','*.png','--include','*.webp','--include','*.gif')
        } else {
            $null=Aws @('s3','cp',$item.FullName,"s3://$($state.bucket)/$prefix$($item.Name)",'--only-show-errors')
        }
        return
    }
    $folder=Get-ChildItem -LiteralPath "$work\raw" -Directory -Recurse | Where-Object Name -eq 'sample-images' | Sort-Object { $_.FullName.Length } | Select-Object -First 1
    $seed=Join-Path $work "$($state.revision)\be\seed"
    foreach ($dir in $folder.FullName,$seed) {
        if (!$dir -or !(Test-Path -LiteralPath $dir -PathType Container)) { continue }
        $null=Aws @('s3','sync',$dir,"s3://$($state.bucket)/$prefix",'--only-show-errors','--no-follow-symlinks',
            '--exclude','*','--include','*.jpg','--include','*.jpeg','--include','*.png','--include','*.webp','--include','*.gif','--no-overwrite')
    }
}
function Set-RunPaths($id) {
    if ($id -cnotmatch '^[a-f0-9]{10}$') { throw 'Mã lab không hợp lệ.' }
    $dir=Join-Path $homeLab $id
    $script:stateFile=Join-Path $dir 'state.json'
    $script:work=Join-Path $dir 'work'
}
function Test-NameConflict($config,$mode) {
    # Use lesson names when available. A second lab must never reuse the first lab's resources.
    try {
        if ($config.Db -in (Aws @('rds','describe-db-instances','--query','DBInstances[].DBInstanceIdentifier'))) { return $true }
        if ("$($config.Db)-subgr" -in (Aws @('rds','describe-db-subnet-groups','--query','DBSubnetGroups[].DBSubnetGroupName'))) { return $true }
        if ($mode -in 1,2,5) {
            $launch=Aws @('ec2','describe-launch-templates','--query','LaunchTemplates[].LaunchTemplateName')
            $roles=Aws @('iam','list-roles','--query','Roles[].RoleName')
        }
        if ($mode -in 2,4,5) {
            $balancers=Aws @('elbv2','describe-load-balancers','--query','LoadBalancers[].LoadBalancerName')
            $targets=Aws @('elbv2','describe-target-groups','--query','TargetGroups[].TargetGroupName')
        }
        if ($mode -in 2,5) {
            $groups=Aws @('autoscaling','describe-auto-scaling-groups','--query','AutoScalingGroups[].AutoScalingGroupName')
        }
        foreach ($tier in 'fe','be') {
            if ($mode -in 1,2,5 -and ("bdu-$tier-role" -in $roles -or "$($config.Launch)-$tier" -in $launch)) { return $true }
            if ($mode -in 2,4,5 -and ("$($config.Alb)-$tier" -in $balancers -or "$($config.Target)-$tier" -in $targets)) { return $true }
            if ($mode -eq 5 -and ("$($config.EcsAlb)-$tier" -in $balancers -or "$($config.EcsTarget)-$tier" -in $targets)) { return $true }
            if ($mode -in 2,5 -and "$($config.Asg)-$tier" -in $groups) { return $true }
        }
        return $false
    } catch {
        if ($_.Exception.Message -match 'AccessDenied|UnauthorizedOperation') { return $true }
        throw
    }
}
function Start-Lab($mode) {
    $id=[guid]::NewGuid().ToString('N').Substring(0,10)
    $page='config'
    $source=''
    $preset=$null
    $bucket=''
    $managedBucket=$false
    $media=''
    while ($page -ne 'review') {
        switch ($page) {
            'config' {
                Set-View 3 $models[$mode]
                $choice=Read-Choice 'Cách triển khai' ([ordered]@{'1'='1. Chạy tự động';'2'='2. Cấu hình lại'})
                if (!$choice) { return }
                $config=if ($choice -eq '2') { Edit-Settings $mode } else { Get-Defaults $mode }
                if (!$config) { continue }
                Write-Stage 'Đối chiếu mạng hiện có'
                $networks=@(Get-Networks)
                while (Test-Overlap $config.Cidr $networks) {
                    [void](Read-Host "Mạng $($config.Cidr) trùng VPC hiện có. Enter để chọn dải khác")
                    $config=Edit-Settings $mode
                    if (!$config) { break }
                }
                if ($config) { $page='bucket' }
            }
            'bucket' {
                Show-Panel 3 'Bucket S3 và ảnh mẫu' @("Region  /  $regionLabel",'Bucket mới sẽ được tạo tự động cùng hạ tầng lab và xóa sạch khi dọn.','1) Nhập tên bucket S3    2) Chọn thư mục hoặc file ảnh muốn đẩy lên S3.')
                $picked=Select-Bucket $id
                if (!$picked) { $page='config'; continue }
                $bucket=if ($picked -is [string]) { $picked } else { $picked.name }
                $managedBucket=if ($picked -is [string]) { $false } else { [bool]$picked.managed }
                $pickedMedia=Select-Media
                if ($null -eq $pickedMedia) { continue }
                $media=$pickedMedia
                $page='source'
            }
            'source' {
                Set-View 4 'Chọn mã nguồn'
                $srcChoices=[ordered]@{}
                foreach ($pr in $script:sourcePresets) {
                    $srcChoices[$pr.id]=('{0,-5} · FE {1} / BE {2} · {3}' -f $pr.id,$pr.fePort,$pr.bePort,$pr.theme)
                }
                $srcChoices['local']='Chọn thư mục / file ZIP có sẵn trên máy'
                $pickedSrc=Read-Choice "Chọn mã nguồn chạy tự động (S3: $bucket)" $srcChoices
                if (!$pickedSrc) { $page='bucket'; continue }
                if ($pickedSrc -eq 'local') {
                    $preset=$null
                    $bucketNote=if ($managedBucket) { "$bucket (tạo mới)" } else { "$bucket (dùng sẵn)" }
                    Show-Panel 4 'Mã nguồn ứng dụng' @("S3  /  $bucketNote",'Thư mục hoặc ZIP có frontend và backend. Bản gốc sẽ được giữ nguyên.','Nhập 0 để quay lại danh sách src.')
                    if ($source) { Write-Host "   Enter để giữ $source" }
                    $path=(Read-Host 'Kéo thả thư mục hoặc ZIP của bạn vào đây').Trim().Trim('"')
                    if ($path -eq '0' -or (!$path -and !$source)) { continue }
                    if ($path) {
                        $item=Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
                        if (!$item -or (!$item.PSIsContainer -and $item.Extension -ne '.zip')) {
                            [void](Read-Host 'Cần thư mục hoặc file ZIP có thật. Enter để chọn lại')
                            continue
                        }
                        $source=$item.FullName
                    }
                    $page='ai'
                } else {
                    $preset=Get-SourcePreset $pickedSrc
                    $source=''
                    $ai='3'
                    $page='review'
                }
            }
            'ai' {
                Set-View 4 'Phân tích ứng dụng'
                $ai=Read-Choice "AI sẽ nhận cấu hình, đoạn mã và log đã lọc.`nChỉ dùng mã tin cậy. Không cung cấp thông tin bí mật." ([ordered]@{
                    '1'='1. AI của BDU Tự Học';'2'='2. API key DeepSeek cá nhân';'3'='3. Không sử dụng AI'
                })
                $page=if ($ai) { 'review' } else { 'source' }
            }
        }
    }
    Show-Panel 5 'Kiểm tra điều kiện triển khai' @("AWS $account  /  $regionLabel",'Đang kiểm tra vùng sẵn sàng, RDS và AMI…')
    $placement=Get-Placement
    if (!$managedBucket) {
        $prefixCheck=Aws @('s3api','list-object-versions','--bucket',$bucket,'--prefix',"bdu-lab/$id/images/",'--expected-bucket-owner',$account,'--max-keys','1','--no-paginate')
        if ($prefixCheck.Versions -or $prefixCheck.DeleteMarkers) { throw 'Prefix của lượt lab đã có dữ liệu. Hãy tạo lượt khác.' }
    }
    Write-Stage 'Kiểm tra tên tài nguyên Bài 3'
    $suffix=Test-NameConflict $config $mode
    $s3Summary=if ($managedBucket) { "$bucket (tạo mới)" } else { $bucket }
    $mediaSummary=if ($media) { $media } else { 'Ảnh mẫu trong mã nguồn (nếu có)' }
    $sourceSummary=if ($preset) { "$($preset.id) · FE $($preset.fePort) / BE $($preset.bePort) · $($preset.theme) (tự tải)" } else { $source }
    $reviewLines=@($models[$mode],"AWS  /  $account  ·  $regionLabel","Mạng  /  $($config.Vpc)  ·  $($config.Cidr)","S3  /  $s3Summary","Ảnh  /  $mediaSummary","Nguồn  /  $sourceSummary","Lab  /  $id")
    if ($mode -eq 5) { $reviewLines+='Song song  /  EC2 (2 ALB + ASG) & ECS Fargate (2 ALB + Auto Scaling) dùng chung VPC, RDS, S3, ECR' }
    Show-Panel 5 'Xác nhận triển khai' $reviewLines
    if ($suffix) { Write-Warning "Tên đã dùng hoặc không đủ quyền kiểm tra. Thêm hậu tố -$id cho tên cần duy nhất." }
    Write-Warning 'Website HTTP công khai. RDS, NAT, IPv4, CodeBuild, ECR, máy chủ và ALB có thể phát sinh phí cho tới khi dọn.'
    if ((Read-Host 'Nhập YES để triển khai') -cne 'YES') { return }
    Set-RunPaths $id
    [void][IO.Directory]::CreateDirectory($work)
    $script:state=[pscustomobject]@{
        account=$account;region=$region;runId=$id;config=$config;source=$source;preset=$preset;bucket=$bucket;managedBucket=$managedBucket;media=$media;ai=$ai
        parallel=$true;suffix=$suffix
        mode=$mode;alb=($mode -in 2,4,5);ec2=($mode -in 1,2,5);ecs=($mode -in 3,4,5);phase='prepare';plan=$null;ami=$placement.ami
        dbClass=$placement.db;zones=$placement.zones;revision='r0';retries=0;feBuild='';beBuild='';built=$false
        feKeyName='';beKeyName='';feKeyFile='';beKeyFile='';feAmiId='';beAmiId='';feTemplateIp='';beTemplateIp=''
        stacks=[pscustomobject]@{registry='';build='';base='';database='';edge='';template='';compute='';ecs='';link=''};url='';ecsUrl='';elapsed='';started=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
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
    Set-View 0 'Quản lý lab'
    $id=Read-Choice "Chọn lượt lab · $account · $region" $choices
    if (!$id) { return }
    Set-RunPaths $id
    $script:state=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($stateFile))
    if ($state.runId -cne $id -or $state.account -ne $account -or $state.region -ne $region) { throw 'Sai thông tin lượt lab.' }
    return $true
}
function Get-Ec2FailureLogs($compute) {
    $out=''
    try {
        foreach ($tier in 'Be','Fe') {
            $id=$compute."${tier}Instance"
            if ($state.alb -and $compute."${tier}Group") {
                $groups=(Aws @('autoscaling','describe-auto-scaling-groups','--auto-scaling-group-names',$compute."${tier}Group")).AutoScalingGroups
                $id=$groups.Instances | Where-Object LifecycleState -eq 'InService' | Select-Object -ExpandProperty InstanceId -First 1
            }
            if (!$id) { continue }
            $online=(Aws @('ssm','describe-instance-information','--filters',"Key=InstanceIds,Values=$id")).InstanceInformationList
            if ($online.PingStatus -notcontains 'Online') { continue }
            $cmd=Send-Aws ssm send-command @{InstanceIds=@($id);DocumentName='AWS-RunShellScript';Parameters=@{commands=@('docker ps -a --format "{{.Names}} {{.Status}} {{.Ports}}" 2>&1 || true','docker logs --tail 25 app 2>&1 || true')}}
            for ($i=0;$i -lt 6;$i++) {
                Start-Sleep -Seconds 2
                $res=Aws @('ssm','get-command-invocation','--instance-id',$id,'--command-id',$cmd.Command.CommandId) 'InvocationDoesNotExist'
                if ($res.Status -in 'Success','Failed','TimedOut') {
                    if ($res.StandardOutputContent) { $out+="`n[$tier $id]`n$($res.StandardOutputContent)" }
                    break
                }
            }
        }
    } catch {}
    if ($out) { return Hide-Secrets $out }
    return ''
}
function Initialize-KeyPairs {
    if (!(Has-Ec2)) { return }
    $dir=if ($env:BDU_BATCH_FILE -and (Test-Path -LiteralPath $env:BDU_BATCH_FILE)) { Split-Path -Parent $env:BDU_BATCH_FILE } else { Split-Path -Parent $stateFile }
    foreach ($tier in 'Fe','Be') {
        $lower=$tier.ToLowerInvariant()
        if ($state."${lower}KeyName") { continue }
        $baseName=if ($state.config."${tier}Key") { $state.config."${tier}Key" } else { "bdu-$lower-key" }
        $keyName=Get-Name $baseName
        $pem=Join-Path $dir "$keyName.pem"
        Write-Stage "Tạo Key Pair $keyName -> $pem"
        $resp=Aws @('ec2','create-key-pair','--key-name',$keyName,'--key-type','rsa','--key-format','pem')
        [IO.File]::WriteAllText($pem,$resp.KeyMaterial.Replace("`r",''),$utf8)
        try {
            $null=Invoke-Native icacls.exe @($pem,'/inheritance:r')
            $null=Invoke-Native icacls.exe @($pem,'/grant:r',"$($env:USERNAME):(R)")
        } catch {}
        $state | Add-Member -Force -NotePropertyName "${lower}KeyName" -NotePropertyValue $keyName
        $state | Add-Member -Force -NotePropertyName "${lower}KeyFile" -NotePropertyValue $pem
        Save-State
    }
}
function Wait-TemplateReady($tpl) {
    Set-Job 'EC2 mẫu (FE/BE)' 'Khởi chạy container'
    $deadline=(Get-Date).AddMinutes(8)
    $ready=@{Fe=$false;Be=$false}
    do {
        foreach ($tier in 'Fe','Be') {
            if ($ready[$tier]) { continue }
            $id=$tpl."${tier}Template"
            $online=(Aws @('ssm','describe-instance-information','--filters',"Key=InstanceIds,Values=$id")).InstanceInformationList
            if ($online.PingStatus -notcontains 'Online') { continue }
            $port=if ($tier -eq 'Fe') { $state.plan.frontendPort } else { $state.plan.port }
            $path=if ($tier -eq 'Fe') { '/' } else { $state.plan.health }
            $check="docker inspect -f '{{.State.Running}}' app 2>/dev/null | grep -qx true && curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:${port}${path} && sync && echo READY"
            $cmd=Send-Aws ssm send-command @{InstanceIds=@($id);DocumentName='AWS-RunShellScript';Parameters=@{commands=@($check)}}
            for ($i=0;$i -lt 5;$i++) {
                Start-Sleep -Seconds 2
                $res=Aws @('ssm','get-command-invocation','--instance-id',$id,'--command-id',$cmd.Command.CommandId) 'InvocationDoesNotExist'
                if ($res.Status -in 'Success','Failed','TimedOut') {
                    if ($res.Status -eq 'Success' -and $res.StandardOutputContent -match 'READY') {
                        $ready[$tier]=$true
                        Write-Stage "EC2 mẫu $tier ($id) đã chạy ứng dụng sẵn sàng"
                    }
                    break
                }
            }
        }
        if ($ready.Fe -and $ready.Be) { Set-Job 'EC2 mẫu (FE/BE)' 'Xong'; return }
        Write-Stage "Chờ container trên EC2 mẫu (FE:$($ready.Fe) · BE:$($ready.Be))"
        Wait-Refresh 8 'Chờ EC2 mẫu khởi động Docker'
    } while ((Get-Date) -lt $deadline)
    throw "Frontend / Backend · EC2 mẫu chưa chạy được container."
}
function New-LabAmis($tpl) {
    Set-Job 'Đóng gói AMI' 'Đang tạo'
    foreach ($tier in 'Fe','Be') {
        $lower=$tier.ToLowerInvariant()
        if ($state."${lower}AmiId") { continue }
        $baseName=if ($state.config."${tier}Ami") { $state.config."${tier}Ami" } else { "bdu-ami-$lower" }
        $amiName=if ($state.retries -gt 0) { "$(Get-Name $baseName)-$($state.revision)" } else { Get-Name $baseName }
        $id=$tpl."${tier}Template"
        Write-Stage "Tạo AMI $amiName từ $id"
        $tagSpec="ResourceType=image,Tags=[{Key=Name,Value=$amiName},{Key=Project,Value=$project},{Key=Deployment,Value=$($state.runId)}]"
        $resp=Aws @('ec2','create-image','--instance-id',$id,'--name',$amiName,'--no-reboot','--tag-specifications',$tagSpec)
        $state | Add-Member -Force -NotePropertyName "${lower}AmiId" -NotePropertyValue $resp.ImageId
        Save-State
    }
    $deadline=(Get-Date).AddMinutes(15)
    do {
        $imgs=(Aws @('ec2','describe-images','--image-ids',$state.feAmiId,$state.beAmiId)).Images
        $states=@($imgs | ForEach-Object { "$($_.Name):$($_.State)" })
        Write-Stage "AMI · $($states -join ' / ')"
        if (@($imgs | Where-Object State -eq 'failed').Count) { throw 'Tạo AMI thất bại.' }
        if (@($imgs | Where-Object State -eq 'available').Count -eq 2) {
            Set-Job 'Đóng gói AMI' 'Xong'
            Write-Stage "Đã tạo xong 2 AMI · $($state.feAmiId) / $($state.beAmiId)"
            return
        }
        Wait-Refresh 10 'Chờ AWS đóng gói AMI'
    } while ((Get-Date) -lt $deadline)
    throw 'Chờ tạo AMI quá lâu.'
}
function Invoke-Deployment {
    Start-Board 'Triển khai trên AWS'
    Set-Job 'Mã nguồn' 'Đang phân tích'
    if ($state.parallel) {
        $jobKeys=@('base','registry','build','database','edge','compute')
        if (Is-Dual) { $jobKeys+='ecs' }
        foreach ($key in $jobKeys) { Set-StackJob $key 'Chờ' }
    }
    Write-Stage "Chuẩn bị lượt lab $($state.runId)"
    if (!$state.plan) {
        Clear-Work
        [void][IO.Directory]::CreateDirectory($work)
        Prepare-Source
    }
    Set-Job 'Mã nguồn' 'Xong'
    $state.phase='deploy'
    Save-State
    # Never replace an existing combined stack when resuming a previous launcher.
    if (!$state.parallel -and !(Get-Stack base)) {
        $state | Add-Member -NotePropertyMembers @{parallel=$true;suffix=$true}
        $state.stacks | Add-Member -NotePropertyMembers @{database='';edge='';template=''}
        $defaults=Get-Defaults $state.mode
        foreach ($key in $defaults.Keys) {
            if (!$state.config.$key) { $state.config | Add-Member -NotePropertyName $key -NotePropertyValue $defaults[$key] }
        }
        Save-State
    }
    if ($state.parallel) { Start-Stack base (New-Base) }
    Start-Stack registry (New-Registry)
    $repos=Wait-Stack registry
    $base=$null
    $tpl=$null
    $compute=$null
    $ecsCompute=$null
    while ($true) {
        if (!$state.built) { Start-Stack build (New-Build $repos) }
        try {
            if (!$base) {
                $base=Wait-Stack base
                if ($state.parallel) {
                    Start-Stack database (New-Database $base)
                    Start-Stack edge (New-Edge $base)
                    if (Is-Dual) { Write-Stage 'RDS chạy song song với NAT, 2 cặp ALB và Target Group (EC2 & ECS)' }
                    elseif ($state.alb) { Write-Stage 'RDS chạy song song với NAT, Target Group và ALB' }
                    else { Write-Stage 'RDS chạy song song với NAT' }
                }
            }
            if (!$state.built) {
                $build=Wait-Stack build
                Start-Builds $build $repos
                Send-Samples
            }
            if ($state.parallel -and !$base.Nat) { $base+=(Wait-Stack edge) }
            if (Has-Ec2) {
                Write-Stage 'Khởi tạo EC2 · máy backend tự nhận endpoint khi RDS sẵn sàng'
                Start-Stack compute (New-Compute $base $repos)
            }
            if (!$state.built) {
                Wait-Builds $build
                $state.built=$true
                Save-State
            }
            if ((Has-Ec2) -and !(Is-Dual)) { $compute=Wait-Stack compute }
            if ($state.parallel) { $base.Database=(Wait-Stack database).Database }
            if (Is-Dual) {
                Write-Stage 'Khởi tạo ECS Fargate song song với EC2'
                Start-Stack ecs (New-EcsCompute $base $repos)
                $compute=Wait-Stack compute
                $ecsCompute=Wait-Stack ecs
            } elseif (Has-Ecs) {
                Start-Stack compute (New-Compute $base $repos)
                $compute=Wait-Stack compute
            }
            $state.url=Test-App $base $compute $ecsCompute
            if (Is-Dual) { $state | Add-Member -Force -NotePropertyName ecsUrl -NotePropertyValue (Get-Website $base $compute 'ecs') }
            break
        } catch {
            $failure=$_.Exception.Message
            if ($state.retries -ge 2 -or $failure -notmatch '^(Build (fe|be):|Frontend / Backend|(compute|ecs) · ROLLBACK_COMPLETE.*Service)') { throw }
            $state.retries++
            Write-Stage "Phân tích lỗi và thử lại $($state.retries)/2"
            Write-Warning (Hide-Secrets $failure)
            $ecsOut=if (Is-Dual) { $ecsCompute } elseif (Has-Ecs) { $compute } else { $null }
            if ((Has-Ecs) -and $ecsOut -and $ecsOut.Logs) {
                $logs=Aws @('logs','filter-log-events','--log-group-name',$ecsOut.Logs,'--limit','20','--no-paginate')
                $failure+="`n"+($logs.events.message -join "`n")
            }
            if ((Has-Ec2) -and $compute) {
                $failure+=Get-Ec2FailureLogs $compute
            }
            if (Is-Dual) { Remove-Stack ecs }
            Remove-Stack compute
            if ((Has-Ec2) -and $state.alb) {
                Remove-LabAmis
                Remove-Stack template
            }
            $state.built=$false
            $state.feBuild='';$state.beBuild=''
            $state.revision="r$($state.retries)"
            $original=$state.plan
            $state.plan=$null
            Save-State
            Prepare-Source $failure.Substring(0,[Math]::Min(6000,$failure.Length))
            if ($original.port -ne $state.plan.port -or $original.frontendPort -ne $state.plan.frontendPort -or $original.health -ne $state.plan.health) {
                Update-AppPorts
                $base=$null
            }
        }
    }
    Remove-Build
    Clear-Work
    Stop-Board
    $state.phase='complete'
    $state.elapsed=[timespan]::FromSeconds([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()-$state.started).ToString('hh\:mm\:ss')
    Save-State
}
function Show-Lab {
    if ($state.phase -eq 'cleanup') { Remove-Lab; return }
    if ($state.phase -ne 'complete') { Invoke-Deployment }
    $base=Wait-Stack base
    if ($state.parallel) {
        $base+=(Wait-Stack edge)
        $base.Database=(Wait-Stack database).Database
    }
    $compute=Wait-Stack compute
    $ecsCompute=if (Is-Dual) { Wait-Stack ecs } else { $null }
    while ($true) {
        Stop-Board
        Set-View 7 'Triển khai thành công'
        try {
            $state.url=Get-Website $base $compute
            if (Is-Dual) { $state | Add-Member -Force -NotePropertyName ecsUrl -NotePropertyValue (Get-Website $base $compute 'ecs') }
        }
        catch { $state.url=''; Write-Warning 'Chưa lấy được địa chỉ frontend. Thử kiểm tra lại hệ thống.' }
        Save-State
        if (Is-Dual) {
            $title="✓ Đã triển khai song song · $($state.runId) · $regionLabel · $($state.elapsed)`n  EC2  $($state.url)`n  ECS  $($state.ecsUrl)`n  DB $($state.plan.dbProbe) · S3 $($state.bucket)`n  SSM Session Manager: Đã bật sẵn trên mọi EC2 (chạy docker ps trực tiếp)"
            $choice=Read-Choice $title ([ordered]@{
                '1'='1. Mở cả hai website (EC2 & ECS)';'2'='2. Mở website EC2';'3'='3. Mở website ECS'
                '4'='4. Thêm VPC Peering (Câu 2: Cà Mau & Đông Nam)';'5'='5. Thêm Transit Gateway (Câu 2: Cà Mau & Đông Nam)'
                '6'='6. Kiểm tra hệ thống';'7'='7. Dọn dẹp toàn bộ tài nguyên';'0'='0. Thoát và giữ tài nguyên'
            })
            switch ($choice) {
                '1' { Start-Process (Get-Website $base $compute 'ec2'); Start-Process (Get-Website $base $compute 'ecs'); continue }
                '2' { Start-Process (Get-Website $base $compute 'ec2'); continue }
                '3' { Start-Process (Get-Website $base $compute 'ecs'); continue }
                '4' { Connect-Lab peer $base $compute $ecsCompute }
                '5' { Connect-Lab transit $base $compute $ecsCompute }
                '6' {
                    Start-Board 'Kiểm tra hệ thống'
                    $url=Test-App $base $compute $ecsCompute
                    Write-Stage "Kiểm tra thành công · EC2 $url · ECS $(Get-Website $base $compute 'ecs')"
                    $link=Get-Outputs (Get-Stack link)
                    if ($link.BranchMode -eq 'c2') { Test-BranchLink $link $compute $ecsCompute }
                    elseif ($link.ProbeCount) { Test-Topology $link $compute }
                    elseif ($link.Probe) { Test-Link $link $compute }
                }
                '7' { Remove-Lab; return }
                default { return }
            }
        } else {
            $title="✓ Đã triển khai · $($state.runId) · $regionLabel · $($state.elapsed)`n  $($state.url)`n  DB $($state.plan.dbProbe) · S3 $($state.bucket)"
            if (!$state.ecs) { $title+="`n  SSM Session Manager: Đã bật sẵn trên mọi EC2 (chạy docker ps trực tiếp)" }
            $choice=Read-Choice $title ([ordered]@{
                '1'='1. Mở website';'2'='2. Thêm VPC Peering (Câu 2: Cà Mau & Đông Nam)';'3'='3. Thêm Transit Gateway (Câu 2: Cà Mau & Đông Nam)'
                '4'='4. Kiểm tra hệ thống';'5'='5. Dọn dẹp toàn bộ tài nguyên';'0'='0. Thoát và giữ tài nguyên'
            })
            switch ($choice) {
                '1' { Start-Process (Get-Website $base $compute); continue }
                '2' { Connect-Lab peer $base $compute $ecsCompute }
                '3' { Connect-Lab transit $base $compute $ecsCompute }
                '4' {
                    Start-Board 'Kiểm tra hệ thống'
                    $url=Test-App $base $compute
                    Write-Stage "Kiểm tra thành công · $url"
                    $link=Get-Outputs (Get-Stack link)
                    if ($link.BranchMode -eq 'c2') { Test-BranchLink $link $compute $ecsCompute }
                    elseif ($link.ProbeCount) { Test-Topology $link $compute }
                    elseif ($link.Probe) { Test-Link $link $compute }
                }
                '5' { Remove-Lab; return }
                default { return }
            }
        }
        [void](Read-Host 'Enter để quay lại')
    }
}
function Invoke-LabMain {
    try {
        Show-Panel 0 'Khởi động' @('Kiểm tra kết nối và AWS CLI…')
        [void][IO.Directory]::CreateDirectory($homeLab)
        Initialize-Cli
        if (!(Select-Account)) { return }
        $selection=0
        while ($true) {
            Set-View 2 'Chọn mô hình'
            $choice=Read-Choice "AWS $account · $regionLabel" ([ordered]@{
                '1'='1. EC2                 Không ALB';'2'='2. EC2                 Có ALB'
                '3'='3. ECR + ECS           Không ALB';'4'='4. ECR + ECS           Có ALB'
                '5'='5. EC2 + ECS           Có ALB'
                '6'='6. Quản lý hoặc tiếp tục lab';'7'='7. Dọn dẹp tài nguyên';'8'='8. Đổi tài khoản hoặc Region';'0'='0. Thoát'
            }) $selection
            if (!$choice -or $choice -eq '0') { break }
            $selection=[int]$choice-1
            try {
                $script:state=$null
                if ($choice -eq '8') { if (!(Select-Account)) { break }; continue }
                if ($choice -in '6','7') {
                    if (Select-Lab) { if ($choice -eq '7') { Remove-Lab } else { Show-Lab } }
                } elseif (Start-Lab ([int]$choice)) { Show-Lab }
                else { continue }
                if (!$state -or $state.phase -eq 'complete') { continue }
            } catch {
                Stop-Board
                Write-Warning (Hide-Secrets $_.Exception.Message)
                Write-Host 'Chọn 6 để tiếp tục hoặc 7 để dọn. Nếu AWS hết phiên, chọn 8 và đăng nhập lại.'
            } finally { Stop-Board; $script:personal=$null; $script:access=$null }
            [void](Read-Host 'Enter để quay lại menu chính')
        }
    } catch { Write-Warning $_.Exception.Message; exit 1 }
}
