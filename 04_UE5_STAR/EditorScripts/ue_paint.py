# STRATA garage -> UE 5.8 : paint + decal system assets (port of the web paint.js)
#   baked maps (bike-space position / normal per texel of the shell UV atlas), decal atlas,
#   render targets, the four render-target pass materials, then the livery material again.
import unreal, json, os, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export"
DST = "/Game/Garage/Paint"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_paint_log.json")
out = {"steps": [], "warn": []}
def note(*a):
    s = " ".join(str(x) for x in a); out["steps"].append(s); unreal.log("[STRATA] " + s)
def warn(*a):
    s = " ".join(str(x) for x in a); out["warn"].append(s); unreal.log_warning("[STRATA] " + s)
AT = unreal.AssetToolsHelpers.get_asset_tools()
MEL = unreal.MaterialEditingLibrary
EAL = unreal.EditorAssetLibrary
F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
LC = unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR

def import_tex(fname, name, comp, filt):
    t = unreal.AssetImportTask()
    t.filename = os.path.join(SRC, fname); t.destination_path = DST; t.destination_name = name
    t.automated = True; t.replace_existing = True; t.save = False
    AT.import_asset_tasks([t])
    tex = unreal.load_asset(DST + "/" + name)
    if not tex: warn("import failed", fname); return None
    tex.set_editor_property("compression_settings", comp)
    tex.set_editor_property("srgb", False)
    tex.set_editor_property("mip_gen_settings", unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
    tex.set_editor_property("filter", filt)
    tex.set_editor_property("lod_group", unreal.TextureGroup.TEXTUREGROUP_PIXELS2D)
    tex.set_editor_property("never_stream", True)
    EAL.save_loaded_asset(tex)
    note("texture", name, tex.blueprint_get_size_x(), tex.blueprint_get_size_y())
    return tex

def make_rt(name, fmt, size=2048):
    full = DST + "/" + name
    rt = unreal.load_asset(full) if EAL.does_asset_exist(full) else None
    if not rt:
        rt = AT.create_asset(name, DST, unreal.TextureRenderTarget2D, unreal.TextureRenderTargetFactoryNew())
    rt.set_editor_property("size_x", size); rt.set_editor_property("size_y", size)
    rt.set_editor_property("render_target_format", fmt)
    rt.set_editor_property("clear_color", unreal.LinearColor(0, 0, 0, 0))
    rt.set_editor_property("auto_generate_mips", False)
    rt.set_editor_property("address_x", unreal.TextureAddress.TA_CLAMP)
    rt.set_editor_property("address_y", unreal.TextureAddress.TA_CLAMP)
    EAL.save_loaded_asset(rt)
    return rt

def new_mat(name):
    full = DST + "/" + name
    if EAL.does_asset_exist(full):
        m = unreal.load_asset(full); MEL.delete_all_material_expressions(m)
    else:
        m = AT.create_asset(name, DST, unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    m.set_editor_property("blend_mode", unreal.BlendMode.BLEND_OPAQUE)
    return m
def link(a, b, bi):
    if not MEL.connect_material_expressions(a, "", b, bi): warn("link fail", bi)

def pass_material(name, code, tex_params, vec_params, scal_params, fixed_tex):
    """unlit material: Custom(HLSL) -> emissive; texture objects as params, sampled with Texture2DSampleLevel"""
    m = new_mat(name)
    ins = ["UV"] + [t for t, _ in tex_params] + list(fixed_tex.keys()) + [v for v, _ in vec_params] + [s for s, _ in scal_params]
    c = MEL.create_material_expression(m, unreal.MaterialExpressionCustom, -300, 0)
    c.set_editor_property("code", code); c.set_editor_property("output_type", F3)
    arr = []
    for nm in ins:
        ci = unreal.CustomInput(); ci.set_editor_property("input_name", nm); arr.append(ci)
    c.set_editor_property("inputs", arr)
    uv = MEL.create_material_expression(m, unreal.MaterialExpressionTextureCoordinate, -900, -200); link(uv, c, "UV")
    y = -120
    for pn, tex in tex_params:
        e = MEL.create_material_expression(m, unreal.MaterialExpressionTextureObjectParameter, -900, y); y += 90
        e.set_editor_property("parameter_name", pn); e.set_editor_property("texture", tex); e.set_editor_property("sampler_type", LC)
        link(e, c, pn)
    for pn, tex in fixed_tex.items():
        e = MEL.create_material_expression(m, unreal.MaterialExpressionTextureObject, -900, y); y += 90
        e.set_editor_property("texture", tex); e.set_editor_property("sampler_type", LC)
        link(e, c, pn)
    for pn, v in vec_params:
        e = MEL.create_material_expression(m, unreal.MaterialExpressionVectorParameter, -700, y); y += 60
        e.set_editor_property("parameter_name", pn); e.set_editor_property("default_value", unreal.LinearColor(*v))
        if not MEL.connect_material_expressions(e, "RGBA", c, pn): warn("link fail RGBA", pn)
    for pn, v in scal_params:
        e = MEL.create_material_expression(m, unreal.MaterialExpressionScalarParameter, -700, y); y += 60
        e.set_editor_property("parameter_name", pn); e.set_editor_property("default_value", v)
        link(e, c, pn)
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(m); EAL.save_loaded_asset(m)
    note("material", name, len(ins), "inputs")
    return m

S = lambda t, uv: f"Texture2DSampleLevel({t}, {t}Sampler, {uv}, 0)"

# web BRUSH_FRAG (paint.js), positions in cm instead of metres
BRUSH = """
float prev = %s.r;
float4 pm = %s;
if (pm.a < 0.25) return prev.xxx;
float3 vp = pm.xyz;
float3 n0 = normalize(%s.xyz + 1e-6);
float zoneW = 1.0;
if (Zone > -0.5) {
  float side = smoothstep(0.42, 0.62, abs(n0.x));
  float r = smoothstep(-0.8, 0.8, vp.x);
  float3 zw = float3(side * (1.0 - r), side * r, 1.0 - side);
  zoneW = Zone < 0.5 ? zw.x : (Zone < 1.5 ? zw.y : zw.z);
  zoneW = smoothstep(0.35, 0.65, zoneW);
}
if (zoneW <= 0.0) return prev.xxx;
float grain = frac(sin(dot(floor(vp * 14.0), float3(12.9898, 78.233, 37.719))) * 43758.5453);
float3 SA[8] = { A0.xyz, A1.xyz, A2.xyz, A3.xyz, A4.xyz, A5.xyz, A6.xyz, A7.xyz };
float3 SB[8] = { B0.xyz, B1.xyz, B2.xyz, B3.xyz, B4.xyz, B5.xyz, B6.xyz, B7.xyz };
float3 SN[8] = { N0.xyz, N1.xyz, N2.xyz, N3.xyz, N4.xyz, N5.xyz, N6.xyz, N7.xyz };
float cov = 0.0;
for (int i = 0; i < 8; i++) {
  if (i >= (int)(Count + 0.5)) break;
  float3 a = SA[i]; float3 ab = SB[i] - a;
  float t = clamp(dot(vp - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  float d = length(vp - (a + ab * t));
  float tt = d / max(Radius, 0.01);
  float f;
  if (Spray > 0.5) {
    float core = 1.0 - smoothstep(0.25, 0.55, tt);
    float fall = 1.0 - smoothstep(0.2, 1.25, tt);
    f = max(core, step(grain, fall * fall * 1.05) * 0.95 * step(1e-4, fall));
  } else {
    f = 1.0 - smoothstep(0.9, 1.0, tt);
  }
  f *= smoothstep(0.05, 0.35, dot(n0, SN[i]));
  cov = max(cov, f);
}
return max(prev, cov * zoneW).xxx;
""" % (S("PrevTex", "UV"), S("PosMap", "UV"), S("NrmMap", "UV"))

COMMIT = """
float a = %s.r * Opacity;
if (Pass < 0.5) {
  float3 pc = %s.rgb;
  return Erase > 0.5 ? pc * (1.0 - a) : Color.rgb * a + pc * (1.0 - a);
}
float pa = %s.r;
return (Erase > 0.5 ? pa * (1.0 - a) : a + pa * (1.0 - a)).xxx;
""" % (S("StrokeTex", "UV"), S("PrevC", "UV"), S("PrevA", "UV"))

DECAL = """
float4 pm = %s;
float a = 0.0;
if (pm.a > 0.25) {
  float3 d = pm.xyz - C.xyz;
  float du = dot(d, U.xyz), dv = dot(d, V.xyz);
  if (abs(du) <= 1.0 && abs(dv) <= 1.0 && abs(dot(d, Nf.xyz)) <= Depth) {
    float f = smoothstep(0.1, 0.4, dot(normalize(%s.xyz + 1e-6), Nraw.xyz));
    float2 st = float2(du, dv) * 0.5 + 0.5;
    float2 auv = Cell.xy + float2(st.x, 1.0 - st.y) * Cell.zw;
    a = %s.a * f;
  }
}
if (Pass < 0.5) return Color.rgb * a + %s.rgb * (1.0 - a);
return (a + %s.r * (1.0 - a)).xxx;
""" % (S("PosMap", "UV"), S("NrmMap", "UV"), S("Atlas", "auv"), S("PrevC", "UV"), S("PrevA", "UV"))

COPY = "return %s.rgb;" % S("Src", "UV")

def run():
    NEAR = unreal.TextureFilter.TF_NEAREST
    pos = import_tex("V01_PosMap.exr", "T_V01_PosMap", unreal.TextureCompressionSettings.TC_HDR, NEAR)
    nrm = import_tex("V01_NrmMap.exr", "T_V01_NrmMap", unreal.TextureCompressionSettings.TC_HDR, NEAR)
    atl = import_tex("DecalAtlas.png", "T_DecalAtlas", unreal.TextureCompressionSettings.TC_VECTOR_DISPLACEMENTMAP, unreal.TextureFilter.TF_BILINEAR)
    F16, R16 = unreal.TextureRenderTargetFormat.RTF_RGBA16F, unreal.TextureRenderTargetFormat.RTF_R16F
    rt = {n: make_rt(n, f) for n, f in (("RT_PaintC", F16), ("RT_PaintA", R16), ("RT_DecalC", F16), ("RT_DecalA", R16), ("RT_Stroke", R16), ("RT_Tmp", F16))}
    note("render targets", list(rt.keys()))
    vec = lambda pfx: [(f"{pfx}{i}", (0, 0, 0, 0)) for i in range(8)]
    pass_material("M_PaintBrush", BRUSH, [("PrevTex", rt["RT_Stroke"])], vec("A") + vec("B") + vec("N"),
                  [("Count", 0.0), ("Radius", 4.5), ("Spray", 1.0), ("Zone", -1.0)], {"PosMap": pos, "NrmMap": nrm})
    pass_material("M_PaintCommit", COMMIT, [("StrokeTex", rt["RT_Stroke"]), ("PrevC", rt["RT_PaintC"]), ("PrevA", rt["RT_PaintA"])],
                  [("Color", (1, 0, 0, 1))], [("Opacity", 1.0), ("Erase", 0.0), ("Pass", 0.0)], {})
    pass_material("M_PaintDecal", DECAL, [("PrevC", rt["RT_DecalC"]), ("PrevA", rt["RT_DecalA"])],
                  [("C", (0, 0, 0, 0)), ("U", (0, 0, 0, 0)), ("V", (0, 0, 0, 0)), ("Nf", (1, 0, 0, 0)), ("Nraw", (1, 0, 0, 0)), ("Cell", (0, 0, 0.25, 0.5)), ("Color", (1, 1, 1, 1))],
                  [("Depth", 6.0), ("Pass", 0.0)], {"PosMap": pos, "NrmMap": nrm, "Atlas": atl})
    pass_material("M_PaintCopy", COPY, [("Src", rt["RT_Tmp"])], [], [], {})
    # the livery material samples the layers: rebuild it (and the MPC with the new parameters)
    ns = {"ONLY_LIVERY": True, "__name__": "strata_garage"}
    exec(open(os.path.join(SRC, "ue_garage.py"), encoding="utf-8").read(), ns)
    gl = json.load(open(os.path.join(unreal.Paths.project_saved_dir(), "strata_garage_log.json")))
    out["livery"] = gl
    note("livery rebuilt", "error" not in gl)

try:
    run()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
