# STRATA four-realm map -> UE 5.8 : level L_Strata = the river level + desert, pipe, city, beacon
#   imports (Interchange scenes): map_ue.glb (pipe / city / beacon), desert_static_ue.glb, desert_props_ue.glb
#   materials: desert = M_StrataTriplanar instances (web desert_meta.json), map = M_StrataMap (palette + grime + lit windows)
#   route: the full 3235 m spline from strata_route.json (three coords -> UE (x, z, y) * 100)
import unreal, json, os, math, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_map_log.json")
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
TAG = "STRATA_MAP"
LEVEL = "/Game/Realms/L_Strata"
F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
F1 = unreal.CustomMaterialOutputType.CMOT_FLOAT1
def T2U(p):  # three.js metres (y up, -z forward) -> UE cm
    return unreal.Vector(p[0] * 100.0, p[2] * 100.0, p[1] * 100.0)
def srgb2lin(h):
    h = h.lstrip("#"); v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
def norm(s): return "".join(ch for ch in s.lower() if ch.isalnum())

def spawn(cls, loc=unreal.Vector(0, 0, 0), rot=unreal.Rotator(0, 0, 0), label=None, folder="Strata"):
    a = EAS.spawn_actor_from_class(cls, loc, rot)
    if label: a.set_actor_label(label)
    a.tags = list(a.tags) + [TAG]
    a.set_folder_path(folder)
    return a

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

# ------------------------------------------------------------------ web map.js shaders (NOISE + grime + litWindows)
NOISE = """
struct FStrataN {
  float h31(float3 p) { p = frac(p * .1031); p += dot(p, p.zyx + 31.32); return frac((p.x + p.y) * p.z); }
  float vn3(float3 x) { float3 i = floor(x), f = frac(x); f = f * f * (3. - 2. * f);
    return lerp(lerp(lerp(h31(i), h31(i + float3(1,0,0)), f.x), lerp(h31(i + float3(0,1,0)), h31(i + float3(1,1,0)), f.x), f.y),
                lerp(lerp(h31(i + float3(0,0,1)), h31(i + float3(1,0,1)), f.x), lerp(h31(i + float3(0,1,1)), h31(i + float3(1,1,1)), f.x), f.y), f.z); }
  float fbm3(float3 p) { return vn3(p) * .55 + vn3(p * 2.07) * .28 + vn3(p * 4.3) * .17; }
};
FStrataN F;
float3 P3 = float3(WP.x, WP.z, WP.y) * 0.01;          // three.js metres, y up
float3 n = normalize(float3(Nw.x, Nw.z, Nw.y));
float3 base = Col; float3 emis = 0;
if (G.w > 0.5) {
  // brutalist block: board-formed concrete with a window grid, about a quarter lit warm
  float vert = 1.0 - step(0.3, abs(n.y));
  float3 tng = float3(n.z, 0.0, -n.x); float tl = length(tng); tng = tl > 1e-3 ? tng / tl : float3(1, 0, 0);
  float hx = dot(P3, tng);
  float fu = frac(hx / 3.0), fv = frac(P3.y / 3.6);
  float win = step(fu, 0.58) * step(0.28, fv) * step(fv, 0.78) * vert;
  float2 cell = float2(floor(hx / 3.0), floor(P3.y / 3.6));
  float r = F.h31(float3(cell, floor(dot(P3.xz, float2(.013, .017)) * 3.0)));
  float lit = win * step(r, 0.26);
  float g = F.fbm3(P3 * float3(.08, .03, .08));
  float3 conc = float3(.30, .26, .29) * (0.75 + 0.5 * g);
  base = lerp(conc, float3(.035, .03, .045), win);
  emis = float3(1.0, .52, .2) * lit * (1.6 + 1.4 * F.h31(float3(cell, 7.0)));
} else if (G.x > 0.0) {
  float g = F.fbm3(P3 * G.y);
  float streak = F.vn3(float3(P3.x * .7, P3.y * .05, P3.z * .7));
  float k = lerp(1.0, 0.62 + 0.55 * g, G.x) * lerp(1.0, 0.85 + 0.15 * streak, G.x);
  k *= 1.0 - G.z * step(.93, frac(P3.y / .6));
  base = Col * k;
}
"""
CODE_BASE = NOISE + "return base;"
CODE_EMIS = NOISE + "return emis * EmK;"

