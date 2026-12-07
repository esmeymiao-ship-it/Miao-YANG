"""Executed in an isolated Blender background process."""
import bpy, json, sys, math, random
from pathlib import Path
from mathutils import Vector
from math import pi
job=Path(sys.argv[sys.argv.index("--")+1])
spec=json.loads((job/"input.json").read_text(encoding="utf8"))
bpy.ops.wm.read_factory_settings(use_empty=True)
rng=random.Random(spec["seed"])
tag=spec["element"]
style=spec["style"]
settings={"factory":(18,.22,.54),"lowpoly":(6,.02,.85),"toon":(10,.04,.72),"ruin":(9,.35,.92)}
segments,metal,rough=settings[style]
def lin(c):return ((c+.055)/1.055)**2.4 if c>.04045 else c/12.92
def mat(name,hexcol):
    col=[int(hexcol[k:k+2],16)/255 for k in (0,2,4)]
    if style=="ruin":col=[.74*v+.26*b for v,b in zip(col,(.47,.34,.25))]
    if style=="toon":col=[min(1,round(v*3.5)/3.5) for v in col]
    m=bpy.data.materials.new(name);m.diffuse_color=(*map(lin,col),1)
    m.use_nodes=True;p=m.node_tree.nodes.get("Principled BSDF");p.inputs["Base Color"].default_value=m.diffuse_color
    p.inputs["Roughness"].default_value=rough;p.inputs["Metallic"].default_value=metal
    return m
def mesh_finish(name,scale,material):
    o=bpy.context.object;o.name=name;o.scale=scale;o.data.materials.append(material);return o
def box(n,p,s,m):
    bpy.ops.mesh.primitive_cube_add(size=2,location=p);return mesh_finish(n,s,m)
def orb(n,p,s,m):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1 if style=="lowpoly" else 2,radius=1,location=p)
    o=mesh_finish(n,s,m)
    for v in o.data.vertices:v.co*=rng.uniform(.9,1.1)
    return o
def rod(n,p,q,r,m,r2=None):
    a,b=Vector(p),Vector(q);v=b-a
    bpy.ops.mesh.primitive_cone_add(vertices=segments,radius1=r,radius2=r if r2 is None else r2,depth=v.length,location=(a+b)*.5)
    o=mesh_finish(n,(1,1,1),m);o.rotation_euler=v.to_track_quat('Z','Y').to_euler();return o
wood=mat("Bark","775947");leaf=mat("Foliage","648457");stone=mat("Stone","928982")
steel=mat("Frame","575c61");trim=mat("Accent","cc7148");glass=mat("Glass","648c93")
body=mat("Reference pigment",spec.get("color") or "93968a")
if spec["mode"]=="relief":
    w,h,rgb=spec['grid']['w'],spec['grid']['h'],spec['grid']['rgb']
    verts=[];faces=[];color_values=[];scale=2/max(w,h)
    if "mask" in spec['grid']:
        mask=spec['grid']['mask']
        # Build only cells inside the mask. Reuse corner vertices along the silhouette.
        corners={}
        def corner(x,z):
            key=(x,z)
            if key not in corners:
                samples=[rgb[b*w+a] for a in (x-1,x) for b in (z-1,z) if 0<=a<w and 0<=b<h and mask[b*w+a]]
                col=[sum(c[k] for c in samples)/len(samples) for k in range(3)]
                lift=.1+.3*(col[0]*.213+col[1]*.715+col[2]*.072)/255
                if style in ("lowpoly","toon"):lift=round(lift*16)/16
                if style=="ruin":lift*=1.35
                corners[key]=len(verts);verts.append(((x-w/2)*scale,-lift,(h-z)*scale))
                color_values.append(tuple(lin(v/255) for v in col)+(1,))
            return corners[key]
        for j in range(h):
            for i in range(w):
                if mask[j*w+i]:faces.append(tuple(corner(x,y) for x,y in ((i,j),(i,j+1),(i+1,j+1),(i+1,j))))
    else:
        for j in range(h):
            for i in range(w):
                r,g,b=rgb[j*w+i]
                y=(.2+.6*(r*.213+g*.715+b*.072)/255)*(.75 if style=="ruin" else .45)
                if style in ("lowpoly","toon"):y=round(y*12)/12
                verts.append(((i-(w-1)/2)*scale,-y,(h-1-j)*scale))
                color_values.append(tuple(lin(v/255) for v in (r,g,b))+(1,))
                if i and j:
                    k=j*w+i;faces.append((k-w-1,k-1,k,k-w))
    mesh=bpy.data.meshes.new("Reference relief");mesh.from_pydata(verts,[],faces);mesh.update()
    obj=bpy.data.objects.new("Screenshot relief",mesh);bpy.context.collection.objects.link(obj)
    attr=mesh.color_attributes.new(name="Color",type="FLOAT_COLOR",domain="POINT")
    for i,c in enumerate(color_values):attr.data[i].color=c
    m=mat("Reference colors","ffffff");vc=m.node_tree.nodes.new("ShaderNodeVertexColor");vc.layer_name="Color";m.node_tree.links.new(vc.outputs["Color"],m.node_tree.nodes["Principled BSDF"].inputs["Base Color"]);obj.data.materials.append(m)
    mod=obj.modifiers.new("Panel thickness","SOLIDIFY");mod.thickness=.06
    bpy.context.view_layer.objects.active=obj;bpy.ops.object.modifier_apply(modifier=mod.name)
