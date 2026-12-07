import unreal, json, os, traceback
out = {}
try:
    W = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    RL = unreal.RenderingLibrary; KM = unreal.MaterialLibrary
    L = lambda n: unreal.load_asset("/Game/Garage/Paint/" + n)
    rt = {n: L(n) for n in ["RT_PaintC", "RT_PaintA", "RT_DecalC", "RT_DecalA", "RT_Stroke", "RT_Tmp"]}
    for r in rt.values(): RL.clear_render_target2d(W, r, unreal.LinearColor(0, 0, 0, 0))
    B = KM.create_dynamic_material_instance(W, L("M_PaintBrush")); C = KM.create_dynamic_material_instance(W, L("M_PaintCommit"))
    D = KM.create_dynamic_material_instance(W, L("M_PaintDecal")); K = KM.create_dynamic_material_instance(W, L("M_PaintCopy"))
    K.set_texture_parameter_value("Src", rt["RT_Tmp"])
    def pp(m, target):
        RL.draw_material_to_render_target(W, rt["RT_Tmp"], m); RL.draw_material_to_render_target(W, target, K)
    B.set_texture_parameter_value("PrevTex", rt["RT_Stroke"])
    segs = [((-23, -40, 30), (-23, 10, 45)), ((-23, 10, 45), (-23, 30, 25))]
    for k in range(8):
        a, b = segs[min(k, 1)]
        B.set_vector_parameter_value(f"A{k}", unreal.LinearColor(*a, 0)); B.set_vector_parameter_value(f"B{k}", unreal.LinearColor(*b, 0))
        B.set_vector_parameter_value(f"N{k}", unreal.LinearColor(-1, 0, 0, 0))
    B.set_scalar_parameter_value("Count", 2); B.set_scalar_parameter_value("Radius", 5.6); B.set_scalar_parameter_value("Spray", 1); B.set_scalar_parameter_value("Zone", -1)
    pp(B, rt["RT_Stroke"])
    C.set_texture_parameter_value("StrokeTex", rt["RT_Stroke"]); C.set_texture_parameter_value("PrevC", rt["RT_PaintC"]); C.set_texture_parameter_value("PrevA", rt["RT_PaintA"])
    col = unreal.LinearColor(1.0, 0.027, 0.124, 1)
    C.set_vector_parameter_value("Color", col); C.set_scalar_parameter_value("Opacity", 1); C.set_scalar_parameter_value("Erase", 0)
    C.set_scalar_parameter_value("Pass", 0); pp(C, rt["RT_PaintC"]); C.set_scalar_parameter_value("Pass", 1); pp(C, rt["RT_PaintA"])
    # decal on the left fairing, /// STRATA, 22 cm
    half = 11.0
    D.set_vector_parameter_value("C", unreal.LinearColor(-23.5, -15.3, 35.3, 0))
    # frame for n = (-1,0,0): U = cross(n, Z) = (0,1,0), V = cross(U, n) = (0,0,1)
    D.set_vector_parameter_value("U", unreal.LinearColor(0, 1 / half, 0, 0)); D.set_vector_parameter_value("V", unreal.LinearColor(0, 0, 1 / half, 0))
    D.set_vector_parameter_value("Nf", unreal.LinearColor(-1, 0, 0, 0)); D.set_vector_parameter_value("Nraw", unreal.LinearColor(-1, 0, 0, 0))
    D.set_scalar_parameter_value("Depth", 7.7); D.set_vector_parameter_value("Cell", unreal.LinearColor(0.5, 0.5, 0.25, 0.5))
    D.set_vector_parameter_value("Color", unreal.LinearColor(0.83, 0.79, 0.70, 1))
    D.set_texture_parameter_value("PrevC", rt["RT_DecalC"]); D.set_texture_parameter_value("PrevA", rt["RT_DecalA"])
    D.set_scalar_parameter_value("Pass", 0); pp(D, rt["RT_DecalC"]); D.set_scalar_parameter_value("Pass", 1); pp(D, rt["RT_DecalA"])
    RL.export_render_target(W, rt["RT_PaintA"], unreal.Paths.project_saved_dir(), "painttest_A.hdr")
    RL.export_render_target(W, rt["RT_DecalA"], unreal.Paths.project_saved_dir(), "painttest_DA.hdr")
    # look at the left side of the bike
    unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).set_level_viewport_camera_info(unreal.Vector(-330, -15, 60), unreal.Rotator(roll=0, pitch=-5, yaw=0))
    out["ok"] = True
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(os.path.join(unreal.Paths.project_saved_dir(), "strata_pt.json"), "w"))
