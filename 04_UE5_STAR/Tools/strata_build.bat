@echo off
rem STRATA: full build of the STAR editor module once the editor has closed, then reopen the project.
set "PRJ=K:\UE Projects\STAR"
set "LOG=%PRJ%\Saved\strata_build_log.txt"
echo waiting for the editor to close > "%LOG%"
:wait
tasklist /FI "IMAGENAME eq UnrealEditor.exe" | find /I "UnrealEditor.exe" >nul
if not errorlevel 1 ( ping -n 3 127.0.0.1 >nul & goto wait )
if exist "%PRJ%\Source\STAR\StrataHandsData.h" del "%PRJ%\Source\STAR\StrataHandsData.h"
echo building >> "%LOG%"
call "K:\UE_5.8\Engine\Build\BatchFiles\Build.bat" STAREditor Win64 Development -Project="%PRJ%\STAR.uproject" -WaitMutex -FromMsBuild >> "%LOG%" 2>&1
if errorlevel 1 ( echo STRATA BUILD FAILED >> "%LOG%" & exit /b 1 )
echo STRATA BUILD OK >> "%LOG%"
start "" "K:\UE_5.8\Engine\Binaries\Win64\UnrealEditor.exe" "%PRJ%\STAR.uproject"
