# STRATA garage -> UE 5.8 : MPC, bike livery material, studio cove + hologram material, L_Garage level
import unreal, json, os, math, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_garage_log.json")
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
LEVEL = "/Game/Garage/L_Garage"

def new_asset(path, name, cls, fac):
    full = f"{path}/{name}"
    if EAL.does_asset_exist(full):
        a = unreal.load_asset(full)
        if isinstance(a, unreal.Material):   # keep the asset (references stay valid), rebuild its graph
            MEL.delete_all_material_expressions(a); return a
        if isinstance(a, (unreal.MaterialInstanceConstant, unreal.MaterialParameterCollection)): return a
        EAL.delete_asset(full)
    return AT.create_asset(name, path, cls, fac)
def link(a, ao, b, bi):
    if not MEL.connect_material_expressions(a, ao, b, bi): warn("link fail", bi)
def custom(m, x, y, code, otype, ins):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionCustom, x, y)
    e.set_editor_property("code", code); e.set_editor_property("output_type", otype)
    arr = []
    for nm in ins:
        ci = unreal.CustomInput(); ci.set_editor_property("input_name", nm); arr.append(ci)
    e.set_editor_property("inputs", arr); return e
def sparam(m, name, v, x, y):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionScalarParameter, x, y)
    e.set_editor_property("parameter_name", name); e.set_editor_property("default_value", v); return e
def const(m, v, x, y):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionConstant, x, y); e.set_editor_property("r", v); return e
def mpcp(m, mpc, name, x, y):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionCollectionParameter, x, y)
    e.set_editor_property("collection", mpc); e.set_editor_property("parameter_name", name); return e
def mask(m, src, ch, x, y):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionComponentMask, x, y)
    for c in "rgba": e.set_editor_property(c, c == ch)
    link(src, "", e, ""); return e
def sampler_for(tex):
    cs = tex.get_editor_property("compression_settings")
    if cs == unreal.TextureCompressionSettings.TC_NORMALMAP: return unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL
    if cs == unreal.TextureCompressionSettings.TC_MASKS: return unreal.MaterialSamplerType.SAMPLERTYPE_MASKS
    if cs == unreal.TextureCompressionSettings.TC_GRAYSCALE: return unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_GRAYSCALE if not tex.get_editor_property("srgb") else unreal.MaterialSamplerType.SAMPLERTYPE_GRAYSCALE
    return unreal.MaterialSamplerType.SAMPLERTYPE_COLOR if tex.get_editor_property("srgb") else unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR
def spawn(cls, loc=unreal.Vector(0, 0, 0), rot=unreal.Rotator(0, 0, 0), label=None, folder="Garage"):
    a = EAS.spawn_actor_from_class(cls, loc, rot)
    if label: a.set_actor_label(label)
    a.tags = list(a.tags) + [TAG]; a.set_folder_path(folder)
    return a