elif tag in ("岩石","山体"):
    for i in range(5 if tag=="山体" else 3):
        s=rng.uniform(.5,1.05);o=orb("Rock",((i-1)*.58,rng.uniform(-.2,.2),s*.42),(s,.73*s,s*(1.05 if tag=="山体" else .65)),body);o.rotation_euler.z=rng.random()*pi
elif tag in ("树木","植被"):
    h=2.5 if tag=="树木" else .8
    rod("Trunk",(0,0,0),(0,0,h),h*.065,wood,h*.025)
    for i in range(7):
        a=i*2.4;z=h*(.38+.08*i);r=h*(.38-.035*i)
        p=(math.cos(a)*r,math.sin(a)*r,z+.25*h)
        rod("Branch",(0,0,z*.82),p,.035*h,wood,.012*h)
        orb("Crown",p,(.32*h,.29*h,.29*h),body if spec.get("color") else leaf)
elif tag in ("建筑","箱体"):
    big=tag=="建筑";z=1.6 if big else .56
    box("Shell",(0,0,z),(1.25,.85,z),body);box("Cap",(0,0,2*z+.06),(1.33,.91,.07),steel)
    for x in (-.9,-.3,.3,.9):
        if big:
            for y in (.78,1.66,2.52):box("Window",(x,-.854,y),(.19,.022,.24),glass)
        else:box("Frame",(x,-.855,z),(.045,.04,z),steel)
elif tag in ("桥梁","护栏","道路"):
    box("Deck",(0,0,.1),(2.4,.75 if tag!="护栏" else .19,.1),body)
    if tag=="道路":
        for x in (-1.6,0,1.6):box("Lane marking",(x,0,.205),(.42,.04,.005),trim)
    else:
        for y in ((-.7,.7) if tag=="桥梁" else (0,)):
            for x in (-2,-1,0,1,2):rod("Post",(x,y,.2),(x,y,.85),.06,steel)
            box("Rail",(0,y,.78),(2.3,.07,.12),body)
            if tag=="桥梁":
                for x in (-2,-1,0,1):rod("Diagonal",(x,y,.22),(x+1,y,.75),.04,steel)
elif tag in ("路牌","路灯"):
    rod("Pole",(0,0,0),(0,0,2.5),.07,steel)
    if tag=="路牌":
        box("Sign",(0,-.06,2.1),(.75,.06,.32),body)
        box("Stripe",(0,-.13,2.1),(.5,.018,.045),trim)
    else:
        rod("Arm",(0,0,2.48),(.7,0,2.66),.05,steel);box("Lamp",(.76,0,2.62),(.24,.14,.06),glass)
elif tag=="桶":
    rod("Drum",(0,0,0),(0,0,1.2),.45,body)
    for z in (.12,.6,1.08):rod("Band",(0,0,z),(0,0,z+.06),.465,steel)
elif tag=="车辆":
    box("Body",(0,0,.52),(1.32,.55,.2),body);box("Cabin",(-.12,0,.86),(.59,.46,.19),glass)
    for x in (-.86,.86):
        for y in (-.56,.56):rod("Wheel",(x,y-.10,.32),(x,y+.10,.32),.32,steel)
elif tag=="水面" or tag=="积雪":
    box("Surface",(0,0,.06),(1.6,1.2,.06),glass if tag=="水面" else body)
    for i in range(9):orb("Surface detail",(rng.uniform(-1.35,1.35),rng.uniform(-1,1),.12),(.25,.07,.035),body)
else:raise ValueError("请使用截图浮雕模式生成这个元素")
if spec["mode"]=="shape" and spec.get("region"):
    # Keep the object's family proportions while adapting its width to the reference crop.
    factor=max(.78,min(1.28,spec.get("aspect",1)**.25))
    for part in bpy.context.scene.objects:
        if part.type=="MESH":
            part.location.x*=factor
            part.scale.x*=factor
bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=str(job/"asset.blend"))
bpy.ops.export_scene.gltf(filepath=str(job/"asset.glb"),export_format="GLB")
# Lightweight viewport of the same Blender mesh, independent of third-party browser libraries.
verts=[];faces=[]
for obj in bpy.context.scene.objects:
    if obj.type!="MESH":continue
    m=obj.data;start=len(verts)
    verts.extend([list(obj.matrix_world@v.co) for v in m.vertices])
    m.calc_loop_triangles();mcol=m.color_attributes.active_color
    for tri in m.loop_triangles:
        material=obj.material_slots[tri.material_index].material
        c=material.diffuse_color[:3]
        if mcol and mcol.domain=="POINT":c=mcol.data[tri.vertices[0]].color[:3]
        srgb=[min(255,max(0,round(255*(1.055*(max(v,0)**(1/2.4))-.055)))) for v in c]
        faces.append([*[int(v)+start for v in tri.vertices],*srgb])
(job/"preview.json").write_text(json.dumps({"v":verts,"f":faces},separators=(",",":")),encoding="utf8")
