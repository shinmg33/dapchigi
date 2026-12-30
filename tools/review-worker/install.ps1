#Requires -Version 5.1
[CmdletBinding()]
param(
    [switch]$Activate,
    [switch]$IncludeBacklog,
    [switch]$ScheduledRun,
    [string]$NodePath,
    [string]$CodexPath,
    [string]$InstalledModules,
    [guid]$RunId
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$taskName = 'SCH library - report review'
$label = 'SCH library review worker for the signed-in user'
$worker = Join-Path $PSScriptRoot 'start.cjs'
$local = Join-Path $env:LOCALAPPDATA 'SCH-review'
$dotFile = Join-Path $local 'dot.json'
$readyFile = Join-Path $local 'worker.ready'

function Resolve-SchCodex {
    param([string]$Hint)
    if (-not $Hint) { $Hint = $env:SCH_CODEX_BIN }
    if (-not $Hint) {
        $native = Get-Command -Name 'codex.exe' -CommandType Application -ErrorAction SilentlyContinue
        if ($native) { $Hint = $native.Source }
        else { $Hint = (Get-Command -Name 'codex.cmd' -CommandType Application).Source }
    }
    if ($Hint -like '*.cmd') {
        $Hint = Join-Path (Split-Path -Parent $Hint) 'node_modules\@openai\codex\bin\codex.js'
    }
    $bin = Get-Item -LiteralPath $Hint
    if ($bin.PSIsContainer -or $bin.Name -notin @('codex.exe','codex.js')) {
        throw 'Expected a native codex.exe or the official npm codex.js entry point.'
    }
    return $bin.FullName
}

function Test-SchDotSettings {
    if (-not (Test-Path -LiteralPath $dotFile -PathType Leaf)) { return }
    try {
        $config = Get-Content -LiteralPath $dotFile -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($config.recipient -notmatch '^[\w.+-]+@(?:[\w-]+\.)?dotmail\.com$' -or
            $config.sender -notmatch '^[\w.+-]+@gmail\.com$') { throw 'address' }
        $secure = ConvertTo-SecureString -String $config.protectedPassword
        if (-not $secure.Length) { throw 'password' }
        if ($ScheduledRun) {
            $env:SCH_DOT_ADDRESS = $config.recipient
            $env:SCH_DOT_FROM = $config.sender
            $env:SCH_DOT_PASSWORD = [System.Net.NetworkCredential]::new('', $secure).Password
        }
    } catch { throw 'Check the local dot settings and the Windows user who saved them.' }
}

if ($ScheduledRun -and (-not $Activate -or $RunId -eq [guid]::Empty)) { throw 'Invalid scheduled invocation.' }
if ($env:FIRESTORE_EMULATOR_HOST) { throw 'An emulator is configured. Use a clean PowerShell session.' }
if (-not $NodePath) { $NodePath = (Get-Command -Name 'node.exe' -CommandType Application).Source }
if (([version]((& $NodePath --version).TrimStart('v'))).Major -lt 22) { throw 'Install Node.js 22 or newer.' }
$resolvedCodex = Resolve-SchCodex $CodexPath
$oldCodex = $env:SCH_CODEX_BIN

if ($ScheduledRun) {
    $env:SCH_CODEX_BIN = $resolvedCodex
    Test-SchDotSettings
    [void][System.IO.Directory]::CreateDirectory($local)
    # Only a readiness nonce is saved. No report text, child logs or credentials.
    $workerArgs = @('--live')
    if ($IncludeBacklog) { $workerArgs += '--include-backlog' }
    & $NodePath $worker @workerArgs | ForEach-Object {
        if ($_ -like 'Listening for new SCH library reports since *') {
            [System.IO.File]::WriteAllText($readyFile, $RunId.ToString())
        }
    }
    # The listener should never return. Let Task Scheduler retry even an unexpected clean exit.
    exit 1
}

Test-SchDotSettings
if ($InstalledModules -and $Activate) { throw 'InstalledModules is only for the read-only upgrade check.' }
$oldModules = $env:NODE_PATH
Push-Location -LiteralPath $PSScriptRoot
try {
    # Local dependencies only. Do not write a lock file into the working tree.
    $moduleRoot = 'node_modules'
    if ($InstalledModules) {
        $moduleRoot = (Get-Item -LiteralPath $InstalledModules).FullName
        $env:NODE_PATH = $moduleRoot
    }
    $modules = (Get-Content -LiteralPath '.\package.json' -Raw -Encoding UTF8 | ConvertFrom-Json).dependencies.PSObject.Properties.Name
    $missing = $modules | Where-Object { -not (Test-Path -LiteralPath (Join-Path $moduleRoot "$_\package.json")) }
    if ($missing -and $InstalledModules) { throw 'Existing worker dependencies are incomplete.' }
    if ($missing) {
        & npm.cmd install --omit=dev --ignore-scripts --no-audit --no-fund --package-lock=false --logs-max=0
        if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    }
    $env:SCH_CODEX_BIN = $resolvedCodex
    & $NodePath $worker
    if ($LASTEXITCODE -ne 0) { throw 'Read-only check failed. Verify both sign-ins and the deployed version.' }
} finally {
    $env:SCH_CODEX_BIN = $oldCodex
    $env:NODE_PATH = $oldModules
    Pop-Location
}
if (-not $Activate) { return }

$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$account = $identity.Name
$existing = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
if ($existing) {
    if ($existing.Description -ne $label -or $existing.Principal.UserId -notin @($account,$identity.User.Value)) {
        throw 'A different task uses this name. It has not been changed.'
    }
    if ($existing.State -eq 'Running') {
        Write-Output 'The review task is already running. Stop it before changing the configuration.'
        return
    }
}
$RunId = [guid]::NewGuid()
$shell = if ($PSVersionTable.PSEdition -eq 'Core') { Join-Path $PSHOME 'pwsh.exe' } else { Join-Path $PSHOME 'powershell.exe' }
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -File "{0}" -Activate -ScheduledRun -NodePath "{1}" -CodexPath "{2}" -RunId "{3}"' -f $PSCommandPath,$NodePath,$resolvedCodex,$RunId
if ($IncludeBacklog) { $arguments += ' -IncludeBacklog' }
$action = New-ScheduledTaskAction -Execute $shell -Argument $arguments -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
$principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 24 -RestartInterval (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName $taskName -Description $label -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
$deadline = (Get-Date).AddSeconds(90)
do {
    Start-Sleep -Seconds 2
    if ((Test-Path -LiteralPath $readyFile) -and [System.IO.File]::ReadAllText($readyFile) -eq $RunId.ToString() -and
        (Get-ScheduledTask -TaskName $taskName -TaskPath '\').State -eq 'Running') {
        Write-Output 'Worker started. The task also runs at sign-in. Enable decision alerts in admin.html.'
        return
    }
} while ((Get-Date) -lt $deadline)
throw 'Task registered, but listener startup is unconfirmed. Check Task Scheduler and run the read-only check again.'
