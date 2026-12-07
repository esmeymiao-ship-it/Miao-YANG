# Save everything, close the editor, rebuild the STAR module from the command line, reopen the editor.
# (UCLASS layout changes cannot be live-coded.) Build output -> ue_export/build_log.txt
import unreal, os, subprocess
ROOT = r"K:\GGGame\STRATA_River_Real\ue_export"
PROJ = r"K:\UE Projects\STAR\STAR.uproject"
ENGINE = r"K:\UE_5.8\Engine"
unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
bat = os.path.join(ROOT, "restart_build.bat")
log = os.path.join(ROOT, "build_log.txt")
open(bat, "w").write(f'''@echo off
:wait
tasklist /FI "IMAGENAME eq UnrealEditor.exe" | find /I "UnrealEditor.exe" >nul
if not errorlevel 1 (
  timeout /t 2 /nobreak >nul
  goto wait
)
timeout /t 3 /nobreak >nul
call "{ENGINE}\\Build\\BatchFiles\\Build.bat" STAREditor Win64 Development -Project="{PROJ}" -WaitMutex > "{log}" 2>&1
echo BUILD_EXIT=%errorlevel% >> "{log}"
start "" "{ENGINE}\\Binaries\\Win64\\UnrealEditor.exe" "{PROJ}"
''')
subprocess.Popen(["cmd", "/c", bat], creationflags=0x00000008 | 0x00000200, close_fds=True)
unreal.log("[STRATA] restarting editor for a full STAR build")
unreal.SystemLibrary.quit_editor()
