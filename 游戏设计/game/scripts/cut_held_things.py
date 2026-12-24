"""
Develops what build_held_things.py photographed, and writes how each page has to be bent to lie on its paper.

    python scripts/cut_held_things.py DIR public/assets/site [--only book,news] [--look FILE.jpg]        (numpy, Pillow, ffmpeg)
"""
import json
import math
import os
import subprocess
import sys

import numpy as np
from PIL import Image

F = np.float32
EXPOSURE = {'news': 1.12, 'page': 1.2, 'slip': 1.35, 'leaf': 1.3}


def size_of(path):
    probe = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path], capture_output=True, text=True, check=True)
    return tuple(map(int, probe.stdout.strip().split(',')[:2]))


def read(path, alpha=False):
    npy = path + '.npy'
    if os.path.exists(npy):
        p = np.nan_to_num(np.load(npy).astype(F))
        rgb = p[..., :3]
        return (rgb, np.clip(p[..., 3], 0, 1)) if alpha else rgb
    w, h = size_of(path)
    fmt, n = ('gbrapf32le', 4) if alpha else ('gbrpf32le', 3)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', fmt, '-'], capture_output=True, check=True).stdout
    p = np.nan_to_num(np.frombuffer(raw, F).reshape(n, h, w))
    rgb = np.stack([p[2], p[0], p[1]], -1)
    return (rgb, np.clip(p[3], 0, 1)) if alpha else rgb


def blur(a, radius):
    h, w = a.shape[:2]
    m = int(radius * 3) + 1
    fy, fx = np.fft.fftfreq(h + 2 * m)[:, None], np.fft.rfftfreq(w + 2 * m)[None]
    k = np.exp(-2 * (np.pi * radius) ** 2 * (fy * fy + fx * fx))
    out = []
    for c in range(a.shape[2]):
        q = np.pad(a[..., c], m, mode='edge')
        out.append(np.fft.irfft2(np.fft.rfft2(q) * k, s=q.shape)[m:m + h, m:m + w])
    return np.stack(out, -1).astype(F)


def develop(lin, exposure=1.0, bleach=0.14):
    """
    Colour film under a tungsten lamp: light spreads a little in the emulsion, the shadows close softly, bright paper does not
    burn out, and strong colours lose some of their strength.
    """
    h = lin.shape[0]
    x = lin * exposure
    glow = np.clip(x - 0.75, 0, 8)
    x = x + 0.10 * blur(glow, 0.004 * h) * (1.0, 0.72, 0.50) + 0.05 * blur(glow, 0.03 * h) * (1.0, 0.66, 0.42)
    lum = (x * (0.2126, 0.7152, 0.0722)).sum(-1, keepdims=True)
    x = np.clip(lum + (x - lum) * (1 - bleach), 0, None)
    # The lamp is yellow, but the eye has got used to half of it
    x = x * (0.985, 1.0, 1.09)
    y = x * 1.02
    y = y * y / (y + 0.0035)
    y = (y * (2.51 * y + 0.03)) / (y * (2.43 * y + 0.59) + 0.14)
    y = np.clip(y, 0, 1) ** (1 / 2.2)
    return (y + np.array((0.010, 0.009, 0.010), F) * (1 - y)).astype(F)


def picture(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def bend(src, name, print_, out):
    """The shift for every place of a sheet, as red and green round a middle grey; returns what full colour stands for, in units"""
    d = np.load(os.path.join(src, 'out', f'{name}_{print_}.npz'))
    du, dv = d['du'], d['dv']
    most = float(max(np.abs(du).max(), np.abs(dv).max(), 1e-3))
    if most * 2 < FLAT:
        # As flat as the page itself
        return 0
    rgb = np.stack([0.5 + 0.5 * du / most, 0.5 + 0.5 * dv / most, np.full_like(du, 0.5)], -1)
    Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, f'bend_{name}_{print_}.png'), optimize=True)
    return round(2 * most, 4)


