# Mini PC launcher for the existing SCH review installation, under the same user.
param([switch]$Live)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location -LiteralPath $root
$homeDir=Join-Path $env:LOCALAPPDATA 'SCH-review'
$agent=Join-Path $homeDir 'agent'
$node=Join-Path $agent 'node-v24.24.0-win-x64\node.exe'
$env:NODE_PATH=Join-Path $agent 'app\tools\review-worker\node_modules'
$env:PATH=(Split-Path $node)+';'+$env:PATH
$env:PYTHONUTF8='1'
$python=Join-Path $root '.venv\Scripts\python.exe'
if(!(Test-Path -LiteralPath $python)){
  if(Get-Command 'py.exe' -ErrorAction SilentlyContinue){
    $python=& py.exe -3 -c 'import sys;print(sys.executable)'
  }else{
    $runtime=Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1
    $python=Join-Path $runtime.InstallLocation 'dependencies\python\python.exe'
  }
}
$env:SCH_BANK_PYTHON=$python
$env:SCH_BANK_HEALTH=Join-Path $homeDir 'admissions.json'
& $python -B -c 'from tools import exam_admission; import pdfplumber, pypdfium2, PIL'
if($LASTEXITCODE){throw 'PDF engine unavailable'}
& $node -e "require('./tools/review-worker/admission.cjs')"
if($LASTEXITCODE){throw 'Firestore client unavailable'}
if($Live){
  & $node 'tools\review-worker\admission.cjs' '--live'
  exit $LASTEXITCODE
}
Write-Output 'Review runtime available.'
