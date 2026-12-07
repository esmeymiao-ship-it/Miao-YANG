# STRATA · 暗河 Dark River — realistic rebuild (A+C pipeline)
# Builds STRATA_River_Real.blend: a basalt river cavern around route s 0..300.
# Blender coords: route runs from y=-326 (s=0) to y=-40 (s=288), water level W.
import bpy, bmesh, math, random, os, json
import numpy as np
from mathutils import Vector, Matrix, noise

ROOT = r"K:\GGGame\STRATA_River_Real"
SRC = r"K:\GGGame\Map\STRATA_Decorated_Track.blend"
W = -3.15                     # water level (route deck is -3.2: the bike skims the surface)
rng = random.Random(7)

bpy.ops.wm.read_homefile(use_empty=True)
sc = bpy.context.scene
def coll(name):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in sc.collection.children: sc.collection.children.link(c)
    return c
C_CAVE, C_BASALT, C_ARCH, C_LIGHT, C_ROCK, C_MARK = [coll(n) for n in ("R2 Cave", "R2 Basalt", "R2 Architecture", "R2 Lighting", "R2 Rocks", "R2 Markers")]

# ---------------------------------------------------------------- route (for placement)
with bpy.data.libraries.load(SRC, link=False) as (src, dst):
    dst.objects = [n for n in src.objects if n == "ROUTE · 主线"]
route = None
for o in dst.objects:
    if o is None: continue
    if o.name.startswith("ROUTE"): route = o; C_MARK.objects.link(o); o.hide_render = True; o["no_export"] = 1
    else: C_ARCH.objects.link(o)
pts = [route.matrix_world @ Vector(p.co[:3]) for p in route.data.splines[0].points]
acc = [0.0]
for i in range(1, len(pts)): acc.append(acc[-1] + (pts[i] - pts[i - 1]).length)
def at(s):
    for i in range(1, len(acc)):
        if acc[i] >= s:
            t = (s - acc[i - 1]) / max(1e-6, acc[i] - acc[i - 1]); return pts[i - 1].lerp(pts[i], t)
    return pts[-1]
# centre-line x as a function of y (route is monotonic in y here)
ys = np.array([at(s).y for s in range(0, 320)]); xs = np.array([at(s).x for s in range(0, 320)]); zs = np.array([at(s).z for s in range(0, 320)])
def rz(y): return float(np.interp(y, ys, zs))
def cx(y):
    if y < ys[0]: return float(xs[0])
    if y > ys[-1]: return float(xs[-1])
    return float(np.interp(y, ys, xs))

def smooth(a, b, x): t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def fbm(p, oct=4):
    v, a, f = 0.0, 1.0, 1.0
    for _ in range(oct): v += a * noise.noise(p * f); a *= 0.5; f *= 2.03
    return v

# ---------------------------------------------------------------- cave shell
Y0, Y1 = -362.0, -46.0
def half_profile(y):
    """right half of the cross-section (local x >= 0), bottom to crown, plus the bank edge"""
    n = noise.noise(Vector((y * 0.021, 3.1, 0.0)))
    hw = 26.0 + 5.0 * n                                    # half-width of open water
    bw = 6.0 + 4.0 * noise.noise(Vector((y * 0.035, 8.7, 0)))   # bank / basalt shelf
    H = 30.0 + 6.0 * noise.noise(Vector((y * 0.017, 1.3, 0)))
    mouth = smooth(-118, -50, y)                           # flares open into the desert hall
    hw += 10 * mouth; bw += 18 * mouth; H += 38 * mouth
    end = smooth(Y0 + 2, Y0 + 30, y)                       # closes into a rounded dead end behind the start
    # the river bed climbs out with the road to the desert floor: from s~210 the floor is the road surface
    bl = smooth(-112, -96, y); fz = (W - 5) * (1 - bl) + (rz(y) - 0.06) * bl
    R = hw + bw
    cp = [(0, fz), (hw - 3, fz + 0.1 * bl), (hw, max(W - 0.8, fz + 0.4 * bl)), (hw + bw * 0.5, max(W + 0.2, fz + 0.9 * bl)), (R, max(W + 1.6, fz + 1.8 * bl)), (R + 2.5, W + 6), (R + 3.5, W + 13),
          (R + 2.0, W + 20), (R - 3.0, W + H * 0.82), (R * 0.55, W + H - 2.5), (0, W + H)]
    # closing the dead end: pull everything towards a point up the back wall
    cp = [(x * (0.08 + 0.92 * end), W + 10 + (z - W - 10) * (0.15 + 0.85 * end)) for x, z in cp]
    return cp, hw, bw, H

