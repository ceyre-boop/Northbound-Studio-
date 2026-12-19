"""The room for Buddy's desk (desk.html): wall, desk, chair, shelf, lamp, keyboard, with the light baked in.

Run:  blender -b --python-exit-code 1 -P brand-src/desk/build_room.py -- <out dir> [samples]
Then: brand-src/desk/pack.sh compresses <out dir>/room.glb to brand/3d/desk.glb.

Everything is placed in Buddy's rig frame (js/home/buddy-model.js): metres, x to his left, y up, z toward the
visitor, his chair at the origin. P() turns that into Blender's z-up. Still things are baked (soft daylight, no
glow) and shown unlit; what moves (monitor head, mug) keeps plain materials and is lit live, like Buddy.
The sizes here are the ones js/desk-moves.js reaches for. Change them together.
"""
import bpy, math, os, sys
import numpy as np

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(ARGS[0]) if ARGS else '/tmp/desk'
SAMPLES = int(ARGS[1]) if len(ARGS) > 1 else 512
os.makedirs(OUT, exist_ok=True)

TOP = 0.80                      # desk top
WALL_Z = -1.15
ARM = (1.08, 0.42)              # the monitor's post, x and z
MON_Y = 1.235                   # middle of the screen
MUG = (-0.50, 0.62)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

def P(x, y, z): return (x, -z, y)
def lin(h):
    out = []
    for s in (16, 8, 0):
        c = ((h >> s) & 255) / 255
        out.append(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4)
    return (*out, 1)

def mat(name, hexcol, rough=.6, metal=0.0, vary=0.0, scale=30.0, stretch=(1, 1, 1)):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes['Principled BSDF']
    c = lin(hexcol)
    p.inputs['Base Color'].default_value = c
    p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal
    if vary:
        tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = stretch
        n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = 6; n.inputs['Distortion'].default_value = .6
        r = nt.nodes.new('ShaderNodeMapRange')
        r.inputs['From Min'].default_value = .3; r.inputs['From Max'].default_value = .7
        r.inputs['To Min'].default_value = 1 - vary; r.inputs['To Max'].default_value = 1 + vary
        v = nt.nodes.new('ShaderNodeVectorMath'); v.operation = 'SCALE'; v.inputs[0].default_value = c[:3]
        nt.links.new(tc.outputs['Object'], mp.inputs[0]); nt.links.new(mp.outputs[0], n.inputs['Vector'])
        nt.links.new(n.outputs['Fac'] if 'Fac' in n.outputs else n.outputs[0], r.inputs['Value'])
        nt.links.new(r.outputs[0], v.inputs['Scale']); nt.links.new(v.outputs[0], p.inputs['Base Color'])
    return m

WALL = mat('wall', 0xF2EDE6, .95)
WOOD = mat('wood', 0x4A342A, .55, vary=.26, scale=5, stretch=(.55, 7, 7))
INK = mat('ink', 0x2B2220, .5)
ROYAL = mat('royal', 0x2A3B86, .6)
PAPER = mat('paper', 0xEFE8DE, .8)
CREAM = mat('cream', 0xD9CDBD, .8)
CLAY = mat('clay', 0xA8705A, .85)
LEAF = mat('leaf', 0x4F6150, .7)
LEATHER = mat('leather', 0x7A5B49, .6, vary=.08, scale=40)
KEYCAP = mat('keycap', 0xE7DFD3, .6)

def finish(o, m, bevel=0.0, seg=3):
    o.data.materials.clear(); o.data.materials.append(m)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'
    for f in o.data.polygons: f.use_smooth = True
    n = o.modifiers.new('n', 'WEIGHTED_NORMAL'); n.keep_sharp = True
    return o

