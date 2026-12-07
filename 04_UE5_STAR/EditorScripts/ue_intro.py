# STRATA race intro: the garage studio cove re-used at the race start line (web race/main.js INTRO + studio.js setTransition)
#  M_StudioCoveRace : M_StudioCove in the cove's own space (so it can stand anywhere) with per-instance scalar params
#  M_CoveMist       : additive mist ring that rides the opening edges (engine cylinder, height from local Z)
import unreal, re, json
EAL = unreal.EditorAssetLibrary; MEL = unreal.MaterialEditingLibrary
at = unreal.AssetToolsHelpers.get_asset_tools()
src = open("K:/GGGame/STRATA_River_Real/ue_export/ue_garage.py", encoding="utf-8").read()
COVE_HLSL = re.search(r'COVE_HLSL = r"""(.*?)"""', src, re.S).group(1)
# the wall-break noise ran on the raw angle, so it jumped where the angle wraps (a hard vertical seam in the opening
# edge and its glow): blend across the wrap so it is periodic round the cove
_seam = "float n = s.vn(float2(ang * 6.0, y * 1.3) + T * 0.2) * 0.6 + s.vn(float2(ang * 23.0, y * 5.0)) * 0.4;"
assert _seam in COVE_HLSL
COVE_HLSL = COVE_HLSL.replace(_seam, """float tA = (ang + 3.14159265) / 6.2831853;
float n = lerp(s.vn(float2(tA * 37.699112, y * 1.3) + T * 0.2), s.vn(float2((tA - 1.0) * 37.699112, y * 1.3) + T * 0.2), tA) * 0.6
        + lerp(s.vn(float2(tA * 144.51326, y * 5.0)), s.vn(float2((tA - 1.0) * 144.51326, y * 5.0)), tA) * 0.4;""")
log = []
def new_mat(path, name):
    full = f"{path}/{name}"
    if EAL.does_asset_exist(full):
        a = unreal.load_asset(full); MEL.delete_all_material_expressions(a); return a
    return at.create_asset(name, path, unreal.Material, unreal.MaterialFactoryNew())
def link(a, ao, b, bi):
    if not MEL.connect_material_expressions(a, ao, b, bi): log.append("link fail " + bi)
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
def mask(m, s, ch, x, y):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionComponentMask, x, y)
    for c in "rgba": e.set_editor_property(c, c == ch)
    link(s, "", e, ""); return e
def local_pos(m, x, y):
    wp = MEL.create_material_expression(m, unreal.MaterialExpressionWorldPosition, x - 250, y)
    tp = MEL.create_material_expression(m, unreal.MaterialExpressionTransformPosition, x, y)
    tp.set_editor_property("transform_source_type", unreal.MaterialPositionTransformSource.TRANSFORMPOSSOURCE_WORLD)
    tp.set_editor_property("transform_type", unreal.MaterialPositionTransformSource.TRANSFORMPOSSOURCE_LOCAL)
    link(wp, "", tp, ""); return tp
F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3

# ---- cove
C = new_mat("/Game/Garage/Materials", "M_StudioCoveRace")
C.set_editor_property("two_sided", True)
C.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
lp = local_pos(C, -900, 0)
tm = MEL.create_material_expression(C, unreal.MaterialExpressionTime, -900, 80)
pr = {nm: sparam(C, nm, d, -900, 160 + i * 60) for i, (nm, d) in enumerate([("Gloss", 0.0), ("Grid", 0.0), ("Open", 0.0), ("Cut", 99.0)])}
emk = sparam(C, "EmissiveBoost", 40.0, -900, 420); wf = sparam(C, "WallFill", 0.75, -900, 480)
outs = []
for mode in range(3):
    c = custom(C, -500, -300 + mode * 260, COVE_HLSL, F3, ["WP", "T", "Gloss", "Grid", "Open", "Cut", "Mode", "EmK", "WallFill"])
    link(lp, "", c, "WP"); link(tm, "", c, "T")
    for nm in pr: link(pr[nm], "", c, nm)
    link(const(C, float(mode), -700, -300 + mode * 260), "", c, "Mode"); link(emk, "", c, "EmK"); link(wf, "", c, "WallFill")
    outs.append(c)
MEL.connect_material_property(outs[0], "", unreal.MaterialProperty.MP_BASE_COLOR)
MEL.connect_material_property(outs[1], "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
MEL.connect_material_property(mask(C, outs[2], "r", -200, 300), "", unreal.MaterialProperty.MP_OPACITY_MASK)
MEL.connect_material_property(mask(C, outs[2], "g", -200, 400), "", unreal.MaterialProperty.MP_ROUGHNESS)
MEL.recompile_material(C); EAL.save_loaded_asset(C); log.append("cove ok")

# ---- mist ring
M = new_mat("/Game/Garage/Materials", "M_CoveMist")
M.set_editor_property("two_sided", True)
M.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
M.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
lp = local_pos(M, -700, 0)
tm = MEL.create_material_expression(M, unreal.MaterialExpressionTime, -700, 100)
a = sparam(M, "A", 0.0, -700, 180); k = sparam(M, "K", 3.5, -700, 240)
sd = MEL.create_material_expression(M, unreal.MaterialExpressionSceneDepth, -700, 320)
pd = MEL.create_material_expression(M, unreal.MaterialExpressionPixelDepth, -700, 400)
c = custom(M, -350, 0, r"""
float v = saturate(1.0 - abs(P.z / 50.0));
v *= saturate((SD - PD) / 180.0);              // soft where the ring meets rock, water or the cove: no hard seam
float ang = atan2(P.y, P.x);
float n = 0.6 + 0.4 * sin(ang * 15.0 + T * 0.7) * sin(ang * 6.0 - T * 0.4);   // whole numbers: no seam where the angle wraps
return float3(0.85, 0.95, 1.0) * v * v * n * A * K;
""", F3, ["P", "T", "A", "K", "SD", "PD"])
link(sd, "", c, "SD"); link(pd, "", c, "PD")
link(lp, "", c, "P"); link(tm, "", c, "T"); link(a, "", c, "A"); link(k, "", c, "K")
MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
MEL.recompile_material(M); EAL.save_loaded_asset(M); log.append("mist ok")
print(json.dumps(log))
