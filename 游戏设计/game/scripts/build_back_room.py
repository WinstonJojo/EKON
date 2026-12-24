"""
Spacious underground central-bank vault hall behind the card table: models it, path-traces its light and bakes the result into textures.

    blender -b --factory-startup -P scripts/build_back_room.py -- --preview /tmp/room      (three light passes, EXR/PNG)
    blender -b --factory-startup -P scripts/build_back_room.py -- --bake public/assets/models [--samples 512]

Everything is original and procedural; no outside textures or models are used.

Coordinates below are the game's (x right, y up, z towards the camera). One metre is about 5.5 units: the scale
follows the seated dealer, while the vault hall itself is intentionally expansive and deep so walls and peripheral props
sink cleanly into darkened atmospheric shadow without crowding the foreground desk.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return ARGV[ARGV.index(name) + 1] if name in ARGV else default


M = 5.5
HALF_W, BACK, FRONT, FLOOR, CEIL = 24.0, -26.0, 14.0, -4.3, 9.8
VAULT_WALL_Z = -25.0
SEEN_FRONT = 12.0
ATLAS = 2048
OVERVIEW = (0.0, 3.58, 10.05)
# Every camera the game can use, to drop faces none of them can see
CAMERAS = [
    OVERVIEW, (0, 3.35, 8), (0.0, 3.70, 9.40), (-0.1, 1.66, 1.6), (-0.1, 1.68, 4.24),
    (-2.3, 3.4, 2.8), (-2.52, 3.1, 4.55), (-2.48, 2.78, 6.28), (-0.88, 3.75, 4.45),
    (0.48, 4.02, 6.2), (1.02, 7.65, 7.75), (0.64, 5.45, 0.21),
]
rng = random.Random(1946)
TAU = 2 * math.pi


def P(x, y, z):
    """Game coordinates to Blender's z-up ones."""
    return Vector((x, -z, y))


# ------------------------------------------------------------------------------------------------ materials
class Nodes:
    """Thin wrapper so a procedural material reads like an expression."""

    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.t = self.mat.node_tree
        self.t.nodes.clear()
        self.geo = self.t.nodes.new('ShaderNodeNewGeometry')
        self.pos = self.geo.outputs['Position']

    def link(self, value, socket):
        if hasattr(value, 'is_output') and value.is_output:
            self.t.links.new(value, socket)
        else:
            if isinstance(value, tuple) and len(value) == 3 and len(socket.default_value) == 4:
                value = (*value, 1.0)
            socket.default_value = value

    def math(self, op, a, b=0.0, clamp=False):
        n = self.t.nodes.new('ShaderNodeMath')
        n.operation = op
        n.use_clamp = clamp
        self.link(a, n.inputs[0])
        self.link(b, n.inputs[1])
        return n.outputs[0]

    def mul(self, a, b):
        return self.math('MULTIPLY', a, b)

    def add(self, a, b):
        return self.math('ADD', a, b)

    def top(self, a, b):
        return self.math('MAXIMUM', a, b)

    def scaled(self, sx, sy, sz):
        n = self.t.nodes.new('ShaderNodeVectorMath')
        n.operation = 'MULTIPLY'
        self.link(self.pos, n.inputs[0])
        n.inputs[1].default_value = (sx, sy, sz)
        return n.outputs[0]

    def axis(self, name):
        n = self.t.nodes.new('ShaderNodeSeparateXYZ')
        self.link(self.pos, n.inputs[0])
        return n.outputs[{'x': 0, 'y': 1, 'z': 2}[name]]

    def noise(self, scale, detail=6.0, rough=0.55, vec=None, distort=0.0):
        n = self.t.nodes.new('ShaderNodeTexNoise')
        self.link(vec if vec is not None else self.pos, n.inputs['Vector'])
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = rough
        n.inputs['Distortion'].default_value = distort
        return n.outputs[0]

    def cells(self, scale, feature='F1', vec=None):
        n = self.t.nodes.new('ShaderNodeTexVoronoi')
        n.feature = feature
        self.link(vec if vec is not None else self.pos, n.inputs['Vector'])
        n.inputs['Scale'].default_value = scale
        return n.outputs['Distance']

    def warped(self, scale, amount):
        """Position pushed around by noise, so cracks and edges wander."""
        n = self.t.nodes.new('ShaderNodeTexNoise')
        self.link(self.pos, n.inputs['Vector'])
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = 5
        v = self.t.nodes.new('ShaderNodeVectorMath')
        v.operation = 'MULTIPLY_ADD'
        self.link(n.outputs[1], v.inputs[0])
        v.inputs[1].default_value = (amount, amount, amount)
        self.link(self.pos, v.inputs[2])
        return v.outputs[0]

    def step(self, value, lo, hi, a=0.0, b=1.0):
        n = self.t.nodes.new('ShaderNodeMapRange')
        n.interpolation_type = 'SMOOTHSTEP'
        self.link(value, n.inputs[0])
        for i, v in enumerate((lo, hi, a, b), start=1):
            n.inputs[i].default_value = v
        return n.outputs[0]

    def mix(self, fac, a, b):
        n = self.t.nodes.new('ShaderNodeMix')
        n.data_type = 'RGBA'
        self.link(fac, n.inputs[0])
        self.link(a, n.inputs[6])
        self.link(b, n.inputs[7])
        return n.outputs[2]

    def lerp(self, fac, a, b):
        n = self.t.nodes.new('ShaderNodeMix')
        n.data_type = 'FLOAT'
        self.link(fac, n.inputs[0])
        self.link(a, n.inputs[2])
        self.link(b, n.inputs[3])
        return n.outputs[0]

    def crevice(self, dist):
        """0 in the open, 1 deep in a corner."""
        n = self.t.nodes.new('ShaderNodeAmbientOcclusion')
        n.samples = 8
        n.inputs['Distance'].default_value = dist
        return self.math('SUBTRACT', 1.0, n.outputs['AO'])

    def rounded(self, radius):
        n = self.t.nodes.new('ShaderNodeBevel')
        n.samples = 6
        n.inputs['Radius'].default_value = radius
        return n.outputs[0]

    def edges(self, radius):
        """1 along hard edges, where paint wears off first."""
        n = self.t.nodes.new('ShaderNodeVectorMath')
        n.operation = 'DOT_PRODUCT'
        self.link(self.rounded(radius), n.inputs[0])
        self.link(self.geo.outputs['Normal'], n.inputs[1])
        return self.step(n.outputs['Value'], 0.995, 0.90, 0.0, 1.0)

    def bump(self, height, strength, dist, normal=None):
        n = self.t.nodes.new('ShaderNodeBump')
        n.inputs['Strength'].default_value = strength
        n.inputs['Distance'].default_value = dist
        self.link(height, n.inputs['Height'])
        if normal is not None:
            self.link(normal, n.inputs['Normal'])
        return n.outputs[0]

    def surface(self, color, rough, metal=0.0, normal=None, spec=0.4):
        b = self.t.nodes.new('ShaderNodeBsdfPrincipled')
        self.link(color, b.inputs['Base Color'])
        self.link(rough, b.inputs['Roughness'])
        self.link(metal, b.inputs['Metallic'])
        b.inputs['Specular IOR Level'].default_value = spec
        if normal is not None:
            self.link(normal, b.inputs['Normal'])
        o = self.t.nodes.new('ShaderNodeOutputMaterial')
        self.t.links.new(b.outputs[0], o.inputs[0])
        return self.mat

    def glow(self, color, strength):
        e = self.t.nodes.new('ShaderNodeEmission')
        e.name = 'GLOW'
        self.link(color, e.inputs[0])
        self.link(strength, e.inputs[1])
        o = self.t.nodes.new('ShaderNodeOutputMaterial')
        self.t.links.new(e.outputs[0], o.inputs[0])
        return self.mat