# ------------------------------------------------------------------ HLSL
BIKE_HLSL = r"""
struct SF {
  float h3(float3 p) { return frac(sin(dot(p, float3(127.1, 311.7, 74.7))) * 43758.5453); }
  float n3(float3 p) {
    float3 i = floor(p), f = frac(p); f = f * f * (3.0 - 2.0 * f);
    return lerp(lerp(lerp(h3(i), h3(i + float3(1,0,0)), f.x), lerp(h3(i + float3(0,1,0)), h3(i + float3(1,1,0)), f.x), f.y),
                lerp(lerp(h3(i + float3(0,0,1)), h3(i + float3(1,0,1)), f.x), lerp(h3(i + float3(0,1,1)), h3(i + float3(1,1,1)), f.x), f.y), f.z);
  }
  float3 hsv(float3 c) {
    float4 K = float4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
    float4 p = lerp(float4(c.bg, K.wz), float4(c.gb, K.xy), step(c.b, c.g));
    float4 q = lerp(float4(p.xyw, c.r), float4(c.r, p.yzx), step(p.x, c.r));
    float d = q.x - min(q.w, q.y);
    return float3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
  }
  float near(float h, float c, float w) { float d = abs(frac(h - c + 0.5) - 0.5); return 1.0 - smoothstep(w * 0.55, w, d); }
};
SF f;
float3 lin = Texture2DSample(Base, BaseSampler, UV).rgb;
float3 d = WP - RootPos.xyz;
float3 p = float3(dot(d, RootX.xyz), dot(d, RootY.xyz), dot(d, RootZ.xyz)) * 0.01;
float3 nb = normalize(float3(dot(VN, RootX.xyz), dot(VN, RootY.xyz), dot(VN, RootZ.xyz)));
float4 Z = float4(0, 0, 0, 0);
if (Kind > 0.5 && Kind < 1.5) Z = float4(0, 0, 0, 1);
else if (Kind < 0.5) { float side = smoothstep(0.42, 0.62, abs(nb.x)); float r = smoothstep(-0.008, 0.008, p.x); Z = float4(side * (1.0 - r), side * r, 1.0 - side, 0.0); }
float3 s = f.hsv(pow(max(lin, 0.0), 1.0 / 2.2));
// weathering: Rust 0 = removed, 0.35 = factory, 1 = heavy
float found = f.near(s.x, 0.055, 0.075) * smoothstep(0.28, 0.45, s.y) * (1.0 - smoothstep(0.5, 0.68, s.z)) * smoothstep(0.06, 0.14, s.z);
float removeAmt = 1.0 - smoothstep(0.0, 0.35, Rust);
float3 clean = (Kind > 1.5) ? float3(0.045, 0.047, 0.052) * (0.7 + 0.6 * s.z) : float3(0.153, 0.287, 0.279) * (0.8 + 0.5 * s.z);
lin = lerp(lin, clean, found * removeAmt);
float addAmt = smoothstep(0.35, 1.0, Rust);
float3 q = p * 8.0;
float fb = f.n3(q) * 0.5 + f.n3(q * 2.7 + 7.1) * 0.3 + f.n3(q * 8.3 - 3.3) * 0.2;
float pits = f.n3(q * 26.0);
float th = lerp(1.02, 0.5, addAmt);
float added = smoothstep(th, th + 0.04, fb + (pits - 0.5) * 0.22) * step(0.001, addAmt);
float halo = smoothstep(th - 0.09, th, fb + (pits - 0.5) * 0.22) * (1.0 - added) * step(0.001, addAmt);
float tone = f.n3(q * 13.0);
float3 rustCol = lerp(float3(0.045, 0.016, 0.007), float3(0.24, 0.07, 0.022), tone * tone) * (0.65 + 0.7 * pits);
lin = lerp(lin, lin * float3(0.55, 0.42, 0.33), halo * 0.7);
lin = lerp(lin, rustCol, added);
float rustW = max(found * (1.0 - removeAmt), added);
s = f.hsv(pow(max(lin, 0.0), 1.0 / 2.2));
float lum = dot(lin, float3(0.2126, 0.7152, 0.0722));
float teal = f.near(s.x, 0.496, 0.13) * smoothstep(0.03, 0.13, s.y);
float3 outc = lin;
float4 ZC[4] = { Zone0, Zone1, Zone2, Zone3 };
[unroll] for (int i = 0; i < 4; i++) {
  if (ZC[i].a > 0.5) { float3 t = min(ZC[i].rgb * lerp(1.0, lum / 0.197, 0.65), 1.1); outc = lerp(outc, t, teal * Z[i] * (1.0 - rustW)); }
}
float trim = f.near(s.x, 0.064, 0.07) * smoothstep(0.5, 0.75, s.y) * smoothstep(0.3, 0.55, s.z) * (1.0 - rustW);
if (Trim.a > 0.5) outc = lerp(outc, min(Trim.rgb * lerp(1.0, lum / 0.16, 0.65), 1.1), trim);
// ---- paint + decal layers (UV-space render targets, see StrataPaint.cpp) and the live stroke
float pa = 0.0, ring = 0.0, frame = 0.0;
float3 pp = p * 100.0;   // bike space, cm
if (Kind < 0.5) {
  float3 pcol = Texture2DSample(PCt, PCtSampler, UV).rgb;
  float pal = Texture2DSample(PAt, PAtSampler, UV).r;
  if (StrokeOn.x > 0.5) {
    float st = Texture2DSample(STt, STtSampler, UV).r * StrokeOn.y;
    if (StrokeCol.a > 0.5) { pcol *= 1.0 - st; pal *= 1.0 - st; }
    else { pcol = StrokeCol.rgb * st + pcol * (1.0 - st); pal = st + pal * (1.0 - st); }
  }
  float3 dcol = Texture2DSample(DCt, DCtSampler, UV).rgb;
  float dal = Texture2DSample(DAt, DAtSampler, UV).r;
  pa = saturate(dal + pal * (1.0 - dal));
  outc = outc * (1.0 - pa) + (dcol + pcol * (1.0 - dal));
  // brush ring under the cursor
  if (BrushPos.w > 0.0) {
    float w = max(0.22, BrushPos.w * 0.07);
    ring = 1.0 - smoothstep(w * 0.5, w, abs(length(pp - BrushPos.xyz) - BrushPos.w));
  }
  // frame of the selected decal
  if (SelC.w > 0.5) {
    float3 d2 = pp - SelC.xyz;
    float du = dot(d2, SelU.xyz), dv = dot(d2, SelV.xyz);
    if (abs(dot(d2, SelN.xyz)) < SelN.w) {
      float w = 0.45 * length(SelU.xyz);
      float e = max(abs(du), abs(dv));
      float dash = step(0.35, frac((abs(du) > abs(dv) ? dv : du) * 4.0 + 0.25));
      frame = (1.0 - smoothstep(w * 0.5, w, abs(e - 1.0))) * lerp(0.35, 1.0, dash);
    }
  }
}
float mark = max(ring, frame);
outc = lerp(outc, Hi.rgb, mark * 0.85);
float zw[5] = { Z.x, Z.y, Z.z, Z.w, trim };
int si = (int)round(Sel), hi = (int)round(Hover);
float wSel = (si >= 0 && si < 5) ? zw[si] : 0.0;
float wHov = (hi >= 0 && hi < 5) ? zw[hi] : 0.0;
outc = lerp(outc, Hi.rgb, clamp(wSel * Pulse * 0.16 + wHov * 0.12, 0.0, 0.3));
if (Mode < 0.5) return outc;
if (Mode < 1.5) {
  float4 mr = Texture2DSample(MR, MRSampler, UV);
  float zs = Z.x + Z.y + Z.z + Z.w;
  float rm = dot(Z, float4(Fin0.x, Fin1.x, Fin2.x, Fin3.x)) + (1.0 - zs);
  float rough = lerp(clamp(lerp(mr.g * rm, 0.95, rustW), 0.04, 1.0), 0.48, pa);
  float metal = lerp(lerp(saturate(mr.b + dot(Z, float4(Fin0.y, Fin1.y, Fin2.y, Fin3.y))), 0.05, rustW), 0.15, pa);
  return float3(rough, metal, 0.0);
}
float fres = 1.0 - abs(dot(normalize(VN), normalize(CV)));
float rim = pow(fres, 2.2) * 1.6 + 0.05;
return Hi.rgb * (rim * (wSel * Pulse * 0.5 + wHov * 0.3) + mark * 1.5) * EmK;
"""

