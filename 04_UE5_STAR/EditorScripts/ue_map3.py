# STRATA desert: Cycles-baked lightmaps on the desert static meshes (web desert_real.js realMaterial)
#   tri-planar scanned PBR in world space + lightmap on UV0 (stored as irradiance/4, sRGB) -> emissive = 4 * lm * albedo * Gain
import unreal, json, os, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_map3_log.json")
out = {"steps": [], "warn": []}
def note(*a):
    s = " ".join(str(x) for x in a); out["steps"].append(s); unreal.log("[STRATA] " + s)
def warn(*a):
    s = " ".join(str(x) for x in a); out["warn"].append(s); unreal.log_warning("[STRATA] " + s)
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
AT = unreal.AssetToolsHelpers.get_asset_tools()
MEL = unreal.MaterialEditingLibrary
EAL = unreal.EditorAssetLibrary
F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
F1 = unreal.CustomMaterialOutputType.CMOT_FLOAT1
def norm(s): return "".join(ch for ch in s.lower() if ch.isalnum())
def new_asset(path, name, cls, fac):
    full = f"{path}/{name}"
    if EAL.does_asset_exist(full):     # reuse (deleting a referenced asset can block on a dialog)
        a = unreal.load_asset(full)
        if isinstance(a, unreal.Material): MEL.delete_all_material_expressions(a)
        return a
    return AT.create_asset(name, path, cls, fac)

META = {   # web desert_meta.json
    "G_Bones": {"R Bone.001": ("worn_cracked_plaster", 0.3, (1.0, 0.94, 0.84))},
    "G_Ceiling": {"R Ceiling.001": ("concrete_layers_02", 0.08, (0.6, 0.58, 0.6)), "R Ceiling.002": ("concrete_layers_02", 0.08, (0.6, 0.58, 0.6))},
    "G_Columns": {"R Concrete.001": ("concrete_layers_02", 0.07, (0.88, 0.85, 0.82)), "HazardOrange.001": (None, 0.2, (1, 1, 1))},
    "G_Dunes": {"R Dune.002": ("dense_sand", 0.2, (1.0, 0.92, 0.82))},
    "G_Terrain": {"R Sand": ("sand_02", 0.22, (1.0, 0.93, 0.84))},
    "G_Track": {"R Track.002": ("sand_02", 0.3, (0.62, 0.58, 0.54))},
    "G_Walls": {"R CaveWall.001": ("cliff_side", 0.06, (0.85, 0.8, 0.78))},
}

COMMON = """
float3 n = normalize(Nw); float3 w = pow(abs(n), 4.0); w /= (w.x + w.y + w.z);
float3 p = P / (S * 100.0);
float2 uvX = p.zy, uvY = p.xz, uvZ = p.xy;
"""
CODE_COL = COMMON + """
float3 a = Texture2DSample(Tex, TexSampler, uvX).rgb * w.x + Texture2DSample(Tex, TexSampler, uvY).rgb * w.y + Texture2DSample(Tex, TexSampler, uvZ).rgb * w.z;
float3 b = Texture2DSample(Tex, TexSampler, uvX * .31 + 7.3).rgb * w.x + Texture2DSample(Tex, TexSampler, uvY * .31 + 7.3).rgb * w.y + Texture2DSample(Tex, TexSampler, uvZ * .31 + 7.3).rgb * w.z;
float big = frac(sin(dot(floor(P.xy * 0.00025), float2(127.1, 311.7))) * 43758.5453);
return lerp(a, b, smoothstep(.35, .65, big) * .55) * Tint;
"""
CODE_ROUGH = COMMON + """
float r = Texture2DSample(Tex, TexSampler, uvX).g * w.x + Texture2DSample(Tex, TexSampler, uvY).g * w.y + Texture2DSample(Tex, TexSampler, uvZ).g * w.z;
return clamp(r, .35, 1.0);
"""
CODE_NOR = COMMON + """
float3 tX = float3(Texture2DSample(Tex, TexSampler, uvX).xy * 2 - 1, 0); tX.z = sqrt(saturate(1 - dot(tX.xy, tX.xy)));
float3 tY = float3(Texture2DSample(Tex, TexSampler, uvY).xy * 2 - 1, 0); tY.z = sqrt(saturate(1 - dot(tY.xy, tY.xy)));
float3 tZ = float3(Texture2DSample(Tex, TexSampler, uvZ).xy * 2 - 1, 0); tZ.z = sqrt(saturate(1 - dot(tZ.xy, tZ.xy)));
tX = float3(tX.xy + n.zy, abs(tX.z) * n.x);
tY = float3(tY.xy + n.xz, abs(tY.z) * n.y);
tZ = float3(tZ.xy + n.xy, abs(tZ.z) * n.z);
return normalize(tX.zyx * w.x + tY.xzy * w.y + tZ.xyz * w.z);
"""

