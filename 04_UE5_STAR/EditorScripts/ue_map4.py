# STRATA four-realm map, part 4: the code-built detail layers of the web build
#   city.js (exploded marble tower, rocks + chrome serpents, bio-tank towers, vines, beacon installation,
#   ornate portal, floating cubes/spheres) exported from the browser -> city_ue.glb
#   glitch confetti swarm -> confetti_ue.glb + world-position-offset material (web vertex shader)
#   desert light shafts under the ceiling wells (web desert_real.js)
import unreal, json, os, math, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_map4_log.json")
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
TAG = "STRATA_MAP4"
LEVEL = "/Game/Realms/L_Strata"
F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
F1 = unreal.CustomMaterialOutputType.CMOT_FLOAT1

def mat_asset(name):
    full = f"/Game/Realms/Materials/{name}"
    if EAL.does_asset_exist(full):
        m = unreal.load_asset(full); MEL.delete_all_material_expressions(m); return m
    return AT.create_asset(name, "/Game/Realms/Materials", unreal.Material, unreal.MaterialFactoryNew())
def custom(m, code, ot, ins, x=-400, y=0):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionCustom, x, y)
    e.set_editor_property("code", code); e.set_editor_property("output_type", ot)
    arr = []
    for nm in ins:
        ci = unreal.CustomInput(); ci.set_editor_property("input_name", nm); arr.append(ci)
    e.set_editor_property("inputs", arr); return e
def node(m, cls, x, y, **props):
    e = MEL.create_material_expression(m, cls, x, y)
    for k, v in props.items(): e.set_editor_property(k, v)
    return e
def link(a, b, bi, ao=""):
    if not MEL.connect_material_expressions(a, ao, b, bi): warn("link", bi)
def spawn(cls, loc, rot=unreal.Rotator(0, 0, 0), label=None, folder="Strata/City"):
    a = EAS.spawn_actor_from_class(cls, loc, rot)
    if label: a.set_actor_label(label)
    a.tags = list(a.tags) + [TAG]; a.set_folder_path(folder); return a

def import_scene(fname, dest, folder, realm):
    before = set(a.get_path_name() for a in EAS.get_all_level_actors())
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(os.path.join(SRC, fname))
    p = unreal.ImportAssetParameters(); p.is_automated = True
    mgr.import_scene(dest, src, p)
    new = [a for a in EAS.get_all_level_actors() if a.get_path_name() not in before]
    for a in new:
        a.tags = list(a.tags) + [TAG, realm]; a.set_folder_path(folder)
    note(fname, len(new), "actors")
    return new

