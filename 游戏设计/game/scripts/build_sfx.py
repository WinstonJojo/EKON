"""Builds every sound effect of the table into public/assets/audio/fx.

    python3 scripts/build_sfx.py [--out DIR] [--only name,name]

A cue is a recorded contact (sound_kit.STRIKES) with synthesised weight, metal and debris around it. It is dry and mono and
starts with its contact, so that it can be fired on the very frame of what is seen; the game adds the room (fx/room.flac) to
all of them. Cues that are heard often come in several takes. Loudness is set per cue, which makes this file the mix: a card
being touched is 20 dB below the switch that ends the turn.
"""

import argparse
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from sound_kit import (  # noqa: E402
    AUDIO, SR, bend, click, clock, cut, db, desk, dice, drive, edges, eq, fall, finish, grains, in_room, loudness, mix, noise,
    plate, rattle, rod, room_impulse, samples, speed, squash, stretch, strike, sweep, thump, voice, write_flac,
)

CUES = {}

# Where the energy of a sound sits, in dB: below 120 Hz, to 400, to 1500, to 5000, above. Taken from recordings of such things.
CARD = (-13, -8, -6, -5, -8)
PAPER = (-34, -17, -8, -4, -6)
HEAVY = (-6, -5, -6, -7, -11)
WOOD = (-7, -4, -6, -7, -13)
IRON = (-7, -6, -5, -6, -11)
CATCH = (-13, -8, -5, -5, -10)
SMALL = (-20, -12, -6, -4, -8)


def cue(loud, takes=1, balance=None, peak=-1.0):
    def keep(make):
        CUES[make.__name__] = (make, loud, takes, balance, peak)
        return make
    return keep


# --- recurring materials ---------------------------------------------------------------------------------------------

def card(i, rate=1.0):
    return strike(('card1', 'card2', 'card3', 'card5')[i % 4], rate)


def key(i, rate=1.0):
    return strike(('key1', 'key2', 'key3', 'key4', 'key6')[i % 5], rate)


def paper(seed, sec, shape=((0, 0), (0.3, 1), (1, 0))):
    """Card on card, card on wood: a recorded brush over paper, spread out and shaped"""
    start = (0.29, 0.76, 1.02, 1.24)[seed % 4]
    x = stretch(cut('sfx_pen_write.wav', start, start + 0.22, 0.01, 0.03), max(1.0, sec / 0.2), 1024, seed)
    x = eq(np.resize(x, samples(sec)), ('high', 700, 0.6), ('highshelf', 3500, 0.7, 5)) * bend(sec, *((t * sec, v) for t, v in shape))
    return edges(x / (np.abs(x).max() + 1e-9), 0.002, 0.01)


def scrape(seed, sec, rate=1.0, shape=((0, 0.2), (0.4, 1), (1, 0.1))):
    """Iron sliding on iron, recorded"""
    x = speed(cut('theme_vault_lock.wav', 0.775, 1.36, 0.01, 0.04), rate)
    if len(x) < samples(sec) * 1.05:
        x = stretch(x, sec * 1.1 * SR / len(x), 1024, seed)
    at = int(dice(seed).uniform(0, len(x) - samples(sec)))
    x = x[at:at + samples(sec)] * bend(sec, *((t * sec, v) for t, v in shape))
    return x / (np.abs(x).max() + 1e-9)


def creak(seed, sec, rate, pitch, shape):
    """A dry pivot under load: stick and slip, each slip sets the metal ringing"""
    body = mix(0.05, (0, plate(seed + 1, pitch * 0.42, 0.05, 0.035, 0.75), 1.0), (0, rod(seed, pitch, 0.05, 0.025, 0.75, contact=0.0004), 0.5))
    return eq(grains(seed, sec, rate, body, 0.45, shape), ('high', 160))


def small_things(seed, sec=0.35):
    """Coins, keys and lamp glass on the table jump when something heavy comes down"""
    one = lambda s: mix(0.09, (0, key(s, dice(s).uniform(1.5, 2.3)), 0.7), (0, rod(s, dice(s).uniform(1700, 3900), 0.08, 0.045, 0.6), 0.4))
    return rattle(seed, 0.019, 0.88, 12, one, sec)


def debris(seed, sec, count, low=0.8, high=2.2):
    """Bits of iron, board and glass coming down on the table"""
    r, names, parts = dice(seed), ('latch', 'bolt', 'key3', 'key4', 'catch', 'key2', 'board'), []
    for _ in range(count):
        at = sec * r.uniform(0, 1) ** 1.5 * 0.85
        parts.append((at, strike(names[r.integers(len(names))], r.uniform(low, high)), r.uniform(0.3, 1.0) * (1 - 0.7 * at / sec)))
    return mix(sec, *parts)


# --- cards and paper -------------------------------------------------------------------------------------------------

@cue(-31.5, 5, (-40, -19, -9, -4, -5))
def card_touch(i):
    return mix(0.135, (0, paper(i, 0.13, ((0, 0.35), (0.16, 1), (0.5, 0.4), (1, 0))), 0.6), (0.002, eq(card(i, 1.45), ('high', 900)), 0.5))


