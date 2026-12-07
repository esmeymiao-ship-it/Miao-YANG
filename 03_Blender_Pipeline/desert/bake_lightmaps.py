
import bpy, os, sys, time, numpy as np
ROOT = r"K:\GGGame\STRATA_Desert_Real"
OUT = os.path.join(ROOT, "export"); os.makedirs(OUT, exist_ok=True)
log = lambda *a: print("[bake]", *a, flush=True)
sc = bpy.context.scene
cp = bpy.context.preferences.addons["cycles"].preferences; cp.compute_device_type = "OPTIX"; cp.get_devices()
for d in cp.devices: d.use = d.type == "OPTIX"
sc.render.engine = "CYCLES"; sc.cycles.device = "GPU"; sc.cycles.samples = int(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else 128
sc.cycles.use_denoising = False; sc.cycles.max_bounces = 5
GROUPS = [
  ("G_Terrain", 4096, lambda o: o.name.startswith("Terrain")),
  ("G_Track", 1024, lambda o: o.name.startswith("Track_")),
  ("G_Dunes", 2048, lambda o: o.name.startswith("Wind-sculpted")),
  ("G_Walls", 2048, lambda o: o.name.startswith("CaveWall")),
  ("G_Columns", 2048, lambda o: o.name.startswith(("Column", "ColumnCap", "Ascent", "LowBeam"))),
  ("G_Ceiling", 2048, lambda o: o.name.startswith("Ceiling")),
  ("G_Bones", 4096, lambda o: o.active_material and o.active_material.name == "R Bone"),
]
only = sys.argv[sys.argv.index("--") + 2].split(",") if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 2 else None
done = []
for gname, res, pred in GROUPS:
    if only and gname not in only: continue
    t0 = time.time()
    objs = [o for o in bpy.data.objects if o.type == "MESH" and not o.get("no_export") and o.users_collection and o.users_collection[0].name not in ("R Assets", "R Scatter") and pred(o)]
    if not objs: log(gname, "empty"); continue
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.hide_set(False); o.hide_viewport = False; o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target="MESH")                       # apply modifiers (booleans, subsurf, displace)
    if len(objs) > 1: bpy.ops.object.join()
    g = bpy.context.view_layer.objects.active; g.name = gname
    # per-group material copies so the bake target image is unique
    fallback = bpy.data.materials.get("R Ceiling")
    for i, m in enumerate(g.data.materials):
        if m is None or not m.use_nodes or m.node_tree is None: g.data.materials[i] = (fallback or bpy.data.materials["R Concrete"]).copy()
        elif m.users > 1: g.data.materials[i] = m.copy()
    if not g.data.materials: g.data.materials.append((fallback or bpy.data.materials["R Concrete"]).copy())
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
    sc.render.bake.margin = 6; sc.render.bake.use_pass_color = False; sc.render.bake.use_pass_direct = True; sc.render.bake.use_pass_indirect = True
    bpy.ops.object.select_all(action="DESELECT"); g.select_set(True); bpy.context.view_layer.objects.active = g
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="LM")
    # encode: irradiance / 4, gamma 2.2 -> 8-bit PNG (web decodes x4)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    px[:, :3] = np.clip(px[:, :3] / 4.0, 0, 1) ** (1 / 2.2); px[:, 3] = 1
    out = bpy.data.images.new(gname + "_LM8", res, res); out.pixels = px.ravel().tolist() if res <= 2048 else px.ravel()
    out.filepath_raw = os.path.join(OUT, gname + "_lm.png"); out.file_format = "PNG"; out.save()
    for m in g.data.materials:
        n = m.node_tree.nodes.get("BAKE_TARGET")
        if n: m.node_tree.nodes.remove(n)
    g["lightmap"] = gname + "_lm.png"
    done.append(gname); log(gname, "baked in", round(time.time() - t0), "s")
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "STRATA_Desert_Bake.blend"))
log("DONE", done)
