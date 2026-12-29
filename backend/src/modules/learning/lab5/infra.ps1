function New-Registry {
    $t=New-Template
    foreach ($tier in 'fe','be') {
        Resource $tier ECR::Repository @{RepositoryName=(Get-Name "$($state.config.Registry)-$tier" -Unique);EmptyOnDelete=$true;ImageTagMutability='IMMUTABLE'}
        Output $tier (Attr $tier RepositoryUri)
        Output "${tier}Arn" (Attr $tier Arn)
    }
    return $t
}
function New-Build($repos) {
    $t=New-Template
    Resource Stage S3::Bucket @{
        PublicAccessBlockConfiguration=@{BlockPublicAcls=$true;IgnorePublicAcls=$true;BlockPublicPolicy=$true;RestrictPublicBuckets=$true}
        BucketEncryption=@{ServerSideEncryptionConfiguration=@(@{ServerSideEncryptionByDefault=@{SSEAlgorithm='AES256'}})}
    }
    Resource Logs Logs::LogGroup @{RetentionInDays=1}
    Add-Role Builder codebuild @(
        (Allow 'logs:CreateLogStream','logs:PutLogEvents' (Attr Logs Arn))
        (Allow 's3:GetObject','s3:GetObjectVersion' @{'Fn::Sub'='${Stage.Arn}/source.zip'})
        (Allow 's3:GetBucketLocation','s3:GetBucketAcl' (Attr Stage Arn))
        (Allow 'ecr:GetAuthorizationToken' '*')
        (Allow 'ecr:BatchCheckLayerAvailability','ecr:InitiateLayerUpload','ecr:UploadLayerPart','ecr:CompleteLayerUpload','ecr:PutImage' @($repos.feArn,$repos.beArn))
    )
    $spec=@'
version: 0.2
phases:
  build:
    commands:
      - set -eu
      - aws ecr get-login-password | docker login --username AWS --password-stdin "${REPO%%/*}"
      - docker build --platform linux/amd64 -f "$TIER/Dockerfile" -t "$REPO:$REVISION" "$TIER"
      - docker push "$REPO:$REVISION"
'@
    Resource Project CodeBuild::Project @{
        ServiceRole=(Attr Builder Arn);TimeoutInMinutes=15
        Artifacts=@{Type='NO_ARTIFACTS'}
        Environment=@{Type='LINUX_CONTAINER';ComputeType='BUILD_GENERAL1_SMALL';PrivilegedMode=$true;Image='aws/codebuild/standard:7.0'}
        Source=@{Type='S3';Location=@{'Fn::Sub'='${Stage}/source.zip'};BuildSpec=$spec.Replace("`r",'')}
        LogsConfig=@{CloudWatchLogs=@{Status='ENABLED';GroupName=(Ref Logs)}}
    }
    Output Project (Ref Project)
    Output Stage (Ref Stage)
    Output Logs (Ref Logs)
    return $t
}
function Add-Internet($vpc,$table) {
    $gatewayName=if ($t.Resources.Contains('Admin')) { 'bdu-admin-igw' } else { 'bdu-igw' }
    Resource Gateway EC2::InternetGateway @{Tags=(Tags $gatewayName)}
    Resource Link EC2::VPCGatewayAttachment @{VpcId=$vpc;InternetGatewayId=(Ref Gateway)}
    Resource Internet EC2::Route @{RouteTableId=$table;DestinationCidrBlock='0.0.0.0/0';GatewayId=(Ref Gateway)} Link
}
function New-Base {
    $t=New-Template 'INF1003 network and credentials shared by independent database and application stacks'
    $c=$state.config
    $p=$state.plan
    Resource Vpc EC2::VPC @{CidrBlock=$c.Cidr;EnableDnsSupport=$true;EnableDnsHostnames=$true;Tags=(Tags $c.Vpc)}
    $tables=@{PublicTable='bdu-rt-public';AppTable='bdu-rt-private-a';AppTableB='bdu-rt-private-b';DataTable='bdu-rt-db'}
    foreach ($table in $tables.Keys) {
        Resource $table EC2::RouteTable @{VpcId=(Ref Vpc);Tags=(Tags $tables[$table])}
    }
    Add-Internet (Ref Vpc) (Ref PublicTable)
    foreach ($tier in 'Public','Fe','Be','Data') {
        $table=@{Public='PublicTable';Fe='AppTable';Be='AppTable';Data='DataTable'}[$tier]
        foreach ($z in 'A','B') {
            if ($table -eq 'AppTable' -and $z -eq 'B') { $table='AppTableB' }
            $n="$tier$z"
            Resource $n EC2::Subnet @{
                VpcId=(Ref Vpc);CidrBlock=(Get-Subnet $c.Cidr $tier $z);Tags=(Tags $c.$n)
                AvailabilityZone=$state.zones[[int]($z -eq 'B')]
            }
            Resource "${n}Assoc" EC2::SubnetRouteTableAssociation @{SubnetId=(Ref $n);RouteTableId=(Ref $table)}
            Output $n (Ref $n)
        }
    }
    $names=@{FeSg='fe';BeSg='be';DbSg='db';FeAlbSg='public-alb';BeAlbSg='internal-alb'}
    $ports=[ordered]@{}
    if ($state.alb) { $ports.FeAlbSg=80 }
    $ports.FeSg=$p.frontendPort
    if ($state.alb) { $ports.BeAlbSg=80 }
    $ports.BeSg=$p.port
    $ports.DbSg=3306
    $previous=$null
    foreach ($sg in $ports.Keys) {
        $rule=@{IpProtocol='tcp';FromPort=$ports[$sg];ToPort=$ports[$sg]}
        if ($previous) { $rule.SourceSecurityGroupId=Attr $previous GroupId } else { $rule.CidrIp='0.0.0.0/0' }
        $name="$($c.Security)-$($names[$sg])"
        Resource $sg EC2::SecurityGroup @{GroupName=$name;GroupDescription=$name;VpcId=(Ref Vpc);SecurityGroupIngress=@($rule);Tags=(Tags $name)}
        Output $sg (Ref $sg)
        $previous=$sg
    }
    foreach ($key in 'Vpc','PublicTable','AppTable','AppTableB') { Output $key (Ref $key) }
    if ($state.managedBucket) {
        Resource StorageBucket S3::Bucket @{
            BucketName=$state.bucket
            PublicAccessBlockConfiguration=@{BlockPublicAcls=$true;IgnorePublicAcls=$true;BlockPublicPolicy=$true;RestrictPublicBuckets=$true}
            BucketEncryption=@{ServerSideEncryptionConfiguration=@(@{ServerSideEncryptionByDefault=@{SSEAlgorithm='AES256'}})}
            Tags=(Tags $state.bucket)
        }
        $t.Resources.StorageBucket.DeletionPolicy='Delete'
        $t.Resources.StorageBucket.UpdateReplacePolicy='Delete'
        Output Bucket (Ref StorageBucket)
    }
    Resource Password SecretsManager::Secret @{GenerateSecretString=@{ExcludePunctuation=$true;PasswordLength=32}}
    Output Password (Ref Password)
    return $t
}
function New-Database($base) {
    $t=New-Template 'Disposable private MySQL for INF1003, independent of load balancers and EC2'
    $c=$state.config
    Resource DbNets RDS::DBSubnetGroup @{DBSubnetGroupName=(Get-Name "$($c.Db)-subgr");DBSubnetGroupDescription='BDU private';SubnetIds=@($base.DataA,$base.DataB)}
    Resource Database RDS::DBInstance @{
        DBInstanceIdentifier=(Get-Name $c.Db);Engine='mysql';DBInstanceClass=$state.dbClass;AllocatedStorage='20'
        StorageEncrypted=$true;PubliclyAccessible=$false;BackupRetentionPeriod=0;DeleteAutomatedBackups=$true
        DBName='todo_db';MasterUsername='bduadmin';MasterUserPassword="{{resolve:secretsmanager:$($base.Password):SecretString}}"
        DBSubnetGroupName=(Ref DbNets);VPCSecurityGroups=@($base.DbSg)
    }
    $t.Resources.Database.DeletionPolicy='Delete'
    $t.Resources.Database.UpdateReplacePolicy='Delete'
    $t.Resources.Database.Metadata=@{'com.aws.cloudformation.Context'=@{
        why='Ephemeral student lab';must=@('Private DB subnets only','Delete without a final snapshot on confirmed cleanup')
    }}
    Output Database (Attr Database Endpoint.Address)
    return $t
}
function New-Edge($base) {
    $t=New-Template 'INF1003 outbound route and optional public and internal load balancers'
    $c=$state.config
    $p=$state.plan
    Resource Eip EC2::EIP @{Domain='vpc';Tags=(Tags 'bdu-nat-a')}
    Resource Nat EC2::NatGateway @{SubnetId=$base.PublicA;AllocationId=(Attr Eip AllocationId);Tags=(Tags 'bdu-nat-a')}
    foreach ($z in 'A','B') {
        $table=if ($z -eq 'A') { $base.AppTable } else { $base.AppTableB }
        Resource "Outbound$z" EC2::Route @{RouteTableId=$table;DestinationCidrBlock='0.0.0.0/0';NatGatewayId=(Ref Nat)}
    }
    Output Nat (Ref Nat)
    if ($state.alb) {
        $groups=@(@{prefix='';alb=$c.Alb;target=$c.Target;type=$(if (Has-Ec2) { 'instance' } else { 'ip' })})
        if (Is-Dual) {
            $groups+=@{prefix='Ecs';alb=$c.EcsAlb;target=$c.EcsTarget;type='ip'}
        }
        foreach ($g in $groups) {
            $pre=$g.prefix
            foreach ($tier in 'Fe','Be') {
                $fe=$tier -eq 'Fe'
                $subnets=if ($fe) { $base.PublicA,$base.PublicB } else { $base.BeA,$base.BeB }
                $scheme=if ($fe) { 'internet-facing' } else { 'internal' }
                $alb="${pre}${tier}Alb"
                $tg="${pre}${tier}Target"
                Resource $alb ElasticLoadBalancingV2::LoadBalancer @{
                    Name=(Get-Name "$($g.alb)-$tier");Scheme=$scheme;Type='application'
                    Subnets=$subnets;SecurityGroups=@($base."${tier}AlbSg")
                }
                $path=if ($fe) { '/' } else { $p.health }
                Resource $tg ElasticLoadBalancingV2::TargetGroup @{
                    Name=(Get-Name "$($g.target)-$tier");TargetType=$g.type
                    Port=$(if ($fe) { $p.frontendPort } else { $p.port });Protocol='HTTP';VpcId=$base.Vpc;HealthCheckPath=$path
                    HealthyThresholdCount=2;HealthCheckIntervalSeconds=10;Matcher=@{HttpCode='200-399'}
                    TargetGroupAttributes=@(@{Key='deregistration_delay.timeout_seconds';Value='15'})
                }
                Resource "${pre}${tier}Listener" ElasticLoadBalancingV2::Listener @{
                    LoadBalancerArn=(Ref $alb);Protocol='HTTP';Port=80
                    DefaultActions=@(@{Type='forward';TargetGroupArn=(Ref $tg)})
                }
                Output $tg (Ref $tg)
                Output $alb (Attr $alb DNSName)
            }
        }
    }
    return $t
}
