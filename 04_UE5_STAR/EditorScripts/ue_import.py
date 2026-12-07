# STRATA river -> UE 5.8 : import GLBs as a scene (actors placed with their glTF transforms)
import unreal, json, os, traceback
SRC = r"K:\GGGame\STRATA_River_Real\ue_export"
LOG = os.path.join(unreal.Paths.project_saved_dir(), "strata_import_log.json")
out = {"steps": []}
def note(*a):
    out["steps"].append(" ".join(str(x) for x in a)); unreal.log("[STRATA] " + " ".join(str(x) for x in a))
try:
    les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if not unreal.EditorAssetLibrary.does_asset_exist("/Game/River/L_River"):
        note("new_level", les.new_level("/Game/River/L_River"))
    else:
        note("load_level", les.load_level("/Game/River/L_River"))
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    for name in ["river_cave", "river_basalt", "river_arch", "river_rocks"]:
        f = os.path.join(SRC, name + ".glb")
        src = unreal.InterchangeManager.create_source_data(f)
        p = unreal.ImportAssetParameters(); p.is_automated = True
        dest = "/Game/River/" + name
        ok = mgr.import_scene(dest, src, p)
        note(name, "import_scene ->", ok)
    # report actors
    acts = unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()
    sm = [a for a in acts if isinstance(a, unreal.StaticMeshActor)]
    note("static mesh actors:", len(sm))
    lo = [1e18]*3; hi = [-1e18]*3
    for a in sm:
        o, e = a.get_actor_bounds(False)
        for i, k in enumerate("xyz"):
            lo[i] = min(lo[i], getattr(o, k) - getattr(e, k)); hi[i] = max(hi[i], getattr(o, k) + getattr(e, k))
    out["bounds"] = [lo, hi]
    note("save", les.save_current_level())
    out["sample"] = [[a.get_actor_label(), str(a.get_actor_location()), str(a.get_actor_rotation()), str(a.get_actor_scale3d())] for a in sm[:6]]
except Exception:
    out["error"] = traceback.format_exc()
json.dump(out, open(LOG, "w"), indent=1)
