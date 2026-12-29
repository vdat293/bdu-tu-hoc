$script:sourcePresets=@(
    @{id='src1';fePort=4130;bePort=7130;theme='Bản 1 (Emerald)';hasKeepAlive=$true}
    @{id='src2';fePort=4240;bePort=7240;theme='Bản 2 (Violet)';hasKeepAlive=$true}
    @{id='src3';fePort=4350;bePort=7350;theme='Bản 3 (Crimson)';hasKeepAlive=$true}
    @{id='src4';fePort=4470;bePort=7470;theme='Bản 4 (Teal)';hasKeepAlive=$true}
    @{id='src5';fePort=4580;bePort=7580;theme='Bản 5 (Graphite)';hasKeepAlive=$true}
    @{id='src6';fePort=4620;bePort=7620;theme='Bản 6 (Indigo)';hasKeepAlive=$true}
    @{id='src7';fePort=4710;bePort=7710;theme='Bản 7';hasKeepAlive=$false}
    @{id='src8';fePort=4830;bePort=7830;theme='Bản 8';hasKeepAlive=$false}
    @{id='src9';fePort=4940;bePort=7940;theme='Bản 9';hasKeepAlive=$false}
    @{id='src10';fePort=4160;bePort=7160;theme='Bản 10';hasKeepAlive=$false}
    @{id='src11';fePort=4270;bePort=7270;theme='Bản 11';hasKeepAlive=$false}
    @{id='src12';fePort=4390;bePort=7390;theme='Bản 12';hasKeepAlive=$false}
    @{id='src13';fePort=4510;bePort=7510;theme='Bản 13';hasKeepAlive=$false}
)
function Get-SourcePreset($id) {
    $script:sourcePresets | Where-Object { $_.id -eq $id } | Select-Object -First 1
}
function Get-PresetZip($presetId) {
    $cacheDir=Join-Path $homeLab 'presets'
    [void][IO.Directory]::CreateDirectory($cacheDir)
    $dest=Join-Path $cacheDir "$presetId.zip"
    if ([IO.File]::Exists($dest) -and (Get-Item -LiteralPath $dest).Length -gt 1024) { return $dest }
    Write-Stage "Đang tải mã nguồn $presetId từ BDU…"
    $tmp="$dest.$([guid]::NewGuid()).tmp"
    try {
        Invoke-WebRequest -UseBasicParsing -Uri "$remoteApi/presets/$presetId" -Headers @{Authorization="Bearer $updateTicket"} -OutFile $tmp -TimeoutSec 60 -MaximumRedirection 0
        if (!(Test-Path -LiteralPath $tmp) -or (Get-Item -LiteralPath $tmp).Length -lt 1024) { throw "Gói $presetId tải về không hợp lệ." }
        if ([IO.File]::Exists($dest)) { [IO.File]::Replace($tmp,$dest,$null) } else { [IO.File]::Move($tmp,$dest) }
        return $dest
    } finally { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
}
function Skip-File($name) {
    $name -match '^(?:\.|node_modules$|venv$|__pycache__$|credentials|secrets?|id_rsa|id_ed25519|awsconfig|service[-_]?account)|\.(?:pem|key|pfx|p12|crt|env|log|zip|sqlite|db|bat|ps1)$'
}
function Copy-Tree($from,$to) {
    [void][IO.Directory]::CreateDirectory($to)
    foreach ($item in Get-ChildItem -Force -LiteralPath $from) {
        if ((Skip-File $item.Name) -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
        $dest=Join-Path $to $item.Name
        if ($item.PSIsContainer) { Copy-Tree $item.FullName $dest }
        else { [IO.File]::Copy($item.FullName,$dest) }
    }
}
function Expand-Source($path,$dest) {
    $item=Get-Item -LiteralPath $path
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Chọn thư mục thực.' }
    if ($item.PSIsContainer) {
        if ($dest.StartsWith($item.FullName.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Không chọn thư mục cha của nơi lưu lab.' }
        Copy-Tree $path $dest
        return
    }
    if ($item.Extension -ne '.zip') { throw 'Chọn thư mục hoặc ZIP.' }
    $zip=[IO.Compression.ZipFile]::OpenRead($item.FullName)
    try {
        $total=0L
        if ($zip.Entries.Count -gt 50000) { throw 'ZIP có quá nhiều file.' }
        foreach ($e in $zip.Entries) {
            $rel=$e.FullName.Replace('/','\')
            if ($rel -match '(^\\|:|(^|\\)\.\.(\\|$))') { throw 'Đường dẫn ZIP không an toàn.' }
            if (!$e.Name -or @($rel.Split('\') | Where-Object { Skip-File $_ }).Count) { continue }
            $file=[IO.Path]::GetFullPath((Join-Path $dest $rel))
            $total+=$e.Length
            if (!$file.StartsWith("$dest\",[StringComparison]::OrdinalIgnoreCase) -or $total -gt 512MB) { throw 'ZIP vượt giới hạn 512 MB hoặc đường dẫn không hợp lệ.' }
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file))
            [IO.Compression.ZipFileExtensions]::ExtractToFile($e,$file)
        }
    } finally { $zip.Dispose() }
}
function Hide-Secrets($text) {
    $text=$text -replace '(?is)-----BEGIN .*?PRIVATE KEY-----.*?-----END .*?PRIVATE KEY-----','[hidden]'
    $text=$text -replace '(?im)^.*(?:password|passwd|secret|credential|api[_-]?key|access[_-]?key|bearer |token|private[_-]?key|authorization|mysql\S*://|[A-Z0-9_]+_PWD|sk-[a-z0-9]+|(?:AKIA|ASIA)[0-9A-Z]{16}).*$','[hidden]'
    $text -replace '[A-Za-z0-9+/=_-]{40,}','[hidden]'
}
function Read-Evidence($dir) {
    $builder=New-Object Text.StringBuilder
    $files=Get-ChildItem -LiteralPath $dir -Recurse -File | Where-Object {
        $_.Length -lt 512KB -and $_.Name -match '^(Dockerfile|package\.json|requirements\.txt|.*compose\.ya?ml|nginx\.conf|.*\.(py|js|ts|jsx|tsx|sh|conf|json|ya?ml|toml|ini|cfg|sql|html))$'
    } | Sort-Object @{Expression={
        if ($_.Name -match '^(Dockerfile|.*compose\.ya?ml|nginx\.conf|requirements\.txt|package\.json)$|\.sh$') { 0 }
        elseif ($_.Extension -in '.py','.js','.ts','.jsx','.tsx','.conf','.json','.yml','.yaml','.toml','.ini','.cfg','.sql') { 1 }
        else { 2 }
    }},FullName
    foreach ($f in $files) {
        $rel=$f.FullName.Substring($dir.Length+1).Replace('\','/')
        $content=[IO.File]::ReadAllText($f.FullName)
        [void]$builder.AppendLine("=== $rel ===")
        [void]$builder.AppendLine($content)
        if ($builder.Length -gt 44000) { break }
    }
    $text=Hide-Secrets $builder.ToString()
    $text.Substring(0,[math]::Min(44000,$text.Length))
}
function Invoke-JsonPost($uri,$body,$key='') {
    $headers=@{}
    if ($key) { $headers.Authorization="Bearer $key" }
    $data=$utf8.GetBytes((ConvertTo-Json $body -Depth 10 -Compress))
    Invoke-RestMethod -Method Post -Uri $uri -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $data -MaximumRedirection 0 -TimeoutSec 65
}
function Get-Advice($text,$task='source') {
    if ($state.ai -eq '3' -and $task -eq 'source') { return }
    $modeAi=if ($state.ai -in '1','2') { $state.ai } else { '1' }
    try {
        if ($modeAi -eq '1') {
            if (!$script:access) {
                $pair=(Invoke-JsonPost "$remoteApi/device" @{}).data
                if ($pair.code -cnotmatch '^[A-F0-9]{10}$') { throw 'Mã thiết bị không hợp lệ' }
                Write-Host "Xác nhận mã $($pair.code) trên trình duyệt · $origin"
                Start-Process "$origin/learning/INF1003/guides/bai-5?device=$($pair.code)"
                for ($i=0;$i -lt 58;$i++) {
                    Wait-Refresh 5 'Chờ xác nhận trên trình duyệt'
                    $script:access=(Invoke-JsonPost "$remoteApi/token" @{} $pair.device).data.token
                    if ($script:access) { break }
                }
                if (!$script:access) { throw 'Chưa xác nhận.' }
            }
            $payload=if ($task -eq 'network') { @{evidence=$text;task='network'} } else { @{evidence=$text} }
            return (Invoke-JsonPost "$remoteApi/analyze" $payload $script:access).data
        }
        if (!$script:personal) { $script:personal=Read-Host 'API key DeepSeek cá nhân' -AsSecureString }
        $key=[Net.NetworkCredential]::new('',$script:personal).Password
        if (!$key) { throw 'Thiếu key.' }
        $sys=if ($task -eq 'network') { $networkPromptText } else { $promptText }
        $body=@{model='deepseek-flash';max_tokens=1200;thinking=@{type='disabled'};response_format=@{type='json_object'}
            messages=@(@{role='system';content=$sys},@{role='user';content=$text})}
        $resp=Invoke-JsonPost 'https://api.deepseek.com/chat/completions' $body $key
        return ConvertFrom-Json -InputObject $resp.choices[0].message.content
    } catch {
        Write-Warning 'Không kết nối được AI hoặc hết hạn mức. Sử dụng quy tắc cục bộ.'
        $script:access=$null
        $script:personal=$null
    }
}
function Find-Tier($dir,$name,$hint) {
    $pattern=if ($name -eq 'fe') { '^(frontend|front-end|client|web|fe|ui)$' } else { '^(backend|back-end|server|api|be)$' }
    $dirs=@(Get-ChildItem -LiteralPath $dir -Recurse -Directory | Where-Object {
        $_.Name -match $pattern -or ($hint -is [string] -and $_.FullName.Substring($dir.Length+1).Replace('\','/') -ceq $hint)
    } | Where-Object {
        @(Get-ChildItem -LiteralPath $_.FullName -File | Where-Object Name -match '^(Dockerfile|index.html|package.json|requirements.txt|main.py|app.py)$').Count
    })
    if ($dirs.Count -gt 1) {
        $direct=@($dirs | Where-Object { $_.Parent.FullName -eq $dir })
        if ($direct.Count -eq 1) { return $direct[0].FullName }
        $exact=@($dirs | Where-Object { $_.FullName.Substring($dir.Length+1).Replace('\','/') -ceq $hint })
        if ($exact.Count -eq 1) { return $exact[0].FullName }
    }
    if ($dirs.Count -ne 1) { throw "Không xác định duy nhất thư mục $name. Dùng frontend/ và backend/ có file khởi chạy." }
    return $dirs[0].FullName
}
function Write-Source($path,$text) { [IO.File]::WriteAllText($path,$text.Replace("`r",''),$utf8) }
function Read-Source($path) { if ([IO.File]::Exists($path)) { [IO.File]::ReadAllText($path) } else { '' } }
function Set-AppBindings($dir,$tier) {
    if ($tier -eq 'fe' -and $state.ecs -and !$state.alb) {
        # Service Connect publishes the local endpoint to the task's hosts file.
        # Static proxy_pass lets nginx resolve it at startup using the OS resolver.
        $conf=Read-Source "$dir\nginx.conf"
        if ($conf -match 'set\s+\$backend_upstream\s+(\$\{[A-Z0-9_]+\});' -and $conf.Contains('proxy_pass $backend_upstream;')) {
            Write-Source "$dir\nginx.conf" $conf.Replace('proxy_pass $backend_upstream;',"proxy_pass $($Matches[1]);")
        }
    }
    foreach ($f in Get-ChildItem -LiteralPath $dir -File -Recurse | Where-Object { $_.Extension -in '.js','.ts','.jsx','.tsx','.html','.py' -and $_.Length -lt 1MB }) {
        $old=Read-Source $f.FullName
        $new=$old
        if ($tier -eq 'fe') {
            $new=$old -replace 'https?://(?:localhost|127\.0\.0\.1|backend)(?::\d+)?(?=/api\b)',''
            $new=$new -replace '(?i)(\b(?:API_BASE_URL|API_URL|BASE_URL)\s*=\s*["''])https?://(?:localhost|127\.0\.0\.1|backend)(?::\d+)?(["''])','$1$2'
        } else {
            foreach ($var in 'DB_HOST','DB_PORT','DB_NAME','DB_USER','DB_PASSWORD','S3_BUCKET','S3_PREFIX','AWS_REGION') {
                $value=if ($f.Extension -eq '.py') { "__import__('os').environ['$var']" } else { "process.env.$var" }
                $new=$new -creplace ("(?m)^(\s*(?:(?:const|let|var)\s+)?"+$var+"\s*=\s*)[`"''][^`"'']*[`"''](\s*;?\s*)$"),('${1}'+$value+'${2}')
            }
            if ($f.Extension -in '.js','.ts' -and $new -match 'mysql2?|mariadb') {
                $new=$new -replace '(\bhost\s*:\s*)["''](?:localhost|127\.0\.0\.1)["'']','${1}process.env.DB_HOST'
            }
            $new=$new -replace '(\.listen\(\s*\d+\s*,\s*["''])(?:localhost|127\.0\.0\.1)(["''])','${1}0.0.0.0${2}'
        }
        if ($new -cne $old) { Write-Source $f.FullName $new }
    }
}
function New-Frontend($dir,$hint,$repair) {
    $docker=Read-Source "$dir\Dockerfile"
    $package=Read-Source "$dir\package.json"
    if ($docker -and !($repair -and (Test-Path -LiteralPath "$dir\index.html"))) {
        if ($docker -match '(?im)^\s*EXPOSE\s+(\d+)') { return [int]$Matches[1] }
        if ($hint -is [int] -or $hint -is [long]) { return [int]$hint }
        return 80
    }
    $build=''
    $copy='COPY . /usr/share/nginx/html/'
    if ($package -and ($package | ConvertFrom-Json).scripts.build) {
        $out=if ($package -match 'react-scripts') { 'build' } else { 'dist' }
        $build="FROM node:22-alpine AS build`nWORKDIR /app`nCOPY . .`nRUN npm install --no-audit --no-fund && npm run build"
        $copy="COPY --from=build /app/$out/ /usr/share/nginx/html/"
    } elseif (!(Test-Path -LiteralPath "$dir\index.html")) { throw 'Frontend cần index.html hoặc npm run build.' }
    Write-Source "$dir\bdu.template" @'
server {
 listen 80;
 root /usr/share/nginx/html;
 location / { try_files $uri $uri/ /index.html; }
 location /api/ { proxy_pass ${BACKEND_URL}; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
 location = /health { proxy_pass ${BACKEND_URL}; }
}
'@
    Write-Source "$dir\Dockerfile" "$build`nFROM nginx:alpine`n$copy`nCOPY bdu.template /etc/nginx/templates/default.conf.template`nEXPOSE 80`n"
    return 80
}
function New-Backend($dir,$hint,$repair) {
    $docker=Read-Source "$dir\Dockerfile"
    $pkg=Read-Source "$dir\package.json"
    $info=Read-Evidence $dir
    $port=8000
    $cmdPort=$null
    if ($docker -match '(?im)^\s*(?:CMD|ENTRYPOINT)\b[^\r\n]*(?:--port(?:\s*=|\s+|["''],\s*["''])|-b(?:\s+|["''],\s*["''])[^:\s"'']*:)\s*(\d{2,5})\b') { $cmdPort=[int]$Matches[1] }
    if ($cmdPort) { $port=$cmdPort }
    elseif ($docker -match '(?im)^\s*EXPOSE\s+(\d+)') { $port=[int]$Matches[1] }
    elseif ($info -match '(?:\.listen\(\s*|--port(?:\s*=|\s+|["''],\s*["''])|(?:process\.env\.)?PORT\s*(?:\|\||\?\?|=)\s*)(\d{2,5})\b') { $port=[int]$Matches[1] }
    elseif ($info -match '(?m)^\s*-\s*["'']?\d{2,5}:(\d{2,5})\b') { $port=[int]$Matches[1] }
    elseif ($pkg) { $port=3000 }
    if (($hint -is [int] -or $hint -is [long]) -and (!$docker -or $repair)) { $port=[int]$hint }
    if (!$docker -or ($repair -and $pkg -and ($pkg | ConvertFrom-Json).scripts.start)) {
        if ($pkg) {
            $entry=if (($pkg | ConvertFrom-Json).scripts.start) { '["npm","start"]' }
                elseif (Test-Path -LiteralPath "$dir\server.js") { '["node","server.js"]' }
                elseif (Test-Path -LiteralPath "$dir\index.js") { '["node","index.js"]' }
                else { throw 'Thiếu npm start, server.js hoặc index.js.' }
            $docker="FROM node:22-bookworm-slim`nWORKDIR /app`nCOPY . .`nRUN npm install --no-audit --no-fund`nEXPOSE $port`nCMD $entry"
        } elseif (Test-Path -LiteralPath "$dir\requirements.txt") {
            $module=if (Test-Path -LiteralPath "$dir\main.py") { 'main' } else { 'app' }
            $py=Read-Source "$dir\$module.py"
            if ($py -match 'FastAPI\s*\(') { $runner='uvicorn';$entry="uvicorn ${module}:app --host 0.0.0.0 --port $port" }
            elseif ($py -match 'Flask\s*\(') { $runner='gunicorn';$entry="gunicorn -b 0.0.0.0:${port} ${module}:app" }
            else { throw 'Cần app FastAPI hoặc Flask trong main.py/app.py.' }
            $docker="FROM python:3.12-slim`nWORKDIR /app`nCOPY . .`nRUN pip install --no-cache-dir -r requirements.txt $runner`nEXPOSE $port`nCMD exec $entry"
        } else { throw 'Backend cần Dockerfile, package.json hoặc requirements.txt.' }
        Write-Source "$dir\Dockerfile" $docker
    }
    return $port
}
function Get-Probe($hint,$pattern,$info,$label) {
    if ($hint -is [string] -and $hint -cmatch '^/(?:api/|health)[a-zA-Z0-9/_-]{0,110}$' -and $info.Contains($hint)) { return $hint }
    if ($info -match $pattern) { return $Matches[1] }
    $path=Read-Host "Nhập đường dẫn GET an toàn qua frontend để kiểm tra $label, ví dụ /api/health"
    if ($path -cnotmatch '^/(?:api/|health)[a-zA-Z0-9/_-]{0,110}$') { throw "Thiếu GET kiểm tra $label." }
    return $path
}
function Compress-Source($root) {
    # Windows PowerShell 5.1's CreateFromDirectory emits backslashes. CodeBuild runs on Linux.
    $archive=[IO.Compression.ZipFile]::Open("$root.zip",[IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($f in Get-ChildItem -LiteralPath $root -File -Recurse) {
            $entry=$f.FullName.Substring($root.Length+1).Replace('\','/')
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$f.FullName,$entry)
        }
    } finally { $archive.Dispose() }
}
function Find-ObservedVars($text) {
    $vars=[Collections.Generic.List[string]]::new()
    $patterns=@(
        '(?:os\.getenv|os\.environ\.get)\(\s*["'']([A-Z][A-Z0-9_]{2,50})["'']'
        'os\.environ\[\s*["'']([A-Z][A-Z0-9_]{2,50})["'']\s*\]'
        'process\.env\.([A-Z][A-Z0-9_]{2,50})\b'
        '(?m)^\s*ENV\s+([A-Z][A-Z0-9_]{2,50})='
        '\$\{([A-Z][A-Z0-9_]{2,50})(?::-[^}]*)?\}'
    )
    foreach ($pat in $patterns) {
        foreach ($m in [regex]::Matches($text,$pat)) {
            $name=$m.Groups[1].Value
            if (!$vars.Contains($name)) { $vars.Add($name) }
        }
    }
    return @($vars)
}
function Resolve-EnvAliases($advice,$ev,$beInfo,$feInfo) {
    $aliases=@{}
    $denied='^(?:PATH|HOME|USER|SHELL|PWD|OLDPWD|IFS|TMP|TEMP|TMPDIR|LANG|LC_.*|LD_.*|PYTHONPATH|PYTHONUNBUFFERED|PYTHONDONTWRITEBYTECODE|NODE_ENV|NODE_OPTIONS|TZ|HOST|HOSTNAME|PORT)$'
    $beVars=Find-ObservedVars $beInfo
    $feVars=Find-ObservedVars $feInfo
    $fallbacks=@{
        DB_HOST='^(?:APP_)?(?:MYSQL|DB|DATABASE)_.*HOST$'
        DB_PORT='^(?:APP_)?(?:MYSQL|DB|DATABASE)_.*PORT$'
        DB_USER='^(?:APP_)?(?:MYSQL|DB|DATABASE)_.*USER(?:NAME)?$'
        DB_PASSWORD='^(?:APP_)?(?:MYSQL|DB|DATABASE)_.*(?:PASSWORD|PASS|PWD)$'
        DB_NAME='^(?:APP_)?(?:MYSQL|DB|DATABASE)_.*(?:NAME|SCHEMA|DATABASE|DB)$'
        S3_BUCKET='^(?:S3|STORAGE|AWS_S3)_.*BUCKET(?:_NAME)?$'
        S3_PREFIX='^(?:S3|STORAGE|AWS_S3)_.*(?:PREFIX|KEY_PREFIX)$'
        AWS_REGION='^(?:S3|STORAGE)_.*REGION$'
        BACKEND_URL='^(?:BACKEND|API|UPSTREAM)_[A-Z0-9_]*(?:URL|ORIGIN|HOST|ENDPOINT)$'
    }
    foreach ($k in 'DB_HOST','DB_NAME','DB_USER','DB_PASSWORD','DB_PORT','S3_BUCKET','S3_PREFIX','AWS_REGION','BACKEND_URL') {
        $v=$advice.env.$k
        if (!$v) {
            $pool=if ($k -eq 'BACKEND_URL') { $feVars } else { $beVars }
            $v=$pool | Where-Object { $_ -cne $k -and $_ -cmatch $fallbacks[$k] } | Select-Object -First 1
        }
        if ($v -is [string] -and $v -cmatch '^[A-Z][A-Z0-9_]{1,50}$' -and $v -cnotmatch $denied -and $ev.Contains($v) -and $v -cne $k -and
            ($k -ne 'DB_PASSWORD' -or $v -match '(PASSWORD|PASS|PWD|SECRET)')) { $aliases[$k]=$v }
    }
    return $aliases
}
function Prepare-Source($failure='') {
    if ($state.preset -and (!$state.source -or !(Test-Path -LiteralPath $state.source))) {
        $state.source=Get-PresetZip $state.preset.id
        Save-State
    }
    $raw=Join-Path $work 'raw'
    if (!(Test-Path -LiteralPath $raw)) { Expand-Source $state.source $raw }
    Write-Stage 'Đọc cấu trúc và lọc dữ liệu nhạy cảm'
    $ev=Read-Evidence $raw
    $advice=Get-Advice ($ev+"`n"+(Hide-Secrets $failure))
    Write-Stage 'Xác định frontend và backend'
    $fe=Find-Tier $raw fe $advice.frontend
    $be=Find-Tier $raw be $advice.backend
    if ($fe -eq $be) { throw 'Cần tách thư mục frontend và backend.' }
    $info=Read-Evidence $be
    $feInfo=Read-Evidence $fe
    $root=Join-Path $work $state.revision
    Copy-Tree $fe "$root\fe"
    Copy-Tree $be "$root\be"
    $beDocker=Read-Source "$root\be\Dockerfile"
    if ($beDocker -match 'uvicorn' -and $beDocker -notmatch '--timeout-keep-alive') {
        $patchedDocker=$beDocker -replace '(?m)^(\s*CMD\s*\[[^\r\n\]]+)(\]\s*)$','$1, "--timeout-keep-alive", "65"$2'
        if ($patchedDocker -cne $beDocker) { Write-Source "$root\be\Dockerfile" $patchedDocker }
    }
    $beHint=if ($state.preset) { $state.preset.bePort } else { $advice.port }
    $feHint=if ($state.preset) { $state.preset.fePort } else { $advice.frontendPort }
    $port=New-Backend "$root\be" $beHint ($failure -match 'be:|Backend')
    $fp=New-Frontend "$root\fe" $feHint ($failure -match 'fe:|Frontend')
    if ($port -lt 1 -or $port -gt 65535 -or $fp -lt 1 -or $fp -gt 65535) { throw 'Cổng ứng dụng không hợp lệ.' }
    Set-AppBindings "$root\fe" fe
    Set-AppBindings "$root\be" be
    $aliases=Resolve-EnvAliases $advice $ev $info $feInfo
    $health=Get-Probe $advice.health '(/api/health|/health)' $info 'API'
    $db=Get-Probe $advice.dbProbe '(/api/(?:todos|products|items|users|db-health))\b' $info 'truy vấn MySQL'
    $s3=''
    if ($info -match 's3[_\.-]|boto3|aws-sdk/client-s3|S3Client|STORAGE_BUCKET') {
        $s3=Get-Probe $advice.s3Probe '(/api/(?:images|photos|files))\b' $info 'đọc ảnh S3'
    }
    $state.plan=@{port=$port;frontendPort=$fp;health=$health;dbProbe=$db;s3Probe=$s3;env=$aliases}
    Write-Stage 'Đóng gói bản sao cho CodeBuild'
    Compress-Source $root
    Write-Stage "Đã đóng gói FE $fp · BE $port · $health · DB $db · S3 $s3"
    Save-State
}