@cue(-26, 3, PAPER)
def card_lift(i):
    return mix(0.2, (0, eq(card(i, 1.3), ('high', 400)), 0.6), (0.01, paper(i + 1, 0.17, ((0, 0.2), (0.35, 1), (1, 0)))))


@cue(-19, 4, CARD)
def card_place(i):
    return mix(0.26, (0, card(i, (1.0, 1.06, 0.95, 1.0)[i])), (0.001, strike('board', 1.05 + 0.06 * i), 0.55), (0.0015, desk(20 + i, 0.24, 0.6), 0.4),
               (0, thump(0.16, 116, 66, 0.02, 0.09), 0.3), (0.018, paper(i, 0.08, ((0, 1), (1, 0))), 0.16))


@cue(-14, 3, HEAVY)
def card_slam(i):
    return squash(mix(0.5, (0, card(i, 0.88)), (0, strike('wood', (1.0, 1.08, 0.94)[i]), 0.8), (0, strike('board', 0.9), 0.7), (0.001, desk(30 + i, 0.4, 0.5, 0.18), 0.5),
                      (0, thump(0.42, 138, 50, 0.028, 0.27), 0.7), (0.014, small_things(50 + i), 0.16)), 0.45, 3)


@cue(-24, 2, (-22, -10, -6, -5, -7))
def card_riffle(i):
    return speed(cut('sfx_cardFan1.wav', 0.145, 0.615, 0.004, 0.03), (1.0, 1.12)[i])


@cue(-18, 2, (-22, -11, -6, -4, -6))
def paper_tear(i):
    fibres = grains(60 + i, 0.27, np.array([420, 900, 1500, 700]), click(61 + i, 0.004, 900, 11000), 0.8, np.array([0.7, 1, 0.9, 0.2]))
    body = speed(cut('theme_policy_decree.wav', 0.955, 1.32, 0.004, 0.06), 1.5 + 0.2 * i)
    return mix(0.32, (0, eq(fibres, ('high', 800)), 1.1), (0, body, 0.6), (0, card(i), 0.7))


@cue(-25, 1, PAPER)
def paper_lift(_):
    return mix(0.42, (0, paper(2, 0.38, ((0, 0.1), (0.2, 0.9), (0.45, 0.35), (0.7, 0.8), (1, 0)))),
               (0.05, speed(cut('sfx_cardFan1.wav', 0.15, 0.36, 0.01, 0.06), 0.7), 0.6))


@cue(-21, 1, CARD)
def paper_land(_):
    return mix(0.45, (0, card(1, 0.72)), (0, strike('board', 0.8), 0.6), (0, desk(71, 0.3, 0.4), 0.3),
               (0.03, paper(3, 0.3, ((0, 0.8), (0.3, 0.45), (1, 0))), 0.4), (0.085, card(2, 0.95), 0.3))


@cue(-20, 1, (-26, -12, -6, -4, -7))
def paper_crush(_):
    crackle = grains(75, 0.5, np.array([160, 90, 45]), eq(click(76, 0.012, 500, 8000), ('peak', 1900, 1.5, 7)), 0.9, np.array([1, 0.7, 0.3]))
    return mix(0.52, (0, crackle, 1.2), (0, paper(1, 0.42, ((0, 1), (0.4, 0.5), (1, 0))), 0.5), (0.01, card(3, 0.8), 0.4), (0.12, card(1, 1.1), 0.3))


@cue(-13.5, 2, WOOD)
def stamp(i):
    return squash(mix(0.5, (0, strike('wood', (1.0, 0.94)[i])), (0.002, strike('book', 1.05), 0.5), (0, thump(0.4, 126, 47, 0.03, 0.24), 0.7), (0.003, strike('catch', 1.5), 0.3),
                      (0.014, small_things(84 + i), 0.12), (0.19, key(i, 1.2), 0.1)), 0.5, 3)


# --- the settle switch -----------------------------------------------------------------------------------------------

@cue(-23, 2, CATCH)
def lever_loose(i):
    return mix(0.36, (0, strike('bolt', 0.72 + 0.06 * i)), (0, strike('latch', 0.66), 0.7), (0, thump(0.1, 130, 74, 0.02, 0.07), 0.4),
               (0.03, creak(102 + i, 0.28, np.array([55, 95, 130]), 830, np.array([0.8, 1, 0.3])), 0.3), (0.03, scrape(i, 0.3, 0.8), 0.35))


@cue(-25, 2, (-16, -8, -5, -5, -10))
def lever_strain(i):
    return mix(0.36, (0, scrape(3 + i, 0.35, 0.62 + 0.08 * i), 0.8), (0, creak(110 + i, 0.33, np.array([34, 60, 42]), 540 + 60 * i, np.array([0.4, 1, 0.5])), 0.6))


@cue(-26, 1, CATCH)
def lever_back(_):
    return mix(0.22, (0, strike('catch', 1.1)), (0.045, strike('latch', 0.8), 0.45))


