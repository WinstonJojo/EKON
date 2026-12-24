"""Scores the opening film and puts the track into both files.

    python3 scripts/build_film_sound.py [film folder] [--wav track.wav]

Every sound sits on something that is seen: scripts/build_opening_film.py says when the wheel stops and the door swings. The
press runs at the tempo of the score (build_music.py), fourteen beats up to the last frame. The telegram slaps on the lens one
beat before that and takes the sound with it, so that the score comes in out of silence, and in step.
"""

import argparse
import math
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from build_music import BPM, D, anvil, kick, reed, steam  # noqa: E402
from build_sfx import card, creak, debris, generator, groan, key, paper, scrape  # noqa: E402
from sound_kit import (  # noqa: E402
    FFMPEG, SR, bend, clock, db, dice, drive, edges, eq, fall, in_room, loudness, mix, noise, pan, rod, samples, squash, strike,
    sweep, thump, voice, write_wav,
)

VAULT, PRESS, END = 5.4, 12.2333, 18.9  # src/data/openingFilm.ts
# in the vault, counted from its first picture
WHEEL_SPEED, WHEEL_STOP = 1.9, 1.75
LOCKS = (WHEEL_STOP + 0.10, WHEEL_STOP + 0.60)
SWING, OPEN, RUSH = 2.55, 5.30, 3.55
BEAT = 60 / BPM
SLAP = END - BEAT
PAPER = PRESS + 4.35  # the telegram tears loose


def counted(end, count, start=0.0):
    """Every beat that lies before `end` on the grid that ends there, with its distance in beats"""
    return [(end - k * BEAT, k) for k in range(count, 0, -1) if end - k * BEAT >= start]


def hit(sec=2.6, seed=0):
    """The low brass and iron that a cut lands on"""
    f = np.array([D, D * 1.004, 2 * D, 2 * D * 1.003, 3 * D * 0.999, 4 * D * 1.002])
    blow = reed(f, sec, 260, 1300, 0.4, 0.9, 3.0, seed=seed) * bend(sec, (0, 0), (0.04, 1), (0.7, 0.6), (sec, 0))
    return mix(sec, (0, blow, 0.7), (0, strike('iron', 0.55), 0.9), (0, strike('door', 0.7), 0.6), (0, thump(1.5, 120, 34, 0.05, 1.1, 2.4), 1.0))


def heart(level):
    return eq(thump(0.42, 112, 42, 0.03, 0.34, 2.0), ('low', 300)) * level


def coin():
    sec = VAULT + 0.1
    t = clock(sec)
    u = np.clip(t / (VAULT - 1 / 30), 0, 1)
    tumble = 4.62 * math.pi * (1 - u) ** 1.9
    rate = np.abs(np.gradient(tumble, 1 / SR))
    ring = sum(np.sin(2 * np.pi * f * t + p) * a * np.exp(-6.908 * t / d) for f, a, d, p in (
        (3120, 1, 4.6, 0), (3137, 0.7, 4.0, 1), (4985, 0.55, 2.6, 2), (7630, 0.35, 1.5, 0.5), (11050, 0.2, 0.8, 1.5)))
    ring = ring * (0.35 + 0.65 * np.cos(tumble) ** 2) * np.minimum(1, t / 0.0008)
    air = sweep(noise(800, sec), 220, 2300) * (rate / rate.max()) * np.abs(np.sin(tumble)) ** 2
    low = reed((D, D * 1.004, 2 * D, 3 * D), sec, 150, 420, 3.6, 0.9, 2.0, seed=3) * bend(
        sec, (0, 0), (1.2, 0.16), (3.4, 0.42), (sec - 0.1, 1), (sec, 0))
    rise = sweep(noise(801, 2.4), np.geomspace(180, 1800, 12), np.geomspace(800, 13000, 12)) * bend(2.4, (0, 0), (1.6, 0.26), (2.37, 1), (2.4, 0))
    iron = strike('iron', 0.7)[::-1]
    # a slow heart that doubles before the cut, and a clock that has been running all along
    beats = [(at, heart(1), 0.28 + 0.045 * (11 - k)) for at, k in counted(VAULT, 11, 0.1) if k % 2 or k < 5]
    clock_ = [(at + half * BEAT / 2, key(half, 1.35 if half else 1.1), 0.05 + 0.008 * (11 - k)) for at, k in counted(VAULT, 11, 0.1) for half in (0, 1)]
    return mix(sec, (0.03, key(3, 1.5), 0.35), (0.03, ring, 0.20), (0, air, 0.50), (0, low, 0.42), (VAULT - 2.4, rise, 0.95),
               (VAULT - len(iron) / SR, iron, 0.80), *beats, *clock_)


