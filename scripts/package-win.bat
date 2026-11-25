@echo off
setlocal
cd /d "%~dp0.."

echo ==========================================
echo   CPilot - build Windows installer
echo ==========================================
echo.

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
pause
exit /b 1