# web map.js PALETTE: colour, roughness, metal, grime (amount, scale, boards)
PALETTE = {
    "S2 Boardformed Concrete.001": ("#968c96", 0.88, 0.0, (0.45, 0.07, 0.12)),
    "S2 Surface Road": ("#3b363d", 0.82, 0.0, (0.3, 0.25, 0)),
    "S2 Wet Basalt": ("#2d2c34", 0.42, 0.0, (0.3, 0.2, 0)),
    "S2 Oxidized Pipe": ("#93462a", 0.55, 0.35, (0.6, 0.09, 0)),
    "ECO Mural rock": ("#71625a", 0.9, 0.0, (0.4, 0.15, 0)),
    "ECO Weathered bone": ("#dccfb9", 0.75, 0.0, (0.3, 0.3, 0)),
    "ECO Mutant bark": ("#43332e", 0.85, 0.0, (0.4, 0.4, 0)),
    "ECO Deep teal stems": ("#225052", 0.7, 0.0, (0, 0, 0)),
    "ECO Ancient ochre pigment": ("#b46a33", 0.9, 0.0, (0, 0, 0)),
    "ECO Creature shell": ("#5f524b", 0.55, 0.0, (0.3, 0.5, 0)),
    "ECO Mineral crust": ("#d2cab8", 0.9, 0.0, (0.35, 0.3, 0)),
    "ECO Windblown dune": ("#cda581", 1.0, 0.0, (0.25, 0.05, 0)),
    "ECO Contaminated water": ("#4a5a1c", 0.15, 0.3, (0, 0, 0)),
    "S3 Brutalist Lit Windows": ("#ffffff", 0.9, 0.0, "windows"),
}
# web desert_meta.json: triplanar texture set, scale (1/m), tint
DESERT = {
    "R Bone.001": ("worn_cracked_plaster", 0.3, (1.0, 0.94, 0.84)),
    "R Ceiling.001": ("concrete_layers_02", 0.08, (0.6, 0.58, 0.6)),
    "R Ceiling.002": ("concrete_layers_02", 0.08, (0.6, 0.58, 0.6)),
    "R Concrete.001": ("concrete_layers_02", 0.07, (0.88, 0.85, 0.82)),
    "R Dune.002": ("dense_sand", 0.2, (1.0, 0.92, 0.82)),
    "R Sand": ("sand_02", 0.22, (1.0, 0.93, 0.84)),
    "R Track.002": ("sand_02", 0.3, (0.62, 0.58, 0.54)),
    "R CaveWall.001": ("cliff_side", 0.06, (0.85, 0.8, 0.78)),
}

def import_scene(fname, dest, folder):
    before = set(a.get_path_name() for a in EAS.get_all_level_actors())
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(os.path.join(SRC, fname))
    p = unreal.ImportAssetParameters(); p.is_automated = True
    ok = mgr.import_scene(dest, src, p)
    new = [a for a in EAS.get_all_level_actors() if a.get_path_name() not in before]
    for a in new:
        a.tags = list(a.tags) + [TAG]; a.set_folder_path(folder)
    note(fname, "->", ok, len(new), "actors")
    return new

def imp_tex(tex, kind):
    dst = "/Game/Realms/Tex"; name = f"T_{tex}_{kind}"
    if EAL.does_asset_exist(f"{dst}/{name}"): return unreal.load_asset(f"{dst}/{name}")
    t = unreal.AssetImportTask(); t.filename = os.path.join(SRC, "tex", f"{tex}_{kind}.png"); t.destination_path = dst; t.destination_name = name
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

