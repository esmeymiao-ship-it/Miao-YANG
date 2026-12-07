@echo off
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 goto usepy
python launch.py
goto done
:usepy
py -3 launch.py
:done
if errorlevel 1 pause
