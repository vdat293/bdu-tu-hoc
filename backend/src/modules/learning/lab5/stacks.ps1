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
    if (Get-Stack $part) { return }
    $state.stacks.$part=''
    Save-State
    $name=Stack-Name $part
    Write-Stage "Tạo $name"
    $result=Send-Aws cloudformation create-stack @{
        StackName=$name;TemplateBody=(ConvertTo-Json $template -Depth 60 -Compress)
        Tags=(Tags $name);Capabilities=@('CAPABILITY_IAM');OnFailure='ROLLBACK'
    }
    $state.stacks.$part=$result.StackId
    Save-State
}
function Update-AppPorts {
    $null=Wait-Stack base
    $template=New-Base
    $null=Send-Aws cloudformation update-stack @{
        StackName=$state.stacks.base;TemplateBody=(ConvertTo-Json $template -Depth 60 -Compress)
    }
}
function Wait-Stack($part,[switch]$Deleting) {
    $deadline=(Get-Date).AddMinutes(40)
    $last=''
    do {
        $stack=Get-Stack $part
        if (!$stack -and $Deleting) { return }
        if (!$stack) { throw "Chưa tìm thấy stack $part." }
        $status=$stack.StackStatus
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
        Start-Sleep 8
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
function Clear-LabImages {
    $prefix=Get-Prefix
    if ($state.runId -cnotmatch '^[a-f0-9]{10}$' -or !$state.bucket) { throw 'Thông tin lượt lab không hợp lệ.' }
    $common=@('--bucket',$state.bucket,'--expected-bucket-owner',$account,'--prefix',$prefix,'--no-paginate')
    do {
        $page=Aws (@('s3api','list-object-versions')+$common) 'NoSuchBucket'
        $objects=@(foreach ($entry in @($page.Versions)+@($page.DeleteMarkers)) {
            if (!$entry) { continue }
            if (!$entry.Key.StartsWith($prefix,[StringComparison]::Ordinal)) { throw 'Ngoài phạm vi lab.' }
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
function Remove-Lab {
    if ($state.account -ne (Aws @('sts','get-caller-identity')).Account -or $state.region -ne $region) { throw 'Sai tài khoản hoặc Region.' }
    Write-Warning "XÓA VĨNH VIỄN toàn bộ tài nguyên, RDS và ảnh của lab $($state.runId) · $account · $region"
    Write-Host "Giữ bucket $($state.bucket) và dữ liệu ngoài $(Get-Prefix). Không tạo bản sao RDS."
    if ((Read-Host 'Nhập DELETE để xác nhận') -cne 'DELETE') { return }
    $state.phase='cleanup'
    Save-State
    $errors=@()
    foreach ($part in 'link','compute','build','base','registry','images','local') {
        try {
            switch ($part) {
                'images' { if (!(Get-Stack compute)) { Clear-LabImages } else { throw 'Chờ compute dừng.' } }
                'build' { Remove-Build }
                'local' { Clear-Work }
                default { Remove-Stack $part }
            }
        } catch { $errors+="$part · $_" }
    }
    foreach ($part in 'link','compute','build','base','registry') {
        if (Get-Stack $part) { $errors+="Còn stack $part" }
    }
    if ($errors.Count) { throw "Chưa dọn hoàn tất. Chọn dọn lại. `n$($errors -join "`n")" }
    $state.phase='cleaned'
    Save-State
    Write-Stage 'Đã kiểm tra và dọn xong tài nguyên của lab.'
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
        $state.$field=(Send-Aws codebuild start-build $params).build.id
        Save-State
    }
    do {
        $jobs=(Aws @('codebuild','batch-get-builds','--ids',$state.feBuild,$state.beBuild)).builds
        if ($jobs.Count -ne 2) { throw 'Không xác định được hai lượt build.' }
        Write-Stage "CodeBuild · $($jobs.currentPhase -join ' / ') · mạng và RDS đang được cấp song song"
        foreach ($job in $jobs) {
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
        if ($jobs.buildStatus -notcontains 'IN_PROGRESS') { return }
        Start-Sleep 8
    } while ($true)
}