RUST_DARK, RUST_MID, RUST_HOT = (0.030, 0.014, 0.008), (0.085, 0.034, 0.014), (0.185, 0.072, 0.022)
SOOT = (0.008, 0.009, 0.011)


def brick_material(name='brick', along='y'):
    """Kept for shared script imports; also serves as subtle weathered masonry fallback."""
    return concrete_material(name, along=along)


def concrete_material(name='concrete', along='y'):
    """Monolithic poured reinforced concrete for underground vault walls & coffers: cool charcoal-slate, clean formwork."""
    n = Nodes(name)
    broad = n.noise(0.32, 6, 0.58)
    fine = n.noise(6.5, 5, 0.62)
    col = n.mix(n.step(broad, 0.30, 0.72), (0.068, 0.075, 0.086), (0.125, 0.136, 0.152))
    col = n.mix(n.step(fine, 0.45, 0.78, 0.0, 0.25), col, (0.048, 0.054, 0.062))
    # Subtle formwork tie-seam lines
    v = n.t.nodes.new('ShaderNodeCombineXYZ')
    n.link(n.axis(along), v.inputs[0])
    n.link(n.axis('z'), v.inputs[1])
    t = n.t.nodes.new('ShaderNodeTexBrick')
    n.link(v.outputs[0], t.inputs['Vector'])
    t.offset = 0.0
    for key, value in {'Scale': 0.24, 'Mortar Size': 0.005, 'Mortar Smooth': 0.35, 'Bias': 0.0, 'Brick Width': 2.0, 'Row Height': 1.2}.items():
        t.inputs[key].default_value = value
    seam = t.outputs['Fac']
    col = n.mix(seam, col, (0.048, 0.053, 0.062))
    dirt = n.math('MINIMUM', n.mul(n.crevice(1.8), 0.70), 0.80)
    col = n.mix(dirt, col, (0.015, 0.018, 0.022))
    height = n.add(n.mul(seam, -0.4), n.add(n.mul(broad, 0.25), n.mul(fine, 0.18)))
    return n.surface(col, n.lerp(fine, 0.80, 0.90), 0.0, n.bump(height, 0.35, 0.03), 0.35)


def slate_floor_material(name='floor'):
    """Honed dark slate stone tiles across the vault floor with subtle specular response."""
    n = Nodes(name)
    v = n.t.nodes.new('ShaderNodeCombineXYZ')
    n.link(n.axis('x'), v.inputs[0])
    n.link(n.axis('y'), v.inputs[1])
    t = n.t.nodes.new('ShaderNodeTexBrick')
    n.link(v.outputs[0], t.inputs['Vector'])
    t.offset = 0.0
    for key, value in {'Scale': 0.40, 'Mortar Size': 0.010, 'Mortar Smooth': 0.2, 'Bias': 0.0, 'Brick Width': 1.0, 'Row Height': 1.0}.items():
        t.inputs[key].default_value = value
    seam = t.outputs['Fac']
    broad, fine = n.noise(0.55, 6, 0.6), n.noise(8.0, 5, 0.6)
    col = n.mix(n.step(broad, 0.28, 0.72), (0.046, 0.054, 0.064), (0.092, 0.104, 0.120))
    col = n.mix(t.outputs['Color'], col, (0.058, 0.066, 0.078))
    col = n.mix(seam, col, (0.018, 0.021, 0.026))
    rough = n.lerp(seam, n.lerp(broad, 0.32, 0.45), 0.80)
    return n.surface(col, rough, 0.0, n.bump(n.add(n.mul(seam, -0.5), n.mul(fine, 0.12)), 0.25, 0.02), 0.58)