def resample(cp, n):
    P = [Vector((x, z, 0)) for x, z in cp]
    out = []
    for i in range(n):
        u = i / (n - 1) * (len(P) - 1); k = min(int(u), len(P) - 2); t = u - k
        p0, p1, p2, p3 = P[max(k - 1, 0)], P[k], P[k + 1], P[min(k + 2, len(P) - 1)]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return out

NS, STEP = 64, 1.0                                         # points per half profile, station spacing (m)
stations = np.arange(Y0, Y1 + 0.01, STEP)
bm = bmesh.new(); grid = []
for y in stations:
    cp, hw, bw, H = half_profile(y)
    half = resample(cp, NS)
    ring = [Vector((-p.x, p.y, 0)) for p in reversed(half[1:])] + half[:-1]   # closed loop: left crown -> floor -> right side
    c = cx(y); row = []
    for j, p in enumerate(ring):
        # profile normal (2D) for displacement
        a = ring[(j - 1) % len(ring)]; b = ring[(j + 1) % len(ring)]
        t2 = (b - a).normalized(); nrm = Vector((t2.y, -t2.x, 0))         # points into the rock for a left->right, bottom-up profile
        wp = Vector((c + p.x, y, p.y))
        q = wp * 0.045
        d = 2.6 * fbm(q, 4) + 0.9 * noise.noise(wp * 0.16) + 0.25 * noise.noise(wp * 0.55)
        d += 0.45 * math.sin(p.y * 1.7 + 2.0 * noise.noise(wp * 0.05)) * (1 - smooth(W + 12, W + 20, p.y))     # strata bands on the walls
        if p.y < W + 0.5: d *= 0.3
        d *= min(1.0, abs(p.x) / 6.0 + (0.0 if p.y > W + 12 else 1.0))     # no displacement right at the crown seam
        v = bm.verts.new((wp.x - nrm.x * d, wp.y, wp.z - nrm.y * d))
        row.append(v)
    grid.append(row)
for i in range(len(grid) - 1):
    L_ = len(grid[i])
    for j in range(L_):
        bm.faces.new((grid[i][j], grid[i][(j + 1) % L_], grid[i + 1][(j + 1) % L_], grid[i + 1][j]))
bm.normal_update()
mid = len(grid) // 2; fl = [f for f in grid[mid][len(grid[mid]) // 2].link_faces]
if fl and fl[0].normal.z < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
me = bpy.data.meshes.new("Cave shell"); bm.to_mesh(me); bm.free()
cave = bpy.data.objects.new("Cave shell", me); C_CAVE.objects.link(cave)
for p in me.polygons: p.use_smooth = True

# ---------------------------------------------------------------- columnar basalt on both banks
def hexprism(bm, x, y, z0, z1, r, rot, tilt):
    top, bot = [], []
    nx, ny = tilt
    for k in range(6):
        a = rot + k * math.pi / 3
        px, py = x + r * math.cos(a), y + r * math.sin(a)
        bot.append(bm.verts.new((px, py, z0)))
        top.append(bm.verts.new((px, py, z1 + nx * (px - x) + ny * (py - y))))
    ctr = bm.verts.new((x, y, z1 + 0.03))
    for k in range(6):
        k2 = (k + 1) % 6
        bm.faces.new((bot[k], bot[k2], top[k2], top[k]))
        bm.faces.new((top[k], top[k2], ctr))

basalt_tops = []        # for glow plants / mushrooms in the web
CLIFFS = [(-1, 55, 112), (1, 148, 214), (-1, 222, 258), (1, 30, 52)]     # (side, s0, s1): stretches where the columns rise into cliffs
def cliff(y, side):
    v = 0.0
    for sd, s0, s1 in CLIFFS:
        if sd != side: continue
        a, b = at(s0).y, at(s1).y
        v = max(v, smooth(a, a + 3, y) * (1 - smooth(b - 3, b, y)))
    return v
