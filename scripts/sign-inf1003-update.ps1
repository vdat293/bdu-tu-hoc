# Run with Windows PowerShell under the Windows account that owns the signing key.
param([Parameter(Mandatory)][ValidateRange(1,2147483647)][int]$Version)
$ErrorActionPreference='Stop'
$folder=Join-Path $PSScriptRoot '..\backend\src\modules\learning\lab5'
$manifest=Join-Path $folder 'release.json'
$previous=if (Test-Path -LiteralPath $manifest) { ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($manifest)) }
if ($previous -and $Version -le $previous.version) { throw 'Version must increase.' }
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $encoded=node --input-type=module -e "import {appSource} from './backend/src/modules/learning/lab5/service.js'; console.log(Buffer.from(await appSource()).toString('base64'))"
    if ($LASTEXITCODE) { throw 'Cannot assemble the payload.' }
    $code=[Convert]::FromBase64String($encoded)
    [void][scriptblock]::Create([Text.Encoding]::UTF8.GetString($code))
    $container='BDU-INF1003-Update-v1'
    if (![Security.Cryptography.CngKey]::Exists($container)) {
        if ($previous) { throw 'Missing original signing key. Use the original Windows profile.' }
        $options=New-Object Security.Cryptography.CngKeyCreationParameters
        $options.KeyUsage=[Security.Cryptography.CngKeyUsages]::Signing
        $options.Parameters.Add([Security.Cryptography.CngProperty]::new('Length',[BitConverter]::GetBytes([int]3072),0))
        $key=[Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::Rsa,$container,$options)
    } else { $key=[Security.Cryptography.CngKey]::Open($container) }
    $rsa=[Security.Cryptography.RSACng]::new($key)
    $public=$rsa.ExportParameters($false)
    $modulus=[Convert]::ToBase64String($public.Modulus)
    if ($previous -and $previous.modulus -cne $modulus) { throw 'Signing key mismatch.' }
    $data=[Text.Encoding]::UTF8.GetBytes("BDU-INF1003-v1/$Version/")+$code
    $signature=$rsa.SignData([byte[]]$data,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $release=[ordered]@{version=$Version;modulus=$modulus;signature=[Convert]::ToBase64String($signature)}
    [IO.File]::WriteAllText($manifest,((ConvertTo-Json $release) + [Environment]::NewLine),[Text.UTF8Encoding]::new($false))
    Write-Host "Signed INF1003 release $Version"
} finally {
    if ($rsa) { $rsa.Dispose() }
    if ($key) { $key.Dispose() }
    Pop-Location
}