def vault():
    sec = PRESS - VAULT + 0.05
    turn = lambda t: WHEEL_SPEED * (t - t ** 3 / (3 * WHEEL_STOP ** 2))
    ticks, k, t = [], 0, 0.0
    while t < WHEEL_STOP - 0.004:
        if turn(t) >= k * 2 * math.pi / 40:
            ticks.append((t, key(k, 0.85 + 0.02 * (k % 4)), 0.36))
            k += 1
        t += 0.001
    r = dice(810)
    # twenty-four bolts draw in, one after another round the door; the last one is the heaviest
    first, last = LOCKS
    locks = [(first + (last - first) * i / 24, strike(('bolt', 'catch', 'latch', 'shut')[i % 4], r.uniform(0.62, 0.9)), r.uniform(0.22, 0.36) * (0.7 + 0.5 * i / 24)) for i in range(24)]
    long = OPEN - SWING
    door = mix(long + 0.2, (0, groan(811, long, 42, ((0, 0), (0.35, 1), (long * 0.7, 0.75), (long, 0))), 0.8),
               (0, scrape(812, long * 0.9, 0.30, ((0, 0), (0.15, 1), (0.7, 0.6), (1, 0))), 0.42),
               (0.08, creak(813, long * 0.75, np.array([14, 40, 52, 30, 14]), 300, np.array([0.3, 1, 0.8, 0.5, 0.15])), 0.34))
    breath = sweep(noise(814, 2.6, -1), np.geomspace(1700, 140, 10), np.geomspace(8800, 800, 10)) * bend(2.6, (0, 0), (0.05, 1), (0.8, 0.5), (2.6, 0))
    rush = sec - RUSH
    fast = sweep(noise(815, rush, -1), np.geomspace(80, 700, 12), np.geomspace(400, 11000, 12)) * bend(
        rush, (0, 0), (rush * 0.5, 0.10), (rush * 0.85, 0.46), (rush - 0.02, 1), (rush, 0))
    engine = generator(rush, 20, 150, ((0, 0), (rush * 0.5, 0.26), (rush - 0.02, 1), (rush, 0)))
    low = reed((D, D * 1.004, 3 * D), sec, 120, 400, 5.0, 0.9, 2.0, seed=4) * bend(sec, (0, 0), (0.6, 0.12), (SWING, 0.3), (RUSH, 0.5), (sec - 0.03, 1), (sec, 0))
    gold = [(3.55 + 0.075 * i, rod(820 + i, r.uniform(2300, 5200), 1.0, 0.7, 0.5, 9000), 0.020 * r.uniform(0.4, 1)) for i in range(26)]
    beats = [(at - VAULT, heart(1), 0.30 + 0.05 * (11 - k)) for at, k in counted(PRESS, 11) if (k % 2 or k < 5) and at - VAULT > LOCKS[1]]
    return mix(sec, (0, hit(2.4, 1), 0.95), (0, scrape(816, WHEEL_STOP, 0.75, ((0, 1), (0.6, 0.6), (1, 0.2))), 0.15), *ticks,
               (WHEEL_STOP, strike('iron', 0.72), 0.85), (WHEEL_STOP, strike('shut', 0.7), 0.6), *locks,
               (last, strike('iron', 0.55), 0.95), (last, strike('door', 0.75), 0.7), (last, thump(1.0, 130, 36, 0.04, 0.8, 2.2), 0.85),
               (SWING - 0.03, breath, 0.55), (SWING, door, 0.8), *gold, (0, low, 0.34), *beats, (RUSH, fast, 2.1), (RUSH, engine, 0.75))


