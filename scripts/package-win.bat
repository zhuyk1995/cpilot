@echo off
setlocal
cd /d "%~dp0.."

echo ==========================================
echo   CPilot - build Windows installer
echo ==========================================
echo.
REM usage: package-win.bat [release]
REM   (no arg)  snapshot build, version = <base>-dev.<time>.<sha>
REM   release   use the version written in package.json as-is (0.1.0 ...)
echo.

REM mirrors: set as env so electron + electron-builder pick them up
REM without relying on custom .npmrc keys (npm 12 will drop those)
set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
set "ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/"

REM clear NODE_OPTIONS: a safety-delete shim injected by some dev tools makes
REM electron-builder's locale pruning (electronLanguages) fail with
REM SAFE_DELETE_BULK_CONFIRM_REQUIRED. Harmless to clear here, and it is the
REM documented workaround (docs/04 §7②).
set "NODE_OPTIONS="

REM ---------------------------------------------------------------
REM [0/6] preflight: clear legacy dirs, but NEVER block on them
REM this build writes to build-out\<version>, so a stale handle on
REM release\win-unpacked* is irrelevant. warn, continue.
REM ---------------------------------------------------------------
echo [0/6] preflight
if exist "release\win-unpacked.tmp" rd /s /q "release\win-unpacked.tmp" 2>nul
if exist "release\win-unpacked" rd /s /q "release\win-unpacked" 2>nul

if exist "release\win-unpacked.tmp" echo   NOTE: release\win-unpacked.tmp is locked, ignoring it.
if exist "release\win-unpacked" echo   NOTE: release\win-unpacked is locked, ignoring it.
if exist "release\win-unpacked.tmp" echo         stale handles clear on reboot; output does not use this dir.

tasklist /fi "imagename eq CPilot.exe" 2>nul | find /i "CPilot.exe" >nul
if not errorlevel 1 (
  echo   WARN: CPilot.exe is running. Harmless for this build,
  echo         but close it if the installer complains about the target folder.
)

REM ---------------------------------------------------------------
REM [1/5] deps
REM ---------------------------------------------------------------
echo [1/6] npm ci
call npm ci --no-audit --no-fund
if errorlevel 1 goto fail

echo [2/6] version
if /i "%~1"=="release" (
  echo   mode: release - keep package.json version, no -dev suffix
  call npm run ci:version -- --release
) else (
  echo   mode: snapshot - append -dev.^<time^>.^<sha^>
  call npm run ci:version
)
if errorlevel 1 goto fail

echo [3/6] build renderer / main
call npm run build
if errorlevel 1 goto fail

REM ---------------------------------------------------------------
REM [4/6] package into a UNIQUE output dir
REM reusing release\ means one stale handle kills every later build,
REM so each build gets its own folder keyed by the stamped version
REM ---------------------------------------------------------------
for /f "usebackq delims=" %%v in (`node -p "require('./package.json').version"`) do set "VERSION=%%v"
if "%VERSION%"=="" goto nover

set "OUTDIR=build-out\%VERSION%"
echo [4/6] package with electron-builder -^> %OUTDIR%
call npx electron-builder --win --publish never --config.directories.output="%OUTDIR%"
if errorlevel 1 goto fail

REM ---------------------------------------------------------------
REM [5/6] publish artifact to release\
REM ---------------------------------------------------------------
echo [5/6] copy artifact to release\
if not exist "release" mkdir "release"
copy /y "%OUTDIR%\*.exe" "release" >nul
if errorlevel 1 goto nocopy
copy /y "%OUTDIR%\*.blockmap" "release" >nul 2>nul

REM ---------------------------------------------------------------
REM [6/6] generate latest.json
REM notes are taken from the first entry of CHANGELOG.md, so the
REM update dialog shows what changed instead of just a version.
REM ---------------------------------------------------------------
echo [6/6] generate latest.json
node scripts\make-update-manifest.mjs --from-dir "%OUTDIR%"
if errorlevel 1 goto nomanifest

copy /y "%OUTDIR%\latest.json" "release" >nul
if errorlevel 1 goto nomanifest

echo.
echo DONE. Version %VERSION%
echo Artifacts:
dir /b "release\*.exe" "release\latest.json"
echo.
echo   Upload the exe AND latest.json into the same directory.
echo   Order: exe first, then latest.json. Keep the file name unchanged.
echo.
for %%f in ("release\*.exe") do explorer /select,"%%~ff"
pause
exit /b 0

:nover
echo [x] ABORT: cannot read version from package.json
goto fail

:nocopy
echo [x] ABORT: packaged into %OUTDIR% but copy to release\ failed
echo     Artifact is still here: %OUTDIR%
goto fail

:nomanifest
echo [x] ABORT: latest.json was not generated (see messages above)
echo     The installer itself is fine: %OUTDIR%
echo     Fix the cause, then either rerun this script or run:
echo       node scripts\make-update-manifest.mjs --from-dir "%OUTDIR%"
goto fail

:fail
echo.
echo BUILD FAILED - see errors above
echo.
pause
exit /b 1
