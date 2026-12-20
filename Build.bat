@echo off
rem Joins the code in src\ into build\planet.js. Run after changing any file in src\.
cd /d "%~dp0"
call npm run build
if errorlevel 1 (pause & exit /b 1)
echo Built. Double-click Play.bat for the full-size moon, or open index.html for the old simulator.
timeout /t 2 >nul
