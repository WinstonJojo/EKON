"""Builds the score: loops at 126 BPM in D minor / D Phrygian, plus the air of the room.

    python3 scripts/build_music.py [--out DIR] [--only air,menu,pulse,drums,lead,room] [--wav] [--preview-dir DIR]

air    drones, distant cold steel and low city hum        subtle atmospheric bed
menu   dystopian command-center darksynth & cold arp      start menu & dossiers (Brigador-inspired)
pulse  rolling 16th-note EBM/darksynth bass & lock-in arp always driving the card table
drums  tight industrial techno kick, gated snare & hats   punches forward during play & settle
lead   cold Phrygian analog synth lead & low brass stabs  focused motif in play, full surge in crisis

Everything is synthesized here using DSP plus iron/metal strikes cut from the project's own recordings.
Each file is `PAD` seconds of the loop's end, the loop, and `PAD` seconds of its beginning so MP3 looping is seamless.
"""

import argparse
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from sound_kit import (  # noqa: E402
    AUDIO, FFMPEG, SR, _response, bend, click, clock, convolve, cut, db, dice, drive, edges, eq, fall, in_room, loudness, mix,
    noise, pan, room_impulse, samples, squash, stretch, strike, sweep, thump, voice, write_wav,
)

BPM = 126
STEP = SR * 60 // BPM // 4  # a sixteenth: 5250 samples exactly (at 44100 Hz)
BAR = STEP * 16
PAD = STEP * 4
D = 36.7081  # D1
SEMITONE = 2 ** (1 / 12)


def note_hz(semis_above_d1):
    return D * (SEMITONE ** semis_above_d1)


class Loop:
    """A stereo track of whole bars; what rings on past its end wraps seamlessly to its beginning."""

    def __init__(self, bars):
        self.bars = bars
        self.x = np.zeros((bars * BAR, 2))

    def put(self, step, sound, gain=1.0, where=0.0):
        sound = (pan(sound, where) if sound.ndim == 1 else sound) * gain
        at, n = int(round(step * STEP)) % len(self.x), len(self.x)
        while len(sound):
            k = min(len(sound), n - at)
            self.x[at:at + k] += sound[:k]
            sound, at = sound[k:], 0


def around(x, effect, lead=1.6):
    """Runs an effect with memory over a loop as if the loop had been playing before."""
    k = samples(lead)
    return effect(np.concatenate([x[-k:], x]))[k:k + len(x)]


def round_eq(x, *stages):
    f = np.fft.rfftfreq(len(x), 1 / SR)
    h = np.ones(len(f), complex)
    for stage in stages:
        h *= _response(stage[0], f, stage[1], stage[2] if len(stage) > 2 else 0.707, stage[3] if len(stage) > 3 else 0)
    return np.fft.irfft(np.fft.rfft(x, axis=0) * (h if x.ndim == 1 else h[:, None]), len(x), axis=0)


def hall(x, wet, t60=1.9, low=140, high=3200):
    """A concrete hall reverb that wraps seamlessly across loop boundaries."""
    impulse = room_impulse(31, t60, t60 * 1.3)
    return around(x, lambda y: y + eq(convolve(y, impulse)[:len(y)], ('high', low), ('low', high)) * wet, t60 * 1.3)


def ping_pong_delay(x, steps_l=3, steps_r=6, feedback=0.38, wet=0.32, low=220, high=4200):
    """Tempo-synced stereo ping-pong delay wrapped cleanly across the loop."""
    n = len(x)
    d_l = int(round(steps_l * STEP)) % n
    d_r = int(round(steps_r * STEP)) % n
    out = np.zeros_like(x)
    tap_l = np.roll(x[:, 0], d_l) * 0.75 + np.roll(x[:, 1], d_l) * 0.25
    tap_r = np.roll(x[:, 1], d_r) * 0.75 + np.roll(x[:, 0], d_r) * 0.25
    for k in range(1, 5):
        g = feedback ** (k - 1)
        out[:, 0] += np.roll(tap_l, (k - 1) * (d_l + d_r)) * g
        out[:, 1] += np.roll(tap_r, (k - 1) * (d_l + d_r)) * g
    out = round_eq(out, ('high', low), ('low', high))
    return x + out * wet


