# STRATA garage scene previews (web stage.js): materials for the backdrops built at runtime by StrataGaragePawn.cpp
#  M_GarageSky   : unlit two-sided vertical gradient (Top / Bot), in the mesh's own space
#  M_GarageFloor : lit floor (Color / Rough / Metal) with the turntable marks (MarkColor / MarkA)
#  M_GarageProp  : lit prop (Color / Rough / Metal) + emissive (Emissive * EmK)
#  M_GarageShaft : additive light shaft (Col * A), brighter towards the top and where it faces the camera
import unreal, json
EAL = unreal.EditorAssetLibrary; MEL = unreal.MaterialEditingLibrary
at = unreal.AssetToolsHelpers.get_asset_tools()
D = "/Game/Garage/Materials"
log = []
def new_mat(name):
    full = f"{D}/{name}"
    if EAL.does_asset_exist(full):
        a = unreal.load_asset(full); MEL.delete_all_material_expressions(a); return a
    return at.create_asset(name, D, unreal.Material, unreal.MaterialFactoryNew())
def link(a, ao, b, bi):
    if not MEL.connect_material_expressions(a, ao, b, bi): log.append("link fail " + bi)
def custom(m, x, y, code, otype, ins):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionCustom, x, y)
    e.set_editor_property("code", code); e.set_editor_property("output_type", otype)
    arr = []
    for n in ins:
        ci = unreal.CustomInput(); ci.set_editor_property("input_name", n); arr.append(ci)
    e.set_editor_property("inputs", arr); return e
def sparam(m, name, v, x, y):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionScalarParameter, x, y)
    e.set_editor_property("parameter_name", name); e.set_editor_property("default_value", v); return e
def vparam(m, name, c, x, y):
    e = MEL.create_material_expression(m, unreal.MaterialExpressionVectorParameter, x, y)
    e.set_editor_property("parameter_name", name); e.set_editor_property("default_value", unreal.LinearColor(*c)); return e
def local_pos(m, x, y):
    wp = MEL.create_material_expression(m, unreal.MaterialExpressionWorldPosition, x - 250, y)
    tp = MEL.create_material_expression(m, unreal.MaterialExpressionTransformPosition, x, y)
    tp.set_editor_property("transform_source_type", unreal.MaterialPositionTransformSource.TRANSFORMPOSSOURCE_WORLD)
    tp.set_editor_property("transform_type", unreal.MaterialPositionTransformSource.TRANSFORMPOSSOURCE_LOCAL)
    link(wp, "", tp, ""); return tp
F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
F1 = unreal.CustomMaterialOutputType.CMOT_FLOAT1
P = unreal.MaterialProperty

# ---- sky
m = new_mat("M_GarageSky")
m.set_editor_property("two_sided", True); m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
lp = local_pos(m, -700, 0); top = vparam(m, "Top", (0.1, 0.1, 0.2, 1), -700, 150); bot = vparam(m, "Bot", (0.02, 0.02, 0.03, 1), -700, 300)
c = custom(m, -350, 0, "float z = normalize(L).z; return lerp(B, T, smoothstep(-0.05, 0.6, z));", F3, ["L", "T", "B"])
link(lp, "", c, "L"); link(top, "", c, "T"); link(bot, "", c, "B")
MEL.connect_material_property(c, "", P.MP_EMISSIVE_COLOR)
MEL.recompile_material(m); EAL.save_loaded_asset(m); log.append("sky")