def metal_material(name, paint=None, wear=0.35, gloss=0.40, rust=0.18, grime=0.45, radius=0.035):
    """Dark brushed gunmetal vault steel; clean architectural finish with subtle edge sheen."""
    n = Nodes(name)
    mid = n.noise(2.0, 7, 0.60)
    fine = n.noise(18.0, 5, 0.62)
    broad = n.noise(0.6, 4, 0.55)
    steel = n.mix(n.step(mid, 0.28, 0.72), (0.080, 0.088, 0.100), (0.155, 0.168, 0.186))
    rusty = n.mix(n.step(fine, 0.34, 0.68), RUST_DARK, RUST_MID)
    rust_at = n.mul(n.step(n.add(mid, n.mul(fine, 0.20)), 0.86 - 0.22 * rust, 0.92 - 0.22 * rust), 0.35 * rust)
    metallic = n.lerp(rust_at, 0.80, 0.20)
    bare = n.mix(rust_at, steel, rusty)
    bare_rough = n.lerp(rust_at, gloss, 0.78)
    normal = n.rounded(radius)
    if paint:
        shade = n.mix(n.step(broad, 0.3, 0.72), tuple(c * 0.70 for c in paint), paint)
        chip = n.mul(n.edges(radius * 1.6), n.step(n.noise(5.0, 5, 0.65), 0.66 - 0.20 * wear, 0.74 - 0.20 * wear))
        color = n.mix(chip, shade, bare)
        metallic = n.lerp(chip, 0.45, metallic)
        rough = n.lerp(chip, n.add(gloss, n.mul(n.math('SUBTRACT', mid, 0.5), 0.25)), bare_rough)
        height = n.add(n.mul(chip, -0.4), n.mul(fine, 0.08))
    else:
        color, rough = bare, bare_rough
        height = n.add(n.mul(rust_at, 0.3), n.mul(fine, 0.16))
    dirt = n.math('MINIMUM', n.add(n.mul(n.crevice(0.9), 0.7 * grime), n.mul(n.step(broad, 0.48, 0.78), 0.25 * grime)), 0.78)
    color = n.mix(dirt, color, SOOT)
    rough = n.lerp(n.mul(dirt, 0.45), rough, 0.76)
    return n.surface(color, rough, metallic, n.bump(height, 0.35, 0.016, normal), 0.52)


def plain_material(name, dark, light, rough=0.8, scale=3.0, spec=0.35, metal=0.0, grime=0.5, grain=None):
    n = Nodes(name)
    vec = n.scaled(*grain) if grain else None
    tex = n.noise(scale, 7, 0.60, vec)
    fine = n.noise(scale * 8, 5, 0.62, vec)
    color = n.mix(n.step(n.add(n.mul(tex, 0.75), n.mul(fine, 0.25)), 0.3, 0.7), dark, light)
    dirt = n.math('MINIMUM', n.mul(n.crevice(0.8), 0.9 * grime), 0.88)
    color = n.mix(dirt, color, SOOT)
    r = n.add(rough, n.mul(n.math('SUBTRACT', fine, 0.5), 0.25))
    return n.surface(color, r, metal, n.bump(n.add(tex, n.mul(fine, 0.35)), 0.38, 0.018, n.rounded(0.03)), spec)


def paper_material():
    n = Nodes('paper')
    stain = n.noise(1.6, 7, 0.65)
    color = n.mix(n.step(stain, 0.35, 0.68), (0.190, 0.160, 0.105), (0.078, 0.056, 0.032))
    color = n.mix(n.mul(n.crevice(0.3), 0.7), color, SOOT)
    return n.surface(color, 0.88, 0.0, n.bump(n.noise(2.6, 6, 0.6), 0.6, 0.04), 0.2)


def glow_material(name, color):
    return Nodes(name).glow(color, 1.0)


def make_materials():
    return {
        'concrete': concrete_material('concrete', 'y'),
        'concrete_back': concrete_material('concrete_back', 'x'),
        'brick': concrete_material('brick', 'y'),
        'brick_back': concrete_material('brick_back', 'x'),
        'dark': plain_material('dark', (0.004, 0.005, 0.007), (0.009, 0.011, 0.014), 0.94, 1.0, 0.12),
        'floor': slate_floor_material('floor'),
        'steel': metal_material('steel', None, wear=0.25, gloss=0.40, rust=0.08, grime=0.35, radius=0.04),
        'vault_door': metal_material('vault_door', (0.095, 0.106, 0.120), wear=0.20, gloss=0.36, rust=0.05, grime=0.35, radius=0.045),
        'iron_bar': metal_material('iron_bar', (0.042, 0.046, 0.052), wear=0.18, gloss=0.44, rust=0.04, grime=0.30, radius=0.02),
        'cabinet': metal_material('cabinet', (0.075, 0.086, 0.098), wear=0.22, gloss=0.36, rust=0.06, grime=0.36),
        'pipe_dark': metal_material('pipe_dark', None, rust=0.15, radius=0.02),
        'conduit': metal_material('conduit', None, rust=0.12, grime=0.4, radius=0.015),
        'frame': metal_material('frame', (0.026, 0.029, 0.034), wear=0.25, rust=0.12),
        'brass': metal_material('brass', (0.14, 0.11, 0.05), wear=0.25, gloss=0.36, rust=0.08, grime=0.45, radius=0.015),
        'gold': plain_material('gold', (0.36, 0.24, 0.05), (0.58, 0.40, 0.09), rough=0.28, scale=4.0, spec=0.75, metal=0.92, grime=0.25),
        'wood': plain_material('wood', (0.030, 0.018, 0.010), (0.072, 0.044, 0.024), 0.76, 1.6, 0.28, grain=(0.35, 3.0, 3.0)),
        'crate': plain_material('crate', (0.048, 0.032, 0.019), (0.096, 0.066, 0.038), 0.80, 1.8, 0.24, grain=(0.4, 2.5, 2.5)),
        'rubber': plain_material('rubber', (0.008, 0.009, 0.010), (0.018, 0.019, 0.020), 0.62, 5.0, 0.35, grime=0.25),
        'cloth': plain_material('cloth', (0.024, 0.034, 0.022), (0.050, 0.062, 0.038), 0.96, 4.5, 0.1),
        'case': plain_material('case', (0.024, 0.027, 0.031), (0.052, 0.058, 0.066), 0.50, 2.4, 0.4),
        'paper': paper_material(),
        'pilot': glow_material('pilot', (0.95, 0.10, 0.04)),
        'dial': glow_material('dial', (0.45, 0.90, 0.45)),
        'tube': glow_material('tube', (0.58, 0.74, 0.92)),
    }


