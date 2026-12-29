param([string]$bat)
$ErrorActionPreference='Stop'
$code=([IO.File]::ReadAllText($bat) -split '(?m)^# BEGIN POWERSHELL\r?$')[1]
[void][scriptblock]::Create($code)
. ([scriptblock]::Create(($code -split '# ENTRYPOINT')[0]))
function Assert-True($condition,$message) { if (!$condition) { throw $message } }
function Assert-Throws($action) { try { & $action } catch { return }; throw "Expected rejection: $action" }
function Aws { throw 'AWS calls are forbidden in offline tests.' }
function Start-Process { throw 'No browser or installer in offline tests.' }
function Read-Host { throw "Unexpected prompt $args" }
function Invoke-JsonPost($uri,$body,$key) {
    Assert-True ($key -in 'bdu','personal') 'Missing bearer'
    if ($uri -like '*/analyze') { return @{data=@{port=8080;health='/api/health';frontend='../../';shell='bad'}} }
    return @{choices=@(@{message=@{content='{"port":8080}'}})}
}
$homeLab=Split-Path -Parent $bat
$script:fixture=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $homeLab 'patch.json')))
$embeddedVersion=$fixture.version-1
function Request-Patch { return $script:fixture }
$update=Get-AppPatch
Assert-True ($update -is [scriptblock] -and $appVersion -eq $fixture.version) 'Signed update'
$cachePath=Join-Path $homeLab 'release-v1.json'
Assert-True ([IO.File]::Exists($cachePath)) 'Cache missing'
$fixture.version++
Assert-Throws { Read-Patch $fixture }
$fixture.version--
$fixture.body=[Convert]::ToBase64String($utf8.GetBytes('throw "invalid"'))
Assert-Throws { Read-Patch $fixture }
function Request-Patch { throw 'offline' }
Assert-True ((Get-AppPatch) -is [scriptblock]) 'Offline cache'
[IO.File]::WriteAllText($cachePath,'corrupted')
Assert-True (!(Get-AppPatch) -and $appVersion -eq $embeddedVersion) 'Corrupt fallback'
function Request-Patch { return $script:fixture }
Assert-True (!(Get-AppPatch)) 'Modified patch accepted'
$env:AWS_EC2_METADATA_DISABLED='true'
$source=Join-Path $homeLab 'web'
[void][IO.Directory]::CreateDirectory("$source\frontend")
[void][IO.Directory]::CreateDirectory("$source\backend")
Write-Source "$source\frontend\index.html" '<script>fetch("http://localhost:8080/api/todos")</script>'
Write-Source "$source\backend\package.json" '{"scripts":{"start":"node index.js"}}'
Write-Source "$source\backend\index.js" @'
const DB_HOST = "localhost";
const DB_PASSWORD = "sensitive123";
const S3_BUCKET = "example";
app.get('/api/health',health)
app.get('/api/todos',todos)
app.get('/api/images',images)
app.listen(8080)
'@
Write-Source "$source\backend\.env" 'DO_NOT_SEND'
Write-Source "$source\backend\private.pem" 'DO_NOT_SEND'
[IO.Compression.ZipFile]::CreateFromDirectory($source,"$source.zip")
$account='123456789012'
$repos=@{fe='fe';be='be';feArn='feArn';beArn='beArn'}
Assert-True ((Format-Region 'ap-southeast-2') -match 'Asia Pacific \(Sydney\).*ap-southeast-2') 'Sydney'
Assert-True ((Format-Region 'us-west-1') -match 'US West \(N. California\)') 'California'
$base=@{DbSg='sg-db';AppTableB='rtb-b';FeAlbSg='sg-fe-alb';BeAlbSg='sg-be-alb';FeAlb='ec2-public';BeAlb='internal';EcsFeAlb='ecs-public';EcsBeAlb='ecs-internal';FeTarget='tg1';BeTarget='tg2';EcsFeTarget='tg3';EcsBeTarget='tg4';Database='database';Password='secret';Vpc='vpc';AppTable='rtb';FeSg='sg1';BeSg='sg2'}
foreach ($sub in 'PublicA','PublicB','FeA','FeB','BeA','BeB','DataA','DataB') { $base[$sub]="subnet-$sub" }
$script:access='bdu'
$script:personal=ConvertTo-SecureString 'personal' -AsPlainText -Force
Assert-Throws { Assert-Setting Cidr '10.256.0.0/16' }
Assert-Throws { Assert-Setting Cidr '11.0.0.0/16' }
Assert-True (Test-Overlap '10.1.0.0/16' @('10.1.12.0/24')) 'overlap'
Assert-True (!(Test-Overlap '10.126.0.0/16' @('10.1.0.0/16'))) 'false overlap'
foreach ($ai in '1','2','3') {
    $id="abcdefabc$ai"
    Set-RunPaths $id
    [void][IO.Directory]::CreateDirectory($work)
    $state=@{parallel=$true;stacks=@{database='arn:aws:cloudformation:ap-southeast-1:123456789012:stack/lab-db/abcdef'};ai=$ai;runId=$id;source="$source.zip";zones=@('ap-southeast-1a','ap-southeast-1b');ami='ami-test';revision='r1';bucket='user-images';dbClass='db.t3.micro'}
    Prepare-Source
    $archive=[IO.Compression.ZipFile]::OpenRead("$work\r1.zip")
    try { Assert-True ($archive.Entries.FullName -ccontains 'fe/Dockerfile' -and $archive.Entries.FullName -ccontains 'be/Dockerfile') 'Linux ZIP paths' }
    finally { $archive.Dispose() }
    Assert-True ($state.plan.port -eq 8080 -and $state.plan.frontendPort -eq 80 -and $state.plan.s3Probe -eq '/api/images') 'Plan'
    Assert-True ((Read-Evidence "$work\raw") -notmatch 'sensitive123|DO_NOT_SEND') 'Secret leak'
    Assert-True ((Read-Source "$work\r1\be\index.js").Contains('process.env.DB_HOST')) 'Bindings'
    Assert-True ((Read-Source "$work\r1\fe\index.html") -notmatch 'localhost') 'Proxy'
    Assert-True ((Read-Source "$source\frontend\index.html") -match 'localhost') 'Original changed'
    Assert-True (!(Test-Path -LiteralPath "$work\r1\be\.env")) 'env copied'
    $state=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($stateFile))
    foreach ($mode in 1..5) {
        $state | Add-Member -Force -NotePropertyMembers @{mode=$mode;config=(Get-Defaults $mode);ec2=($mode -in 1,2,5);ecs=($mode -in 3,4,5);alb=($mode -in 2,4,5)}
        $state.config.Cidr='10.126.0.0/16'
        $network=New-Base
        Assert-True ($network.Resources.BeB.Properties.CidrBlock -eq '10.126.21.0/24') 'Subnet'
        $db=New-Database $base
        $edge=New-Edge $base
        Assert-True (!$network.Resources.Contains('Database') -and !$edge.Resources.Contains('Database')) 'RDS blocks compute'
        Assert-True ($db.Resources.Database.DeletionPolicy -eq 'Delete') 'Snapshot'
        Assert-True ($db.Resources.Database.Properties.DBInstanceIdentifier -ceq 'bdu-db') 'RDS name'
        Assert-True ($network.Resources.DataA.Properties.Tags[0].Value -ceq 'bdu-db-a') 'Subnet name'
        Assert-True ($network.Resources.BeSg.Properties.GroupName -ceq 'bdu-sg-be') 'SG name'
        Assert-True ($edge.Resources.Contains('FeAlb') -eq $state.alb) 'ALB'
        if ($state.alb) {
            Assert-True ($edge.Resources.BeAlb.Properties.Name -ceq 'bdu-alb-be') 'ALB name'
            Assert-True ($edge.Resources.BeAlb.Properties.Subnets[1] -eq $base.BeB) 'Internal subnets'
            Assert-True ($edge.Resources.FeTarget.Properties.Name -ceq 'bdu-tg-fe') 'TG name'
        }
        if ($mode -eq 5) {
            Assert-True ($edge.Resources.FeTarget.Properties.TargetType -eq 'instance' -and $edge.Resources.EcsFeTarget.Properties.TargetType -eq 'ip') 'Dual TG types'
            Assert-True ($edge.Resources.EcsFeAlb.Properties.Name -ceq 'bdu-ecs-alb-fe' -and $edge.Resources.EcsBeAlb.Properties.Name -ceq 'bdu-ecs-alb-be') 'Dual ECS ALB names'
            Assert-True ($edge.Resources.EcsFeTarget.Properties.Name -ceq 'bdu-ecs-tg-fe' -and $edge.Resources.EcsBeTarget.Properties.Name -ceq 'bdu-ecs-tg-be') 'Dual ECS TG names'
        } else {
            Assert-True (!$edge.Resources.Contains('EcsFeAlb')) 'Unexpected dual ALB'
        }
        $compute=New-Compute $base $repos
        Assert-True ($compute.Resources.Contains('Cluster') -eq ($mode -in 3,4)) 'ECS'
        if ($mode -eq 3) { Assert-True ($compute.Resources.BeService.Properties.ServiceConnectConfiguration.Enabled) 'ServiceConnect' }
        if (Has-Ec2) {
            $be=$utf8.GetString([Convert]::FromBase64String($compute.Resources.BeLaunch.Properties.LaunchTemplateData.UserData))
            $fe=$utf8.GetString([Convert]::FromBase64String($compute.Resources.FeLaunch.Properties.LaunchTemplateData.UserData))
            Assert-True ($be.Contains($state.stacks.database) -and $be.Contains('DB_HOST=$host') -and !$be.Contains('DB_HOST=database')) 'Lazy DB'
            Assert-True (!$fe.Contains('describe-stacks') -and !$fe.Contains('secretsmanager')) 'FE privilege'
            Assert-True ($compute.Resources.BeLaunch.Properties.LaunchTemplateName -ceq 'bdu-lt-be') 'Launch'
        }
        if ($mode -in 2,5) {
            Assert-True ($network.Resources.FeSg.Properties.SecurityGroupIngress.Count -eq 1 -and $network.Resources.BeSg.Properties.SecurityGroupIngress.Count -eq 1) 'Least-privilege SGs without SSH'
            Assert-True ($compute.Resources.FeGroup.Properties.AutoScalingGroupName -ceq 'bdu-asg-fe') 'ASG'
            Assert-True ($compute.Resources.FeGroup.Properties.Tags[0].Value -ceq 'bdu-fe') 'ASG tag'
            Assert-True ($compute.Resources.FePolicy.Type -eq 'AWS::AutoScaling::ScalingPolicy') 'EC2 ASG policy'
        }
        if ($mode -eq 5) {
            $ecsTpl=New-EcsCompute $base $repos
            Assert-True ($ecsTpl.Resources.Contains('Cluster') -and $ecsTpl.Resources.FeService.Properties.LoadBalancers[0].TargetGroupArn -eq $base.EcsFeTarget) 'Dual ECS target group'
            $ecsFeEnv=@{}
            foreach ($e in $ecsTpl.Resources.FeTask.Properties.ContainerDefinitions[0].Environment) { $ecsFeEnv[$e.Name]=$e.Value }
            Assert-True ($ecsFeEnv.BACKEND_URL -eq "http://$($base.EcsBeAlb)") 'Dual ECS FE points to ECS internal ALB'
            Assert-True ($fe.Contains("BACKEND_URL=http://$($base.BeAlb)")) 'Dual EC2 FE points to EC2 internal ALB'
            Assert-True ($ecsTpl.Resources.FePolicy.Type -eq 'AWS::ApplicationAutoScaling::ScalingPolicy') 'Dual ECS scaling policy'
            Assert-True ((Get-Website $base $compute 'ec2') -eq "http://$($base.FeAlb)" -and (Get-Website $base $compute 'ecs') -eq "http://$($base.EcsFeAlb)") 'Dual website URLs'
        }
        Assert-True ((New-Link $base peer '10.200.0.0/16').Resources.Contains('ToAdminB')) 'Route B'
        Assert-True ((New-Link $base peer '10.200.0.0/16').Resources.Contains('Peer')) 'Peering'
        Assert-True ((New-Link $base transit '10.200.0.0/16').Resources.Contains('AppAttach')) 'TGW'
        $c2Peer=New-BranchLink $base peer '10.1.0.0/16' '10.2.0.0/16'
        Assert-True ($c2Peer.Resources.CmVpc.Properties.Tags[0].Value -ceq 'cm-vpc' -and $c2Peer.Resources.DnVpc.Properties.Tags[0].Value -ceq 'dn-vpc') 'Cau 2 VPC names'
        Assert-True ($c2Peer.Resources.CmSub.Properties.CidrBlock -eq '10.1.1.0/24' -and $c2Peer.Resources.DnSub.Properties.CidrBlock -eq '10.2.1.0/24') 'Cau 2 Subnets'
        Assert-True ($c2Peer.Resources.CmPc.Properties.Tags[0].Value -ceq 'cm-pc' -and $c2Peer.Resources.DnPc.Properties.Tags[0].Value -ceq 'dn-pc') 'Cau 2 EC2 names'
        Assert-True ($c2Peer.Resources.CmMain.Type -eq 'AWS::EC2::VPCPeeringConnection' -and $c2Peer.Resources.DnMain.Type -eq 'AWS::EC2::VPCPeeringConnection') 'Cau 2 Peerings'
        Assert-True ($c2Peer.Resources.FeHttpCm.Properties.FromPort -eq $state.plan.frontendPort -and $c2Peer.Resources.FeHttpDn.Properties.FromPort -eq $state.plan.frontendPort) 'Cau 2 FE SG rules'
        $c2Tgw=New-BranchLink $base transit '10.1.0.0/16' '10.2.0.0/16'
        Assert-True ($c2Tgw.Resources.Contains('Transit') -and $c2Tgw.Resources.Contains('MainAttach') -and $c2Tgw.Resources.Contains('CmAttach') -and $c2Tgw.Resources.Contains('DnAttach')) 'Cau 2 TGW'
        if ($mode -eq 2) {
            $topo=Resolve-Topology @{
                ready=$true;summary='Hub admin-vpc'
                vpcs=@(@{name='phcm-vpc';cidr='10.10.0.0/16'},@{name='admin-vpc';cidr='10.20.0.0/16'},@{name='phbt-vpc';cidr='10.30.0.0/16'})
                links=@(@('admin-vpc','bdu-vpc'),@('admin-vpc','phcm-vpc'),@('admin-vpc','phbt-vpc'))
                blocked=@(@('bdu-vpc','phcm-vpc'),@('phcm-vpc','phbt-vpc'))
            } @('172.31.0.0/16')
            foreach ($v in $topo.vpcs) { $v | Add-Member -Force -NotePropertyName keyName -NotePropertyValue "$(($v.name -replace '(?i)-vpc$','').ToLowerInvariant())-key" }
            $multi=New-Topology $base peer $topo
            Assert-True ($multi.Resources.Contains('Vpc0') -and $multi.Resources.Contains('Vpc1') -and $multi.Resources.Contains('Vpc2')) '3 extra VPCs'
            Assert-True ($multi.Resources.Vpc0Probe.Properties.KeyName -eq 'phcm-key' -and $multi.Resources.Vpc1Probe.Properties.KeyName -eq 'admin-key') 'Per-VPC SSH keys'
            Assert-True ($multi.Resources.Vpc0Probe.Properties.Tags[0].Value -eq 'phcm-ec2' -and $multi.Resources.Vpc0Sg.Properties.Tags[0].Value -eq 'phcm-sg') 'Short names strip -vpc'
            Assert-True ($multi.Resources.Vpc0Sg.Properties.SecurityGroupIngress[0].FromPort -eq 22) 'Per-VPC SSH rule'
            Assert-True ($multi.Resources.Contains('Peer0') -and $multi.Resources.Contains('Peer1') -and $multi.Resources.Contains('Peer2') -and !$multi.Resources.Contains('Peer3')) 'Exactly 3 hub-spoke peerings'
            Assert-True ($multi.Outputs.ProbeCount.Value -eq '3' -and $multi.Outputs.Contains('Probe0PubIp')) '3 probe outputs with Public IP'
        }
    }
    Clear-Work
}
Write-Source "$source\backend\Dockerfile" "FROM node:22`nEXPOSE 8010"
Write-Source "$source\frontend\Dockerfile" "FROM nginx`nEXPOSE 8081"
$state.source=$source
Prepare-Source
Assert-True ($state.plan.port -eq 8010 -and $state.plan.frontendPort -eq 8081) 'Dockerfile'
$custom=Join-Path $homeLab 'custom-env'
[void][IO.Directory]::CreateDirectory("$custom\frontend")
[void][IO.Directory]::CreateDirectory("$custom\backend")
Write-Source "$custom\frontend\Dockerfile" "FROM nginx:alpine`nENV UPSTREAM_API_ORIGIN=http://backend:8089`nEXPOSE 80"
Write-Source "$custom\frontend\nginx.conf" "server {`n set `$backend_upstream `${UPSTREAM_API_ORIGIN};`n location /api/ { proxy_pass `$backend_upstream; }`n}"
Write-Source "$custom\frontend\index.html" '<h1>ok</h1>'
Write-Source "$custom\backend\Dockerfile" "FROM python:3.12-slim`nEXPOSE 8000`nCMD [`"uvicorn`",`"main:app`",`"--host`",`"0.0.0.0`",`"--port`",`"8080`"]"
Write-Source "$custom\backend\main.py" @'
import os
APP_MYSQL_HOST = os.getenv("APP_MYSQL_HOST", "127.0.0.1")
APP_MYSQL_PORT = os.getenv("APP_MYSQL_PORT", "3306")
APP_MYSQL_USER = os.getenv("APP_MYSQL_USER", "root")
APP_MYSQL_PASS = os.getenv("APP_MYSQL_PASS", "123")
APP_MYSQL_SCHEMA = os.getenv("APP_MYSQL_SCHEMA", "todo_db")
STORAGE_BUCKET_NAME = os.getenv("STORAGE_BUCKET_NAME", "")
STORAGE_OBJECT_PREFIX = os.getenv("STORAGE_OBJECT_PREFIX", "anh/")
STORAGE_REGION = os.getenv("STORAGE_REGION", "ap-southeast-1")
# /api/health /api/todos /api/images
'@
$state.ai='3'
$state.source=$custom
Clear-Work
[void][IO.Directory]::CreateDirectory($work)
Prepare-Source
Assert-True ($script:sourcePresets.Count -eq 13 -and (Get-SourcePreset 'src1').fePort -eq 4130 -and (Get-SourcePreset 'src1').bePort -eq 7130 -and (Get-SourcePreset 'src13').fePort -eq 4510 -and (Get-SourcePreset 'src13').bePort -eq 7510) '13 source presets'
Assert-True ($state.plan.port -eq 8080) 'CMD port overrides stale EXPOSE'
Assert-True ((Read-Source "$work\r1\be\Dockerfile") -match '--timeout-keep-alive') 'Keep-alive injected for uvicorn'
Assert-True ($state.plan.env.DB_HOST -eq 'APP_MYSQL_HOST' -and $state.plan.env.DB_PASSWORD -eq 'APP_MYSQL_PASS' -and $state.plan.env.DB_NAME -eq 'APP_MYSQL_SCHEMA') 'Custom DB env aliases'
Assert-True ($state.plan.env.S3_BUCKET -eq 'STORAGE_BUCKET_NAME' -and $state.plan.env.S3_PREFIX -eq 'STORAGE_OBJECT_PREFIX' -and $state.plan.env.AWS_REGION -eq 'STORAGE_REGION') 'Custom S3 env aliases'
Assert-True ($state.plan.env.BACKEND_URL -eq 'UPSTREAM_API_ORIGIN') 'Custom FE upstream alias'
$state.source=$source
$script:round=0
function Aws($arguments) {
    if ($arguments[1] -eq 'list-object-versions' -and $script:round++ -eq 0) {
        return @{Versions=@(@{Key="$(Get-Prefix)img";VersionId='v1'});DeleteMarkers=@(@{Key="$(Get-Prefix)img";VersionId='v2'})}
    }
    if ($arguments[1] -notin 'list-object-versions','list-objects-v2') { throw 'Unexpected S3 operation' }
}
function Send-Aws($service,$op,$payload) {
    Assert-True ($op -eq 'delete-objects' -and $payload.Delete.Objects.Count -eq 2) 'Version cleanup'
    $script:deleted=$true
}
Clear-LabImages
Assert-True $script:deleted 'Missed cleanup'
function Aws { return @{Versions=@(@{Key='other/img';VersionId='v1'})} }
Assert-Throws { Clear-LabImages }
function Aws { return @{Stacks=@(@{StackName='wrong'})} }
Assert-Throws { Get-Stack base }
function Aws($arguments) {
    if ($arguments[1] -eq 'head-bucket') {
        if ($script:bucketState -eq 'missing') { throw 's3api head-bucket | 404 Not Found' }
        if ($script:bucketState -eq 'foreign') { throw 's3api head-bucket | 403 Forbidden' }
        return @{}
    }
    if ($arguments[1] -eq 'get-bucket-location') { return @{LocationConstraint=$region} }
    throw 'Unexpected command'
}
function Read-Host { return $script:bucketInput }
$script:bucketInput='0'
Assert-True (!(Select-Bucket 'abcdef1234')) 'Back from bucket'
$script:bucketInput=''
$script:bucketState='missing'
$pickedNew=Select-Bucket 'abcdef1234'
Assert-True ($pickedNew.name -eq 'bdu-lab5-abcdef1234-9012' -and $pickedNew.managed -eq $true) 'Auto-created bucket'
$script:bucketInput='existing-bucket'
$script:bucketState='owned'
$pickedOld=Select-Bucket 'abcdef1234'
Assert-True ($pickedOld.name -eq 'existing-bucket' -and $pickedOld.managed -eq $false) 'Existing bucket'
$state | Add-Member -Force -NotePropertyMembers @{managedBucket=$true;bucket='bdu-lab5-abcdef1234-9012'}
Assert-True ((New-Base).Resources.Contains('StorageBucket')) 'Managed S3 in base'
$state.managedBucket=$false
function Aws($arguments) {
    if ($arguments[1] -eq 'get-caller-identity') { return @{Account='not-the-owner'} }
    throw 'Unexpected call'
}
$state | Add-Member -NotePropertyMembers @{account=$account;region=$region}
Assert-Throws { Remove-Lab }
function Aws($arguments) {
    if ($arguments[1] -eq 'list-object-versions') { return @{} }
    if ($arguments[1] -eq 'describe-load-balancers' -and $script:collision) { return 'bdu-alb-fe' }
    if ($arguments -contains '--query') { return }
    throw 'Unexpected call'
}
function Read-Choice($title,$choices) {
    if ($choices['3']) { return '3' }
    if ($choices['1']) { return '1' }
    return @($choices.Keys)[0]
}
function Get-Networks { return '172.31.0.0/16' }
function Get-Placement { @{db='db.t3.micro';ami='ami-test';zones=@('ap-southeast-1a','ap-southeast-1b')} }
function Select-Bucket { @{name='existing';managed=$false} }
function Select-Media { '' }
function Read-Host($message) {
    if ($message -match 'YES') { return 'YES' }
    if ($message -match 'ZIP') { return $script:source }
    throw 'Unexpected prompt'
}
function Get-PresetZip($presetId) {
    Assert-True ($presetId -eq 'src1') "Unexpected preset $presetId"
    return "$script:source.zip"
}
Assert-True (!(Test-NameConflict (Get-Defaults 2) 2)) 'Unexpected collision'
$script:collision=$true
Assert-True (Test-NameConflict (Get-Defaults 2) 2) 'Existing ALB'
Assert-True (Test-NameConflict (Get-Defaults 5) 5) 'Existing ALB in dual mode'
$script:collision=$false
Assert-True (Start-Lab 4) 'Start lab'
Assert-True ($state.preset.id -eq 'src1' -and $state.ai -eq '3') 'Preset auto flow'
$state.suffix=$true
Assert-True ((Get-Name 'bdu-db') -ceq "bdu-db-$($state.runId)") 'Suffix protection'
$state.suffix=$false
$savedId=$state.runId
$script:created=@{}
function Initialize-KeyPairs { $state.feKeyName='bdu-fe-key'; $state.beKeyName='bdu-be-key' }
function Wait-TemplateReady {}
function New-LabAmis { $state.feAmiId='ami-fe'; $state.beAmiId='ami-be' }
function Start-Stack($part,$template) {
    Assert-True ($template.Resources.Count -gt 0) 'Missing resources'
    if ($script:created[$part]) { return }
    $script:created[$part]=1
    if ($part -eq 'database') { $state.stacks.database='db-stack' }
    if ($part -eq 'template') {
        Assert-True $script:edgeReady 'Missing listener'
        Assert-True (!$script:dbReady) 'Template EC2 must launch before DB'
        $script:launched=$true
    }
    if ($part -eq 'compute') {
        Assert-True $script:edgeReady 'Missing listener'
        Assert-True ($script:dbReady -eq !(Has-Ec2)) 'EC2 must launch before DB, ECS requires the endpoint'
        $script:launched=$true
    }
    if ($part -eq 'ecs') {
        Assert-True $script:edgeReady 'Missing listener for ECS'
        Assert-True $script:dbReady 'ECS requires RDS endpoint'
        $script:ecsLaunched=$true
    }
}
function Wait-Stack($part) {
    if ($part -eq 'registry') { return $repos }
    if ($part -eq 'base') { return $script:base }
    if ($part -eq 'template') { return @{FeTemplate='i-fe';BeTemplate='i-be';FeProfile='FeP';BeProfile='BeP';FePublicIp='1.2.3.4';BePrivateIp='10.0.20.5'} }
    if ($part -eq 'edge') {
        Assert-True $script:created.database 'Database not started alongside ALB'
        $script:edgeReady=$true
        return @{Nat='nat-abc'}
    }
    if ($part -eq 'database') { $script:dbReady=$true; return @{Database='db.example'} }
    return @{}
}
function Remove-Stack($part) { $script:created.Remove($part) }
function Remove-Build { $script:created.Remove('build') }
function Start-Builds {}
function Wait-Builds {
    if (Has-Ec2) { Assert-True $script:launched 'EC2 waited for image' }
    $script:buildRuns++
    if ($script:buildRuns -eq 1) { throw 'Build be: npm error' }
}
function Test-App {
    if (!$script:interrupted) { $script:interrupted=$true; throw 'network interrupted' }
    return 'http://example.com'
}
Assert-Throws { Invoke-Deployment }
Assert-True ($state.retries -eq 1 -and $state.built) 'Build retry'
$state=$null
Assert-True (Select-Lab) 'Resume failed'
Assert-True ($state.runId -eq $savedId) 'Wrong restored run'
Invoke-Deployment
Assert-True ($state.phase -eq 'complete' -and $script:buildRuns -eq 2) 'Unexpected rebuild'
Assert-True (!(Test-Path -LiteralPath $work)) 'Temporary source remains'
foreach ($mode in 1,2,5) {
    Assert-True (Start-Lab $mode) 'EC2/Dual lab'
    $script:dbReady=$false
    $script:edgeReady=$false
    $script:launched=$false
    $script:ecsLaunched=$false
    $script:created=@{}
    Invoke-Deployment
    Assert-True ($script:launched -and $script:dbReady -and $state.phase -eq 'complete') 'EC2 launch order'
    if ($mode -eq 5) {
        Assert-True ($script:ecsLaunched -and $state.ecsUrl -eq "http://$($script:base.EcsFeAlb)") 'Dual ECS launch and URL'
    }
}
function Aws { return @{Account=$account} }
function Read-Host { return 'DELETE' }
function Get-Stack { return $null }
function Clear-LabImages {}
function Remove-LabAmis {}
function Remove-KeyPairs {}
function Remove-Stack($part) { $script:removed+=$part }
$state.feAmiId=''; $state.beAmiId=''; $state.feKeyName=''; $state.beKeyName=''; $state.stacks.template=''
$script:removed=@()
Remove-Lab
Assert-True (($script:removed -join ' ') -eq 'link ecs compute edge database base registry') 'Dual deletion order'
$state.ec2=$true; $state.ecs=$false; $state.mode=2; $state.stacks.ecs=''
foreach ($parallel in $true,$false) {
    $state.parallel=$parallel
    $script:removed=@()
    Remove-Lab
    $expected=if ($parallel) { 'link compute edge database base registry' } else { 'link compute base registry' }
    Assert-True (($script:removed -join ' ') -eq $expected) 'Deletion order'
}
Write-Output 'Offline checks passed'
