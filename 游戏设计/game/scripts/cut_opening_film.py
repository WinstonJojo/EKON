"""Cut and grade the opening film from the frames of build_opening_film.py.

    python scripts/cut_opening_film.py <frames folder> public/assets/film        (needs numpy, Pillow and ffmpeg)

Coin, vault, press: three shots joined where one wheel lies on top of the next. The grade is the one of the table
(src/scene/fx/FilmGrade.tsx): bone and maroon, only red keeps its colour. The shots are rendered at 30 pictures a second and
shown at 60; ffmpeg works out the pictures in between and keeps them in <frames folder>/60.
"""
import glob
import math
import os
import subprocess
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image

FRAMES, OUT = sys.argv[1], sys.argv[2]
RENDERED, FPS, W, H = 30, 60, 960, 540
SHOTS = ('coin', 'vault', 'press')
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
RADIUS = np.sqrt(((xx / W - 0.5) * 1.12) ** 2 + (yy / H - 0.5) ** 2) * 2
VIGNETTE = 1 - 0.62 * np.clip(RADIUS - 0.42, 0, 1) ** 1.7


def smear(a, radius):
    """Gaussian blur of a small picture, one axis after the other"""
    offsets = np.arange(-3 * radius, 3 * radius + 1)
    weights = np.exp(-0.5 * (offsets / radius) ** 2)
    weights /= weights.sum()
    for axis in (0, 1):
        n = a.shape[axis]
        a = sum(w * np.take(a, np.clip(np.arange(n) + o, 0, n - 1), axis) for o, w in zip(offsets, weights))
    return a.astype(np.float32)


def bloom(hot):
    small = hot.reshape(H // 4, 4, W // 4, 4, 3).mean((1, 3))
    glow = 0.30 * smear(small, 2) + 0.26 * smear(small, 7)
    # Pillow reads the numbers as 32 bit, whatever the array holds
    up = [Image.fromarray(np.ascontiguousarray(glow[..., c], np.float32)).resize((W, H), Image.BICUBIC) for c in range(3)]
    return np.stack([np.asarray(i, np.float32) for i in up], -1)


def grade(srgb, exposure=1.0):
    lin = srgb ** 2.2 * float(exposure)
    lin = np.clip(lin + bloom(np.clip(lin - 0.42, 0, None)), 0, None)
    lum = (lin * (0.30, 0.56, 0.14)).sum(-1, keepdims=True)
    top = lin.max(-1, keepdims=True) + 1e-5
    red = np.clip((lin[..., :1] - 1.55 * lin[..., 1:2]) / top, 0, 1)
    lin = lum + (lin - lum) * (0.44 + 0.66 * red)
    # Shadows fall to maroon, light to bone
    t = np.clip(lum / 0.55, 0, 1)
    lin = lin * ((1 - t) * np.array((1.10, 0.90, 0.92), np.float32) + t * np.array((1.05, 0.985, 0.86), np.float32))
    lin = lin * VIGNETTE[..., None]
    x = lin * 0.86
    x = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)
    x = np.clip(x, 0, 1) ** (1 / 2.2)
    return x + (np.array((0.030, 0.012, 0.014), np.float32) * (1 - x))


def load(path):
    return np.asarray(Image.open(path).convert('RGB'), np.float32) / 255


def tween(shot):
    """Pictures of a shot at the speed of the film"""
    rendered = glob.glob(os.path.join(FRAMES, f'{shot}_*.png'))
    out, wanted = os.path.join(FRAMES, str(FPS)), len(rendered) * FPS // RENDERED
    os.makedirs(out, exist_ok=True)
    done = sorted(glob.glob(os.path.join(out, f'{shot}_*.png')))
    if rendered and len(done) != wanted:
        # Room at the end: the filter needs to see beyond the pictures it works on
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(RENDERED), '-i', os.path.join(FRAMES, f'{shot}_%03d.png'),
                        '-vf', f'tpad=stop=6:stop_mode=clone,minterpolate=fps={FPS}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:me=epzs:vsbmc=1:scd=none',
                        '-frames:v', str(wanted), os.path.join(out, f'{shot}_%04d.png')], check=True)
        done = sorted(glob.glob(os.path.join(out, f'{shot}_*.png')))
    return done


def film(shots):
    """Every frame as (its pictures, its exposure); two blended frames sit on each cut, and each cut arrives with a flash"""
    frames = []
    for shot, paths in zip(SHOTS, shots):
        for i, path in enumerate(paths):
            if i == 0 and frames:
                print(f'cut to {shot} at {len(frames) / FPS:.3f} s')
                before = frames[-1][0][0]
                frames += [((before, before, path), 1.35), ((before, path, path), 1.6)]
            flash = 1 + (0.7 * math.exp(-i / 4.8) if shot != 'coin' else 0)
            fade = min(1.0, (i + 1) / 28) if shot == 'coin' else 1.0
            frames.append(((path,), flash * fade))
    print(f'{len(frames)} frames, {len(frames) / FPS:.3f} s')
    return frames


def develop(frame):
    paths, exposure = frame
    picture = sum(load(p) for p in paths) / len(paths)
    return (np.clip(grade(picture, exposure), 0, 1) * 255 + 0.5).astype(np.uint8).tobytes()


def main():
    os.makedirs(OUT, exist_ok=True)
    raw = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-an',
           '-vf', 'scale=1280:720:flags=lanczos,format=yuv420p']
    keys = ['-force_key_frames', 'expr:eq(mod(n,30),0)']
    mp4 = subprocess.Popen(raw + ['-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-profile:v', 'high', '-movflags', '+faststart', *keys,
                                  os.path.join(OUT, 'opening.mp4')], stdin=subprocess.PIPE)
    webm = subprocess.Popen(raw + ['-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-row-mt', '1', '-cpu-used', '3', *keys,
                                   os.path.join(OUT, 'opening.webm')], stdin=subprocess.PIPE)
    with Pool(min(6, os.cpu_count() or 2)) as pool:
        frames = film(pool.map(tween, SHOTS, 1))
        # in batches: finished frames must not pile up in front of the encoders
        for k in range(0, len(frames), 48):
            for data in pool.imap(develop, frames[k:k + 48], 2):
                mp4.stdin.write(data)
                webm.stdin.write(data)
    for p in (mp4, webm):
        p.stdin.close()
        assert p.wait() == 0
    for name in ('opening.mp4', 'opening.webm'):
        print(name, os.path.getsize(os.path.join(OUT, name)) // 1024, 'KB')


if __name__ == '__main__':
    main()
