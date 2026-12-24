"""
The banker's gloves: black kid leather, three points on the back, bought once and looked after ever since.

    blender -b --factory-startup -P scripts/build_gloves.py -- --preview /tmp/glove
    blender -b --factory-startup -P scripts/build_gloves.py -- --bake public/assets/models

Starts from the rigged hands in `enemy_hand_left.glb` and `enemy_hand_right.glb` (MIT, see ATTRIBUTION.md) and keeps
their skeleton and UVs. Writes `banker_hand_left.glb` and `banker_hand_right.glb`, subdivided once and with the leather's
thickness, and one set of textures for both: `banker_glove.webp` and `banker_glove_normal.webp`. The coat sleeve and the
shirt cuff are not here: see build_arms.py.
Lengths are metres, in the models' own axes: fingers towards -Y, thumb towards -Z, and the back of the hand on X.
"""
import json
import math
import os
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_back_room as room  # noqa: E402
from build_back_room import P, Nodes, arg  # noqa: E402

MODELS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'models')
ATLAS = 1024
FINGERS = ('thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger')


# ------------------------------------------------------------------------------------------------------- the rig
class Glb:
    """Just enough of the format to put new skin on the old skeleton."""

    TYPES = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

    def __init__(self, path):
        raw = open(path, 'rb').read()
        size = struct.unpack('<I', raw[12:16])[0]
        self.json = json.loads(raw[20:20 + size])
        self.bin = bytearray(raw[28 + size:28 + size + struct.unpack('<I', raw[20 + size:24 + size])[0]])
        self.prim = self.json['meshes'][0]['primitives'][0]

    def view(self, index):
        a = self.json['accessors'][index]
        v = self.json['bufferViews'][a['bufferView']]
        width, kind = self.WIDTH[a['type']], self.TYPES[a['componentType']]
        assert not v.get('byteStride') or v['byteStride'] == width * np.dtype(kind).itemsize
        start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(self.bin, kind, a['count'] * width, start).reshape(a['count'], width)

    def attribute(self, name):
        return self.view(self.prim['attributes'][name])

    def save(self, path, co, normal, uv, joints, weights, tris):
        """The same skeleton under a new mesh. Everything but the positions is packed (KHR_mesh_quantization)."""
        inverse = self.view(self.json['skins'][0]['inverseBindMatrices']).tobytes()
        packed = np.floor(weights * 255 + 0.5).astype(int)
        packed[:, 0] += 255 - packed.sum(1)
        pad = lambda v: np.column_stack([v, np.zeros(len(v), v.dtype)])  # noqa: E731
        parts = [
            ('POSITION', co.astype(np.float32), 5126, 'VEC3', False),
            ('NORMAL', pad(np.round(normal * 127).astype(np.int8)), 5120, 'VEC3', True),
            ('TEXCOORD_0', np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16), 5123, 'VEC2', True),
            ('JOINTS_0', joints.astype(np.uint8), 5121, 'VEC4', False),
            ('WEIGHTS_0', packed.astype(np.uint8), 5121, 'VEC4', True),
        ]
        data, views, accessors, attributes = b'', [], [], {}

        def add(raw, target=None, stride=None):
            nonlocal data
            data += b'\0' * (-len(data) % 4)
            view = {'buffer': 0, 'byteOffset': len(data), 'byteLength': len(raw)}
            if target:
                view['target'] = target
            if stride:
                view['byteStride'] = stride
            views.append(view)
            data += raw
            return len(views) - 1

        for name, values, kind, shape, normalized in parts:
            a = {'bufferView': add(values.tobytes(), 34962, values.shape[1] * values.itemsize), 'componentType': kind, 'count': len(values), 'type': shape}
            if normalized:
                a['normalized'] = True
            if name == 'POSITION':
                a['min'], a['max'] = values.min(0).tolist(), values.max(0).tolist()
            attributes[name] = len(accessors)
            accessors.append(a)
        index = tris.astype(np.uint16).ravel()
        accessors.append({'bufferView': add(index.tobytes(), 34963), 'componentType': 5123, 'count': len(index), 'type': 'SCALAR'})
        accessors.append({'bufferView': add(inverse), 'componentType': 5126, 'count': len(self.json['skins'][0]['joints']), 'type': 'MAT4'})
        out = {k: v for k, v in self.json.items() if k in ('asset', 'scene', 'scenes', 'nodes')}
        out['skins'] = [{**self.json['skins'][0], 'inverseBindMatrices': len(accessors) - 1}]
        out['meshes'] = [{'name': self.json['meshes'][0].get('name', 'hand'), 'primitives': [{'attributes': attributes, 'indices': len(accessors) - 2, 'mode': 4}]}]
        out.update(accessors=accessors, bufferViews=views, buffers=[{'byteLength': len(data)}],
                   extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'])
        text = json.dumps(out, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        data += b'\0' * (-len(data) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(data)))
            f.write(struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(data), b'BIN\0') + data)


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


