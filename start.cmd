@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

rem  TT Arena - start the whole app. Run it from a terminal (e.g. VS Code: .\start.cmd):
rem  everything runs inside THAT terminal, no extra windows. Press Ctrl+C to stop.
rem    start.cmd          development: API + React dev server (hot reload), opens the browser
rem    start.cmd prod     production build: one server for API + app, opens the browser
rem    start.cmd check    only check the setup, start nothing
rem    start.cmd stop     stop a running TT Arena and exit
rem    start.cmd admin    create an admin account (or make an existing player admin)
rem
rem  Before starting, any TT Arena already running from THIS folder (API, web dev server and
rem  their windows) is stopped, so a fresh copy starts. Other Node apps are never touched.

set "MODE=%~1"
if "%MODE%"=="" set "MODE=dev"
if /i not "%MODE%"=="dev" if /i not "%MODE%"=="prod" if /i not "%MODE%"=="check" if /i not "%MODE%"=="stop" if /i not "%MODE%"=="admin" (
  echo Usage: start.cmd [dev ^| prod ^| check ^| stop ^| admin]
  exit /b 1
)

echo.
echo  ==============================
echo     TT Arena  ^|  mode: %MODE%
echo  ==============================
echo.

rem ---- 1. Node.js ----------------------------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo [x] Node.js is not installed. Install Node 20 or newer from https://nodejs.org and run this again.
  goto :fail
)
for /f "delims=" %%v in ('node -v') do set "NODE_VERSION=%%v"
for /f "tokens=1 delims=." %%m in ("!NODE_VERSION:v=!") do set "NODE_MAJOR=%%m"
if !NODE_MAJOR! LSS 20 (
  echo [x] Node !NODE_VERSION! is too old. TT Arena needs Node 20 or newer.
  goto :fail
)
echo [ok] Node !NODE_VERSION!

rem ---- 1b. Stop a TT Arena that is already running (not needed to create an admin) ----------
if /i "%MODE%"=="admin" goto :after_stop
if /i "%MODE%"=="check" ( set "TT_ACTION=list" ) else set "TT_ACTION=stop"
call :stop_running
set "SR=!ERRORLEVEL!"
if "!SR!"=="1" goto :fail
if "!SR!"=="2" set "TT_RUNNING=1"
if /i "%MODE%"=="stop" goto :end
:after_stop

rem ---- 2. server\.env --------------------------------------------------------------------
if not exist "server\.env" (
  echo [x] server\.env is missing.
  echo     Copy server\.env.example to server\.env and fill in MONGODB_URI and the JWT secrets.
  goto :fail
)
set "API_PORT=5000"
for /f "usebackq tokens=1,* delims==" %%a in ("server\.env") do (
  if /i "%%a"=="PORT" set "API_PORT=%%b"
)
set "API_PORT=!API_PORT: =!"
echo [ok] server\.env found ^(API port !API_PORT!^)

rem ---- 3. Dependencies (installed only the first time) --------------------------------
if not exist "server\node_modules" (
  if /i "%MODE%"=="check" ( echo [i] server packages not installed yet - they will be installed on start ) else (
    echo [..] Installing server packages...
    call npm --prefix server install --no-audit --no-fund || goto :fail
  )
) else echo [ok] server packages installed
if not exist "client\node_modules" (
  if /i "%MODE%"=="check" ( echo [i] client packages not installed yet - they will be installed on start ) else (
    echo [..] Installing client packages...
    call npm --prefix client install --no-audit --no-fund || goto :fail
  )
) else echo [ok] client packages installed
if /i "%MODE%"=="admin" goto :admin

rem ---- 4. Ports must be free --------------------------------------------------------------
set "PORTS=!API_PORT!"
if /i not "%MODE%"=="prod" set "PORTS=!API_PORT! 5173"
if defined TT_RUNNING (
  echo [i] port check skipped - the running TT Arena will be stopped first
  goto :ports_ok
)
set "BUSY="
for %%p in (!PORTS!) do (
  netstat -ano -p tcp | findstr /r /c:":%%p .*LISTENING" >nul && (
    echo [x] Port %%p is used by another app ^(not this TT Arena^).
    set "BUSY=1"
  )
)
if defined BUSY (
  echo     Close that app ^(or change PORT in server\.env^) and try again.
  goto :fail
)
echo [ok] ports !PORTS! are free
:ports_ok

if /i "%MODE%"=="check" (
  echo.
  echo Setup looks good. Run start.cmd to launch.
  goto :end
)
if /i "%MODE%"=="prod" goto :prod

rem ---- 5a. Development: API in the background of this terminal, Vite in the foreground ----
echo.
echo [..] Starting the API in this terminal...
start "" /b cmd /c "cd /d "%~dp0server" && npm run dev"
call :wait_api || goto :fail_stop
echo.
echo  TT Arena API is up. Starting the web app - the browser opens when it is ready.
echo  Press Ctrl+C to stop everything.
echo.
cd /d "%~dp0client"
set "VITE_DEV_API_TARGET=http://localhost:!API_PORT!"
call npm run dev -- --open
rem Vite stopped (Ctrl+C or q): make sure the background API stops too.
cd /d "%~dp0"
set "TT_ACTION=stop"
call :stop_running >nul
echo [ok] TT Arena stopped
goto :end