def mains(sec, shape, pitch=50.0, edge=9, seed=9):
    """A big load on an old circuit: hum with many harmonics and the arc that crackles at twice its rate"""
    t = clock(sec)
    hum = sum(np.sin(2 * np.pi * pitch * k * t + k * 1.7) / k ** 0.8 * (1.0 if k % 2 == 0 else 0.55) for k in range(1, edge * 2))
    arc = noise(seed, sec) * np.maximum(0, np.sin(2 * np.pi * pitch * 2 * t)) ** 6
    return (eq(hum / np.abs(hum).max(), ('low', 1500, 0.6), ('peak', 300, 1, 4)) + eq(arc, ('high', 900), ('low', 9000)) * 0.9) * bend(sec, *shape)


@cue(-9.5, 1, IRON, -0.5)
def lever_slam(_):
    sparks = eq(grains(120, 0.32, np.array([420, 200, 60]), click(121, 0.003, 2500, 14000), 0.9, np.array([1, 0.5, 0.1])), ('high', 2200))
    hit = mix(1.3, (0, strike('iron', 0.9), 1.0), (0, strike('shut', 0.95), 0.8), (0, strike('latch', 0.75), 0.6), (0.004, strike('press', 0.9), 0.3),
              (0, plate(122, 172, 0.9, 0.5, 0.62, 2600, 0.0005), 0.3), (0, thump(0.9, 156, 41, 0.036, 0.55, 2.2), 1.1), (0.004, sparks, 0.4), (0.016, small_things(126, 0.5), 0.18),
              (0.012, mains(1.1, ((0, 0), (0.01, 1), (0.10, 0.8), (0.32, 0.25), (1.05, 0), (1.1, 0))), 0.30), (0.085, strike('catch', 0.8), 0.4))
    return squash(drive(hit, 0.9), 0.4, 4, 0.006, 0.14)


@cue(-19, 1, CATCH)
def lever_up(_):
    teeth = [(0.036 * k + 0.002 * k * k, key(k, 0.8 + 0.03 * k), 0.34 + 0.05 * k) for k in range(6)]
    return mix(0.6, (0, scrape(8, 0.25, 0.9), 0.2), *teeth, (0.262, strike('shut', 1.1), 0.9), (0.262, strike('bolt', 0.8), 0.6), (0.262, thump(0.15, 126, 70, 0.02, 0.1), 0.5))


# --- switches, relays, clockwork -------------------------------------------------------------------------------------

@cue(-26.5, 4, (-19, -11, -6, -4, -9))
def switch(i):
    return mix(0.14, (0, key(i, 1.05), 0.55), (0.024, key(i + 1, 1.2)), (0.024, desk(150 + i, 0.05, 0.6, 0.03), 0.18))


@cue(-37, 3, SMALL)
def switch_touch(i):
    x = eq(key(i, 1.6), ('low', 7000))
    return x * fall(len(x), 0.04)


@cue(-26, 3, SMALL)
def relay(i):
    return mix(0.1, (0, key(i, 1.45), 0.9), (0, strike('latch', 1.5 + 0.1 * i), 0.6), (0, plate(167 + i, 340, 0.08, 0.045, 0.6), 0.25))


@cue(-23.5, 5, (-15, -9, -5, -5, -9))
def flap(i):
    return mix(0.13, (0, card(i, 1.25)), (0, key(i, 1.15), 0.8), (0, plate(172 + i, 430 + 24 * i, 0.1, 0.04, 0.7, 5000), 0.35), (0.013, key(i + 2, 1.4), 0.35),
               (0, thump(0.06, 200, 130, 0.01, 0.03), 0.3))


@cue(-16.5, 2, (-9, -6, -5, -6, -11))
def flap_lock(i):
    return mix(0.42, (0, strike('shut', 1.05 + 0.08 * i)), (0, strike('latch', 0.85), 0.6), (0, plate(187 + i, 196, 0.35, 0.16, 0.6), 0.35), (0, thump(0.3, 124, 56, 0.024, 0.15), 0.6),
               (0.026, key(i, 0.8), 0.4))


@cue(-19, 1, (-12, -7, -5, -6, -9))
def tube_on(_):
    return mix(0.95, (0, relay(1)), (0, strike('catch', 0.95), 0.7), (0, thump(0.2, 110, 62, 0.02, 0.12), 0.4),
               (0.012, mains(0.9, ((0, 0), (0.05, 1), (0.2, 0.5), (0.9, 0)), 60, 12, 193), 0.42), (0.01, rod(192, 3150, 0.5, 0.36, 0.35, 9000), 0.03))


@cue(-26, 5, (-17, -9, -5, -5, -9))
def ratchet(i):
    return mix(0.1, (0, key(i, 0.92 + 0.03 * i)), (0, strike('latch', 1.15), 0.35), (0, plate(202 + i, 390, 0.08, 0.04, 0.7), 0.25))


