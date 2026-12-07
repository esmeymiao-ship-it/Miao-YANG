# bake Cycles lightmaps for the river groups (run in background: blender -b STRATA_River_Real.blend -P river_bake.py -- <samples>)
import bpy, os, sys, time, numpy as np
ROOT = r"K:\GGGame\STRATA_River_Real"; OUT = os.path.join(ROOT, "export"); os.makedirs(OUT, exist_ok=True)
log = lambda *a: print("[bake]", *a, flush=True)
sc = bpy.context.scene
cp = bpy.context.preferences.addons["cycles"].preferences; cp.compute_device_type = "OPTIX"; cp.get_devices()
for d in cp.devices: d.use = d.type == "OPTIX"
sc.render.engine = "CYCLES"; sc.cycles.device = "GPU"
sc.cycles.samples = int(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else 256
sc.cycles.use_denoising = False; sc.cycles.max_bounces = 5
LM_DIV = 2.0          # stored as irradiance / 2, gamma 2.2 (the river is dark: keep precision in the shadows)
for n in ("LOOK water", "LOOK cam"):
    o = bpy.data.objects.get(n)
    if o: bpy.data.objects.remove(o)
def in_coll(o, name): return any(c.name == name for c in o.users_collection)
GROUPS = [
  ("G_RCave", 4096, lambda o: o.name.startswith("Cave shell")),
  ("G_RBasalt", 4096, lambda o: o.name.startswith("Basalt columns")),
  ("G_RArch", 2048, lambda o: in_coll(o, "R2 Architecture")),
  ("G_RRocks", 2048, lambda o: in_coll(o, "R2 Rocks")),
]
done = []
for gname, res, pred in GROUPS:
    t0 = time.time()
    objs = [o for o in bpy.data.objects if o.type == "MESH" and not o.get("no_export") and pred(o)]
    if not objs: log(gname, "empty"); continue
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.hide_set(False); o.hide_viewport = False; o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.convert(target="MESH")
    if len(objs) > 1: bpy.ops.object.join()
    g = bpy.context.view_layer.objects.active; g.name = gname
    for i, m in enumerate(g.data.materials):
        if m and m.users > 1: g.data.materials[i] = m.copy()
    uv = g.data.uv_layers.get("LM") or g.data.uv_layers.new(name="LM"); g.data.uv_layers.active = uv
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.003, area_weight=0.0)
    bpy.ops.uv.pack_islands(margin=0.002)
    bpy.ops.object.mode_set(mode="OBJECT")
    img = bpy.data.images.new(gname + "_LM", res, res, float_buffer=True)
    for m in g.data.materials:
        nt = m.node_tree; n = nt.nodes.new("ShaderNodeTexImage"); n.image = img; n.name = "BAKE_TARGET"
        for x in nt.nodes: x.select = False
        n.select = True; nt.nodes.active = n
    sc.render.bake.margin = 6
    bpy.ops.object.select_all(action="DESELECT"); g.select_set(True); bpy.context.view_layer.objects.active = g
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="LM")
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    px[:, :3] = np.clip(px[:, :3] / LM_DIV, 0, 1) ** (1 / 2.2); px[:, 3] = 1
    out = bpy.data.images.new(gname + "_LM8", res, res); out.pixels = px.ravel()
    out.filepath_raw = os.path.join(OUT, gname + "_lm.png"); out.file_format = "PNG"; out.save()
    for m in g.data.materials:
        n = m.node_tree.nodes.get("BAKE_TARGET")
        if n: m.node_tree.nodes.remove(n)
    g["lightmap"] = gname + "_lm.png"
    done.append(gname); log(gname, "baked in", round(time.time() - t0), "s")
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "STRATA_River_Bake.blend"))
log("DONE", done)