# ---------------------------------------------------------------- materials
CONFETTI = """
// web city.js confetti vertex shader; UV0 corner, UV1 (phase, spin), UV2 (w, h), UV3.x strip
float3 off = float3(Corner.x, 0.0, Corner.y);                  // the 1 cm footprint baked into the mesh
float3 c3 = float3(WP.x - off.x, WP.z - off.z, WP.y - off.y) * 0.01;
float t = T * (.2 + PS.y * .4) + PS.x;
float3 c = c3 + float3(sin(t * .7) * 1.5, sin(t * .5) * 1.2, cos(t * .6) * 1.5);
float2 sz = St.x > .5 ? float2(WH.x * 4.0, .12) : WH;
float a = t * (PS.y - .5) * 2.0;
float2 q = Corner * sz;
float3 v = float3(q, 0.);
float ca = cos(a * .7), sa = sin(a * .7);
v = float3(v.x, ca * v.y - sa * v.z, sa * v.y + ca * v.z);       // rotate about x (a * .7)
float cz = cos(a), sz2 = sin(a);
v = float3(cz * v.x - sz2 * v.y, sz2 * v.x + cz * v.y, v.z);      // then about z (a)
float3 p = c + v;
float3 pu = float3(p.x, p.z, p.y) * 100.0;
return pu - WP;
"""
SWIRL = """
float2 q = (UV - .5) * float2(1., 1.7); float r = length(q), a = atan2(q.y, q.x);
float sw = sin(a * 3.0 + r * 18.0 - T * 2.2) * .5 + .5;
float3 c = lerp(float3(1., .55, .15), float3(1., .95, .7), sw) * (1.6 - r * 1.2) + float3(1, 1, 1) * pow(saturate(1.0 - r), 6.0) * 2.0;
return max(c, 0) * K;
"""
LIQUID = """
struct FN { float h31(float3 p) { p = frac(p * .1031); p += dot(p, p.zyx + 31.32); return frac((p.x + p.y) * p.z); }
  float vn3(float3 x) { float3 i = floor(x), f = frac(x); f = f * f * (3. - 2. * f);
    return lerp(lerp(lerp(h31(i), h31(i + float3(1,0,0)), f.x), lerp(h31(i + float3(0,1,0)), h31(i + float3(1,1,0)), f.x), f.y),
                lerp(lerp(h31(i + float3(0,0,1)), h31(i + float3(1,0,1)), f.x), lerp(h31(i + float3(0,1,1)), h31(i + float3(1,1,1)), f.x), f.y), f.z); }
  float fbm3(float3 p) { return vn3(p) * .55 + vn3(p * 2.07) * .28 + vn3(p * 4.3) * .17; } };
FN F;
float3 P3 = float3(WP.x, WP.z, WP.y) * 0.01; float3 n = normalize(float3(Nw.x, Nw.z, Nw.y));
float ang = atan2(n.z, n.x);
float2 cell = float2(floor(ang * 6.0), floor((P3.y - T * 3.0) / 1.2));
float2 f = float2(frac(ang * 6.0), frac((P3.y - T * 3.0) / 1.2));
float rnd = F.h31(float3(cell, 3.0));
float bub = 1.0 - smoothstep(.12, .2, length(f - float2(.5 + .3 * (rnd - .5), .5)) * (1.0 + rnd * 2.0));
float plant = smoothstep(.55, .75, F.fbm3(float3(P3.x * .4, P3.y * .15, P3.z * .4)));
float3 blue = float3(.18, .35, 1.0), green = float3(.2, .9, .45);
return (lerp(blue, green, plant * .6) * (.6 + .5 * sin(P3.y * .2 - T)) * 1.6 + float3(.8, .9, 1.) * bub * 2.0) * K;
"""
SHAFT = """
// web desert_real.js light shaft: additive, brighter where the surface faces the camera, fading towards the floor
float edge = pow(abs(dot(normalize(Nw), normalize(CamV))), 1.3);
float v = saturate(0.5 - LP.z / 100.0);                         // 1 at the well, 0 on the sand
float fall = smoothstep(0.0, .25, v) * (.45 + .55 * v);
float motes = step(.9965, frac(sin(dot(floor(WP * 0.022 + float3(0., 0., T * .5)), float3(127.1, 311.7, 74.7))) * 43758.5));
return float3(1., .9, .76) * (A * edge * fall + motes * .6 * edge) * K;
"""

def build_materials():
    M = {}
    # confetti
    m = mat_asset("M_CityConfetti")
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT); m.set_editor_property("two_sided", True)
    uv = [node(m, unreal.MaterialExpressionTextureCoordinate, -900, -300 + i * 80, coordinate_index=i) for i in range(4)]
    wp = node(m, unreal.MaterialExpressionWorldPosition, -900, 40); tm = node(m, unreal.MaterialExpressionTime, -900, 120)
    c = custom(m, CONFETTI, F3, ["Corner", "PS", "WH", "St", "WP", "T"])
    link(uv[0], c, "Corner"); link(uv[1], c, "PS"); link(uv[2], c, "WH"); link(uv[3], c, "St"); link(wp, c, "WP"); link(tm, c, "T")
    vc = node(m, unreal.MaterialExpressionVertexColor, -400, -200)
    k = node(m, unreal.MaterialExpressionScalarParameter, -400, -300, parameter_name="Brightness", default_value=1.0)
    mul = node(m, unreal.MaterialExpressionMultiply, -200, -250); link(vc, mul, "A"); link(k, mul, "B")
    MEL.connect_material_property(mul, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET)
    MEL.recompile_material(m); EAL.save_loaded_asset(m); M["confetti"] = m
    # portal swirl
    m = mat_asset("M_PortalSwirl")
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT); m.set_editor_property("two_sided", True)
    c = custom(m, SWIRL, F3, ["UV", "T", "K"])
    link(node(m, unreal.MaterialExpressionTextureCoordinate, -900, 0), c, "UV"); link(node(m, unreal.MaterialExpressionTime, -900, 80), c, "T")
    link(node(m, unreal.MaterialExpressionScalarParameter, -900, 160, parameter_name="Brightness", default_value=4.0), c, "K")
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(m); EAL.save_loaded_asset(m); M["swirl"] = m
    # bio-tank liquid
    m = mat_asset("M_CityLiquid")
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    c = custom(m, LIQUID, F3, ["WP", "Nw", "T", "K"])
    link(node(m, unreal.MaterialExpressionWorldPosition, -900, 0), c, "WP"); link(node(m, unreal.MaterialExpressionVertexNormalWS, -900, 80), c, "Nw")
    link(node(m, unreal.MaterialExpressionTime, -900, 160), c, "T"); link(node(m, unreal.MaterialExpressionScalarParameter, -900, 240, parameter_name="Brightness", default_value=2.0), c, "K")
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(m); EAL.save_loaded_asset(m); M["liquid"] = m
    # light shaft
    m = mat_asset("M_DesertShaft")
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    m.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE); m.set_editor_property("two_sided", True)
    c = custom(m, SHAFT, F3, ["Nw", "CamV", "LP", "WP", "T", "A", "K"])
    link(node(m, unreal.MaterialExpressionVertexNormalWS, -900, 0), c, "Nw"); link(node(m, unreal.MaterialExpressionCameraVectorWS, -900, 80), c, "CamV")
    link(node(m, unreal.MaterialExpressionLocalPosition, -900, 160), c, "LP"); link(node(m, unreal.MaterialExpressionWorldPosition, -900, 240), c, "WP")
    link(node(m, unreal.MaterialExpressionTime, -900, 320), c, "T")
    link(node(m, unreal.MaterialExpressionScalarParameter, -900, 400, parameter_name="Alpha", default_value=0.16), c, "A")
    link(node(m, unreal.MaterialExpressionScalarParameter, -900, 480, parameter_name="Brightness", default_value=6.0), c, "K")
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(m); EAL.save_loaded_asset(m); M["shaft"] = m
    note("materials", list(M.keys()))
    return M