COVE_HLSL = r"""
struct SF {
  float h21(float2 p) { return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
  float vn(float2 p) { float2 i = floor(p), f = frac(p); f = f * f * (3.0 - 2.0 * f);
    return lerp(lerp(h21(i), h21(i + float2(1, 0)), f.x), lerp(h21(i + float2(0, 1)), h21(i + float2(1, 1)), f.x), f.y); }
};
SF s;
float3 L = float3(WP.x, WP.z, WP.y) * 0.01;            // metres, y up (same space as the web cove)
float r = length(L.xz), y = L.y, ang = atan2(L.z, L.x);
float pool = 1.0 - 0.16 * smoothstep(2.0, 12.0, r) - 0.10 * smoothstep(2.0, 12.0, y);
float3 col = lerp(float3(0.56, 0.56, 0.545), float3(0.80, 0.80, 0.785), pool);
// turntable ring with tick marks around the bike (web stage.js), fades as the floor turns holographic
{
  float fl0 = 1.0 - smoothstep(0.0, 0.05, y);
  float outer = 1.0 - smoothstep(0.0, 0.018, abs(r - 2.35));
  float inner = 1.0 - smoothstep(0.0, 0.014, abs(r - 2.12));
  float seg = 6.2831853 / 96.0;
  float minor = (1.0 - smoothstep(0.0, 0.006 / max(r, 0.1), abs(frac(ang / seg + 0.5) - 0.5) * seg)) * step(abs(r - 2.29), 0.06);
  float seg8 = 6.2831853 / 8.0;
  float major = (1.0 - smoothstep(0.0, 0.01 / max(r, 0.1), abs(frac(ang / seg8 + 0.5) - 0.5) * seg8)) * step(abs(r - 2.24), 0.11);
  float ringW = saturate(outer + inner * 0.8 + minor * 0.8 + major) * fl0 * (1.0 - Gloss);
  col = lerp(col, col * 0.62, ringW * 0.8);
}
float n = s.vn(float2(ang * 6.0, y * 1.3) + T * 0.2) * 0.6 + s.vn(float2(ang * 23.0, y * 5.0)) * 0.4;
float band = abs(y - 1.5) + 1.3 - Open * 21.0 + (n - 0.5) * 2.2;
float keep = 1.0;
if (y > 0.06 && band < 0.0) keep = 0.0;
float wallEdge = (y > 0.06) ? (1.0 - smoothstep(0.0, 0.5, band)) * step(0.02, Open) : 0.0;
float fn = s.vn(L.xz * 1.7) * 0.6 + s.vn(L.xz * 6.0) * 0.4;
float fcut = r - Cut + (fn - 0.5) * 1.4;
if (y <= 0.06 && fcut > 0.0) keep = 0.0;
float floorEdge = (y <= 0.06) ? (1.0 - smoothstep(0.0, 0.35, -fcut)) * step(Cut, 60.0) : 0.0;
float fl = 1.0 - smoothstep(0.0, 0.2, y);
col = lerp(col, col * float3(0.30, 0.33, 0.40), Gloss * fl);
float2 g = abs(frac(L.xz / 0.75) - 0.5);
float gridLine = 1.0 - smoothstep(0.0, 0.035, min(g.x, g.y));
float reach = smoothstep(Grid * 26.0, Grid * 26.0 - 3.0, r);
float3 neon = lerp(float3(0.07, 0.85, 1.0), float3(1.0, 0.18, 0.45), smoothstep(-1.0, 1.0, sin(ang * 3.0 + r * 0.25)));
float3 em = neon * gridLine * reach * Grid * fl * 1.4 + neon * (1.0 - smoothstep(0.0, 1.0, abs(r - Grid * 26.0))) * Grid * fl * 0.8;
float holo = clamp(Open * 6.0, 0.0, 1.0) * (1.0 - fl);
col = lerp(col, col * (0.85 + 0.15 * sin(y * 70.0 + T * 12.0)), holo);
em += neon * (wallEdge + floorEdge) * 2.2;
em += col * WallFill * (1.0 - fl) * (1.0 - 0.7 * holo);   // the walls of a real cove are lit; keep them white
if (Mode < 0.5) return col;
if (Mode < 1.5) return em * EmK;
return float3(keep, lerp(0.8, 0.06, Gloss * fl), 0.0);
"""

