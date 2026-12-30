#Requires -Version 5.1
# Run from a separately downloaded, verified release. Never re-register a
# custom task: its launcher owns the execution policy, limits and credentials.
[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$stage = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..\..')).FullName
$homeDir = Join-Path $env:LOCALAPPDATA 'SCH-review'
$agent = Join-Path $homeDir 'agent'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$nonce = [guid]::NewGuid().ToString()
$worker = 'tools\review-worker'
$files = @('version.json','offline-data.js','question-bank.js','content-core.js','reviewed-bank.js','proofreading.js',
    "$worker\bank-sync.cjs","$worker\question-rules.cjs","$worker\deploy-photos.cjs","$worker\pc-rules.txt","$worker\pc-inventory.json",
    "$worker\codex.cjs","$worker\alerts.cjs","$worker\queue.cjs","$worker\pc-bank.cjs","$worker\start.cjs","$worker\pc-cache.enabled")

# S4U tasks can hide CommandLine, ExecutablePath and GetOwnerSid even from
# the same interactive user. Match the installed supervisor to the task engine,
# its health heartbeat and its actual child. Never select a Node process by name.
function Get-SchSupervisedListener([switch]$AllowWaiting) {
    $t = Get-ScheduledTask -TaskPath '\' -TaskName 'SCH library - report review' -ErrorAction SilentlyContinue
    if (!$t -or $t.State -ne 'Running' -or $t.Principal.LogonType -ne 'S4U' -or
        !(Test-SchOwner $t.Principal.UserId) -or @($t.Actions).Count -ne 1) { return }
    $action = $t.Actions[0]
    if ($action.WorkingDirectory -ne $agent -or $action.Arguments -ne ('"' + (Join-Path $agent 'supervisor.cjs') + '"') -or
        $action.Execute -notmatch ('^' + [regex]::Escape($agent) + '\\node-v[0-9.]+-win-x64\\node\.exe$')) { return }
    $service = New-Object -ComObject Schedule.Service
    $service.Connect()
    $engine = @($service.GetRunningTasks(0) | Where-Object { $_.Path -eq ($t.TaskPath+$t.TaskName) })
    if ($engine.Count -ne 1) { return }
    $health = Get-Content -LiteralPath (Join-Path $agent 'health.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $health.updated
    if ($health.pid -ne $engine[0].EnginePID -or $age -lt 0 -or $age -gt 90000) { return }
    $children = @(Get-CimInstance Win32_Process -Filter "Name='node.exe' AND ParentProcessId=$([int]$health.pid)")
    # An outdated bank can make the old listener exit on every restart.
    # Only the verified, idle task engine can substitute during preflight.
    if ($AllowWaiting -and $children.Count -eq 0 -and $health.state -ne 'listening') {
        return [pscustomobject]@{ProcessId=$health.pid; ParentProcessId=$null; ScheduledTask=$t}
    }
    if ($health.state -ne 'listening' -or $children.Count -ne 1 -or $children[0].ProcessId -ne $health.listener) { return }
    return [pscustomobject]@{ProcessId=$children[0].ProcessId; ParentProcessId=$health.pid; ScheduledTask=$t}
}

function Get-SchListener([switch]$AllowWaiting) {
    # A separate exam-admissions task can share Node and the modules folder.
    $managed = Get-SchSupervisedListener -AllowWaiting:$AllowWaiting
    if ($managed) { $managed }
    Get-CimInstance -ClassName Win32_Process -Filter "Name='node.exe'" | Where-Object {
        (!$managed -or $_.ProcessId -ne $managed.ProcessId) -and
        $_.CommandLine -match '(?i)(?:[\\/\s"]|^)start\.cjs"?(?:\s|$)' -and
        $_.CommandLine -match '(?:^|\s)"?--live"?(?:\s|$)' -and
        ($_.CommandLine -match 'tools[\\/]review-worker[\\/]start\.cjs' -or
         ($_.ExecutablePath -and $_.ExecutablePath.StartsWith("$agent\",[StringComparison]::OrdinalIgnoreCase)))
    }
}

function Test-SchOwner([string]$user) {
    if ($user -in @($identity.Name,$identity.User.Value)) { return $true }
    try { return [Security.Principal.NTAccount]::new($user).Translate([Security.Principal.SecurityIdentifier]).Value -eq $identity.User.Value }
    catch { return $false }
}

function Get-SchInstallation {
    $nodes = @(Get-SchListener -AllowWaiting)
    if ($nodes.Count -ne 1) { throw 'Cannot identify one running SCH review listener. Check that the review task is running under this account.' }
    $live = $nodes[0]
    if ($live.PSObject.Properties['ScheduledTask']) {
        $t = $live.ScheduledTask
        $id = @{TaskName=$t.TaskName; TaskPath=$t.TaskPath}
        $path = Join-Path $agent 'app'
        if ($path -eq $stage) { throw 'Download the release into a separate folder.' }
        $cfg = Get-Content -LiteralPath (Join-Path $agent 'runtime.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        return @{Root=$path; Id=$id; Xml=(Export-ScheduledTask @id); Node=$t.Actions[0].Execute;
            Codex=$cfg.codex; Listener=$live.ProcessId}
    }
    if ((Invoke-CimMethod -InputObject $live -MethodName GetOwnerSid).Sid -ne $identity.User.Value) {
        throw 'Run the update as the Windows user who runs the review listener.'
    }
    $node = (Get-Item -LiteralPath $live.ExecutablePath).FullName
    $s = $live.CommandLine.Replace('/','\')
    if ($s -match '\s(?:"(?<path>[a-z]:\\[^"]+\\tools\\review-worker\\start\.cjs)"|(?<path>[a-z]:\\[^\s"]+\\tools\\review-worker\\start\.cjs))(?=\s|$)') {
        $entry = $Matches.path
    } elseif ($node.StartsWith("$agent\",[StringComparison]::OrdinalIgnoreCase) -and
        $s -match '\s"?(?:\.\\)?(?:tools\\review-worker\\)?start\.cjs"?(?:\s|$)') {
        # The bundled Node runtime and app layout are shared with admission.ps1.
        $entry = Join-Path $agent "app\$worker\start.cjs"
    } else { throw 'Cannot resolve the active SCH review script path.' }
    $path = (Get-Item -LiteralPath $entry).Directory.Parent.Parent.FullName
    if ($path -eq $stage) { throw 'Download the release into a separate folder.' }
    $ancestors = @()
    $process = $live
    while ($process -and $process.ProcessId -and $ancestors.Count -lt 12) {
        $ancestors += $process.ProcessId
        $parent = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$($process.ParentProcessId)"
        if (!$parent -or $parent.CreationDate -gt $process.CreationDate) { break }
        $process = $parent
    }
    $scheduler = New-Object -ComObject Schedule.Service
    $scheduler.Connect()
    $paths = @($scheduler.GetRunningTasks(0) | Where-Object { $_.EnginePID -in $ancestors } | ForEach-Object { $_.Path })
    $tasks = @(Get-ScheduledTask | Where-Object {
        $_.State -eq 'Running' -and $_.TaskName -match 'SCH' -and $_.TaskName -notmatch 'admission' -and
        $_.Actions.Count -eq 1 -and $_.Actions[0].CimClass.CimClassName -eq 'MSFT_TaskExecAction' -and
        (Test-SchOwner $_.Principal.UserId)
    } | Where-Object {
        $action = $_.Actions[0]
        $command = [Environment]::ExpandEnvironmentVariables("$($action.Execute) $($action.Arguments) $($action.WorkingDirectory)").Replace('/','\')
        $linked = ($_.TaskPath + $_.TaskName) -in $paths
        $agentPath = $path -eq (Join-Path $agent 'app') -and $command -match [regex]::Escape("$homeDir\")
        $direct = $command -match [regex]::Escape("$path\$worker")
        ($linked -or $agentPath -or $direct) -and ($agentPath -or $direct -or $_.TaskName -match 'review|report')
    })
    if ($tasks.Count -ne 1) { throw 'Cannot match the active listener to one SCH review task and launcher. Nothing was stopped.' }
    $task = $tasks[0]
    $id = @{ TaskName=$task.TaskName; TaskPath=$task.TaskPath }
    # Keep the action, description, principal, triggers and settings in memory only.
    $xml = Export-ScheduledTask @id
    $codex = $env:SCH_CODEX_BIN
    if ($task.Actions[0].Arguments -match '(?:^|\s)-CodexPath\s+"([^"]+)"') { $codex = $Matches[1] }
    if (!$codex) {
        foreach ($file in @('codex.exe','codex\codex.exe','node_modules\@openai\codex\bin\codex.js','app\tools\review-worker\node_modules\@openai\codex\bin\codex.js')) {
            $candidate = Join-Path $agent $file
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { $codex = $candidate; break }
        }
    }
    return @{ Root=$path; Id=$id; Xml=$xml; Node=$node; Codex=$codex; Listener=$live.ProcessId }
}

function Test-SchTask {
    if ((Export-ScheduledTask @task) -cne $old.Xml) { throw 'The SCH task configuration changed during the update.' }
}

function Stop-SchListener {
    Test-SchTask
    $prior = @(Get-SchListener -AllowWaiting | ForEach-Object { $_.ProcessId; if ($_.PSObject.Properties['ScheduledTask']) { $_.ParentProcessId } } | Where-Object { $_ })
    if ((Get-ScheduledTask @task).State -eq 'Running') { Stop-ScheduledTask @task }
    $end = (Get-Date).AddSeconds(30)
    do {
        Start-Sleep -Milliseconds 500
        $alive = $prior | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }
        if (!$alive -and (Get-ScheduledTask @task).State -eq 'Ready' -and !(Get-SchListener)) { return }
    } while ((Get-Date) -lt $end)
    throw 'The previous listener did not stop cleanly. Do not start a second one.'
}

function Start-SchListener([switch]$Rollback) {
    Test-SchTask
    Start-ScheduledTask @task
    $end = (Get-Date).AddSeconds(90)
    do {
        Start-Sleep -Seconds 2
        if ((Get-ScheduledTask @task).State -eq 'Running' -and (Get-SchListener)) {
            if ($Rollback) { return }
            if ((Test-Path -LiteralPath $ready -PathType Leaf) -and [IO.File]::ReadAllText($ready) -ceq $nonce) { return }
        }
    } while ((Get-Date) -lt $end)
    throw 'Could not confirm the review listener startup.'
}

function Copy-SchVerified([string]$from,[string]$to) {
    [IO.File]::Copy($from,$to,$true)
    if ((Get-FileHash -LiteralPath $from).Hash -ne (Get-FileHash -LiteralPath $to).Hash) {
        throw 'A worker file failed verification.'
    }
}

$lock = [Threading.Mutex]::new($false,"Local\SCH-review-upgrade-$($identity.User.Value)")
$acquired = $false
$oldModules = $env:NODE_PATH
Push-Location -LiteralPath $PSScriptRoot
try {
    try { $acquired = $lock.WaitOne(0) } catch [Threading.AbandonedMutexException] { $acquired = $true }
    if (!$acquired) { throw 'Another SCH upgrade is in progress.' }
    $old = Get-SchInstallation
    $task = $old.Id
    $root = $old.Root
    $node = $old.Node
    $env:NODE_PATH = Join-Path $root "$worker\node_modules"
    $deploy = Join-Path $PSScriptRoot 'deploy-photos.cjs'
    $ready = Join-Path $root "$worker\pc-cache.ready"
    # Stage on the target volume so replacement and backup are one file operation.
    $backup = Join-Path $root ".sch-review-backup-$nonce"
    Write-Output "Checking $($task.TaskName) and the deployed question bank."
    Copy-SchVerified (Join-Path $stage 'firestore.rules') (Join-Path $PSScriptRoot 'pc-rules.txt')
    & $node (Join-Path $PSScriptRoot 'pc-bank.cjs') --stage
    if ($LASTEXITCODE -ne 0) { throw 'Question bank verification failed.' }
    & (Join-Path $PSScriptRoot 'install.ps1') -NodePath $node -CodexPath $old.Codex -InstalledModules $env:NODE_PATH
    [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'pc-cache.enabled'),$nonce)
    foreach ($name in @('','tools',$worker) + $files + "$worker\pc-cache.ready") {
        $target = if ($name) { Join-Path $root $name } else { $root }
        if ((Test-Path -LiteralPath $target) -and ((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'A linked installation path cannot be upgraded safely.'
        }
    }
    [void][IO.Directory]::CreateDirectory((Join-Path $backup $worker))
    foreach ($name in $files) {
        $target = Join-Path $root $name
        if ((Test-Path -LiteralPath $target) -and ((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReadOnly)) {
            throw "Cannot update read-only file $name."
        }
        Copy-SchVerified (Join-Path $stage $name) (Join-Path $backup "$name.next")
    }
    if (Test-Path -LiteralPath $ready -PathType Leaf) { Copy-SchVerified $ready (Join-Path $backup "$worker\pc-cache.ready") }
    Test-SchTask
    & $node $deploy
    if ($LASTEXITCODE -ne 0) { throw 'Firestore verification or deployment failed. The previous listener was not stopped.' }
    Test-SchTask
    $running = @(Get-SchListener -AllowWaiting)
    if ($running.Count -ne 1 -or $running[0].ProcessId -ne $old.Listener) { throw 'The listener changed during preflight. Retry the update.' }
    if (Get-CimInstance Win32_Process -Filter "ParentProcessId=$($old.Listener) AND Name <> 'conhost.exe'") {
        throw 'The review worker is busy. Retry after the current job completes.'
    }
    $changed = @()
    $started = $false
    try {
        Stop-SchListener
        foreach ($name in $files) {
            $target = Join-Path $root $name
            $incoming = Join-Path $backup "$name.next"
            if ([IO.File]::Exists($target)) { [IO.File]::Replace($incoming,$target,(Join-Path $backup $name)) }
            else { [IO.File]::Move($incoming,$target) }
            $changed += $name
        }
        $changed += "$worker\pc-cache.ready"
        $started = $true
        Start-SchListener
        Write-Output 'SCH review listener ready. Existing task settings and daily limits were preserved.'
    } catch {
        $errorRecord = $_
        if ($changed.Count) {
            try { Stop-SchListener }
            finally {
                if ($started) {
                    try {
                        & $node $deploy --disable
                        if ($LASTEXITCODE -ne 0) { throw 'disable' }
                    } catch { Write-Warning 'Could not disable photo uploads. Verify Firestore before accepting photos.' }
                }
            }
            $failed = @()
            foreach ($name in $changed) {
                $saved = Join-Path $backup $name
                $target = Join-Path $root $name
                try {
                    if (Test-Path -LiteralPath $saved -PathType Leaf) { Copy-SchVerified $saved $target }
                    elseif (Test-Path -LiteralPath $target -PathType Leaf) { Remove-Item -LiteralPath $target }
                } catch { $failed += $name }
            }
            if ($failed.Count) { throw ('Incomplete recovery. Restore from the backup before restarting: ' + ($failed -join ', ')) }
        }
        if ((Get-ScheduledTask @task).State -eq 'Ready' -and !(Get-SchListener)) { Start-SchListener -Rollback }
        Write-Warning 'The upgrade did not complete. Previous files and task registration retained.'
        throw $errorRecord
    }
} catch {
    Write-Warning 'Run under the Windows account that owns the SCH task. If access is denied, use Run as administrator with that same account.'
    if (Get-Variable -Name backup -ErrorAction SilentlyContinue) { Write-Warning "Worker backup folder: $backup" }
    throw
} finally {
    Pop-Location
    $env:NODE_PATH = $oldModules
    if ($acquired) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
