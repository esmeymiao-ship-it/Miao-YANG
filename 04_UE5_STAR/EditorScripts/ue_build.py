# STRATA river -> UE 5.8 : textures, world-aligned materials, lights, fog, water, route spline, bike
import unreal, json, os, math, traceback
ROOT = r"K:\GGGame\STRATA_River_Real"
SRC = os.path.join(ROOT, "ue_export")
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_build_log.json")
out = {"steps": [], "warn": []}
def note(*a):
    s = " ".join(str(x) for x in a); out["steps"].append(s); unreal.log("[STRATA] " + s)
def warn(*a):
    s = " ".join(str(x) for x in a); out["warn"].append(s); unreal.log_warning("[STRATA] " + s)
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
LES = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
AT = unreal.AssetToolsHelpers.get_asset_tools()
MEL = unreal.MaterialEditingLibrary
EAL = unreal.EditorAssetLibrary
TAG = "STRATA_GEN"
def B2U(p):  # Blender metres -> UE cm (verified against imported cave bounds)
    return unreal.Vector(p[0] * 100.0, -p[1] * 100.0, p[2] * 100.0)
def lin(c): return unreal.LinearColor(c[0], c[1], c[2], 1.0)
def srgb2lin(h):
    h = h.lstrip("#"); v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v]

def spawn(cls, loc=unreal.Vector(0, 0, 0), rot=unreal.Rotator(0, 0, 0), label=None, folder="River"):
    a = EAS.spawn_actor_from_class(cls, loc, rot)
    if label: a.set_actor_label(label)
    a.tags = list(a.tags) + [TAG]
    a.set_folder_path(folder)
    return a