@cue(-19.5, 2, (-10, -7, -5, -6, -11))
def gauge_stop(i):
    return mix(0.32, (0, strike('catch', 0.95 + 0.1 * i)), (0, strike('bolt', 0.85), 0.7), (0, thump(0.16, 140, 78, 0.018, 0.08), 0.5), (0.03, key(i, 0.8), 0.25))


@cue(-15.5, 2, (-6, -5, -6, -8, -13))
def gauge_drop(i):
    t = clock(0.5)
    spring = np.sin(2 * np.pi * (212 - 34 * i) * t + 5.5 * np.exp(-t * 7) * np.sin(2 * np.pi * 27 * t)) * fall(len(t), 0.33)
    return squash(mix(0.62, (0, strike('door', 0.9 - 0.06 * i)), (0, strike('wood', 0.85), 0.6), (0, spring, 0.10), (0, thump(0.5, 112, 43, 0.05, 0.32, 2), 0.9),
                      (0.07, strike('catch', 0.75), 0.45), (0.02, small_things(219 + i), 0.10)), 0.5, 3)


@cue(-21.5, 2, (-12, -7, -5, -5, -10))
def locked(i):
    """Something held by a padlock: it moves a little, twice, and that is all"""
    one = lambda k, level: mix(0.13, (0, strike('bolt', 0.8 + 0.06 * k)), (0, strike('catch', 1.05 + 0.08 * k), 0.7), (0, thump(0.08, 140, 90, 0.012, 0.05), 0.4)) * level
    return mix(0.26, (0, one(i, 1)), (0.072, one(i + 1, 0.75)), (0.135, strike('latch', 1.4), 0.2))


# --- the dealing machine ---------------------------------------------------------------------------------------------

MOTOR_LOOP = (0.6, 2.1)


@cue(-30, 1, (-15, -7, -5, -7, -13))
def dealer_motor(_):
    """Runs up for 0.6 s, then repeats every 1.5 s"""
    sec, (start, end) = 2.2, MOTOR_LOOP
    t, period = clock(sec), end - start
    speed_curve = np.where(t < start, np.clip(t / start, 0, 1) ** 0.55, 1.0)
    turn = np.cumsum(speed_curve) / SR
    turn -= turn[samples(start)] - start
    whole = lambda f: round(f * period) / period
    x = sum(a * np.sin(2 * np.pi * whole(f) * turn + p) for f, a, p in (
        (49, 0.5, 0), (98, 1, 1), (147, 0.5, 2), (196, 0.55, 0.4), (294, 0.35, 2.2), (392, 0.2, 1.1), (588, 0.16, 0.3), (735, 0.12, 2)))
    gears = (1 + 0.8 * np.sin(2 * np.pi * whole(24.5) * turn)) * np.sin(2 * np.pi * whole(1176) * turn + 1.4 * np.sin(2 * np.pi * whole(98) * turn))

    def around(x):
        """Repeats with the loop and crosses over at the seam"""
        blend = np.linspace(0, 1, samples(0.1))
        one = x[:samples(period)].copy()
        one[:len(blend)] = one[:len(blend)] * np.sqrt(blend) + x[samples(period):samples(period) + len(blend)] * np.sqrt(1 - blend)
        return np.resize(np.roll(one, samples(start) % samples(period)), len(t))

    hiss = eq(around(noise(230, period + 0.11, -2)), ('band', 2300, 0.8)) * (0.7 + 0.3 * np.sin(2 * np.pi * whole(49) * turn))
    machine = around(stretch(cut('theme_printing_press.wav', 0.05, 1.0, 0.01, 0.05), (period + 0.2) / 0.95, 2048, 4))
    y = x * 0.5 + gears * 0.09 + hiss * 0.5 + machine / np.abs(machine).max() * 0.9
    return y * np.minimum(1, t / 0.09 + 0.08) * (0.35 + 0.65 * speed_curve)


@cue(-17, 3, (-10, -7, -6, -5, -7))
def dealer_shot(i):
    zip_ = sweep(noise(240 + i, 0.10), np.linspace(500, 1500, 9), np.linspace(2500, 9000, 9)) * bend(0.10, (0, 0.2), (0.03, 1), (0.10, 0))
    return mix(0.24, (0, strike('catch', 1.25 + 0.06 * i)), (0, key(i, 0.9), 0.8), (0, thump(0.12, 180, 80, 0.016, 0.07), 0.5), (0.004, zip_, 0.7),
               (0.030, card(i, 1.12), 1.0), (0.045, paper(i, 0.12, ((0, 1), (1, 0))), 0.25))


@cue(-28, 4, SMALL)
def dealer_tick(i):
    return mix(0.09, (0, key(i + 1, 1.0)), (0, strike('latch', 1.2 + 0.05 * i), 0.3), (0, plate(251 + i, 330, 0.07, 0.035, 0.7), 0.2))


@cue(-18, 3, (-12, -7, -6, -5, -8))
def card_turned(i):
    """He has turned a card over and lets it drop: it lands flat, the air goes out from under it, and it settles"""
    return mix(0.34, (0, card(i, 0.90 + 0.04 * i)), (0.001, strike('board', 0.92 + 0.05 * i), 0.6), (0.0015, desk(262 + i, 0.3, 0.5), 0.4),
               (0, thump(0.2, 112, 60, 0.02, 0.12), 0.35), (0.010, paper(i + 2, 0.11, ((0, 0.6), (0.3, 1), (1, 0))), 0.22), (0.058, card(i + 1, 1.18), 0.16))


