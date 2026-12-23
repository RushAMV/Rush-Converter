@echo off
setlocal
title MusicBots Control Center

cd /d "%~dp0"

echo.
echo ==================================
echo       MUSICBOTS CONTROL CENTER
echo ==================================
echo.

echo [1/4] Starting Web Server...
start "MusicBots - Web Server" /D "%~dp0" "%~dp0.venv\Scripts\python.exe" -m http.server 8000 --bind 0.0.0.0 --directory "%~dp0webapp"

timeout /t 3 /nobreak >nul

echo [2/4] Starting Cloudflare Tunnel...
if exist "%~dp0cloudflare.log" del "%~dp0cloudflare.log"
start "MusicBots - Cloudflare Tunnel" "%~dp0Run Cloudflare Tunnel.bat"

echo [3/4] Waiting for Cloudflare URL...

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
 "$log = '%~dp0cloudflare.log';" ^
 "$deadline = (Get-Date).AddSeconds(60);" ^
 "$url = '';" ^
 "while ((Get-Date) -lt $deadline) {" ^
 "  if (Test-Path $log) {" ^
 "    $content = Get-Content $log -Raw -ErrorAction SilentlyContinue;" ^
 "    $m = [regex]::Match($content, 'https://[a-zA-Z0-9-]+\.trycloudflare\.com');" ^
 "    if ($m.Success) { $url = $m.Value; break }" ^
 "  }" ^
 "  Start-Sleep -Seconds 1" ^
 "}" ^
 "if ($url) { Set-Content -Path '%~dp0webapp_url.txt' -Value $url -Encoding ASCII; Write-Host 'Cloudflare URL:' $url; exit 0 }" ^
 "else { Write-Host 'ERROR: Cloudflare URL not found after 60 seconds.'; exit 1 }"

if errorlevel 1 (
    echo.
    echo Cloudflare failed to provide a URL.
    echo Check cloudflare.log for details.
    pause
    exit /b 1
)

echo.
echo [4/4] Starting Telegram Bot...
start "MusicBots - Telegram Bot" /D "%~dp0" "%~dp0.venv\Scripts\python.exe" bot.py

echo.
echo ==================================
echo       MUSICBOTS IS STARTING
echo ==================================
echo.
echo Keep all three service windows open.
echo.
pause