# ------------------------------------------------------------------------------------------------- geometry
class Builder:
    """Adds primitives to one bmesh. `part` 2 marks light blockers left out of the GLB."""

    def __init__(self, materials):
        self.bm = bmesh.new()
        self.names = list(materials)
        self.part = self.bm.faces.layers.int.new('part')
        self.weight = self.bm.faces.layers.float.new('weight')
        self.tag = 0
        self.texel = 1.0

    def _finish(self, geom_faces, mat, smooth=False):
        idx = self.names.index(mat)
        for f in geom_faces:
            f.material_index = idx
            f.smooth = smooth
            f[self.part] = self.tag
            f[self.weight] = self.texel

    def _new_faces(self, before):
        return [f for f in self.bm.faces if f not in before]

    def box(self, w, h, d, x, y, z, mat, bevel=0.0, turn=0.0, tilt=0.0, lean=0.0):
        before = set(self.bm.faces)
        m = Matrix.Translation(P(x, y, z)) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(lean, 4, 'Y') \
            @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Diagonal((w, d, h, 1))
        res = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        if bevel:
            edges = list({e for v in res['verts'] for e in v.link_edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=1, affect='EDGES', profile=0.5)
        self._finish(self._new_faces(before), mat)

    def quad(self, corners, mat):
        before = set(self.bm.faces)
        self.bm.faces.new([self.bm.verts.new(P(*c)) for c in corners])
        self._finish(self._new_faces(before), mat)

    def cyl(self, a, b, r, mat, seg=16, r2=None, caps=True):
        before = set(self.bm.faces)
        va, vb = P(*a), P(*b)
        d = vb - va
        m = Matrix.Translation((va + vb) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        bmesh.ops.create_cone(self.bm, cap_ends=caps, segments=seg, radius1=r, radius2=r if r2 is None else r2,
                              depth=d.length, matrix=m)
        faces = self._new_faces(before)
        self._finish(faces, mat, True)
        for f in faces:
            if len(f.verts) > 4:
                f.smooth = False

    def sweep(self, points, r, mat, seg=6, closed=False):
        """Round tube through game-space points."""
        before = set(self.bm.faces)
        pts = [P(*p) for p in points]
        count = len(pts)
        rings, up = [], None
        for i, p in enumerate(pts):
            nxt = pts[(i + 1) % count] if closed or i < count - 1 else p
            prv = pts[i - 1] if closed or i > 0 else p
            d = (nxt - prv).normalized()
            if up is None:
                up = d.orthogonal().normalized()
            side = d.cross(up).normalized()
            up = side.cross(d).normalized()
            rings.append([self.bm.verts.new(p + (math.cos(a) * up + math.sin(a) * side) * r)
                          for a in (TAU * k / seg for k in range(seg))])
        for i in range(count if closed else count - 1):
            r0, r1 = rings[i], rings[(i + 1) % count]
            for k in range(seg):
                self.bm.faces.new((r0[k], r0[(k + 1) % seg], r1[(k + 1) % seg], r1[k]))
        self._finish(self._new_faces(before), mat, True)

    def ring(self, x, y, z, radius, r, mat, count=36, seg=6):
        """Torus facing the camera."""
        self.sweep([(x + radius * math.cos(a), y + radius * math.sin(a), z)
                    for a in (TAU * i / count for i in range(count))], r, mat, seg, True)

    def lathe(self, profile, x, y, z, mat, seg=12):
        """(radius, height) profile spun around the vertical."""
        before = set(self.bm.faces)
        rings = [[self.bm.verts.new(P(x + r * math.cos(a), y + h, z + r * math.sin(a)))
                  for a in (TAU * k / seg for k in range(seg))] for r, h in profile]
        for r0, r1 in zip(rings, rings[1:]):
            for k in range(seg):
                self.bm.faces.new((r0[k], r1[k], r1[(k + 1) % seg], r0[(k + 1) % seg]))
        self._finish(self._new_faces(before), mat, True)

    def rivets(self, points, r=0.045, mat='steel'):
        for x, y, z in points:
            self.cyl((x, y, z), (x, y, z + r * 0.7), r, mat, 6, r * 0.55)

    def ingot(self, x, y, z, w=0.52, h=0.22, d=1.08, mat='gold', turn=0.0):
        """Trapezoidal gold bullion bar."""
        before = set(self.bm.faces)
        t = 0.78
        m = Matrix.Translation(P(x, y, z)) @ Matrix.Rotation(turn, 4, 'Z')
        pts_lo = [(-w / 2, 0.0, -d / 2), (w / 2, 0.0, -d / 2), (w / 2, 0.0, d / 2), (-w / 2, 0.0, d / 2)]
        pts_hi = [(-w * t / 2, h, -d * 0.88 / 2), (w * t / 2, h, -d * 0.88 / 2), (w * t / 2, h, d * 0.88 / 2), (-w * t / 2, h, d * 0.88 / 2)]
        v0 = [self.bm.verts.new(m @ P(*p)) for p in pts_lo]
        v1 = [self.bm.verts.new(m @ P(*p)) for p in pts_hi]
        self.bm.faces.new(v0[::-1])
        self.bm.faces.new(v1)
        for i in range(4):
            j = (i + 1) % 4
            self.bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
        self._finish(self._new_faces(before), mat)


def build_shell(b):
    """Wide subterranean vault hall: honed slate floor, smooth concrete shear walls, and dark coffered ceiling."""
    b.texel = 0.45
    # Floor (slate tiles visible beside/behind the desk)
    b.quad([(-HALF_W, FLOOR, SEEN_FRONT), (HALF_W, FLOOR, SEEN_FRONT), (HALF_W, FLOOR, BACK), (-HALF_W, FLOOR, BACK)], 'floor')
    # Side walls (far outside the desk, clean monolithic poured concrete)
    for s in (-1, 1):
        x = s * HALF_W
        near, far = (VAULT_WALL_Z, SEEN_FRONT) if s > 0 else (SEEN_FRONT, VAULT_WALL_Z)
        b.quad([(x, FLOOR, near), (x, FLOOR, far), (x, CEIL, far), (x, CEIL, near)], 'concrete')
    # Rear vault wall & high ceiling
    b.texel = 0.55
    b.quad([(-HALF_W, FLOOR, VAULT_WALL_Z), (HALF_W, FLOOR, VAULT_WALL_Z), (HALF_W, CEIL, VAULT_WALL_Z), (-HALF_W, CEIL, VAULT_WALL_Z)], 'concrete_back')
    b.texel = 0.25
    b.quad([(-HALF_W, CEIL, BACK), (HALF_W, CEIL, BACK), (HALF_W, CEIL, SEEN_FRONT), (-HALF_W, CEIL, SEEN_FRONT)][::-1], 'concrete')


def build_structure(b):
    """Widely spaced structural pilasters, riveted steel ribs, and coffered ceiling beams."""
    b.texel = 0.55
    # 4 spacious bays along the flanks (zero cramped density)
    for z in (-22.0, -14.5, -7.0, 0.5):
        for s in (-1, 1):
            x = s * (HALF_W - 0.95)
            # Concrete pilaster & steel I-beam flange
            b.box(1.9, CEIL - FLOOR, 1.4, x, (CEIL + FLOOR) / 2, z, 'concrete', 0.04)
            b.box(0.55, CEIL - FLOOR, 0.95, x - s * 0.95, (CEIL + FLOOR) / 2, z, 'steel', 0.03)
            # Base plinth & capital collar
            b.box(2.25, 1.35, 1.75, x - s * 0.12, FLOOR + 0.68, z, 'concrete', 0.04)
            b.box(2.20, 0.72, 1.65, x - s * 0.10, CEIL - 1.15, z, 'frame', 0.03)
        # Coffered ceiling transverse beam
        b.box(HALF_W * 2, 0.95, 1.10, 0, CEIL - 0.48, z, 'concrete', 0.04)
        b.box(HALF_W * 2, 0.26, 0.76, 0, CEIL - 1.05, z, 'steel', 0.02)

    # Two longitudinal ceiling ribs framing the central vault bay
    for x in (-9.6, 9.6):
        b.box(0.95, 0.95, SEEN_FRONT - VAULT_WALL_Z, x, CEIL - 0.48, (SEEN_FRONT + VAULT_WALL_Z) / 2, 'concrete', 0.04)
        b.box(0.68, 0.24, SEEN_FRONT - VAULT_WALL_Z, x, CEIL - 1.05, (SEEN_FRONT + VAULT_WALL_Z) / 2, 'steel', 0.02)

    # Rear corner concrete buttresses framing the distant vault portal
    for s in (-1, 1):
        b.box(4.8, CEIL - FLOOR, 1.8, s * 16.5, (CEIL + FLOOR) / 2, VAULT_WALL_Z + 0.9, 'concrete_back', 0.05)


def build_vault_door(b):
    """Monumental recessed circular steel central-bank vault door centered far behind the desk."""
    b.texel = 0.85
    cx, cy, cz = 0.0, 1.65, VAULT_WALL_Z + 0.25
    # Recessed dark concrete & bolted steel portal surround
    b.box(13.2, 11.4, 1.25, cx, cy + 0.4, cz - 0.10, 'concrete_back', 0.06)
    b.box(11.4, 10.4, 0.95, cx, cy + 0.2, cz + 0.25, 'frame', 0.04)
    # Recessed dark niche behind the round door
    b.cyl((cx, cy, cz - 0.15), (cx, cy, cz + 0.35), 4.75, 'dark', 48)
    # Heavy circular steel door leaf & outer compression ring
    b.cyl((cx, cy, cz + 0.25), (cx, cy, cz + 0.72), 4.35, 'vault_door', 48)
    b.ring(cx, cy, cz + 0.75, 4.10, 0.22, 'steel', 48, 8)
    b.ring(cx, cy, cz + 0.78, 3.35, 0.11, 'frame', 44, 6)
    # Perimeter locking bolts around the circular rim
    for i in range(16):
        a = TAU * i / 16
        rx, ry = math.cos(a), math.sin(a)
        b.cyl((cx + rx * 3.55, cy + ry * 3.55, cz + 0.76), (cx + rx * 4.30, cy + ry * 4.30, cz + 0.76), 0.10, 'steel', 10)
    # Heavy left hinge crane arm
    b.box(1.35, 5.4, 0.55, cx - 4.55, cy, cz + 0.88, 'frame', 0.04)
    for sy in (-1.9, 1.9):
        b.box(2.6, 0.75, 0.44, cx - 3.35, cy + sy, cz + 0.90, 'steel', 0.03)
    # Central 6-spoke locking wheel (EKON vault motif — kept dark matte gunmetal so it stays understated behind the Banker)
    b.cyl((cx, cy, cz + 0.72), (cx, cy, cz + 1.25), 0.30, 'frame', 18)
    b.ring(cx, cy, cz + 1.18, 1.45, 0.11, 'vault_door', 36, 8)
    for i in range(6):
        a = TAU * i / 6
        b.cyl((cx, cy, cz + 1.14), (cx + 1.42 * math.cos(a), cy + 1.42 * math.sin(a), cz + 1.14), 0.075, 'steel', 10)


def build_bullion_alcove(b):
    """Left-rear periphery: iron-barred security cage housing neatly stacked gold bullion ingots in deep shadow."""
    b.texel = 0.75
    cx, cz = -12.0, -20.2
    w, d, h = 5.6, 4.2, 7.6
    # Structural enclosure frame
    b.box(w + 0.5, 0.45, d + 0.5, cx, FLOOR + h, cz, 'frame', 0.03)
    for sx in (-1, 1):
        b.box(0.32, h, 0.32, cx + sx * w / 2, FLOOR + h / 2, cz + d / 2, 'frame', 0.02)
        b.box(0.32, h, 0.32, cx + sx * w / 2, FLOOR + h / 2, cz - d / 2, 'frame', 0.02)
    # Front iron grille bars facing the hall + horizontal tie rails
    z_front = cz + d / 2
    for i in range(11):
        bx = cx - w / 2 + 0.45 + i * (w - 0.90) / 10
        b.cyl((bx, FLOOR, z_front), (bx, FLOOR + h - 0.2, z_front), 0.065, 'iron_bar', 10)
    for y in (FLOOR + 2.4, FLOOR + 5.1):
        b.box(w, 0.16, 0.16, cx, y, z_front, 'iron_bar', 0.01)
    # Low timber/steel pallet + 3 shelves/tiers of stacked gold bullion bars inside the darkened cage
    b.box(4.6, 0.24, 2.8, cx, FLOOR + 0.12, cz - 0.2, 'crate', 0.02)
    # Heavy rack uprights & shelves
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box(0.18, 5.2, 0.18, cx + sx * 2.25, FLOOR + 2.6, cz - 0.2 + sz * 1.15, 'frame', 0.01)
    for tier_y in (FLOOR + 0.24, FLOOR + 2.20, FLOOR + 4.10):
        b.box(4.5, 0.14, 2.4, cx, tier_y, cz - 0.2, 'steel', 0.01)
        # Neatly stacked rows of gold ingots
        for row in range(2):
            for col in range(5):
                gx = cx - 1.45 + col * 0.72
                gy = tier_y + 0.07 + row * 0.22
                b.ingot(gx, gy, cz - 0.2 + (0.45 if row % 2 == 0 else -0.35), 0.46, 0.21, 0.98, 'gold', turn=0.02 * ((col + row) % 3 - 1))


def build_trolley_and_safe(b):
    """Right-rear periphery: parked heavy steel bullion trolley with reserve cases and an understated vault safe."""
    b.texel = 0.75
    # 1. Tall understated dark steel Reserve Safe Cabinet tucked near right-rear bay
    sx, sz = 13.5, -21.2
    sw, sh, sd = 3.0, 6.2, 2.5
    b.box(sw, sh, sd, sx, FLOOR + sh / 2, sz, 'cabinet', 0.05, turn=-0.18)
    c, s = math.cos(-0.18), math.sin(-0.18)
    def safe_at(u, v, out):
        return (sx + u * c + (sd / 2 + out) * s, FLOOR + v, sz - u * s + (sd / 2 + out) * c)
    # Recessed double-door seam & muted dial
    b.box(sw - 0.45, sh - 0.65, 0.06, *safe_at(0, sh / 2, 0.02), 'frame', 0.01, turn=-0.18)
    b.cyl(safe_at(-0.45, sh * 0.56, 0.02), safe_at(-0.45, sh * 0.56, 0.14), 0.24, 'steel', 16)
    b.box(0.14, 0.65, 0.10, *safe_at(0.32, sh * 0.54, 0.08), 'steel', 0.01, turn=-0.18)

    # 2. Heavy steel bullion hand-trolley parked calmly in the right-rear shadow
    tx, tz, turn = 9.4, -18.8, -0.44
    ct, st = math.cos(turn), math.sin(turn)
    def cart_at(u, v, w_off):
        return (tx + u * ct + w_off * st, FLOOR + v, tz - u * st + w_off * ct)
    cw, cd, deck_y = 2.6, 3.6, 0.72
    # 4 heavy steel caster wheels + axles
    for su in (-1, 1):
        for sw_s in (-1, 1):
            wx, wy, wz = cart_at(su * 1.05, 0.34, sw_s * 1.45)
            b.cyl((wx - 0.14 * ct, wy, wz + 0.14 * st), (wx + 0.14 * ct, wy, wz - 0.14 * st), 0.34, 'rubber', 16)
            b.cyl((wx - 0.16 * ct, wy, wz + 0.16 * st), (wx + 0.16 * ct, wy, wz - 0.16 * st), 0.14, 'steel', 12)
    # Steel flatbed chassis & upright push handle
    b.box(cw, 0.18, cd, tx, FLOOR + deck_y, tz, 'frame', 0.02, turn=turn)
    for su in (-1, 1):
        b.cyl(cart_at(su * 1.12, deck_y, -1.65), cart_at(su * 1.12, deck_y + 2.45, -1.78), 0.08, 'steel', 10)
    b.cyl(cart_at(-1.12, deck_y + 2.45, -1.78), cart_at(1.12, deck_y + 2.45, -1.78), 0.085, 'brass', 12)
    # Stacked reserve bullion cases & strapped bullion bars on the cart deck
    for level, (bw, bh, bd, mat) in enumerate(((2.15, 0.78, 2.70, 'crate'), (1.95, 0.74, 2.45, 'crate'))):
        cy = FLOOR + deck_y + 0.09 + level * 0.78 + bh / 2
        b.box(bw, bh, bd, tx, cy, tz + 0.12 * st, mat, 0.03, turn=turn)
        for sz_off in (-0.85, 0.85):
            b.box(bw + 0.03, bh + 0.02, 0.08, *cart_at(0, cy - FLOOR, sz_off), 'steel', 0.0, turn=turn)
    # Top row of 3 gold ingots resting neatly atop the upper reserve case
    top_y = FLOOR + deck_y + 0.09 + 0.78 + 0.74
    for i in range(3):
        bx, _, bz = cart_at((i - 1) * 0.56, top_y - FLOOR, 0.1)
        b.ingot(bx, top_y, bz, 0.44, 0.20, 0.96, 'gold', turn=turn)


def build_blockers(b):
    """Seen by light only: the table and front wall behind the camera."""
    b.tag = 2
    b.box(14.6, 0.35, 8.1, -0.1, -0.18, 0.2, 'dark')
    b.box(9.0, 0.02, 5.2, 0.4, 0.02, 0.6, 'cloth')
    b.quad([(-HALF_W, FLOOR, FRONT), (HALF_W, FLOOR, FRONT), (HALF_W, CEIL, FRONT), (-HALF_W, CEIL, FRONT)], 'dark')
    for s in (-1, 1):
        b.quad([(s * HALF_W, FLOOR, SEEN_FRONT), (s * HALF_W, FLOOR, FRONT), (s * HALF_W, CEIL, FRONT), (s * HALF_W, CEIL, SEEN_FRONT)], 'concrete')
    b.tag = 0


def build_vault_room(b, include_blockers=True):
    """Builds the entire enlarged, low-clutter underground central-bank vault hall."""
    build_shell(b)
    build_structure(b)
    build_vault_door(b)
    build_bullion_alcove(b)
    build_trolley_and_safe(b)
    if include_blockers:
        build_blockers(b)


# --------------------------------------------------------------------------------------------------- scene
def use_gpu(scene):
    cpu = arg('--cpu')
    if cpu:
        scene.cycles.device = 'CPU'
        scene.render.threads_mode, scene.render.threads = 'FIXED', int(cpu)
        return
    prefs = bpy.context.preferences.addons['cycles'].preferences
    order = ('METAL',) if sys.platform == 'darwin' else ('OPTIX', 'CUDA', 'HIP', 'ONEAPI')
    for backend in order:
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
        except Exception:
            continue
        picked = [d for d in prefs.devices if d.type == backend]
        if picked:
            for d in prefs.devices:
                d.use = d.type == backend
            scene.cycles.device = 'GPU'
            print('DEVICES', backend, [d.name for d in picked], flush=True)
            return


def add_spot(scene, name, at, to, color, size_deg, blend=0.75, soft=0.35):
    lamp = bpy.data.lights.new(name, 'SPOT')
    lamp.spot_size = math.radians(size_deg)
    lamp.spot_blend = blend
    lamp.shadow_soft_size = soft
    lamp.color = color
    obj = bpy.data.objects.new(name, lamp)
    obj.location = P(*at)
    obj.rotation_euler = (P(*to) - P(*at)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(obj)
    return lamp


def add_area(scene, name, at, to, color, sx, sy):
    light = bpy.data.lights.new(name, 'AREA')
    light.shape = 'RECTANGLE'
    light.size, light.size_y = sx, sy
    light.color = color
    obj = bpy.data.objects.new(name, light)
    obj.location = P(*at)
    obj.rotation_euler = (P(*to) - P(*at)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(obj)
    return light


def build_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    materials = make_materials()
    b = Builder(materials)
    build_vault_room(b, include_blockers=True)
    mesh = bpy.data.meshes.new('back_room')
    b.bm.to_mesh(mesh)
    b.bm.free()
    for m in materials.values():
        mesh.materials.append(m)
    obj = bpy.data.objects.new('back_room', mesh)
    scene.collection.objects.link(obj)

    # 1. Warm desk pool over the table only (narrowed so it spills little on distant walls)
    pendant = add_spot(scene, 'pendant', (-0.1, 8.8, -0.8), (-0.1, 0.0, -0.6), (1.0, 0.72, 0.42), 92, blend=0.80, soft=0.35)
    # 2. Whispered warm amber grazing inside left bullion cage so gold bars glint softly in deep shadow
    add_spot(scene, 'bullion_key', (-10.5, 4.8, -13.5), (-13.2, -1.8, -19.8), (1.0, 0.76, 0.38), 64, blend=0.92, soft=0.75)
    # 3. Soft cool-slate rim & hall bounce on far vault door, pilasters, and right trolley/safe
    add_spot(scene, 'vault_rim', (0.0, 8.2, -13.5), (0.0, 1.5, -25.0), (0.66, 0.80, 0.96), 86, blend=0.95, soft=1.20)
    add_spot(scene, 'trolley_rim', (11.2, 6.4, -11.5), (12.0, -1.8, -19.5), (0.68, 0.82, 0.98), 72, blend=0.92, soft=0.95)
    add_area(scene, 'hall_wash', (0.0, 9.2, -14.0), (0.0, -4.3, -18.5), (0.64, 0.78, 0.94), 20.0, 12.0)
    # 4. Subtle cool architectural cove wash along ceiling edges & faint defeat crimson wash
    for side in (-1, 1):
        add_area(scene, f'cove{side}', (side * 12.5, 8.5, -13.5), (side * 17.5, 0.5, -16.5), (0.64, 0.78, 0.95), 4.0, 16.0)
        add_area(scene, f'gel{side}', (side * 8.0, 7.6, -12.0), (side * 12.0, 1.0, -23.0), (1.0, 0.14, 0.11), 3.0, 12.0)

    cam = bpy.data.cameras.new('overview')
    cam.sensor_fit = 'VERTICAL'
    cam.angle = math.radians(42)
    cam_obj = bpy.data.objects.new('overview', cam)
    cam_obj.location = P(*OVERVIEW)
    cam_obj.rotation_euler = (P(-0.08, 1.2, -2.15) - P(*OVERVIEW)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    world = bpy.data.worlds.new('dark')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.0

    scene.render.engine = 'CYCLES'
    use_gpu(scene)
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 3
    scene.cycles.sample_clamp_indirect = 3.5
    scene.view_settings.view_transform = 'Raw'
    return scene, obj, pendant, (0.0, 0.0, 0.0)


# Emission / lamp strength per baked light pass (calibrated for 48x38x14u vault hall so dark silhouettes stay legible)
PASSES = {
    'main': {'pendant': 1900.0, 'bullion_key': 680.0, 'vault_rim': 1050.0, 'trolley_rim': 720.0, 'hall_wash': 580.0, 'pilot': 1.0, 'dial': 0.20},
    'red': {'gel': 550.0},
    'tube': {'cove': 1150.0, 'tube': 0.6},
}

GAIN = 3.0
TINTS = {'main': 1.0, 'red': 0.22, 'tube': 0.72}


def set_pass(name, lamp):
    on = PASSES[name]
    lamp.energy = on.get('pendant', 0.0)
    for k in ('bullion_key', 'vault_rim', 'trolley_rim', 'hall_wash'):
        if k in bpy.data.lights:
            bpy.data.lights[k].energy = on.get(k, 0.0)
    for side in (-1, 1):
        bpy.data.lights[f'gel{side}'].energy = on.get('gel', 0.0)
        bpy.data.lights[f'cove{side}'].energy = on.get('cove', 0.0)
    for key in ('pilot', 'dial', 'tube'):
        if key in bpy.data.materials:
            bpy.data.materials[key].node_tree.nodes['GLOW'].inputs[1].default_value = on.get(key, 0.0)


def compose(out):
    """Adds the passes up with the same curve as the game's shader and saves a PNG."""
    import numpy as np

    total = None
    for name, tint in TINTS.items():
        img = bpy.data.images.load(f'{out}_{name}.exr')
        img.colorspace_settings.name = 'Non-Color'
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(h, w, 4)[..., :3] * tint
        total = px if total is None else total + px
    c = 1.0 - np.exp(-1.15 * total * total / (total + 0.012))
    c = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-6), 1 / 2.4) - 0.055)
    print('LUMA mean %.1f p50 %.1f p90 %.1f p99 %.1f' % ((c.mean() * 255,) + tuple(np.percentile(c.mean(axis=2), q) * 255 for q in (50, 90, 99))))
    png = bpy.data.images.new('composite', w, h, alpha=False)
    png.colorspace_settings.name = 'Non-Color'
    png.pixels.foreach_set(np.dstack([c, np.ones((h, w), np.float32)]).astype(np.float32).ravel())
    png.filepath_raw = f'{out}.png'
    png.file_format = 'PNG'
    png.save()


def preview(scene, lamp, out):
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    scene.render.resolution_x, scene.render.resolution_y = int(arg('--width', 1440)), int(arg('--height', 900))
    scene.cycles.samples = int(arg('--samples', 96))
    scene.cycles.use_denoising = True
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '16'
    for name in PASSES:
        set_pass(name, lamp)
        scene.render.filepath = f'{out}_{name}.exr'
        bpy.ops.render.render(write_still=True)
    compose(out)


# ---------------------------------------------------------------------------------------------------- bake
def unwrap(obj):
    """One atlas; every island is scaled by how closely the cameras look at it."""
    from bpy_extras import mesh_utils

    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mesh = obj.data
    eyes = [P(*c) for c in CAMERAS]
    part = mesh.attributes['part'].data
    unseen = [part[p.index].value == 2 or not any((e - p.center).dot(p.normal) > 1e-3 for e in eyes) for p in mesh.polygons]
    mesh.uv_layers.new(name='bake')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = mesh.uv_layers['bake'].data
    weight = mesh.attributes['weight'].data
    main_eye = P(*OVERVIEW)
    for island in mesh_utils.mesh_linked_uv_islands(mesh):
        scale = 0.0
        for i in island:
            if unseen[i]:
                continue
            p = mesh.polygons[i]
            facing = abs((main_eye - p.center).normalized().dot(p.normal))
            scale = max(scale, weight[i].value * (0.45 + 0.55 * facing))
        scale = max(scale, 0.004)
        loops = [l for i in island for l in mesh.polygons[i].loop_indices]
        c = sum((uv[l].uv for l in loops), Vector((0, 0))) / len(loops)
        for l in loops:
            uv[l].uv = c + (uv[l].uv - c) * scale
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=0.0016,
                            shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    return unseen


def denoise(path_in, path_out, size):
    """Intel's denoiser through the compositor; baking has no denoiser of its own."""
    scene = bpy.data.scenes.new('denoise')
    scene.render.resolution_x, scene.render.resolution_y = size if isinstance(size, tuple) else (size, size)
    scene.view_settings.view_transform = 'Raw'
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '16'
    tree = bpy.data.node_groups.new('denoise', 'CompositorNodeTree')
    tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    scene.compositing_node_group = tree
    src = tree.nodes.new('CompositorNodeImage')
    src.image = bpy.data.images.load(path_in)
    dn = tree.nodes.new('CompositorNodeDenoise')
    out = tree.nodes.new('NodeGroupOutput')
    tree.links.new(src.outputs[0], dn.inputs[0])
    tree.links.new(dn.outputs[0], out.inputs[0])
    scene.render.filepath = path_out
    bpy.ops.render.render(write_still=True, scene=scene.name)


def encode(scene, path_in, path_out):
    """Stores 1 - exp(-GAIN * light) as sRGB, so the deep shadows keep their steps in 8 bits. BackRoom.tsx undoes it."""
    import numpy as np

    img = bpy.data.images.load(path_in)
    img.colorspace_settings.name = 'Non-Color'
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    c = 1.0 - np.exp(-GAIN * np.maximum(px.reshape(-1, 4)[:, :3], 0.0))
    c = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-7), 1 / 2.4) - 0.055)
    out = bpy.data.images.new('encoded', w, h, alpha=False)
    out.colorspace_settings.name = 'Non-Color'
    out.pixels.foreach_set(np.column_stack([c, np.ones(len(c))]).astype(np.float32).ravel())
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.quality = 90
    out.save_render(path_out, scene=scene)