@cue(-36, 4, (-14, -7, -5, -6, -11))
def finger_tap(i):
    """A gloved fingertip on the table: a dull knock with a little leather in front"""
    leather = eq(noise(268 + i, 0.02), ('high', 500), ('peak', 1500, 1.2, 5), ('low', 5000)) * fall(samples(0.02), 0.012)
    return mix(0.16, (0, leather, 0.7), (0, strike('wood', 1.45 + 0.13 * i), 0.8), (0, thump(0.12, 260, 150, 0.01, 0.05), 0.6), (0.001, desk(274 + i, 0.14, 0.3, 0.07), 0.6))


# --- hits ------------------------------------------------------------------------------------------------------------

@cue(-13, 3, HEAVY)
def hit(i):
    crack = eq(noise(270 + i, 0.05), ('high', 700), ('peak', 2300, 1, 5)) * fall(samples(0.05), 0.03)
    return squash(drive(mix(0.45, (0, crack, 1.0), (0, strike(('shut', 'door', 'wood')[i], 1.12)), (0, strike('press2', 1.2), 0.45), (0, thump(0.34, 216, 56, 0.022, 0.18, 2.2), 0.9),
                            (0.018, small_things(278 + i, 0.25), 0.14)), 1.1), 0.4, 3)


@cue(-11.5, 3, (-6, -6, -6, -6, -9))
def kill(i):
    crunch = grains(280 + i, 0.2, np.array([700, 300, 80]), eq(click(281 + i, 0.009, 400, 7000), ('peak', 1500, 1.4, 6)), 0.9, np.array([1, 0.6, 0.2]))
    return squash(drive(mix(0.95, (0, hit(i)), (0, strike(('iron', 'iron2', 'iron')[i], (1.1, 1.3, 0.95)[i]), 0.7), (0.004, crunch, 0.8), (0.02, paper_tear(i % 2), 0.6),
                            (0.07, debris(284 + i, 0.75, 14), 0.4), (0, thump(0.6, 126, 40, 0.04, 0.36, 2.2), 0.7)), 1.1), 0.4, 3)


@cue(-14, 2, (-9, -6, -5, -6, -10))
def shield(i):
    return mix(0.8, (0, strike(('iron', 'iron2')[i], 1.2)), (0, plate(290 + i, 186 + 14 * i, 0.7, 0.4, 0.8, 3600), 0.45), (0, strike('latch', 0.9), 0.5),
               (0, thump(0.25, 156, 68, 0.02, 0.13), 0.5))


@cue(-15, 1, (-14, -9, -5, -4, -8))
def chain(_):
    r = dice(300)
    links = [(0.018 + 0.028 * k + r.uniform(0, 0.014), strike(('latch', 'bolt', 'key3', 'key4')[k % 4], r.uniform(1.1, 2.0)), r.uniform(0.35, 0.9) * 0.96 ** k) for k in range(20)]
    return mix(0.85, (0, strike('iron', 1.6), 1.0), (0, strike('catch', 1.3), 0.9), (0, rod(320, 720, 0.4, 0.2, 0.85), 0.25), *links, (0.56, strike('board', 0.9), 0.4))


@cue(-18, 3, (-10, -6, -4, -7, -14))
def gold(i):
    """Bars are heavy and dull, they hardly ring"""
    clunk = lambda k, rate: mix(0.2, (0, strike(('shut', 'catch', 'door')[k % 3], rate)), (0, rod(330 + k, 700 * rate, 0.2, 0.10, 0.45, 3000, 0.0005), 0.35), (0, thump(0.14, 156, 94, 0.016, 0.07), 0.5))
    return mix(0.36, (0, clunk(i, 1.35)), (0.060 + 0.01 * i, clunk(i + 1, 1.55), 0.5))


@cue(-12, 1, (-3, -6, -9, -13, -19), -0.5)
def boom(_):
    t = clock(2.0)
    air = eq(noise(350, 2.0), ('low', 170), ('low', 260)) * fall(len(t), 1.5)
    return drive(mix(2.0, (0, thump(1.9, 82, 33, 0.09, 1.5, 2.4)), (0, strike('iron', 0.5), 0.8), (0, strike('door', 0.6), 0.6), (0, air, 1.4)), 1.3)


@cue(-19, 1, (-12, -7, -6, -5, -8))
def burn(_):
    whoomp = sweep(noise(360, 0.85, -3), 50, np.geomspace(2600, 340, 12)) * bend(0.85, (0, 0), (0.05, 1), (0.25, 0.55), (0.85, 0))
    crackle = grains(361, 0.85, np.array([30, 70, 46, 18]), eq(click(362, 0.005, 1200, 12000), ('peak', 3200, 2, 8)), 1.0, np.array([0.7, 1, 0.8, 0.4]))
    return mix(0.9, (0, whoomp, 2.6), (0.02, crackle, 0.9), (0, paper_crush(0), 0.4), (0, card(1, 0.8), 0.4))


