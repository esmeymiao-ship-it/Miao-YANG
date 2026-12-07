# PIE helper: move the rider to route progress S_M (metres) — set S_M before exec
import unreal
w = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_game_world()
r = unreal.GameplayStatics.get_all_actors_of_class(w, unreal.RiverRider) if w else []
if r:
    r[0].set_editor_property("start_s", float(S_M) * 100.0)
    r[0].reset_ride()
    print("warped", S_M)
else:
    print("no PIE rider")
