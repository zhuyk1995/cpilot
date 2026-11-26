@echo off
setlocal
cd /d "%~dp0.."

echo ==========================================
echo   CPilot - build Windows installer
echo ==========================================
echo.

REM mirrors: set as env so electron + electron-builder pick them up
REM without relying on custom .npmrc keys (npm 12 will drop those)
set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
set "ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/"

REM ---------------------------------------------------------------
REM [0/5] preflight: clear legacy output dirs, fail fast if locked
REM ---------------------------------------------------------------
echo [0/5] preflight
if exist "release\win-unpacked.tmp" rd /s /q "release\win-unpacked.tmp" 2>nul
if exist "release\win-unpacked" rd /s /q "release\win-unpacked" 2>nul

if exist "release\win-unpacked.tmp" goto locked
if exist "release\win-unpacked" goto locked

tasklist /fi "imagename eq CPilot.exe" 2>nul | find /i "CPilot.exe" >nul
if not errorlevel 1 (
  echo   WARN: CPilot.exe is running. Harmless for this build,
  echo         but close it if the installer complains about the target folder.
)

REM ---------------------------------------------------------------
REM [1/5] deps
REM ---------------------------------------------------------------
echo [1/5] npm ci
call npm ci --no-audit --no-fund
if errorlevel 1 goto fail

echo [2/5] stamp snapshot version
call npm run ci:version
if errorlevel 1 goto fail

echo [3/5] build renderer / main
call npm run build
if errorlevel 1 goto fail

REM ---------------------------------------------------------------
REM [4/5] package into a UNIQUE output dir
REM reusing release\ means one stale handle kills every later build,
REM so each build gets its own folder keyed by the stamped version
REM ---------------------------------------------------------------
for /f "usebackq delims=" %%v in (`node -p "require('./package.json').version"`) do set "VERSION=%%v"
if "%VERSION%"=="" goto nover

set "OUTDIR=build-out\%VERSION%"
echo [4/5] package with electron-builder -^> %OUTDIR%
call npx electron-builder --win --publish never --config.directories.output="%OUTDIR%"
if errorlevel 1 goto fail

REM ---------------------------------------------------------------
REM [5/5] publish artifact to release\
REM ---------------------------------------------------------------
echo [5/5] copy artifact to release\
if not exist "release" mkdir "release"
copy /y "%OUTDIR%\*.exe" "release" >nul
if errorlevel 1 goto nocopy
copy /y "%OUTDIR%\*.blockmap" "release\" >nul 2>nul

echo.
echo DONE. Artifact:
dir /b "release\*.exe"
echo.
if exist release explorer release
pause
exit /b 0

:locked
echo.
echo [x] ABORT: cannot clean legacy output dirs - they are locked.
echo.
echo     Locked path:
dir /b /s "release\win-unpacked.tmp" 2>nul
dir /b /s "release\win-unpacked" 2>nul
echo.
echo     Fix, in order of effort:
echo       1^) close every Explorer window parked inside release\
echo       2^) make sure no CPilot.exe / electron.exe is running
echo       3^) reboot - a handle left by a crashed build only clears on reboot
echo.
echo     The build is a no-op until this is cleared. Nothing was written.
goto fail

:nover
echo [x] ABORT: cannot read version from package.json
goto fail

:nocopy
echo [x] ABORT: packaged into %OUTDIR% but copy to release\ failed
echo     Artifact is still here: %OUTDIR%
goto fail

:fail
echo.
echo BUILD FAILED - see errors above
echo.
pause
exit /b 1