def ducked(bars, steps, depth=0.8, back=0.20):
    """Sidechain gain envelope that ducks cleanly for the kick on given 16th-note steps."""
    n = bars * BAR
    gain = np.ones(n)
    t = np.arange(samples(back * 1.8)) / SR
    dip = 1 - depth * np.where(t < 0.018, 1, np.exp(-((t - 0.018) / back) * 3.4))
    for s in steps:
        at = (np.arange(len(t)) + int(s * STEP)) % n
        gain[at] = np.minimum(gain[at], dip)
    return gain[:, None]


# --- synthesis voices (exported primitives preserved for build_film_sound.py) -----------------------------------------

def reed(freqs, sec, bright, dark, closing, resonance=1.3, amount=2.0, seed=0, top=7000):
    """Detuned saw voices through a closing resonant low-pass filter, then soft-saturated."""
    t, r = clock(sec), dice(seed)
    edge = dark + (bright - dark) * np.exp(-t / closing)
    y = np.zeros(len(t))
    for f in np.atleast_1d(freqs):
        for k in range(1, int(min(70, top / f)) + 1):
            x = k * f / edge
            y += np.sin(2 * np.pi * k * f * t + r.uniform(0, 1.2)) / k / np.sqrt((1 - x * x) ** 2 + (x / resonance) ** 2)
    return drive(y / (1.4 * len(np.atleast_1d(freqs)) ** 0.7), amount)


def analog_pluck(freqs, sec, bright, dark, decay_s=0.055, resonance=1.8, amount=1.6, seed=0):
    """Crisp Moog/Sequential-style percussive analog synth pluck."""
    t = clock(sec)
    env = bend(sec, (0, 0), (0.0025, 1.0), (min(sec * 0.45, decay_s * 1.4), 0.35), (sec, 0.0))
    tone = reed(freqs, sec, bright, dark, decay_s, resonance, amount, seed=seed, top=9500)
    return edges(tone * env, 0.0015, min(0.018, sec * 0.2))


def dark_pad(freqs, sec, bright=780, dark=260, amount=1.35, seed=0):
    """Wide, slow-moving Oberheim-style dark analog pad with subtle harmonic drift."""
    t, r = clock(sec), dice(seed)
    env = bend(sec, (0, 0), (min(0.65, sec * 0.22), 1.0), (max(sec * 0.55, sec - 0.8), 0.85), (sec, 0.0))
    y = np.zeros(len(t))
    for idx, f in enumerate(np.atleast_1d(freqs)):
        for det in (0.9945, 1.0, 1.0055):
            ff = f * det
            lfo = 0.5 + 0.5 * np.sin(2 * np.pi * r.uniform(0.11, 0.24) * t + r.uniform(0, 6.28))
            edge = dark + (bright - dark) * (0.35 + 0.65 * lfo)
            for k in range(1, int(min(28, 4600 / ff)) + 1):
                x = k * ff / edge
                y += (np.sin(2 * np.pi * k * ff * t + r.uniform(0, 6.28)) / (k ** 1.08)) / np.sqrt((1 - x * x) ** 2 + (x / 1.15) ** 2)
    return edges(drive(y / (2.6 * len(np.atleast_1d(freqs)) ** 0.7), amount) * env, 0.03, 0.08)


def kick(i):
    """Tight, punchy industrial techno / darksynth kick with solid sub-body and crisp transient."""
    sub = thump(0.32, 168, 46, 0.016, 0.24, 2.2)
    beater = click(700 + i, 0.005, 1100, 6500) * 0.52
    wood = strike('wood', 1.32) * 0.26
    body = mix(0.34, (0, sub, 1.0), (0, beater, 1.0), (0, wood, 1.0))
    return eq(drive(body, 1.45 + 0.12 * (i % 2)), ('high', 32), ('low', 7200))


def heart():
    return eq(thump(0.34, 128, 46, 0.026, 0.27, 2.0), ('low', 240))


def gated_snare(i):
    """80s gated-reverb industrial snare layered with crisp anvil/bolt snap."""
    t = clock(0.24)
    tone = thump(0.13, 240, 145, 0.018, 0.085, 1.7)
    gate_noise = eq(noise(730 + i, 0.22), ('high', 650), ('peak', 2300, 1.1, 4.5), ('low', 8800))
    gate_env = np.where(t[:len(gate_noise)] < 0.095, 1.0, np.exp(-((t[:len(gate_noise)] - 0.095) / 0.026)))
    gated = gate_noise * gate_env
    snap = eq(strike(('shut', 'bolt', 'latch')[i % 3], 1.12), ('high', 420))
    iron_ring = eq(strike('iron', 1.25 + 0.04 * (i % 3)), ('high', 800), ('low', 5600)) * 0.28
    hit = mix(0.25, (0, tone, 0.72), (0, gated, 0.65), (0, snap, 0.75), (0, iron_ring, 1.0))
    return drive(hit, 1.35)


