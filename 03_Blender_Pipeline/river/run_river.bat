@echo off
set B="K:\blender5.4.0\blender-5.4.0-alpha+main.7ae63e844b0a-windows.amd64-release\blender.exe"
%B% -b "K:\GGGame\STRATA_River_Real\STRATA_River_Real.blend" -P "K:\GGGame\STRATA_River_Real\river_bake.py" -- 256 > "K:\GGGame\STRATA_River_Real\bake.log" 2>&1
%B% -b "K:\GGGame\STRATA_River_Real\STRATA_River_Bake.blend" -P "K:\GGGame\STRATA_River_Real\river_export.py" > "K:\GGGame\STRATA_River_Real\export.log" 2>&1
echo DONE > "K:\GGGame\STRATA_River_Real\river.done"
