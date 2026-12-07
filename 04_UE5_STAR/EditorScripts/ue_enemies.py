# STRATA flying enemies: import the bat / drone meshes (mapwork/enemies.mjs -> map/enemies_ue.glb) into
# /Game/Realms/Enemies and build the two materials the combat layer (UStrataCombat) instances at runtime:
#   M_EnemyBody  lit, two-sided: Tint x vertex colour, Metal, Rough, Flash (white hit flash)
#   M_EnemyFx    unlit additive: Col x K x Opacity, optional fresnel rim (shots' halos, tracers, aim lines, blasts, shield)
# Glowing parts (eyes, wing veins, rotor rims) use M_CityNeon (Col, K) from ue_city3.py.
import unreal, os, json, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_enemies_log.json")
out = {"steps": [], "warn": []}
def note(*a):
    s = " ".join(str(x) for x in a); out["steps"].append(s); unreal.log("[STRATA] " + s)
def warn(*a):
    s = " ".join(str(x) for x in a); out["warn"].append(s); unreal.log_warning("[STRATA] " + s)
AT = unreal.AssetToolsHelpers.get_asset_tools(); MEL = unreal.MaterialEditingLibrary; EAL = unreal.EditorAssetLibrary
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
F3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
DIR = "/Game/Realms/Materials"

def mat_asset(name):
    full = f"{DIR}/{name}"
    if EAL.does_asset_exist(full):
        m = unreal.load_asset(full); MEL.delete_all_material_expressions(m); return m
    return AT.create_asset(name, DIR, unreal.Material, unreal.MaterialFactoryNew())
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
def vparam(m, name, v, x, y): return node(m, unreal.MaterialExpressionVectorParameter, x, y, parameter_name=name, default_value=unreal.LinearColor(*v, 1))

def build_body():
    m = mat_asset("M_EnemyBody")
    m.set_editor_property("two_sided", True)
    vc = node(m, unreal.MaterialExpressionVertexColor, -1000, 0)
    tint = vparam(m, "Tint", (0.5, 0.5, 0.5), -1000, 120)
    use = sparam(m, "UseVC", 1.0, -1000, 240)
    fl = sparam(m, "Flash", 0.0, -1000, 320)
    base = custom(m, "return Tint * lerp(float3(1, 1, 1), VC, UseVC);", ["VC", "Tint", "UseVC"], -600, 0)
    link(vc, base, "VC"); link(tint, base, "Tint"); link(use, base, "UseVC")
    em = custom(m, "return Flash * (Tint * lerp(float3(1, 1, 1), VC, UseVC) + 0.6) * 4.0;", ["VC", "Tint", "UseVC", "Flash"], -600, 250)
    link(vc, em, "VC"); link(tint, em, "Tint"); link(use, em, "UseVC"); link(fl, em, "Flash")
    MEL.connect_material_property(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(em, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.connect_material_property(sparam(m, "Metal", 0.0, -600, 450), "", unreal.MaterialProperty.MP_METALLIC)
    MEL.connect_material_property(sparam(m, "Rough", 0.7, -600, 520), "", unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(m); EAL.save_loaded_asset(m); note("M_EnemyBody")

FX = """
float f = pow(1.0 - saturate(abs(dot(normalize(N), normalize(V)))), 2.5);
return Col * K * Opacity * lerp(1.0, f * 2.5, Fresnel);
"""
def build_fx():
    m = mat_asset("M_EnemyFx")
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    m.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
    m.set_editor_property("two_sided", False)
    c = custom(m, FX, ["N", "V", "Col", "K", "Opacity", "Fresnel"], -500, 0)
    link(node(m, unreal.MaterialExpressionVertexNormalWS, -1000, 0), c, "N")
    link(node(m, unreal.MaterialExpressionCameraVectorWS, -1000, 80), c, "V")
    link(vparam(m, "Col", (1, 0.5, 0.2), -1000, 160), c, "Col")
    link(sparam(m, "K", 4.0, -1000, 280), c, "K")
    link(sparam(m, "Opacity", 1.0, -1000, 350), c, "Opacity")
    link(sparam(m, "Fresnel", 0.0, -1000, 420), c, "Fresnel")
    MEL.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(m); EAL.save_loaded_asset(m); note("M_EnemyFx")

def import_meshes():
    before = set(a.get_path_name() for a in EAS.get_all_level_actors())
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(os.path.join(SRC, "enemies_ue.glb"))
    p = unreal.ImportAssetParameters(); p.is_automated = True
    mgr.import_scene("/Game/Realms/Enemies", src, p)
    new = [a for a in EAS.get_all_level_actors() if a.get_path_name() not in before]
    names = {}
    for a in new:
        if isinstance(a, unreal.StaticMeshActor) and a.static_mesh_component.static_mesh:
            sm = a.static_mesh_component.static_mesh
            names[sm.get_path_name()] = [str(s.material_slot_name) for s in sm.static_materials]
            EAL.save_loaded_asset(sm)
        EAS.destroy_actor(a)
    note("meshes", json.dumps(names))

try:
    build_body(); build_fx(); import_meshes()
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