def corners(surface, focal, grow=0.0):
    """Where the four corners of a printed surface are seen; the same sums as the transform in Held.tsx"""
    (w, h), move, turn = surface['size'], np.array(surface['move']), np.radians(surface['turn'])
    p = np.array([[-w / 2 - grow, -h / 2 - grow, 0], [w / 2 + grow, -h / 2 - grow, 0], [w / 2 + grow, h / 2 + grow, 0], [-w / 2 - grow, h / 2 + grow, 0]])
    (a, b, c), z = turn, np.zeros(4)
    p = np.stack([p[:, 0] * math.cos(c) - p[:, 1] * math.sin(c), p[:, 0] * math.sin(c) + p[:, 1] * math.cos(c), z], 1)
    p = np.stack([p[:, 0] * math.cos(b), p[:, 1], -p[:, 0] * math.sin(b)], 1)
    p = np.stack([p[:, 0], p[:, 1] * math.cos(a), p[:, 1] * math.sin(a) + p[:, 2]], 1)
    x, y, z = (p + move).T
    return [(float(u), float(v)) for u, v in zip(x * focal / (focal - z), y * focal / (focal - z))]


def outline(points):
    """The shape that all of these points lie in"""
    p = sorted(points)

    def half(q):
        out = []
        for a in q:
            while len(out) > 1 and (out[-1][0] - out[-2][0]) * (a[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (a[0] - out[-2][0]) <= 0:
                out.pop()
            out.append(a)
        return out[:-1]
    return half(p) + half(p[::-1])


def flatten(a, box, surface, shift, focal, wide):
    """A sheet of the picture as it would look from straight above, in the light of any other lamp: for the same sheet on the game's table"""
    (w, h), move, turn = surface['size'], np.array(surface['move']), np.radians(surface['turn'])
    high = round(wide * h / w)
    sx, sy = np.meshgrid((np.arange(wide) + 0.5) / wide * w - w / 2, (np.arange(high) + 0.5) / high * h - h / 2)

    def take(m, u, v):
        """`m` at places given from 0 to 1"""
        u, v = np.clip(u, 0, 1) * (m.shape[1] - 1), np.clip(v, 0, 1) * (m.shape[0] - 1)
        i, j = np.minimum(u.astype(int), m.shape[1] - 2), np.minimum(v.astype(int), m.shape[0] - 2)
        p, q = u - i, v - j
        if m.ndim == 3:
            p, q = p[..., None], q[..., None]
        return (m[j, i] * (1 - p) + m[j, i + 1] * p) * (1 - q) + (m[j + 1, i] * (1 - p) + m[j + 1, i + 1] * p) * q
    # The page is bent by looking up where each place comes from; here it is the other way round
    px, py = sx, sy
    for _ in range(5):
        u, v = px / w + 0.5, py / h + 0.5
        px, py = sx - take(shift['du'], u, v), sy - take(shift['dv'], u, v)
    a_, b_, c_ = turn
    x, y, z = px * math.cos(c_) - py * math.sin(c_), px * math.sin(c_) + py * math.cos(c_), 0.0
    x, z = x * math.cos(b_) + z * math.sin(b_), -x * math.sin(b_) + z * math.cos(b_)
    y, z = y * math.cos(a_) - z * math.sin(a_), y * math.sin(a_) + z * math.cos(a_)
    x, y, z = x + move[0], y + move[1], z + move[2]
    k = focal / (focal - z)
    u, v = (x * k - box[0]) / (box[2] - box[0]), (y * k - box[1]) / (box[3] - box[1])
    return take(a, u, v), np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))


# Bent by less than this, nobody can tell
FLAT = 0.45

