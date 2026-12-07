# STRATA: turn the A0103 race-driver FBX into the motorcycle rider.
#   drop the car parts, fold helmet / visor / HANS into the skinned suit, real size (thigh 0.43 m),
#   face +X (Blender -Y = UE +Y right), pose onto the V01 (grips, pegs, tuck) with IK, apply that pose as the rest pose,
#   export rider_skel_ue.glb (Blender X fwd, -Y right, Z up  ->  UE pawn X fwd, Y right, Z up, cm).
import bpy, math, sys, json
from mathutils import Vector, Matrix
ARGS = json.loads(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else {}
J = {'pelvis': (-30, 0, 84), 'shoulders': (11, 0, 116), 'grip': (51, 30, 62), 'ankle': (-18, 17, 33), 'headpitch': -10}
J.update(ARGS)
cm = lambda x, y, z: Vector((x / 100.0, -y / 100.0, z / 100.0))      # pawn cm -> Blender m (Y flipped)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath='/home/claude/rider/A0103-racedriver.fbx')
O = bpy.data.objects
for n in ('belts', 'bucket_seat_pads', 'steering', 'Camera', 'Point', 'Point.001', 'peel'):
    if n in O: bpy.data.objects.remove(O[n], do_unlink=True)
arm = O['Armature.002']; suit = O['race_overall']
bpy.context.view_layer.update()
def only(*obs):
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
# every mesh to world space, the armature too (its rest pose is the suit's bind pose)
parts = [suit] + [O[n] for n in ('helmet', 'visior', 'owiewki', 'hans_device')]
for ob in parts:
    mw = ob.matrix_world.copy(); ob.parent = None; ob.matrix_world = mw
only(*parts); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
only(arm); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
# helmet parts + HANS become skinned parts of the suit (100 % head / spine3)
for n, bone, ratio in (('helmet', 'head', 1.0), ('visior', 'head', 1.0), ('owiewki', 'head', 0.4), ('hans_device', 'spine3', 0.2)):
    ob = O[n]
    if ratio < 1.0:
        m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = ratio
        only(ob); bpy.ops.object.modifier_apply(modifier='dec')
    g = ob.vertex_groups.new(name=bone); g.add(range(len(ob.data.vertices)), 1.0, 'REPLACE')
only(suit, O['helmet'], O['visior'], O['owiewki'], O['hans_device']); bpy.ops.object.join()
suit = bpy.context.view_layer.objects.active
for m in list(suit.modifiers): suit.modifiers.remove(m)
mod = suit.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
only(suit, arm); bpy.context.view_layer.objects.active = arm; bpy.ops.object.parent_set(type='OBJECT', keep_transform=True)

# ---- real size, facing +X, pelvis on the seat
th = (arm.data.bones['hip.L'].tail_local - arm.data.bones['hip.L'].head_local).length
S = 0.43 / th
print('scale', S, 'thigh units', th)
arm.rotation_euler = (0, 0, math.pi / 2); arm.scale = (S, S, S)
bpy.context.view_layer.update()
pel = arm.matrix_world @ arm.data.bones['spine1'].head_local
arm.location += cm(*J['pelvis']) - pel
bpy.context.view_layer.update()
only(arm, suit); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
only(arm)

# ---- pose with IK
bpy.ops.object.mode_set(mode='POSE')
def empty(name, loc):
    e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e); e.location = loc; return e
def ik(bone, target, chain, pole=None, pole_angle=0.0):
    c = arm.pose.bones[bone].constraints.new('IK'); c.target = target; c.chain_count = chain
    if pole: c.pole_target = pole; c.pole_angle = pole_angle
    return c
ik('spine3', empty('t_sh', cm(*J['shoulders'])), 3)
for s, side in ((1, 'R'), (-1, 'L')):      # pawn +Y is the rider's right
    g = J['grip']; a = J['ankle']
    ik('forearm.' + side, empty('t_wr' + side, cm(g[0] - 9, g[1] * s, g[2] + 1)), 2, empty('p_el' + side, cm(-10, 70 * s, 60)), math.radians(-90))
    ik('shin.' + side, empty('t_an' + side, cm(a[0], a[1] * s, a[2])), 2, empty('p_kn' + side, cm(90, 35 * s, 70)), math.radians(-90))
bpy.context.view_layer.update()
# bake the IK result into plain rotations
bpy.ops.pose.select_all(action='SELECT')
bpy.ops.pose.visual_transform_apply()
for pb in arm.pose.bones:
    for c in list(pb.constraints): pb.constraints.remove(c)
bpy.context.view_layer.update()
# neck / head: look down the road (head bone points up, tilted forward by headpitch)
def aim(bname, direction):
    pb = arm.pose.bones[bname]
    cur = (arm.matrix_world @ pb.tail - arm.matrix_world @ pb.head).normalized()
    q = cur.rotation_difference(direction.normalized())
    M = pb.matrix.copy(); loc = M.to_translation()
    R3 = q.to_matrix().to_4x4() @ Matrix(M.to_3x3()).to_4x4()
    R3.translation = loc; pb.matrix = R3; bpy.context.view_layer.update()
p = math.radians(J['headpitch'])
aim('neck', Vector((0.55, 0, 1)))
aim('head', Vector((math.sin(-p) * 0.4, 0, 1)))
for side in ('L', 'R'):
    aim('hand.' + side, Vector((1, 0, -0.25)))
    aim('foot.' + side, Vector((1, 0, -0.35)))
# fingers curl round the grips
for side in ('L', 'R'):
    for f in ('index', 'middle', 'pinky', 'pointer'):
        for k in (1, 2, 3):
            pb = arm.pose.bones[f'{f}{k}.{side}']; pb.rotation_mode = 'XYZ'; pb.rotation_euler.rotate_axis('X', math.radians(35))
bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')

# ---- the pose becomes the rest pose
bpy.context.view_layer.objects.active = suit
bpy.ops.object.modifier_apply(modifier='Armature')
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='OBJECT')
mod = suit.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
for e in [o for o in O if o.type == 'EMPTY']: bpy.data.objects.remove(e, do_unlink=True)
arm.name = 'RiderSkel'; suit.name = 'Rider'
def jp(b, end='head'): return [round(v * 100, 1) for v in (arm.matrix_world @ getattr(arm.data.bones[b], end + '_local'))]
print('JOINTS', {b: jp(b) for b in ('spine1', 'neck', 'head', 'hand.L', 'hand.R', 'foot.L', 'foot.R', 'shin.L')}, 'top', jp('head_end'))
mn = min((suit.matrix_world @ v.co).z for v in suit.data.vertices); mx = max((suit.matrix_world @ v.co).z for v in suit.data.vertices)
print('mesh z', round(mn, 3), round(mx, 3), 'verts', len(suit.data.vertices))
bpy.ops.export_scene.gltf(filepath=ARGS.get('out', '/home/claude/rider/rider_skel_ue.glb'), export_format='GLB', export_skins=True, export_animations=False, export_yup=True, export_apply=False)
bpy.ops.wm.save_as_mainfile(filepath='/home/claude/rider/rider_posed.blend')
