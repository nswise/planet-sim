@echo off
rem Builds the full-size moon (world.html) from the latest code, then opens it.
cd /d "%~dp0"
echo Building the world... (about a minute)
call npm run build:world
if errorlevel 1 (
  echo.
  echo The build failed: one of the agents is probably in the middle of a change.
  echo Wait a few minutes and try again.
  pause
  exit /b 1
)
start "" "%~dp0world.html"
