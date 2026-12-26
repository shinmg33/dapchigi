@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -B tools\bank_editor.py
  goto finish
)
where py.exe >nul 2>nul
if not errorlevel 1 (
  py -3 -B tools\bank_editor.py
  goto finish
)
powershell.exe -NoProfile -Command "$runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1; if ($runtime) { $deps=Join-Path $runtime.InstallLocation 'dependencies'; $env:Path=(Join-Path $deps 'node\bin')+';'+$env:Path; $python=Join-Path $deps 'python\python.exe' } else { $python='python.exe' }; & $python -B tools/bank_editor.py; exit $LASTEXITCODE"
:finish
if errorlevel 1 (
  echo Check that Python 3.10 or later and Node.js 22 or later are installed.
  pause
)
