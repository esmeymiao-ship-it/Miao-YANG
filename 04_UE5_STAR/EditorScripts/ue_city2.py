# STRATA city polish, part 2: roadside dressing and atmosphere
#   street lamps every 30 m (alternating sides) with warm point lights, neon billboards (generated atlas),
#   rubble and overgrowth along the parapets (meshes reused from the desert scatter), volumetric fog
import unreal, os, json, math, random, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_city2_log.json")
out = {"steps": [], "warn": []}
def note(*a):
    s = " ".join(str(x) for x in a); out["steps"].append(s); unreal.log("[STRATA] " + s)
def warn(*a):
    s = " ".join(str(x) for x in a); out["warn"].append(s); unreal.log_warning("[STRATA] " + s)
AT = unreal.AssetToolsHelpers.get_asset_tools(); MEL = unreal.MaterialEditingLibrary; EAL = unreal.EditorAssetLibrary
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem); LES = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
TAG = "STRATA_CITY2"; DIR = "/Game/Realms/Materials"
S0, S1 = 1840.0, 3170.0
TUNNEL = (2590.0, 2650.0)

def spawn(cls, loc, rot=unreal.Rotator(0, 0, 0), label=None, folder="Strata/CityDress"):
    a = EAS.spawn_actor_from_class(cls, loc, rot)
    if label: a.set_actor_label(label)
    a.tags = list(a.tags) + [TAG, "REALM_CITY"]; a.set_folder_path(folder); return a
def mat_asset(name):
    full = f"{DIR}/{name}"
    if EAL.does_asset_exist(full):
        m = unreal.load_asset(full); MEL.delete_all_material_expressions(m); return m
    return AT.create_asset(name, DIR, unreal.Material, unreal.MaterialFactoryNew())
