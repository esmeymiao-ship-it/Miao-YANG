# STRATA city polish, part 1: facades and road (realistic weathered brutalism in the dusk palette)
#   M_CityFacade: board-formed concrete (scanned texture, tri-planar) with floor ledges, four window styles
#                 per building, lit interiors (warm / cool / flickering TV), blinds, rain streaks, base grime
#   M_CityRoad:   asphalt with aggregate, cracks, repair patches, oil stains and wet patches
import unreal, os, json, traceback
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_city_log.json")
out = {"steps": [], "warn": []}
def note(*a):
    s = " ".join(str(x) for x in a); out["steps"].append(s); unreal.log("[STRATA] " + s)
def warn(*a):
    s = " ".join(str(x) for x in a); out["warn"].append(s); unreal.log_warning("[STRATA] " + s)
AT = unreal.AssetToolsHelpers.get_asset_tools(); MEL = unreal.MaterialEditingLibrary; EAL = unreal.EditorAssetLibrary
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
F1 = unreal.CustomMaterialOutputType.CMOT_FLOAT1; F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
DIR = "/Game/Realms/Materials"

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
def custom(m, code, ot, ins, x, y):
    e = node(m, unreal.MaterialExpressionCustom, x, y, code=code, output_type=ot)
    arr = []
    for nm in ins:
        ci = unreal.CustomInput(); ci.set_editor_property("input_name", nm); arr.append(ci)
    e.set_editor_property("inputs", arr); return e
def link(a, b, bi, ao=""):
    if not MEL.connect_material_expressions(a, ao, b, bi): warn("link", bi)
def tex(n): return unreal.load_asset(f"/Game/Realms/Tex/T_{n}")

NOISE = """
struct FN {
  float h31(float3 p) { p = frac(p * .1031); p += dot(p, p.zyx + 31.32); return frac((p.x + p.y) * p.z); }
  float vn3(float3 x) { float3 i = floor(x), f = frac(x); f = f * f * (3. - 2. * f);
    return lerp(lerp(lerp(h31(i), h31(i + float3(1,0,0)), f.x), lerp(h31(i + float3(0,1,0)), h31(i + float3(1,1,0)), f.x), f.y),
                lerp(lerp(h31(i + float3(0,0,1)), h31(i + float3(1,0,1)), f.x), lerp(h31(i + float3(0,1,1)), h31(i + float3(1,1,1)), f.x), f.y), f.z); }
  float fbm3(float3 p) { return vn3(p) * .5 + vn3(p * 2.03) * .27 + vn3(p * 4.1) * .15 + vn3(p * 8.3) * .08; }
  float box(float x, float a, float b) { return step(a, x) * step(x, b); }
};
FN F;
float3 P3 = float3(WP.x, WP.z, WP.y) * 0.01;            // three.js metres, y up (same frame as the web build)
float3 n = normalize(float3(Nw.x, Nw.z, Nw.y));
"""

