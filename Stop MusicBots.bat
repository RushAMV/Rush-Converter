@echo off
title Stop MusicBots

echo.
echo ==================================
echo       STOPPING MUSICBOTS
echo ==================================
echo.

taskkill /FI "WINDOWTITLE eq MusicBots - Telegram Bot*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq MusicBots - Web Server*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq MusicBots - Cloudflare Tunnel*" /T /F >nul 2>&1

echo.
echo MusicBots services stopped.
echo.
pause