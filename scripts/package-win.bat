@echo off
setlocal
cd /d "%~dp0.."

echo ==========================================
echo   CPilot - build Windows installer
echo ==========================================
echo.

echo [0/4] clean leftover output
if exist "release\win-unpacked.tmp" (
  rd /s /q "release\win-unpacked.tmp" 2>nul
  if exist "release\win-unpacked.tmp" (
    echo   WARN: release\win-unpacked.tmp is locked, build may fail with EBUSY.
    echo         close Explorer windows on release\, make sure CPilot.exe is not running,
    echo         or add this project folder to antivirus exclusions.
  )
)
if exist "release\win-unpacked" rd /s /q "release\win-unpacked" 2>nul

echo [1/4] npm ci
call npm ci --no-audit --no-fund
if errorlevel 1 goto fail

echo [2/4] stamp snapshot version
call npm run ci:version
if errorlevel 1 goto fail

echo [3/4] build renderer / main
call npm run build
if errorlevel 1 goto fail

echo [4/4] package with electron-builder
call npm run dist:win:ci
if errorlevel 1 goto fail

echo.
echo DONE. Output files:
dir /b release\*.exe
echo.
if exist release explorer release
pause
exit /b 0

:fail
echo.
echo BUILD FAILED - see errors above
echo.
echo If the error mentions EBUSY / EPERM / unlink / resource busy:
echo   1^) close any Explorer window opened on release\
echo   2^) make sure CPilot.exe is not running (Task Manager)
echo   3^) add this project folder to antivirus / DLP exclusions
echo   4^) retry, or build into a fresh folder:
echo        npx electron-builder --win --publish never --config.directories.output=release-check
pause
exit /b 1