def build_map_material():
    M = new_asset("/Game/Realms/Materials", "M_StrataMap", unreal.Material, unreal.MaterialFactoryNew())
    wp = MEL.create_material_expression(M, unreal.MaterialExpressionWorldPosition, -900, 0)
    nw = MEL.create_material_expression(M, unreal.MaterialExpressionVertexNormalWS, -900, 100)
    col = vparam(M, "Color", (0.5, 0.5, 0.5, 1), -900, 200)
    g = vparam(M, "Grime", (0.3, 0.1, 0, 0), -900, 300)       # amount, scale, boards, windows
    emk = sparam(M, "EmissiveScale", 1.0, -900, 400)
    rough = sparam(M, "Roughness", 0.85, -500, 300); metal = sparam(M, "Metallic", 0.0, -500, 400)
    cb = custom(M, -400, 0, CODE_BASE, F3, ["WP", "Nw", "Col", "G", "EmK"])
    ce = custom(M, -400, 200, CODE_EMIS, F3, ["WP", "Nw", "Col", "G", "EmK"])
    for c in (cb, ce):
        link(wp, "", c, "WP"); link(nw, "", c, "Nw"); link(col, "", c, "Col"); link(emk, "", c, "EmK")
        if not MEL.connect_material_expressions(g, "RGBA", c, "G"): warn("link G")
    MEL.connect_material_property(cb, "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(ce, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.connect_material_property(metal, "", unreal.MaterialProperty.MP_METALLIC)
    M.set_editor_property("two_sided", True)    # several exported meshes have flipped normals (web: DoubleSide)
    MEL.recompile_material(M); EAL.save_loaded_asset(M)
    mis = {}
    for name, (hexc, r, mt, gr) in PALETTE.items():
        mi = new_asset("/Game/Realms/Materials", "MI_" + norm(name), unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
        MEL.set_material_instance_parent(mi, M)
        c = srgb2lin(hexc)
        MEL.set_material_instance_vector_parameter_value(mi, "Color", unreal.LinearColor(*c, 1))
        MEL.set_material_instance_vector_parameter_value(mi, "Grime", unreal.LinearColor(0, 0, 0, 1) if gr == "windows" else unreal.LinearColor(*gr, 0))
        MEL.set_material_instance_scalar_parameter_value(mi, "Roughness", r)
        MEL.set_material_instance_scalar_parameter_value(mi, "Metallic", mt)
        EAL.save_loaded_asset(mi); mis[norm(name)] = mi
    note("map material +", len(mis), "instances")
    return mis

def build_desert_materials():
    master = unreal.load_asset("/Game/River/Materials/M_StrataTriplanar")
    if not master: raise RuntimeError("M_StrataTriplanar missing (river build)")
    mis = {}
    for name, (tex, scale, tint) in DESERT.items():
        t = {k: imp_tex(tex, k) for k in ("diff", "nor", "rough")}
        mi = new_asset("/Game/Realms/Materials", "MI_" + norm(name), unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
        MEL.set_material_instance_parent(mi, master)
        for k, pn in (("diff", "Diffuse"), ("nor", "Normal"), ("rough", "Roughness")):
            if t[k]: MEL.set_material_instance_texture_parameter_value(mi, pn, t[k])
        MEL.set_material_instance_scalar_parameter_value(mi, "TileMetres", 1.0 / scale)
        MEL.set_material_instance_scalar_parameter_value(mi, "WaterZ", -1.0e6)   # no wet band in the desert
        MEL.set_material_instance_scalar_parameter_value(mi, "RoughMul", 1.0)
        MEL.set_material_instance_vector_parameter_value(mi, "Tint", unreal.LinearColor(*tint, 1))
        EAL.save_loaded_asset(mi); mis[norm(name)] = mi
    note("desert materials", len(mis))
    return mis

def assign(actors, table):
    done, miss = 0, set()
    meshes = {}
    for a in actors:
        if isinstance(a, unreal.StaticMeshActor) and a.static_mesh_component.static_mesh:
            meshes[a.static_mesh_component.static_mesh.get_path_name()] = a.static_mesh_component.static_mesh
    for sm in meshes.values():
        changed = False
        for i, slot in enumerate(sm.static_materials):
            key = norm(str(slot.material_slot_name))
            cur = slot.material_interface.get_name() if slot.material_interface else ""
            mi = table.get(key) or table.get(norm(cur.replace("MI_", "", 1)))
            if not mi:
                for k, v in table.items():   # Interchange may append suffixes
                    if key.startswith(k) or k.startswith(key): mi = v; break
            if mi: sm.set_material(i, mi); changed = True; done += 1
            else: miss.add(str(slot.material_slot_name))
        if changed:
            sm.set_editor_property("allow_cpu_access", False)
            EAL.save_loaded_asset(sm)
    note("assigned", done, "slots; untouched", sorted(miss)[:40])

def run():
    cur = lambda: unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_path_name().split(".")[0]
    if not EAL.does_asset_exist(LEVEL):
        # open the river level and "save as" (duplicating a level asset and then loading it crashes the editor)
        if cur() != "/Game/River/L_River": LES.load_level("/Game/River/L_River")
        ok = unreal.EditorLoadingAndSavingUtils.save_map(unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world(), LEVEL)
        note("saved L_River as", LEVEL, ok, "current", cur())
    if cur() != LEVEL:
        LES.load_level(LEVEL)
    note("level", cur())
    if cur() != LEVEL: raise RuntimeError("could not open " + LEVEL)
    n = 0
    for a in EAS.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]: EAS.destroy_actor(a); n += 1
    note("cleared", n)

    mmat = build_map_material()
    dmat = build_desert_materials()
    acts = import_scene("map_ue.glb", "/Game/Realms/Map", "Strata/Map")
    assign(acts, mmat)
    acts = import_scene("desert_static_ue.glb", "/Game/Realms/Desert/Static", "Strata/Desert")
    assign(acts, dmat)
    acts = import_scene("desert_props_ue.glb", "/Game/Realms/Desert/Props", "Strata/Desert/Props")
    assign(acts, mmat)

    # ---- full route spline (replaces the river-only points on the STRATA_ROUTE actor)
    data = json.load(open(os.path.join(SRC, "strata_route.json")))
    ra = [a for a in EAS.get_all_level_actors() if "STRATA_ROUTE" in [str(t) for t in a.tags]]
    if not ra: raise RuntimeError("no STRATA_ROUTE actor in the level")
    ra = ra[0]; ra.set_actor_label("StrataRoute"); ra.set_actor_location(T2U(data["points"][0]), False, False)
    sp = ra.get_component_by_class(unreal.SplineComponent)
    sp.set_spline_points([T2U(p) for p in data["points"]], unreal.SplineCoordinateSpace.WORLD, True)
    note("route points", sp.get_number_of_spline_points(), "len m", round(sp.get_spline_length() / 100, 1), "json", data["length"])

    # ---- the bridge deck stops ~17 m short of the beacon platform: bridge the gap (web buildMap apron)
    P = data["points"]
    a = T2U(P[3184 // 5]); b = T2U(P[3214 // 5])
    mid = unreal.Vector((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2 - 130)
    yaw = math.degrees(math.atan2(b.y - a.y, b.x - a.x))
    cube = unreal.load_asset("/Engine/BasicShapes/Cube")
    ap = spawn(unreal.StaticMeshActor, mid, unreal.Rotator(roll=0, pitch=0, yaw=yaw), "BeaconApron", "Strata/Map")
    ap.static_mesh_component.set_static_mesh(cube)
    ap.set_actor_scale3d(unreal.Vector(math.dist((a.x, a.y), (b.x, b.y)) / 100, 14.4, 2.6))
    ap.static_mesh_component.set_material(0, mmat[norm("S2 Boardformed Concrete.001")])

    # ---- copy the scatter list for the C++ scatter actor (filled after the next rebuild)
    note("save", LES.save_current_level())

try:
    run()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