F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
def build_mpc():
    mpc = new_asset("/Game/Garage", "MPC_Strata", unreal.MaterialParameterCollection, unreal.MaterialParameterCollectionFactoryNew())
    scal = [("Rust", 0.35), ("Sel", -1.0), ("Hover", -1.0), ("Pulse", 1.0), ("CoveGloss", 0.0), ("CoveGrid", 0.0), ("CoveOpen", 0.0), ("CoveCut", 99.0)]
    vec = [("Zone0", (0, 0, 0, 0)), ("Zone1", (0, 0, 0, 0)), ("Zone2", (0, 0, 0, 0)), ("Zone3", (0, 0, 0, 0)), ("Trim", (0, 0, 0, 0)),
           ("Fin0", (1, 0, 0, 0)), ("Fin1", (1, 0, 0, 0)), ("Fin2", (1, 0, 0, 0)), ("Fin3", (1, 0, 0, 0)),
           ("RootPos", (0, 0, 0, 0)), ("RootX", (1, 0, 0, 0)), ("RootY", (0, 1, 0, 0)), ("RootZ", (0, 0, 1, 0)), ("Hi", (0.0097, 0.77, 0.91, 1)),
           # paint system: live stroke preview, brush ring, selected decal frame (bike space, cm)
           ("StrokeCol", (0, 0, 0, 0)), ("StrokeOn", (0, 1, 0, 0)), ("BrushPos", (0, 0, 0, 0)),
           ("SelC", (0, 0, 0, 0)), ("SelU", (0, 0, 0, 0)), ("SelV", (0, 0, 0, 0)), ("SelN", (0, 0, 0, 0))]
    # keep existing parameters (their ids are what materials reference), add the missing ones
    old_s = {str(p.get_editor_property("parameter_name")): p for p in mpc.get_editor_property("scalar_parameters")}
    old_v = {str(p.get_editor_property("parameter_name")): p for p in mpc.get_editor_property("vector_parameters")}
    sp, vp = [], []
    for n_, v in scal:
        p = old_s.get(n_) or unreal.CollectionScalarParameter()
        p.set_editor_property("parameter_name", n_); p.set_editor_property("default_value", v); sp.append(p)
    for n_, v in vec:
        p = old_v.get(n_) or unreal.CollectionVectorParameter()
        p.set_editor_property("parameter_name", n_); p.set_editor_property("default_value", unreal.LinearColor(*v)); vp.append(p)
    mpc.set_editor_property("scalar_parameters", sp); mpc.set_editor_property("vector_parameters", vp)
    EAL.save_loaded_asset(mpc)
    note("MPC", len(sp), len(vp))
    return mpc