def set_slot(actors, slot_key, mat):
    n = 0
    for a in actors:
        if not isinstance(a, unreal.StaticMeshActor): continue
        sm = a.static_mesh_component.static_mesh
        if not sm: continue
        for i, s in enumerate(sm.static_materials):
            if slot_key.lower() in str(s.material_slot_name).lower():
                sm.set_material(i, mat); n += 1
        EAL.save_loaded_asset(sm)
    return n

def build_shafts(mat):
    # web desert_meta.json wells (three.js m) and the bake's sun direction
    wells = [((18.70, 78.5, -88.55), 14.0), ((-15.01, 78.5, -222.61), 12.0), ((-9.28, 78.5, -431.49), 18.0), ((32.81, 78.5, -588.65), 12.0), ((-13.30, 78.5, -700.22), 14.0)]
    sun = (-0.0522565, -0.8864092, -0.4599434)
    d = unreal.Vector(sun[0], sun[2], sun[1]); d = d.normal()
    cyl = unreal.load_asset("/Engine/BasicShapes/Cylinder")
    for i, ((x, y, z), size) in enumerate(wells):
        top = unreal.Vector(x * 100, z * 100, y * 100)
        length = (y + 1) / -sun[1] * 100
        r = size * 0.95 * 0.76 * 100
        centre = top + d * (length / 2)
        rot = unreal.MathLibrary.make_rot_from_z(d)
        a = spawn(unreal.StaticMeshActor, centre, rot, f"WellShaft{i}", "Strata/Desert/Shafts")
        a.tags = list(a.tags) + ["REALM_DESERT"]
        c = a.static_mesh_component
        c.set_static_mesh(cyl); c.set_material(0, mat)
        c.set_cast_shadow(False); c.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
        c.set_editor_property("affect_distance_field_lighting", False)
        a.set_actor_scale3d(unreal.Vector(r * 2 / 100, r * 2 / 100, length / 100))
    note("shafts", len(wells))

def run():
    w = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    if w.get_path_name().split(".")[0] != LEVEL: LES.load_level(LEVEL)
    n = 0
    for a in EAS.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]: EAS.destroy_actor(a); n += 1
    note("cleared", n)
    M = build_materials()
    city = import_scene("city_ue.glb", "/Game/Realms/City", "Strata/City", "REALM_CITY")
    note("swirl slots", set_slot(city, "PortalSwirl", M["swirl"]), "liquid slots", set_slot(city, "Liquid", M["liquid"]))
    for a in city:
        if isinstance(a, unreal.StaticMeshActor):
            a.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
            if "Glow" in a.get_actor_label() or "Swirl" in a.get_actor_label(): a.static_mesh_component.set_cast_shadow(False)
    conf = import_scene("confetti_ue.glb", "/Game/Realms/City/Confetti", "Strata/City", "REALM_CITY")
    for a in conf:
        if isinstance(a, unreal.StaticMeshActor):
            sm = a.static_mesh_component.static_mesh
            sm.set_material(0, M["confetti"])
            try:
                sm.set_editor_property("positive_bounds_extension", unreal.Vector(800, 800, 800))
                sm.set_editor_property("negative_bounds_extension", unreal.Vector(800, 800, 800))
            except Exception as e: warn("bounds", e)
            EAL.save_loaded_asset(sm)
            c = a.static_mesh_component
            c.set_cast_shadow(False); c.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
    build_shafts(M["shaft"])
    note("save", LES.save_current_level())

try:
    run()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
