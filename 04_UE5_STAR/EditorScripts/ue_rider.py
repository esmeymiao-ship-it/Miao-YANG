# STRATA rider, racing style and real size: import mapwork/rider.mjs -> map/rider_ue.glb into /Game/Realms/Rider
# (ARiverRider::BuildRider assembles the parts), and lower the leap beams by 40 cm so the shorter rider still has to
# leave the bike: beam now 1.15-1.85 m above the road (bike top 0.77 m, helmet top 1.45 m). StrataRoute BeamTop = 1.85.
import unreal, os, json, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export\map"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_rider_log.json")
out = {"steps": []}
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem); EAL = unreal.EditorAssetLibrary
LES = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
DROP = 40.0
try:
    w = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    if not w.get_path_name().startswith("/Game/Realms/L_Strata"): LES.load_level("/Game/Realms/L_Strata")
    before = set(a.get_path_name() for a in EAS.get_all_level_actors())
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(os.path.join(SRC, "rider_ue.glb"))
    p = unreal.ImportAssetParameters(); p.is_automated = True
    mgr.import_scene("/Game/Realms/Rider", src, p)
    meshes = {}
    for a in [a for a in EAS.get_all_level_actors() if a.get_path_name() not in before]:
        if isinstance(a, unreal.StaticMeshActor) and a.static_mesh_component.static_mesh:
            sm = a.static_mesh_component.static_mesh
            meshes[sm.get_path_name()] = [str(s.material_slot_name) for s in sm.static_materials]
            EAL.save_loaded_asset(sm)
        EAS.destroy_actor(a)
    out["steps"].append(json.dumps(meshes))
    moved = []
    for a in EAS.get_all_level_actors():
        lab = a.get_actor_label()
        if lab.startswith("LEAP_beam") and "STRATA_BEAM_LOWERED" not in [str(t) for t in a.tags]:
            l = a.get_actor_location(); a.set_actor_location(unreal.Vector(l.x, l.y, l.z - DROP), False, False)
            a.tags = list(a.tags) + ["STRATA_BEAM_LOWERED"]; moved.append(lab)
    out["steps"].append("lowered " + ", ".join(moved))
    out["steps"].append("save %s" % LES.save_current_level())
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1, ensure_ascii=False)
