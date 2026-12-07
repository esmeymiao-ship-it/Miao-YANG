# import the race-driver texture set (downsized, ORM-packed by rider tex pack) and build M_RacerPBR + one MI per set
import unreal, os, json
SRC = "K:/GGGame/STRATA_River_Real/ue_export/rider/tex2k"
DST = "/Game/Realms/Rider/Racer/Tex"
MDIR = "/Game/Realms/Rider/Racer/Mat"
SETS = ['suit_top', 'suit_bottom', 'belt', 'shoes', 'gloves', 'helmet', 'hans', 'pads']
at = unreal.AssetToolsHelpers.get_asset_tools()
EAL = unreal.EditorAssetLibrary
MEL = unreal.MaterialEditingLibrary
log = {}

tasks = []
for k in SETS:
    for c in ('BC', 'N', 'ORM'):
        t = unreal.AssetImportTask()
        t.filename = f"{SRC}/T_Racer_{k}_{c}.png"; t.destination_path = DST
        t.automated = True; t.replace_existing = True; t.save = False
        tasks.append(t)
at.import_asset_tasks(tasks)
tex = {}
for k in SETS:
    for c in ('BC', 'N', 'ORM'):
        a = EAL.load_asset(f"{DST}/T_Racer_{k}_{c}")
        if not a: log[f'{k}_{c}'] = 'MISSING'; continue
        if c == 'N':
            a.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_NORMALMAP)
            a.set_editor_property('srgb', False)
            a.set_editor_property('flip_green_channel', True)     # OpenGL normals
        elif c == 'ORM':
            a.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_MASKS)
            a.set_editor_property('srgb', False)
        a.set_editor_property('lod_group', unreal.TextureGroup.TEXTUREGROUP_CHARACTER)
        EAL.save_loaded_asset(a)
        tex[(k, c)] = a

# master material
mp = f"{MDIR}/M_RacerPBR"
if EAL.does_asset_exist(mp): EAL.delete_asset(mp)
m = at.create_asset("M_RacerPBR", MDIR, unreal.Material, unreal.MaterialFactoryNew())
m.set_editor_property('used_with_skeletal_mesh', True)
def tp(name, x, y, t, st):
    n = MEL.create_material_expression(m, unreal.MaterialExpressionTextureSampleParameter2D, x, y)
    n.set_editor_property('parameter_name', name); n.set_editor_property('texture', t); n.set_editor_property('sampler_type', st)
    return n
bc = tp('BaseColor', -900, -300, tex[('suit_top', 'BC')], unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
nn = tp('Normal', -900, 200, tex[('suit_top', 'N')], unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
orm = tp('ORM', -900, 600, tex[('suit_top', 'ORM')], unreal.MaterialSamplerType.SAMPLERTYPE_MASKS)
tint = MEL.create_material_expression(m, unreal.MaterialExpressionVectorParameter, -900, -600)
tint.set_editor_property('parameter_name', 'Tint'); tint.set_editor_property('default_value', unreal.LinearColor(1, 1, 1, 1))
mul = MEL.create_material_expression(m, unreal.MaterialExpressionMultiply, -500, -400)
MEL.connect_material_expressions(bc, 'RGB', mul, 'A'); MEL.connect_material_expressions(tint, '', mul, 'B')
MEL.connect_material_property(mul, '', unreal.MaterialProperty.MP_BASE_COLOR)
MEL.connect_material_property(nn, 'RGB', unreal.MaterialProperty.MP_NORMAL)
MEL.connect_material_property(orm, 'R', unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)
rs = MEL.create_material_expression(m, unreal.MaterialExpressionScalarParameter, -900, 950)
rs.set_editor_property('parameter_name', 'RoughScale'); rs.set_editor_property('default_value', 1.0)
rm = MEL.create_material_expression(m, unreal.MaterialExpressionMultiply, -500, 700)
MEL.connect_material_expressions(orm, 'G', rm, 'A'); MEL.connect_material_expressions(rs, '', rm, 'B')
MEL.connect_material_property(rm, '', unreal.MaterialProperty.MP_ROUGHNESS)
MEL.connect_material_property(orm, 'B', unreal.MaterialProperty.MP_METALLIC)
# hit flash like M_EnemyBody: emissive = Flash * white
fl = MEL.create_material_expression(m, unreal.MaterialExpressionScalarParameter, -900, 1150)
fl.set_editor_property('parameter_name', 'Flash'); fl.set_editor_property('default_value', 0.0)
MEL.connect_material_property(fl, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
MEL.recompile_material(m); EAL.save_loaded_asset(m)

for k in SETS:
    ip = f"{MDIR}/MI_Racer_{k}"
    if EAL.does_asset_exist(ip): EAL.delete_asset(ip)
    mi = at.create_asset(f"MI_Racer_{k}", MDIR, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    MEL.set_material_instance_parent(mi, m)
    MEL.set_material_instance_texture_parameter_value(mi, 'BaseColor', tex[(k, 'BC')])
    MEL.set_material_instance_texture_parameter_value(mi, 'Normal', tex[(k, 'N')])
    MEL.set_material_instance_texture_parameter_value(mi, 'ORM', tex[(k, 'ORM')])
    EAL.save_loaded_asset(mi)
    log[k] = 'ok'
EAL.save_directory(DST)
print(json.dumps(log))
