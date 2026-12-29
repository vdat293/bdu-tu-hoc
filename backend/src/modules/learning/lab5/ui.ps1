$script:interactive=$Host.Name -eq 'ConsoleHost' -and ![Console]::IsOutputRedirected -and ![Console]::IsInputRedirected
$script:screen=''
$script:jobs=[ordered]@{}
$script:history=@()
$script:stackLabels=@{base='VPC và mạng';database='RDS MySQL';registry='Kho ảnh ECR';build='S3 và CodeBuild';edge='NAT và ALB';template='EC2 mẫu (FE/BE)';compute='Máy chủ';ecs='ECS Fargate';link='Kết nối VPC'}
$script:models=@('','EC2 · Trực tiếp','EC2 · ALB + ASG','ECS · Fargate','ECS · Fargate + ALB','EC2 + ECS · Có ALB')
function Set-View($step,$heading) {
    $script:step=$step
    $script:heading=$heading
    $script:screen=''
}
function Get-Width { [Math]::Max(20,[Math]::Min(84,[Console]::WindowWidth-4)) }
function Write-Row($value='',$color='Gray',$bg='Black') {
    $value=([string]$value -replace '[\x00-\x1f\x7f]',' ')
    if ($value.Length -gt $width) { $value=$value.Substring(0,$width-1)+'…' }
    [Console]::Write('  ')
    $fg=[Console]::ForegroundColor
    $oldBg=[Console]::BackgroundColor
    try {
        [Console]::ForegroundColor=$color
        [Console]::BackgroundColor=$bg
        [Console]::WriteLine($value.PadRight($width))
    } finally {
        [Console]::ForegroundColor=$fg
        [Console]::BackgroundColor=$oldBg
    }
}
function Show-Header($key) {
    if (!$interactive) { return }
    $stamp="$key/$width/$([Console]::WindowHeight)"
    if ($stamp -ne $script:screen) {
        Clear-Host
        $script:screen=$stamp
    } else { [Console]::SetCursorPosition(0,[Console]::WindowTop) }
    $brand=" BDU CLOUD DEPLOY   /   INF1003   ·   Bài 5"
    $badge="v$appVersion  "
    Write-Row ($brand.PadRight([Math]::Max(0,$width-$badge.Length))+$badge) Black Cyan
    $trail=" $step/7  $heading"
    if ($step -eq 0) { $trail=" $heading" }
    $badge=" $patchInfo "
    if ($trail.Length+$badge.Length -lt $width) { $trail=$trail.PadRight($width-$badge.Length)+$badge }
    Write-Row $trail White DarkBlue
    if ($step -gt 0) {
        $n=[math]::Floor($width*$step/7)
        Write-Row (('━'*$n)+('·'*($width-$n))) DarkCyan
    }
}
function Show-Panel($step,$heading,$lines) {
    Set-View $step $heading
    if (!$interactive) { return }
    $width=Get-Width
    Show-Header panel
    foreach ($line in $lines) { Write-Host "   $line" }
    Write-Host ''
}
function Show-Options($title,$choices,$selected,$edit) {
    $width=Get-Width
    $keys=@($choices.Keys)
    $titleLines=@($title -split "`n")
    $height=[math]::Max(1,[Console]::WindowHeight-10-$titleLines.Count)
    $first=[math]::Max(0,[math]::Min($selected-[math]::Floor($height/2),$keys.Count-$height))
    Show-Header "menu/$title"
    foreach ($line in $titleLines) {
        if ($line.Length -gt $width-2) { Write-Host "   $line" -ForegroundColor White }
        else { Write-Row " $line" White }
    }
    Write-Row
    for ($i=$first;$i -lt [math]::Min($first+$height,$keys.Count);$i++) {
        $label=$choices[$keys[$i]]
        if ($selected -eq $i) { Write-Row "  ►  $label" Black Cyan }
        elseif ($label -match 'Dọn dẹp') { Write-Row "     $label" Yellow }
        else { Write-Row "     $label" }
    }
    Write-Row
    Write-Row (" $($selected+1)/$($keys.Count)   ↑ ↓ Chọn    Enter Mở    Esc Quay lại") Cyan
    if ($edit) { Write-Row ' F10 Lưu và tiếp tục    R Mặc định' Yellow }
    elseif ($step -eq 2 -and $selected -lt 5) {
        $info=@('IP công khai · EC2 riêng cho FE và BE','Hai ALB · Tự điều chỉnh số lượng EC2','IP công khai · ECS Service Connect','Hai ALB · Tự điều chỉnh số lượng task','Song song EC2 + ALB và ECS + ALB · Chung VPC, RDS, S3, ECR')
        Write-Row " $($info[$selected])" DarkGray
    } else { Write-Row }
}
function Start-Board($label) {
    Set-View 6 $label
    $script:jobs=[ordered]@{}
    $script:history=@()
    $script:watch=[Diagnostics.Stopwatch]::StartNew()
    $script:board=$true
}
function Stop-Board {
    $script:board=$false
    $script:screen=''
}
function Set-Job($name,$status) {
    $script:jobs[$name]=$status
}
function Show-Board {
    if (!$interactive -or !$board) { return }
    $width=Get-Width
    Show-Header board
    $duration=$watch.Elapsed.ToString('hh\:mm\:ss')
    $mode=$models[[int]$state.mode]
    Write-Row " $mode   /   $region   /   $($state.runId)" White
    $done=@($jobs.Values | Where-Object { $_ -in 'Xong','Đã xóa' }).Count
    Write-Row " $duration     $done/$($jobs.Count) mục hoàn tất" Cyan
    $limit=[math]::Max(1,[Console]::WindowHeight-14)
    $visible=@($jobs.Keys | Select-Object -Last $limit)
    foreach ($name in $visible) {
        $value=$jobs[$name]
        $color='Yellow'
        $mark='›'
        if ($value -in 'Xong','Đã xóa') { $mark='✓'; $color='Green' }
        elseif ($value -eq 'Chờ') { $mark='·'; $color='DarkGray' }
        elseif ($value -match 'Lỗi|FAILED|ROLLBACK') { $mark='!'; $color='Red' }
        Write-Row ('  {0}  {1,-22} {2}' -f $mark,$name,$value) $color
    }
    Write-Row ('─'*$width) DarkCyan
    foreach ($event in $history) { Write-Row " $event" }
    $script:pulseRow=[Console]::CursorTop
    if ($done -eq $jobs.Count) { Write-Row ' ✓ Đã hoàn tất các mục trên' Green }
    else { Write-Row ' Đang làm việc…' Cyan }
}
function Write-Stage($text) {
    $elapsed=if ($board) { $watch.Elapsed.ToString('mm\:ss') } else { Get-Date -Format 'HH:mm:ss' }
    if (!$interactive -or !$board) { Write-Host "  $elapsed   $text" -ForegroundColor Cyan; return }
    $script:history=@(($history+@("$elapsed  $text")) | Select-Object -Last 3)
    Show-Board
}
function Wait-Refresh($seconds,$label='Đang chờ AWS') {
    if (!$interactive) { Start-Sleep -Seconds $seconds; return }
    $width=Get-Width
    $y=if ($board -and [Console]::CursorTop -eq $pulseRow+1) { $pulseRow } else { [Console]::CursorTop }
    $clock=[Diagnostics.Stopwatch]::StartNew()
    while ($clock.Elapsed.TotalSeconds -lt $seconds) {
        $left=[Math]::Ceiling($seconds-$clock.Elapsed.TotalSeconds)
        $index=[int][Math]::Floor($clock.Elapsed.TotalMilliseconds/160)%8
        $spin='◐◓◑◒'[$index%4]
        if ($y -lt [Console]::BufferHeight-1) {
            [Console]::SetCursorPosition(0,$y)
            Write-Row " $spin  $label   ·   Kiểm tra sau $left giây" Cyan
        }
        Start-Sleep -Milliseconds 150
    }
    if ($y -ne $pulseRow -and $y -lt [Console]::BufferHeight-1) { [Console]::SetCursorPosition(0,$y) }
}
function Set-StackJob($part,$status) {
    $name=$stackLabels[$part]
    if ($part -eq 'compute') { $name=if (Has-Ec2) { 'EC2' } else { 'ECS Fargate' } }
    if ($part -eq 'edge' -and !$state.alb) { $name='NAT Gateway' }
    $value=switch ($status) {
        'CREATE_IN_PROGRESS' {'Đang tạo'}
        'UPDATE_IN_PROGRESS' {'Đang cập nhật'}
        'CREATE_COMPLETE' {'Xong'}
        'UPDATE_COMPLETE' {'Xong'}
        'DELETE_IN_PROGRESS' {'Đang xóa'}
        'DELETE_COMPLETE' {'Đã xóa'}
        default { $status }
    }
    Set-Job $name $value
}