def box(name, at, size, m, bevel=.006, rot=(0, 0, 0)):
    """at: the middle, size: full (x, y, z), both in the rig frame."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=P(*at))
    o = bpy.context.object; o.name = name
    o.scale = (size[0], size[2], size[1]); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.rotation_euler = rot
    return finish(o, m, bevel)

def cyl(name, at, r, h, m, bevel=.003, verts=40, r2=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r if r2 is None else r2, depth=h, location=P(*at))
    o = bpy.context.object; o.name = name
    return finish(o, m, bevel, 2)

def rod(name, a, b, r, m):
    from mathutils import Vector
    a, b = Vector(P(*a)), Vector(P(*b)); d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=r, depth=d.length, location=(a + b) / 2)
    o = bpy.context.object; o.name = name; o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    return finish(o, m)

def plane(name, at, size, m, up=True):
    bpy.ops.mesh.primitive_plane_add(size=1, location=P(*at))
    o = bpy.context.object; o.name = name
    o.scale = (size[0], size[1], 1); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if not up: o.rotation_euler = (math.pi / 2, 0, 0); bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    o.data.materials.append(m)
    return o

# ---------------------------------------------------------------- the two big planes, each with its own picture
wall = plane('wall', (0.3, 1.6, WALL_Z), (9, 4), WALL, up=False)
desk = plane('desk', (0.3, TOP, 1.57), (8, 2.8), WOOD)        # his edge at z .17, ours under the camera

# ---------------------------------------------------------------- still props
S = []
# chair back, behind his shoulders
S.append(box('chair_back', (0, 1.02, -.36), (.66, .62, .09), LEATHER, .04))
S.append(box('chair_seat', (0, .44, -.06), (.62, .10, .60), LEATHER, .04))
S.append(box('chair_post', (0, .62, -.42), (.08, .7, .03), INK, .01))
# keyboard, in front of him
S.append(box('keyboard', (0, TOP + .011, .52), (.50, .022, .17), INK, .008))
for r in range(4):
    n = 13 if r < 3 else 7
    for k in range(n):
        wide = .034 if r < 3 else (.17 if k == 3 else .034)
        if r < 3: x = -.2235 + k * .03725
        else: x = [-.2235, -.186, -.149, 0, .149, .186, .2235][k]
        S.append(box(f'key{r}_{k}', (x, TOP + .026, .455 + r * .041), (wide - .004, .012, .034), ROYAL if (r, k) in ((0, 12), (3, 3)) else KEYCAP, .003))
# the monitor's foot and post (its head moves, below)
S.append(cyl('mon_foot', (ARM[0], TOP + .009, ARM[1]), .12, .018, INK, .005))
S.append(cyl('mon_post', (ARM[0], TOP + .22, ARM[1]), .018, .42, INK))
# lamp, far right
L = (1.78, .30)
S.append(cyl('lamp_foot', (L[0], TOP + .012, L[1]), .085, .024, ROYAL, .006))
S.append(rod('lamp_a', (L[0], TOP + .02, L[1]), (L[0] + .14, TOP + .42, L[1] - .04), .009, ROYAL))
S.append(rod('lamp_b', (L[0] + .14, TOP + .42, L[1] - .04), (L[0] - .13, TOP + .70, L[1] + .04), .009, ROYAL))
o = cyl('lamp_head', (L[0] - .18, TOP + .665, L[1] + .055), .095, .13, ROYAL, .004, r2=.035); o.rotation_euler = (0, math.radians(24), 0); S.append(o)
# two sheets and a pencil by his right hand
S.append(box('sheet1', (-.86, TOP + .003, .66), (.21, .003, .297), PAPER, 0, (0, 0, math.radians(9))))
S.append(box('sheet2', (-.89, TOP + .006, .64), (.21, .003, .297), PAPER, 0, (0, 0, math.radians(-4))))
S.append(rod('pencil', (-.95, TOP + .013, .72), (-.82, TOP + .013, .60), .005, ROYAL))
# shelf on the wall, up and to the right
SH = (1.50, 1.83)
S.append(box('shelf', (SH[0], SH[1], WALL_Z + .12), (1.15, .035, .24), WOOD, .005))
x = SH[0] - .50
for i, (w, h, m) in enumerate([(.045, .25, ROYAL), (.035, .22, CREAM), (.055, .27, INK), (.04, .23, CLAY), (.03, .25, PAPER), (.05, .21, ROYAL)]):
    S.append(box(f'book{i}', (x + w / 2, SH[1] + .018 + h / 2, WALL_Z + .11), (w - .003, h, .17), m, .004)); x += w
b = box('book_lean', (x + .055, SH[1] + .018 + .112, WALL_Z + .11), (.035, .23, .16), CREAM, .004, (0, math.radians(-16), 0)); S.append(b)
# plant at the shelf's far end
px = SH[0] + .36
S.append(cyl('pot', (px, SH[1] + .075, WALL_Z + .12), .052, .115, CLAY, .004, r2=.068))
rng = np.random.default_rng(4)
from mathutils import Vector
for i in range(15):
    a = i * 2.399; lean = .25 + .5 * rng.random(); ln_ = .15 + .11 * rng.random()
    d = Vector((math.cos(a) * lean, math.sin(a) * lean * .7, 1)).normalized()
    c = Vector(P(px, SH[1] + .12, WALL_Z + .13)) + d * ln_ * .5
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=1, location=c)
    o = bpy.context.object; o.name = f'leaf{i}'; o.scale = (.022, .006, ln_ * .5); o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    o.data.materials.append(LEAF); [setattr(f, 'use_smooth', True) for f in o.data.polygons]; S.append(o)

# ---------------------------------------------------------------- things that move, lit live
def empty_parent(name, at, kids):
    e = bpy.data.objects.new(name, None); e.location = P(*at); sc.collection.objects.link(e)
    bpy.context.view_layer.update()
    for k in kids:
        mw = k.matrix_world.copy(); k.parent = e; k.matrix_parent_inverse.identity(); k.matrix_world = mw
    return e
SHELL = mat('live_shell', 0x3A302C, .45)
MUGM = mat('live_mug', 0xEDE5DA, .5); MUGB = mat('live_band', 0x2A3B86, .55); COFFEE = mat('live_coffee', 0x3A241A, .3)
# The monitor faces +z (the visitor) at rest; the page turns monitor_head about its post.
W, H = 1.0, .625
shell = box('shell', (ARM[0], MON_Y, ARM[1] + .045), (W + .028, H + .028, .026), SHELL, .009)
back = box('shell_back', (ARM[0], MON_Y - .02, ARM[1] + .018), (.30, .20, .05), SHELL, .016)
neck = cyl('shell_neck', (ARM[0], MON_Y - .03, ARM[1]), .03, .10, SHELL)
scr = plane('screen', (ARM[0], MON_Y, ARM[1] + .0592), (W, H), mat('live_screen', 0xF2EDE6), up=False)
head = empty_parent('monitor_head', (ARM[0], MON_Y, ARM[1]), [shell, back, neck, scr])
mx, mz = MUG
bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=.043, depth=.105, location=P(mx, TOP + .0545, mz))
cup = finish(bpy.context.object, MUGM, .006); cup.name = 'cup'
band = cyl('band', (mx, TOP + .045, mz), .0436, .022, MUGB, 0)
cof = cyl('coffee', (mx, TOP + .1068, mz), .037, .001, COFFEE, 0)
bpy.ops.mesh.primitive_torus_add(major_radius=.027, minor_radius=.0065, major_segments=24, minor_segments=10, location=P(mx + .05, TOP + .055, mz), rotation=(math.pi / 2, 0, 0))
hnd = finish(bpy.context.object, MUGM); hnd.name = 'handle'
mug = empty_parent('mug', (mx, TOP, mz), [cup, band, cof, hnd])
MOVERS = [shell, back, neck, scr, cup, band, cof, hnd]

# ---------------------------------------------------------------- light: a big soft window, high and to our right
def area(name, at, to, size, power, col):
    d = bpy.data.lights.new(name, 'AREA'); d.shape = 'RECTANGLE'; d.size, d.size_y = size; d.energy = power; d.color = col
    o = bpy.data.objects.new(name, d); o.location = P(*at); sc.collection.objects.link(o)
    o.rotation_euler = (Vector(P(*to)) - o.location).to_track_quat('-Z', 'Y').to_euler()
area('window', (2.6, 3.9, 3.6), (0.2, .9, -.2), (2.2, 2.2), 150, (1, .955, .89))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1, .975, .94, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .85

# A rough stand-in for him, so the wall, chair and desk darken softly where he sits. Not exported.
G = [box('g_body', (0, .95, -.06), (.56, .66, .34), INK, .08), box('g_head', (0, 1.45, -.04), (.34, .30, .32), INK, .1), box('g_legs', (0, .6, .28), (.5, .16, .6), INK, .05)]

# ---------------------------------------------------------------- bake
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'; prefs.get_devices()
for d in prefs.devices: d.use = True
sc.cycles.device = 'GPU'; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
sc.view_settings.view_transform = 'Standard'
for o in MOVERS: o.hide_render = o.name in ('cup', 'band', 'cof', 'hnd', 'handle', 'coffee')   # the mug moves: no baked shadow
for o in (shell, back, neck, scr): o.hide_render = True

bpy.ops.object.select_all(action='DESELECT')
for o in S:
    o.select_set(True); bpy.context.view_layer.objects.active = o
bpy.ops.object.convert(target='MESH')
bpy.ops.object.join(); props = bpy.context.object; props.name = 'props'
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.002, area_weight=0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.pack_islands(margin=.002)
bpy.ops.object.mode_set(mode='OBJECT')

def bake(o, w, h, samples):
    img = bpy.data.images.new(o.name, w, h, float_buffer=True); img.colorspace_settings.name = 'Linear Rec.709'
    for sl in o.material_slots:
        nt = sl.material.node_tree; t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; nt.nodes.active = t
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    sc.cycles.samples = samples
    bpy.ops.object.bake(type='COMBINED', pass_filter={'DIRECT', 'INDIRECT', 'DIFFUSE', 'EMIT'}, margin=6, use_clear=True)
    a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a); return a.reshape(h, w, 4)[..., :3]

def srgb(a): a = np.clip(a, 0, 1); return np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)
def blur(a, n):
    for _ in range(n):
        p = np.pad(a, ((1, 1), (1, 1), (0, 0)), 'edge')
        a = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:] + 4 * a) / 8
    return a

def save(name, a):
    h, w = a.shape[:2]
    img = bpy.data.images.new(name + '_tex', w, h); img.colorspace_settings.name = 'sRGB'
    px_ = np.ones((h, w, 4), np.float32); px_[..., :3] = a
    img.pixels.foreach_set(px_.ravel()); img.filepath_raw = f'{OUT}/{name}.png'; img.file_format = 'PNG'; img.save()
    return img

PAPER_LIN = np.array(lin(0xF2EDE6)[:3])
tex = {}
a = blur(bake(wall, 1024, 512, SAMPLES), 3)
# The open wall is the page's paper, exactly: divide the light out by its own clear level, so only shade is left.
clear = np.percentile(a[200:500, 60:360], 60, axis=(0, 1)); print('wall clear level', clear)
# Grey, not tinted: the lamp and the desk throw faint colour on it that reads as a stain against the page.
shade = np.repeat(np.minimum((a / clear).mean(axis=2, keepdims=True), 1.0), 3, axis=2)
shade = np.where(shade > .97, 1.0, shade / .97)
far = np.linspace(0, 1, 1024)[None, :, None]; edge = np.clip(np.minimum(far, 1 - far) / .12, 0, 1)
shade = 1 - (1 - shade) * edge
tex['wall'] = save('wall', srgb(shade * PAPER_LIN))
a = bake(desk, 2048, 720, SAMPLES); print('desk mean srgb', srgb(a).mean(axis=(0, 1)) * 255)
tex['desk'] = save('desk', srgb(a))
a = bake(props, 1536, 1536, SAMPLES); tex['props'] = save('props', srgb(a))

# ---------------------------------------------------------------- export: baked things unlit
for name, o in (('wall', wall), ('desk', desk), ('props', props)):
    m = bpy.data.materials.new('baked_' + name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = tex[name]
    b = nt.nodes.new('ShaderNodeBackground'); out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(t.outputs[0], b.inputs[0]); nt.links.new(b.outputs[0], out.inputs[0])
    o.data.materials.clear(); o.data.materials.append(m)
    for f in o.data.polygons: f.material_index = 0
bpy.ops.object.select_all(action='DESELECT')
for o in [wall, desk, props, head, mug] + MOVERS: o.hide_render = False; o.select_set(True)
bpy.ops.export_scene.gltf(filepath=f'{OUT}/room.glb', export_format='GLB', use_selection=True, export_apply=True,
                          export_yup=True, export_image_format='AUTO', export_animations=False)
bpy.ops.wm.save_as_mainfile(filepath=f'{OUT}/room.blend')
print('OK', OUT)