rem ---- 5b. Production: one server in the foreground of this terminal -----------------------
:prod
echo.
echo [..] Building the web app...
call npm --prefix client run build || goto :fail
echo [..] Building the server...
call npm --prefix server run build || goto :fail
set "TT_URL=http://localhost:!API_PORT!"
echo.
echo  Starting TT Arena on !TT_URL! - the browser opens when it is ready.
echo  Press Ctrl+C to stop.
echo.
rem Small helper: wait for the health check, then open the browser (gives up after ~2 minutes).
start "" /b powershell -NoProfile -Command "for ($i = 0; $i -lt 60; $i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 ($env:TT_URL + '/api/health') | Out-Null; Start-Process $env:TT_URL; break } catch { Start-Sleep 2 } }"
cd /d "%~dp0server"
set "NODE_ENV=production"
set "SERVE_CLIENT_DIR=..\client\dist"
set "CLIENT_ORIGIN=!TT_URL!"
node dist\server.js
echo [ok] TT Arena stopped
goto :end

rem ---- Admin account: SEED_ADMIN_NAME / _EMAIL / _PASSWORD come from server\.env when filled in;
rem      the seed script asks for anything missing (password typed hidden).
rem      If the email already belongs to a player, that player becomes admin (password unchanged).
:admin
echo.
echo  Create an admin account. If the email is already registered, that account becomes admin
echo  and keeps its own password.
echo.
call npm --prefix server run --silent seed:admin
if errorlevel 1 goto :fail
echo.
echo [ok] Done. Start the app with start.cmd, log in with this email and open Admin ^> Settings ^& QR
echo      to get the TV display link and the join QR code.
goto :end

rem ---- Waits until the API health check answers (~90 s max) --------------------------------
:wait_api
echo [..] Waiting for the API to connect to MongoDB...
set /a TRIES=0
:waitloop
set /a TRIES+=1
curl -s -f -o nul -m 3 "http://localhost:!API_PORT!/api/health" >nul 2>nul && exit /b 0
if !TRIES! GEQ 45 (
  echo [x] The API did not answer within ~90 seconds. See the API output above
  echo     ^(for example a wrong MONGODB_URI, or your IP not allowed in Atlas Network Access^).
  exit /b 1
)
ping -n 3 127.0.0.1 >nul
goto :waitloop

rem ---- Stops processes started from this folder: node / esbuild / cmd whose command line
rem      points into the project (never this launcher itself). TT_ACTION=list only shows them.
:stop_running
set "TT_ROOT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = $env:TT_ROOT.TrimEnd('\').ToLower();" ^
  "$listOnly = $env:TT_ACTION -ieq 'list';" ^
  "$procs = @(Get-CimInstance Win32_Process | Where-Object { @('node.exe','esbuild.exe','cmd.exe') -contains $_.Name.ToLower() -and $_.CommandLine -and $_.CommandLine.ToLower().Contains($root) -and $_.CommandLine.ToLower() -notmatch 'start\.cmd' });" ^
  "if ($procs.Count -eq 0) { Write-Host '[ok] no TT Arena running yet'; exit 0 }" ^
  "$ports = @{}; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $ports[[int]$_.OwningProcess] += @($_.LocalPort) };" ^
  "Write-Host ('[..] TT Arena is already running ({0} process(es)):' -f $procs.Count);" ^
  "foreach ($p in $procs) {" ^
  "  $what = if ($p.Name -ieq 'cmd.exe') { 'console window' } elseif ($p.CommandLine -match 'vite') { 'web dev server' } elseif ($p.CommandLine -match 'esbuild') { 'esbuild helper' } elseif ($p.CommandLine -match 'dist[\\/]server\.js') { 'API (production)' } elseif ($p.CommandLine -match 'tsx') { 'API (dev)' } else { 'node' };" ^
  "  $on = if ($ports.ContainsKey([int]$p.ProcessId)) { ' - port ' + (($ports[[int]$p.ProcessId] | Sort-Object -Unique) -join ', ') } else { '' };" ^
  "  Write-Host ('       PID {0,-6} {1}{2}' -f $p.ProcessId, $what, $on) };" ^
  "if ($listOnly) { Write-Host '[i] start.cmd will stop these and start a fresh copy'; exit 2 }" ^
  "$failed = 0;" ^
  "foreach ($p in $procs) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop } catch { if (Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue) { $failed++ } } };" ^
  "Start-Sleep -Milliseconds 1000;" ^
  "if ($failed -gt 0) { Write-Host ('[x] {0} process(es) could not be stopped - try running as administrator.' -f $failed); exit 1 }" ^
  "Write-Host '[ok] stopped the running TT Arena'"
exit /b %ERRORLEVEL%

:fail_stop
set "TT_ACTION=stop"
call :stop_running >nul

:fail
echo.
echo Start failed - see the message above.
pause
exit /b 1