if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    look = sys.argv[sys.argv.index('--look') + 1] if '--look' in sys.argv else None
    plan_file = sys.argv[sys.argv.index('--plan') + 1] if '--plan' in sys.argv else None
    done = os.path.join(src, 'out')
    names = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else [f[:-5] for f in sorted(os.listdir(done)) if f.endswith('.json')]
    plan = {}
    for name in names:
        with open(os.path.join(done, name + '.json')) as f:
            known = json.load(f)
        body = []
        for p, where in known['prints'].items():
            where['bend'] = bend(src, name, p, os.path.dirname(look) if look else out)
            if p not in ('table', 'button'):
                body += corners(where, known['focal'], 1.5)
        plan[name] = dict(box=known['box'], states=known['states'], prints=known['prints'], body=[[round(x, 1), round(y, 1)] for x, y in outline(body)])
        for more in ('cuts', 'rows'):
            if more in known:
                plan[name][more] = known[more]
        for state in ('', *plan[name]['states']):
            whole = f'{name}_{state}' if state else name
            path = os.path.join(done, whole + '.exr')
            if not os.path.exists(path) or '--no-pictures' in sys.argv:
                continue
            clear = known.get('clear', plan[name]['box'][1] < -50)
            if state in known.get('loose', ()):
                # A thing by itself with the shadow it throws. The browser mixes in display values: a shadow that halves the light
                # covers only a quarter there.
                clear = True
                lin, both = read(path, True)
                _, own = read(path.replace('.exr', '_mask.exr'), True)
                shade = np.clip((both - own) / np.maximum(1 - own, 1e-3), 0, 1) * (own < 0.998)
                shade = 1 - (1 - np.where(shade < 0.012, 0, shade)) ** (1 / 2.2)
                alpha = own + (1 - own) * shade
                a = develop(lin / np.maximum(own, 0.02)[..., None] * (own > 0.004)[..., None], EXPOSURE.get(name, 1.0))
                im = picture(np.dstack([a * (own / np.maximum(alpha, 1e-3))[..., None], alpha]))
            elif clear:
                lin, alpha = read(path, True)
                a = develop(lin / np.maximum(alpha, 1e-3)[..., None] * (alpha > 0.002)[..., None], EXPOSURE.get(name, 1.0))
                im = picture(np.dstack([a, alpha]))
            else:
                a = develop(read(path), EXPOSURE.get(name, 1.0))
                im = picture(a)
            print(whole, im.size, 'mean %.0f p50 %.0f p95 %.0f' % (a.mean() * 255, np.median(a) * 255, np.percentile(a, 95) * 255), flush=True)
            if name == 'wire':
                # The light of the photograph goes, the shade of folds and tape stays
                around = plan[name]['states'][state] if state else plan[name]['box']
                flat, inside = flatten(a, around, known['prints']['page'], np.load(os.path.join(done, 'wire_page.npz')), known['focal'], 1024)
                flat = flat ** 2.2
                if not state:
                    pool = blur(flat, 90)
                    whole_flat = flat
                else:
                    # Beyond the part that was photographed again it is the same sheet
                    keep = np.clip(inside / 0.012, 0, 1)[..., None]
                    flat = whole_flat * (1 - keep) + flat * keep
                flat = np.clip(flat / pool * pool.mean((0, 1)) * 1.12, 0, 1) ** (1 / 2.2)
                picture(flat).save(os.path.join(os.path.dirname(look) if look else out, f'telegram{"_" + state if state else ""}.webp'), quality=84, method=6)
            if look:
                if clear:
                    ground = Image.new('RGBA', im.size, (46, 42, 36, 255))
                    ground.alpha_composite(im)
                    im = ground
                im.convert('RGB').save(look.replace('.jpg', f'_{whole}.jpg'), quality=93)
            else:
                im.save(os.path.join(out, f'held_{whole}.webp'), quality=82, method=6)
    if plan_file:
        # What is known of the others stays
        before = {}
        if os.path.exists(plan_file):
            with open(plan_file) as f:
                before = json.load(f)['pictures']
        if '--merge-states' in sys.argv:
            for k, v in plan.items():
                if k in before:
                    before[k]['states'].update(v['states'])
                    before[k]['prints'].update(v['prints'])
                else:
                    before[k] = v
        else:
            before.update(plan)
        with open(plan_file, 'w') as f:
            f.write('{"focal":200.539,"pictures":{\n' + ',\n'.join(f'"{k}":' + json.dumps(v, separators=(',', ':')) for k, v in sorted(before.items())) + '\n}}\n')