def anvil(i):
    rasp = eq(noise(710 + i, 0.24), ('high', 900), ('peak', 2100, 1, 5)) * fall(samples(0.24), 0.20)
    return drive(mix(0.7, (0, strike('shut', 0.92)), (0, strike('iron', 1.15 + 0.06 * i), 0.5), (0, rasp, 0.55), (0, thump(0.16, 230, 120, 0.02, 0.11), 0.7)), 1.6)


def steam(i, sec=0.11):
    return eq(noise(720 + i, sec), ('high', 5200), ('high', 5200), ('peak', 8200, 1.2, 4)) * bend(sec, (0, 1), (sec * 0.25, 0.5), (sec, 0))


def closed_hat(i):
    sec = 0.048
    return eq(noise(760 + i, sec), ('high', 6200), ('peak', 9200, 1.4, 3.5)) * fall(samples(sec), 0.028)


def open_hat(i):
    sec = 0.16
    raw = mix(sec, (0, noise(780 + i, sec), 0.75), (0, strike('key3', 1.6), 0.25))
    body = eq(raw, ('high', 4800), ('peak', 8400, 1.1, 4.0), ('low', 12500))
    return body * bend(sec, (0, 0), (0.003, 1.0), (0.08, 0.55), (sec, 0.0))


def tick(i, rate=1.0):
    return strike(('key1', 'key2', 'key4', 'key6', 'key3')[i % 5], rate)


# --- loops -----------------------------------------------------------------------------------------------------------

def air(bars=24):
    """Deep sub-room drone & cold metallic gusts — unobtrusive bed shared by menu and battle."""
    n, sec = bars * BAR, bars * BAR / SR
    t = np.arange(n) / SR
    whole = lambda f: round(f * sec) / sec
    out = np.zeros((n, 2))
    for side in range(2):
        r = dice(50 + side)
        y = np.zeros(n)
        for f, level in ((D, 0.85), (2 * D, 1.0), (3 * D, 0.45), (4 * D * SEMITONE, 0.12)):
            for off in (0.9965, 1.0, 1.0035):
                slow = 0.5 + 0.5 * np.sin(2 * np.pi * whole(r.uniform(0.05, 0.15)) * t + r.uniform(0, 6))
                for k in range(1, 8):
                    y += level / k * np.sin(2 * np.pi * whole(f * off * k) * t + r.uniform(0, 6)) * (slow if k > 2 else 0.65 + 0.35 * slow) / (1 + (k * f / 380) ** 2)
        wind = np.fft.irfft(np.fft.rfft(dice(60 + side).standard_normal(n)) * (np.maximum(20, np.fft.rfftfreq(n, 1 / SR)) / 1000) ** -0.8, n)
        wind = round_eq(wind, ('band', 420, 0.7)) * (0.55 + 0.45 * np.sin(2 * np.pi * whole(0.066) * t + side * 2))
        out[:, side] = y / 7.5 + wind * 0.09
    loop = Loop(bars)
    loop.x = out
    for at, rate, where in ((6 * 16 + 5, 0.42, -0.45), (15 * 16 + 9, 0.36, 0.45), (21 * 16 + 2, 0.48, 0.08)):
        loop.put(at, eq(in_room(strike('iron', rate), 0.9), ('low', 950)), 0.34, where)
    return hall(loop.x, 0.24, 2.3, 85, 2000)


