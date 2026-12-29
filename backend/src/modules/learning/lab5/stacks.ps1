function Stack-Name($part) { "bdu-lab5-$($state.runId)-$part" }
function Get-Stack($part) {
    $name=Stack-Name $part
    $stack=(Aws @('cloudformation','describe-stacks','--stack-name',$name) 'ValidationError.*does not exist').Stacks | Select-Object -First 1
    if ($stack) {
        $tags=@{}
        foreach ($tag in $stack.Tags) { $tags[$tag.Key]=$tag.Value }
        if (($state.stacks.$part -and $state.stacks.$part -ne $stack.StackId) -or
            $tags.Deployment -ne $state.runId -or $tags.Project -ne $project -or $stack.StackName -ne $name -or
            $stack.StackId -notlike "arn:aws:cloudformation:${region}:${account}:stack/$name/*") { throw "Không đúng chủ sở hữu stack $name." }
        return $stack
    }
}
function Get-Outputs($stack) {
    $values=@{}
    foreach ($v in $stack.Outputs) { $values[$v.OutputKey]=$v.OutputValue }
    return $values
}
function Start-Stack($part,$template) {
    $current=Get-Stack $part
    if ($current) {
        if (!$state.stacks.$part) {
            if ($state.stacks.PSObject.Properties[$part]) { $state.stacks.$part=$current.StackId }
            else { $state.stacks | Add-Member -Force -NotePropertyName $part -NotePropertyValue $current.StackId }
            Save-State
        }
        return
    }
    if ($state.stacks.PSObject.Properties[$part]) { $state.stacks.$part='' }
    else { $state.stacks | Add-Member -Force -NotePropertyName $part -NotePropertyValue '' }
    Save-State
    $name=Stack-Name $part
    Set-StackJob $part 'CREATE_IN_PROGRESS'
    Write-Stage "Tạo $name"
    $capability=if ($part -in 'compute','template' -and $state.parallel -and (Has-Ec2)) { 'CAPABILITY_NAMED_IAM' } else { 'CAPABILITY_IAM' }
    $result=Send-Aws cloudformation create-stack @{
        StackName=$name;TemplateBody=(ConvertTo-Json $template -Depth 60 -Compress)
        Tags=(Tags $name);Capabilities=@($capability);OnFailure='ROLLBACK'
    }
    $state.stacks.$part=$result.StackId
    Save-State
}
function Update-AppPorts {
    # Patch only ports on existing resources. Older labs have ALBs and RDS inside base.
    $parts=@('base')
    if ($state.parallel -and $state.alb) { $parts+='edge' }
    foreach ($part in $parts) {
        $null=Wait-Stack $part
        $template=(Aws @('cloudformation','get-template','--stack-name',$state.stacks.$part)).TemplateBody
        if ($template -is [string]) { $template=ConvertFrom-Json -InputObject $template }
        $changed=$false
        foreach ($tier in 'Fe','Be') {
            $port=if ($tier -eq 'Fe') { $state.plan.frontendPort } else { $state.plan.port }
            $sg=$template.Resources."${tier}Sg"
            if ($sg -and $sg.Properties.SecurityGroupIngress[0].FromPort -ne $port) {
                $sg.Properties.SecurityGroupIngress[0].FromPort=$port
                $sg.Properties.SecurityGroupIngress[0].ToPort=$port
                $changed=$true
            }
            foreach ($pre in '','Ecs') {
                $tg=$template.Resources."${pre}${tier}Target"
                if (!$tg) { continue }
                if ($tg.Properties.Port -ne $port) {
                    # A named target group cannot be replaced with the same physical name.
                    if ($tg.Properties.Name) {
                        $tgBase=if ($pre) { 'bdu-etg' } else { 'bdu-tg' }
                        $tg.Properties.Name="$tgBase-$tier-$($state.runId)-$($state.revision)".ToLowerInvariant()
                    }
                    $tg.Properties.Port=$port
                    $changed=$true
                }
                if ($tier -eq 'Be' -and $tg.Properties.HealthCheckPath -ne $state.plan.health) {
                    $tg.Properties.HealthCheckPath=$state.plan.health
                    $changed=$true
                }
            }
        }
        if ($changed) {
            $null=Send-Aws cloudformation update-stack @{
                StackName=$state.stacks.$part;TemplateBody=(ConvertTo-Json $template -Depth 60 -Compress)
            }
        }
    }
}
function Wait-Stack($part,[switch]$Deleting) {
    $deadline=(Get-Date).AddMinutes(40)
    $last=''
    $eventId=''
    do {
        $stack=Get-Stack $part
        if (!$stack -and $Deleting) {
            Set-StackJob $part 'DELETE_COMPLETE'
            Write-Stage "Đã xóa $part"
            return
        }
        if (!$stack) { throw "Chưa tìm thấy stack $part." }
        $status=$stack.StackStatus
        Set-StackJob $part $status
        if ($status -ne $last) { Write-Stage "$part · $status"; $last=$status }
        if (!$Deleting -and $status -in 'CREATE_COMPLETE','UPDATE_COMPLETE') {
            $state.stacks.$part=$stack.StackId
            Save-State
            return Get-Outputs $stack
        }
        if ($status -notmatch 'IN_PROGRESS$') {
            $events=(Aws @('cloudformation','describe-stack-events','--stack-name',$stack.StackId,'--no-paginate')).StackEvents
            $why=$events | Where-Object { $_.ResourceStatus -like '*FAILED' -and $_.ResourceStatusReason -notlike '*cancel*' } | Select-Object -First 1
            throw "$part · $status · $($why.LogicalResourceId) · $($why.ResourceStatusReason)"
        }
        if ($interactive -and $board) {
            try {
                $events=(Aws @('cloudformation','describe-stack-events','--stack-name',$stack.StackId,'--no-paginate')).StackEvents
                $event=$events | Where-Object ResourceType -ne 'AWS::CloudFormation::Stack' | Select-Object -First 1
                if ($event.EventId -and $event.EventId -ne $eventId) {
                    $eventId=$event.EventId
                    Write-Stage "$($event.LogicalResourceId) · $($event.ResourceStatus)"
                } else { Show-Board }
            } catch { Show-Board }
        }
        Wait-Refresh 8 "Chờ $($stackLabels[$part])"
    } while ((Get-Date) -lt $deadline)
    throw "$part đang chờ AWS quá lâu, có thể mở lại để kiểm tra."
}
function Remove-Stack($part) {
    $stack=Get-Stack $part
    if (!$stack) { return }
    if ($stack.StackStatus -ne 'DELETE_IN_PROGRESS') {
        Write-Stage "Đang xóa $($stack.StackName)"
        $null=Aws @('cloudformation','delete-stack','--stack-name',$stack.StackId)
    }
    Wait-Stack $part -Deleting
}
function Remove-Build {
    $stack=Get-Stack build
    if (!$stack) { return }
    if ($stack.StackStatus -ne 'DELETE_IN_PROGRESS') {
        $stage=(Get-Outputs $stack).Stage
        if ($stage) {
            foreach ($id in $state.feBuild,$state.beBuild) {
                if (!$id) { continue }
                $job=(Aws @('codebuild','batch-get-builds','--ids',$id)).builds | Select-Object -First 1
                if ($job.buildStatus -eq 'IN_PROGRESS' -and $job.projectName -eq (Get-Outputs $stack).Project) {
                    $null=Aws @('codebuild','stop-build','--id',$id)
                }
            }
            $null=Aws @('s3api','delete-object','--bucket',$stage,'--expected-bucket-owner',$account,'--key','source.zip') 'NoSuchBucket'
        }
    }
    Remove-Stack build
}
function Clear-LabImages([switch]$AllInManaged) {
    $prefix=if ($AllInManaged -and $state.managedBucket) { '' } else { Get-Prefix }
    if ($state.runId -cnotmatch '^[a-f0-9]{10}$' -or !$state.bucket) { throw 'Thông tin lượt lab không hợp lệ.' }
    $common=@('--bucket',$state.bucket,'--expected-bucket-owner',$account,'--no-paginate')
    if ($prefix) { $common+=@('--prefix',$prefix) }
    do {
        $page=Aws (@('s3api','list-object-versions')+$common) 'NoSuchBucket'
        $objects=@(foreach ($entry in @($page.Versions)+@($page.DeleteMarkers)) {
            if (!$entry) { continue }
            if ($prefix -and !$entry.Key.StartsWith($prefix,[StringComparison]::Ordinal)) { throw 'Ngoài phạm vi lab.' }
            $obj=@{Key=$entry.Key}
            if ($entry.VersionId) { $obj.VersionId=$entry.VersionId }
            $obj
        })
        if ($objects.Count) {
            $resp=Send-Aws s3api delete-objects @{Bucket=$state.bucket;ExpectedBucketOwner=$account;Delete=@{Objects=$objects;Quiet=$true}}
            if ($resp.Errors) { throw "S3 chưa xóa được $($resp.Errors.Count) phiên bản. Kiểm tra quyền hoặc Object Lock." }
        }
    } while ($objects.Count)
    $left=Aws (@('s3api','list-objects-v2')+$common) 'NoSuchBucket'
    if ($left.Contents) { throw 'Còn dữ liệu ảnh của lab.' }
}
function Clear-Work {
    $expected=[IO.Path]::GetFullPath((Join-Path $homeLab "$($state.runId)\work"))
    if ($state.runId -cnotmatch '^[a-f0-9]{10}$' -or $expected -ne [IO.Path]::GetFullPath($work)) { throw 'Thư mục ngoài phạm vi lab.' }
    if (Test-Path -LiteralPath $work) {
        foreach ($item in (Get-Item -LiteralPath $work),(Get-Item -LiteralPath (Split-Path -Parent $work))) {
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Không dọn liên kết thư mục.' }
        }
        Remove-Item -LiteralPath $work -Recurse -Force
    }
}
function Remove-LabAmis {
    foreach ($field in 'feAmiId','beAmiId') {
        $amiId=$state.$field
        if (!$amiId) { continue }
        $imgs=(Aws @('ec2','describe-images','--image-ids',$amiId) 'InvalidAMIID').Images
        $snaps=@()
        if ($imgs) {
            $snaps=@($imgs[0].BlockDeviceMappings | Where-Object { $_.Ebs -and $_.Ebs.SnapshotId } | ForEach-Object { $_.Ebs.SnapshotId })
            Write-Stage "Gỡ AMI $amiId"
            $null=Aws @('ec2','deregister-image','--image-id',$amiId) 'InvalidAMIID'
        }
        foreach ($snap in $snaps) {
            $null=Aws @('ec2','delete-snapshot','--snapshot-id',$snap) 'InvalidSnapshot'
        }
        $state.$field=''
        Save-State
    }
}
function Remove-PemFile($path) {
    if (!$path -or !(Test-Path -LiteralPath $path)) { return }
    try { $null=Invoke-Native icacls.exe @($path,'/grant:r',"$($env:USERNAME):(F)") } catch {}
    Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
}
function Remove-KeyPairs {
    foreach ($tier in 'fe','be') {
        $keyName=$state."${tier}KeyName"
        if ($keyName) {
            Write-Stage "Xóa Key Pair $keyName"
            $null=Aws @('ec2','delete-key-pair','--key-name',$keyName) 'InvalidKeyPair'
            $state."${tier}KeyName"=''
            Save-State
        }
        $keyFile=$state."${tier}KeyFile"
        if ($keyFile) {
            Remove-PemFile $keyFile
            $state."${tier}KeyFile"=''
            Save-State
        }
    }
}
function Remove-Lab {
    if ($state.account -ne (Aws @('sts','get-caller-identity')).Account -or $state.region -ne $region) { throw 'Sai tài khoản hoặc Region.' }
    Write-Warning "XÓA VĨNH VIỄN toàn bộ tài nguyên, RDS và ảnh của lab $($state.runId) · $account · $region"
    if ($state.managedBucket) {
        Write-Host "Bucket $($state.bucket) do lab tạo sẽ được làm rỗng và xóa cùng stack base. Không tạo bản sao RDS."
    } else {
        Write-Host "Giữ bucket $($state.bucket) và dữ liệu ngoài $(Get-Prefix). Không tạo bản sao RDS."
    }
    if ((Read-Host 'Nhập DELETE để xác nhận') -cne 'DELETE') { return }
    Start-Board 'Dọn tài nguyên'
    $state.phase='cleanup'
    Save-State
    $errors=@()
    $parts=@('link')
    if ($state.stacks.ecs -or (Is-Dual)) { $parts+='ecs' }
    $parts+=@('compute','build')
    if ($state.feAmiId -or $state.beAmiId) { $parts+='amis' }
    if ($state.stacks.template -or (Get-Stack template)) { $parts+='template' }
    if ($state.parallel) { $parts+=@('edge','database') }
    $parts+=@('base','registry')
    if ($state.feKeyName -or $state.beKeyName -or @($state.linkKeys).Count) { $parts+='keys' }
    foreach ($part in $parts+@('images','local')) {
        try {
            Write-Stage "Kiểm tra $part"
            switch ($part) {
                'amis' { Remove-LabAmis }
                'keys' { Remove-KeyPairs; Remove-LinkKeyPairs }
                'base' {
                    if ($state.managedBucket) {
                        if (!(Get-Stack compute) -and !(Get-Stack ecs) -and !(Get-Stack template)) { Clear-LabImages -AllInManaged } else { throw 'Chờ compute dừng.' }
                    }
                    Remove-Stack base
                }
                'images' {
                    if ($state.managedBucket) { continue }
                    if (!(Get-Stack compute) -and !(Get-Stack ecs) -and !(Get-Stack template)) { Clear-LabImages } else { throw 'Chờ compute dừng.' }
                }
                'build' { Remove-Build }
                'local' { Clear-Work }
                default { Remove-Stack $part }
            }
        } catch { $errors+="$part · $_" }
    }
    foreach ($part in $parts) {
        if ($part -in 'amis','keys') { continue }
        if (Get-Stack $part) { $errors+="Còn stack $part" }
    }
    if ($errors.Count) { throw "Chưa dọn hoàn tất. Chọn dọn lại. `n$($errors -join "`n")" }
    $state.phase='cleaned'
    Save-State
    Write-Stage 'Đã kiểm tra và dọn xong tài nguyên của lab.'
    Stop-Board
}
function Start-Builds($build,$repos) {
    $file=Join-Path $work "$($state.revision).zip"
    if (!$state.feBuild -or !$state.beBuild) {
        $null=Aws @('s3','cp',$file,"s3://$($build.Stage)/source.zip",'--only-show-errors')
    }
    foreach ($tier in 'fe','be') {
        $field="${tier}Build"
        if ($state.$field) { continue }
        $params=@{projectName=$build.Project;idempotencyToken="$($state.runId)-$tier-$($state.revision)"
            environmentVariablesOverride=@(
                @{name='TIER';value=$tier},@{name='REPO';value=$repos.$tier},@{name='REVISION';value=$state.revision}
            )}
        Set-Job "Build $tier" 'Đã gửi'
        Write-Stage "Gửi $tier tới CodeBuild"
        $state.$field=(Send-Aws codebuild start-build $params).build.id
        Save-State
    }
}
function Wait-Builds($build) {
    do {
        $buildJobs=(Aws @('codebuild','batch-get-builds','--ids',$state.feBuild,$state.beBuild)).builds
        if ($buildJobs.Count -ne 2) { throw 'Không xác định được hai lượt build.' }
        foreach ($job in $buildJobs) {
            $name=if ($job.id -eq $state.feBuild) { 'Build fe' } else { 'Build be' }
            $progress=if ($job.buildStatus -eq 'SUCCEEDED') { 'Xong' } else { $job.currentPhase }
            Set-Job $name $progress
        }
        Write-Stage "CodeBuild · $($buildJobs.currentPhase -join ' / ')"
        foreach ($job in $buildJobs) {
            if ($job.buildStatus -notin 'SUCCEEDED','IN_PROGRESS') {
                $tier=if ($job.id -eq $state.feBuild) { 'fe' } else { 'be' }
                $reason=$job.buildStatus
                if ($job.logs.streamName) {
                    $detail=Aws @('logs','get-log-events','--log-group-name',$build.Logs,'--log-stream-name',$job.logs.streamName,'--limit','25','--no-paginate')
                    $reason=Hide-Secrets ($detail.events.message -join "`n")
                }
                throw "Build ${tier}: $($reason.Substring(0,[Math]::Min($reason.Length,5000)))"
            }
        }
        if ($buildJobs.buildStatus -notcontains 'IN_PROGRESS') { return }
        Wait-Refresh 8 'Chờ CodeBuild'
    } while ($true)
}
