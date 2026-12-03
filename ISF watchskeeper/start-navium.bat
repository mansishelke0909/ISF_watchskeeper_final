@echo off
cd /d "%~dp0"
title Navium server - keep this window open
echo Starting Navium at http://localhost:5180 ...
node server.js
pause
