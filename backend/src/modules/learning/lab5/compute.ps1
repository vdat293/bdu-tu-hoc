function Get-AppEnv($tier,$base,$runtime='') {
    $p=$state.plan
    if ($tier -eq 'Fe') {
        $beAlb=if ($runtime -eq 'ecs' -and (Is-Dual)) { $base.EcsBeAlb } else { $base.BeAlb }
        $url=if ($state.alb) { "http://$beAlb" }
             elseif ($state.ecs) { "http://backend:$($p.port)" }
             else { "http://$($state.config.Cidr.Split('.')[0]).$($state.config.Cidr.Split('.')[1]).20.10:$($p.port)" }
        $values=@{BACKEND_URL=$url}
    } else {
        $values=@{DB_HOST=$base.Database;DB_NAME='todo_db';DB_PORT='3306';DB_USER='bduadmin'
            S3_BUCKET=$state.bucket;S3_PREFIX=(Get-Prefix);AWS_REGION=$region;AWS_DEFAULT_REGION=$region;PORT=[string]$p.port}
    }
    foreach ($k in @($values.Keys)) {
        $alias=$p.env.$k
        if ($alias -and $alias -cne $k) { $values[$alias]=$values[$k] }
    }
    return $values
}
function Get-StorageRules {
    $arn="arn:aws:s3:::$($state.bucket)"
    $prefix=Get-Prefix
    $list=Allow s3:ListBucket $arn
    $list.Condition=@{StringLike=@{'s3:prefix'="$prefix*"}}
    $list
    Allow 's3:GetObject','s3:PutObject','s3:DeleteObject' "$arn/$prefix*"
}
function Add-Scaling($tier,$svc,$runtime='') {
    $isEcs=if ($runtime) { $runtime -eq 'ecs' } else { $state.ecs }
    if ($isEcs) {
        Resource "${tier}Scale" ApplicationAutoScaling::ScalableTarget @{
            MaxCapacity=4;MinCapacity=1;ServiceNamespace='ecs';ScalableDimension='ecs:service:DesiredCount'
            ResourceId=@{'Fn::Join'=@('/',@('service',(Ref Cluster),(Attr $svc Name)))}
            RoleARN=@{'Fn::Sub'='arn:aws:iam::${AWS::AccountId}:role/aws-service-role/ecs.application-autoscaling.amazonaws.com/AWSServiceRoleForApplicationAutoScaling_ECSService'}
        }
        Resource "${tier}Policy" ApplicationAutoScaling::ScalingPolicy @{
            ScalingTargetId=(Ref "${tier}Scale");PolicyName="cpu-$tier";PolicyType='TargetTrackingScaling'
            TargetTrackingScalingPolicyConfiguration=@{TargetValue=60;PredefinedMetricSpecification=@{PredefinedMetricType='ECSServiceAverageCPUUtilization'}}
        }
    } else {
        Resource "${tier}Policy" AutoScaling::ScalingPolicy @{
            AutoScalingGroupName=(Ref $svc);PolicyType='TargetTrackingScaling'
            TargetTrackingConfiguration=@{TargetValue=60;PredefinedMetricSpecification=@{PredefinedMetricType='ASGAverageCPUUtilization'}}
        }
    }
}
function Add-Fargate($base,$repos) {
    $p=$state.plan
    Resource Cluster ECS::Cluster @{ClusterName=(Get-Name $state.config.Cluster -Unique)}
    Output Cluster (Ref Cluster)
    Resource Logs Logs::LogGroup @{RetentionInDays=3}
    Output Logs (Ref Logs)
    Add-Role Execution ecs-tasks @((Allow secretsmanager:GetSecretValue $base.Password)) @('arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy')
    Add-Role Storage ecs-tasks @(Get-StorageRules)
    if (!$state.alb) {
        Resource Namespace ServiceDiscovery::HttpNamespace @{Name="bdu-$($state.runId)"}
    }
    foreach ($tier in 'Be','Fe') {
        $fe=$tier -eq 'Fe'
        $port=if ($fe) { $p.frontendPort } else { $p.port }
        $values=Get-AppEnv $tier $base 'ecs'
        $envList=foreach ($k in $values.Keys) { @{Name=$k;Value=$values[$k]} }
        $container=@{
            Name=$tier;Essential=$true;Image="$($repos.$tier):$($state.revision)"
            PortMappings=@(@{Name='http';ContainerPort=$port;Protocol='tcp';AppProtocol='http'})
            Environment=@($envList);LogConfiguration=@{LogDriver='awslogs';Options=@{
                'awslogs-group'=(Ref Logs);'awslogs-region'=$region;'awslogs-stream-prefix'=$tier
            }}
        }
        $task=@{Cpu='512';Memory='1024';NetworkMode='awsvpc';RequiresCompatibilities=@('FARGATE')
            ExecutionRoleArn=(Attr Execution Arn);ContainerDefinitions=@($container)}
        if (!$fe) {
            $task.TaskRoleArn=Attr Storage Arn
            $container.Secrets=@(@{Name='DB_PASSWORD';ValueFrom=$base.Password})
            if ($p.env.DB_PASSWORD -and $p.env.DB_PASSWORD -ne 'DB_PASSWORD') {
                $container.Secrets+=@{Name=$p.env.DB_PASSWORD;ValueFrom=$base.Password}
            }
        }
        Resource "${tier}Task" ECS::TaskDefinition $task
        $net=@{AssignPublicIp='DISABLED';SecurityGroups=@($base."${tier}Sg");Subnets=@($base."${tier}A",$base."${tier}B")}
        $svc=@{Cluster=(Ref Cluster);TaskDefinition=(Ref "${tier}Task");DesiredCount=1;LaunchType='FARGATE'
            NetworkConfiguration=@{AwsvpcConfiguration=$net}
            DeploymentConfiguration=@{DeploymentCircuitBreaker=@{Enable=$true;Rollback=$true}}}
        $deps=@()
        if ($state.alb) {
            $tgKey=if (Is-Dual) { "Ecs${tier}Target" } else { "${tier}Target" }
            $svc.LoadBalancers=@(@{ContainerName=$tier;ContainerPort=$port;TargetGroupArn=$base.$tgKey})
            $svc.HealthCheckGracePeriodSeconds=90
        } else {
            $connect=@{Enabled=$true;Namespace=(Attr Namespace Arn)}
            if ($fe) {
                $net.Subnets=@($base.PublicA,$base.PublicB)
                $net.AssignPublicIp='ENABLED'
                $deps=@('BeService')
            } else {
                $connect.Services=@(@{PortName='http';ClientAliases=@(@{DnsName='backend';Port=$port})})
            }
            $svc.ServiceConnectConfiguration=$connect
        }
        Resource "${tier}Service" ECS::Service $svc $deps
        Output "${tier}Service" (Attr "${tier}Service" Name)
        if ($state.alb) { Add-Scaling $tier "${tier}Service" 'ecs' }
    }
}
function Add-Ec2Roles($base,$repos) {
    foreach ($tier in 'Be','Fe') {
        $fe=$tier -eq 'Fe'
        $statements=@(
            (Allow ecr:GetAuthorizationToken '*')
            (Allow 'ecr:BatchGetImage','ecr:GetDownloadUrlForLayer','ecr:BatchCheckLayerAvailability' $repos."${tier}Arn")
        )
        if (!$fe) {
            $statements+=@(Get-StorageRules)
            if ($state.parallel) {
                $statements+=(Allow cloudformation:DescribeStacks $state.stacks.database)
            }
            $statements+=(Allow secretsmanager:GetSecretValue $base.Password)
        }
        Add-Role "${tier}Role" ec2 $statements @('arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore')
        if ($state.parallel) { $t.Resources["${tier}Role"].Properties.RoleName=Get-Name "bdu-$tier-role" }
        Resource "${tier}Profile" IAM::InstanceProfile @{Roles=@((Ref "${tier}Role"))}
    }
}
function New-BootstrapUserData($tier,$base,$repos) {
    $p=$state.plan
    $fe=$tier -eq 'Fe'
    $port=if ($fe) { $p.frontendPort } else { $p.port }
    $password=''
    $endpoint=''
    if (!$fe) {
        if ($state.parallel) {
            $endpoint=@'
# This stack exposes only the database endpoint. Never log credentials.
for i in {1..240}; do
    host=$(aws cloudformation describe-stacks --stack-name '__STACK__' --query 'Stacks[0].Outputs[?OutputKey==`Database`].OutputValue | [0]' --output text) || host=''
    if [[ -n "$host" && "$host" != None ]]; then break; fi
    sleep 10
done
[[ -n "$host" && "$host" != None ]] || exit 1
'@
            $endpoint=$endpoint.Replace('__STACK__',$state.stacks.database)
        }
        $password='pw=$(aws secretsmanager get-secret-value --secret-id '+$base.Password+' --query SecretString --output text)'
        $password+='; echo "DB_PASSWORD=$pw" >> /etc/bdu.env'
        if ($p.env.DB_PASSWORD -and $p.env.DB_PASSWORD -ne 'DB_PASSWORD') {
            $password+='; echo "'+$p.env.DB_PASSWORD+'=$pw" >> /etc/bdu.env'
        }
    }
    $values=Get-AppEnv $tier $base 'ec2'
    if ($endpoint) {
        foreach ($k in @('DB_HOST',$p.env.DB_HOST) | Select-Object -Unique) {
            if (!$k) { continue }
            $values.Remove($k)
            $endpoint+="`n"+'echo "'+$k+'=$host" >> /etc/bdu.env'
        }
    }
    $lines=foreach ($k in $values.Keys) { "$k=$($values[$k])" }
    $repo=$repos.$tier
    $script=@"
#!/bin/bash
set -euo pipefail
export AWS_DEFAULT_REGION=$region
export DEBIAN_FRONTEND=noninteractive
umask 077
for i in {1..12}; do apt-get update -y && apt-get install -y docker.io curl unzip && break; sleep 10; done
if ! command -v aws >/dev/null 2>&1; then
    curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/awscliv2.zip
    unzip -q /tmp/awscliv2.zip -d /tmp && /tmp/aws/install && rm -rf /tmp/aws /tmp/awscliv2.zip
fi
usermod -aG docker ubuntu || true
systemctl enable --now docker
cat >/etc/bdu.env <<'ENV'
$($lines -join "`n")
ENV
aws ecr get-login-password | docker login --username AWS --password-stdin $($repo.Split('/')[0])
for i in {1..120}; do
    docker pull ${repo}:$($state.revision) && break
    sleep 10
done
docker image inspect ${repo}:$($state.revision) >/dev/null
docker logout $($repo.Split('/')[0])
$endpoint
$password
docker run -d --restart always --name app --env-file /etc/bdu.env -p ${port}:$port ${repo}:$($state.revision)
"@
    [Convert]::ToBase64String($utf8.GetBytes($script.Replace("`r",'')))
}
function New-TemplateInstances($base,$repos) {
    $t=New-Template 'INF1003 persistent FE and BE template EC2 instances for SSH, SSM, and AMI creation'
    Add-Ec2Roles $base $repos
    foreach ($tier in 'Be','Fe') {
        $fe=$tier -eq 'Fe'
        $keyName=if ($fe) { $state.feKeyName } else { $state.beKeyName }
        $nic=@{DeviceIndex='0';AssociatePublicIpAddress=$fe;SubnetId=$(if ($fe) { $base.PublicA } else { $base.BeA });GroupSet=@($base."${tier}Sg")}
        $props=@{
            ImageId=$state.ami;InstanceType='t3.micro';IamInstanceProfile=(Ref "${tier}Profile")
            NetworkInterfaces=@($nic);UserData=(New-BootstrapUserData $tier $base $repos)
            Tags=(Tags "bdu-$($tier.ToLowerInvariant())-ec2")
        }
        if ($keyName) { $props.KeyName=$keyName }
        Resource "${tier}Template" EC2::Instance $props
        Output "${tier}Template" (Ref "${tier}Template")
        Output "${tier}Profile" (Ref "${tier}Profile")
        if ($fe) { Output FePublicIp (Attr "${tier}Template" PublicIp) }
        else { Output BePrivateIp (Attr "${tier}Template" PrivateIp) }
    }
    return $t
}
function Add-Instances($base,$repos,$tpl=$null) {
    $useAmi=$state.alb -and $tpl -and $state.feAmiId -and $state.beAmiId
    if (!$useAmi) { Add-Ec2Roles $base $repos }
    foreach ($tier in 'Be','Fe') {
        $fe=$tier -eq 'Fe'
        $keyName=if ($fe) { $state.feKeyName } else { $state.beKeyName }
        $profileRef=if ($useAmi) { $tpl."${tier}Profile" } else { Ref "${tier}Profile" }
        $imageId=if ($useAmi) { if ($fe) { $state.feAmiId } else { $state.beAmiId } } else { $state.ami }
        $nic=@{DeviceIndex=0;AssociatePublicIpAddress=($fe -and !$state.alb);Groups=@($base."${tier}Sg")}
        if (!$state.alb) {
            if ($fe) { $nic.SubnetId=$base.PublicA }
            else {
                $nic.SubnetId=$base.BeA
                $nic.PrivateIpAddress=($state.config.Cidr -replace '\.0\.0/16$','.20.10')
            }
        }
        $instanceName=if ($state.parallel) { $state.config."${tier}Ec2" } else { "$($state.config.Ec2)-$tier" }
        $data=@{ImageId=$imageId;InstanceType='t3.micro';IamInstanceProfile=@{Name=$profileRef}
            MetadataOptions=@{HttpTokens='required';HttpPutResponseHopLimit=2}
            NetworkInterfaces=@($nic)
            TagSpecifications=@(@{ResourceType='instance';Tags=(Tags $instanceName)})}
        if ($keyName) { $data.KeyName=$keyName }
        if (!$useAmi) { $data.UserData=New-BootstrapUserData $tier $base $repos }
        else {
            $bootScript="#!/bin/bash`nset -eu`nsystemctl enable --now docker`ndocker start app || true`n"
            $data.UserData=[Convert]::ToBase64String($utf8.GetBytes($bootScript))
        }
        Resource "${tier}Launch" EC2::LaunchTemplate @{LaunchTemplateData=$data}
        if ($state.parallel) {
            $t.Resources["${tier}Launch"].Properties.LaunchTemplateName=Get-Name "$($state.config.Launch)-$tier"
            $t.Resources["${tier}Launch"].Metadata=@{'com.aws.cloudformation.Context'=@{
                why='Bootstrap EC2 from baked AMI or during CodeBuild and RDS creation';must=@('Only the backend can read the database stack and secret')
            }}
        }
        $lt=@{LaunchTemplateId=(Ref "${tier}Launch");Version=(Attr "${tier}Launch" LatestVersionNumber)}
        if ($state.alb) {
            Resource "${tier}Group" AutoScaling::AutoScalingGroup @{
                AutoScalingGroupName=(Get-Name "$($state.config.Asg)-$tier");LaunchTemplate=$lt
                VPCZoneIdentifier=@($base."${tier}A",$base."${tier}B");MinSize='2';MaxSize='4';DesiredCapacity='2'
                TargetGroupARNs=@($base."${tier}Target");HealthCheckType='ELB';HealthCheckGracePeriod=1800
                Tags=@(@{Key='Name';Value=$instanceName;PropagateAtLaunch=$true})
            }
            Add-Scaling $tier "${tier}Group" 'ec2'
            Output "${tier}Group" (Ref "${tier}Group")
        } else {
            Resource "${tier}Instance" EC2::Instance @{LaunchTemplate=$lt}
            Output "${tier}Instance" (Ref "${tier}Instance")
        }
    }
}
function New-Compute($base,$repos,$tpl=$null) {
    $t=New-Template 'INF1003 frontend and backend using private images from the lab registry'
    if (Has-Ec2) { Add-Instances $base $repos $tpl } else { Add-Fargate $base $repos }
    return $t
}
function New-EcsCompute($base,$repos) {
    $t=New-Template 'INF1003 ECS Fargate frontend and backend using private images from the lab registry'
    Add-Fargate $base $repos
    return $t
}