@cue(-22, 1, (-30, -13, -6, -4, -7))
def blow_away(_):
    gust = sweep(noise(365, 0.6, -2), np.geomspace(300, 900, 8), np.geomspace(1500, 6500, 8)) * bend(0.6, (0, 0), (0.12, 1), (0.6, 0))
    return mix(0.62, (0, gust, 1.4), (0.02, paper(1, 0.45, ((0, 0), (0.25, 1), (0.55, 0.4), (1, 0))), 0.6), (0, card(2, 1.1), 0.4))


# --- the opponent ----------------------------------------------------------------------------------------------------

def groan(seed, sec, root, shape):
    """Something very large and made of iron gives way: partials that beat against each other and sink"""
    t, r = clock(sec), dice(seed)
    y = np.zeros(len(t))
    for ratio, level in ((1, 1), (1.413, 0.8), (1.92, 0.6), (2.68, 0.5), (3.41, 0.35), (4.55, 0.22), (6.1, 0.12)):
        for off in (-1, 1):
            f = root * ratio * (1 + off * r.uniform(0.002, 0.007)) * (1 - 0.035 * (t / sec) ** 1.5 + 0.004 * np.sin(2 * np.pi * r.uniform(2, 5) * t))
            y += level * np.sin(2 * np.pi * np.cumsum(f) / SR + r.uniform(0, 6)) * (1 + 0.35 * np.sin(2 * np.pi * r.uniform(5, 13) * t))
    return drive(y / 5, 1.8) * bend(sec, *shape)


@cue(-20, 1, (-6, -4, -7, -11, -18))
def threat(_):
    return mix(1.2, (0, strike('door', 0.55), 0.7), (0, groan(400, 1.1, 73, ((0, 0), (0.09, 1), (0.4, 0.55), (1.1, 0))), 0.6), (0.02, scrape(12, 0.9, 0.5, ((0, 0), (0.2, 1), (1, 0))), 0.3),
               (0, thump(0.7, 88, 42, 0.05, 0.5), 0.6))


@cue(-17, 1, (-6, -4, -6, -8, -13))
def threat_guard(_):
    return mix(1.3, (0, shield(1)), (0, groan(405, 1.25, 58, ((0, 0), (0.08, 1), (0.5, 0.6), (1.25, 0))), 0.6), (0, thump(0.8, 84, 38, 0.05, 0.6), 0.6))


@cue(-18.5, 1, (-6, -4, -6, -9, -15))
def pressure(_):
    """The pressure clock goes up: a boiler plate buckles under it"""
    return squash(mix(0.95, (0, strike('iron', 0.62), 0.9), (0, groan(410, 0.9, 92, ((0, 0), (0.05, 1), (0.3, 0.5), (0.9, 0))), 0.55), (0.03, scrape(14, 0.45, 0.55, ((0, 0), (0.15, 1), (1, 0))), 0.35),
                      (0, thump(0.5, 96, 44, 0.05, 0.4, 2), 0.8)), 0.45, 3)


@cue(-8.5, 1, (-6, -6, -6, -7, -10), -0.4)
def shatter(_):
    r = dice(420)
    strain = mix(0.5, (0, creak(421, 0.46, np.array([30, 60, 130, 220]), 470, np.array([0.3, 0.6, 0.9, 1])), 0.6), (0, scrape(16, 0.47, 0.7, ((0, 0.1), (0.8, 1), (1, 1))), 0.7))
    glass = [(0.48 + abs(r.normal(0, 0.15)), rod(430 + k, r.uniform(1900, 6200), 0.3, r.uniform(0.05, 0.2), 0.7), r.uniform(0.06, 0.24)) for k in range(40)]
    iron = [(0.50 + 0.062 * k * r.uniform(0.8, 1.35), strike(('iron', 'iron2', 'door', 'shut', 'press')[k % 5], r.uniform(0.7, 1.5)), 0.75 * 0.88 ** k) for k in range(15)]
    dust = sweep(noise(500, 1.9, -3), 60, np.geomspace(6500, 380, 12)) * bend(1.9, (0, 0), (0.03, 1), (0.5, 0.4), (1.9, 0))
    return squash(drive(mix(3.0, (0, strike('iron', 1.3), 0.8), (0, strike('latch', 0.9), 0.6), (0.02, strain, 0.6), (0.48, thump(1.7, 136, 33, 0.06, 1.3, 2.4), 1.2), (0.48, strike('iron', 0.75)),
                            (0.48, dust, 1.0), *glass, *iron, (0.6, debris(490, 1.7, 40, 0.7, 1.8), 0.6)), 1.0), 0.4, 4, 0.006, 0.2)


# --- how it ends -----------------------------------------------------------------------------------------------------