def run():
    mpc = build_mpc()

    # -------------------------------------------------------------- level + imports
    if not EAL.does_asset_exist(LEVEL): note("new_level", LES.new_level(LEVEL))
    else: note("load_level", LES.load_level(LEVEL))
    n = 0
    for a in EAS.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]: EAS.destroy_actor(a); n += 1
    note("cleared", n)
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    def import_scene(path, dest):
        before = set(x.get_path_name() for x in EAS.get_all_level_actors())
        ip = unreal.ImportAssetParameters(); ip.is_automated = True
        mgr.import_scene(dest, unreal.InterchangeManager.create_source_data(path), ip)
        new = [x for x in EAS.get_all_level_actors() if x.get_path_name() not in before]
        for x in new: x.tags = list(x.tags) + [TAG]
        return new
    cove_new = import_scene(os.path.join(SRC, "garage_cove.glb"), "/Game/Garage/Cove")
    bike_new = import_scene(os.path.join(SRC, "v01_ue.glb"), "/Game/Vehicle/V01")
    note("cove actors", len(cove_new), "bike actors", len(bike_new))
    for x in cove_new: x.set_folder_path("Garage/Studio")
    bike = None
    for x in bike_new:
        x.set_folder_path("Garage/Bike")
        if x.root_component: x.root_component.set_mobility(unreal.ComponentMobility.MOVABLE)
        lab = x.get_actor_label()
        if x.get_attach_parent_actor() is None: bike = x
        if lab == "FrontWheelPivot": x.tags = list(x.tags) + ["STRATA_WHEEL_F"]
        if lab == "RearWheelPivot": x.tags = list(x.tags) + ["STRATA_WHEEL_R"]
    bike.set_actor_label("BIKE_V01"); bike.tags = list(bike.tags) + ["STRATA_BIKE"]
    bike.set_actor_location_and_rotation(unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0), False, True)

    build_livery(mpc)

    # -------------------------------------------------------------- cove material
    build_cove(mpc, cove_new)
    build_lights_and_settings()