class Rig:
    """Where the bones are, and which finger every vertex belongs to."""

    def __init__(self, side):
        self.glb = Glb(os.path.join(MODELS, f'enemy_hand_{side}.glb'))
        g = self.glb
        self.co = g.attribute('POSITION').astype(np.float64)
        self.uv = g.attribute('TEXCOORD_0').astype(np.float64)
        self.tris = g.view(g.prim['indices']).reshape(-1, 3).astype(int)
        names = [g.json['nodes'][n]['name'] for n in g.json['skins'][0]['joints']]
        inverse = g.view(g.json['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
        bind = {n: np.linalg.inv(m) for n, m in zip(names, inverse)}
        joints, weights = g.attribute('JOINTS_0').astype(int), g.attribute('WEIGHTS_0').astype(np.float64)

        self.wrist = bind['wrist'][:3, 3]
        self.chains, self.up, self.share = [], [], []
        self.weight = np.zeros((len(self.co), len(names)))
        np.add.at(self.weight, (np.arange(len(self.co))[:, None], joints), weights)
        for f in FINGERS:
            bones = [n for n in ('metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip') if f'{f}-{n}' in bind]
            pts = [bind[f'{f}-{n}'][:3, 3] for n in bones]
            # The tip joint sits well inside the finger: carry on to the skin
            pts[-1] = pts[-2] + unit(pts[-1] - pts[-2]) * (0.0275 if f == 'thumb' else 0.0245 if f != 'pinky-finger' else 0.0235)
            self.chains.append(np.array(pts))
            self.up.append(np.array([unit(bind[f'{f}-{n}'][:3, 1]) for n in bones]))
            own = np.array([n.startswith(f) and not n.endswith('metacarpal') for n in names])
            self.share.append((weights * own[joints]).sum(1))
        # The plane of the back of the hand
        self.normal = unit(self.up[2][0] + self.up[3][0])
        along = self.chains[2][1] - self.wrist
        self.along = unit(along - self.normal * along.dot(self.normal))
        side_way = self.chains[1][1] - self.chains[4][1]
        self.across = unit(side_way - self.normal * side_way.dot(self.normal) - self.along * side_way.dot(self.along))


# ----------------------------------------------------------------------------------------------------- noise, lines
PERM = np.random.default_rng(1929).permutation(256)
PERM = np.concatenate([PERM, PERM, PERM])
GRADS = unit(np.random.default_rng(7).normal(size=(256, 3)))


def noise(p):
    """Gradient noise, roughly -1..1."""
    cell = np.floor(p).astype(np.int64)
    f = p - cell
    cell &= 255
    w = f * f * f * (f * (f * 6 - 15) + 10)
    total = np.zeros(len(p))
    for i in (0, 1):
        for j in (0, 1):
            for k in (0, 1):
                g = GRADS[PERM[PERM[PERM[cell[:, 0] + i] + cell[:, 1] + j] + cell[:, 2] + k]]
                corner = g[:, 0] * (f[:, 0] - i) + g[:, 1] * (f[:, 1] - j) + g[:, 2] * (f[:, 2] - k)
                total += corner * (w[:, 0] if i else 1 - w[:, 0]) * (w[:, 1] if j else 1 - w[:, 1]) * (w[:, 2] if k else 1 - w[:, 2])
    return total * 1.7


def fbm(p, octaves=4, gain=0.5):
    return sum(noise(p * 2 ** i + 17.3 * i) * gain ** i for i in range(octaves))


def hill(x, w):
    return np.exp(-(x / w) ** 2)


def ramp(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def to_path(a, b, points):
    """Distance to a polyline on the back of the hand, and how far along it."""
    best, where, walked = np.full(len(a), 1e9), np.zeros(len(a)), 0.0
    for p, q in zip(points[:-1], points[1:]):
        d = np.array(q) - np.array(p)
        n = math.hypot(*d)
        t = np.clip(((a - p[0]) * d[0] + (b - p[1]) * d[1]) / n ** 2, 0, 1)
        r = np.hypot(a - p[0] - t * d[0], b - p[1] - t * d[1])
        near = r < best
        best, where = np.where(near, r, best), np.where(near, walked + t * n, where)
        walked += n
    return best, where / walked


# ------------------------------------------------------------------------------------------------------ the sculpt
def sculpt(rig, co, normal, share, fine):
    """How far the leather stands off the hand along its normal, and what the paint needs to know. `fine` adds everything under 2 mm.

    A dress glove, cut to fit: it rounds the hand off. Three sewn points on the back, a seam down each side of a finger,
    and soft folds only where the hand bends."""
    rel = co - rig.wrist
    a, b = rel @ rig.along, rel @ rig.across
    back = ramp(normal @ rig.normal, 0.02, 0.55)
    digits = np.clip(share.sum(0), 0, 1)
    palm_back = back * (1 - ramp(digits, 0.35, 0.95))
    wander = fbm(co * 120, 2) * 0.0010
    slow = fbm(co * 42 + 9, 2)
    all_ = slice(None)
    # Lined leather: a little more of it round the fingers than over the back of the hand
    h = 0.0013 + 0.0005 * digits
    mask = {k: np.zeros(len(co)) for k in ('crease', 'worn', 'reach', 'hollow')}

    def seen(name, where, amount):
        mask[name][where] = np.maximum(mask[name][where], np.clip(amount, 0, 1))

    # The knuckles show where the leather is drawn over them
    knuckles = [((c[1] - rig.wrist) @ rig.along, (c[1] - rig.wrist) @ rig.across) for c in rig.chains]
    for i in (1, 2, 3, 4):
        ka, kb = knuckles[i]
        lump = np.exp(-((a - ka + 0.002) / 0.0125) ** 2 - ((b - kb) / 0.0095) ** 2) * back
        h += (0, 0.0016, 0.0019, 0.0016, 0.0013)[i] * lump
        seen('worn', all_, 0.85 * lump)
        if i < 4:
            na, nb = knuckles[i + 1]
            ma, mb = (ka + na) / 2, (kb + nb) / 2
            # Fill the furrows between the tendons: leather spans them
            d, t = to_path(a, b, [(0.030, mb * 0.55), (ma - 0.004, mb)])
            h += 0.0010 * hill(d, 0.0060) * ramp(t, 0.05, 0.5) * (1 - ramp(t, 0.8, 1.0)) * palm_back
            # The points
            d, t = to_path(a, b, [(0.026, mb * 0.62), (ma - 0.016, mb * 0.97)])
            run = ramp(t, 0.0, 0.05) * (1 - ramp(t, 0.95, 1.0)) * palm_back
            h += 0.00085 * hill(d, 0.00095) * run
            seen('worn', all_, 0.45 * hill(d, 0.0008) * run)
            seen('crease', all_, 0.30 * hill(d - 0.0017, 0.0006) * run)

    # It gives at the wrist, and in the web of the thumb
    fold = np.sin((a + wander * 2.0 + 5.0 * b * b) * 2 * math.pi / 0.0125 + 0.8)
    near = hill(a - 0.002, 0.0120)
    h += 0.00060 * fold * near + 0.00045 * slow * (1 - 0.7 * digits)
    seen('crease', all_, 0.55 * ramp(-fold, 0.45, 1.0) * near)
    web = (rig.chains[0][1] - rig.wrist) * 0.45 + (rig.chains[1][1] - rig.wrist) * 0.55
    r = rel - web
    pull = np.sin((r @ rig.along * 0.8 + r @ rig.across * 0.6 + wander) * 2 * math.pi / 0.0085)
    near = np.exp(-(np.linalg.norm(r, axis=1) / 0.0155) ** 2)
    h += 0.00050 * pull * near
    seen('crease', all_, 0.50 * ramp(-pull, 0.4, 1.0) * near)

    # Finger by finger
    for i, chain in enumerate(rig.chains):
        own = share[i]
        hit = np.nonzero(own > 0.02)[0]
        p, n, w = co[hit], normal[hit], ramp(own[hit], 0.10, 0.75)
        pts, ups = chain[1:], rig.up[i][1:]
        lengths = np.linalg.norm(np.diff(pts, axis=0), axis=1)
        starts = np.concatenate([[0], np.cumsum(lengths)])
        best = np.full(len(hit), 1e9)
        s, lat, top = np.zeros(len(hit)), np.zeros(len(hit)), np.zeros(len(hit))
        facing = np.zeros(len(hit))
        for j in range(len(lengths)):
            axis = unit(pts[j + 1] - pts[j])
            up = unit(ups[j] - axis * ups[j].dot(axis))
            lateral = np.cross(axis, up)
            t = (p - pts[j]) @ axis
            clipped = np.clip(t, -1 if j == 0 else 0, 1 if j == len(lengths) - 1 else lengths[j])
            off = p - pts[j] - clipped[:, None] * axis
            r = np.linalg.norm(off, axis=1)
            near = r < best
            best = np.where(near, r, best)
            s = np.where(near, starts[j] + clipped, s)
            lat = np.where(near, off @ lateral, lat)
            top = np.where(near, off @ up, top)
            facing = np.where(near, n @ up, facing)
        phi = np.arctan2(lat, top)
        upper = ramp(facing, -0.15, 0.50)
        dh = np.zeros(len(hit))
        mk = {k: np.zeros(len(hit)) for k in mask}
        wob = wander[hit]
        end = starts[-1]
        joints = [starts[1]] if len(lengths) == 2 else [starts[1], starts[2]]

        for j, at in enumerate(joints):
            big = j == 0
            # The joint is the widest place, bone all round and most of all on top
            dh += (0.00050 if big else 0.00025) * hill(s - at, 0.0075) * (0.55 + 0.75 * upper)
            mk['worn'] = np.maximum(mk['worn'], hill(s - at, 0.0070) * upper * (0.45 if big else 0.25))
            # Two or three soft folds across the bend
            for k in ((-1.0, 0.1, 1.1) if big else (-0.5, 0.6)):
                bend = 0.0011 * k * phi ** 2
                x = s + wob * 0.8 - at - k * 0.0037 - bend
                reach = (1 - ramp(np.abs(phi), 0.7, 1.7)) * ramp(noise(np.column_stack([lat * 120, np.full(len(hit), k * 5.7 + i), s * 40])), -0.75, 0.15)
                line = hill(x, 0.00150) * reach * (0.75 + 0.25 * math.sin(k * 5 + i * 2.1))
                dh += -0.00036 * line + 0.00016 * hill(np.abs(x) - 0.0025, 0.0013) * reach
                mk['crease'] = np.maximum(mk['crease'], 0.42 * line)
        # Cut to follow the finger: slimmer towards the end, which is rounded and polished by use
        tip = ramp(s, end - 0.0130, end - 0.0010)
        dh -= 0.00085 * ramp(s, starts[1] * 0.55, end - 0.004) + 0.00035 * tip
        mk['worn'] = np.maximum(mk['worn'], 0.70 * tip * (0.35 + 0.65 * ramp(facing, -0.6, 0.3)))
        mk['reach'] = ramp(s, starts[1] * 0.4, end)

        # Sewn up along both sides
        for turn in (-1.45, 1.45):
            d = np.abs(phi - turn) * np.hypot(lat, top) + 0.25 * wob
            run = ramp(s, 0.004, 0.012) * (1 - ramp(s, end - 0.005, end))
            dh += (0.00050 * hill(d, 0.00070) - 0.00025 * hill(d - 0.0017, 0.0007)) * run
            mk['crease'] = np.maximum(mk['crease'], 0.50 * hill(d - 0.0013, 0.0005) * run)
        h[hit] += dh * w
        for k in mask:
            mask[k][hit] = np.maximum(mask[k][hit], mk[k] * w)

    mask['hollow'] = ramp(-(h - 0.0013), 0.0002, 0.0016)
    if fine:
        # The skin of the leather: long and shallow, hardly there
        for turn, depth in ((1.30, 0.00013), (-0.60, 0.00010)):
            u, v = a * math.cos(turn) + b * math.sin(turn), b * math.cos(turn) - a * math.sin(turn)
            line = hill(noise(np.column_stack([(u + wander) * 40, (v + wander) * 170, co @ rig.normal * 40 + turn * 31])), 0.09)
            line = line * ramp(noise(co * 70 + turn * 50), -0.10, 0.50)
            h -= depth * line
            seen('crease', all_, 0.22 * line)
        h += 0.00005 * fbm(co * 600, 2)
    return h, mask


def vertex_normals(co, tris):
    n = np.zeros_like(co)
    e = co[tris]
    face = np.cross(e[:, 1] - e[:, 0], e[:, 2] - e[:, 0])
    for k in range(3):
        u, v = unit(e[:, (k + 1) % 3] - e[:, k] + 1e-12), unit(e[:, (k + 2) % 3] - e[:, k] + 1e-12)
        angle = np.arccos(np.clip((u * v).sum(1), -1, 1))
        np.add.at(n, tris[:, k], unit(face + 1e-20) * angle[:, None])
    return unit(n + 1e-20)


def weld(co):
    """Seam vertices are stored twice; sculpt them once."""
    key = np.round(co * 1e6).astype(np.int64)
    _, first, index = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return first, index.reshape(-1)


# --------------------------------------------------------------------------------------------------- Blender side
def blender_mesh(name, co, tris, uv=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([P(*p) for p in co.tolist()], [], tris.tolist())
    if uv is not None:
        me.uv_layers.new(name='skin').data.foreach_set('uv', uv.astype(np.float32).ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    return me


def link(me):
    obj = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def finer(rig, levels, extra):
    """The hand with rounder corners: subdivided, with `extra` (name -> value per welded vertex) carried along."""
    first, index = weld(rig.co)
    tris = index[rig.tris]
    keep = (tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 2])
    me = blender_mesh('hand', rig.co[first], tris[keep], rig.uv[rig.tris[keep]].reshape(-1, 2))
    for name, values in extra.items():
        me.attributes.new(name, 'FLOAT', 'POINT').data.foreach_set('value', values[first].astype(np.float32))
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.join_triangles(bm, faces=bm.faces, cmp_seam=False, cmp_uvs=True, angle_face_threshold=math.radians(40),
                             angle_shape_threshold=math.radians(60))
    bm.to_mesh(me)
    bm.free()
    obj = link(me)
    mod = obj.modifiers.new('fine', 'SUBSURF')
    mod.levels = mod.render_levels = levels
    out = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(obj)
    return out


def read(collection, name, width):
    a = np.empty(len(collection) * width, np.float32)
    collection.foreach_get(name, a)
    return a.reshape(-1, width).astype(np.float64)


def unturned(v):
    """Back from Blender's axes to the game's."""
    return np.column_stack([v[:, 0], v[:, 2], -v[:, 1]])


def game_shape(rig):
    """What the game draws: positions, normals, UVs, joints and weights, one row per corner that differs, and triangles."""
    names = {f'joint{k}': rig.weight[:, k] for k in range(rig.weight.shape[1])}
    names.update({f: rig.share[i] for i, f in enumerate(FINGERS)})
    me = finer(rig, 1, names)
    me.calc_loop_triangles()
    co, normal = unturned(read(me.vertices, 'co', 3)), unturned(read(me.vertex_normals, 'vector', 3))
    share = np.array([read(me.attributes[f].data, 'value', 1)[:, 0] for f in FINGERS])
    weight = np.column_stack([read(me.attributes[f'joint{k}'].data, 'value', 1)[:, 0] for k in range(rig.weight.shape[1])])
    h, _ = sculpt(rig, co, normal, share, fine=False)
    co = co + normal * h[:, None]
    tris = np.array([t.vertices for t in me.loop_triangles])
    loops = np.array([t.loops for t in me.loop_triangles])
    uv = read(me.uv_layers[0].data, 'uv', 2)
    normal = vertex_normals(co, tris)
    # A vertex on a UV seam is stored once per side
    corner = np.column_stack([tris.ravel(), np.round(uv[loops.ravel()] * 65535)]).astype(np.int64)
    _, first, index = np.unique(corner, axis=0, return_index=True, return_inverse=True)
    vertex = tris.ravel()[first]
    top = np.argsort(-weight[vertex], axis=1)[:, :4]
    share4 = np.take_along_axis(weight[vertex], top, 1)
    share4 = share4 / share4.sum(1, keepdims=True)
    return co[vertex], normal[vertex], uv[loops.ravel()][first], top, share4, index.reshape(-1, 3)


def detailed(rig, levels):
    """The same hand with a million faces, and every fold cut in."""
    out = finer(rig, levels, {f: rig.share[i] for i, f in enumerate(FINGERS)})
    co, normal = unturned(read(out.vertices, 'co', 3)), unturned(read(out.vertex_normals, 'vector', 3))
    fine_share = np.array([read(out.attributes[f].data, 'value', 1)[:, 0] for f in FINGERS])
    h, mask = sculpt(rig, co, normal, fine_share, fine=True)
    co = co + normal * h[:, None]
    out.vertices.foreach_set('co', np.column_stack([co[:, 0], -co[:, 2], co[:, 1]]).astype(np.float32).ravel())
    for k, v in mask.items():
        out.attributes.new(k, 'FLOAT', 'POINT').data.foreach_set('value', v.astype(np.float32))
    out.polygons.foreach_set('use_smooth', np.ones(len(out.polygons), bool))
    out.update()
    out.name = 'hand_high'
    print('HIGH', len(out.vertices), 'verts', flush=True)
    return link(out)


class Skin(Nodes):
    def mask(self, name):
        n = self.t.nodes.new('ShaderNodeAttribute')
        n.attribute_name = name
        return n.outputs['Fac']


def leather():
    """Black kid, waxed for years. The dye has thinned a little wherever he takes hold of things."""
    n = Skin('leather')
    grain = n.noise(40, 7, 0.60)
    col = n.mix(n.step(grain, 0.34, 0.68), (0.0112, 0.0098, 0.0094), (0.0205, 0.0172, 0.0156))
    tide = n.noise(17, 5, 0.6, n.warped(22, 0.016))
    col = n.mix(n.mul(n.step(tide, 0.52, 0.68), 0.35), col, (0.0085, 0.0074, 0.0070))
    rough = n.noise(120, 6, 0.62)
    rub = n.mul(n.step(n.add(n.mul(n.mask('worn'), 0.70), n.mul(rough, 0.60)), 0.62, 1.10), 0.75)
    col = n.mix(rub, col, (0.0440, 0.0325, 0.0250))
    dirt = n.top(n.step(n.mask('crease'), 0.22, 0.95), n.mul(n.step(n.crevice(0.0026), 0.25, 0.85), 0.8))
    col = n.mix(n.mul(dirt, 0.54), col, (0.0058, 0.0048, 0.0044))
    pebble = n.step(n.cells(900, 'F1', n.warped(320, 0.0008)), 0.10, 0.62)
    height = n.add(n.mul(pebble, -0.40), n.mul(n.noise(1000, 4, 0.6), 0.18))
    n.surface(col, n.lerp(rub, 0.40, 0.52), 0.0, n.bump(height, 0.35, 0.00026), 0.5)
    n.color = col
    return n


# ------------------------------------------------------------------------------------------------------- outputs
def new_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new('dark')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
    scene.render.engine = 'CYCLES'
    room.use_gpu(scene)
    scene.view_settings.view_transform = 'Raw'
    return scene


def preview(scene, rig, out):
    cam = bpy.data.cameras.new('eye')
    cam.angle = math.radians(22)
    o = bpy.data.objects.new('eye', cam)
    centre = rig.wrist + rig.along * 0.080
    views = {'arm': rig.normal * 0.70 + rig.along * 0.45, 'side': rig.normal * 0.25 + rig.across * 0.70, 'back': rig.normal * 0.62 + rig.along * 0.02, 'front': rig.normal * 0.36 + rig.along * 0.52, 'nails': rig.normal * 0.26 + rig.along * 0.10}
    scene.collection.objects.link(o)
    scene.camera = o
    for name, off, power, size in (('key', rig.normal * 0.45 + rig.along * -0.15 + rig.across * 0.30, 3.2, 0.05), ('fill', rig.normal * 0.4 + rig.along * 0.5 - rig.across * 0.3, 0.5, 0.4)):
        data = bpy.data.lights.new(name, 'AREA')
        data.energy, data.size = power, size
        data.color = (1.0, 0.86, 0.66)
        lamp = bpy.data.objects.new(name, data)
        lamp.location = P(*(centre + off))
        lamp.rotation_euler = (P(*centre) - lamp.location).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(lamp)
    scene.render.resolution_x, scene.render.resolution_y = int(arg('--width', 700)), int(arg('--height', 900))
    scene.cycles.samples = int(arg('--samples', 48))
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'Standard'
    for name in arg('--views', 'back,front').split(','):
        aim = centre + rig.along * {'nails': 0.075, 'arm': -0.085, 'side': -0.085}.get(name, 0)
        o.location = P(*(aim + views[name]))
        # Wrist at the top, fingers down, as the player sees them
        up = P(*(-rig.along))
        z = -(P(*aim) - o.location).normalized()
        x = up.cross(z).normalized()
        o.rotation_euler = Matrix((x, z.cross(x), z)).transposed().to_euler()
        scene.render.filepath = f'{out}_{name}.png'
        scene.render.image_settings.file_format = 'PNG'
        bpy.ops.render.render(write_still=True)
        print('PREVIEW', name, flush=True)


def save_webp(scene, img, path, quality):
    s = scene.render.image_settings
    s.file_format, s.color_mode, s.quality = 'WEBP', 'RGB', quality
    scene.view_settings.view_transform = 'Raw'
    img.save_render(path, scene=scene)
    print('SAVED', os.path.basename(path), os.path.getsize(path), flush=True)


def bake(scene, rig, high, skin, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    co, normal, uv, _, _, tris = game_shape(rig)
    me = blender_mesh('hand_low', co, tris, uv[tris].reshape(-1, 2))
    # Split along the UV seams, but shaded as one surface
    me.normals_split_custom_set_from_vertices([tuple(P(*n)) for n in normal.tolist()])
    low = link(me)
    plain = bpy.data.materials.new('low')
    plain.use_nodes = True
    low.data.materials.append(plain)
    target = plain.node_tree.nodes.new('ShaderNodeTexImage')
    plain.node_tree.nodes.active = target
    bpy.ops.object.select_all(action='DESELECT')
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    b = scene.render.bake
    b.use_selected_to_active, b.cage_extrusion, b.max_ray_distance = True, 0.0032, 0.0085
    b.margin, b.margin_type = 10, 'EXTEND'
    scene.cycles.use_denoising = False

    def shoot(name, kind, samples):
        # Twice the size, then halved: the folds are finer than a texel
        img = bpy.data.images.new(name, ATLAS * 2, ATLAS * 2, float_buffer=True, alpha=False)
        img.colorspace_settings.name = 'Non-Color'
        target.image = img
        scene.cycles.samples = samples
        bpy.ops.object.bake(type=kind)
        px = np.empty((ATLAS * 2) ** 2 * 4, np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(ATLAS * 2, ATLAS * 2, 4)[..., :3]
        return px.reshape(ATLAS, 2, ATLAS, 2, 3).mean((1, 3))

    def store(name, px, quality):
        img = bpy.data.images.new(name + '_out', ATLAS, ATLAS, alpha=False)
        img.colorspace_settings.name = 'Non-Color'
        img.pixels.foreach_set(np.dstack([px, np.ones(px.shape[:2])]).astype(np.float32).ravel())
        save_webp(scene, img, os.path.join(out_dir, name + '.webp'), quality)

    normal = shoot('normal', 'NORMAL', 16) * 2 - 1
    normal = normal / np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-6)
    # Between the fingers the rays land on the next finger: leave those spots flat
    miss = normal[..., 2] < 0.62
    for _ in range(4):
        miss = miss | np.roll(miss, 1, 0) | np.roll(miss, -1, 0) | np.roll(miss, 1, 1) | np.roll(miss, -1, 1)
    print('NORMAL misses', round(float(miss.mean()) * 100, 2), '%', flush=True)
    normal[miss] = (0, 0, 1)
    store('banker_glove_normal', normal * 0.5 + 0.5, 92)

    # Colour alone: the game supplies the light
    t = skin.t
    glow = t.nodes.new('ShaderNodeEmission')
    t.links.new(skin.color, glow.inputs[0])
    end = next(x for x in t.nodes if x.type == 'OUTPUT_MATERIAL')
    t.links.new(glow.outputs[0], end.inputs[0])
    color = np.clip(shoot('color', 'EMIT', 32), 0, 1)
    srgb = np.where(color <= 0.0031308, color * 12.92, 1.055 * np.power(np.maximum(color, 1e-7), 1 / 2.4) - 0.055)
    store('banker_glove', srgb, 90)


def write_models(out_dir):
    for side in ('left', 'right'):
        rig = Rig(side)
        path = os.path.join(out_dir, f'banker_hand_{side}.glb')
        shape = game_shape(rig)
        rig.glb.save(path, *shape)
        print('MODEL', side, len(shape[0]), 'verts', len(shape[-1]), 'tris', os.path.getsize(path), 'bytes', flush=True)


if __name__ == '__main__':
    scene = new_scene()
    if '--models' in room.ARGV:
        write_models(arg('--models'))
        sys.exit(0)
    rig = Rig('left')
    high = detailed(rig, int(arg('--levels', 5)))
    skin = leather()
    high.data.materials.append(skin.mat)
    if '--preview' in room.ARGV:
        preview(scene, rig, arg('--preview'))
    if '--bake' in room.ARGV:
        bake(scene, rig, high, skin, arg('--bake'))
        write_models(arg('--bake'))