def generator(sec, start, end, shape):
    """Turbine running up or down"""
    t = clock(sec)
    phase = 2 * np.pi * np.cumsum(start * (end / start) ** ((t / sec) ** 0.75)) / SR
    x = sum(np.sin(phase * k + k) / k ** 1.1 for k in (1, 2, 3, 4, 5, 6, 8)) + 0.12 * np.sin(phase * 14.98)
    return drive(x / 3, 1.6) * bend(sec, *shape)


@cue(-13, 1, (-6, -4, -6, -8, -13))
def victory(_):
    """Three banks of lights come on, one after the other, and the house is under power again"""
    lights = lambda k: mix(0.9, (0, strike(('shut', 'door', 'iron')[k], 0.9)), (0, thump(0.5, 108, 45, 0.04, 0.3, 2), 0.8), (0, relay(k), 0.8),
                           (0.004, mains(0.8, ((0, 0), (0.02, 1), (0.3, 0.4), (0.8, 0)), 50, 9, 510 + k), 0.4))
    t = clock(2.6)
    chord = sum(np.sin(2 * np.pi * f * d * t + f) * g for f, g in ((73.4, 1), (110, 0.85), (146.8, 0.75), (220, 0.55), (293.7, 0.42), (370, 0.3)) for d in (0.9975, 1.0025))
    chord = eq(drive(chord / 4.5, 2.2), ('low', 1500)) * bend(2.6, (0, 0), (0.5, 1), (1.4, 0.75), (2.6, 0))
    return squash(mix(3.7, (0, generator(2.6, 38, 110, ((0, 0.1), (1.2, 0.8), (2.6, 0))), 0.3), (0, lights(0), 0.9), (0.42, lights(1)), (0.84, lights(2), 1.2), (0.86, chord, 0.55)), 0.4, 3)


@cue(-11.5, 1, (-5, -4, -6, -9, -15), -0.5)
def defeat(_):
    """The main breaker falls, everything runs down"""
    return squash(mix(4.0, (0, lever_slam(0)), (0.05, boom(0), 0.7), (0.1, generator(3.0, 104, 24, ((0, 0.9), (1.2, 0.7), (3.0, 0))), 0.45),
                      (0.35, groan(520, 2.8, 41, ((0, 0), (0.4, 1), (1.6, 0.6), (2.8, 0))), 0.45), (1.25, strike('door', 0.5), 0.9), (1.25, thump(1.2, 66, 32, 0.07, 1.0), 0.7),
                      (2.3, strike('door', 0.42), 0.6), (2.3, thump(1.2, 58, 30, 0.07, 1.0), 0.5)), 0.4, 3)


def steam(seed, sec):
    return sweep(noise(seed, sec), np.geomspace(700, 1500, 6), np.geomspace(10000, 4200, 6)) * bend(sec, (0, 0), (0.02, 1), (sec * 0.35, 0.5), (sec, 0))


@cue(-17, 1, IRON)
def rebuilt(_):
    """A long project is finished: bolts home, pressure on"""
    return mix(1.3, (0, stamp(0), 0.7), (0.13, flap_lock(0), 0.7), (0.24, flap_lock(1), 0.9), (0.24, generator(1.0, 60, 120, ((0, 0), (0.25, 1), (1.0, 0))), 0.2), (0.26, steam(530, 0.7), 0.4))


# --- the three gauges, up close --------------------------------------------------------------------------------------

@cue(-21, 1, (-18, -10, -6, -4, -7))
def candle(_):
    scratch = grains(540, 0.16, np.array([900, 2200, 2600]), click(541, 0.003, 1500, 12000), 0.7, np.array([0.5, 1, 0.8]))
    flare = sweep(noise(542, 0.7, -1), np.geomspace(500, 160, 8), np.geomspace(9000, 900, 8)) * bend(0.7, (0, 0), (0.04, 1), (0.2, 0.4), (0.7, 0))
    return mix(0.95, (0, key(3, 1.3), 0.3), (0, scratch, 0.9), (0.15, flare, 1.3), (0.3, grains(543, 0.5, 22, click(544, 0.004, 1500, 9000), 1.0), 0.4))


@cue(-18, 1, (-10, -6, -5, -6, -11))
def bars(_):
    cage = rattle(550, 0.03, 0.88, 10, lambda s: strike(('latch', 'bolt', 'key4')[s % 3], dice(s).uniform(0.9, 1.4)), 0.4)
    return mix(0.85, (0, cage, 0.4), (0.05, gold(0), 0.8), (0.25, gold(1), 1.0), (0.25, desk(551, 0.3, 0.4), 0.25))


@cue(-19, 1, (-10, -7, -5, -5, -9))
def works(_):
    turns = [(0.085 * k, ratchet(k % 5), 0.8) for k in range(5)]
    return mix(1.15, *turns, (0, speed(cut('theme_printing_press.wav', 1.0, 2.1, 0.01, 0.3), 1.5), 0.6), (0.42, steam(560, 0.65), 0.6), (0.42, strike('catch', 0.8), 0.6))


