"""Original APEX FEINT AF-01 prototype. Run with Blender --background --python.
No external models, textures, logos, plugins or online generators are used.
Coordinates: X forward, Y width, Z up; glTF exporter converts Z-up to Y-up.
"""
import bpy
import math
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public' / 'assets'
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

def mat(name, color, metallic: float=0, rough=.35, glow: float=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Metallic'].default_value = metallic
    p.inputs['Roughness'].default_value = rough
    if glow:
        p.inputs['Emission Color'].default_value = (*color, 1)
        p.inputs['Emission Strength'].default_value = glow
    return m

paint = mat('Livery_blue', (.025, .32, .92), .52, .23)
carbon = mat('Carbon_graphite', (.018, .027, .038), .35, .37)
black = mat('Tyre_rubber', (.011, .015, .02), 0, .8)
glass = mat('Canopy_smoked', (.025, .095, .14), .72, .12)
white = mat('Ceramic_ivory', (.83, .91, .91), .32, .27)
accent = mat('Livery_accent', (1, .225, .105), .35, .3)
alloy = mat('Wheel_forged', (.18, .23, .28), .8, .26)
headlight = mat('Lamp_ice', (.65, .93, 1), .2, .15, 5)
rear = mat('Lamp_red', (1, .025, .009), .2, .15, 4)

def finish(obj, material, bevel: float=0):
    obj.data.materials.append(material)
    if bevel:
        mod = obj.modifiers.new('Manufactured radii', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
        mod = obj.modifiers.new('Weighted normals', 'WEIGHTED_NORMAL')
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj

def box(name, loc, scale, material, bevel=.04):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, material, bevel)

def shell(name, sections, material):
    # Longitudinal loft: each cross section forms a faceted rounded aero profile.
    verts = []
    for x, width, bottom, top in sections:
        for fy, fz in [(-.75,0), (-1,.25), (-1,.65), (-.70,1), (.70,1), (1,.65), (1,.25), (.75,0)]:
            verts.append((x, width*fy, bottom + (top-bottom)*fz))
    faces = [tuple(reversed(range(8)))]
    for j in range(len(sections)-1):
        for i in range(8):
            faces.append((j*8+i,j*8+(i+1)%8,(j+1)*8+(i+1)%8,(j+1)*8+i))
    faces.append(tuple((len(sections)-1)*8+i for i in range(8)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return finish(obj, material, .035)

box('Undertray_splitter', (0,0,.19), (5.45,2.14,.11), carbon, .045)
shell('Aero_monocoque', [(-2.5,.75,.22,.52),(-1.9,1.04,.23,.7),(-.7,.89,.23,.76),(.4,.72,.24,.63),(1.6,.88,.2,.48),(2.65,.83,.2,.35)], paint)
# Sculpted independent wheel-pod shoulders leave a dark undercut.
for side in [-1,1]:
    pod = shell('Rear_fender', [(-2.4,.28,.35,.64),(-1.85,.40,.38,.96),(-1.2,.39,.36,.95),(-.65,.25,.27,.68)], paint)
    pod.location.y = side*.83
    pod = shell('Front_fender', [(.55,.21,.26,.54),(1.15,.38,.34,.86),(1.85,.38,.33,.79),(2.55,.28,.21,.36)], paint)
    pod.location.y = side*.83
    box('Side_air_intake', (-.25,side*.86,.46), (1.2,.15,.25), carbon, .06)
    box('Ceramic_side_blade', (-.3,side*1.04,.29), (1.65,.08,.07), white, .025)
    box('Running_light', (2.43,side*.72,.41), (.11,.43,.055), headlight, .02)
    box('Tail_strip', (-2.47,side*.64,.57), (.06,.62,.045), rear, .015)
    box('Mirror_pylon', (.43,side*.65,.89), (.06,.42,.045), carbon, .015)
    box('Mirror_housing', (.43,side*.91,.91), (.22,.15,.1), paint, .04)
# Closed cockpit, narrow at the nose and long teardrop tail.
shell('Canopy', [(-1.37,.19,.64,.8),(-.9,.45,.68,1.24),(-.25,.45,.66,1.3),(.5,.31,.59,1.1),(.98,.13,.51,.63)], glass)
box('Canopy_spine', (-.23,0,1.275), (1.25,.085,.045), white, .02)
shell('Nose_ceramic_stripe', [(.8,.12,.58,.61),(1.4,.13,.47,.51),(2.58,.13,.33,.37)], white)
box('Rear_deck_accent', (-1.84,0,.733), (.8,.22,.035), accent, .012)
# Raised rear wing and fin are distinctive from production road cars.
for side in [-1,1]:
    box('Wing_swan_neck', (-1.96,side*.66,1.03), (.10,.055,.7), carbon, .02)
    box('Wing_endplate', (-2.13,side*1.12,1.31), (.68,.055,.31), paint, .025)
wing = box('Rear_aerofoil', (-2.1,0,1.31), (.64,2.24,.09), carbon, .035)
wing.rotation_euler.y = -.08
box('Wing_ivory_trailing_edge', (-2.39,0,1.31), (.065,2.15,.055), white, .01)
fin = shell('Dorsal_fin', [(-2.13,.027,.69,1.17),(-.95,.027,.73,1.19),(-.65,.027,.74,.98)], paint)
for x in [-1.57,1.48]:
    for side in [-1,1]:
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=.395, depth=.30, location=(x,side*.98,.40), rotation=(math.pi/2,0,0))
        finish(bpy.context.object, black, .025).name = 'Wheel_tyre'
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=.27, depth=.312, location=(x,side*.99,.40), rotation=(math.pi/2,0,0))
        finish(bpy.context.object, alloy, .015).name = 'Wheel_alloy'
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=.105, depth=.324, location=(x,side*.99,.40), rotation=(math.pi/2,0,0))
        finish(bpy.context.object, accent, .01).name = 'Wheel_hub'
        for angle in range(0,360,60):
            a = math.radians(angle)
            spoke = box('Wheel_spoke', (x+math.sin(a)*.14, side*1.155,.4+math.cos(a)*.14), (.055,.023,.24), carbon, .01)
            spoke.rotation_euler.y = a
# Geometric race-number plates: two parallel bars, original non-branded identity.
for y in [-.29,.29]:
    box('Deck_race_mark', (1.55,y,.496), (.47,.095,.025), accent, .01)

bpy.context.scene['provenance'] = 'Original procedural AF-01 by Hermes for APEX FEINT. No external assets.'
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'tools/art/af-01.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUT/'af-01.glb'), export_format='GLB', export_apply=True, export_yup=True, export_extras=True)
report = {'asset':'af-01.glb','objects':len(bpy.context.scene.objects),'source':'tools/art/build_prototype.py','provenance':'Original procedural geometry and materials. No third-party artwork.','forward':'+X','units':'metres','liveries':['blue (source)','coral (runtime paint material variant)']}
(OUT/'asset-manifest.json').write_text(json.dumps(report,indent=2))
print('APEX_ASSET_REPORT', json.dumps(report))