def build_livery(mpc):
    texs = {}
    for p in EAL.list_assets("/Game/Vehicle/V01", recursive=True):
        a = unreal.load_asset(p)
        if isinstance(a, unreal.Texture2D): texs[a.get_name().lower()] = a
    note("bike textures", sorted(texs.keys()))
    def tex(mat, kind):
        for k, t in texs.items():
            if mat in k and ((kind == "base" and "base" in k) or (kind == "nor" and "normal" in k) or (kind == "mr" and ("metal" in k or "rough" in k))): return t
        return None
    M = new_asset("/Game/Garage/Materials", "M_BikeLivery", unreal.Material, unreal.MaterialFactoryNew())
    M.set_editor_property("two_sided", True)
    t0b, t0m, t0n = tex("carena", "base"), tex("carena", "mr"), tex("carena", "nor")
    eb = MEL.create_material_expression(M, unreal.MaterialExpressionTextureObjectParameter, -1400, -400)
    eb.set_editor_property("parameter_name", "BaseTex"); eb.set_editor_property("texture", t0b); eb.set_editor_property("sampler_type", sampler_for(t0b))
    em_ = MEL.create_material_expression(M, unreal.MaterialExpressionTextureObjectParameter, -1400, -250)
    em_.set_editor_property("parameter_name", "MRTex"); em_.set_editor_property("texture", t0m); em_.set_editor_property("sampler_type", sampler_for(t0m))
    en = MEL.create_material_expression(M, unreal.MaterialExpressionTextureSampleParameter2D, -500, 500)
    en.set_editor_property("parameter_name", "NormalTex"); en.set_editor_property("texture", t0n); en.set_editor_property("sampler_type", sampler_for(t0n))
    uv = MEL.create_material_expression(M, unreal.MaterialExpressionTextureCoordinate, -1400, -100)
    wp = MEL.create_material_expression(M, unreal.MaterialExpressionWorldPosition, -1400, 0)
    vn = MEL.create_material_expression(M, unreal.MaterialExpressionVertexNormalWS, -1400, 80)
    cv = MEL.create_material_expression(M, unreal.MaterialExpressionCameraVectorWS, -1400, 160)
    kind = sparam(M, "Kind", 0.0, -1400, 240)
    emk = sparam(M, "EmissiveBoost", 5.0, -1400, 320)
    names = ["Zone0", "Zone1", "Zone2", "Zone3", "Trim", "Fin0", "Fin1", "Fin2", "Fin3", "RootPos", "RootX", "RootY", "RootZ", "Hi", "Rust", "Sel", "Hover", "Pulse",
             "StrokeCol", "StrokeOn", "BrushPos", "SelC", "SelU", "SelV", "SelN"]
    cp = {nm: mpcp(M, mpc, nm, -1100, -600 + i * 60) for i, nm in enumerate(names)}
    rts = {}
    for i, (inp, rtn) in enumerate((("PCt", "RT_PaintC"), ("PAt", "RT_PaintA"), ("DCt", "RT_DecalC"), ("DAt", "RT_DecalA"), ("STt", "RT_Stroke"))):
        rt = unreal.load_asset("/Game/Garage/Paint/" + rtn)
        if not rt: warn("paint RT missing (run ue_paint.py first)", rtn); continue
        e = MEL.create_material_expression(M, unreal.MaterialExpressionTextureObject, -1400, 400 + i * 80)
        e.set_editor_property("texture", rt); e.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
        rts[inp] = e
    ins = ["Base", "MR", "UV", "WP", "VN", "CV"] + names + ["Kind", "Mode", "EmK"] + list(rts.keys())
    nodes = []
    for mode in range(3):
        c = custom(M, -600, -400 + mode * 300, BIKE_HLSL, F3, ins)
        link(eb, "", c, "Base"); link(em_, "", c, "MR"); link(uv, "", c, "UV"); link(wp, "", c, "WP"); link(vn, "", c, "VN"); link(cv, "", c, "CV")
        for nm in names: link(cp[nm], "", c, nm)
        link(kind, "", c, "Kind"); link(const(M, float(mode), -800, -400 + mode * 300), "", c, "Mode"); link(emk, "", c, "EmK")
        for k_, e_ in rts.items(): link(e_, "", c, k_)
        nodes.append(c)
    MEL.connect_material_property(nodes[0], "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(mask(M, nodes[1], "r", -300, -100), "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.connect_material_property(mask(M, nodes[1], "g", -300, 0), "", unreal.MaterialProperty.MP_METALLIC)
    MEL.connect_material_property(nodes[2], "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.connect_material_property(en, "RGB", unreal.MaterialProperty.MP_NORMAL)
    MEL.recompile_material(M); EAL.save_loaded_asset(M)
    MI = {}
    for name, mat, k in (("MI_BikeShell", "carena", 0.0), ("MI_BikeWheel", "carena", 1.0), ("MI_BikeMech", "motore", 2.0)):
        mi = new_asset("/Game/Garage/Materials", name, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
        MEL.set_material_instance_parent(mi, M)
        for pname, kd in (("BaseTex", "base"), ("MRTex", "mr"), ("NormalTex", "nor")):
            t = tex(mat, kd)
            if t: MEL.set_material_instance_texture_parameter_value(mi, pname, t)
            else: warn("missing tex", mat, kd)
        MEL.set_material_instance_scalar_parameter_value(mi, "Kind", k)
        EAL.save_loaded_asset(mi); MI[name] = mi
    # assign on the static mesh assets, so the race bike wears the same livery
    done = []
    for p in EAL.list_assets("/Game/Vehicle/V01", recursive=True):
        sm = unreal.load_asset(p)
        if not isinstance(sm, unreal.StaticMesh): continue
        mats = sm.get_editor_property("static_materials")
        for i, sl in enumerate(mats):
            cur = sl.get_editor_property("material_interface")
            cn = (cur.get_name() if cur else "") + " " + str(sl.get_editor_property("material_slot_name"))
            if "carena" in cn.lower() or "bikeshell" in cn.lower() or "bikewheel" in cn.lower():
                target = MI["MI_BikeWheel"] if sm.get_name().startswith("005-0-5") else MI["MI_BikeShell"]
            else:
                target = MI["MI_BikeMech"]
            sm.set_material(i, target)
        bs = sm.get_editor_property("body_setup")
        if bs: bs.set_editor_property("collision_trace_flag", unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
        EAL.save_loaded_asset(sm); done.append(sm.get_name())
    note("bike meshes re-materialed", len(done))

def build_cove(mpc, cove_new):
    C = new_asset("/Game/Garage/Materials", "M_StudioCove", unreal.Material, unreal.MaterialFactoryNew())
    C.set_editor_property("two_sided", True)
    C.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
    wp2 = MEL.create_material_expression(C, unreal.MaterialExpressionWorldPosition, -900, 0)
    tm = MEL.create_material_expression(C, unreal.MaterialExpressionTime, -900, 80)
    ce = {nm: mpcp(C, mpc, "Cove" + nm, -900, 160 + i * 60) for i, nm in enumerate(["Gloss", "Grid", "Open", "Cut"])}
    cemk = sparam(C, "EmissiveBoost", 40.0, -900, 420)
    cfill = sparam(C, "WallFill", 0.75, -900, 480)
    cn_ = []
    for mode in range(3):
        c = custom(C, -500, -300 + mode * 260, COVE_HLSL, F3, ["WP", "T", "Gloss", "Grid", "Open", "Cut", "Mode", "EmK", "WallFill"])
        link(wp2, "", c, "WP"); link(tm, "", c, "T")
        for nm in ["Gloss", "Grid", "Open", "Cut"]: link(ce[nm], "", c, nm)
        link(const(C, float(mode), -700, -300 + mode * 260), "", c, "Mode"); link(cemk, "", c, "EmK"); link(cfill, "", c, "WallFill")
        cn_.append(c)
    MEL.connect_material_property(cn_[0], "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(cn_[1], "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.connect_material_property(mask(C, cn_[2], "r", -200, 300), "", unreal.MaterialProperty.MP_OPACITY_MASK)
    MEL.connect_material_property(mask(C, cn_[2], "g", -200, 400), "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(C); EAL.save_loaded_asset(C)
    for x in cove_new:
        if isinstance(x, unreal.StaticMeshActor):
            x.static_mesh_component.set_material(0, C); x.set_actor_label("StudioCove")
    note("cove material ok")

def build_lights_and_settings():

    # -------------------------------------------------------------- lights (soft studio key + softbox + fill)
    kd = unreal.Vector(-4.2, -2.2, -5.6)   # web key light direction (from +x, side, above)
    kd = kd / kd.length()
    key = spawn(unreal.DirectionalLight, unreal.Vector(0, 0, 800), unreal.Rotator(roll=0, pitch=math.degrees(math.asin(kd.z)), yaw=math.degrees(math.atan2(kd.y, kd.x))), "StudioKey", "Garage/Lights")
    kc = key.get_component_by_class(unreal.DirectionalLightComponent)
    kc.set_editor_property("intensity", 45.0); kc.set_editor_property("light_source_angle", 9.0)
    kc.set_mobility(unreal.ComponentMobility.MOVABLE)
    box = spawn(unreal.RectLight, unreal.Vector(0, 0, 620), unreal.Rotator(roll=0, pitch=-90, yaw=0), "StudioSoftbox", "Garage/Lights")
    bc = box.get_component_by_class(unreal.RectLightComponent)
    bc.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS); bc.set_editor_property("intensity", 2600.0)
    bc.set_editor_property("source_width", 520); bc.set_editor_property("source_height", 380); bc.set_editor_property("attenuation_radius", 2500)
    bc.set_editor_property("barn_door_angle", 60); bc.set_editor_property("barn_door_length", 40)
    rim = spawn(unreal.RectLight, unreal.Vector(-520, 380, 260), unreal.Rotator(roll=0, pitch=-18, yaw=-36), "StudioRim", "Garage/Lights")
    rc = rim.get_component_by_class(unreal.RectLightComponent)
    rc.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS); rc.set_editor_property("intensity", 900.0)
    rc.set_editor_property("source_width", 120); rc.set_editor_property("source_height", 300); rc.set_light_color(unreal.LinearColor(0.85, 0.93, 1.0, 1), True)
    # web studio: hemisphere 1.15 (white / warm grey) + front fill 0.55 -> soft ambient + a big fill from the camera side
    fill = spawn(unreal.RectLight, unreal.Vector(-620, -560, 260), unreal.Rotator(roll=0, pitch=-14, yaw=41.8), "StudioFill", "Garage/Lights")
    fc_ = fill.get_component_by_class(unreal.RectLightComponent)
    fc_.set_editor_property("intensity_units", unreal.LightUnits.CANDELAS); fc_.set_editor_property("intensity", 1400.0)
    fc_.set_editor_property("source_width", 420); fc_.set_editor_property("source_height", 300); fc_.set_editor_property("cast_shadows", False)
    sky = spawn(unreal.SkyLight, unreal.Vector(0, 0, 400), label="StudioAmbient", folder="Garage/Lights")
    skc = sky.get_component_by_class(unreal.SkyLightComponent)
    skc.set_mobility(unreal.ComponentMobility.MOVABLE)
    skc.set_editor_property("real_time_capture", False); skc.set_editor_property("intensity", 1.6)   # captured scene: the white cove itself
    skc.set_editor_property("lower_hemisphere_is_black", False)
    skc.set_editor_property("source_type", unreal.SkyLightSourceType.SLS_CAPTURED_SCENE)
    skc.recapture_sky()
    ppv = spawn(unreal.PostProcessVolume, unreal.Vector(0, 0, 200), label="StudioPost", folder="Garage")
    ppv.set_editor_property("unbound", True)
    s = ppv.get_editor_property("settings")
    def ov(prop, val):
        try: s.set_editor_property("override_" + prop, True); s.set_editor_property(prop, val)
        except Exception as e: warn("pp", prop, e)
    ov("auto_exposure_method", unreal.AutoExposureMethod.AEM_MANUAL)
    ov("auto_exposure_apply_physical_camera_exposure", False)
    ov("auto_exposure_bias", -3.9)
    ov("bloom_intensity", 0.35); ov("vignette_intensity", 0.25)
    ov("dynamic_global_illumination_method", unreal.DynamicGlobalIlluminationMethod.LUMEN)
    ov("reflection_method", unreal.ReflectionMethod.LUMEN)
    ov("lumen_final_gather_quality", 2.0)
    ppv.set_editor_property("settings", s)
    note("lights ok")

    # -------------------------------------------------------------- game mode + start map
    gm = unreal.load_class(None, "/Script/STAR.StrataGarageGameMode")
    if gm:
        world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
        world.get_world_settings().set_editor_property("default_game_mode", gm)
        note("game mode set")
    else:
        warn("StrataGarageGameMode not compiled yet")
    LES.save_current_level()
    ini = os.path.join(unreal.Paths.project_config_dir(), "DefaultEngine.ini")
    txt = open(ini, encoding="utf-8").read()
    import re
    sec = "[/Script/EngineSettings.GameMapsSettings]"
    lines = {"GameDefaultMap": LEVEL + ".L_Garage", "EditorStartupMap": LEVEL + ".L_Garage"}
    if sec not in txt: txt += "\n" + sec + "\n"
    for k, v in lines.items():
        pat = re.compile(r"^" + k + r"=.*$", re.M)
        if pat.search(txt): txt = pat.sub(k + "=" + v, txt)
        else: txt = txt.replace(sec, sec + "\n" + k + "=" + v)
    open(ini, "w", encoding="utf-8").write(txt)
    note("default map set")
    gini = os.path.join(unreal.Paths.project_config_dir(), "DefaultGame.ini")
    g = open(gini, encoding="utf-8").read() if os.path.exists(gini) else ""
    psec = "[/Script/UnrealEd.ProjectPackagingSettings]"
    line = '+DirectoriesToAlwaysStageAsUFS=(Path="Strata")'
    if line not in g:
        if psec not in g: g += "\n" + psec + "\n"
        g = g.replace(psec, psec + "\n" + line)
        open(gini, "w", encoding="utf-8").write(g)
    note("packaging: Content/Strata staged")
    try: LES.editor_set_game_view(True)
    except Exception: pass

try:
    if globals().get("ONLY_LIVERY"):
        _m = build_mpc(); build_livery(_m); build_cove(_m, [])
    else:
        run()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1)
