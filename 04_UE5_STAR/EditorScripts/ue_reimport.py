# Re-import generated prop / enemy / rider meshes in place (after mapwork/*.mjs changes); actors spawned by the
# import are removed, the existing assets are overwritten so instances keep their references.
import unreal, os, json, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem); EAL = unreal.EditorAssetLibrary
out = []
D = "/Game/Realms/Materials/"
PROP_MI = {"Prop_Rail": D + "MI_Prop_Rail", "Prop_Guard": D + "MI_Prop_Guard", "Prop_Cable": D + "MI_Prop_Cable", "Prop_AC": D + "MI_Prop_AC",
           "Prop_Dark": D + "MI_Prop_Dark", "Prop_Ivy": D + "MI_Prop_Ivy", "Prop_Cone": D + "MI_Prop_Cone", "Prop_Bulb": D + "MI_Prop_Bulb",
           "Prop_Barrier": D + "MI_City_Concrete", "Prop_Neon": D + "MI_CityNeon0"}
for glb, dest in (("rider_ue.glb", "/Game/Realms/Rider"), ("enemies_ue.glb", "/Game/Realms/Enemies"), ("props2_ue.glb", "/Game/Realms/City/Props2")):
    try:
        before = set(a.get_path_name() for a in EAS.get_all_level_actors())
        mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
        src = unreal.InterchangeManager.create_source_data(os.path.join(SRC, glb))
        p = unreal.ImportAssetParameters(); p.is_automated = True
        mgr.import_scene(dest, src, p)
        n = 0
        for a in [a for a in EAS.get_all_level_actors() if a.get_path_name() not in before]:
            if isinstance(a, unreal.StaticMeshActor) and a.static_mesh_component.static_mesh:
                sm = a.static_mesh_component.static_mesh
                if glb.startswith("props2"):        # the city props carry the MIs from ue_city3.py
                    for i, sl in enumerate(sm.static_materials):
                        for k, mi in PROP_MI.items():
                            if k in str(sl.material_slot_name) and EAL.does_asset_exist(mi): sm.set_material(i, unreal.load_asset(mi))
                EAL.save_loaded_asset(sm); n += 1
            EAS.destroy_actor(a)
        out.append(f"{glb}: {n} meshes")
    except Exception:
        out.append(glb + " " + traceback.format_exc())
print("\n".join(out))
