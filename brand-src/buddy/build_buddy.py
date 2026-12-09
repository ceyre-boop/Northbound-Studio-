"""Buddy (the artist's Robot_typeA), rebuilt for the website's live 3D hero.

There is no model file for him, only the artist's renders
(awesome.jpg, salute.jpg, thinking.jpg and Robot_typeA_1_0000.mp4, all front
views). This script rebuilds him from those as rigid low-poly armour: every
part is a convex, faceted hull with small chamfers, hung on one joint of the
site's rig. The back and sides are a best guess; nothing shows them.

Run it headless with Blender 4.5 (on a Mac, the binary is
Blender.app/Contents/MacOS/Blender):
  blender -b --python brand-src/buddy/build_buddy.py -- [--render DIR]
then compress it for the site:
  bunx --bun @gltf-transform/cli@4 meshopt brand-src/buddy/buddy.raw.glb brand/3d/buddy.glb
(--render DIR also writes preview PNGs, to compare against the stills.)

What js/home/buddy-model.js reads from the file:
  - one mesh node per (joint, material), named "joint|material", extras.joint
  - scenes[0].extras.buddy = { height, pivots, handTip, footTip, source }
js/home/hero-buddy.js finds these materials by name: eye_light (the glint in
his visor that follows the mouse and blinks) and glow_strip / core_light (the
light-blue lines and the chin light, which brighten on CTA hover).

Every coordinate below is in the site's space: metres, +Y up, +Z forward (he
faces +Z), +X his left (L), origin on the floor between his feet.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def opt(name, default=None):
    return ARGV[ARGV.index(name) + 1] if name in ARGV else default


HERE = os.path.dirname(os.path.abspath(__file__))
OUT = opt('--out', os.path.join(HERE, 'buddy.raw.glb'))
RENDER = opt('--render')

bpy.ops.wm.read_factory_settings(use_empty=True)


def V(x, y, z):
    return Vector((x, y, z))


def B(p):      # site -> Blender (Z up, facing -Y); the glTF exporter undoes it
    return Vector((p[0], -p[2], p[1]))


def S(b):      # Blender -> site
    return Vector((b[0], b[2], -b[1]))


def mx(p):     # his left -> his right
    return Vector((-p[0], p[1], p[2]))


def other(joint):
    return joint[:-2] + '_R' if joint.endswith('_L') else joint


# --- materials ------------------------------------------------------------------
# Picked off the renders (sampled from Robot_typeA_1_0000.mp4 and matched on
# the site's lights): matte painted royal-blue plates, a warm mid-grey body
# with a hint of plum, light-blue light. Emissive parts get a dark base so
# they read the same in any light.
def linear(hexv):
    out = []
    for shift in (16, 8, 0):
        c = ((hexv >> shift) & 255) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out


MATERIALS = {
    'armor_blue':  dict(base=0x1f2d6c, metal=0.05, rough=0.72),
    'armor_grey':  dict(base=0x433f45, metal=0.05, rough=0.8),
    'joint_dark':  dict(base=0x332f33, metal=0.1, rough=0.7),
    'trim_light':  dict(base=0x8a857e, metal=0.05, rough=0.75),
    'visor_glass': dict(base=0x0d1530, emit=0x9cbcff, metal=0.0, rough=0.3),
    'eye_light':   dict(base=0x121a30, emit=0xf1f5ff, metal=0.0, rough=0.3),
    'glow_strip':  dict(base=0x0d1530, emit=0x94b8ff, metal=0.0, rough=0.4),
    'core_light':  dict(base=0x1c2fa0, emit=0x2a46d6, metal=0.1, rough=0.35),
}
MAT = {}
for _name, _d in MATERIALS.items():
    _m = bpy.data.materials.new(_name)
    _m.use_nodes = True
    _p = _m.node_tree.nodes['Principled BSDF']
    _p.inputs['Base Color'].default_value = (*linear(_d['base']), 1)
    _p.inputs['Metallic'].default_value = _d['metal']
    _p.inputs['Roughness'].default_value = _d['rough']
    if 'emit' in _d:
        _p.inputs['Emission Color'].default_value = (*linear(_d['emit']), 1)
        _p.inputs['Emission Strength'].default_value = 1.0
    MAT[_name] = _m

# --- geometry helpers -----------------------------------------------------------
PARTS = {}     # (joint, material) -> bmesh, one exported mesh each


def put(joint, mat, bm):
    me = bpy.data.meshes.new('tmp')
    bm.to_mesh(me)
    bm.free()
    PARTS.setdefault((joint, mat), bmesh.new()).from_mesh(me)
    bpy.data.meshes.remove(me)


def hull(pts, bevel=0.0):
    """The convex hull of pts, coplanar triangles merged into flat facets,
    every edge chamfered by `bevel`."""
    bm = bmesh.new()
    for p in pts:
        bm.verts.new(B(p))
    res = bmesh.ops.convex_hull(bm, input=list(bm.verts))
    junk = list(dict.fromkeys(g for g in res['geom_interior'] + res['geom_unused'] if isinstance(g, bmesh.types.BMVert)))
    if junk:
        bmesh.ops.delete(bm, geom=junk, context='VERTS')
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.5), verts=list(bm.verts), edges=list(bm.edges))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, offset_type='OFFSET', segments=1,
                        profile=0.5, affect='EDGES', clamp_overlap=True)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def piece(joint, mat, pts, bevel=0.004):
    put(joint, mat, hull(pts, bevel))


def pair(joint, mat, pts, bevel=0.004):
    """A piece on his left (+X) and its mirror on his right."""
    put(joint, mat, hull(pts, bevel))
    put(other(joint), mat, hull([mx(p) for p in pts], bevel))


def sect(y, hw, zf, zb, cf=0.02, cb=0.02, x0=0.0):
    """An octagon at height y: half-width hw about x0, front at zf, back at zb,
    chamfered cf at the front corners and cb at the back."""
    return [V(x0 + hw - cf, y, zf), V(x0 + hw, y, zf - cf), V(x0 + hw, y, zb + cb), V(x0 + hw - cb, y, zb),
            V(x0 - hw + cb, y, zb), V(x0 - hw, y, zb + cb), V(x0 - hw, y, zf - cf), V(x0 - hw + cf, y, zf)]


def ring(c, r, n=8, axis='y'):
    """n points on a circle of radius r around c, perpendicular to axis."""
    out = []
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        u, v = math.cos(a) * r, math.sin(a) * r
        out.append(c + (V(u, 0, v) if axis == 'y' else V(0, u, v) if axis == 'x' else V(u, v, 0)))
    return out


def ball(c, r, n=8):
    c = Vector(c)
    return ring(c + V(0, -r * 0.7, 0), r * 0.7, n) + ring(c, r, n) + ring(c + V(0, r * 0.7, 0), r * 0.7, n)


def flat(shape, z0, z1, taper=0.85):
    """A plate facing +Z: 2D outline `shape` (x, y) at z0, a smaller copy at z1."""
    cx = sum(p[0] for p in shape) / len(shape)
    cy = sum(p[1] for p in shape) / len(shape)
    return ([V(x, y, z0) for x, y in shape] +
            [V(cx + (x - cx) * taper, cy + (y - cy) * taper, z1) for x, y in shape])


class Bone:
    """A frame along a limb, from A toward Bp: t metres along it, a outward
    (toward his side), f forward. Lets limb armour be written as sections."""

    def __init__(self, A, Bp, side=1):
        self.A, self.Bp = Vector(A), Vector(Bp)
        d = self.Bp - self.A
        self.len = d.length
        self.d = d.normalized()
        f = V(0, 0, 1)
        self.f = (f - self.d * f.dot(self.d)).normalized()
        lat = self.d.cross(self.f)
        self.l = lat if lat.x * side >= 0 else -lat

    def p(self, t, a=0.0, f=0.0):
        return self.A + self.d * t + self.l * a + self.f * f

    def sect(self, t, aout, ain, ff, fb, c=0.02):
        return [self.p(t, a, f) for a, f in (
            (aout - c, ff), (aout, ff - c), (aout, fb + c), (aout - c, fb),
            (ain + c, fb), (ain, fb + c), (ain, ff - c), (ain + c, ff))]


# --- decals: light lines and plates laid onto the armour ------------------------
def trees(*keys):
    return [BVHTree.FromBMesh(PARTS[k]) for k in keys if k in PARTS]


def hit(ts, o, d):
    best = None
    for t in ts:
        loc, nor, _i, dist = t.ray_cast(B(o), B(d).normalized())
        if loc is not None and (best is None or dist < best[2]):
            best = (S(loc), S(nor).normalized(), dist)
    return best


def strip(joint, ts, origins, d, w=0.012, th=0.0035, mat='glow_strip', mirror=True, ext=0.003):
    """A raised line through the points where rays from `origins` along `d`
    land on the surfaces `ts`."""
    hits = [h for h in (hit(ts, o, d) for o in origins) if h]
    if len(hits) < 2:
        print('[buddy] strip missed', joint, origins[0])
        return
    for (p0, n0, _), (p1, n1, _) in zip(hits, hits[1:]):
        n = (n0 + n1).normalized()
        a = (p1 - p0).normalized()
        q0, q1 = p0 - a * ext, p1 + a * ext
        sd = (p1 - p0).cross(n).normalized() * (w / 2)
        lo, hi = n * -0.002, n * th
        pts = [q + s + h for q in (q0, q1) for s in (sd, -sd) for h in (lo, hi)]
        put(joint, mat, hull(pts, 0))
        if mirror:
            put(other(joint), mat, hull([mx(p) for p in pts], 0))


def plate(joint, mat, ts, o, d, up, shape, th=0.012, taper=0.82, bevel=0.002, mirror=True, sink=0.004):
    """A plate of outline `shape` ((right, up) pairs) laid where a ray from o
    along d lands, `up` giving its upright direction."""
    h = hit(ts, o, d)
    if not h:
        print('[buddy] plate missed', joint, o)
        return
    p, n, _ = h
    u = Vector(up)
    u = (u - n * n.dot(u)).normalized()
    r = u.cross(n).normalized()
    pts = [p + r * a + u * b - n * sink for a, b in shape]
    pts += [p + (r * a + u * b) * taper + n * th for a, b in shape]
    put(joint, mat, hull(pts, bevel))
    if mirror:
        put(other(joint), mat, hull([mx(q) for q in pts], bevel))


# --- the rig ------------------------------------------------------------------
# Measured off the front video frame (Robot_typeA_1_0000.mp4, frame 1) at
# 0.003075 m per pixel, his head top at 2.26 m. The video crops him at the
# knees, so the legs below them and the feet are a guess.
P = {
    'pelvis':     V(0, 1.33, 0.0),
    'waist':      V(0, 1.45, -0.01),
    'chest':      V(0, 1.58, -0.01),
    'neck':       V(0, 1.98, -0.03),
    'head':       V(0, 2.03, -0.02),
    'shoulder_L': V(0.37, 1.915, -0.01),
    'elbow_L':    V(0.43, 1.495, -0.03),
    'wrist_L':    V(0.45, 1.08, 0.0),
    'hip_L':      V(0.145, 1.27, 0.0),
    'knee_L':     V(0.185, 0.70, 0.03),
    'ankle_L':    V(0.205, 0.11, -0.01),
}
for _k in list(P):
    if _k.endswith('_L'):
        P[_k[:-2] + '_R'] = mx(P[_k])
HAND = Bone(P['wrist_L'], P['wrist_L'] + V(0.004, -0.155, 0.02))
# His hands are big in the renders, as wide as two thirds of the forearm: the
# hand below is drawn at the old size and scaled up about the wrist.
HAND_SCALE = 1.3
HAND_TIP_L = P['wrist_L'] + (HAND.Bp - P['wrist_L']) * HAND_SCALE
FOOT_TIP_L = V(P['ankle_L'].x, 0.0, 0.02)


# --- head -----------------------------------------------------------------------
def coffin(hw, top, bot, ysh, ylo, hwlo=None):
    """The visor's outline: a short point at `top`, widest (hw) at ysh, sides
    narrowing a little down to ylo, then a long point down to `bot`."""
    hwlo = hw * 0.9 if hwlo is None else hwlo
    return [(0, top), (hw, ysh), (hwlo, ylo), (0, bot), (-hwlo, ylo), (-hw, ysh)]


def rim(joint, mat, outer, inner, z0, z1, bevel=0.0012):
    """A raised border: the band between two outlines, its front at z1."""
    n = len(outer)
    for i in range(n):
        j = (i + 1) % n
        quad = [outer[i], outer[j], inner[j], inner[i]]
        put(joint, mat, hull([V(x, y, z) for x, y in quad for z in (z0, z1)], bevel))


def build_head():
    J = 'head'
    # A boxy head, widest near the top, a flat top with chamfered corners and
    # a jaw that narrows to the neck.
    shell = (sect(2.0, 0.07, 0.06, -0.07, 0.02, 0.02) +
             sect(2.04, 0.098, 0.085, -0.1, 0.035, 0.03) +
             sect(2.21, 0.108, 0.094, -0.11, 0.04, 0.035) +
             sect(2.25, 0.1, 0.088, -0.1, 0.035, 0.03) +
             sect(2.266, 0.078, 0.072, -0.08, 0.02, 0.02))
    piece(J, 'armor_grey', shell, 0.006)
    # The raised face column the visor sits in, from the crown to the chin.
    face = [V(0, 2.276, 0.096), V(0.05, 2.262, 0.098), V(-0.05, 2.262, 0.098),
            V(0.054, 2.2, 0.108), V(-0.054, 2.2, 0.108), V(0.044, 2.03, 0.1), V(-0.044, 2.03, 0.1),
            V(0, 2.0, 0.09),
            V(0, 2.274, 0.05), V(0.05, 2.26, 0.05), V(-0.05, 2.26, 0.05), V(0.054, 2.03, 0.05), V(-0.054, 2.03, 0.05)]
    piece(J, 'armor_grey', face, 0.005)
    # Visor: pale blue glass recessed in a thick dark rim, and the glint
    # (eye_light) that hero-buddy.js slides about +-0.018 m and squashes to
    # blink. Pushed to the side it slips under the rim instead of over it.
    rim(J, 'joint_dark', coffin(0.045, 2.246, 2.046, 2.222, 2.124, 0.042),
        coffin(0.0285, 2.225, 2.077, 2.211, 2.131, 0.0265), 0.104, 0.123)
    piece(J, 'visor_glass', flat(coffin(0.03, 2.228, 2.072, 2.212, 2.13, 0.028), 0.108, 0.1155, 0.98), 0.001)
    piece(J, 'eye_light', flat(coffin(0.0095, 2.184, 2.128, 2.176, 2.146), 0.1155, 0.1195, 0.9), 0)
    # Chin light: a small blue block under the visor.
    piece(J, 'core_light', sect(2.038, 0.019, 0.106, 0.07, 0.008, 0.006) +
          sect(1.995, 0.017, 0.098, 0.066, 0.008, 0.006), 0.004)
    # Ear pods, each with a light line down its front.
    pod = ([V(0.095, y, z) for y, z in ((2.2, 0.03), (2.18, 0.05), (2.045, 0.05), (2.025, 0.03),
                                       (2.025, -0.06), (2.045, -0.08), (2.18, -0.08), (2.2, -0.06))] +
           [V(0.152, y, z) for y, z in ((2.188, 0.02), (2.17, 0.038), (2.055, 0.038), (2.037, 0.02),
                                       (2.037, -0.05), (2.055, -0.068), (2.17, -0.068), (2.188, -0.05))])
    pair(J, 'armor_blue', pod, 0.005)
    ts = trees((J, 'armor_blue'))
    strip(J, ts, [V(0.138, y, 1) for y in (2.06, 2.17)], V(0, 0, -1), w=0.009)
    # Antennas: two thin dark blades rising from behind the pods.
    ant = Bone(V(0.105, 2.15, -0.065), V(0.13, 2.33, -0.078))
    pair(J, 'joint_dark', ant.sect(0.0, 0.008, -0.008, 0.018, -0.018, 0.004) +
         ant.sect(ant.len, 0.004, -0.004, 0.01, -0.01, 0.002), 0.0015)


def build_neck():
    J = 'neck'
    c = V(0, 0, -0.025)
    piece(J, 'joint_dark', ring(c + V(0, 1.955, 0), 0.036) + ring(c + V(0, 2.03, 0), 0.034), 0.004)
    piece(J, 'joint_dark', ball(V(0, 2.03, -0.02), 0.045), 0.004)


# --- chest --------------------------------------------------------------------
def build_chest():
    J = 'chest'
    core = (sect(1.975, 0.16, 0.12, -0.15, 0.04, 0.05) +
            sect(1.94, 0.245, 0.15, -0.19, 0.05, 0.06) +
            sect(1.82, 0.255, 0.18, -0.2, 0.05, 0.06) +
            sect(1.70, 0.24, 0.18, -0.18, 0.05, 0.06) +
            sect(1.62, 0.19, 0.15, -0.15, 0.05, 0.05))
    piece(J, 'armor_blue', core, 0.008)
    # Upper chest plates either side of the collar notch.
    pec = [V(0.058, 1.975, 0.17), V(0.05, 1.845, 0.2), V(0.2, 1.978, 0.135), V(0.252, 1.94, 0.1),
           V(0.266, 1.85, 0.17), V(0.258, 1.765, 0.17), V(0.16, 1.742, 0.21), V(0.05, 1.752, 0.212),
           V(0.15, 1.86, 0.222),
           V(0.06, 1.97, 0.04), V(0.25, 1.94, 0.0), V(0.25, 1.75, 0.04), V(0.05, 1.75, 0.08)]
    pair(J, 'armor_blue', pec, 0.006)
    # Lower chest, across the middle.
    low = [V(s * x, y, z) for s in (1, -1) for x, y, z in (
        (0.245, 1.765, 0.185), (0.2, 1.62, 0.165), (0.1, 1.592, 0.172), (0.085, 1.70, 0.214),
        (0.245, 1.765, 0.0), (0.19, 1.6, 0.0))]
    piece(J, 'armor_blue', low, 0.006)
    # Dark flank plates under the chest's sides.
    pair(J, 'armor_grey', [V(0.15, 1.69, 0.16), V(0.235, 1.7, 0.12), V(0.225, 1.57, 0.1), V(0.15, 1.555, 0.13),
                           V(0.15, 1.69, -0.12), V(0.23, 1.7, -0.1), V(0.22, 1.57, -0.09), V(0.15, 1.555, -0.1)], 0.005)
    # Collar plate in the notch, and the light-blue U around it.
    collar = [V(s * x, y, z) for s in (1, -1) for x, y, z in (
        (0.056, 1.99, 0.16), (0.046, 1.85, 0.205), (0.056, 1.99, 0.04), (0.046, 1.85, 0.07))]
    piece(J, 'armor_grey', collar, 0.004)
    ts = trees((J, 'armor_grey'))
    u = [V(-0.045, 1.968, 1), V(-0.039, 1.862, 1), V(0.039, 1.862, 1), V(0.045, 1.968, 1)]
    strip(J, ts, u, V(0, 0, -1), w=0.011, mirror=False)
    # Studs, chevrons and vents on the blue.
    ts = trees((J, 'armor_blue'))
    plate(J, 'armor_grey', ts, V(0.123, 1.785, 1), V(0, 0, -1), V(0, 1, 0),
          [(-0.026, 0.022), (0.026, 0.022), (0.016, -0.024), (-0.016, -0.024)], th=0.022)
    strip(J, ts, [V(0.215, 1.757, 1), V(0.098, 1.688, 1)], V(0, 0, -1), w=0.017, th=0.004)
    plate(J, 'joint_dark', ts, V(0.2, 1.705, 1), V(0, 0, -1), V(0, 1, 0),
          [(-0.027, 0.045), (0.027, 0.045), (0.027, -0.045), (-0.027, -0.045)], th=0.002, taper=0.95, sink=0.012)
    for i in range(5):
        y = 1.738 - i * 0.017
        strip(J, ts, [V(0.18, y, 1), V(0.218, y, 1)], V(0, 0, -1), w=0.008, th=0.001)
    # Sternum plate hanging down the middle to a point.
    # (In the video it is as wide as his head and runs down into the belly.)
    piece(J, 'armor_grey', [V(0.07, 1.735, 0.215), V(-0.07, 1.735, 0.215), V(0.092, 1.66, 0.218), V(-0.092, 1.66, 0.218),
                            V(0.088, 1.5, 0.198), V(-0.088, 1.5, 0.198), V(0.05, 1.45, 0.185), V(-0.05, 1.45, 0.185),
                            V(0, 1.7, 0.24), V(0, 1.5, 0.21),
                            V(0.09, 1.72, 0.1), V(-0.09, 1.72, 0.1), V(0.08, 1.46, 0.1), V(-0.08, 1.46, 0.1)], 0.006)
    # Back plate and a low backpack (no render shows his back).
    piece(J, 'armor_grey', sect(1.93, 0.2, -0.12, -0.23, 0.03, 0.05) + sect(1.64, 0.17, -0.1, -0.2, 0.03, 0.05), 0.006)
    piece(J, 'joint_dark', sect(1.9, 0.12, -0.18, -0.27, 0.02, 0.04) + sect(1.7, 0.1, -0.16, -0.25, 0.02, 0.04), 0.005)
    # Back collar behind the neck, and the light trim plate at the neck's base.
    piece(J, 'armor_grey', sect(2.06, 0.095, -0.07, -0.15, 0.02, 0.03) + sect(1.95, 0.11, -0.06, -0.16, 0.02, 0.03), 0.005)
    piece(J, 'trim_light', sect(1.995, 0.068, 0.07, -0.06, 0.02, 0.02) + sect(1.968, 0.08, 0.08, -0.07, 0.02, 0.02), 0.004)
    pair(J, 'trim_light', [V(0.08, 1.988, 0.05), V(0.125, 1.982, 0.045), V(0.125, 1.962, 0.05), V(0.08, 1.962, 0.06),
                           V(0.08, 1.988, -0.04), V(0.125, 1.982, -0.035), V(0.125, 1.962, -0.04), V(0.08, 1.962, -0.05)], 0.003)


def build_waist():
    J = 'waist'
    piece(J, 'joint_dark', sect(1.6, 0.13, 0.1, -0.11, 0.03, 0.03) + sect(1.54, 0.125, 0.1, -0.105, 0.03, 0.03), 0.004)
    piece(J, 'armor_grey', sect(1.545, 0.142, 0.128, -0.12, 0.04, 0.035) + sect(1.48, 0.136, 0.122, -0.115, 0.04, 0.035), 0.005)
    piece(J, 'joint_dark', sect(1.485, 0.125, 0.105, -0.1, 0.03, 0.03) + sect(1.43, 0.13, 0.11, -0.1, 0.03, 0.03), 0.004)


def build_pelvis():
    J = 'pelvis'
    piece(J, 'joint_dark', sect(1.445, 0.16, 0.1, -0.12, 0.04, 0.04) + sect(1.29, 0.15, 0.09, -0.11, 0.04, 0.04), 0.005)
    # Codpiece: a blue shield ending in a V, a dark stripe down it, a tab below.
    piece(J, 'armor_blue', [V(s * x, y, z) for s in (1, -1) for x, y, z in (
        (0.076, 1.428, 0.15), (0.07, 1.25, 0.152), (0.045, 1.14, 0.132), (0.0, 1.078, 0.115), (0.0, 1.4, 0.172),
        (0.076, 1.428, 0.05), (0.06, 1.2, 0.05), (0.0, 1.1, 0.06))], 0.005)
    piece(J, 'armor_grey', [V(s * x, y, z) for s in (1, -1) for x, y, z in (
        (0.028, 1.432, 0.178), (0.021, 1.27, 0.172), (0.0, 1.245, 0.17),
        (0.028, 1.432, 0.12), (0.021, 1.27, 0.12))], 0.003)
    piece(J, 'armor_grey', [V(s * x, y, z) for s in (1, -1) for x, y, z in (
        (0.03, 1.16, 0.1), (0.0, 1.03, 0.09), (0.03, 1.16, 0.05), (0.0, 1.05, 0.05))], 0.003)
    # Tassets: tall dark plates beside the codpiece, blue plates outboard of
    # them with a light line.
    pair(J, 'armor_grey', [V(0.08, 1.445, 0.152), V(0.188, 1.44, 0.132), V(0.218, 1.08, 0.162), V(0.105, 1.07, 0.178),
                           V(0.142, 1.27, 0.185),
                           V(0.08, 1.445, 0.11), V(0.188, 1.44, 0.09), V(0.218, 1.08, 0.12), V(0.105, 1.07, 0.135)], 0.005)
    blue = [V(0.18, 1.415, 0.12), V(0.272, 1.385, 0.06), V(0.302, 1.14, 0.085), V(0.222, 1.12, 0.145),
            V(0.17, 1.4, 0.04), V(0.258, 1.37, -0.02), V(0.29, 1.15, 0.0), V(0.21, 1.13, 0.065)]
    pair(J, 'armor_blue', blue, 0.005)
    ts = trees((J, 'armor_blue'))
    strip(J, ts, [V(0.262 + 0.5, 1.37, 0.08 + 0.87), V(0.285 + 0.5, 1.165, 0.1 + 0.87)], V(-0.5, 0, -0.87), w=0.009)


# --- arms -------------------------------------------------------------------------
def build_arm():
    sh, el, wr = P['shoulder_L'], P['elbow_L'], P['wrist_L']
    # Pauldron: huge, three stacked blue plates above the shoulder, a light
    # line along the top edge. It rides the upper arm, as in the salute.
    J = 'shoulder_L'
    pair(J, 'joint_dark', ball(sh, 0.075), 0.005)
    # (Deep: in the video it comes down over the top of the upper arm, deepest
    # on the inside.)
    shell = [V(0.27, 2.0, 0.17), V(0.27, 2.0, -0.18), V(0.3, 1.76, 0.2), V(0.3, 1.76, -0.2),
             V(0.42, 2.045, 0.15), V(0.42, 2.045, -0.16), V(0.55, 2.04, 0.14), V(0.55, 2.04, -0.15),
             V(0.64, 1.985, 0.13), V(0.64, 1.985, -0.14), V(0.675, 1.88, 0.12), V(0.675, 1.88, -0.13),
             V(0.66, 1.82, 0.1), V(0.66, 1.82, -0.12), V(0.45, 1.94, 0.225), V(0.36, 1.86, 0.225),
             V(0.57, 1.92, 0.19), V(0.46, 1.73, 0.19), V(0.46, 1.73, -0.19), V(0.6, 1.79, 0.14)]
    pair(J, 'armor_blue', shell, 0.008)
    cap = [V(0.3, 2.005, 0.19), V(0.4, 2.062, 0.165), V(0.56, 2.058, 0.15), V(0.625, 2.0, 0.16),
           V(0.6, 1.955, 0.205), V(0.44, 1.958, 0.238), V(0.33, 1.92, 0.226),
           V(0.3, 2.005, 0.0), V(0.4, 2.062, 0.0), V(0.56, 2.058, 0.0), V(0.625, 2.0, 0.0)]
    pair(J, 'armor_blue', cap, 0.006)
    ts = trees((J, 'armor_blue'))
    strip(J, ts, [V(x, 1.948 - (x - 0.49) * 0.06, 1) for x in (0.49, 0.56, 0.625)], V(0, 0, -1), w=0.01)
    # Upper arm.
    up = Bone(sh, el)
    pair(J, 'armor_grey', up.sect(0.08, 0.11, -0.112, 0.11, -0.11, 0.04) + up.sect(0.3, 0.112, -0.1, 0.105, -0.105, 0.04) +
         up.sect(0.41, 0.085, -0.075, 0.085, -0.085, 0.03), 0.006)
    # Elbow and gauntlet: wide at the elbow, a light line down the outer edge,
    # two dark plates on the front.
    J = 'elbow_L'
    pair(J, 'joint_dark', ball(el, 0.068), 0.005)
    fo = Bone(el, wr)
    pair(J, 'armor_grey', [fo.p(t, a, f) for t, a, f in (
        (-0.07, 0.06, -0.06), (-0.07, -0.05, -0.06), (0.06, 0.07, -0.1), (0.06, -0.05, -0.1),
        (0.0, 0.08, 0.0), (0.0, -0.06, 0.0), (-0.03, 0.06, -0.11), (-0.03, -0.05, -0.11))], 0.005)
    pair(J, 'armor_blue', fo.sect(0.035, 0.115, -0.09, 0.11, -0.095, 0.04) + fo.sect(0.13, 0.122, -0.09, 0.115, -0.1, 0.04) +
         fo.sect(0.36, 0.085, -0.07, 0.085, -0.075, 0.03) + fo.sect(0.41, 0.075, -0.065, 0.075, -0.07, 0.028), 0.007)
    ts = trees((J, 'armor_blue'))
    strip(J, ts, [fo.p(t, 0.5, 0.45) for t in (0.07, 0.2, 0.35)], -(fo.l * 0.75 + fo.f * 0.66), w=0.01)
    plate(J, 'armor_grey', ts, fo.p(0.13, 0.02, 1), -fo.f, -fo.d,
          [(-0.045, 0.04), (0.045, 0.04), (0.045, -0.015), (0, -0.055), (-0.045, -0.015)], th=0.014)
    plate(J, 'armor_grey', ts, fo.p(0.32, 0.015, 1), -fo.f, -fo.d,
          [(-0.03, 0.028), (0.03, 0.028), (0.038, 0), (0.03, -0.028), (-0.03, -0.028), (-0.038, 0)], th=0.012)
    # Wrist and hand: a blocky palm, three-segment fingers curled toward it.
    J = 'wrist_L'

    def hpair(mat, pts, bevel):
        pair(J, mat, [wr + (p - wr) * HAND_SCALE for p in pts], bevel)
    pair(J, 'joint_dark', ring(wr + V(0, 0.01, 0), 0.042) + ring(wr + V(0, -0.025, 0), 0.04), 0.004)
    h = HAND
    hpair('armor_grey', h.sect(0.02, 0.03, -0.028, 0.048, -0.046, 0.012) + h.sect(0.088, 0.028, -0.03, 0.052, -0.05, 0.012), 0.004)
    for f0 in (0.036, 0.012, -0.012, -0.036):
        p = h.p(0.088, 0.0, f0)
        ang = 0.0
        for length, bend in ((0.04, 0.2), (0.032, 0.5), (0.026, 0.55)):
            ang += bend
            dirv = (h.d * math.cos(ang) - h.l * math.sin(ang)).normalized()
            side = h.l.cross(dirv).normalized() if abs(h.l.cross(dirv).length) > 1e-6 else h.f
            nrm = dirv.cross(side).normalized()
            q = p + dirv * length
            pts = [c + side * sf + nrm * sn for c in (p, q) for sf in (0.0105, -0.0105) for sn in (0.012, -0.012)]
            hpair('armor_grey', pts, 0.002)
            p = q - dirv * 0.004
    p = h.p(0.035, -0.022, 0.05)
    for length, dirv in ((0.042, (h.d * 0.55 + h.f * 0.6 - h.l * 0.25)), (0.032, (h.d * 0.7 + h.f * 0.2 - h.l * 0.6))):
        dirv = dirv.normalized()
        side = dirv.cross(h.l).normalized()
        nrm = dirv.cross(side).normalized()
        q = p + dirv * length
        pts = [c + side * sf + nrm * sn for c in (p, q) for sf in (0.012, -0.012) for sn in (0.012, -0.012)]
        hpair('armor_grey', pts, 0.002)
        p = q - dirv * 0.004


# --- legs -------------------------------------------------------------------------
def build_leg():
    hp, kn, an = P['hip_L'], P['knee_L'], P['ankle_L']
    J = 'hip_L'
    pair(J, 'joint_dark', ball(hp, 0.075), 0.005)
    th = Bone(hp, kn)
    pair(J, 'armor_grey', th.sect(0.06, 0.1, -0.085, 0.1, -0.1, 0.035) + th.sect(0.32, 0.1, -0.08, 0.105, -0.095, 0.035) +
         th.sect(0.54, 0.08, -0.07, 0.085, -0.08, 0.03), 0.006)
    # Upper thigh plate with a V-shaped lower edge, a blue plate on the outside.
    pair(J, 'armor_grey', [th.p(t, a, f) for t, a, f in (
        (0.12, -0.08, 0.112), (0.12, 0.095, 0.112), (0.3, 0.1, 0.118), (0.3, -0.075, 0.118), (0.37, 0.012, 0.122),
        (0.2, 0.01, 0.132), (0.12, -0.08, 0.06), (0.12, 0.095, 0.06), (0.32, 0.1, 0.06), (0.32, -0.075, 0.06))], 0.005)
    pair(J, 'armor_blue', [th.p(t, a, f) for t, a in ((0.24, 0.09), (0.5, 0.075), (0.24, 0.128), (0.5, 0.11))
                           for f in (0.075, -0.07)] + [th.p(0.37, 0.135, 0.0)], 0.005)
    J = 'knee_L'
    pair(J, 'joint_dark', ball(kn, 0.07), 0.005)
    sh = Bone(kn, an)
    pair(J, 'armor_grey', [sh.p(t, a, f) for t, a, f in (
        (-0.075, 0.07, 0.085), (-0.075, -0.07, 0.085), (0.05, 0.075, 0.11), (0.05, -0.075, 0.11), (0.11, 0.0, 0.105),
        (-0.02, 0.0, 0.135), (-0.075, 0.07, 0.03), (-0.075, -0.07, 0.03), (0.08, 0.07, 0.04), (0.08, -0.07, 0.04))], 0.005)
    pair(J, 'armor_grey', sh.sect(0.07, 0.085, -0.08, 0.095, -0.085, 0.03) + sh.sect(0.28, 0.09, -0.08, 0.095, -0.1, 0.035) +
         sh.sect(0.52, 0.065, -0.06, 0.07, -0.065, 0.025), 0.006)
    for a0, a1 in ((0.078, 0.108), (-0.074, -0.1)):
        pair(J, 'armor_blue', [sh.p(t, a, f) for t, a in ((0.1, a0), (0.42, a0 * 0.85), (0.12, a1), (0.4, a1 * 0.88))
                               for f in (0.07, -0.065)], 0.005)
    J = 'ankle_L'
    pair(J, 'joint_dark', ball(an, 0.055), 0.004)
    x = an.x
    pair(J, 'armor_grey', [V(x + s * w, y, z) for s in (1, -1) for w, y, z in (
        (0.06, 0.0, -0.1), (0.055, 0.085, -0.095), (0.072, 0.0, 0.05), (0.068, 0.12, 0.02), (0.07, 0.0, 0.17),
        (0.065, 0.06, 0.15))], 0.006)
    pair(J, 'armor_blue', [V(x + s * w, y, z) for s in (1, -1) for w, y, z in (
        (0.074, 0.0, 0.11), (0.07, 0.07, 0.1), (0.072, 0.0, 0.235), (0.066, 0.045, 0.225))], 0.006)


build_head()
build_neck()
build_chest()
build_waist()
build_pelvis()
build_arm()
build_leg()

# --- objects, rig data, export ------------------------------------------------
top = 0.0
for (joint, mat), bm in sorted(PARTS.items()):
    me = bpy.data.meshes.new(f'{joint}|{mat}')
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = False
    me.materials.append(MAT[mat])
    ob = bpy.data.objects.new(f'{joint}|{mat}', me)
    ob['joint'] = joint
    bpy.context.scene.collection.objects.link(ob)
    top = max(top, max(v.co.z for v in me.vertices))


def r4(v):
    return [round(float(c), 4) for c in v]


bpy.context.scene['buddy'] = {
    'height': round(top, 4),
    'pivots': {k: r4(v) for k, v in P.items()},
    'handTip': {'L': r4(HAND_TIP_L), 'R': r4(mx(HAND_TIP_L))},
    'footTip': {'L': r4(FOOT_TIP_L), 'R': r4(mx(FOOT_TIP_L))},
    'source': 'brand-src/buddy/build_buddy.py (Robot_typeA, rebuilt from the artist renders)',
}
tris = sum(len(o.data.polygons) for o in bpy.context.scene.objects)
print(f'[buddy] {len(PARTS)} meshes, {tris} faces, height {top:.3f}')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_extras=True, export_yup=True,
                          use_selection=False, export_apply=False, export_texcoords=False, export_normals=True,
                          export_materials='EXPORT', export_cameras=False, export_lights=False,
                          export_animations=False)
print('[buddy] wrote', OUT)

# --- preview renders (optional) ---------------------------------------------------
if RENDER:
    os.makedirs(RENDER, exist_ok=True)
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            continue
    if sc.render.engine == 'CYCLES':
        sc.cycles.samples = 24
    sc.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.16, 0.17, 0.2, 1)
    sc.world = world

    def sun(name, energy, color, rot):
        ld = bpy.data.lights.new(name, 'SUN')
        ld.energy, ld.color = energy, color
        lo = bpy.data.objects.new(name, ld)
        lo.rotation_euler = [math.radians(a) for a in rot]
        sc.collection.objects.link(lo)
    sun('key', 3.2, (1, 0.95, 0.9), (55, 0, 30))
    sun('fill', 1.2, (0.7, 0.75, 1), (70, 0, -50))
    sun('rim', 2.5, (0.6, 0.55, 1), (-60, 0, 160))

    cam_d = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam

    def shot(name, eye, look, ortho=None, lens=50, res=(1280, 720)):
        sc.render.resolution_x, sc.render.resolution_y = res
        cam.location = B(eye)
        d = (B(look) - B(eye))
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        if ortho:
            cam_d.type, cam_d.ortho_scale = 'ORTHO', ortho
        else:
            cam_d.type, cam_d.lens = 'PERSP', lens
        sc.render.filepath = os.path.join(RENDER, name + '.png')
        bpy.ops.render.render(write_still=True)

    # Same scale and framing as the video's frame 1 (1280x720, head top at row 195).
    shot('front', V(0, 1.753, 10), V(0, 1.753, 0), ortho=1280 * 0.003075)
    shot('three_quarter', V(3.4, 1.7, 3.4), V(0, 1.2, 0), lens=65, res=(900, 1100))
    shot('head', V(0.0, 2.12, 2.2), V(0, 2.1, 0), lens=85, res=(800, 800))
    shot('side', V(6, 1.3, 0), V(0, 1.2, 0), ortho=2.8, res=(800, 1000))
    print('[buddy] renders in', RENDER)