def menu(bars=16):
    """Refactored Start Menu score (Brigador / John Carpenter style):
    Cold corporate-dystopian Oberheim pads, hypnotic stereo Moog arp, deep sub-bass, and sparse clockwork steel.
    """
    pads, arp, sub, perc = Loop(bars), Loop(bars), Loop(bars), Loop(bars)

    # 4-bar chord progression in D minor / Phrygian: Dm -> Bbmaj7 -> Csus2/G -> A7sus4(b9)
    chords = (
        (12, 19, 27),  # D2, A2, F3
        (8, 15, 26),   # Bb1, F2, E3
        (10, 17, 24),  # C2, G2, D3
        (7, 14, 25),   # A1, E2, Eb3 (cold Phrygian shadow)
    )
    bass_roots = (0, 8 - 12, 10 - 12, 7 - 12)  # D1, Bb0.. -> keep at D1/Bb1/C2/A1 range: (12, 8, 10, 7)

    bar_sec = BAR / SR
    for bar in range(bars):
        ci = (bar // 4) % len(chords)
        opening = 0.5 - 0.5 * np.cos(2 * np.pi * bar / bars)

        # Pad refreshed cleanly every 4 bars with gentle overlap
        if bar % 4 == 0:
            freqs = tuple(note_hz(s + 12) for s in chords[ci])  # D3, A3, F4 register
            pad_sig = dark_pad(freqs, bar_sec * 4.25, bright=740 + 420 * opening, dark=220, amount=1.35, seed=200 + bar)
            pads.put(bar * 16, pad_sig, 0.42, 0.0)

        # Deep, unhurried analog sub-bass pulse on beats 1 and 3 (half-notes / quarter tail)
        root_semi = (12, 8, 10, 7)[ci]
        f_sub = note_hz(root_semi)
        for q, lvl in ((0, 1.0), (8, 0.72), (14, 0.48 if bar % 4 == 3 else 0.0)):
            if lvl > 0:
                b_sig = reed((f_sub, f_sub * 1.003), 0.75 if q < 12 else 0.28, 340 + 260 * opening, 110, 0.22, 1.2, 1.8, seed=bar + q)
                sub.put(bar * 16 + q, edges(b_sig, 0.008, 0.08), 0.44 * lvl, 0.0)

        # Cold, crisp 8th-note & syncopated analog arp motif (focus + suspense, no cheesy upbeat sparkle)
        motif = (
            (0, 24, 1.0), (2, 31, 0.72), (4, 27, 0.85), (6, 26, 0.68),
            (8, 24, 0.95), (10, 31, 0.74), (12, 27 if ci != 3 else 25, 0.88), (14, 26, 0.64),
        )
        if bar % 2 == 1:
            motif = (
                (0, 24, 1.0), (2, 31, 0.72), (3, 29, 0.55), (4, 27, 0.86),
                (6, 26, 0.70), (8, 24, 0.95), (10, 31, 0.76), (12, 25 if ci == 3 else 27, 0.88), (14, 22, 0.68),
            )
        chord_shift = (0, -4, -2, -5)[ci] if ci in (1, 2) else 0
        for s, semi, lvl in motif:
            f_a = note_hz(semi + (chord_shift if s in (0, 8) and ci in (1, 2) else 0))
            pluck = analog_pluck((f_a, f_a * 1.0035), 0.21, 950 + 1350 * opening, 240, 0.065, 1.65, 1.6, seed=s + bar)
            arp.put(bar * 16 + s, pluck, 0.34 * lvl, 0.26 * (-1 if (s // 2) % 2 else 1))

        # Sparse brooding cinematic low-tom / muted iron pulse + fine clockwork ticks
        perc.put(bar * 16, eq(thump(0.38, 118, 42, 0.025, 0.28, 1.8), ('low', 280)), 0.52, 0.0)
        if bar % 2 == 1:
            perc.put(bar * 16 + 12, eq(strike('bolt', 0.72), ('high', 180), ('low', 2400)), 0.22, -0.25)
        for e in range(8):
            perc.put(bar * 16 + e * 2, eq(tick(e, 1.25 if e % 2 == 0 else 1.0), ('high', 700), ('low', 5500)), 0.10 if e % 2 == 0 else 0.06, 0.3 * (-1) ** e)

    # Lonely distant Carpenter-style cold lead phrase in bars 8-15
    lead_phrase = (
        (8 * 16 + 0, 39, 1.2, 0.9),   # F4
        (8 * 16 + 6, 38, 0.9, 0.75),  # E4
        (8 * 16 + 12, 36, 1.5, 0.85), # D4
        (10 * 16 + 4, 31, 1.1, 0.75), # A3
        (10 * 16 + 12, 37, 1.4, 0.85),# Eb4 (Phrygian tension)
        (12 * 16 + 0, 36, 2.2, 0.95), # D4
        (14 * 16 + 8, 34, 1.3, 0.75), # C4
        (15 * 16 + 8, 31, 1.5, 0.70), # A3
    )
    lead_layer = Loop(bars)
    for step_at, semi, dur_s, lvl in lead_phrase:
        f_l = note_hz(semi)
        sig = reed((f_l * 0.996, f_l, f_l * 1.004), dur_s, 1350, 310, 0.28, 1.2, 1.85, seed=step_at)
        sig *= bend(dur_s, (0, 0), (0.045, 1.0), (dur_s * 0.65, 0.72), (dur_s, 0.0))
        lead_layer.put(step_at, sig, 0.24 * lvl, 0.12)

    arp_wet = ping_pong_delay(arp.x, steps_l=3, steps_r=6, feedback=0.36, wet=0.36, low=260, high=4200)
    lead_wet = ping_pong_delay(lead_layer.x, steps_l=4, steps_r=6, feedback=0.40, wet=0.38, low=240, high=3800)
    pads_wide = hall(pads.x + lead_wet, 0.34, 2.1, 160, 4200)
    total = sub.x + pads_wide + arp_wet * 0.88 + hall(perc.x, 0.26, 1.6, 180, 3600)
    return around(total, lambda y: squash(drive(y, 1.15), 0.48, 2.4, 0.015, 0.14))


def pulse(bars=16):
    """Battle Foundation: Relentless 16th-note rolling EBM/Darksynth bassline + focused lock-in synth arp."""
    r, bass, seq, rest = dice(1), Loop(bars), Loop(bars), Loop(bars)

    # 16th-note rolling bass octave pattern (classic Darksynth / Buckshot drive)
    # 12 = D2, 24 = D3, 13 = Eb2, 10 = C2, 7 = A1
    bass_bar_a = (
        (0, 12, 0.80), (1, 12, 0.70), (2, 24, 1.00), (3, 12, 0.78),
        (4, 12, 0.82), (5, 12, 0.68), (6, 24, 0.96), (7, 12, 0.76),
        (8, 12, 0.82), (9, 12, 0.70), (10, 24, 1.00), (11, 12, 0.78),
        (12, 12, 0.84), (13, 12, 0.72), (14, 24, 0.96), (15, 13, 0.82),
    )
    bass_bar_b = (
        (0, 12, 0.82), (1, 12, 0.70), (2, 24, 1.00), (3, 12, 0.78),
        (4, 12, 0.82), (5, 12, 0.68), (6, 24, 0.96), (7, 15, 0.78),  # F2 lift
        (8, 10, 0.88), (9, 10, 0.72), (10, 22, 0.98), (11, 10, 0.78), # C2 octave
        (12, 13, 0.90), (13, 13, 0.76), (14, 19, 0.94), (15, 7, 0.86), # Eb2 -> A2 -> A1 turnaround
    )

    # Focused mid-register 16th-note clockwork arp (locks player concentration)
    arp_notes_a = (24, 31, 27, 24, 31, 27, 36, 31, 24, 31, 27, 24, 37, 36, 31, 27)  # Dm + Eb3 tension
    arp_notes_b = (22, 29, 26, 22, 29, 26, 34, 29, 25, 31, 27, 24, 31, 27, 25, 24)  # C -> Eb/A tension

    for bar in range(bars):
        opening = 0.5 - 0.5 * np.cos(2 * np.pi * bar / bars)
        pattern = bass_bar_b if (bar % 4 == 3) else bass_bar_a
        for s, semi, level in pattern:
            f = note_hz(semi)
            bright = 560 + 1850 * opening * level + (420 if s % 4 == 2 else 0)
            sig = analog_pluck((f, f * 1.0045), 0.132, bright, 165 + 140 * opening, 0.042, 1.85, 2.75, seed=s + bar % 2)
            bass.put(bar * 16 + s, sig, 0.44 * level, 0.0)

        # Focused 16th-note arpeggio (quietly driving underneath, brighter in bars 8-15)
        arp_seq = arp_notes_b if (bar % 4 == 3) else arp_notes_a
        arp_gain = 0.18 + 0.10 * opening
        for s, semi in enumerate(arp_seq):
            accent = 1.0 if s % 4 == 2 else (0.72 if s % 2 == 0 else 0.52)
            f_a = note_hz(semi)
            plk = analog_pluck((f_a, f_a * 1.003), 0.10, 950 + 1600 * opening, 280, 0.036, 1.5, 1.55, seed=100 + s)
            seq.put(bar * 16 + s, plk, arp_gain * accent, 0.22 * (-1 if s % 2 else 1))

        # Tight mechanical ticks & telegraph undertone
        for e in range(8):
            rest.put(bar * 16 + e * 2, eq(tick(e % 2, 1.35 if e % 2 == 0 else 1.05), ('high', 800)), 0.12 if e % 4 else 0.17, -0.35 if e % 2 else 0.35)
        for s in range(16):
            level = (0.45, 0.18, 0.35, 0.22)[s % 4] * r.uniform(0.85, 1.08)
            rest.put(bar * 16 + s, steam(s % 5, 0.030), 0.075 * level, 0.22 * (-1) ** s)

    beats = range(0, bars * 16, 4)
    low = bass.x * ducked(bars, beats, 0.74, 0.135)
    arp_wet = ping_pong_delay(seq.x, steps_l=3, steps_r=6, feedback=0.28, wet=0.24, low=320, high=5200) * ducked(bars, beats, 0.36, 0.10)
    mixed = hall(low + arp_wet + rest.x, 0.14, 1.1, 240, 4600)
    return around(mixed, lambda y: squash(y, 0.38, 3.0, 0.006, 0.08))


def drums(bars=16):
    """Battle Drive: Tight, exhilarating industrial techno & 80s gated-reverb drums."""
    r, hits, snares, hats, metal = dice(2), Loop(bars), Loop(bars), Loop(bars), Loop(bars)
    beats = []
    kicks = [kick(0), kick(1)]
    snare_hits = [gated_snare(0), gated_snare(1), gated_snare(2)]

    for bar in range(bars):
        fill = bar % 8 == 7
        first = bar * 16
        k_steps = [0, 4, 8, 12]
        if bar % 4 == 3 and not fill:
            k_steps += [14]
        if bar % 8 == 5:
            k_steps += [10]
        if fill:
            k_steps = [0, 4, 8]

        for s in k_steps:
            hits.put(first + s, kicks[s % 4 != 0], 1.0 if s % 4 == 0 else 0.76)
            beats.append(first + s)

        # Punchy gated snare + anvil snap on 2 & 4 (steps 4 and 12)
        for s in (4, 12):
            if not (fill and s == 12):
                snares.put(first + s, snare_hits[bar % 3], 0.78, 0.04)

        # Syncopated industrial ghost hits & metallic clanks
        if bar % 2 == 1:
            metal.put(first + 15, eq(strike('latch', 1.1), ('high', 350)), 0.28, 0.32)
        if bar % 4 == 2:
            metal.put(first + 7, eq(strike('catch', 1.05), ('high', 350)), 0.30, -0.32)
        if bar % 8 >= 4:
            for s, where in ((3, -0.45), (6, 0.45), (11, -0.35), (14, 0.35)):
                metal.put(first + s, eq(strike(('bolt', 'latch', 'catch', 'bolt')[s % 4], 0.92), ('high', 260)), 0.24, where)

        # Turnaround drum fill on bar 7 and 15
        if fill:
            for k in range(6):
                step_at = first + 10 + k
                if k % 2 == 0:
                    snares.put(step_at, snare_hits[k % 3], 0.55 + 0.08 * k, -0.25 if k < 4 else 0.15)
                else:
                    metal.put(step_at, strike('door' if k == 5 else 'shut', 0.95 + 0.08 * k), 0.34 + 0.05 * k, 0.35)

        # Propulsive 16th-note hats + crisp off-beat open hats (step 2, 6, 10, 14)
        for s in range(16):
            if s % 4 == 2 and not fill:
                hats.put(first + s, open_hat(s + bar), 0.34, 0.14)
            else:
                lvl = (0.16, 0.12, 0.20, 0.14)[s % 4] * r.uniform(0.88, 1.12)
                hats.put(first + s, closed_hat(s + bar), lvl, -0.18 if s % 2 else 0.18)

    rumble = around(hits.x, lambda y: eq(convolve(y.mean(1), room_impulse(33, 0.85, 1.0))[:len(y)], ('low', 110), ('high', 40)), 1.0)
    rumble = drive(rumble / max(1e-6, np.abs(rumble).max()), 1.8) * ducked(bars, beats, 0.94, 0.15)
    perc_bus = hall(snares.x + metal.x, 0.24, 1.15, 320, 6200) + hats.x
    all_ = hits.x * 0.96 + rumble * 0.24 + perc_bus * ducked(bars, beats, 0.42, 0.10)
    return around(all_, lambda y: squash(drive(y, 1.2), 0.44, 3.2, 0.008, 0.09))


def lead(bars=32):
    """Battle Hook & Tension Surge: Cold Phrygian Darksynth lead melody + menacing poly brass stabs."""
    melody, stabs, brass = Loop(bars), Loop(bars), Loop(bars)

    # Cold, razor-sharp Darksynth lead motif (D minor / D Phrygian: D4=36, Eb4=37, F4=39, G4=41, A4=43, Bb4=44, C5=46)
    motif_a = (
        (0, 36, 0.32, 1.00), (3, 39, 0.26, 0.85), (6, 38, 0.26, 0.88), (8, 36, 0.28, 0.95),
        (11, 31, 0.26, 0.80), (14, 37, 0.24, 0.92),
    )
    motif_b = (
        (0, 36, 0.32, 1.00), (3, 39, 0.26, 0.88), (6, 41, 0.24, 0.92), (8, 43, 0.30, 1.00),
        (11, 39, 0.26, 0.86), (14, 37, 0.24, 0.92),
    )
    motif_c = (
        (0, 43, 0.30, 1.00), (3, 44, 0.26, 0.90), (6, 43, 0.24, 0.88), (8, 39, 0.28, 0.92),
        (11, 38, 0.26, 0.85), (14, 36, 0.30, 0.96),
    )

    for bar in range(bars):
        section = bar // 8
        # Leave subtle breathing space in bars 16-19 so the 32-bar arc keeps tension evolving
        if 16 <= bar < 20:
            # Sparse rhythmic stabs underneath
            for s in (0, 6, 12):
                f = note_hz(24)
                st = edges(reed((f, f * 1.005, f * 2.002), 0.14, 1300, 220, 0.045, 1.4, 2.2, seed=s), 0.002, 0.02)
                stabs.put(bar * 16 + s, st, 0.36, 0.15 * (-1) ** s)
            continue

        m = motif_c if section == 3 and bar % 2 == 1 else (motif_b if bar % 2 == 1 else motif_a)
        for s, semi, dur, lvl in m:
            f = note_hz(semi)
            voices = (f * 0.995, f, f * 1.005, f * 0.501) if section in (1, 3) else (f * 0.995, f, f * 1.005)
            bright = 1850 + 650 * (section in (1, 3))
            sig = reed(voices, dur, bright, 310, 0.09, 1.25, 2.1, seed=s + bar)
            sig *= bend(dur, (0, 0), (0.006, 1.0), (dur * 0.72, 0.72), (dur, 0.0))
            melody.put(bar * 16 + s, sig, 0.34 * lvl, 0.10 * (-1) ** (s // 3))

        # Cold analog brass chord stabs on phrase turnarounds (every 4 bars)
        if bar % 4 == 3:
            chord = (24, 31, 37) if bar % 8 == 7 else (24, 31, 36)
            for s in (8, 12):
                freqs = tuple(note_hz(x) for x in chord)
                st = edges(reed(freqs, 0.18, 1650, 260, 0.06, 1.2, 2.3, seed=bar + s), 0.003, 0.03)
                stabs.put(bar * 16 + s, st, 0.34, -0.18 if s == 8 else 0.18)

    # Low industrial brass + iron impact every 8 bars to anchor structural turns
    for bar in range(0, bars, 8):
        sec = 2.8
        f = np.array([D, D * 1.004, 2 * D, 2 * D * 1.003, 3 * D * 0.999, 4 * D * 1.002])
        blow = reed(f, sec, 240, 1050, 0.45, 0.95, 2.7, seed=bar) * bend(sec, (0, 0), (0.04, 1), (0.85, 0.7), (sec, 0))
        brass.put(bar * 16, mix(sec, (0, blow, 0.75), (0, strike('iron', 0.52), 0.65), (0, thump(1.0, 105, 36, 0.05, 0.85, 2.0), 0.72)), 0.52)

    beats = [b * 4 for b in range(bars * 4)]
    mel_wet = ping_pong_delay(melody.x, steps_l=3, steps_r=6, feedback=0.35, wet=0.32, low=280, high=4800)
    combined = (mel_wet + stabs.x) * ducked(bars, beats, 0.42, 0.11) + brass.x
    return hall(combined, 0.25, 1.65, 180, 4200)


def room(sec=24):
    """What is heard when nothing happens: a tube lamp, a fan in the wall, water in a pipe."""
    n = samples(sec)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    for side in range(2):
        f = np.maximum(15, np.fft.rfftfreq(n, 1 / SR))
        low = np.fft.irfft(np.fft.rfft(dice(80 + side).standard_normal(n)) * (f / 200) ** -1.1, n)
        out[:, side] = round_eq(low, ('low', 300), ('high', 45)) * 0.20 * (1 + 0.12 * np.sin(2 * np.pi * 7 * t))
        hiss = np.fft.irfft(np.fft.rfft(dice(84 + side).standard_normal(n)) * (f / 1000) ** -0.4, n)
        out[:, side] += round_eq(hiss, ('high', 500), ('low', 5200)) * 0.012
    hum = sum(np.sin(2 * np.pi * 50 * k * t + k) * a for k, a in ((2, 1), (4, 0.6), (6, 0.45), (8, 0.22), (10, 0.18), (12, 0.12), (18, 0.07), (24, 0.05)))
    flutter = 0.8 + 0.2 * np.sin(2 * np.pi * 0.25 * t) * np.sin(2 * np.pi * (5 / 24) * t)
    out += (hum * flutter)[:, None] * 0.030 * np.array([0.8, 1.1])
    r = dice(88)
    for _ in range(9):
        at, x = int(r.uniform(0, n)), thump(0.05, r.uniform(900, 1500), r.uniform(1700, 2600), 0.012, 0.03, 1)
        drop = eq(in_room(x, 1.4), ('high', 500)) * r.uniform(0.006, 0.016)
        idx = (np.arange(len(drop)) + at) % n
        out[idx] += drop
    return out


# ---------------------------------------------------------------------------------------------------------------------

LOOPS = {
    'air': (air, -28.0, (-5, -5, -10, -19, -32)),
    'menu': (menu, -18.5, (-5, -4, -6, -10, -18)),
    'pulse': (pulse, -18.5, (-4, -5, -8, -11, -16)),
    'drums': (drums, -15.5, (-4, -6, -8, -9, -12)),
    'lead': (lead, -18.0, (-6, -4, -6, -10, -17)),
    'room': (room, -32.0, None),
}


def encode(x, path, pad, kbps):
    ringed = np.concatenate([x[-pad:], x, x[:pad]])
    subprocess.run([FFMPEG, '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-map_metadata', '-1', path],
                   input=np.clip(ringed, -1, 1).astype('<f4').tobytes(), check=True)


def render_previews(rendered, preview_dir):
    """Writes full stereo WAV previews matching BgmEngine.ts runtime stem mixing."""
    os.makedirs(preview_dir, exist_ok=True)

    def tile_to(sig, length):
        reps = -(-length // len(sig))
        return np.tile(sig, (reps, 1))[:length]

    def save_mix(filename, weights, length_bars=16):
        n = length_bars * BAR
        mixed = np.zeros((n, 2))
        for name, w in weights.items():
            if w > 0 and name in rendered:
                mixed += tile_to(rendered[name], n) * w
        mixed = mixed - mixed.mean(0)
        peak = np.abs(mixed).max()
        if peak > 0.90:
            mixed = 0.92 * np.tanh(mixed / 0.92)
        out_path = os.path.join(preview_dir, filename)
        write_wav(out_path, mixed)
        print(f'preview {filename:30} {n / SR:6.2f} s  loud {loudness(mixed, n / SR):6.1f}  peak {20 * np.log10(max(1e-6, np.abs(mixed).max())):5.1f}')

    save_mix('01_start_menu_brigador.wav', {'air': 0.55, 'menu': 1.00}, 16)
    save_mix('02_battle_play_focused.wav', {'air': 0.55, 'pulse': 1.00, 'drums': 0.78, 'lead': 0.40}, 16)
    save_mix('03_battle_crisis_surge.wav', {'air': 0.55, 'pulse': 1.00, 'drums': 1.00, 'lead': 0.95}, 32)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--out', default=os.path.join(AUDIO, 'music'))
    ap.add_argument('--only', default='')
    ap.add_argument('--wav', action='store_true', help='also write the bare loops as WAV')
    ap.add_argument('--preview-dir', default='', help='write full stereo WAV mixes simulating BgmEngine')
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    rendered = {}
    for name, (make, loud, balance) in LOOPS.items():
        if args.only and name not in args.only.split(','):
            continue
        x = make()
        x = x - x.mean(0)
        if balance:
            x = around(x, lambda y: voice(y, balance, 8.0))
        x = x * db(loud - loudness(x, len(x) / SR))
        top = np.abs(x).max()
        if top > 0.92:
            x = 0.95 * np.tanh(x / 0.95)
        rendered[name] = x
        path = os.path.join(args.out, f'{name}.mp3')
        encode(x, path, PAD, 128 if name != 'room' else 64)
        if args.wav:
            write_wav(os.path.join(args.out, f'{name}.wav'), x)
        print(f'{name:6} {len(x) / SR:7.4f} s ({len(x)} samples)  loud {loudness(x, len(x) / SR):6.1f}  peak {20 * np.log10(top):5.1f}  {os.path.getsize(path) / 1024:.0f} KB')
    if args.preview_dir:
        render_previews(rendered, args.preview_dir)


if __name__ == '__main__':
    main()