def press():
    """Seen in slow motion: half the hits at first, all of them once the telegram comes"""
    sec = END - PRESS
    stop, step = SLAP - PRESS, BEAT / 4
    parts = [(0, hit(2.8, 2), 0.95)]
    for b in range(13):
        late = b >= 8
        if late or b % 4 == 0:
            parts += [(b * BEAT, kick(b % 2), 0.74), (b * BEAT, strike('press', 0.86), 0.5)]
        else:
            parts.append((b * BEAT, heart(1), 0.55))
        if b % 4 == 2 or (late and b % 2 == 0):
            parts += [(b * BEAT, anvil(b % 3), 0.42), (b * BEAT, strike('press2', 0.86), 0.42)]
        parts.append((b * BEAT + 2 * step, steam(b % 5, 0.14), 0.10 + 0.006 * b))
        for s, level in ((2, 1.0), (3, 0.7)):
            note = 2 * D * (2 ** (1 / 12) if b in (3, 7, 11) else 1)
            voice_ = edges(reed((note, note * 1.004), 0.135, 900 + 130 * b, 230, 0.04, 1.8, 3.0, seed=s), 0.002, 0.012)
            parts.append((b * BEAT + s * step, voice_, (0.12 + 0.018 * b) * level))
    machine = mix(sec, *[(k * BEAT / 2, strike(('catch', 'key3', 'bolt', 'key2')[k % 4], 0.7), 0.20) for k in range(26)])
    r = dice(830)
    sheets = [(r.uniform(0.3, stop - 0.5), eq(card(k, r.uniform(0.5, 0.95)), ('high', 380)), r.uniform(0.10, 0.28)) for k in range(34)]
    by = lambda seed, s, low, high: sweep(noise(seed, s, -1), np.array([low, low * 2.4, low * 0.8]), np.array([high, high * 2.2, high * 0.6])) * bend(s, (0, 0), (s * 0.45, 1), (s, 0))
    at, flaps = PAPER - PRESS, []
    while at < stop - 0.06:
        u = (at - (PAPER - PRESS)) / (SLAP - PAPER)
        flaps.append((at, card(len(flaps), 0.62 + 0.38 * u), 0.10 + 0.50 * u))
        at += 0.17 - 0.105 * u
    rise = sweep(noise(831, 2.4), np.geomspace(200, 1700, 12), np.geomspace(800, 12500, 12)) * bend(2.4, (0, 0), (1.6, 0.32), (2.38, 1), (2.4, 0))
    roll = [(stop - 1.5 * BEAT + k * step, strike('door' if k % 2 else 'shut', 0.74 + 0.06 * k), 0.16 + 0.08 * k) for k in range(6)]
    return mix(sec, *parts, (0, machine), *sheets, (0.7, by(832, 1.1, 180, 1200), 0.7), (2.3, by(833, 1.2, 140, 1000), 0.8), (3.7, by(835, 1.0, 180, 1300), 0.7),
               *flaps, (stop - 2.4, rise, 0.42), *roll, (0.5, debris(834, 2.6, 12, 0.55, 0.95), 0.10))


def track():
    dry = mix(END, (0, coin(), 0.75), (VAULT, vault(), 1.0), (PRESS, press(), 1.05))
    # further to the sides than the picture: a cinema, not a table
    wide = in_room(dry, 0.42)[:samples(END)]
    side = pan(eq(noise(840, END, -4), ('low', 300)) * bend(END, (0, 0), (1.5, 0.5), (VAULT - 0.1, 1), (VAULT + 0.1, 0.4), (PRESS, 1), (SLAP, 0.6), (END, 0.3)), -0.7) * 0.05
    x = wide + side
    under = eq(x, ('low', 210), ('low', 330)) * 0.7
    paper_on = bend(END, (0, 0), (SLAP - 0.004, 0), (SLAP + 0.02, 1), (END, 1))[:, None]
    x = x * (1 - paper_on) + under * paper_on
    slap = in_room(mix(BEAT, (0, card(0, 0.7), 1.0), (0.004, card(2, 0.55), 0.8), (0, thump(0.3, 150, 60, 0.02, 0.18, 1.6), 0.5), (0.03, paper(1, 0.30, ((0, 1), (0.3, 0.35), (1, 0))), 0.35)), 0.2)
    x = mix(END, (0, x), (SLAP, slap, 1.1))
    x = voice(x, (-5, -5, -7, -9, -13), 6.0)
    x = squash(x / np.abs(x).max() * 1.5, 0.42, 2.2, 0.010, 0.18)
    x = x * db(-15.5 - loudness(x, END))
    x = 0.93 * np.tanh(x / 0.93)
    return edges(x, 0.004, 0.012)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('folder', nargs='?', default=os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'film'))
    ap.add_argument('--wav', default='')
    args = ap.parse_args()
    x = track()
    wav = args.wav or os.path.join(args.folder, 'opening.wav')
    write_wav(wav, x)
    for name, codec in (('opening.mp4', ['-c:a', 'aac', '-b:a', '144k', '-movflags', '+faststart']), ('opening.webm', ['-c:a', 'libopus', '-b:a', '112k'])):
        path = os.path.join(args.folder, name)
        stem, ext = os.path.splitext(path)
        subprocess.run([FFMPEG, '-v', 'error', '-y', '-i', path, '-i', wav, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', *codec, stem + '.new' + ext], check=True)
        os.replace(stem + '.new' + ext, path)
        print(name, os.path.getsize(path) // 1024, 'KB')
    if not args.wav:
        os.remove(wav)
    print(f'loud {loudness(x, END):.1f}  peak {np.abs(x).max():.2f}')


if __name__ == '__main__':
    main()
