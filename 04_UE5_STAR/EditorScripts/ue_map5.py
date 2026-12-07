# tuning instances for the part-4 materials (shaft much fainter, confetti brighter)
import unreal
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
AT = unreal.AssetToolsHelpers.get_asset_tools(); MEL = unreal.MaterialEditingLibrary; EAL = unreal.EditorAssetLibrary
def mi(name, parent, scal):
    full = f"/Game/Realms/Materials/{name}"
    m = unreal.load_asset(full) if EAL.does_asset_exist(full) else AT.create_asset(name, "/Game/Realms/Materials", unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    MEL.set_material_instance_parent(m, unreal.load_asset("/Game/Realms/Materials/" + parent))
    for k, v in scal.items(): MEL.set_material_instance_scalar_parameter_value(m, k, v)
    EAL.save_loaded_asset(m); return m
shaft = mi("MI_DesertShaft", "M_DesertShaft", {"Brightness": SHAFT_K})
conf = mi("MI_CityConfetti", "M_CityConfetti", {"Brightness": CONF_K})
n = 0
for a in EAS.get_all_level_actors():
    if not isinstance(a, unreal.StaticMeshActor): continue
    lab = a.get_actor_label()
    if lab.startswith("WellShaft"): a.static_mesh_component.set_material(0, shaft); n += 1
    sm = a.static_mesh_component.static_mesh
    if sm and "Confetti" in sm.get_name():
        sm.set_material(0, conf); EAL.save_loaded_asset(sm); n += 1
print("tuned", n, unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level())
