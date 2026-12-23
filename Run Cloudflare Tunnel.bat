@echo off
title MusicBots - Cloudflare Tunnel
cd /d "%~dp0"

echo Starting Cloudflare Tunnel...
cloudflared tunnel --url http://localhost:8000 > "%~dp0cloudflare.log" 2>&1

pause