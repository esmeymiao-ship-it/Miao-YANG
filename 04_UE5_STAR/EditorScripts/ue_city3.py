# STRATA city polish, part 3: fill light between the buildings, cables and string lights, railings / guardrails,
# wall clutter (AC units, neon tubes, drainpipes), ivy and grass.
#   needs ue_city2.py first (street lamps); props from mapwork/props_city2.mjs, road edges from mapwork/edges.mjs
import unreal, os, json, math, random, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_city3_log.json")
out = {"steps": [], "warn": []}
def note(*a):
    s = " ".join(str(x) for x in a); out["steps"].append(s); unreal.log("[STRATA] " + s)
def warn(*a):
    s = " ".join(str(x) for x in a); out["warn"].append(s); unreal.log_warning("[STRATA] " + s)
AT = unreal.AssetToolsHelpers.get_asset_tools(); MEL = unreal.MaterialEditingLibrary; EAL = unreal.EditorAssetLibrary
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem); LES = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
TAG = "STRATA_CITY3"; DIR = "/Game/Realms/Materials"
S0, S1 = 1840.0, 3172.0
TUNNEL = (2590.0, 2650.0)
UP = unreal.Vector(0, 0, 1)

def spawn(cls, loc, rot=unreal.Rotator(0, 0, 0), label=None, folder="Strata/CityDress3"):
    a = EAS.spawn_actor_from_class(cls, loc, rot)
    if label: a.set_actor_label(label)
    a.tags = list(a.tags) + [TAG, "REALM_CITY"]; a.set_folder_path(folder); return a
def mat_asset(name):
    full = f"{DIR}/{name}"
    if EAL.does_asset_exist(full):
        m = unreal.load_asset(full); MEL.delete_all_material_expressions(m); return m
    return AT.create_asset(name, DIR, unreal.Material, unreal.MaterialFactoryNew())