# Mode: 0 base colour, 1 emissive, 2 roughness, 3 glass mask (normal flattening)
FACADE = NOISE + """
float vert = 1.0 - smoothstep(0.25, 0.45, abs(n.y));
float3 tng = float3(n.z, 0.0, -n.x); float tl = length(tng); tng = tl > 1e-3 ? tng / tl : float3(1, 0, 0);
float hx = dot(P3, tng);
float face = floor(atan2(n.z, n.x) * 0.6366 + 0.5);          // which way the wall faces (4 sides)
float bid = F.h31(float3(floor(P3.x / 21.0), floor(P3.z / 21.0), face + 17.0));
float style = Win > 0.5 ? floor(bid * 4.0) : -1.0;
float fh = style == 1 ? 3.3 : 3.6;
float bay = style == 1 ? 1.6 : (style == 2 ? 2.1 : (style == 3 ? 4.2 : 3.0));
float fu = frac(hx / bay), fv = frac(P3.y / fh);
float2 cell = float2(floor(hx / bay), floor(P3.y / fh));
float lowest = step(P3.y, FloorY + 4.2);                     // street level: no windows
// window opening per style
float win = 0, wi0 = .28, wi1 = .8;
if (style == 0)      { win = F.box(fu, .17, .83) * F.box(fv, .28, .80); }
else if (style == 1) { win = F.box(fv, .30, .78) * (1.0 - F.box(frac(hx / 1.6), 0.0, .05)); wi0 = .30; wi1 = .78; }
else if (style == 2) { win = F.box(fu, .36, .64) * F.box(fv, .08, .93); wi0 = .08; wi1 = .93; }
else if (style == 3) { win = F.box(fu, .07, .93) * F.box(fv, .16, .86); wi0 = .16; wi1 = .86; }
win *= vert * (1.0 - lowest);
float inner = win * F.box(fu, (style == 1 ? 0.0 : .03) + (style == 0 ? .17 : (style == 2 ? .36 : .07)), (style == 0 ? .83 : (style == 2 ? .64 : .93)) - (style == 1 ? 0.0 : .03)) * F.box(fv, wi0 + .035, wi1 - .035);
float frame = saturate(win - inner);
// concrete: scanned texture, slow colour drift, board lines, floor ledges, rain streaks, grime at the base
float g = F.fbm3(P3 * float3(.07, .025, .07));
float3 conc = Conc * Tint * (.78 + .4 * g);
conc *= 1.0 - Boards * step(.93, frac(P3.y / .6)) * (1.0 - win);
float ledge = vert * F.box(fv, 0.0, .075) * step(0.0, style);
float under = vert * F.box(fv, .94, 1.0) * step(0.0, style);
conc *= 1.0 + .22 * ledge - .35 * under;
float streak = F.fbm3(float3(hx * 5.0, P3.y * .18, face));
float below = Win > 0.5 ? smoothstep(.2, .55, frac(fv - wi0 + 1.0)) : 1.0;      // stains run down from the sills
conc *= 1.0 - .38 * smoothstep(.5, .78, streak) * vert * (1.0 - win);
conc *= 1.0 - .32 * smoothstep(FloorY + 9.0, FloorY, P3.y);
float moss = smoothstep(.62, .8, F.fbm3(P3 * .15 + 3.1)) * smoothstep(FloorY + 6.0, FloorY, P3.y);
conc = lerp(conc, float3(.12, .16, .09), moss * .45);
// interiors
float r = F.h31(float3(cell, bid * 31.0 + face));
float litP = lerp(.1, .5, F.h31(float3(bid, face, 3.0)));
float lit = inner * step(r, litP);
float r2 = F.h31(float3(cell, 5.0 + bid));
float3 room = r2 < .62 ? float3(1.0, .56, .24) : (r2 < .9 ? float3(.62, .74, 1.0) : float3(.32, .48, 1.0) * (.55 + .45 * sin(T * 9.0 + r * 40.0)));
float depth = saturate((fv - wi0) / max(wi1 - wi0, .01));
float grad = .45 + .75 * depth;
float blinds = F.h31(float3(cell, 9.0 + bid)) < .3 ? (.55 + .45 * step(.45, frac(fv * fh * 5.0))) : 1.0;
float3 glass = float3(.018, .02, .028) + float3(.05, .04, .06) * (1.0 - depth);
float3 base = lerp(conc, glass, inner);
base = lerp(base, float3(.03, .03, .035), frame);
if (Mode < 0.5) return base;
if (Mode < 1.5) return room * lit * grad * blinds * (1.2 + 1.4 * F.h31(float3(cell, 7.0 + bid))) * EmK;
if (Mode < 2.5) return lerp(lerp(.9, .14, inner), .5, frame).xxx;
return inner.xxx;
"""

