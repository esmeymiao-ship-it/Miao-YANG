# STRATA four-realm map, part 2 (needs the C++ classes StrataAtmosphere / StrataScatter):
#   dusk sky dome (web map.js sky shader), route-driven lighting actor, instanced desert scatter
import unreal, json, os, math, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_map2_log.json")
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
TAG = "STRATA_MAP2"
LEVEL = "/Game/Realms/L_Strata"

def spawn(cls, loc=unreal.Vector(0, 0, 0), rot=unreal.Rotator(0, 0, 0), label=None, folder="Strata/Atmos"):
    a = EAS.spawn_actor_from_class(cls, loc, rot)
    if label: a.set_actor_label(label)
    a.tags = list(a.tags) + [TAG]
    a.set_folder_path(folder)
    return a
def new_asset(path, name, cls, fac):
    full = f"{path}/{name}"
    if EAL.does_asset_exist(full): EAL.delete_asset(full)
    return AT.create_asset(name, path, cls, fac)
def lin_hex(h):
    h = h.lstrip("#"); v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v]

SKY = """
float3 d = normalize(WP - CP);
float3 d3 = float3(d.x, d.z, d.y);                       // three.js y-up
float y = d3.y;
float3 c = lerp(Hor, Mid, smoothstep(-0.02, 0.16, y)); c = lerp(c, Top, smoothstep(0.16, 0.6, y));
float sd = max(dot(d3, normalize(Sun)), 0.0); c += float3(1., .72, .5) * (pow(sd, 12.) * .35 + pow(sd, 3.) * .12);
c = lerp(c, FogC, smoothstep(0.0, -0.08, y) * .85);
return lerp(c, FogC, Under) * K;
"""

def build_sky():
    mpc = unreal.load_asset("/Game/Realms/Materials/MPC_World")
    if not mpc:
        mpc = AT.create_asset("MPC_World", "/Game/Realms/Materials", unreal.MaterialParameterCollection, unreal.MaterialParameterCollectionFactoryNew())
    sp, vp = [], []
    for n_, v in (("Under", 1.0), ("RouteS", 0.0)):
        p = unreal.CollectionScalarParameter(); p.set_editor_property("parameter_name", n_); p.set_editor_property("default_value", v); sp.append(p)
    p = unreal.CollectionVectorParameter(); p.set_editor_property("parameter_name", "FogColor"); p.set_editor_property("default_value", unreal.LinearColor(0.004, 0.007, 0.012, 1)); vp.append(p)
    mpc.set_editor_property("scalar_parameters", sp); mpc.set_editor_property("vector_parameters", vp)
    EAL.save_loaded_asset(mpc)
    M = new_asset("/Game/Realms/Materials", "M_StrataSky", unreal.Material, unreal.MaterialFactoryNew())
    M.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    M.set_editor_property("two_sided", True)
    try: M.set_editor_property("is_sky", True)
    except Exception as e: warn("is_sky", e)
    c = MEL.create_material_expression(M, unreal.MaterialExpressionCustom, -300, 0)
    c.set_editor_property("code", SKY); c.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    names = ["WP", "CP", "Top", "Mid", "Hor", "Sun", "FogC", "Under", "K"]
    arr = []
    for nm in names:
        ci = unreal.CustomInput(); ci.set_editor_property("input_name", nm); arr.append(ci)
    c.set_editor_property("inputs", arr)
    def L(a, b):
        if not MEL.connect_material_expressions(a, "", c, b): warn("sky link", b)
    L(MEL.create_material_expression(M, unreal.MaterialExpressionWorldPosition, -800, -200), "WP")
    L(MEL.create_material_expression(M, unreal.MaterialExpressionCameraPositionWS, -800, -120), "CP")
    y = -40
    for nm, hx in (("Top", "#2b1a4a"), ("Mid", "#9b5d8f"), ("Hor", "#f2a27a")):
        e = MEL.create_material_expression(M, unreal.MaterialExpressionVectorParameter, -800, y); y += 80
        e.set_editor_property("parameter_name", nm); e.set_editor_property("default_value", unreal.LinearColor(*lin_hex(hx), 1)); L(e, nm)
    e = MEL.create_material_expression(M, unreal.MaterialExpressionVectorParameter, -800, y); y += 80
    e.set_editor_property("parameter_name", "SunDir"); e.set_editor_property("default_value", unreal.LinearColor(834, 334, -1138, 0)); L(e, "Sun")
    for pn, slot in (("FogColor", "FogC"), ("Under", "Under")):
        e = MEL.create_material_expression(M, unreal.MaterialExpressionCollectionParameter, -800, y); y += 80
        e.set_editor_property("collection", mpc); e.set_editor_property("parameter_name", pn); L(e, slot)
    k = MEL.create_material_expression(M, unreal.MaterialExpressionScalarParameter, -800, y)
    k.set_editor_property("parameter_name", "Brightness"); k.set_editor_property("default_value", 8.0); L(k, "K")
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(M); EAL.save_loaded_asset(M)
    sky = spawn(unreal.StaticMeshActor, unreal.Vector(0, -150000, 0), label="StrataSkyDome")
    sm = sky.static_mesh_component
    sm.set_static_mesh(unreal.load_asset("/Engine/BasicShapes/Sphere"))
    sky.set_actor_scale3d(unreal.Vector(6000, 6000, 6000))     # 3 km radius, like the web dome
    sm.set_material(0, M)
    sm.set_cast_shadow(False); sm.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
    sm.set_editor_property("affect_distance_field_lighting", False)
    note("sky dome ok")