def mi_asset(name, parent, scalars={}, vectors={}):
    full = f"{DIR}/{name}"
    m = unreal.load_asset(full) if EAL.does_asset_exist(full) else AT.create_asset(name, DIR, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    MEL.set_material_instance_parent(m, parent)
    for k, v in scalars.items(): MEL.set_material_instance_scalar_parameter_value(m, k, v)
    for k, v in vectors.items(): MEL.set_material_instance_vector_parameter_value(m, k, unreal.LinearColor(*v, 1))
    EAL.save_loaded_asset(m); return m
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
def sparam(m, name, v, x, y): return node(m, unreal.MaterialExpressionScalarParameter, x, y, parameter_name=name, default_value=v)

# weathered prop surface: tint x vertex colour, rust / grime blotches from world position, streaks downwards
RUST = """
float3 p = WP / 100.0;
float n = sin(p.x * 1.7 + sin(p.y * 2.3) * 1.3) * sin(p.y * 1.9 + sin(p.z * 3.1)) * 0.5 + 0.5;
n = n * 0.6 + (sin(p.x * 7.3 + p.z * 5.1) * sin(p.y * 6.7 - p.z * 4.3) * 0.5 + 0.5) * 0.4;
float streak = sin(p.x * 23.0 + p.y * 19.0) * 0.5 + 0.5;
float m = saturate((n - (1.0 - Rust)) * 5.0) * (0.7 + 0.3 * streak) * step(0.001, Rust);
float3 base = Tint * lerp(float3(1, 1, 1), VC, UseVC);
float3 rust = float3(0.22, 0.09, 0.035) * (0.7 + 0.6 * streak);
if (Mode > 0.5) return float3(lerp(Rough, 0.92, m), Metal * (1.0 - m), 0);
return lerp(base, rust, m);
"""
NEON = "return Col * K;"

def build_materials():
    m = mat_asset("M_CityProp")
    m.set_editor_property("two_sided", True)
    wp = node(m, unreal.MaterialExpressionWorldPosition, -1100, 0)
    vc = node(m, unreal.MaterialExpressionVertexColor, -1100, 100)
    tint = node(m, unreal.MaterialExpressionVectorParameter, -1100, 200, parameter_name="Tint", default_value=unreal.LinearColor(.4, .4, .42, 1))
    ps = {k: sparam(m, k, v, -1100, 300 + i * 70) for i, (k, v) in enumerate((("UseVC", 0.0), ("Rust", 0.5), ("Metal", 0.6), ("Rough", 0.45)))}
    outs = []
    for mode in (0, 1):
        c = custom(m, RUST, ["WP", "VC", "Tint", "UseVC", "Rust", "Metal", "Rough", "Mode"], -600, mode * 300)
        link(wp, c, "WP"); link(vc, c, "VC"); link(tint, c, "Tint")
        for k, p in ps.items(): link(p, c, k)
        link(node(m, unreal.MaterialExpressionConstant, -800, 700 + mode * 60, r=float(mode)), c, "Mode")
        outs.append(c)
    MEL.connect_material_property(outs[0], "", unreal.MaterialProperty.MP_BASE_COLOR)
    rm = node(m, unreal.MaterialExpressionComponentMask, -300, 300, r=True, g=False, b=False, a=False); link(outs[1], rm, "")
    mm = node(m, unreal.MaterialExpressionComponentMask, -300, 380, r=False, g=True, b=False, a=False); link(outs[1], mm, "")
    MEL.connect_material_property(rm, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.connect_material_property(mm, "", unreal.MaterialProperty.MP_METALLIC)
    MEL.recompile_material(m); EAL.save_loaded_asset(m)
    n = mat_asset("M_CityNeon")
    n.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    c = custom(n, NEON, ["Col", "K"], -400, 0)
    link(node(n, unreal.MaterialExpressionVectorParameter, -900, 0, parameter_name="Col", default_value=unreal.LinearColor(1, .2, .6, 1)), c, "Col")
    link(sparam(n, "K", 30.0, -900, 120), c, "K")
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(n); EAL.save_loaded_asset(n)
    mats = {
        "Prop_Rail": mi_asset("MI_Prop_Rail", m, {"Rust": .55, "Metal": .7, "Rough": .45}, {"Tint": (.42, .43, .45)}),
        "Prop_Guard": mi_asset("MI_Prop_Guard", m, {"Rust": .4, "Metal": .8, "Rough": .35}, {"Tint": (.55, .56, .58)}),
        "Prop_Cable": mi_asset("MI_Prop_Cable", m, {"Rust": 0, "Metal": 0, "Rough": .5}, {"Tint": (.015, .015, .015)}),
        "Prop_AC": mi_asset("MI_Prop_AC", m, {"Rust": .45, "Metal": .2, "Rough": .6}, {"Tint": (.5, .5, .47)}),
        "Prop_Dark": mi_asset("MI_Prop_Dark", m, {"Rust": 0, "Metal": .3, "Rough": .6}, {"Tint": (.03, .03, .035)}),
        "Prop_Ivy": mi_asset("MI_Prop_Ivy", m, {"UseVC": 1, "Rust": 0, "Metal": 0, "Rough": .75}, {"Tint": (1, 1, 1)}),
        "Prop_Cone": mi_asset("MI_Prop_Cone", m, {"UseVC": 1, "Rust": .2, "Metal": 0, "Rough": .6}, {"Tint": (1, 1, 1)}),
        "Prop_Bulb": mi_asset("MI_Prop_Bulb", unreal.load_asset(f"{DIR}/M_CityLampLens"), {"Brightness": 30.0}),
        "Prop_Barrier": unreal.load_asset(f"{DIR}/MI_City_Concrete"),
    }
    neons = [mi_asset(f"MI_CityNeon{i}", n, {"K": 25.0}, {"Col": c}) for i, c in enumerate(NEON_COLS)]
    mats["Prop_Neon"] = neons[0]
    return mats, neons
NEON_COLS = [(1.0, .12, .55), (.1, .75, 1.0), (1.0, .45, .08), (.55, .2, 1.0)]

def import_props():
    before = set(a.get_path_name() for a in EAS.get_all_level_actors())
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(os.path.join(SRC, "props2_ue.glb"))
    p = unreal.ImportAssetParameters(); p.is_automated = True
    mgr.import_scene("/Game/Realms/City/Props2", src, p)
    new = [a for a in EAS.get_all_level_actors() if a.get_path_name() not in before]
    meshes = {}
    for a in new:
        if isinstance(a, unreal.StaticMeshActor) and a.static_mesh_component.static_mesh:
            sm = a.static_mesh_component.static_mesh; meshes[sm.get_name().replace("SM_", "")] = sm
        EAS.destroy_actor(a)
    return meshes

def frame(sp, s_m):
    d = s_m * 100.0
    p = sp.get_location_at_distance_along_spline(d, unreal.SplineCoordinateSpace.WORLD)
    t = sp.get_tangent_at_distance_along_spline(d, unreal.SplineCoordinateSpace.WORLD)
    t = unreal.Vector(t.x, t.y, 0).normal()
    return p, t, unreal.Vector(-t.y, t.x, 0)
def seg(A, B, unit):            # transform for a prop whose X axis runs 0..unit metres from A to B
    d = B - A; L = d.length()
    return unreal.Transform(A, unreal.MathLibrary.make_rot_from_xz(d, UP), unreal.Vector(L / (unit * 100.0), 1, 1)), L
def wall_rot(n): return unreal.MathLibrary.make_rot_from_yz(n, UP)   # local +Y out of the wall

def run():
    w = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    if not w.get_path_name().startswith("/Game/Realms/L_Strata"):
        LES.load_level("/Game/Realms/L_Strata"); w = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    n = 0
    for a in EAS.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]: EAS.destroy_actor(a); n += 1
    note("cleared", n)
    mats, neons = build_materials()
    P = import_props(); note("props", sorted(P.keys()))
    for sm in P.values():
        for i, sl in enumerate(sm.static_materials):
            for k, mi in mats.items():
                if k in str(sl.material_slot_name): sm.set_material(i, mi)
        EAL.save_loaded_asset(sm)
    route = [a for a in EAS.get_all_level_actors() if "STRATA_ROUTE" in [str(t) for t in a.tags]][0]
    sp = route.get_component_by_class(unreal.SplineComponent)
    edges = json.load(open(os.path.join(SRC, "city_edges.json"), encoding="utf-8"))
    rows = sorted(edges, key=lambda r: r["s"])
    def edge(s, sd):
        best, bd = None, 21.0
        for r in rows:
            if str(sd) in r and abs(r["s"] - s) < bd: best, bd = r[str(sd)], abs(r["s"] - s)
        if best is None and s >= 2250: best = {"k": "p", "lat": 6.08, "out": 6.55, "top": 1.04}   # the elevated deck has a uniform parapet
        return best
    rng = random.Random(2390)
    K = {k: [] for k in ("Prop_Rail4", "Prop_Guard4", "Prop_Jersey3", "Prop_Cable10", "Prop_String30", "Prop_AC", "Prop_Drain12", "Prop_Ivy", "Prop_Grass", "Prop_Cone")}
    neon_t = [[] for _ in NEON_COLS]
    lights = []        # (loc, colour, intensity, radius)

    # ---- road edges: pipe rail on parapets, guardrail / jersey barriers on the landing street, ivy over the side, grass in the gutter
    s = S0
    jersey_run = 0
    while s < S1 - 4:
        if TUNNEL[0] - 4 < s < TUNNEL[1] + 4: s += 4; continue
        p, t, r = frame(sp, s); p2, _, _ = frame(sp, s + 4)
        for sd in (-1, 1):
            e = edge(s, sd)
            if not e: continue
            road = p.z - 9.0
            if e["k"] == "p":
                if rng.random() < 0.92:
                    latc = (e["lat"] + e["out"]) * 50.0
                    A = p + r * (sd * latc) + UP * (e["top"] * 100.0 - 4.0); B = p2 + r * (sd * latc) + UP * (e["top"] * 100.0 - 4.0)
                    if sd < 0: A, B = B, A
                    tr, _ = seg(A, B, 4.0)
                    if rng.random() < 0.06:      # bent section
                        rot = tr.rotation.rotator(); rot.roll += rng.uniform(-18, 18); tr = unreal.Transform(tr.translation, rot, tr.scale3d)
                    K["Prop_Rail4"].append(tr)
                if rng.random() < 0.28:
                    loc = p + r * (sd * (e["out"] * 100.0 + 2.0)) + UP * (e["top"] * 100.0 + 2.0) + t * rng.uniform(-150, 150)
                    sc = rng.uniform(0.7, 1.5)
                    K["Prop_Ivy"].append(unreal.Transform(loc, wall_rot(r * sd), unreal.Vector(sc, 1, sc * rng.uniform(0.8, 1.4))))
            else:   # curb on the landing street
                latc = e["lat"] * 100.0 + 25.0
                z = road + e["top"] * 100.0 - 3.0
                if jersey_run > 0 or rng.random() < 0.08:
                    jersey_run = jersey_run - 1 if jersey_run > 0 else rng.randint(2, 4)
                    A = p + r * (sd * (e["lat"] * 100.0 - 45.0)) + UP * -9.0
                    B = p + t * 300.0 + r * (sd * (e["lat"] * 100.0 - 45.0 + rng.uniform(-15, 15))) + UP * -9.0
                    tr, _ = seg(A, B, 3.0); K["Prop_Jersey3"].append(tr)
                    if rng.random() < 0.6:
                        cl = p + t * rng.uniform(-200, 300) + r * (sd * (e["lat"] * 100.0 - rng.uniform(110, 180))) + UP * -9.0
                        K["Prop_Cone"].append(unreal.Transform(cl, unreal.Rotator(roll=0, pitch=0, yaw=rng.uniform(0, 360)), unreal.Vector(1, 1, 1)))
                elif rng.random() < 0.85:
                    A = p + r * (sd * latc) + UP * (z - p.z); B = p2 + r * (sd * latc) + UP * (z - p.z)
                    if sd < 0: A, B = B, A
                    tr, _ = seg(A, B, 4.0); K["Prop_Guard4"].append(tr)
            # grass tufts in the gutter (and the odd one on top)
            for _ in range(2):
                if rng.random() < 0.55:
                    loc = p + t * rng.uniform(0, 400) + r * (sd * (e["lat"] * 100.0 - rng.uniform(5, 30))) + UP * -9.0
                    sc = rng.uniform(0.6, 1.4)
                    K["Prop_Grass"].append(unreal.Transform(loc, unreal.Rotator(roll=0, pitch=0, yaw=rng.uniform(0, 360)), unreal.Vector(sc, sc, sc)))
        s += 4.0
    note("edges", {k: len(K[k]) for k in ("Prop_Rail4", "Prop_Guard4", "Prop_Jersey3", "Prop_Cone", "Prop_Ivy", "Prop_Grass")})

    # ---- building walls: trace sideways from the road at three heights
    BAD = ("rock", "monorail", "cp", "confetti", "sphere", "portal", "cube", "float", "beam", "lamp", "sign", "dressing", "scatter", "ring", "halo")
    ignore = [a for a in EAS.get_all_level_actors() if any(b in a.get_actor_label().lower() for b in ("citydressing", "confetti"))]
    hits = []       # (s, side, h, loc, normal, dist)
    s = S0
    while s < S1:
        if not (TUNNEL[0] - 10 < s < TUNNEL[1] + 10):
            p, t, r = frame(sp, s)
            for sd in (-1, 1):
                for h in (400.0, 1000.0, 1800.0):
                    a = p + UP * h; b = a + r * (sd * 9000.0)
                    hit = unreal.SystemLibrary.line_trace_single(w, a, b, unreal.TraceTypeQuery.TRACE_TYPE_QUERY1, True, ignore, unreal.DrawDebugTrace.NONE, True)
                    if not hit: continue
                    tup = hit.to_tuple(); act = tup[9]
                    lab = act.get_actor_label().lower() if act else ""
                    nrm = tup[7]
                    if tup[3] < 900.0 or abs(nrm.z) > 0.35 or any(b_ in lab for b_ in BAD): continue
                    nrm = unreal.Vector(nrm.x, nrm.y, 0).normal()
                    hits.append((s, sd, h, tup[5], nrm, tup[3]))
        s += 6.0
    note("wall hits", len(hits))

    last_light = {-1: -999.0, 1: -999.0}
    for (s, sd, h, loc, nrm, dist) in hits:
        rot = wall_rot(nrm)
        side = unreal.Vector(-nrm.y, nrm.x, 0)
        u = rng.random()
        if h < 1500 and u < 0.42:
            for k in range(rng.randint(1, 3)):
                q = loc + side * (k * 120.0 + rng.uniform(-30, 30)) + UP * rng.uniform(-150, 150)
                K["Prop_AC"].append(unreal.Transform(q, rot, unreal.Vector(1, 1, 1)))
        elif u < 0.58:
            ci = rng.randrange(len(NEON_COLS))
            neon_t[ci].append(unreal.Transform(loc + UP * rng.uniform(-100, 300), rot, unreal.Vector(1, 1, rng.uniform(0.6, 1.3))))
            lights.append((loc + nrm * 250.0, NEON_COLS[ci], 4000.0, 2200.0, 0.0))
            last_light[sd] = s
        elif u < 0.66:
            K["Prop_Drain12"].append(unreal.Transform(loc + UP * 600.0, rot, unreal.Vector(1, 1, 1)))
        if h > 1500 and rng.random() < 0.3:
            sc = rng.uniform(1.8, 3.0)
            K["Prop_Ivy"].append(unreal.Transform(loc + UP * 400.0 + nrm * 3.0, rot, unreal.Vector(sc, 1, sc)))
        # soft coloured wash on the facade every ~24 m per side, so the walls between the street lamps read
        if h == 1000.0 and s - last_light[sd] > 24.0:
            col = rng.choice([(1.0, .35, .7), (.35, .6, 1.0), (1.0, .6, .3), (.65, .45, 1.0)])
            lights.append((loc + nrm * 600.0 - UP * 200.0, col, 9000.0, 3200.0, 0.0))
            last_light[sd] = s
    note("walls", {"ac": len(K["Prop_AC"]), "neon": sum(len(x) for x in neon_t), "drain": len(K["Prop_Drain12"])})

    # ---- cables: string lights zig-zagging between the street lamps, lamp -> wall, wall -> wall over the road
    heads = []
    sdl = 1; s = S0 + 8 - 4.0       # same sequence as ue_city2.py (S0 there is 1840 too, first lamp at +8)
    s = 1840.0 + 8
    while s < 3170.0:
        if not (TUNNEL[0] < s < TUNNEL[1]):
            p, t, r = frame(sp, s)
            base = p + r * (sdl * 690.0)
            heads.append((s, sdl, base - r * (sdl * 240.0) + UP * 700.0))
        sdl = -sdl; s += 30.0
    for (s0, d0, h0), (s1, d1, h1) in zip(heads, heads[1:]):
        if s1 - s0 > 31: continue
        if rng.random() < 0.6:
            tr, L = seg(h0, h1, 30.0)
            tr = unreal.Transform(tr.translation, tr.rotation.rotator(), unreal.Vector(L / 3000.0, 1, rng.uniform(1.0, 1.8)))
            K["Prop_String30"].append(tr)
        else:
            for k in range(2):
                tr, L = seg(h0 + UP * (k * -25.0), h1 + UP * (k * -25.0), 10.0)
                K["Prop_Cable10"].append(unreal.Transform(tr.translation, tr.rotation.rotator(), unreal.Vector(L / 1000.0, 1, rng.uniform(1.2, 2.4))))
    by_s = {}
    for hh in hits: by_s.setdefault((hh[0], hh[2]), {})[hh[1]] = hh
    for (s0, d0, h0) in heads:
        cands = [hh for hh in hits if hh[1] == d0 and abs(hh[0] - s0) < 14 and hh[2] == 1000.0 and hh[5] < 4000.0]
        if cands and rng.random() < 0.65:
            hh = min(cands, key=lambda x: x[5])
            B = hh[3] + hh[4] * 20.0 + UP * rng.uniform(-200, 200)
            tr, L = seg(h0, B, 10.0)
            K["Prop_Cable10"].append(unreal.Transform(tr.translation, tr.rotation.rotator(), unreal.Vector(L / 1000.0, 1, max(0.6, L / 2500.0))))
    wires = 0
    for (s, h), dd in by_s.items():
        if -1 in dd and 1 in dd and dd[-1][5] + dd[1][5] < 9000.0 and rng.random() < 0.55:
            A = dd[-1][3] + dd[-1][4] * 20.0; B = dd[1][3] + dd[1][4] * 20.0
            for k in range(rng.randint(1, 3)):
                o = UP * (k * -60.0 + rng.uniform(-30, 30))
                tr, L = seg(A + o, B + o, 10.0)
                K["Prop_Cable10"].append(unreal.Transform(tr.translation, tr.rotation.rotator(), unreal.Vector(L / 1000.0, 1, L / 2200.0 + rng.uniform(0, 1.2))))
                wires += 1
    note("cables", {"strings": len(K["Prop_String30"]), "cables": len(K["Prop_Cable10"]), "wall2wall": wires})

    # ---- spawn instances and lights
    dress = spawn(unreal.StrataScatter, unreal.Vector(0, 0, 0), label="CityDressing3")
    CULL = {"Prop_Grass": 9000.0, "Prop_Cone": 9000.0, "Prop_AC": 20000.0, "Prop_Ivy": 25000.0}
    total = 0
    for k, ts in K.items():
        if ts and k in P: total += dress.add_kind(P[k], ts, CULL.get(k, 45000.0))
        elif ts: warn("missing mesh", k)
    for i, ts in enumerate(neon_t):
        if not ts: continue
        before = set(c.get_name() for c in dress.get_components_by_class(unreal.HierarchicalInstancedStaticMeshComponent))
        total += dress.add_kind(P["Prop_Neon6"], ts, 45000.0)
        comp = [c for c in dress.get_components_by_class(unreal.HierarchicalInstancedStaticMeshComponent) if c.get_name() not in before][0]
        for j, sl in enumerate(P["Prop_Neon6"].static_materials):
            if "Prop_Neon" in str(sl.material_slot_name): comp.set_material(j, neons[i])
    for c in dress.get_components_by_class(unreal.HierarchicalInstancedStaticMeshComponent):
        c.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION); c.set_cast_shadow(c.static_mesh.get_name().find("Grass") < 0)
    note("instances", total)
    for i, (loc, col, cd, rad, vol) in enumerate(lights):
        L = spawn(unreal.PointLight, loc, label=f"CityFill{i}")
        lc = L.point_light_component
        lc.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS)
        lc.set_intensity(cd); lc.set_light_color(unreal.LinearColor(col[0], col[1], col[2], 1))
        lc.set_attenuation_radius(rad); lc.set_cast_shadows(False)
        lc.set_editor_property("volumetric_scattering_intensity", vol)
        lc.set_mobility(unreal.ComponentMobility.MOVABLE)
    note("fill lights", len(lights))
    note("save", LES.save_current_level())

try:
    run()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