ROAD = NOISE + """
float2 q = P3.xz;
float agg = F.h31(float3(floor(q * 40.0), 1.0));                       // aggregate speckle
float g = F.fbm3(float3(q * .35, 2.0));
float3 asph = float3(.050, .046, .056) * (.8 + .4 * g) * (.85 + .3 * agg);
// repair patches (squares of fresher, darker asphalt)
float2 pc = floor(q / 7.0); float ph = F.h31(float3(pc, 4.0));
float2 pf = frac(q / 7.0);
float patch = step(.78, ph) * F.box(pf.x, .15, .15 + .5 * F.h31(float3(pc, 5.0))) * F.box(pf.y, .2, .2 + .6 * F.h31(float3(pc, 6.0)));
asph = lerp(asph, float3(.032, .03, .036), patch);
// cracks
float c = abs(F.fbm3(float3(q * .9, 7.0)) - .5);
float crack = 1.0 - smoothstep(.0, .012, c);
asph *= 1.0 - .55 * crack;
// oil stains and wet patches
float oil = smoothstep(.66, .74, F.fbm3(float3(q * .5, 11.0)));
asph = lerp(asph, float3(.02, .018, .024), oil * .7);
float wet = smoothstep(.58, .66, F.fbm3(float3(q * .09, 13.0)));
asph *= 1.0 - .35 * wet;
if (Mode < 0.5) return asph;
return (lerp(lerp(.78, .62, oil), .06, wet)).xxx;
"""

TRI = """
float3 nw = normalize(Nw); float3 w = pow(abs(nw), 4.0); w /= (w.x + w.y + w.z);
float3 p = WP / (S * 100.0);
float2 uvX = p.yz, uvY = p.xz, uvZ = p.xy;
"""
TRI_COL = TRI + "return Texture2DSample(Tex, TexSampler, uvX).rgb * w.x + Texture2DSample(Tex, TexSampler, uvY).rgb * w.y + Texture2DSample(Tex, TexSampler, uvZ).rgb * w.z;"
TRI_NOR = TRI + """
float3 tX = float3(Texture2DSample(Tex, TexSampler, uvX).xy * 2 - 1, 0); tX.z = sqrt(saturate(1 - dot(tX.xy, tX.xy)));
float3 tY = float3(Texture2DSample(Tex, TexSampler, uvY).xy * 2 - 1, 0); tY.z = sqrt(saturate(1 - dot(tY.xy, tY.xy)));
float3 tZ = float3(Texture2DSample(Tex, TexSampler, uvZ).xy * 2 - 1, 0); tZ.z = sqrt(saturate(1 - dot(tZ.xy, tZ.xy)));
tX = float3(tX.xy + nw.yz, abs(tX.z) * nw.x);
tY = float3(tY.xy + nw.xz, abs(tY.z) * nw.y);
tZ = float3(tZ.xy + nw.xy, abs(tZ.z) * nw.z);
float3 r = normalize(tX.zxy * w.x + tY.xzy * w.y + tZ.xyz * w.z);
return normalize(lerp(r, nw, Flat));
"""