def run():
    data = json.load(open(os.path.join(SRC, "river_route_lights.json")))
    route = data["route_blender_m"]
    if not EAL.does_asset_exist("/Game/River/L_River"): raise RuntimeError("run ue_import.py first")
    if LES.get_current_level().get_path_name().split(".")[0] != "/Game/River/L_River":
        LES.load_level("/Game/River/L_River")
    # wipe previous generated actors (idempotent)
    n = 0
    for a in EAS.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]: EAS.destroy_actor(a); n += 1
    note("cleared", n)

    # ---------------------------------------------------------------- textures
    def imp_tex(tex, kind):
        dst = "/Game/River/Tex"; name = f"T_{tex}_{kind}"
        if EAL.does_asset_exist(f"{dst}/{name}"): return unreal.load_asset(f"{dst}/{name}")
        f = os.path.join(ROOT, "tex", tex, f"{tex}_{kind}_2k.jpg")
        if not os.path.exists(f): warn("missing", f); return None
        t = unreal.AssetImportTask(); t.filename = f; t.destination_path = dst; t.destination_name = name
        t.automated = True; t.save = False; t.replace_existing = True
        AT.import_asset_tasks([t])
        a = unreal.load_asset(f"{dst}/{name}")
        if a is None: warn("tex import failed", name); return None
        if kind == "nor":
            a.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
            a.set_editor_property("srgb", False); a.set_editor_property("flip_green_channel", True)
        elif kind == "rough":
            a.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_MASKS)
            a.set_editor_property("srgb", False)
        EAL.save_loaded_asset(a)
        return a
    TEX = {}
    for tex in ["dark_rock", "dark_rock_02", "mossy_stone_wall", "low_tide_rocks"]:
        TEX[tex] = {k: imp_tex(tex, k) for k in ("diff", "nor", "rough")}
    note("textures", {k: [bool(v[x]) for x in v] for k, v in TEX.items()})

    # ---------------------------------------------------------------- master triplanar material
    def new_asset(path, name, cls, fac):
        full = f"{path}/{name}"
        if EAL.does_asset_exist(full): EAL.delete_asset(full)
        return AT.create_asset(name, path, cls, fac)
    def custom(m, x, y, code, otype, ins):
        e = MEL.create_material_expression(m, unreal.MaterialExpressionCustom, x, y)
        e.set_editor_property("code", code); e.set_editor_property("output_type", otype)
        arr = []
        for nm in ins:
            ci = unreal.CustomInput(); ci.set_editor_property("input_name", nm); arr.append(ci)
        e.set_editor_property("inputs", arr); return e
    def link(a, ao, b, bi):
        if not MEL.connect_material_expressions(a, ao, b, bi): warn("link fail", bi)
    def sparam(m, name, v, x, y):
        e = MEL.create_material_expression(m, unreal.MaterialExpressionScalarParameter, x, y)
        e.set_editor_property("parameter_name", name); e.set_editor_property("default_value", v); return e
    def vparam(m, name, v, x, y):
        e = MEL.create_material_expression(m, unreal.MaterialExpressionVectorParameter, x, y)
        e.set_editor_property("parameter_name", name); e.set_editor_property("default_value", unreal.LinearColor(*v)); return e
    def tparam(m, name, tex, st, x, y):
        e = MEL.create_material_expression(m, unreal.MaterialExpressionTextureObjectParameter, x, y)
        e.set_editor_property("parameter_name", name)
        if tex: e.set_editor_property("texture", tex)
        e.set_editor_property("sampler_type", st); return e

    COMMON = """
float3 n = normalize(Nw); float3 w = pow(abs(n), 6.0); w /= (w.x + w.y + w.z);
float3 p = P / (S * 100.0);
float2 uvX = p.zy, uvY = p.xz, uvZ = p.xy;
float wet = saturate((WZ + 70.0 - P.z) / 70.0);
"""
    CODE_COL = COMMON + """
float3 c = Texture2DSample(Tex, TexSampler, uvX).rgb * w.x + Texture2DSample(Tex, TexSampler, uvY).rgb * w.y + Texture2DSample(Tex, TexSampler, uvZ).rgb * w.z;
return c * Tint * lerp(1.0, 0.5, wet);
"""
    CODE_ROUGH = COMMON + """
float r = Texture2DSample(Tex, TexSampler, uvX).r * w.x + Texture2DSample(Tex, TexSampler, uvY).r * w.y + Texture2DSample(Tex, TexSampler, uvZ).r * w.z;
return saturate(r * RM * lerp(1.0, 0.3, wet));
"""
    CODE_NOR = COMMON + """
float3 tX = float3(Texture2DSample(Tex, TexSampler, uvX).xy * 2 - 1, 0); tX.z = sqrt(saturate(1 - dot(tX.xy, tX.xy)));
float3 tY = float3(Texture2DSample(Tex, TexSampler, uvY).xy * 2 - 1, 0); tY.z = sqrt(saturate(1 - dot(tY.xy, tY.xy)));
float3 tZ = float3(Texture2DSample(Tex, TexSampler, uvZ).xy * 2 - 1, 0); tZ.z = sqrt(saturate(1 - dot(tZ.xy, tZ.xy)));
tX.xy *= NS; tY.xy *= NS; tZ.xy *= NS;
tX = float3(tX.xy + n.zy, abs(tX.z) * n.x);
tY = float3(tY.xy + n.xz, abs(tY.z) * n.y);
tZ = float3(tZ.xy + n.xy, abs(tZ.z) * n.z);
return normalize(tX.zyx * w.x + tY.xzy * w.y + tZ.xyz * w.z);
"""
    M = new_asset("/Game/River/Materials", "M_StrataTriplanar", unreal.Material, unreal.MaterialFactoryNew())
    M.set_editor_property("tangent_space_normal", False)
    d0 = TEX["dark_rock"]
    tD = tparam(M, "Diffuse", d0["diff"], unreal.MaterialSamplerType.SAMPLERTYPE_COLOR, -900, -300)
    tN = tparam(M, "Normal", d0["nor"], unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL, -900, 0)
    tR = tparam(M, "Roughness", d0["rough"], unreal.MaterialSamplerType.SAMPLERTYPE_MASKS, -900, 300)
    pos = MEL.create_material_expression(M, unreal.MaterialExpressionWorldPosition, -900, 500)
    nrm = MEL.create_material_expression(M, unreal.MaterialExpressionVertexNormalWS, -900, 600)
    S = sparam(M, "TileMetres", 3.2, -900, 700); WZ = sparam(M, "WaterZ", -315.0, -900, 780)
    RM = sparam(M, "RoughMul", 0.9, -900, 860); NS = sparam(M, "NormalStrength", 1.0, -900, 940)
    Tint = vparam(M, "Tint", (0.62, 0.64, 0.7, 1), -900, 1020)
    F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3; F1 = unreal.CustomMaterialOutputType.CMOT_FLOAT1
    cC = custom(M, -400, -300, CODE_COL, F3, ["Tex", "P", "Nw", "S", "WZ", "Tint"])
    cR = custom(M, -400, 300, CODE_ROUGH, F1, ["Tex", "P", "Nw", "S", "WZ", "RM"])
    cN = custom(M, -400, 0, CODE_NOR, F3, ["Tex", "P", "Nw", "S", "WZ", "NS"])
    for c, t in ((cC, tD), (cR, tR), (cN, tN)):
        link(t, "", c, "Tex"); link(pos, "", c, "P"); link(nrm, "", c, "Nw"); link(S, "", c, "S"); link(WZ, "", c, "WZ")
    link(Tint, "", cC, "Tint"); link(RM, "", cR, "RM"); link(NS, "", cN, "NS")
    MEL.connect_material_property(cC, "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(cR, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.connect_material_property(cN, "", unreal.MaterialProperty.MP_NORMAL)
    MEL.recompile_material(M); EAL.save_loaded_asset(M)
    note("master material ok")

    PRESETS = {  # same numbers as the Blender/web build
        "MI_CaveRock": ("dark_rock", 3.2, (0.62, 0.64, 0.7), 0.9),
        "MI_Basalt": ("dark_rock_02", 1.6, (0.55, 0.57, 0.62), 0.75),
        "MI_OldStone": ("mossy_stone_wall", 3.0, (0.5, 0.52, 0.5), 1.0),
        "MI_WetPebbles": ("low_tide_rocks", 2.0, (0.6, 0.62, 0.66), 0.7),
    }
    MI = {}
    for name, (tex, tile, tint, rough) in PRESETS.items():
        mi = new_asset("/Game/River/Materials", name, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
        MEL.set_material_instance_parent(mi, M)
        t = TEX[tex]
        if t["diff"]: MEL.set_material_instance_texture_parameter_value(mi, "Diffuse", t["diff"])
        if t["nor"]: MEL.set_material_instance_texture_parameter_value(mi, "Normal", t["nor"])
        if t["rough"]: MEL.set_material_instance_texture_parameter_value(mi, "Roughness", t["rough"])
        MEL.set_material_instance_scalar_parameter_value(mi, "TileMetres", tile)
        MEL.set_material_instance_scalar_parameter_value(mi, "RoughMul", rough)
        MEL.set_material_instance_vector_parameter_value(mi, "Tint", unreal.LinearColor(*tint, 1))
        EAL.save_loaded_asset(mi); MI[name] = mi

    # ---------------------------------------------------------------- water material
    W = new_asset("/Game/River/Materials", "M_RiverWater", unreal.Material, unreal.MaterialFactoryNew())
    W.set_editor_property("tangent_space_normal", False)
    wp = MEL.create_material_expression(W, unreal.MaterialExpressionWorldPosition, -800, 0)
    tm = MEL.create_material_expression(W, unreal.MaterialExpressionTime, -800, 100)
    amp = sparam(W, "WaveAmp", 0.012, -800, 200)
    wcode = """
float2 p = P.xy * 0.01; float t = T; float2 g = 0;
float2 d[6] = { float2(0.1, -1.0), float2(0.6, -0.8), float2(-0.5, -0.86), float2(0.95, 0.3), float2(-0.8, 0.6), float2(0.2, 0.98) };
float f[6] = { 0.9, 1.7, 2.6, 4.1, 6.3, 9.7 };
float a[6] = { 0.30, 0.22, 0.16, 0.10, 0.07, 0.05 };
[unroll] for (int i = 0; i < 6; i++) { float ph = dot(p, d[i]) * f[i] + t * (0.6 + 0.35 * f[i]); g += a[i] * f[i] * cos(ph) * d[i]; }
return normalize(float3(-g * A, 1));
"""
    cw = custom(W, -400, 0, wcode, unreal.CustomMaterialOutputType.CMOT_FLOAT3, ["P", "T", "A"])
    link(wp, "", cw, "P"); link(tm, "", cw, "T"); link(amp, "", cw, "A")
    wc = vparam(W, "Color", (0.0035, 0.007, 0.010, 1), -400, -200)
    wr = sparam(W, "Roughness", 0.02, -400, -120); ws = sparam(W, "Specular", 0.8, -400, -60)
    MEL.connect_material_property(wc, "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(wr, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.connect_material_property(ws, "", unreal.MaterialProperty.MP_SPECULAR)
    MEL.connect_material_property(cw, "", unreal.MaterialProperty.MP_NORMAL)
    MEL.recompile_material(W); EAL.save_loaded_asset(W)
    note("water material ok")

    # ---------------------------------------------------------------- assign materials to imported river actors
    names = {}
    def pick(mname, mesh_path):
        s = (mname + " " + mesh_path).lower()
        if "basalt" in s: return MI["MI_Basalt"]
        if "old_stone" in s or "old stone" in s or "oldstone" in s: return MI["MI_OldStone"]
        if "pebble" in s: return MI["MI_WetPebbles"]
        if "cave_rock" in s or "cave rock" in s: return MI["MI_CaveRock"]
        return None
    assigned = 0
    for a in EAS.get_all_level_actors():
        if not isinstance(a, unreal.StaticMeshActor): continue
        comp = a.static_mesh_component; sm = comp.static_mesh
        if not sm: continue
        mp = sm.get_path_name()
        if not mp.startswith("/Game/River/"): continue
        a.set_folder_path("River/Geometry")
        if "/river_rocks/" in mp: continue   # rocks keep their own textured materials
        for i in range(comp.get_num_materials()):
            m = comp.get_material(i); mn = m.get_name() if m else ""
            names[mn] = names.get(mn, 0) + 1
            nm = pick(mn, mp)
            if nm is None:
                nm = MI["MI_OldStone"] if "/river_arch/" in mp else MI["MI_CaveRock"]
            comp.set_material(i, nm); assigned += 1
    note("material slots assigned", assigned, names)

    # ---------------------------------------------------------------- water plane (W = -3.15 m, same extent as look-dev)
    plane = unreal.load_asset("/Engine/BasicShapes/Plane")
    wa = spawn(unreal.StaticMeshActor, unreal.Vector(0, 20500, -315), label="RiverWater", folder="River/Water")
    wa.static_mesh_component.set_static_mesh(plane); wa.set_actor_scale3d(unreal.Vector(170, 340, 1))
    wa.static_mesh_component.set_material(0, W)
    wa.static_mesh_component.set_editor_property("cast_shadow", False)

    # ---------------------------------------------------------------- lights
    CD_PT = 683.0 / (4 * math.pi)   # Blender point W -> candela
    CD_AR = 683.0 / math.pi         # Blender area W -> candela (rect light, along normal)
    K = 0.015                        # global calibration, tuned against the Cycles look-dev
    cfg = {
        "Glowworm sky": dict(rad=2200, shadow=False, vol=0.2, src=15, mul=0.18),
        "Bank glow": dict(rad=700, shadow=False, vol=0.5, src=10),
        "Lantern": dict(rad=1800, shadow=True, vol=1.5, src=8),
    }
    nl = 0
    for L in data["lights"]:
        base = L["name"].rstrip("0123456789.")
        loc = B2U(L["loc"])
        if L["type"] == "POINT":
            c = cfg.get(base, dict(rad=1500, shadow=False, vol=1, src=10))
            a = spawn(unreal.PointLight, loc, label=L["name"], folder="River/Lights/" + base)
            lc = a.get_component_by_class(unreal.PointLightComponent)
            lc.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS)
            lc.set_editor_property("intensity", L["energy"] * CD_PT * K * c.get("mul", 1.0))
            lc.set_editor_property("attenuation_radius", c["rad"])
            lc.set_editor_property("source_radius", c["src"])
            lc.set_editor_property("cast_shadows", c["shadow"])
            lc.set_editor_property("volumetric_scattering_intensity", c["vol"])
        else:
            sx, sy = L["size"]
            rx = L["rot"][0]
            if abs(rx) > 0.5:   # Mouth: Blender -Z rotated -90 about X -> points Blender -Y -> UE +Y
                rot = unreal.Rotator(roll=0, pitch=0, yaw=90)
                w_, h_ = sx * 100, sy * 100
            else:               # facing down; Blender size_y runs along the route (UE Y)
                rot = unreal.Rotator(roll=0, pitch=-90, yaw=90)
                w_, h_ = sx * 100, sy * 100
            a = spawn(unreal.RectLight, loc, rot, label=L["name"], folder="River/Lights/" + base)
            lc = a.get_component_by_class(unreal.RectLightComponent)
            lc.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS)
            lc.set_editor_property("intensity", L["energy"] * CD_AR * K)
            lc.set_editor_property("source_width", w_); lc.set_editor_property("source_height", h_)
            lc.set_editor_property("attenuation_radius", 9000 if base == "Mouth" else 5000)
            lc.set_editor_property("barn_door_angle", 70); lc.set_editor_property("barn_door_length", 60)
            lc.set_editor_property("volumetric_scattering_intensity", 0.4 if base == "Mouth" else 1.0)
            lc.set_editor_property("cast_shadows", True)
        lc.set_light_color(unreal.LinearColor(L["color"][0], L["color"][1], L["color"][2], 1.0), True)
        nl += 1
    note("lights", nl)

    # ---------------------------------------------------------------- fog + post
    fog = spawn(unreal.ExponentialHeightFog, unreal.Vector(0, 20000, -300), label="RiverFog", folder="River/Atmos")
    fc = fog.get_component_by_class(unreal.ExponentialHeightFogComponent)
    fcol = srgb2lin("0b141c")
    fc.set_editor_property("fog_density", 0.012)
    fc.set_editor_property("fog_height_falloff", 0.12)
    fc.set_editor_property("fog_inscattering_luminance", unreal.LinearColor(*fcol, 1))
    fc.set_editor_property("start_distance", 300)
    fc.set_editor_property("enable_volumetric_fog", True)
    fc.set_editor_property("volumetric_fog_scattering_distribution", 0.35)
    fc.set_editor_property("volumetric_fog_albedo", unreal.Color(r=150, g=165, b=175, a=255))
    fc.set_editor_property("volumetric_fog_extinction_scale", 1.2)
    fc.set_editor_property("volumetric_fog_distance", 12000)


    # ---------------------------------------------------------------- outside sky seen through the mouth (dusk blue, like the Cycles world)
    sun = spawn(unreal.DirectionalLight, unreal.Vector(0, -2000, 3000), unreal.Rotator(roll=0, pitch=-18, yaw=-100), label="DuskSun", folder="River/Atmos")
    dl = sun.get_component_by_class(unreal.DirectionalLightComponent)
    dl.set_editor_property("intensity", 4.0); dl.set_light_color(unreal.LinearColor(0.75, 0.82, 1.0, 1), True)
    dl.set_editor_property("atmosphere_sun_light", True); dl.set_editor_property("volumetric_scattering_intensity", 0.3)
    spawn(unreal.SkyAtmosphere, unreal.Vector(0, 0, 0), label="Sky", folder="River/Atmos")
    sl = spawn(unreal.SkyLight, unreal.Vector(0, 0, 500), label="SkyLight", folder="River/Atmos")
    slc = sl.get_component_by_class(unreal.SkyLightComponent)
    slc.set_editor_property("real_time_capture", True); slc.set_editor_property("intensity", 1.0)
    slc.set_mobility(unreal.ComponentMobility.MOVABLE)

    ppv = spawn(unreal.PostProcessVolume, unreal.Vector(0, 20000, 0), label="RiverPost", folder="River/Atmos")
    ppv.set_editor_property("unbound", True)
    s = ppv.get_editor_property("settings")
    def ov(prop, val):
        try:
            s.set_editor_property("override_" + prop, True); s.set_editor_property(prop, val)
        except Exception as e: warn("pp", prop, e)
    ov("auto_exposure_method", unreal.AutoExposureMethod.AEM_MANUAL)
    ov("auto_exposure_apply_physical_camera_exposure", False)
    ov("auto_exposure_bias", 0.4)
    ov("bloom_intensity", 0.9); ov("bloom_threshold", 0.6)
    ov("vignette_intensity", 0.45)
    ov("film_grain_intensity", 0.12)
    ov("dynamic_global_illumination_method", unreal.DynamicGlobalIlluminationMethod.LUMEN)
    ov("reflection_method", unreal.ReflectionMethod.LUMEN)
    ov("lumen_final_gather_quality", 2.0)
    ov("lumen_reflection_quality", 2.0)
    ov("lumen_scene_lighting_quality", 2.0)
    ov("lumen_max_trace_distance", 20000.0)
    ov("color_saturation", unreal.Vector4(1.0, 1.0, 1.0, 0.95))
    ov("scene_fringe_intensity", 0.6)
    ppv.set_editor_property("settings", s)
    note("fog/post ok")

    # ---------------------------------------------------------------- route spline (s 0..345 m, river section)
    ra = spawn(unreal.Actor, B2U(route[0][1:]), label="RiverRoute", folder="River/Route")
    ra.tags = list(ra.tags) + ["STRATA_ROUTE"]
    sds = unreal.get_engine_subsystem(unreal.SubobjectDataSubsystem)
    hs = sds.k2_gather_subobject_data_for_instance(ra)
    if not hs:   # plain Actor has no root: add a scene root first
        warn("no subobject handles")
    p = unreal.AddNewSubobjectParams(parent_handle=hs[0], new_class=unreal.SplineComponent, blueprint_context=None)
    h, fail = sds.add_new_subobject(p)
    sp = unreal.SubobjectDataBlueprintFunctionLibrary.get_object(unreal.SubobjectDataBlueprintFunctionLibrary.get_data(h))
    pts = [B2U(r[1:]) for r in route if r[0] <= 345 and r[0] % 5 == 0]
    sp.set_spline_points(pts, unreal.SplineCoordinateSpace.WORLD, True)
    sp.set_editor_property("draw_debug", True)
    note("spline points", sp.get_number_of_spline_points(), "len m", round(sp.get_spline_length() / 100, 1), str(fail))

    # ---------------------------------------------------------------- bike V01
    before = set(x.get_path_name() for x in EAS.get_all_level_actors())
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    ip = unreal.ImportAssetParameters(); ip.is_automated = True
    mgr.import_scene("/Game/Vehicle/V01", unreal.InterchangeManager.create_source_data(os.path.join(SRC, "v01_ue.glb")), ip)
    new = [x for x in EAS.get_all_level_actors() if x.get_path_name() not in before]
    tops = [x for x in new if x.get_attach_parent_actor() is None]
    note("bike actors", len(new), "roots", [t.get_actor_label() for t in tops])
    s0 = 26
    p0 = B2U(route[s0][1:]); p1 = B2U(route[s0 + 2][1:])
    yaw = math.degrees(math.atan2(p1.y - p0.y, p1.x - p0.x)) + 90.0   # model faces UE -Y
    for x in new:
        x.tags = list(x.tags) + [TAG]; x.set_folder_path("River/Bike")
        if x.root_component: x.root_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    bike = tops[0]; bike.set_actor_label("BIKE_V01"); bike.tags = list(bike.tags) + ["STRATA_BIKE"]
    for x in new:
        if x.get_actor_label() == "FrontWheelPivot": x.tags = list(x.tags) + ["STRATA_WHEEL_F"]
        if x.get_actor_label() == "RearWheelPivot": x.tags = list(x.tags) + ["STRATA_WHEEL_R"]
    bike.set_actor_location_and_rotation(unreal.Vector(p0.x, p0.y, -313), unreal.Rotator(roll=0, pitch=0, yaw=yaw), False, True)
    # headlamp, like the web build
    hl = spawn(unreal.SpotLight, unreal.Vector(p0.x, p0.y, -313 + 95), unreal.Rotator(roll=0, pitch=-6, yaw=yaw - 90), label="BikeHeadlamp", folder="River/Bike")
    hc = hl.get_component_by_class(unreal.SpotLightComponent)
    hc.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS); hc.set_editor_property("intensity", 1800)
    hc.set_editor_property("outer_cone_angle", 28); hc.set_editor_property("inner_cone_angle", 12)
    hc.set_editor_property("attenuation_radius", 4000); hc.set_editor_property("volumetric_scattering_intensity", 1.5)
    hc.set_light_color(unreal.LinearColor(1.0, 0.93, 0.82, 1), True)
    hl.attach_to_actor(bike, "", unreal.AttachmentRule.KEEP_WORLD, unreal.AttachmentRule.KEEP_WORLD, unreal.AttachmentRule.KEEP_WORLD, False)
    o, e = bike.get_actor_bounds(False, True)
    note("bike at", round(p0.x), round(p0.y), round(p0.z), "yaw", round(yaw, 1), "bounds ext", round(e.x), round(e.y), round(e.z), "centre", round(o.x), round(o.y), round(o.z))
    out["route_ue"] = {str(k): [round(v, 1) for v in (B2U(route[k][1:]).x, B2U(route[k][1:]).y, B2U(route[k][1:]).z)] for k in (0, 26, 60, 120, 180, 230, 290, 330)}
    LES.save_current_level()
    try: LES.editor_set_game_view(True)
    except Exception as e: warn("game view", e)
    note("saved")

try:
    run()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1)
