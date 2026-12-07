import bpy, os, json
ROOT = r"K:\GGGame\STRATA_River_Real"; OUT = os.path.join(ROOT, "export")
def only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.hide_set(False); o.hide_viewport = False; o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
G = [bpy.data.objects[n] for n in ("G_RCave", "G_RBasalt", "G_RArch") if n in bpy.data.objects]
for g in G:
    for uv in [u for u in g.data.uv_layers if u.name != "LM"]: g.data.uv_layers.remove(uv)
meta = {"lm_div": 2.0, "groups": {}}
for g in G:
    meta["groups"][g.name] = {"lightmap": g.get("lightmap"), "materials": [{"name": m.name, "tex": m.get("strata_tex"), "scale": m.get("strata_scale"), "tint": list(m.get("strata_tint", [1, 1, 1]))} for m in g.data.materials if m]}
only(G)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "river_static.glb"), use_selection=True, export_format="GLB", export_texcoords=True, export_normals=True,
    export_materials="EXPORT", export_image_format="NONE", export_extras=True, export_apply=True, export_yup=True)
R = bpy.data.objects.get("G_RRocks")
if R:
    # keep the scan UVs first (TEXCOORD_0 = textures), lightmap second (TEXCOORD_1)
    names = [u.name for u in R.data.uv_layers]
    meta["groups"]["G_RRocks"] = {"lightmap": R.get("lightmap"), "uvs": names}
    only([R])
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "river_rocks.glb"), use_selection=True, export_format="GLB", export_texcoords=True, export_normals=True,
        export_materials="EXPORT", export_image_format="JPEG", export_jpeg_quality=85, export_extras=True, export_apply=True, export_yup=True)
lay = json.load(open(os.path.join(ROOT, "river_layout.json")))
meta["layout"] = lay
json.dump(meta, open(os.path.join(OUT, "river_meta.json"), "w"))
print("[export] DONE", [g.name for g in G], bool(R), flush=True)
