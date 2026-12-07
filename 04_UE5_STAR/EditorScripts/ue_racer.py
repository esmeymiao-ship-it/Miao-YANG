# STRATA rider from the A0103 race-driver model: import map/rider_racer.glb (made by rider_racer_prep.py in Blender:
# car parts removed, helmet / visor / HANS skinned to head / spine3, real size, posed on the V01 and that pose applied
# as the rest pose, pawn frame: X forward, Y right, Z up) as a skeletal mesh into /Game/Realms/Rider/Racer.
import unreal, os, json, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_racer_log.json")
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem); EAL = unreal.EditorAssetLibrary
out = {"steps": []}
try:
    before = set(a.get_path_name() for a in EAS.get_all_level_actors())
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(os.path.join(SRC, "rider_racer.glb"))
    p = unreal.ImportAssetParameters(); p.is_automated = True
    mgr.import_scene("/Game/Realms/Rider/Racer", src, p)
    for a in [a for a in EAS.get_all_level_actors() if a.get_path_name() not in before]:
        out["steps"].append(f"{a.get_class().get_name()} {a.get_actor_label()}")
        comp = a.get_component_by_class(unreal.SkeletalMeshComponent)
        if comp and comp.get_skeletal_mesh_asset():
            sk = comp.get_skeletal_mesh_asset()
            out["skeletal"] = sk.get_path_name()
            out["slots"] = [str(m.material_slot_name) for m in sk.materials]
            b = sk.get_bounds()
            out["bounds"] = [b.origin.x, b.origin.y, b.origin.z, b.box_extent.x, b.box_extent.y, b.box_extent.z]
            EAL.save_loaded_asset(sk)
        EAS.destroy_actor(a)
    out["assets"] = [x for x in EAL.list_assets("/Game/Realms/Rider/Racer", recursive=True)][:40]
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