def bake(scene, obj, lamp, pivot, out_dir):
    work = arg('--work', out_dir)
    os.makedirs(work, exist_ok=True)
    os.makedirs(out_dir, exist_ok=True)
    unseen = unwrap(obj)
    obj.data.uv_layers['bake'].active_render = True
    samples = int(arg('--samples', 512))
    scene.cycles.use_denoising = False
    scene.render.bake.view_from = 'ACTIVE_CAMERA'
    scene.render.bake.margin = 6
    for name in PASSES:
        size = ATLAS if name == 'main' else ATLAS // 2
        img = bpy.data.images.new(f'bake_{name}', size, size, float_buffer=True, alpha=False)
        img.colorspace_settings.name = 'Non-Color'
        for m in obj.data.materials:
            node = m.node_tree.nodes.get('BAKE') or m.node_tree.nodes.new('ShaderNodeTexImage')
            node.name = 'BAKE'
            node.image = img
            m.node_tree.nodes.active = node
        set_pass(name, lamp)
        scene.cycles.samples = samples if name == 'main' else max(16, samples // 2)
        bpy.ops.object.bake(type='COMBINED')
        raw = os.path.join(work, f'raw_{name}.exr')
        img.filepath_raw = raw
        img.file_format = 'OPEN_EXR'
        img.save()
        denoise(raw, os.path.join(work, f'bake_{name}.exr'), size)
        encode(scene, os.path.join(work, f'bake_{name}.exr'), os.path.join(out_dir, f'back_room_{name}.webp'))
        print('BAKED', name, flush=True)

    # Ship only what a camera can see as a single static vault hall shell
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for i, f in enumerate(bm.faces) if unseen[i]], context='FACES')
    layer = bm.faces.layers.int['part']
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] != 0], context='FACES')
    for f in bm.faces:
        f.material_index = 0
    plain = bpy.data.materials.new('back_room_baked')
    mesh = bpy.data.meshes.new('back_room_shell')
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(plain)
    for attr in ('part', 'weight'):
        mesh.attributes.remove(mesh.attributes[attr])
    o = bpy.data.objects.new('back_room_shell', mesh)
    scene.collection.objects.link(o)
    print('TRIS', 'back_room_shell', sum(len(p.vertices) - 2 for p in mesh.polygons), flush=True)
    bpy.context.window.scene = scene
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(out_dir, 'back_room.glb'), export_format='GLB', use_selection=True,
        export_normals=False, export_materials='NONE', export_yup=True,
    )


def main():
    scene, obj, lamp, pivot = build_scene()
    print('SCENE_TRIS', sum(len(p.vertices) - 2 for p in obj.data.polygons), flush=True)
    if '--preview' in ARGV:
        preview(scene, lamp, arg('--preview'))
    if '--bake' in ARGV:
        bake(scene, obj, lamp, pivot, arg('--bake'))


if __name__ == '__main__':
    main()