@cue(-29, 3, (-18, -9, -5, -5, -11))
def gauge_tap(i):
    """A finger on wax, on a bar, on brick"""
    return mix(0.12, (0, key(i, (1.7, 1.3, 1.0)[i]), 0.8), (0, rod(571 + i, (1250, 760, 520)[i], 0.1, 0.04, 0.5), 0.25), (0, desk(572 + i, 0.06, 0.4, 0.04), 0.3))


# --- typewriter ------------------------------------------------------------------------------------------------------

@cue(-25.5, 6, (-14, -9, -6, -4, -8))
def type_key(i):
    return mix(0.12, (0, key(i, 0.84 + 0.03 * (i % 3))), (0, card(i, 1.5), 0.35), (0.001, desk(586 + i, 0.09, 0.7, 0.05), 0.3), (0.034, key(i + 2, 1.5), 0.25))


@cue(-24, 1, CATCH)
def type_return(_):
    teeth = [(0.013 * k, ratchet(k % 5), 0.4) for k in range(12)]
    return mix(1.1, (0, rod(600, 2640, 1.0, 0.6, 0.35, 9000), 0.12), *[(0.14 + at, x, g) for at, x, g in teeth], (0.31, flap_lock(0), 0.6))


# --- what a card is about, in one stroke -----------------------------------------------------------------------------

def brief(name, start, sec, low=70, lift=3):
    return eq(cut(name, start, start + sec, 0.002, sec * 0.45), ('high', low), ('highshelf', 2600, 0.7, lift))


@cue(-23)
def about_decree(_):
    return brief('theme_policy_decree.wav', 0.028, 1.32)


@cue(-20)
def about_vault(_):
    return brief('theme_vault_lock.wav', 0.60, 1.75, 45)


@cue(-22)
def about_press(_):
    return brief('theme_printing_press.wav', 0.98, 1.5, 60)


@cue(-20)
def about_freeze(_):
    return brief('theme_atm_freeze.wav', 1.31, 1.3, 45)


@cue(-24)
def about_bell(_):
    return brief('theme_bell_default.wav', 0.02, 1.7, 90)


@cue(-22)
def about_crowd(_):
    return brief('theme_crowd_protest.wav', 0.16, 1.7, 60)


@cue(-23)
def about_wind(_):
    return brief('theme_mist_whisper.wav', 0.08, 1.8, 50)


@cue(-24)
def about_radio(_):
    static = eq(noise(610, 1.7), ('band', 2100, 0.7)) * bend(1.7, (0, 0.8), (0.2, 0.25), (1.4, 0.25), (1.7, 0)) * 0.10
    talk = eq(brief('theme_radio_speech.wav', 0.34, 1.6, 300, 0), ('high', 380), ('low', 3000))
    return drive(mix(1.7, (0, static), (0.02, talk, 0.8), (0, relay(1), 0.3)), 1.6)


# --- elsewhere in the building ---------------------------------------------------------------------------------------

@cue(-33, 4)
def far(i):
    """Heard through a wall now and then: a door, a pipe, something being dragged, a machine starting"""
    near = (lambda: mix(1.2, (0, strike('iron', 0.55)), (0.16, strike('door', 0.6), 0.5)),
            lambda: mix(1.6, *[(0.21 * k * (1 + 0.1 * (k % 2)), strike('bolt', 0.55), 0.8 ** k) for k in range(6)]),
            lambda: scrape(620, 1.3, 0.42, ((0, 0), (0.3, 1), (0.6, 0.5), (0.8, 0.9), (1, 0))),
            lambda: mix(1.8, (0, strike('catch', 0.6)), (0.1, generator(1.7, 30, 74, ((0, 0), (0.4, 1), (1.0, 0.6), (1.7, 0))), 0.3)))[i]()
    x = in_room(in_room(eq(near, ('low', 900), ('low', 1500)), 0.9), 0.9)
    return eq(x.mean(1), ('high', 60), ('low', 1100))


# ---------------------------------------------------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--out', default=os.path.join(AUDIO, 'fx'))
    ap.add_argument('--only', default='')
    args = ap.parse_args()
    only = [n for n in args.only.split(',') if n]
    total = 0
    if not only or 'room' in only:
        write_flac(os.path.join(args.out, 'room.flac'), room_impulse() * 0.9 / np.abs(room_impulse()).max())
    for name, (make, loud, takes, balance, peak) in CUES.items():
        if only and name not in only:
            continue
        for i in range(takes):
            x = make(i)
            x = finish(voice(x, balance) if balance else x, loud, peak)
            quiet = np.nonzero(np.abs(x) > db(max(-66, loud - 38)))[0]
            x = edges(x[:quiet[-1] + samples(0.004)], 0.0003, 0.006)
            path = os.path.join(args.out, f'{name}_{i + 1}.flac' if takes > 1 else f'{name}.flac')
            write_flac(path, x)
            total += os.path.getsize(path)
            print(f'{os.path.basename(path):22} {len(x) / SR:5.2f} s  peak {20 * np.log10(np.abs(x).max()):6.1f}  loud {loudness(x):6.1f}')
    print(f'{total / 1024:.0f} KB')


if __name__ == '__main__':
    main()
