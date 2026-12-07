@echo off
cd /d "%~dp0"
echo %~dp0 | find /i "\Temp\" >nul && (echo This is running inside the zip preview. Right-click the zip, choose Extract All, then run start.bat in the extracted folder. & pause & exit /b)
set PY=
py -3 --version >nul 2>nul && set PY=py -3
if not defined PY python --version >nul 2>nul && set PY=python
if not defined PY (
  echo Python 3 was not found.
  echo Install it from https://www.python.org/downloads/ and tick "Add python.exe to PATH", then run start.bat again.
  pause
  exit /b
)
%PY% tools\serve.py
echo.
echo The server stopped. Read the message above, then press any key.
pause >nul