:end
endlocal
exit /b 0
) { $cfg[$Matches[1]] = $Matches[2].Trim().Trim([char]34) } } };" ^
  "$pick = { param($k) $v = [Environment]::GetEnvironmentVariable($k); if ($v) { $v } else { $cfg[$k] } };" ^
  "$email = & $pick 'SEED_ADMIN_EMAIL'; if ($email) { Write-Host ('Admin email: ' + $email + '  (from server\.env)') } else { $email = (Read-Host 'Admin email').Trim() };" ^
  "$name = & $pick 'SEED_ADMIN_NAME'; if ($name) { Write-Host ('Full name:   ' + $name + '  (from server\.env)') } else { $name = (Read-Host 'Full name').Trim() };" ^
  "$pw = & $pick 'SEED_ADMIN_PASSWORD'; if ($pw) { Write-Host 'Password:    ******  (from server\.env)' };" ^
  "if (-not $pw) {" ^
  "  $plain = { param($s) [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) };" ^
  "  $pw = & $plain (Read-Host 'Password (8+ chars, a letter and a number)' -AsSecureString);" ^
  "  $pw2 = & $plain (Read-Host 'Confirm password' -AsSecureString);" ^
  "  if ($pw -cne $pw2) { Write-Host '[x] Passwords do not match.'; exit 1 } };" ^
  "$env:SEED_ADMIN_EMAIL = $email; $env:SEED_ADMIN_NAME = $name; $env:SEED_ADMIN_PASSWORD = $pw;" ^
  "Write-Host ''; Write-Host '[..] Connecting to MongoDB...';" ^
  "& npm.cmd --prefix server run --silent seed:admin; exit $LASTEXITCODE"
if errorlevel 1 goto :fail
echo.
echo [ok] Done. Start the app with start.cmd, log in with this email and open Admin ^> Settings ^& QR
echo      to get the TV display link and the join QR code.
goto :end

rem ---- Waits until the API health check answers (~90 s max) --------------------------------
:wait_api
echo [..] Waiting for the API to connect to MongoDB...
set /a TRIES=0
:waitloop
set /a TRIES+=1
curl -s -f -o nul -m 3 "http://localhost:!API_PORT!/api/health" >nul 2>nul && exit /b 0
if !TRIES! GEQ 45 (
  echo [x] The API did not answer within ~90 seconds. See the API output above
  echo     ^(for example a wrong MONGODB_URI, or your IP not allowed in Atlas Network Access^).
  exit /b 1
)
ping -n 3 127.0.0.1 >nul
goto :waitloop

rem ---- Stops processes started from this folder: node / esbuild / cmd whose command line
rem      points into the project (never this launcher itself). TT_ACTION=list only shows them.
:stop_running
set "TT_ROOT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = $env:TT_ROOT.TrimEnd('\').ToLower();" ^
  "$listOnly = $env:TT_ACTION -ieq 'list';" ^
  "$procs = @(Get-CimInstance Win32_Process | Where-Object { @('node.exe','esbuild.exe','cmd.exe') -contains $_.Name.ToLower() -and $_.CommandLine -and $_.CommandLine.ToLower().Contains($root) -and $_.CommandLine.ToLower() -notmatch 'start\.cmd' });" ^
  "if ($procs.Count -eq 0) { Write-Host '[ok] no TT Arena running yet'; exit 0 }" ^
  "$ports = @{}; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $ports[[int]$_.OwningProcess] += @($_.LocalPort) };" ^
  "Write-Host ('[..] TT Arena is already running ({0} process(es)):' -f $procs.Count);" ^
  "foreach ($p in $procs) {" ^
  "  $what = if ($p.Name -ieq 'cmd.exe') { 'console window' } elseif ($p.CommandLine -match 'vite') { 'web dev server' } elseif ($p.CommandLine -match 'esbuild') { 'esbuild helper' } elseif ($p.CommandLine -match 'dist[\\/]server\.js') { 'API (production)' } elseif ($p.CommandLine -match 'tsx') { 'API (dev)' } else { 'node' };" ^
  "  $on = if ($ports.ContainsKey([int]$p.ProcessId)) { ' - port ' + (($ports[[int]$p.ProcessId] | Sort-Object -Unique) -join ', ') } else { '' };" ^
  "  Write-Host ('       PID {0,-6} {1}{2}' -f $p.ProcessId, $what, $on) };" ^
  "if ($listOnly) { Write-Host '[i] start.cmd will stop these and start a fresh copy'; exit 2 }" ^
  "$failed = 0;" ^
  "foreach ($p in $procs) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop } catch { if (Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue) { $failed++ } } };" ^
  "Start-Sleep -Milliseconds 1000;" ^
  "if ($failed -gt 0) { Write-Host ('[x] {0} process(es) could not be stopped - try running as administrator.' -f $failed); exit 1 }" ^
  "Write-Host '[ok] stopped the running TT Arena'"
exit /b %ERRORLEVEL%

:fail_stop
set "TT_ACTION=stop"
call :stop_running >nul

:fail
echo.
echo Start failed - see the message above.
pause
exit /b 1

:end
endlocal
exit /b 0
