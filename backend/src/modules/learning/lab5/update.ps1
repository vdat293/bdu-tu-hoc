$embeddedVersion=__VERSION__
$updateModulus='__MODULUS__'
$updateTicket='__TICKET__'
function Read-Patch($package) {
    if (!$package -or $package.version -isnot [int] -and $package.version -isnot [long] -or
        $package.version -le $embeddedVersion -or $package.version -gt 2147483647 -or
        $package.body -isnot [string] -or $package.body.Length -gt 2MB -or
        $package.signature -isnot [string] -or $package.signature.Length -ne 512) { throw 'Gói cập nhật không hợp lệ.' }
    $data=[Convert]::FromBase64String($package.body)
    $signed=[byte[]]($utf8.GetBytes("BDU-INF1003-v1/$($package.version)/")+$data)
    $rsa=[Security.Cryptography.RSACng]::new()
    try {
        $public=New-Object Security.Cryptography.RSAParameters
        $public.Modulus=[Convert]::FromBase64String($updateModulus)
        $public.Exponent=[byte[]](1,0,1)
        $rsa.ImportParameters($public)
        if (!$rsa.VerifyData($signed,[Convert]::FromBase64String($package.signature),
            [Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)) {
            throw 'Chữ ký không khớp.'
        }
        return [scriptblock]::Create($utf8.GetString($data))
    } finally { $rsa.Dispose() }
}
function Request-Patch($version) {
    $response=Invoke-RestMethod -Uri "$remoteApi/updates" -Method Post -TimeoutSec 6 -MaximumRedirection 0 -UseBasicParsing -ContentType 'application/json' -Headers @{Authorization="Bearer $updateTicket"} -Body ('{"version":'+$version+'}')
    if (!$response.result -or !$response.data.version) { throw 'Thiếu thông tin phiên bản.' }
    return $response.data
}
function Get-AppPatch {
    $script:appVersion=$embeddedVersion
    $script:patchInfo='Bản có sẵn'
    $active=$null
    $cache=Join-Path $homeLab 'release-v1.json'
    foreach ($path in $cache,"$cache.previous") {
        if (![IO.File]::Exists($path)) { continue }
        try {
            if ((Get-Item -LiteralPath $path).Length -gt 3MB) { continue }
            $saved=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($path))
            if ($saved.version -le $appVersion) { continue }
            $verified=Read-Patch $saved
            $active=$verified
            $script:appVersion=$saved.version
        } catch { continue }
    }
    try {
        $patch=Request-Patch $appVersion
        if ($patch.version -eq $appVersion) { $script:patchInfo='Đã cập nhật'; return $active }
        if ($patch.version -lt $appVersion) { throw 'Bản cũ' }
    } catch {
        $script:patchInfo='Đang dùng bản đã lưu'
        return $active
    }
    try {
        $verified=Read-Patch $patch
    } catch {
        $script:patchInfo='Bỏ qua bản vá không hợp lệ'
        return $active
    }
    $temp="$cache.$([guid]::NewGuid()).tmp"
    try {
        [IO.File]::WriteAllText($temp,(ConvertTo-Json $patch -Compress),$utf8)
        if ([IO.File]::Exists($cache)) { [IO.File]::Replace($temp,$cache,"$cache.previous") }
        else { [IO.File]::Move($temp,$cache) }
        $script:patchInfo="Đã nâng cấp từ v$appVersion"
    } catch {
        $script:patchInfo='Bản vá chỉ dùng cho phiên này'
    } finally { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
    $script:appVersion=$patch.version
    return $verified
}
function Start-Launcher {
    [void][IO.Directory]::CreateDirectory($homeLab)
    Write-Host '  BDU CLOUD DEPLOY   /   Đang kiểm tra bản vá…' -ForegroundColor Cyan
    $patch=Get-AppPatch
    if ($patch) { . $patch }
    try { Invoke-LabMain }
    finally { if ($script:interactive) { [Console]::CursorVisible=$true } }
}
