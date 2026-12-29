function Write-JsonFile($path, $data, [switch]$Compact) {
    [IO.File]::WriteAllText($path, (ConvertTo-Json -InputObject $data -Depth 65 -Compress:$Compact), $utf8)
}

function Save-State {
    $next = "$stateFile.next"
    Write-JsonFile $next $state
    if ([IO.File]::Exists($stateFile)) {
        $previous = "$stateFile.previous"
        [IO.File]::Replace($next, $stateFile, $previous)
        Remove-Item -LiteralPath $previous -Force -ErrorAction SilentlyContinue
    }
    else { [IO.File]::Move($next, $stateFile) }
}

function Invoke-Native($exe, [string[]]$arguments) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $lines = & $exe @arguments 2>&1
        $code = $LASTEXITCODE
        return @{ Code = $code; Text = (($lines | ForEach-Object { $_.ToString() }) -join "`n") }
    } finally { $ErrorActionPreference = $previous }
}

function Find-AwsCli {
    $locations = @(
        (Get-Command aws.exe -All -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
        "$env:ProgramFiles\Amazon\AWSCLIV2\aws.exe"
        "$env:ProgramW6432\Amazon\AWSCLIV2\aws.exe"
        "$env:LOCALAPPDATA\Programs\Amazon\AWSCLIV2\aws.exe"
    ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -Unique
    foreach ($location in $locations) {
        $versionResult = Invoke-Native $location @('--version')
        if ($versionResult.Text -match 'aws-cli/(\d+\.\d+\.\d+)') {
            [pscustomobject]@{ Path = $location; Version = [version]$Matches[1] }
        }
    }
}

function Ref($name) { @{ Ref = $name } }
function Attr($name, $attribute) { @{ 'Fn::GetAtt' = @($name, $attribute) } }
function Tags($name) {
    @(@{ Key='Name'; Value=$name }, @{ Key='Project'; Value=$project }, @{ Key='Deployment'; Value=$state.runId })
}
function New-Template($purpose='Temporary INF1003 lab resources scoped to one deployment') {
    @{Description=$purpose;Resources=[ordered]@{};Outputs=@{};Metadata=@{
        AWSToolsMetrics=@{AWSAgentToolkit='aws-cloudformation@3'}
        'com.aws.cloudformation.Context'=@{ref=@('docs/inf1003-bai-5.md')}
    }}
}
function Resource($id,$type,$properties,$depends=@()) {
    $entry=@{Type="AWS::$type";Properties=$properties}
    if ($depends.Count) { $entry.DependsOn=@($depends) }
    $t.Resources[$id]=$entry
}
function Output($key,$v) { $t.Outputs[$key]=@{Value=$v} }
function Allow($actions,$arn) { @{Effect='Allow';Action=$actions;Resource=$arn} }
function Add-Role($name,$service,$statements,$managed=@()) {
    $p=@{AssumeRolePolicyDocument=@{Version='2012-10-17';Statement=@(@{Effect='Allow';Principal=@{Service="$service.amazonaws.com"};Action='sts:AssumeRole'})}}
    if ($statements.Count) { $p.Policies=@(@{PolicyName=$name;PolicyDocument=@{Version='2012-10-17';Statement=@($statements)}}) }
    if ($managed.Count) { $p.ManagedPolicyArns=@($managed) }
    Resource $name IAM::Role $p
}
function Has-Ec2 { !$state.ecs -or [bool]$state.ec2 }
function Has-Ecs { [bool]$state.ecs }
function Is-Dual { (Has-Ec2) -and (Has-Ecs) }
function Get-Prefix { "bdu-lab/$($state.runId)/images/" }
function Get-Name($name,[switch]$Unique) {
    if (!$Unique -and $state.parallel -and !$state.suffix) { return $name.ToLowerInvariant() }
    "$name-$($state.runId)".ToLowerInvariant()
}
function Format-Region($code) {
    $names=@{
        'us-east-1'='US East (N. Virginia)'
        'us-east-2'='US East (Ohio)'
        'us-west-1'='US West (N. California)'
        'us-west-2'='US West (Oregon)'
        'af-south-1'='Africa (Cape Town)'
        'ap-east-1'='Asia Pacific (Hong Kong)'
        'ap-south-2'='Asia Pacific (Hyderabad)'
        'ap-southeast-3'='Asia Pacific (Jakarta)'
        'ap-southeast-5'='Asia Pacific (Malaysia)'
        'ap-southeast-4'='Asia Pacific (Melbourne)'
        'ap-south-1'='Asia Pacific (Mumbai)'
        'ap-southeast-6'='Asia Pacific (New Zealand)'
        'ap-northeast-3'='Asia Pacific (Osaka)'
        'ap-northeast-2'='Asia Pacific (Seoul)'
        'ap-southeast-1'='Asia Pacific (Singapore)'
        'ap-southeast-2'='Asia Pacific (Sydney)'
        'ap-east-2'='Asia Pacific (Taipei)'
        'ap-southeast-7'='Asia Pacific (Thailand)'
        'ap-northeast-1'='Asia Pacific (Tokyo)'
        'ca-central-1'='Canada (Central)'
        'ca-west-1'='Canada West (Calgary)'
        'eu-central-1'='Europe (Frankfurt)'
        'eu-west-1'='Europe (Ireland)'
        'eu-west-2'='Europe (London)'
        'eu-south-1'='Europe (Milan)'
        'eu-west-3'='Europe (Paris)'
        'eu-south-2'='Europe (Spain)'
        'eu-north-1'='Europe (Stockholm)'
        'eu-central-2'='Europe (Zurich)'
        'il-central-1'='Israel (Tel Aviv)'
        'mx-central-1'='Mexico (Central)'
        'me-south-1'='Middle East (Bahrain)'
        'me-central-1'='Middle East (UAE)'
        'sa-east-1'='South America (São Paulo)'
    }
    $label=$names[$code]
    if (!$label) {
        try { $label=(Aws @('ssm','get-parameter','--name',"/aws/service/global-infrastructure/regions/$code/longName")).Parameter.Value }
        catch { $label=$null }
    }
    if (!$label) { return $code }
    return "$label · $code"
}

function Initialize-Cli {
    if ($PSVersionTable.PSVersion -lt [version]'5.1') { throw 'Cần Windows PowerShell 5.1.' }
    [void][Net.Dns]::GetHostAddresses('sts.ap-southeast-1.amazonaws.com')
    $found=Find-AwsCli | Sort-Object Version -Descending | Select-Object -First 1
    if (!$found -or $found.Version -lt [version]'2.32.0') {
        Write-Stage 'Đang cài AWS CLI v2. Windows có thể yêu cầu quyền quản trị.'
        $msi=Join-Path $env:TEMP ("bdu-"+[guid]::NewGuid()+'.msi')
        try {
            Invoke-WebRequest -UseBasicParsing https://awscli.amazonaws.com/AWSCLIV2.msi -OutFile $msi -TimeoutSec 300
            $sig=Get-AuthenticodeSignature -LiteralPath $msi
            if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(?:^|, )(?:O|CN)="?Amazon(?:\.com| Web Services)(?:,| |")') { throw 'Chữ ký AWS CLI không hợp lệ.' }
            $installer=Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /passive /norestart" -Wait -PassThru
            if ($installer.ExitCode -notin 0,3010) { throw "Lỗi cài AWS CLI $($installer.ExitCode)" }
        } finally { Remove-Item -LiteralPath $msi -Force -ErrorAction SilentlyContinue }
        $found=Find-AwsCli | Sort-Object Version -Descending | Select-Object -First 1
    }
    if (!$found -or $found.Version -lt [version]'2.32.0') { throw 'Cần AWS CLI v2 hỗ trợ aws login.' }
    $script:awsExe=$found.Path
    Write-Stage "AWS CLI $($found.Version)"
}
function Aws([string[]]$arguments,[string]$allowError='') {
    $result=Invoke-Native $awsExe ($arguments+@('--region',$region,'--output','json','--no-cli-pager'))
    if ($result.Code -ne 0) {
        if ($allowError -and $result.Text -match $allowError) { return }
        throw "$($arguments[0]) $($arguments[1]) | $($result.Text)"
    }
    if ($result.Text.Trim() -and $arguments[0] -ne 's3') { ConvertFrom-Json -InputObject $result.Text }
}
function Send-Aws($service,$op,$payload) {
    $file=Join-Path $homeLab ("request-"+[guid]::NewGuid()+'.json')
    try {
        Write-JsonFile $file $payload -Compact
        Aws @($service,$op,'--cli-input-json',"file://$file")
    } finally { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue }
}
function Read-Choice($title,$choices,$selected=0,[switch]$Edit) {
    $keys=@($choices.Keys)
    if (!$keys.Count) { throw 'Chưa có lựa chọn.' }
    while ($true) {
        try {
            [Console]::CursorVisible=$false
            Show-Options $title $choices $selected $Edit
            $key=[Console]::ReadKey($true)
        } finally { [Console]::CursorVisible=$true }
        switch ($key.Key) {
            'Escape' { return }
            'Home' { $selected=0 }
            'End' { $selected=$keys.Count-1 }
            'UpArrow' { $selected=($selected+$keys.Count-1)%$keys.Count }
            'DownArrow' { $selected=($selected+1)%$keys.Count }
            'Enter' { return $keys[$selected] }
            'F10' { if ($Edit) { return 'save' } }
            'R' { if ($Edit) { return 'reset' } }
            default { if ($choices.Contains([string]$key.KeyChar)) { return [string]$key.KeyChar } }
        }
    }
}
function Invoke-AwsLogin($profileName) {
    $proc=Start-Process -FilePath $awsExe -ArgumentList @('login','--profile',$profileName,'--region',$region) -Wait -PassThru
    return $proc.ExitCode
}
function Select-Account {
    Set-View 1 'Tài khoản AWS'
    $choices=[ordered]@{}
    $listed=Invoke-Native $awsExe @('configure','list-profiles')
    if ($listed.Code -eq 0) {
        foreach ($p in $listed.Text -split '\r?\n') {
            $name=$p.Trim()
            if ($name -and $name -match '^[A-Za-z0-9._-]+$') { $choices[$name]="AWS profile · $name" }
        }
    }
    $choices['@login']='Đăng nhập AWS qua trình duyệt (aws login)'
    $choices['@key']='Đăng nhập bằng Access Key / Secret Key'
    $p=Read-Choice 'Chọn tài khoản AWS' $choices
    if (!$p) { return }
    if ($p -eq '@login') {
        $p='bdu-inf1003'
        Show-Panel 1 'Đăng nhập AWS' @("Profile: $p  ·  Region: $region",'Đang mở cửa sổ aws login và trình duyệt để đăng nhập AWS…')
        $loginCode=Invoke-AwsLogin $p
        if ($loginCode) {
            [void](Read-Host 'Đăng nhập qua trình duyệt chưa thành công. Enter để thử lại hoặc chọn Access Key')
            return Select-Account
        }
    } elseif ($p -eq '@key') {
        $p='bdu-inf1003-key'
        Show-Panel 1 'Đăng nhập AWS bằng Access Key' @("Lưu vào profile $p · Region mặc định $region")
        $ak=(Read-Host 'AWS Access Key ID').Trim()
        $skSec=Read-Host 'AWS Secret Access Key' -AsSecureString
        $sk=[Net.NetworkCredential]::new('',$skSec).Password.Trim()
        if (!$ak -or !$sk) {
            [void](Read-Host 'Thiếu Access Key hoặc Secret Key. Enter để quay lại')
            return Select-Account
        }
        $null=Invoke-Native $awsExe @('configure','set','aws_access_key_id',$ak,'--profile',$p)
        $null=Invoke-Native $awsExe @('configure','set','aws_secret_access_key',$sk,'--profile',$p)
        $null=Invoke-Native $awsExe @('configure','set','region',$region,'--profile',$p)
    }
    $env:AWS_PROFILE=$p
    foreach ($var in 'AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN') { Remove-Item "env:$var" -ErrorAction SilentlyContinue }
    try { $script:account=(Aws @('sts','get-caller-identity')).Account }
    catch {
        if ($p -eq 'bdu-inf1003') {
            Show-Panel 1 'Đăng nhập lại AWS' @("Phiên $p đã hết hạn. Đang mở cửa sổ aws login để đăng nhập lại…")
            $loginCode=Invoke-AwsLogin $p
            if ($loginCode) {
                [void](Read-Host 'Không thể đăng nhập lại AWS. Enter để chọn lại')
                return Select-Account
            }
            $script:account=(Aws @('sts','get-caller-identity')).Account
        } else {
            [void](Read-Host 'Profile chưa đăng nhập hoặc đã hết phiên. Enter để chọn lại hoặc đăng nhập qua trình duyệt')
            return Select-Account
        }
    }
    $choices=[ordered]@{'ap-southeast-1'=(Format-Region 'ap-southeast-1')}
    foreach ($r in (Aws @('ec2','describe-regions')).Regions.RegionName | Sort-Object) {
        if (!$choices.Contains($r)) { $choices[$r]=Format-Region $r }
    }
    Set-View 1 'Khu vực triển khai'
    $selected=Read-Choice "AWS $account · Region" $choices
    if (!$selected) { return $false }
    $script:region=$selected
    $script:regionLabel=$choices[$selected]
    return $true
}
function Get-Defaults($mode) {
    $c=[ordered]@{Vpc='bdu-vpc';Cidr='10.0.0.0/16';Db='bdu-db';Registry='bdu';Security='bdu-sg'}
    foreach ($tier in 'Public','Fe','Be','Data') {
        $label=if ($tier -eq 'Data') { 'db' } else { $tier }
        foreach ($zone in 'A','B') { $c["$tier$zone"]="bdu-$label-$zone".ToLowerInvariant() }
    }
    if ($mode -in 1,2,5) {
        $c.FeEc2=if ($mode -in 2,5) { 'bdu-fe' } else { 'bdu-fe-ec2' }
        $c.BeEc2=if ($mode -in 2,5) { 'bdu-be' } else { 'bdu-be-ec2' }
        $c.Launch='bdu-lt'
    }
    if ($mode -in 3,4,5) { $c.Cluster='bdu-ecs' }
    if ($mode -in 2,4,5) { $c.Alb='bdu-alb'; $c.Target='bdu-tg' }
    if ($mode -eq 5) { $c.EcsAlb='bdu-ecs-alb'; $c.EcsTarget='bdu-ecs-tg' }
    if ($mode -in 2,5) { $c.Asg='bdu-asg' }
    return $c
}
function Get-Subnet($cidr,$tier,$zone) {
    $base=$cidr.Split('.')
    $n=@{Public=0;Fe=10;Be=20;Data=30}[$tier]+[int]($zone -eq 'B')
    "$($base[0]).$($base[1]).$n.0/24"
}
function Assert-Setting($key,$v) {
    if ($key -eq 'Cidr') {
        if ($v -notmatch '^(10\.(0|[1-9]\d?|1\d\d|2[0-4]\d|25[0-5])|172\.(1[6-9]|2\d|3[01])|192\.168)\.0\.0/16$') { throw 'Cần mạng IPv4 private /16, ví dụ 10.126.0.0/16.' }
    } elseif ($key -eq 'Security' -and $v -match '^sg($|-)') {
        throw 'Tên Security Group không được bắt đầu bằng sg-.'
    } elseif ($v -notmatch '^[a-z][a-z0-9-]{0,14}[a-z0-9]$' -or $v -match '--|^internal-|^aws-') {
        throw 'Dùng 2–16 chữ cái, số hoặc gạch nối đơn. Bắt đầu bằng chữ, kết thúc bằng chữ hoặc số.'
    }
}
function Edit-Settings($mode) {
    $c=Get-Defaults $mode
    $pos=0
    while ($true) {
        $choices=[ordered]@{}
        foreach ($key in $c.Keys) {
            $label=switch ($key) {
                'Vpc' {'VPC Name'} 'Cidr' {'VPC CIDR'} 'Registry' {'ECR'} 'Db' {'RDS'} 'Cluster' {'ECS'}
                'FeEc2' {'EC2 FE'} 'BeEc2' {'EC2 BE'}
                'Alb' { if ($mode -eq 5) { 'EC2 ALB' } else { 'ALB' } }
                'Target' { if ($mode -eq 5) { 'EC2 Target' } else { 'Target Group' } }
                'EcsAlb' {'ECS ALB'} 'EcsTarget' {'ECS Target'} 'Asg' {'ASG'}
                'Launch' {'Launch Template'} 'Security' {'Security Group'} default {$key}
            }
            $row='{0,-15} {1,-20}' -f $label,$c[$key]
            if ($key -match '^(Public|Fe|Be|Data)(A|B)$') { $row+=Get-Subnet $c.Cidr $Matches[1] $Matches[2] }
            $choices[$key]=$row
        }
        $k=Read-Choice 'Cấu hình · Tên Bài 3, thêm mã lab khi trùng' $choices $pos -Edit
        if (!$k) { return }
        if ($k -eq 'save') { return $c }
        if ($k -eq 'reset') { $c=Get-Defaults $mode; continue }
        $pos=[array]::IndexOf(@($c.Keys),$k)
        $v=(Read-Host "  $k [$($c[$k])]").Trim()
        if (!$v) { continue }
        try {
            Assert-Setting $k $v
            if ($v -ne $c[$k] -and $c.Values -contains $v) { throw 'Tên trùng.' }
            $c[$k]=$v
        } catch { [void](Read-Host "$_ · Enter") }
    }
}
