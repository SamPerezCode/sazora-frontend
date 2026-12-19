param(
    [Parameter(Mandatory = $true)]
    [string]$InstallerPath,

    [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+$')]
    [string]$Version = "0.1.2",

    [string]$Bucket = "lemokaicoffe-frontend-prod",
    [string]$DistributionId = "E1KCF8857GT7C3",
    [string]$Region = "us-west-2",
    [string]$AwsProfile = ""
)

$ErrorActionPreference = "Stop"
Get-Command aws -ErrorAction Stop | Out-Null

function Invoke-AwsChecked {
    param([Parameter(Mandatory = $true)][string[]]$AwsArguments)

    $awsOptions = @("--region", $Region, "--no-cli-pager")
    if ($AwsProfile) {
        $awsOptions += @("--profile", $AwsProfile)
    }

    $result = & aws @AwsArguments @awsOptions
    if ($LASTEXITCODE -ne 0) {
        throw "AWS no pudo completar la operacion: $($AwsArguments[0]) $($AwsArguments[1])."
    }
    return $result
}

$installer = Get-Item -LiteralPath $InstallerPath
$filename = "Sazora-Print-Agent-$Version-Setup.exe"
if ($installer.PSIsContainer -or $installer.Name -ne $filename) {
    throw "Selecciona el archivo $filename. El script no ejecuta el instalador."
}

$objectKey = "downloads/print-agent/$Version/$filename"
$sha256 = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash.ToLowerInvariant()

# Obtener la direccion real de esta distribucion, sin inventar un dominio.
$domainOutput = Invoke-AwsChecked -AwsArguments @(
    "cloudfront", "get-distribution", "--id", $DistributionId,
    "--query", "Distribution.DomainName", "--output", "text"
)
$cdnDomain = ($domainOutput -join "").Trim()
if ($cdnDomain -notmatch '^[a-z0-9.-]+\.cloudfront\.net$') {
    throw "CloudFront no devolvio un dominio valido. No se subio el instalador."
}

# No reemplazar una version publicada con un ejecutable diferente.
$existingOutput = Invoke-AwsChecked -AwsArguments @(
    "s3api", "list-objects-v2", "--bucket", $Bucket, "--prefix", $objectKey,
    "--query", "Contents[].Key", "--output", "json"
)
$existingKeys = @(($existingOutput -join "`n") | ConvertFrom-Json)
if ($existingKeys -contains $objectKey) {
    $metadataOutput = Invoke-AwsChecked -AwsArguments @(
        "s3api", "head-object", "--bucket", $Bucket, "--key", $objectKey,
        "--query", "Metadata.sha256", "--output", "text"
    )
    $remoteHash = ($metadataOutput -join "").Trim()
    if ($remoteHash -ne $sha256) {
        throw "Esta version ya existe con otro contenido o sin hash verificable. Publica una version nueva; no se sobrescribio el archivo."
    }
}

# CloudFront entrega el archivo desde el bucket privado existente.
# Content-Disposition fuerza la descarga, tambien si la URL tiene otro origen.
Invoke-AwsChecked -AwsArguments @(
    "s3", "cp", $installer.FullName, "s3://$Bucket/$objectKey",
    "--content-type", "application/octet-stream",
    "--content-disposition", "attachment; filename=$filename",
    "--cache-control", "public,max-age=3600",
    "--metadata", "sha256=$sha256",
    "--only-show-errors"
) | Out-Null

$invalidationOutput = Invoke-AwsChecked -AwsArguments @(
    "cloudfront", "create-invalidation", "--distribution-id", $DistributionId,
    "--paths", "/$objectKey", "--query", "Invalidation.Id", "--output", "text"
)
$invalidationId = ($invalidationOutput -join "").Trim()
if ([string]::IsNullOrWhiteSpace($invalidationId) -or $invalidationId -eq "None") {
    throw "El archivo se subio, pero no se pudo confirmar la invalidacion de CloudFront."
}
Invoke-AwsChecked -AwsArguments @(
    "cloudfront", "wait", "invalidation-completed",
    "--distribution-id", $DistributionId, "--id", $invalidationId
) | Out-Null

$downloadUrl = "https://$cdnDomain/$objectKey"
Write-Output ""
Write-Output "Instalador publicado."
Write-Output "Configura VITE_PRINT_AGENT_DOWNLOAD_URL en GitHub Actions y en .env.local con este valor:"
Write-Output $downloadUrl
Write-Output ""
Write-Output "SHA256: $sha256"
Write-Output "Reconstruye y despliega el frontend para mostrar el boton de descarga."