bmb = bmesh.new(); count = 0
for side in (-1, 1):
    sp = 1.32
    for iy, y in enumerate(np.arange(Y0 + 26, Y1 - 6, sp * 0.866)):
        cp, hw, bw, H = half_profile(y); c = cx(y)
        off = (iy % 2) * sp * 0.5
        for ix in range(0, 40):
            d = hw - 3.0 + ix * sp + off                    # distance from the centre line
            if d > hw + bw + 3.5: break
            f = max(0.0, (d - hw) / max(1.0, bw))          # 0 at the water edge, 1 at the wall
            n1 = fbm(Vector((y * 0.018, side * 3.3, 0.0)), 3)
            n2 = noise.noise(Vector((y * 0.05, d * 0.05, side * 1.7)))
            cl = cliff(y, side)
            h = 0.3 + 2.0 * f + 1.5 * max(0.0, n1) + 0.5 * n2
            if cl > 0:   # a wall of columns: low terraces in front, a sheer cliff from mid-shelf back
                edge = 0.42 + 0.18 * noise.noise(Vector((y * 0.07, side * 4.4, 2.0)))
                h += cl * smooth(edge - 0.04, edge + 0.04, f) * (8.0 + 5.0 * noise.noise(Vector((y * 0.11, d * 0.2, side))) + 3.0 * f)
            if d < hw:                                      # shallows: only clusters of stepping stones
                if noise.noise(Vector((y * 0.09, side * 2.1, 0.5))) < 0.3: continue
                h = rng.uniform(-0.3, 0.25)
            if rng.random() < 0.02: continue
            top = W + h + rng.uniform(-0.1, 0.1)
            x = c + side * (d + rng.uniform(-0.08, 0.08)); yy = y + rng.uniform(-0.08, 0.08)
            r = sp * 0.5 * rng.uniform(0.9, 0.97)
            hexprism(bmb, x, yy, W - 4.0, top, r, rng.uniform(-0.12, 0.12), (rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04)))
            count += 1
            if top > W + 0.15: basalt_tops.append((x, yy, top, side))
mb = bpy.data.meshes.new("Basalt columns"); bmb.to_mesh(mb); bmb.free()
basalt = bpy.data.objects.new("Basalt columns", mb); C_BASALT.objects.link(basalt)

# ---------------------------------------------------------------- aqueduct arcade crossing the river (ruined)
def box(name, loc, size, coll_, rot=(0, 0, 0)):
    bmx = bmesh.new(); bmesh.ops.create_cube(bmx, size=1.0)
    for v in bmx.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    mx = bpy.data.meshes.new(name); bmx.to_mesh(mx); bmx.free()
    o = bpy.data.objects.new(name, mx); coll_.objects.link(o); o.location = loc; o.rotation_euler = rot
    return o
def arch_span(name, xa, xb, y, z_spring, z_top, depth, coll_):
    """solid block between two piers with a semicircular opening underneath"""
    r = (xb - xa) / 2; xm = (xa + xb) / 2
    outline = [(xa, z_spring), (xa, z_top), (xb, z_top), (xb, z_spring)]
    for k in range(1, 16):
        a = k / 16 * math.pi
        outline.append((xm + r * math.cos(a), z_spring + r * 0.92 * math.sin(a)))
    bmx = bmesh.new()
    vs = [bmx.verts.new((x, y - depth / 2, z)) for x, z in outline]
    f = bmx.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bmx, geom=[f])
    for v in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]: v.co.y += depth
    bmesh.ops.recalc_face_normals(bmx, faces=bmx.faces[:])
    bmesh.ops.triangulate(bmx, faces=bmx.faces[:])
    mx = bpy.data.meshes.new(name); bmx.to_mesh(mx); bmx.free()
    o = bpy.data.objects.new(name, mx); coll_.objects.link(o); return o

aq_y = at(150).y; c = aq_c = cx(aq_y)
arc_parts = []
PX = (-40, -25, -10, 10, 25, 40)
for k, xo in enumerate(PX):
    arc_parts.append(box(f"Aqueduct pier.{k}", (c + xo, aq_y, W + 8.5), (3.4, 4.4, 27), C_ARCH))
    arc_parts.append(box(f"Aqueduct plinth.{k}", (c + xo, aq_y, W - 1.0), (4.6, 5.6, 3.0), C_ARCH))
    arc_parts.append(box(f"Aqueduct impost.{k}", (c + xo, aq_y, W + 15.2), (4.0, 5.0, 0.7), C_ARCH))