def imp(name, kind):
    dst = "/Game/Realms/Tex"
    full = f"{dst}/T_{name}"
    if EAL.does_asset_exist(full): return unreal.load_asset(full)
    t = unreal.AssetImportTask(); t.filename = os.path.join(SRC, "tex", name + ".png"); t.destination_path = dst; t.destination_name = "T_" + name
    t.automated = True; t.save = False; t.replace_existing = True
    AT.import_asset_tasks([t])
    a = unreal.load_asset(full)
    if not a: warn("import failed", name); return None
    if kind == "lm":
        a.set_editor_property("srgb", True)
        a.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_DEFAULT)
        a.set_editor_property("max_texture_size", 4096)
    EAL.save_loaded_asset(a)
    return a

def master():
    M = new_asset("/Game/Realms/Materials", "M_StrataBaked", unreal.Material, unreal.MaterialFactoryNew())
    M.set_editor_property("tangent_space_normal", False)
    M.set_editor_property("two_sided", True)
    def tp(name, st, x, y):
        e = MEL.create_material_expression(M, unreal.MaterialExpressionTextureObjectParameter, x, y)
        e.set_editor_property("parameter_name", name); e.set_editor_property("sampler_type", st); return e
    S_ = unreal.MaterialSamplerType
    tD = tp("Diffuse", S_.SAMPLERTYPE_COLOR, -1100, -300); tD.set_editor_property("texture", unreal.load_asset("/Game/Realms/Tex/T_sand_02_diff"))
    tN = tp("Normal", S_.SAMPLERTYPE_NORMAL, -1100, 0); tN.set_editor_property("texture", unreal.load_asset("/Game/Realms/Tex/T_sand_02_nor"))
    tR = tp("Roughness", S_.SAMPLERTYPE_MASKS, -1100, 300); tR.set_editor_property("texture", unreal.load_asset("/Game/Realms/Tex/T_sand_02_rough"))
    lm = MEL.create_material_expression(M, unreal.MaterialExpressionTextureSampleParameter2D, -700, 500)
    lm.set_editor_property("parameter_name", "Lightmap"); lm.set_editor_property("texture", unreal.load_asset("/Game/Realms/Tex/T_G_Track_lm"))
    uv0 = MEL.create_material_expression(M, unreal.MaterialExpressionTextureCoordinate, -900, 500)
    MEL.connect_material_expressions(uv0, "", lm, "UVs")
    pos = MEL.create_material_expression(M, unreal.MaterialExpressionWorldPosition, -1100, 600)
    nrm = MEL.create_material_expression(M, unreal.MaterialExpressionVertexNormalWS, -1100, 700)
    def sp(name, v, y):
        e = MEL.create_material_expression(M, unreal.MaterialExpressionScalarParameter, -1100, y)
        e.set_editor_property("parameter_name", name); e.set_editor_property("default_value", v); return e
    S = sp("TileMetres", 4.0, 800); Gain = sp("LightmapGain", 4.0, 880); Flat = sp("FlatColor", 0.0, 960)
    Tint = MEL.create_material_expression(M, unreal.MaterialExpressionVectorParameter, -1100, 1040)
    Tint.set_editor_property("parameter_name", "Tint"); Tint.set_editor_property("default_value", unreal.LinearColor(1, 1, 1, 1))
    def cu(code, ot, ins, x, y):
        e = MEL.create_material_expression(M, unreal.MaterialExpressionCustom, x, y)
        e.set_editor_property("code", code); e.set_editor_property("output_type", ot)
        arr = []
        for nm in ins:
            ci = unreal.CustomInput(); ci.set_editor_property("input_name", nm); arr.append(ci)
        e.set_editor_property("inputs", arr); return e
    cC = cu(CODE_COL, F3, ["Tex", "P", "Nw", "S", "Tint"], -500, -300)
    cR = cu(CODE_ROUGH, F1, ["Tex", "P", "Nw", "S"], -500, 300)
    cN = cu(CODE_NOR, F3, ["Tex", "P", "Nw", "S"], -500, 0)
    for c, t in ((cC, tD), (cR, tR), (cN, tN)):
        MEL.connect_material_expressions(t, "", c, "Tex"); MEL.connect_material_expressions(pos, "", c, "P")
        MEL.connect_material_expressions(nrm, "", c, "Nw"); MEL.connect_material_expressions(S, "", c, "S")
    MEL.connect_material_expressions(Tint, "", cC, "Tint")
    # untextured slots (hazard orange): FlatColor = 1 uses Tint as the albedo
    base = MEL.create_material_expression(M, unreal.MaterialExpressionLinearInterpolate, -250, -300)
    MEL.connect_material_expressions(cC, "", base, "A"); MEL.connect_material_expressions(Tint, "", base, "B"); MEL.connect_material_expressions(Flat, "", base, "Alpha")
    # baked light: emissive = albedo * lightmap * gain
    m1 = MEL.create_material_expression(M, unreal.MaterialExpressionMultiply, -250, 400)
    MEL.connect_material_expressions(base, "", m1, "A"); MEL.connect_material_expressions(lm, "RGB", m1, "B")
    # while still on the river (s < 280) the banks of the desert terrain stay dim, like the web's dark cave
    rs = MEL.create_material_expression(M, unreal.MaterialExpressionCollectionParameter, -700, 1000)
    rs.set_editor_property("collection", unreal.load_asset("/Game/Realms/Materials/MPC_World")); rs.set_editor_property("parameter_name", "RouteS")
    fade = cu("return G * lerp(0.15, 1.0, smoothstep(120.0, 280.0, S));", F1, ["G", "S"], -400, 900)
    MEL.connect_material_expressions(Gain, "", fade, "G"); MEL.connect_material_expressions(rs, "", fade, "S")
    m2 = MEL.create_material_expression(M, unreal.MaterialExpressionMultiply, -100, 400)
    MEL.connect_material_expressions(m1, "", m2, "A"); MEL.connect_material_expressions(fade, "", m2, "B")
    MEL.connect_material_property(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(cR, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.connect_material_property(cN, "", unreal.MaterialProperty.MP_NORMAL)
    MEL.connect_material_property(m2, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(M); EAL.save_loaded_asset(M)
    return M

def run():
    for t in ("sand_02", "dense_sand", "cliff_side", "concrete_layers_02", "worn_cracked_plaster"):
        for k in ("diff", "nor", "rough"):
            if not unreal.load_asset(f"/Game/Realms/Tex/T_{t}_{k}"): warn("missing", t, k)
    lms = {g: imp(g + "_lm", "lm") for g in META}
    M = master()
    mis = {}
    for g, mats in META.items():
        for mname, (tex, scale, tint) in mats.items():
            mi = new_asset("/Game/Realms/Materials", f"MI_Baked_{g}_{norm(mname)}", unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
            MEL.set_material_instance_parent(mi, M)
            if tex:
                for k, pn in (("diff", "Diffuse"), ("nor", "Normal"), ("rough", "Roughness")):
                    MEL.set_material_instance_texture_parameter_value(mi, pn, unreal.load_asset(f"/Game/Realms/Tex/T_{tex}_{k}"))
            else:
                MEL.set_material_instance_scalar_parameter_value(mi, "FlatColor", 1.0)
                tint = (1.0, 0.25, 0.03)
            MEL.set_material_instance_texture_parameter_value(mi, "Lightmap", lms[g])
            MEL.set_material_instance_scalar_parameter_value(mi, "TileMetres", 1.0 / scale)
            MEL.set_material_instance_vector_parameter_value(mi, "Tint", unreal.LinearColor(*tint, 1))
            EAL.save_loaded_asset(mi); mis[(g, norm(mname))] = mi
    done = []
    seen = set()
    for a in EAS.get_all_level_actors():
        if not isinstance(a, unreal.StaticMeshActor): continue
        sm = a.static_mesh_component.static_mesh
        if not sm or not sm.get_path_name().startswith("/Game/Realms/Desert/Static") or sm.get_path_name() in seen: continue
        seen.add(sm.get_path_name())
        g = next((k for k in META if k.lower() in (sm.get_name() + " " + a.get_actor_label()).lower()), None)
        if not g: warn("no group for", sm.get_name(), a.get_actor_label()); continue
        for i, slot in enumerate(sm.static_materials):
            key = norm(str(slot.material_slot_name))
            mi = mis.get((g, key)) or next((v for (gg, kk), v in mis.items() if gg == g and (key.startswith(kk) or kk.startswith(key))), None)
            if mi: sm.set_material(i, mi); done.append(f"{g}:{key}")
            else: warn("no material", g, key)
        EAL.save_loaded_asset(sm)
    note("baked materials on", done)

def tag_realms():
    n = {"REALM_RIVER": 0, "REALM_DESERT": 0}
    for a in EAS.get_all_level_actors():
        tags = [str(t) for t in a.tags]
        if any(t in tags for t in ("STRATA_BIKE", "STRATA_WHEEL_F", "STRATA_WHEEL_R", "STRATA_ROUTE")): continue
        folder = str(a.get_folder_path())
        if folder.startswith("River/Bike"): continue
        realm = None
        if folder.startswith("Strata/Desert"): realm = "REALM_DESERT"
        elif isinstance(a, unreal.StaticMeshActor) and a.static_mesh_component.static_mesh and a.static_mesh_component.static_mesh.get_path_name().startswith("/Game/River/"): realm = "REALM_RIVER"
        elif "STRATA_GEN" in tags and isinstance(a, (unreal.PointLight, unreal.SpotLight, unreal.RectLight)): realm = "REALM_RIVER"
        elif "STRATA_GEN" in tags and isinstance(a, unreal.StaticMeshActor): realm = "REALM_RIVER"     # water plane, lanterns
        if realm and realm not in tags:
            a.tags = list(a.tags) + [realm]; n[realm] += 1
    note("realm tags", n)
    note("save", unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level())

try:
    run()
    tag_realms()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
