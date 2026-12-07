
import bpy, os, json
ROOT = r"K:\GGGame\STRATA_Desert_Real"; OUT = os.path.join(ROOT, "export")
sc = bpy.context.scene
def only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.hide_set(False); o.hide_viewport = False; o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
# 1) baked static groups: keep only the LM uv layer so it exports as TEXCOORD_0
G = [o for o in bpy.data.objects if o.name.startswith("G_") and o.type == "MESH"]
for g in G:
    for uv in [u for u in g.data.uv_layers if u.name != "LM"]: g.data.uv_layers.remove(uv)
meta = {}
for g in G:
    meta[g.name] = {"lightmap": g.get("lightmap"), "materials": [{"name": m.name, "tex": m.get("strata_tex"), "scale": m.get("strata_scale"), "tint": list(m.get("strata_tint", [1, 1, 1]))} for m in g.data.materials if m]}
only(G)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "desert_static.glb"), use_selection=True, export_format="GLB", export_texcoords=True, export_normals=True,
    export_materials="EXPORT", export_image_format="NONE", export_extras=True, export_apply=True, export_yup=True)
# 2) props that keep their own look (bioluminescent ecology, fossils with special materials)
P = [o for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith("G_") and not o.get("no_export") and o.users_collection
     and o.users_collection[0].name not in ("R Assets", "R Scatter") and not o.hide_render and not o.name.startswith(("R_", "R Shell", "Main rising", "Pipe crown"))]
if P:
    only(P); bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "desert_props.glb"), use_selection=True, export_format="GLB", export_materials="EXPORT", export_extras=True, export_apply=True, export_yup=True)
# 3) scatter: linked duplicates share meshes -> instanced later with gltf-transform
S = [o for o in bpy.data.collections["R Scatter"].objects]
only(S)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "desert_scatter.glb"), use_selection=True, export_format="GLB", export_materials="EXPORT", export_image_format="JPEG", export_jpeg_quality=85, export_extras=True, export_apply=False, export_yup=True)
# 4) light wells for the game (shaft meshes) in three.js coords (x, z, -y)
cut = bpy.data.objects["R_well_cutter"]; vs = [v.co for v in cut.data.vertices]
from mathutils import Vector
wells = [sum(vs[i:i+8], Vector()) / 8 for i in range(0, len(vs), 8)]
sun = bpy.data.objects["R Sun"]; d = (sun.matrix_world.to_3x3() @ Vector((0, 0, -1))).normalized()
meta["wells"] = [x for x in ({"pos": [w.x, 78.5, -w.y], "size": (max(v.x for v in vs[i*8:i*8+8]) - min(v.x for v in vs[i*8:i*8+8]))} for i, w in enumerate(wells)) if x["size"] < 40]
meta["sun_dir"] = [d.x, d.z, -d.y]
json.dump(meta, open(os.path.join(OUT, "desert_meta.json"), "w"), indent=1)
print("[export] DONE", len(G), len(P), len(S), flush=True)