# ---- floor (world space: the garage turntable sits at the origin)
m = new_mat("M_GarageFloor")
wp = MEL.create_material_expression(m, unreal.MaterialExpressionWorldPosition, -900, 0)
col = vparam(m, "Color", (0.5, 0.5, 0.5, 1), -900, 100); mk = vparam(m, "MarkColor", (1, 1, 1, 1), -900, 250)
ma = sparam(m, "MarkA", 0.4, -900, 400); ro = sparam(m, "Rough", 0.9, -900, 460); me = sparam(m, "Metal", 0.0, -900, 520)
MARKS = r"""
float2 p = WP.xy * 0.01; float r = length(p); float ang = atan2(p.y, p.x);
float w = 0.0;
w = max(w, 1.0 - smoothstep(0.0, 0.02, abs(r - 2.35)));
w = max(w, (1.0 - smoothstep(0.0, 0.012, abs(r - 2.14))) * 0.7);
float seg = 6.2831853 / 120.0;
float tick = 1.0 - smoothstep(0.0, 0.008 / max(r, 0.1), abs(frac(ang / seg + 0.5) - 0.5) * seg);
w = max(w, tick * step(abs(r - 2.28), 0.06));
float seg10 = 6.2831853 / 12.0;
float big = 1.0 - smoothstep(0.0, 0.012 / max(r, 0.1), abs(frac(ang / seg10 + 0.5) - 0.5) * seg10);
w = max(w, big * step(abs(r - 2.22), 0.12));
float2 g = abs(p);
float dash = step(0.5, frac(max(g.x, g.y) * 2.5));
w = max(w, (1.0 - smoothstep(0.0, 0.01, min(g.x, g.y))) * step(max(g.x, g.y), 2.1) * dash * 0.8);
return lerp(C, M, saturate(w * A));
"""
c = custom(m, -450, 0, MARKS, F3, ["WP", "C", "M", "A"])
link(wp, "", c, "WP"); link(col, "", c, "C"); link(mk, "", c, "M"); link(ma, "", c, "A")
MEL.connect_material_property(c, "", P.MP_BASE_COLOR)
MEL.connect_material_property(ro, "", P.MP_ROUGHNESS); MEL.connect_material_property(me, "", P.MP_METALLIC)
MEL.recompile_material(m); EAL.save_loaded_asset(m); log.append("floor")

# ---- props
m = new_mat("M_GarageProp")
m.set_editor_property("two_sided", True)
col = vparam(m, "Color", (0.5, 0.5, 0.5, 1), -600, 0); em = vparam(m, "Emissive", (0, 0, 0, 1), -600, 150)
ek = sparam(m, "EmK", 0.0, -600, 300); ro = sparam(m, "Rough", 0.9, -600, 360); me = sparam(m, "Metal", 0.0, -600, 420)
mul = MEL.create_material_expression(m, unreal.MaterialExpressionMultiply, -300, 200)
link(em, "", mul, "A"); link(ek, "", mul, "B")
MEL.connect_material_property(col, "", P.MP_BASE_COLOR); MEL.connect_material_property(mul, "", P.MP_EMISSIVE_COLOR)
MEL.connect_material_property(ro, "", P.MP_ROUGHNESS); MEL.connect_material_property(me, "", P.MP_METALLIC)
MEL.recompile_material(m); EAL.save_loaded_asset(m); log.append("prop")

# ---- light shaft (engine cylinder: local z -50..50)
m = new_mat("M_GarageShaft")
m.set_editor_property("two_sided", True); m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
m.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
lp = local_pos(m, -700, 0)
nrm = MEL.create_material_expression(m, unreal.MaterialExpressionVertexNormalWS, -700, 120)
cv = MEL.create_material_expression(m, unreal.MaterialExpressionCameraVectorWS, -700, 200)
cc = vparam(m, "Col", (1, 0.9, 0.7, 1), -700, 280); aa = sparam(m, "A", 0.2, -700, 430); kk = sparam(m, "K", 6.0, -700, 490)
c = custom(m, -350, 0, "float f = abs(dot(normalize(N), normalize(V))); float v = saturate(L.z / 100.0 + 0.5); return C * A * K * pow(f, 1.5) * (0.25 + 0.75 * v);", F3, ["L", "N", "V", "C", "A", "K"])
for a, b in ((lp, "L"), (nrm, "N"), (cv, "V"), (cc, "C"), (aa, "A"), (kk, "K")): link(a, "", c, b)
MEL.connect_material_property(c, "", P.MP_EMISSIVE_COLOR)
MEL.recompile_material(m); EAL.save_loaded_asset(m); log.append("shaft")
print(json.dumps(log))