for k in range(len(PX) - 1):
    xa, xb = c + PX[k] + 1.7, c + PX[k + 1] - 1.7
    if k == 2:                     # the middle span has collapsed; stubs remain and the channel spills from both ends
        arc_parts.append(box("Aqueduct stub.L", (xa + 2.2, aq_y, W + 20.5), (4.4, 4.4, 4.0), C_ARCH, (0, 0.10, 0)))
        arc_parts.append(box("Aqueduct stub.R", (xb - 1.8, aq_y, W + 20.2), (3.6, 4.4, 4.0), C_ARCH, (0, -0.16, 0)))
        continue
    arc_parts.append(arch_span(f"Aqueduct arch.{k}", xa, xb, aq_y, W + 15.5, W + 22.5, 4.4, C_ARCH))
    arc_parts.append(box(f"Aqueduct channel.{k}", ((xa + xb) / 2, aq_y, W + 23.2), (xb - xa + 3.4, 4.8, 1.4), C_ARCH))
# fallen blocks from the collapsed span, half in the water
for k in range(5):
    arc_parts.append(box(f"Aqueduct rubble.{k}", (c + rng.uniform(-7, 7), aq_y + rng.uniform(-6, 6), W - 0.6), (rng.uniform(1.6, 3.4), rng.uniform(1.6, 4.4), rng.uniform(1.4, 2.6)), C_ARCH, (rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4), rng.uniform(0, 3))))

# monolith gate at s=60: two carved pillars, the lintel lies broken in the shallows
gy = at(62).y; gc = cx(gy)
for sx in (-1, 1):
    x = gc + sx * 12.5
    arc_parts.append(box(f"Gate plinth.{sx}", (x, gy, W - 0.2), (4.6, 4.6, 2.4), C_ARCH))
    arc_parts.append(box(f"Gate pillar.{sx}", (x, gy, W + 8.5), (2.6, 2.6, 15.5), C_ARCH))
    for b in (4.0, 9.5, 15.2):
        arc_parts.append(box(f"Gate band.{sx}", (x, gy, W + b), (3.0, 3.0, 0.45), C_ARCH))
    arc_parts.append(box(f"Gate cap.{sx}", (x, gy, W + 16.8), (3.6, 3.6, 1.0), C_ARCH))
arc_parts.append(box("Gate lintel (fallen)", (gc + 6, gy + 5, W - 0.3), (14, 2.4, 2.0), C_ARCH, (0.12, 0.25, 0.55)))

# shrine on the left bank at s~234: steps out of the water to a niche with lanterns
sy = at(234).y; sc_x = cx(sy); _, shw, sbw, _ = half_profile(sy)
bx = sc_x - (shw + sbw * 0.6)
for k in range(6):
    arc_parts.append(box(f"Shrine step.{k}", (bx + 3.0 - k * 0.9, sy, W - 0.3 + k * 0.35), (1.4, 8.0, 0.8 + k * 0.7), C_ARCH))
arc_parts.append(box("Shrine platform", (bx - 3.0, sy, W + 1.6), (5.0, 10.0, 1.2), C_ARCH))
arc_parts.append(box("Shrine back", (bx - 6.2, sy, W + 6.0), (1.6, 12.0, 10.0), C_ARCH))
arc_parts.append(box("Shrine lintel", (bx - 4.2, sy, W + 9.0), (5.4, 11.0, 1.2), C_ARCH))
for sy2 in (-4.2, 4.2):
    arc_parts.append(box("Shrine post", (bx - 2.0, sy + sy2, W + 4.6), (0.9, 0.9, 5.2), C_ARCH))
SHRINE_LAMPS = [(bx - 2.0, sy - 4.2, W + 7.5), (bx - 2.0, sy + 4.2, W + 7.5), (bx - 4.8, sy, W + 6.8)]

for o in arc_parts:   # chipped edges
    if o.name.startswith(("Aqueduct arch",)): continue
    m = o.modifiers.new("bevel", "BEVEL"); m.width = 0.12; m.segments = 2

