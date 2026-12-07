
import bpy, sys, math, os, numpy as np
from mathutils import Vector
ROOT = r"K:\GGGame\STRATA_Desert_Real"; OUT = os.path.join(ROOT, "export")
argv = sys.argv[sys.argv.index("--") + 1:]; samples = int(argv[0]); pts_s = [float(x) for x in argv[1].split(",")]; W = int(argv[2])
sc = bpy.context.scene
cp = bpy.context.preferences.addons["cycles"].preferences; cp.compute_device_type = "OPTIX"; cp.get_devices()
for d in cp.devices: d.use = d.type == "OPTIX"
sc.cycles.device = "GPU"; sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.denoiser = "OPTIX"
sc.cycles.volume_step_rate = 8; sc.cycles.volume_bounces = 0; sc.cycles.volume_max_steps = 256; sc.cycles.max_bounces = 3
sc.render.resolution_x, sc.render.resolution_y = W, W // 2; sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_depth = "16"
sc.view_settings.view_transform = "Standard"; sc.view_settings.look = "None"; sc.view_settings.exposure = 0
r = bpy.data.objects["ROUTE · 主线"]; pts = [r.matrix_world @ Vector(p.co[:3]) for p in r.data.splines[0].points]
acc = [0.0]
for i in range(1, len(pts)): acc.append(acc[-1] + (pts[i] - pts[i-1]).length)
def at(s):
    for i in range(1, len(acc)):
        if acc[i] >= s: t = (s-acc[i-1]) / max(1e-6, acc[i]-acc[i-1]); return pts[i-1].lerp(pts[i], t)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 430, 39)); v = bpy.context.object; v.scale = (700, 1000, 77)
m = bpy.data.materials.new("Haze"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
o = nt.nodes.new("ShaderNodeOutputMaterial"); pv = nt.nodes.new("ShaderNodeVolumePrincipled"); nt.links.new(pv.outputs[0], o.inputs["Volume"])
pv.inputs["Density"].default_value = 0.0016; pv.inputs["Anisotropy"].default_value = 0.55; pv.inputs["Color"].default_value = (0.95, 0.9, 0.85, 1)
v.data.materials.append(m); v.visible_shadow = False
cd = bpy.data.cameras.new("P"); cd.type = "PANO"
try: cd.panorama_type = "EQUIRECTANGULAR"
except Exception: cd.cycles.panorama_type = "EQUIRECTANGULAR"
cam = bpy.data.objects.new("P", cd); sc.collection.objects.link(cam); sc.camera = cam
scatter = [o for o in bpy.data.objects if o.users_collection and o.users_collection[0].name in ("R Scatter",)]
for k, s in enumerate(pts_s):
    p = at(s); cam.location = p + Vector((0, 0, 3)); cam.rotation_euler = (math.radians(90), 0, 0)   # looking +Y (route forward), Z up
    hidden = []
    for ob in bpy.data.objects:
        if ob.type != "MESH" or ob in (v,) or ob.hide_render: continue
        c = ob.matrix_world @ (sum((Vector(x) for x in ob.bound_box), Vector()) / 8)
        rad = max(ob.dimensions) * 0.5
        if ob in scatter or ((c - cam.location).length - rad < 45 and rad < 60): ob.hide_render = True; hidden.append(ob)
    sc.render.filepath = os.path.join(OUT, f"pano_{int(s)}.exr"); bpy.ops.render.render(write_still=True)
    for ob in hidden: ob.hide_render = False
    img = bpy.data.images.load(os.path.join(OUT, f"pano_{int(s)}.exr")); px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    px[:, :3] = np.clip(px[:, :3] * 0.5, 0, 1) ** (1 / 2.2); px[:, 3] = 1
    o8 = bpy.data.images.new(f"pano8_{int(s)}", W, W // 2); o8.pixels = px.ravel(); o8.filepath_raw = os.path.join(OUT, f"pano_{int(s)}.jpg"); o8.file_format = "JPEG"
    sc.render.image_settings.quality = 90; o8.save(); print("[pano]", k, s, flush=True)
print("[pano] DONE", flush=True)