def build_facade():
    m = mat_asset("M_CityFacade")
    m.set_editor_property("tangent_space_normal", False); m.set_editor_property("two_sided", True)
    wp = node(m, unreal.MaterialExpressionWorldPosition, -1400, 0)
    nw = node(m, unreal.MaterialExpressionVertexNormalWS, -1400, 80)
    tm = node(m, unreal.MaterialExpressionTime, -1400, 160)
    def sp(name, v, y): return node(m, unreal.MaterialExpressionScalarParameter, -1400, y, parameter_name=name, default_value=v)
    win = sp("Windows", 1.0, 240); boards = sp("Boards", 0.12, 320); floor_y = sp("FloorY", 23.0, 400); emk = sp("EmissiveScale", 1.0, 480)
    tile = sp("TileMetres", 9.0, 560); nstr = sp("NormalFlat", 0.35, 640)
    tint = node(m, unreal.MaterialExpressionVectorParameter, -1400, 720, parameter_name="Tint", default_value=unreal.LinearColor(.95, .88, .95, 1))
    td = node(m, unreal.MaterialExpressionTextureObjectParameter, -1400, 820, parameter_name="ConcDiff", texture=tex("concrete_layers_02_diff"), sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    tn = node(m, unreal.MaterialExpressionTextureObjectParameter, -1400, 920, parameter_name="ConcNorm", texture=tex("concrete_layers_02_nor"), sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
    cc = custom(m, TRI_COL, F3, ["Tex", "WP", "Nw", "S"], -1000, 800)
    link(td, cc, "Tex"); link(wp, cc, "WP"); link(nw, cc, "Nw"); link(tile, cc, "S")
    outs = []
    for mode in range(4):
        c = custom(m, FACADE, F3, ["WP", "Nw", "T", "Conc", "Tint", "Win", "Boards", "FloorY", "EmK", "Mode"], -600, -300 + mode * 220)
        link(wp, c, "WP"); link(nw, c, "Nw"); link(tm, c, "T"); link(cc, c, "Conc"); link(win, c, "Win"); link(boards, c, "Boards")
        link(floor_y, c, "FloorY"); link(emk, c, "EmK"); link(node(m, unreal.MaterialExpressionConstant, -800, -300 + mode * 220, r=float(mode)), c, "Mode")
        if not MEL.connect_material_expressions(tint, "", c, "Tint"): warn("tint")
        outs.append(c)
    # normal: scanned concrete relief, flattened on glass
    flat = node(m, unreal.MaterialExpressionMax, -350, 700)
    link(outs[3], flat, "A"); link(nstr, flat, "B")
    cn = custom(m, TRI_NOR, F3, ["Tex", "WP", "Nw", "S", "Flat"], -150, 650)
    link(tn, cn, "Tex"); link(wp, cn, "WP"); link(nw, cn, "Nw"); link(tile, cn, "S"); link(flat, cn, "Flat")
    mask = node(m, unreal.MaterialExpressionComponentMask, -200, 400, r=True, g=False, b=False, a=False)
    link(outs[2], mask, "")
    MEL.connect_material_property(outs[0], "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(outs[1], "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.connect_material_property(mask, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.connect_material_property(cn, "", unreal.MaterialProperty.MP_NORMAL)
    MEL.recompile_material(m); EAL.save_loaded_asset(m)
    return m

def build_road():
    m = mat_asset("M_CityRoad")
    m.set_editor_property("two_sided", True)
    wp = node(m, unreal.MaterialExpressionWorldPosition, -1000, 0); nw = node(m, unreal.MaterialExpressionVertexNormalWS, -1000, 80)
    outs = []
    for mode in range(2):
        c = custom(m, ROAD, F3, ["WP", "Nw", "Mode"], -500, mode * 220)
        link(wp, c, "WP"); link(nw, c, "Nw"); link(node(m, unreal.MaterialExpressionConstant, -700, mode * 220, r=float(mode)), c, "Mode")
        outs.append(c)
    mask = node(m, unreal.MaterialExpressionComponentMask, -200, 220, r=True, g=False, b=False, a=False); link(outs[1], mask, "")
    MEL.connect_material_property(outs[0], "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(mask, "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(m); EAL.save_loaded_asset(m)
    return m

def run():
    fac = build_facade(); road = build_road()
    mi_win = mi_asset("MI_City_Windows", fac)
    MEL.set_material_instance_scalar_parameter_value(mi_win, "Windows", 1.0)
    EAL.save_loaded_asset(mi_win)
    mi_conc = mi_asset("MI_City_Concrete", fac)
    MEL.set_material_instance_scalar_parameter_value(mi_conc, "Windows", 0.0)
    MEL.set_material_instance_vector_parameter_value(mi_conc, "Tint", unreal.LinearColor(.92, .86, .92, 1))
    EAL.save_loaded_asset(mi_conc)
    mi_road = mi_asset("MI_City_Road", road); EAL.save_loaded_asset(mi_road)
    # swap the palette instances on the map meshes (only the city's Interchange meshes under /Game/Realms/Map)
    swap = {"MI_s3brutalistlitwindows": mi_win, "MI_s2boardformedconcrete001": mi_conc, "MI_s2surfaceroad": mi_road}
    n = 0; seen = set()
    for a in EAS.get_all_level_actors():
        if not isinstance(a, unreal.StaticMeshActor): continue
        sm = a.static_mesh_component.static_mesh
        if not sm or sm.get_path_name() in seen: continue
        seen.add(sm.get_path_name())
        changed = False
        for i, slot in enumerate(sm.static_materials):
            cur = slot.material_interface.get_name() if slot.material_interface else ""
            if cur in swap: sm.set_material(i, swap[cur]); changed = True; n += 1
        if changed: EAL.save_loaded_asset(sm)
    # the beacon apron cube uses the concrete instance directly
    for a in EAS.get_all_level_actors():
        if a.get_actor_label() == "BeaconApron": a.static_mesh_component.set_material(0, mi_conc)
    note("swapped slots", n)
    note("save", unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level())

try:
    run()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