# ---------------------------------------------------------------- materials (box-projected PBR, same scheme as the desert)
TEX = os.path.join(ROOT, "tex")
def pbr(name, tex, scale, tint=(1, 1, 1), rough=1.0, wet=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); bs = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bs.outputs[0], out.inputs[0])
    tc = nt.nodes.new("ShaderNodeTexCoord"); mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1 / scale,) * 3
    nt.links.new(tc.outputs["Object"], mp.inputs[0])
    def img(kind, non_color):
        p = os.path.join(TEX, tex, f"{tex}_{kind}_2k.jpg")
        if not os.path.exists(p): return None
        n = nt.nodes.new("ShaderNodeTexImage"); n.image = bpy.data.images.load(p, check_existing=True)
        n.projection = "BOX"; n.projection_blend = 0.3
        if non_color: n.image.colorspace_settings.name = "Non-Color"
        nt.links.new(mp.outputs[0], n.inputs[0]); return n
    d = img("diff", False)
    if d:
        mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs["Factor"].default_value = 1
        nt.links.new(d.outputs[0], mix.inputs[6]); mix.inputs[7].default_value = (*tint, 1)
        nt.links.new(mix.outputs[2], bs.inputs["Base Color"])
    r = img("rough", True)
    if r:
        mr = nt.nodes.new("ShaderNodeMath"); mr.operation = "MULTIPLY"; mr.inputs[1].default_value = rough
        nt.links.new(r.outputs[0], mr.inputs[0]); nt.links.new(mr.outputs[0], bs.inputs["Roughness"])
    n_ = img("nor", True)
    if n_:
        nm = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(n_.outputs[0], nm.inputs["Color"]); nt.links.new(nm.outputs[0], bs.inputs["Normal"])
    m["strata_tex"] = tex; m["strata_scale"] = scale; m["strata_tint"] = list(tint)
    return m
M_ROCK = pbr("R2 Cave rock", "dark_rock", 3.2, (0.62, 0.64, 0.7), 0.9)
M_BASALT = pbr("R2 Basalt", "dark_rock_02", 1.6, (0.55, 0.57, 0.62), 0.75)
M_ARCH = pbr("R2 Old stone", "mossy_stone_wall", 3.0, (0.5, 0.52, 0.5), 1.0)
M_BANK = pbr("R2 Wet pebbles", "low_tide_rocks", 2.0, (0.6, 0.62, 0.66), 0.7)
cave.data.materials.append(M_ROCK); basalt.data.materials.append(M_BASALT)
for o in C_ARCH.objects:
    if o.type == "MESH":
        o.data.materials.clear(); o.data.materials.append(M_ARCH)

# ---------------------------------------------------------------- scanned rocks, roots, driftwood
MOD = os.path.join(ROOT, "models")
lib = {}
def load_asset(name, target_tris=900):
    if name in lib: return lib[name]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MOD, name, name + ".gltf"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in new:
        for c in o.users_collection: c.objects.unlink(o)
    # some files hold a set of separate rocks: keep each as its own source
    srcs = []
    for o in meshes:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
        o.data = o.data.copy(); o.data.transform(mw); o.matrix_world = Matrix.Identity(4)
        vs = [v.co for v in o.data.vertices]
        cxy = Vector(((min(v.x for v in vs) + max(v.x for v in vs)) / 2, (min(v.y for v in vs) + max(v.y for v in vs)) / 2, min(v.z for v in vs)))
        o.data.transform(Matrix.Translation(-cxy))
        ext = [max(v[i] for v in vs) - min(v[i] for v in vs) for i in range(3)]
        if ext[2] < 0.12 * max(ext[0], ext[1]): continue          # skip ground cards / decals that ship with some sets
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        if tris > target_tris:
            dm = o.modifiers.new("dec", "DECIMATE"); dm.ratio = target_tris / tris
            sc.collection.objects.link(o); bpy.context.view_layer.update()          # must be in the scene to be evaluated
            dg = bpy.context.evaluated_depsgraph_get(); o.data = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear()
            sc.collection.objects.unlink(o)
        o.location = (0, 0, 0); o.rotation_euler = (0, 0, 0)
        srcs.append(o)
    srcs = [o for o in srcs if (lambda e: e[2] >= 0.12 * max(e[0], e[1]))([max(v.co[i] for v in o.data.vertices) - min(v.co[i] for v in o.data.vertices) for i in range(3)])]
    lib[name] = srcs; return srcs