def build_scatter():
    data = json.load(open(os.path.join(SRC, "desert_scatter_ue.json")))
    before = set(a.get_path_name() for a in EAS.get_all_level_actors())
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(os.path.join(SRC, "desert_scatter_ue.glb"))
    p = unreal.ImportAssetParameters(); p.is_automated = True
    mgr.import_scene("/Game/Realms/Desert/Scatter", src, p)
    new = [a for a in EAS.get_all_level_actors() if a.get_path_name() not in before]
    meshes = {}
    for a in new:
        if isinstance(a, unreal.StaticMeshActor) and a.static_mesh_component.static_mesh:
            meshes[a.get_actor_label()] = a.static_mesh_component.static_mesh
    for a in new: EAS.destroy_actor(a)
    note("scatter meshes", len(meshes), sorted(meshes)[:5])
    sc = spawn(unreal.StrataScatter, label="DesertScatter", folder="Strata/Desert")
    total = 0
    for k in data:
        sm = meshes.get(k["node"])
        if not sm:
            cand = [v for n_, v in meshes.items() if n_.startswith(k["node"])]
            sm = cand[0] if cand else None
        if not sm: warn("no mesh for", k["node"]); continue
        ts = []
        for r in k["inst"]:
            rot = unreal.MathLibrary.make_rot_from_xz(unreal.Vector(r[3], r[4], r[5]), unreal.Vector(r[6], r[7], r[8]))
            ts.append(unreal.Transform(unreal.Vector(r[0], r[1], r[2]), rot, unreal.Vector(r[9], r[10], r[11])))
        b = sm.get_bounds()
        radius = b.sphere_radius * max(r[9] for r in k["inst"])
        total += sc.add_kind(sm, ts, 8500.0 if radius < 60 else 26000.0)
    note("scatter instances", total)

def run():
    w = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    if w.get_path_name().split(".")[0] != LEVEL: LES.load_level(LEVEL)
    n = 0
    for a in EAS.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]: EAS.destroy_actor(a); n += 1
    note("cleared", n)
    for cls in (unreal.DirectionalLight, unreal.SkyLight):   # the atmosphere actor drives them at runtime
        for a in EAS.get_all_level_actors():
            if isinstance(a, cls): a.root_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    build_sky()
    spawn(unreal.StrataAtmosphere, label="StrataAtmosphere")
    build_scatter()
    note("save", LES.save_current_level())

try:
    run()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
