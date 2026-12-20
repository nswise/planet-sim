@echo off
rem Double-click to play Talveno on this computer. It gets the latest version
rem (if this folder came from git), installs the build tool the first time,
rem builds the world, then serves it at http://localhost:8123 and opens it.
setlocal
cd /d "%~dp0"
title Talveno

where node >nul 2>nul
if errorlevel 1 goto nonode

if not exist ".git" goto build
where git >nul 2>nul
if errorlevel 1 goto build
echo Getting the latest version...
git pull --ff-only
if errorlevel 1 echo Could not update, so you will play the version already here.

:build
if exist "node_modules\esbuild" goto compile
echo Installing the build tool, first time only...
call npm ci
if errorlevel 1 goto failed

:compile
echo Building the world, about a minute...
call npm run build:world
if errorlevel 1 goto failed

node tools\serve.mjs --open
pause
exit /b 0

:nonode
echo Node.js is not installed. Install the LTS version from https://nodejs.org
echo and then double-click Play.bat again.
pause
exit /b 1

:failed
echo.
echo The build failed. If the game was updated a moment ago, wait a few minutes
echo and try again. The newest build is also online at https://nswise.github.io/planet-sim/
pause
exit /b 1