def ground_z(x, y):
    """top of whatever is under (x, y): basalt, bank or cave floor"""
    hit, loc, *_ = sc.ray_cast(bpy.context.evaluated_depsgraph_get(), Vector((x, y, W + 14)), Vector((0, 0, -1)))
    return loc.z if hit else None

placed = []
def place(srcs, x, y, s=1.0, sink=0.15, rz=None, name=None):
    src = rng.choice(srcs)
    o = bpy.data.objects.new(name or src.name, src.data); C_ROCK.objects.link(o)
    o.rotation_euler = (rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), rz if rz is not None else rng.uniform(0, 6.283))
    o.scale = (s,) * 3
    z = ground_z(x, y)
    if z is None or z > W + 3.5: bpy.data.objects.remove(o); return None
    bb = [o.matrix_world @ Vector(v) for v in src.bound_box]
    o.location = (x, y, z - sink * s)
    bpy.context.view_layer.update()
    lo = min((o.matrix_world @ Vector(v)).z for v in src.bound_box)
    o.location.z += (z - sink * s) - lo
    placed.append(o); return o

rocks = load_asset("rock_moss_set_01", 450) + load_asset("rock_moss_set_02", 450) + load_asset("coast_rocks_01", 450) + load_asset("coast_rocks_05", 600)
big = load_asset("boulder_01", 900)
roots = load_asset("root_cluster_01", 700) + load_asset("root_cluster_02", 700) + load_asset("pine_roots", 700)
wood = load_asset("dead_tree_trunk_02", 900) + load_asset("tree_stump_01", 500)
bpy.context.view_layer.update()
for side in (-1, 1):
    for y in np.arange(Y0 + 32, Y1 - 10, 3.2):
        cp, hw, bw, H = half_profile(y); c = cx(y)
        if rng.random() < 0.7: place(rocks, c + side * (hw + rng.uniform(-1.5, bw * 0.6)), y + rng.uniform(-1, 1), rng.uniform(0.8, 2.2), 0.25)
        if rng.random() < 0.18: place(big, c + side * (hw + bw + rng.uniform(-1, 2)), y, rng.uniform(1.5, 3.2), 0.4)
        if rng.random() < 0.08: place(wood, c + side * (hw + rng.uniform(0, bw * 0.5)), y, rng.uniform(0.9, 1.3), 0.3, rz=rng.uniform(-0.6, 0.6) + (math.pi / 2 if rng.random() < 0.5 else 0))
        if rng.random() < 0.12: place(rocks, c + side * rng.uniform(hw - 8, hw - 2), y, rng.uniform(1.0, 2.6), 0.6)     # half-submerged
# hanging roots from the ceiling and over the wall tops
hang = []
for y in np.arange(Y0 + 30, Y1 - 12, 7.5):
    cp, hw, bw, H = half_profile(y); c = cx(y)
    for side in (-1, 1):
        if rng.random() < 0.55:
            x = c + side * rng.uniform(8, hw + bw); hit, loc, nrm, *_ = sc.ray_cast(bpy.context.evaluated_depsgraph_get(), Vector((x, y, W + 4)), Vector((0, 0, 1)))
            if hit:
                src = rng.choice(roots); o = bpy.data.objects.new("Hanging root", src.data); C_ROCK.objects.link(o)
                s = rng.uniform(1.6, 3.2); o.scale = (s, s, -s * rng.uniform(1.0, 1.6)); o.location = loc + Vector((0, 0, 0.3)); o.rotation_euler.z = rng.uniform(0, 6.28)
                placed.append(o); hang.append([x, y, loc.z])
for srcs in (rocks, big, roots, wood):
    for s_ in srcs:
        for m in s_.data.materials:
            if m: m["strata_keep"] = 1

# ---------------------------------------------------------------- lighting for the bake
def light(name, kind, loc, energy, color, size=0.3, rot=None, spot=None):
    ld = bpy.data.lights.new(name, kind); ld.energy = energy; ld.color = color
    if kind in ("POINT", "SPOT"): ld.shadow_soft_size = size
    if kind == "AREA": ld.shape = "RECTANGLE"; ld.size, ld.size_y = size
    if spot: ld.spot_size, ld.spot_blend = spot
    o = bpy.data.objects.new(name, ld); C_LIGHT.objects.link(o); o.location = loc
    o.visible_camera = False; o.visible_glossy = False
    if rot: o.rotation_euler = rot
    return o
