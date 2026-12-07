@echo off
:wait
tasklist /FI "IMAGENAME eq UnrealEditor.exe" | find /I "UnrealEditor.exe" >nul
if not errorlevel 1 (
  timeout /t 2 /nobreak >nul
  goto wait
)
timeout /t 3 /nobreak >nul
call "K:\UE_5.8\Engine\Build\BatchFiles\Build.bat" STAREditor Win64 Development -Project="K:\UE Projects\STAR\STAR.uproject" -WaitMutex > "K:\GGGame\STRATA_River_Real\ue_export\build_log.txt" 2>&1
echo BUILD_EXIT=%errorlevel% >> "K:\GGGame\STRATA_River_Real\ue_export\build_log.txt"
start "" "K:\UE_5.8\Engine\Binaries\Win64\UnrealEditor.exe" "K:\UE Projects\STAR\STAR.uproject"
