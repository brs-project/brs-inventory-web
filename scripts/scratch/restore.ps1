# Restores a backup into the LOCAL scratch Supabase. It has no address setting, so it cannot reach a live project.
# Usage: .\scripts\scratch\restore.ps1 -Backup <backup folder>
param([Parameter(Mandatory = $true)][string]$Backup)
$ErrorActionPreference = 'Stop'
$image = 'postgres:17-alpine'
$db = 'supabase_db_brs-scratch'

$dir = (Resolve-Path -LiteralPath $Backup).ProviderPath
if ($dir -like '*.partial' -or -not (Test-Path -LiteralPath (Join-Path $dir 'SHA256SUMS'))) { throw "$dir is not a finished backup folder." }
if ($env:DOCKER_HOST) { throw 'STOP: DOCKER_HOST is set, so Docker may be on another computer.' }
if ((docker context inspect --format '{{.Endpoints.docker.Host}}') -notlike 'npipe:*') { throw 'STOP: Docker is not running on this computer.' }
if ((docker ps --filter "name=^/$db$" --format '{{.Names}}') -ne $db) { throw 'STOP: the scratch Supabase is not running. See docs/scratch-testing.md.' }

# The backup holds business records, and a local Supabase uses keys that anyone can look up.
$open = Get-NetTCPConnection -State Listen -LocalPort 54321, 54322 -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -notin '127.0.0.1', '::1' }
if ($open) { throw 'STOP: other computers on your network could open the scratch database. Set the Docker port setting in docs/scratch-testing.md, then start it again. Nothing was changed.' }

# Docker remembers every folder it is given, and will not start while one is missing. So share only the parent backups
# folder, as the runbook scripts do, and send restore.sh in as text: this project folder changes with the branch.
$root = Split-Path $dir -Parent
$oldEncoding = $global:OutputEncoding
try {
    $global:OutputEncoding = New-Object Text.UTF8Encoding $false
    Get-Content -LiteralPath (Join-Path $PSScriptRoot 'restore.sh') -Raw -Encoding UTF8 |
        docker run --rm -i --pull never --network "container:$db" -e "BACKUP_NAME=$(Split-Path $dir -Leaf)" -v "${root}:/backups:ro" `
            $image sh -c 'ln -s /backups/$BACKUP_NAME /backup && tr -d ''\r'' > /tmp/restore.sh && exec sh /tmp/restore.sh'
    $code = $LASTEXITCODE
}
finally { $global:OutputEncoding = $oldEncoding }
exit $code