w = bpy.data.worlds.new("R2 World"); sc.world = w; w.use_nodes = True
wn = w.node_tree.nodes; bg = next((n for n in wn if n.type == "BACKGROUND"), None) or wn.new("ShaderNodeBackground")
wo = next((n for n in wn if n.type == "OUTPUT_WORLD"), None) or wn.new("ShaderNodeOutputWorld"); w.node_tree.links.new(bg.outputs[0], wo.inputs[0])
bg.inputs[0].default_value = (0.03, 0.05, 0.08, 1); bg.inputs[1].default_value = 1.0
meta_lights = {"lanterns": [], "glow": [], "shafts": [], "falls": []}
# glow-worm ceiling: faint cyan points under the vault
for y in np.arange(Y0 + 20, Y1 - 20, 9.0):
    cp, hw, bw, H = half_profile(y); c = cx(y)
    for x in (-0.45, 0.0, 0.45):
        light("Glowworm sky", "POINT", (c + x * hw, y, W + H - 5), 1500, (0.35, 0.95, 1.0), 5.0)
# bioluminescent banks
for k, (x, y, z, side) in enumerate(basalt_tops[::90]):
    light("Bank glow", "POINT", (x, y, z + 0.6), 55, (0.2, 1.0, 0.9), 0.8); meta_lights["glow"].append([x, y, z])
# sodium lanterns on the aqueduct piers, the gate pillars and at the shrine
for o in [o for o in C_ARCH.objects if o.name.startswith(("Aqueduct pier", "Gate pillar"))]:
    bbm = [o.matrix_world @ Vector(v) for v in o.bound_box]
    ctr = sum(bbm, Vector()) / 8; side = 1 if ctr.x > cx(ctr.y) else -1
    if abs(ctr.x - cx(ctr.y)) > 30: continue
    half_w = (max(v.x for v in bbm) - min(v.x for v in bbm)) * 0.5
    for dy in ((-2.6, 2.6) if o.name.startswith("Aqueduct") else (0,)):
        p = Vector((ctr.x - side * (half_w + 1.3), ctr.y + dy, W + 6.5))
        light("Lantern", "POINT", p, 260, (1.0, 0.5, 0.18), 0.2); meta_lights["lanterns"].append(list(p))
for p in SHRINE_LAMPS:
    light("Lantern", "POINT", p, 220, (1.0, 0.5, 0.18), 0.2); meta_lights["lanterns"].append(list(p))
# skylight fissures: cold moonlight falling into the river
for s in (88, 205):
    p = at(s); cp, hw, bw, H = half_profile(p.y)
    o = light("Fissure", "AREA", (p.x + 6, p.y, W + H - 5), 9000, (0.66, 0.8, 1.0), (4.0, 22.0)); meta_lights["shafts"].append([p.x + 6, p.y, W + H - 5, 4.0, 22.0])
# light spilling in from the desert hall at the mouth
light("Mouth", "AREA", (cx(-52), -50, W + 22), 22000, (1.0, 0.82, 0.62), (70, 40), rot=(math.radians(-90), 0, 0))
# the source: daylight pouring down the back wall with the waterfall
light("Source", "AREA", (cx(Y0 + 18) + 4, Y0 + 16, W + 26), 14000, (0.75, 0.88, 1.0), (6, 6))
meta_lights["falls"] = [[cx(Y0 + 14) + 4, Y0 + 14, W + 24, W, 7.0], [aq_c - 6.5, aq_y, W + 22, W, 3.0], [aq_c + 6.8, aq_y, W + 21.5, W, 2.4]]

# ---------------------------------------------------------------- web markers
meta = {"W": W, "basalt_tops": [[round(v, 2) for v in t[:3]] for t in basalt_tops[::4]], "hang": hang, **meta_lights}
json.dump(meta, open(os.path.join(ROOT, "river_layout.json"), "w"))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "STRATA_River_Real.blend"))
print("[river] built", count, "columns,", len(placed), "assets", flush=True)
RESULT = {"rock_tris": sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in set(x for v in lib.values() for x in v)), "columns": count, "assets": len(placed), "cave_tris": len(me.polygons) * 2, "basalt_tris": len(mb.polygons)}