def mi_asset(name, parent):
    full = f"{DIR}/{name}"
    m = unreal.load_asset(full) if EAL.does_asset_exist(full) else AT.create_asset(name, DIR, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    MEL.set_material_instance_parent(m, parent); return m
def node(m, cls, x, y, **props):
    e = MEL.create_material_expression(m, cls, x, y)
    for k, v in props.items(): e.set_editor_property(k, v)
    return e
def custom(m, code, ins, x, y):
    e = node(m, unreal.MaterialExpressionCustom, x, y, code=code, output_type=F3)
    arr = []
    for nm in ins:
        ci = unreal.CustomInput(); ci.set_editor_property("input_name", nm); arr.append(ci)
    e.set_editor_property("inputs", arr); return e
def link(a, b, bi, ao=""):
    if not MEL.connect_material_expressions(a, ao, b, bi): warn("link", bi)

def import_meshes(fname):
    before = set(a.get_path_name() for a in EAS.get_all_level_actors())
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(os.path.join(SRC, fname))
    p = unreal.ImportAssetParameters(); p.is_automated = True
    mgr.import_scene("/Game/Realms/City/Props", src, p)
    new = [a for a in EAS.get_all_level_actors() if a.get_path_name() not in before]
    meshes = [a.static_mesh_component.static_mesh for a in new if isinstance(a, unreal.StaticMeshActor) and a.static_mesh_component.static_mesh]
    for a in new: EAS.destroy_actor(a)
    return meshes[0] if meshes else None

SIGN = """
float2 uv = Cell.xy + saturate(UV) * Cell.zw;
float3 c = Texture2DSample(Tex, TexSampler, uv).rgb;
float fl = Flicker > 0.5 ? (step(0.08, frac(sin(floor(T * 7.0) * 12.9898) * 43758.5)) * .85 + .15) : 1.0;
return c * K * fl;
"""
LENS = "return float3(1.0, .62, .32) * K;"

def build_materials():
    # sign texture
    full = "/Game/Realms/Tex/T_CitySigns"
    if not EAL.does_asset_exist(full):
        t = unreal.AssetImportTask(); t.filename = os.path.join(SRC, "tex", "T_CitySigns.png"); t.destination_path = "/Game/Realms/Tex"; t.destination_name = "T_CitySigns"
        t.automated = True; t.replace_existing = True; t.save = False
        AT.import_asset_tasks([t])
    tex = unreal.load_asset(full); EAL.save_loaded_asset(tex)
    m = mat_asset("M_CitySign")
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    to = node(m, unreal.MaterialExpressionTextureObjectParameter, -900, 0, parameter_name="Atlas", texture=tex)
    c = custom(m, SIGN, ["Tex", "UV", "Cell", "T", "K", "Flicker"], -400, 0)
    link(to, c, "Tex"); link(node(m, unreal.MaterialExpressionTextureCoordinate, -900, 100), c, "UV")
    cell = node(m, unreal.MaterialExpressionVectorParameter, -900, 180, parameter_name="Cell", default_value=unreal.LinearColor(0, 0, .5, .25))
    if not MEL.connect_material_expressions(cell, "RGBA", c, "Cell"): warn("cell")
    link(node(m, unreal.MaterialExpressionTime, -900, 260), c, "T")
    link(node(m, unreal.MaterialExpressionScalarParameter, -900, 340, parameter_name="Brightness", default_value=6.0), c, "K")
    link(node(m, unreal.MaterialExpressionScalarParameter, -900, 420, parameter_name="Flicker", default_value=0.0), c, "Flicker")
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(m); EAL.save_loaded_asset(m)
    signs = []
    for i in range(8):
        mi = mi_asset(f"MI_CitySign{i}", m)
        MEL.set_material_instance_vector_parameter_value(mi, "Cell", unreal.LinearColor((i % 2) * .5, (i // 2) * .25, .5, .25))
        MEL.set_material_instance_scalar_parameter_value(mi, "Flicker", 1.0 if i in (3, 6) else 0.0)
        EAL.save_loaded_asset(mi); signs.append(mi)
    lm = mat_asset("M_CityLampLens")
    lm.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    c = custom(lm, LENS, ["K"], -400, 0)
    link(node(lm, unreal.MaterialExpressionScalarParameter, -900, 0, parameter_name="Brightness", default_value=40.0), c, "K")
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(lm); EAL.save_loaded_asset(lm)
    return signs, lm

def frame(sp, s_m):
    d = s_m * 100.0
    p = sp.get_location_at_distance_along_spline(d, unreal.SplineCoordinateSpace.WORLD)
    t = sp.get_tangent_at_distance_along_spline(d, unreal.SplineCoordinateSpace.WORLD)
    t = unreal.Vector(t.x, t.y, 0).normal()
    r = unreal.Vector(-t.y, t.x, 0)          # UE: right = cross(up, forward)
    return p, t, r

def run():
    w = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    if not w.get_path_name().startswith("/Game/Realms/L_Strata"): LES.load_level("/Game/Realms/L_Strata")
    n = 0
    for a in EAS.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]: EAS.destroy_actor(a); n += 1
    note("cleared", n)
    signs, lens = build_materials()
    lamp = import_meshes("lamp_ue.glb"); sign = import_meshes("sign_ue.glb")
    if not lamp or not sign: raise RuntimeError("prop import failed")
    for i, s in enumerate(lamp.static_materials):
        if "Lamp" in str(s.material_slot_name): lamp.set_material(i, lens)
    EAL.save_loaded_asset(lamp)
    route = [a for a in EAS.get_all_level_actors() if "STRATA_ROUTE" in [str(t) for t in a.tags]][0]
    sp = route.get_component_by_class(unreal.SplineComponent)
    rng = random.Random(1836)

    # ---- street lamps (alternating sides every 30 m) + warm point lights
    lamps, lights = [], 0
    side = 1
    s = S0 + 8
    while s < S1:
        if not (TUNNEL[0] < s < TUNNEL[1]):
            p, t, r = frame(sp, s)
            base = p + r * (side * 690.0)
            xa = r * side                                   # the arm reaches along local -X, i.e. back over the road
            rot = unreal.MathLibrary.make_rot_from_xz(xa, unreal.Vector(0, 0, 1))
            lamps.append(unreal.Transform(base, rot, unreal.Vector(1, 1, 1)))
            head = base - xa * 240.0 + unreal.Vector(0, 0, 660.0)
            L = spawn(unreal.PointLight, head, label=f"CityLampLight{lights}")
            lc = L.point_light_component
            lc.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS)
            lc.set_intensity(1400.0); lc.set_light_color(unreal.LinearColor(1.0, 0.62, 0.34, 1))
            lc.set_attenuation_radius(1800.0); lc.set_cast_shadows(False)
            lc.set_editor_property("volumetric_scattering_intensity", 2.0)
            lc.set_mobility(unreal.ComponentMobility.MOVABLE)
            lights += 1
        side = -side
        s += 30.0
    # ---- neon billboards (both sides, every ~115 m, facing the oncoming rider)
    sign_kinds = [[] for _ in range(8)]
    s = S0 + 40; k = 0; side = -1
    while s < S1 - 30:
        if not (TUNNEL[0] - 20 < s < TUNNEL[1] + 20):
            p, t, r = frame(sp, s)
            base = p + r * (side * rng.uniform(1150.0, 1450.0)) + unreal.Vector(0, 0, rng.uniform(150.0, 500.0))
            facing = (t * -1.0 + r * (-side * 0.25)).normal()      # panel front (+Y local) towards the rider, toed in
            rot = unreal.MathLibrary.make_rot_from_yz(facing, unreal.Vector(0, 0, 1))
            sign_kinds[k % 8].append(unreal.Transform(base, rot, unreal.Vector(1, 1, 1)))
            k += 1
        side = -side
        s += rng.uniform(85.0, 140.0)
    dress = spawn(unreal.StrataScatter, unreal.Vector(0, 0, 0), label="CityDressing")
    note("lamps", dress.add_kind(lamp, lamps, 40000.0), "lights", lights)
    total = 0
    for i, ts in enumerate(sign_kinds):
        if not ts: continue
        before = set(c.get_name() for c in dress.get_components_by_class(unreal.HierarchicalInstancedStaticMeshComponent))
        total += dress.add_kind(sign, ts, 60000.0)
        comp = [c for c in dress.get_components_by_class(unreal.HierarchicalInstancedStaticMeshComponent) if c.get_name() not in before][0]
        for j, sl in enumerate(sign.static_materials):
            if "Panel" in str(sl.material_slot_name): comp.set_material(j, signs[i])
    note("signs", total)

    # ---- rubble and overgrowth along both parapets (meshes from the desert scatter)
    desert = [a for a in EAS.get_all_level_actors() if a.get_actor_label() == "DesertScatter"]
    pick = {"rocks": [], "plants": [], "wood": []}
    if desert:
        for c in desert[0].get_components_by_class(unreal.HierarchicalInstancedStaticMeshComponent):
            sm = c.static_mesh
            names = " ".join(str(x.material_slot_name) for x in sm.static_materials).lower()
            if any(k_ in names for k_ in ("sand_rocks", "stones", "rock_0")): pick["rocks"].append(sm)
            elif any(k_ in names for k_ in ("grass", "rooibos", "didelta", "iceplant", "succulent")): pick["plants"].append(sm)
            elif any(k_ in names for k_ in ("branches", "dead_tree", "quiver_branch")): pick["wood"].append(sm)
    note("debris meshes", {k_: len(v) for k_, v in pick.items()})
    per_mesh = {}
    s = S0 + 3
    while s < S1:
        if not (TUNNEL[0] < s < TUNNEL[1]) and rng.random() < 0.55:
            p, t, r = frame(sp, s)
            sd = rng.choice((-1, 1))
            kind = rng.choices(["rocks", "plants", "wood"], weights=[0.45, 0.4, 0.15])[0]
            if pick[kind]:
                sm = rng.choice(pick[kind])
                loc = p + r * (sd * rng.uniform(500.0, 590.0)) + t * rng.uniform(-100, 100)
                sc = rng.uniform(0.35, 0.8) if kind == "rocks" else rng.uniform(0.5, 1.1)
                rot = unreal.Rotator(roll=0, pitch=0, yaw=rng.uniform(0, 360))
                per_mesh.setdefault(sm.get_path_name(), (sm, []))[1].append(unreal.Transform(loc, rot, unreal.Vector(sc, sc, sc)))
        s += rng.uniform(2.0, 4.5)
    debris = 0
    for sm, ts in per_mesh.values(): debris += dress.add_kind(sm, ts, 12000.0)
    note("debris", debris)

    # ---- atmosphere: volumetric fog so lamps and the low sun get halos and shafts
    for a in EAS.get_all_level_actors():
        if isinstance(a, unreal.ExponentialHeightFog):
            fc = a.get_component_by_class(unreal.ExponentialHeightFogComponent)
            fc.set_editor_property("enable_volumetric_fog", True)
            fc.set_editor_property("volumetric_fog_scattering_distribution", 0.6)
            fc.set_editor_property("volumetric_fog_extinction_scale", 1.0)
            fc.set_editor_property("volumetric_fog_distance", 12000.0)
            note("volumetric fog on", a.get_actor_label())
    note("save", LES.save_current_level())

try:
    run()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
