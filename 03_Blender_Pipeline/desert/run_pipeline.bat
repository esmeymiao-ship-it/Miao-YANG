@echo off
"K:\blender5.4.0\blender-5.4.0-alpha+main.7ae63e844b0a-windows.amd64-release\blender.exe" -b "K:\GGGame\STRATA_Desert_Real\STRATA_Desert_Real.blend" -P "K:\GGGame\STRATA_Desert_Real\bake_lightmaps.py" -- 384 > "K:\GGGame\STRATA_Desert_Real\export_bake_full.log" 2>&1
"K:\blender5.4.0\blender-5.4.0-alpha+main.7ae63e844b0a-windows.amd64-release\blender.exe" -b "K:\GGGame\STRATA_Desert_Real\STRATA_Desert_Bake.blend" -P "K:\GGGame\STRATA_Desert_Real\export_desert.py" > "K:\GGGame\STRATA_Desert_Real\export_glb.log" 2>&1
"K:\blender5.4.0\blender-5.4.0-alpha+main.7ae63e844b0a-windows.amd64-release\blender.exe" -b "K:\GGGame\STRATA_Desert_Real\STRATA_Desert_Real.blend" -P "K:\GGGame\STRATA_Desert_Real\render_panos.py" -- 256 450,760,1050 2048 > "K:\GGGame\STRATA_Desert_Real\export_pano.log" 2>&1
echo DONE > "K:\GGGame\STRATA_Desert_Real\pipeline.done"
