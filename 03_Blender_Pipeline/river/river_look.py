# look-dev renders of the river (Cycles) — args via globals: VIEWS, SAMPLES, TAG, EXPOSURE
import bpy, math, os
from mathutils import Vector
ROOT = r"K:\GGGame\STRATA_River_Real"
sc = bpy.context.scene
cp = bpy.context.preferences.addons["cycles"].preferences; cp.compute_device_type = "OPTIX"; cp.get_devices()
for d in cp.devices: d.use = d.type == "OPTIX"
sc.render.engine = "CYCLES"; sc.cycles.device = "GPU"; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True; sc.cycles.denoiser = "OPTIX"
sc.cycles.max_bounces = 4; sc.render.resolution_x, sc.render.resolution_y = 1280, 720
sc.view_settings.view_transform = "AgX"; sc.view_settings.exposure = EXPOSURE
W = -3.15
# temporary glossy water for look-dev only
wo = bpy.data.objects.get("LOOK water")
if not wo:
    me = bpy.data.meshes.new("LOOK water"); me.from_pydata([(-80, -370, W), (80, -370, W), (80, -40, W), (-80, -40, W)], [], [(0, 1, 2, 3)])
    wo = bpy.data.objects.new("LOOK water", me); sc.collection.objects.link(wo); wo["no_export"] = 1
    m = bpy.data.materials.new("LOOK water"); m.use_nodes = True; nt = m.node_tree; bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = (0.004, 0.008, 0.012, 1); bs.inputs["Roughness"].default_value = 0.04
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 2.5; bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.05
    nt.links.new(nz.outputs[0], bump.inputs["Height"]); nt.links.new(bump.outputs[0], bs.inputs["Normal"])
    me.materials.append(m)
wo.hide_render = False
cam = bpy.data.objects.get("LOOK cam")
if not cam:
    cam = bpy.data.objects.new("LOOK cam", bpy.data.cameras.new("LOOK cam")); sc.collection.objects.link(cam)
sc.camera = cam
os.makedirs(os.path.join(ROOT, "renders"), exist_ok=True)
outs = []
for name, p, t, lens in VIEWS:
    cam.data.lens = lens; cam.location = Vector(p); cam.rotation_euler = (Vector(t) - Vector(p)).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(ROOT, "renders", f"{TAG}_{name}.png"); bpy.ops.render.render(write_still=True); outs.append(sc.render.filepath)
RESULT = outs
