@echo off
setlocal
cd /d "%~dp0\.."
title Building VTuber Subtitle Studio

where bun >nul 2>nul
if %errorlevel% neq 0 (
    echo Bun is not installed. Get it from https://bun.sh and run this again.
    pause
    exit /b 1
)

where cargo >nul 2>nul
if %errorlevel% neq 0 (
    echo Rust is not installed. Get it from https://rustup.rs and run this again.
    pause
    exit /b 1
)

call bun install --frozen-lockfile || goto failed
call bun run package --edition free --no-installer || goto failed

echo.
echo The program is in dist\windows-free. Open VTuber-Subtitle-Studio.exe there.
pause
exit /b 0

:failed
echo.
echo The build did not finish. The lines above say why.
pause
exit /b 1
