
import bpy, sys, math
from mathutils import Vector
argv = sys.argv[sys.argv.index("--") + 1:]
tag, samples, vol = argv[0], int(argv[1]), argv[2] == "1"
views = eval(argv[3])
sc = bpy.context.scene
cp = bpy.context.preferences.addons["cycles"].preferences; cp.compute_device_type = "OPTIX"; cp.get_devices()
for d in cp.devices: d.use = d.type == "OPTIX"
sc.cycles.device = "GPU"; sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.denoiser = "OPTIX"
sc.cycles.max_bounces = 6; sc.cycles.volume_bounces = 1; sc.cycles.volume_step_rate = 4
sc.render.resolution_x, sc.render.resolution_y = (1280, 720) if samples > 32 else (800, 450)
sc.view_settings.exposure = float(argv[5]) if len(argv) > 5 else 0.0; sc.render.resolution_percentage = 100
r = bpy.data.objects["ROUTE · 主线"]; pts = [r.matrix_world @ Vector(p.co[:3]) for p in r.data.splines[0].points]
acc = [0.0]
for i in range(1, len(pts)): acc.append(acc[-1] + (pts[i] - pts[i-1]).length)
def at(s):
    for i in range(1, len(acc)):
        if acc[i] >= s: t = (s-acc[i-1]) / max(1e-6, acc[i]-acc[i-1]); return pts[i-1].lerp(pts[i], t), (pts[i]-pts[i-1]).normalized()
    return pts[-1], (pts[-1]-pts[-2]).normalized()
if vol:
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 430, 39)); v = bpy.context.object; v.scale = (700, 1000, 77)
    m = bpy.data.materials.new("Haze"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new("ShaderNodeOutputMaterial"); pv = nt.nodes.new("ShaderNodeVolumePrincipled"); nt.links.new(pv.outputs[0], o.inputs["Volume"])
    pv.inputs["Density"].default_value = float(argv[4]) if len(argv) > 4 else 0.0008; pv.inputs["Anisotropy"].default_value = 0.55; pv.inputs["Color"].default_value = (0.95, 0.9, 0.85, 1)
    v.data.materials.append(m); v.visible_shadow = False
cd = bpy.data.cameras.new("C"); cam = bpy.data.objects.new("C", cd); sc.collection.objects.link(cam); sc.camera = cam
for i, (s, back, h, ahead, lat, lh, lens) in enumerate(views):
    p, d = at(s); side = Vector((d.y, -d.x, 0))
    cam.location = p - d * back + Vector((0, 0, h)) + side * lat
    q, _ = at(s + ahead); look = q + Vector((0, 0, lh))
    cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler(); cd.lens = lens
    sc.render.filepath = rf"{sys.argv[sys.argv.index('--')+1 and 0] if False else ''}" + rf"K:\GGGame\STRATA_Desert_Real\renders\{tag}_{i}.png"
    bpy.ops.render.render(write_still=True)
