"""EKON x Brigador / Brigador Killers Dystopian Industrial Darksynth Score Generator.

Fully compatible with EKON's 4-stem adaptive Web Audio engine (`src/audio/BgmEngine.ts`):
  - Tempo: 126 BPM (STEP = 5250 samples @ 44.1 kHz, exact lock with opening film)
  - Key:   D Phrygian / D Minor (D1 = 36.7081 Hz)
  - Shared 8-bar dystopian harmonic cycle across all stems (24, 16, 32, 32 bars are all
    exact multiples of 8, guaranteeing phase-locked harmonic coherence under every loop wrap):
      Bar 0-1: Dm  (D)          — iron foundation
      Bar 2-3: Dm(b6)/D (D->F)  — gathering shadow
      Bar 4-5: Bbm/Bb (Bb1)     — heavy authoritarian descent
      Bar 6:   Gm7 (G1 -> A1)   — industrial pressure build
      Bar 7:   Eb/D -> Dm (Eb2) — cold Phrygian b2 crush back to tonic

Stems & Game-State Compatibility:
  - air   (24 bars, 45.714s): Deep sub-drone, ultra-dark detuned Oberheim-style minor/Phrygian
                              pad clouds, distant muffled crowd tension & vault resonance.
  - pulse (16 bars, 30.476s): Moog-style 24dB/oct resonant 16th-note rolling analog bassline,
                              behind-the-wall sub heartbeat (tailored for 820 Hz menu low-pass),
                              subtle clockwork/telegraph ticks.
  - drums (32 bars, 60.952s): Heavy sub-kick, 80s dark gated-reverb concrete snare layered with
                              EKON's real vault/press iron strikes, tight cold hats & dark toms.
  - lead  (32 bars, 60.952s): Brigador Killers-inspired icy FM metallic synth stabs with dark
                              ping-pong tape delay, brooding dark analog brass swells, and
                              detuned dual dystopian low-end crisis sirens.

Usage:
    python3 scripts/build_music_brigador.py [--preview-dir DIR] [--install-mp3]
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from sound_kit import (  # noqa: E402
    AUDIO,
    FFMPEG,
    SR,
    _response,
    bend,
    click,
    clock,
    convolve,
    cut,
    db,
    dice,
    drive,
    edges,
    eq,
    fall,
    in_room,
    loudness,
    mix,
    noise,
    pan,
    room_impulse,
    samples,
    squash,
    stretch,
    strike,
    sweep,
    thump,
    voice,
    write_wav,
)

BPM = 126
STEP = SR * 60 // BPM // 4  # 5250 samples exactly (1/16 note)
BAR = STEP * 16             # 84000 samples (1.90476s)
PAD = STEP * 4              # 1 beat pad for seamless MP3 loop encoding
D1 = 36.7081                # D1 tonic in Hz
SEMI = 2.0 ** (1.0 / 12.0)


def hz(semitones_from_d1: float) -> float:
    return D1 * (SEMI ** semitones_from_d1)


# ---------------------------------------------------------------------------
# Loop Container & Circular DSP Utilities
# ---------------------------------------------------------------------------


class Loop:
    """Stereo exact-bar loop buffer with circular wraparound for decaying tails."""

    def __init__(self, bars: int):
        self.bars = bars
        self.x = np.zeros((bars * BAR, 2), dtype=np.float64)

    def put(self, step: float, sound: np.ndarray, gain: float = 1.0, where: float = 0.0) -> None:
        if sound.size == 0 or gain == 0.0:
            return
        sig = (pan(sound, where) if sound.ndim == 1 else sound) * gain
        n = len(self.x)
        at = int(round(step * STEP)) % n
        pos = 0
        rem = len(sig)
        while rem > 0:
            k = min(rem, n - at)
            self.x[at:at + k] += sig[pos:pos + k]
            pos += k
            rem -= k
            at = 0


def around(x: np.ndarray, effect, lead: float = 2.2) -> np.ndarray:
    """Run stateful reverb/delay/compressor seamlessly across the loop boundary."""
    k = min(len(x), samples(lead))
    y = effect(np.concatenate([x[-k:], x], axis=0))
    return y[k:k + len(x)]


def round_eq(x: np.ndarray, *stages) -> np.ndarray:
    """Zero-seam circular FFT biquad EQ matching exact loop length."""
    f = np.fft.rfftfreq(len(x), 1.0 / SR)
    h = np.ones(len(f), dtype=np.complex128)
    for st in stages:
        h *= _response(st[0], f, st[1], st[2] if len(st) > 2 else 0.707, st[3] if len(st) > 3 else 0.0)
    return np.fft.irfft(np.fft.rfft(x, axis=0) * (h if x.ndim == 1 else h[:, None]), len(x), axis=0)


def dark_hall(x: np.ndarray, wet: float, t60: float = 2.2, low: float = 120.0, high: float = 2400.0, seed: int = 41) -> np.ndarray:
    """Dark concrete subterranean reverb tail (strictly rolled off above `high` Hz)."""
    ir = room_impulse(seed, t60, t60 * 1.35)
    return around(
        x,
        lambda y: y + eq(convolve(y, ir)[:len(y)], ('high', low), ('low', high), ('low', high * 1.3)) * wet,
        t60 * 1.35,
    )


def dark_tape_delay(x: np.ndarray, delay_steps: float = 3.0, feedback: float = 0.44, wet: float = 0.34, cutoff: float = 1550.0) -> np.ndarray:
    """Circular stereo ping-pong tape delay that gets darker and grittier on every repeat."""
    n = len(x)
    d = int(round(delay_steps * STEP))
    acc = np.zeros_like(x)
    tap = x.copy()
    for i in range(1, 7):
        # Swap L/R for wide ping-pong stereo tension
        tap = np.roll(tap[:, ::-1], d, axis=0)
        tap = round_eq(tap, ('high', 170.0), ('low', max(450.0, cutoff * (0.80 ** (i - 1)))))
        tap = np.tanh(tap * 1.25) / 1.25 * (feedback ** i)
        acc += tap
    return x + acc * wet


def ducked(bars: int, steps, depth: float = 0.72, back: float = 0.16) -> np.ndarray:
    """Tight pumping sidechain gain ducking aligned with kick hits."""
    n = bars * BAR
    gain = np.ones(n, dtype=np.float64)
    t = np.arange(samples(back * 1.9)) / SR
    dip = 1.0 - depth * np.where(t < 0.022, 1.0, np.exp(-((t - 0.022) / back) * 3.4))
    for s in steps:
        at = (np.arange(len(t)) + int(round(s * STEP))) % n
        gain[at] = np.minimum(gain[at], dip)
    return gain[:, None]


def stereo_chorus(x_mono: np.ndarray, depth_ms: float = 3.6, rate_hz: float = 0.32, seed: int = 11) -> np.ndarray:
    """Lush dark analog Juno/Oberheim BBD stereo chorus (circular-friendly for pads)."""
    n = len(x_mono)
    t = np.arange(n, dtype=np.float64) / SR
    # Quantize LFO rate to integer cycles over buffer if long enough
    sec = n / SR
    qrate = max(1, round(rate_hz * sec)) / sec if sec >= 4.0 else rate_hz
    idx = np.arange(n, dtype=np.float64)
    out = np.zeros((n, 2), dtype=np.float64)
    r = dice(seed)
    base_d = samples(0.011)
    amp_d = samples(depth_ms / 1000.0)
    for side, ph in enumerate((0.0, np.pi * 0.65)):
        mod = base_d + amp_d * np.sin(2.0 * np.pi * qrate * t + ph + r.uniform(-0.1, 0.1))
        pos = (idx - mod) % n
        i0 = np.floor(pos).astype(np.int64)
        frac = pos - i0
        i1 = (i0 + 1) % n
        delayed = x_mono[i0] * (1.0 - frac) + x_mono[i1] * frac
        out[:, side] = 0.58 * x_mono + 0.48 * delayed
    return out


# ---------------------------------------------------------------------------
# Hardware-Modeled Dystopian Analog & FM Synthesizer Voices
# ---------------------------------------------------------------------------


def analog_bass_voice(
    freq: float,
    sec: float,
    cutoff_start: float = 1150.0,
    cutoff_end: float = 145.0,
    decay_s: float = 0.068,
    res: float = 2.1,
    overdrive: float = 2.6,
    sub_mix: float = 0.62,
    pw: float = 0.38,
    seed: int = 0,
) -> np.ndarray:
    """Moog Sub 37 / Prophet-style band-limited dual-oscillator bass through a 24dB/oct resonant
    time-varying low-pass filter, layered with a clean analog sub-sine and asymmetric saturation.
    """
    t = clock(sec)
    r = dice(seed)
    # Sample-accurate 4-pole (24 dB/oct) filter cutoff trajectory
    fc = cutoff_end + (cutoff_start - cutoff_end) * np.exp(-t / max(0.008, decay_s))
    # Tiny pitch-drop transient at note onset for hardware punch
    pitch_env = 1.0 + 0.012 * np.exp(-t / 0.009)
    phase1 = 2.0 * np.pi * np.cumsum(freq * pitch_env) / SR
    phase2 = 2.0 * np.pi * np.cumsum(freq * 1.0045 * pitch_env) / SR

    y = np.zeros(len(t), dtype=np.float64)
    max_h = int(min(56, 5200.0 / max(freq, 20.0)))
    for k in range(1, max_h + 1):
        fk = k * freq
        x = fk / fc
        # 4-pole resonant magnitude response: sharper dark rolloff than 2-pole
        mag2 = 1.0 / np.sqrt((1.0 - x * x) ** 2 + (x / res) ** 2)
        mag4 = mag2 * (1.0 / np.sqrt(1.0 + (x * 0.92) ** 4))
        # Sawtooth + pulse width harmonic weight (adds dark hollow bite)
        saw_w = 1.0 / k
        sq_w = (2.0 / (k * np.pi)) * np.sin(k * np.pi * pw)
        ph_a = r.uniform(0.0, 0.35)
        ph_b = r.uniform(0.0, 0.35)
        y += mag4 * (saw_w * np.sin(k * phase1 + ph_a) + 0.72 * sq_w * np.sin(k * phase2 + ph_b))

    # Clean sub-octave body anchored tightly to tonic
    sub = np.sin(phase1) + 0.32 * np.sin(0.5 * phase1)
    combined = y * 0.42 + sub * sub_mix
    # Asymmetric analog diode saturation (warm even harmonics + dark grit)
    sat = drive(combined, overdrive, bias=0.14)
    return edges(sat, 0.0018, min(0.022, sec * 0.25))


def dark_analog_brass(
    freqs,
    sec: float,
    cut_lo: float = 220.0,
    cut_hi: float = 980.0,
    swell_s: float = 0.75,
    res: float = 1.35,
    overdrive: float = 2.2,
    seed: int = 0,
) -> np.ndarray:
    """Brooding Oberheim OB-Xa / Blade Runner-style dark detuned analog brass swell (stereo).
    Deliberately dark and ominous — never bright or pop-leaning.
    """
    t = clock(sec)
    r = dice(seed)
    # Slow breathing filter swell that opens menacingly then sinks back into shadow
    env_f = (1.0 - np.exp(-t / max(0.06, swell_s))) * np.exp(-np.maximum(0.0, t - sec * 0.45) / max(0.25, sec * 0.7))
    fc = cut_lo + (cut_hi - cut_lo) * env_f
    out = np.zeros((len(t), 2), dtype=np.float64)

    for idx_f, f0 in enumerate(np.atleast_1d(freqs)):
        # 5 detuned voices spread left/right with subtle slow analog pitch drift
        detunes = (-0.0075, -0.0032, 0.0, 0.0034, 0.0078)
        pans = (-0.75, -0.35, 0.0, 0.35, 0.75)
        for v_i, (det, p_val) in enumerate(zip(detunes, pans)):
            drift = 1.0 + 0.0016 * np.sin(2.0 * np.pi * r.uniform(0.18, 0.45) * t + r.uniform(0, 6.28))
            f_inst = f0 * (1.0 + det) * drift
            ph = 2.0 * np.pi * np.cumsum(f_inst) / SR + r.uniform(0, 6.28)
            voice_sig = np.zeros(len(t), dtype=np.float64)
            max_h = int(min(32, 3400.0 / max(f0, 25.0)))
            for k in range(1, max_h + 1):
                x = (k * f0) / fc
                mag = 1.0 / np.sqrt((1.0 - x * x) ** 2 + (x / res) ** 2) / np.sqrt(1.0 + (x * 0.9) ** 4)
                voice_sig += (mag / (k ** 1.05)) * np.sin(k * ph)
            angle = (p_val + 1.0) * np.pi * 0.25
            out[:, 0] += voice_sig * np.cos(angle)
            out[:, 1] += voice_sig * np.sin(angle)

    scale = 1.0 / (2.6 * (len(np.atleast_1d(freqs)) ** 0.65))
    out = drive(out * scale, overdrive, bias=0.08)
    amp = bend(sec, (0.0, 0.0), (min(0.28, sec * 0.14), 1.0), (sec * 0.72, 0.82), (sec, 0.0))
    return out * amp[:, None]


def icy_fm_stab(
    freq: float,
    sec: float,
    mod_ratio: float = 2.0,
    mod_index: float = 3.2,
    bright_cut: float = 2100.0,
    seed: int = 0,
) -> np.ndarray:
    """Brigador Killers-style cold, razor-sharp digital FM metallic synth stab.
    Uses decaying FM modulation index + dark band shaping so it cuts icily without harsh pop shine.
    """
    t = clock(sec)
    r = dice(seed)
    idx_env = mod_index * np.exp(-t / max(0.015, sec * 0.28)) + 0.35 * mod_index * np.exp(-t / max(0.05, sec * 0.7))
    # Secondary inharmonic glass/metal modulator (1.414 / 3.0 ratio) for cold dystopian edge
    mod1 = np.sin(2.0 * np.pi * (freq * mod_ratio) * t + r.uniform(0, 1.5))
    mod2 = 0.42 * np.sin(2.0 * np.pi * (freq * 3.01) * t + r.uniform(0, 1.5)) * np.exp(-t / 0.035)
    carrier1 = np.sin(2.0 * np.pi * freq * t + idx_env * (mod1 + mod2))
    carrier2 = np.sin(2.0 * np.pi * (freq * 1.0038) * t + 0.85 * idx_env * mod1 + 0.7)
    raw = (carrier1 + 0.7 * carrier2) * 0.55
    env = bend(sec, (0.0, 0.0), (0.003, 1.0), (sec * 0.25, 0.52), (sec, 0.0))
    shaped = eq(drive(raw * env, 1.75), ('high', 240.0), ('low', bright_cut), ('low', bright_cut * 1.25))
    return edges(shaped, 0.001, min(0.025, sec * 0.25))


# ---------------------------------------------------------------------------
# Heavy Industrial & 80s Dark Gated-Reverb Drum Kit
# ---------------------------------------------------------------------------


def build_gated_ir(seed: int = 91, gate_ms: float = 215.0) -> np.ndarray:
    """Classic 1980s dark gated concrete reverb impulse: dense wall of reflection cut abruptly."""
    sec = (gate_ms + 70.0) / 1000.0
    t = clock(sec)
    gate_s = gate_ms / 1000.0
    env = np.where(
        t < 0.008,
        t / 0.008,
        np.where(t < gate_s, 0.92 + 0.08 * np.exp(-(t - 0.008) / 0.09), np.exp(-((t - gate_s) / 0.014) ** 2)),
    )
    out = []
    for side in range(2):
        r = dice(seed + side)
        n = r.standard_normal(len(t))
        # Dark metallic hall shaping — heavy 250-2200 Hz, zero shrill fizz
        shaped = eq(n * env, ('high', 180.0), ('low', 2400.0), ('low', 3200.0), ('peak', 780.0, 1.0, 3.0))
        out.append(shaped)
    ir = np.stack(out, axis=1)
    return ir / (np.sqrt((ir ** 2).sum() / 2.0) + 1e-9)


GATED_IR = build_gated_ir()


def dark_kick(variant: int = 0) -> np.ndarray:
    """Heavy chest-thumping analog industrial kick (sub-solid @ 46 Hz + dark mechanical click)."""
    body = thump(0.38, 195.0 if variant == 0 else 172.0, 45.0, 0.018, 0.29, 2.5)
    sub_tail = thump(0.36, 74.0, 42.0, 0.045, 0.26, 1.6)
    punch = click(610 + variant, 0.0055, 650.0, 3800.0) * 0.45
    wood = eq(strike('wood', 1.15), ('low', 1800.0)) * 0.30
    door = eq(strike('door', 1.05), ('low', 900.0)) * 0.22
    raw = mix(0.40, (0, body, 0.92), (0, sub_tail, 0.42), (0, punch, 0.55), (0, wood, 0.35), (0, door, 0.25))
    return eq(drive(raw, 1.65 + 0.15 * variant), ('high', 34.0), ('low', 3600.0))


def gated_dark_snare(variant: int = 0) -> np.ndarray:
    """Signature Brigador 80s dark gated-reverb industrial snare: punchy 185 Hz shell + EKON iron
    impact + dark gated concrete splash cut sharply at ~215ms.
    """
    shell = thump(0.20, 260.0 + 18.0 * variant, 148.0, 0.014, 0.15, 2.2)
    wire = eq(noise(730 + variant, 0.22), ('high', 620.0), ('low', 3400.0), ('peak', 1450.0, 1.1, 4.0)) * fall(samples(0.22), 0.17)
    iron_hit = eq(strike('shut', 0.90 + 0.05 * variant), ('low', 3600.0)) * 0.55
    anvil_ring = eq(strike('iron', 1.08 + 0.07 * variant), ('high', 420.0), ('low', 2800.0)) * 0.32
    dry = mix(0.30, (0, shell, 0.95), (0, wire, 0.72), (0, iron_hit, 0.55), (0, anvil_ring, 0.32))
    dry = drive(dry, 1.75)
    wet = convolve(dry, GATED_IR) * 0.58
    total = np.zeros((max(len(dry), len(wet)), 2), dtype=np.float64)
    total[:len(dry), 0] += dry * 0.85
    total[:len(dry), 1] += dry * 0.85
    total[:len(wet)] += wet
    return edges(eq(total, ('high', 95.0), ('low', 4400.0)), 0.0005, 0.025)


def dark_hat(variant: int = 0, open_: bool = False) -> np.ndarray:
    """Tight, dark industrial electronic hi-hat (metallic FM noise, zero harsh bright sizzle)."""
    sec = 0.16 if open_ else 0.042
    t = clock(sec)
    # 6-oscillator metallic cluster (TR-808/LinnDrum dark flavor) + dark bandpassed noise
    ratios = (263.0, 391.0, 521.0, 683.0, 811.0, 1019.0)
    metal = sum(np.sign(np.sin(2.0 * np.pi * f * 4.2 * t + variant)) for f in ratios) / len(ratios)
    hiss = noise(760 + variant, sec)
    raw = 0.45 * metal + 0.55 * hiss
    shaped = eq(raw, ('high', 3600.0), ('low', 8200.0), ('peak', 5400.0, 1.2, 2.5))
    env = fall(len(t), 0.15 if open_ else 0.036)
    return edges(shaped * env, 0.0006, 0.010)


def dark_tom(pitch_hz: float, variant: int = 0) -> np.ndarray:
    """Deep 80s Simmons/Linn-style gated electronic tom for brooding fills."""
    body = thump(0.38, pitch_hz * 1.48, pitch_hz * 0.74, 0.032, 0.30, 1.9)
    dry = eq(body, ('high', 55.0), ('low', 1800.0))
    wet = convolve(dry, GATED_IR) * 0.38
    out = np.zeros((max(len(dry), len(wet)), 2), dtype=np.float64)
    out[:len(dry), 0] += dry * 0.9
    out[:len(dry), 1] += dry * 0.9
    out[:len(wet)] += wet
    return edges(out, 0.001, 0.03)


def sub_heartbeat() -> np.ndarray:
    """Muffled sub-bass throb felt through thick concrete walls."""
    return eq(thump(0.32, 118.0, 44.0, 0.028, 0.25, 1.9), ('low', 200.0), ('high', 34.0))


def mech_tick(i: int, rate: float = 1.0) -> np.ndarray:
    """Subtle dark mechanical relay / telegraph click from EKON's own recorded switches."""
    return eq(strike(('key1', 'key2', 'key4', 'key6', 'key3')[i % 5], rate), ('high', 350.0), ('low', 3600.0))


# ---------------------------------------------------------------------------
# Shared 8-Bar Dystopian Harmonic Architecture (D Phrygian / D Minor)
# ---------------------------------------------------------------------------
# Every stem's bar count (air=24, pulse=16, drums=32, lead=32) is a multiple of 8,
# so all four stems stay 100% harmonically locked while phasing their timbres & fills.

# Bass root per bar (semitones above D1=36.71Hz, played an octave up around D2=73.4Hz):
# Bar 0: D2 (12), Bar 1: D2 (12), Bar 2: D2 (12), Bar 3: F2->Eb2 (15/13),
# Bar 4: Bb1 (8), Bar 5: Bb1 (8), Bar 6: G1->A1 (5->7), Bar 7: Eb2->D2 (13->12)
BAR_ROOT_SEMI = (12, 12, 12, 12, 8, 8, 5, 13)

# Dark voicings (semitones above D1) for pad / brass chords across the 8-bar cycle:
# Deliberately dark open fifths, minor thirds, and Phrygian flat-2/flat-6 tension (zero major cheerfulness)
PAD_CHORDS_8BAR = (
    (12, 19, 27),       # Bar 0-1: Dm(add b9/open dark) -> D2, A2, F3
    (12, 20, 27),       # Bar 2-3: Dm(b6) shadow       -> D2, Bb2, F3
    (8, 15, 24),        # Bar 4-5: Bbm/open fifth dark -> Bb1, F2, D3
    (5, 13, 22),        # Bar 6-7: Gm/Eb Phrygian crush-> G1, Eb2, C3 (resolves darkly to D)
)


# ---------------------------------------------------------------------------
# Stem 1: AIR (24 bars = 45.714s) — Always present (Menu & Battle)
# ---------------------------------------------------------------------------


def make_air(bars: int = 24) -> np.ndarray:
    """Subterranean war-room dark ambient & ultra-dark Oberheim dystopian chord clouds."""
    n = bars * BAR
    sec = n / SR
    t = np.arange(n, dtype=np.float64) / SR
    whole = lambda f: max(1, round(f * sec)) / sec

    # 1. Deep continuous sub-tonic D1 + A1 analog drone with ultra-slow phase drift
    drone = np.zeros((n, 2), dtype=np.float64)
    for side in range(2):
        r = dice(51 + side)
        y = np.zeros(n, dtype=np.float64)
        for semi, lvl in ((0, 0.85), (12, 0.95), (19, 0.45), (13, 0.14)):  # D1, D2, A2, eerie Eb2 ghost
            f0 = hz(semi)
            for det in (0.9965, 1.0, 1.0038):
                lfo = 0.55 + 0.45 * np.sin(2.0 * np.pi * whole(r.uniform(0.04, 0.12)) * t + r.uniform(0, 6.28))
                for k in range(1, 8):
                    y += (lvl / (k ** 1.15)) * np.sin(2.0 * np.pi * whole(f0 * det * k) * t + r.uniform(0, 6.28)) * (lfo if k > 1 else 0.75 + 0.25 * lfo) / (1.0 + (k * f0 / 340.0) ** 2.4)
        # Cold wind/ventilation air in dark cellar band
        wind_raw = np.fft.irfft(
            np.fft.rfft(dice(62 + side).standard_normal(n)) * (np.maximum(20.0, np.fft.rfftfreq(n, 1.0 / SR)) / 1000.0) ** -0.9,
            n,
        )
        wind = round_eq(wind_raw, ('band', 360.0, 0.85)) * (0.55 + 0.45 * np.sin(2.0 * np.pi * whole(0.055) * t + side * 1.9))
        drone[:, side] = y / 7.5 + wind * 0.08

    # 2. Dark Oberheim-style dystopian pad progression locked to the 8-bar harmonic grid
    pads = Loop(bars)
    for bar in range(0, bars, 2):
        chord_idx = (bar % 8) // 2
        # Slightly shift darkness across the three 8-bar cycles (24 bars) so it breathes slowly
        cycle = bar // 8
        freqs = [hz(s) for s in PAD_CHORDS_8BAR[chord_idx]]
        dur_s = 2.40 * BAR / SR
        cut_hi = 620.0 + 160.0 * (1 if cycle == 1 else (0.5 if cycle == 2 else 0.0))
        pad_sig = dark_analog_brass(freqs, dur_s, cut_lo=170.0, cut_hi=cut_hi, swell_s=1.05, res=1.30, overdrive=1.9, seed=200 + bar)
        pads.put(bar * 16, pad_sig, gain=0.86)

    # 3. Distant muffled economic unrest crowd texture (from EKON's own recording, very dark)
    crowd_raw = np.concatenate([
        cut('theme_crowd_protest.wav', 1.3, 3.6, 0.05, 0.05),
        cut('theme_crowd_protest.wav', 1.3, 3.6, 0.05, 0.05)[::-1],
    ])
    crowd_out = np.zeros((n, 2), dtype=np.float64)
    for side in range(2):
        far = stretch(np.roll(crowd_raw, side * 9500), n / len(crowd_raw) + 0.01, 4096, 72 + side)[:n]
        if len(far) < n:
            far = np.pad(far, (0, n - len(far)))
        blend = np.linspace(0, 1, SR)
        far[:SR] = far[:SR] * blend + far[-SR:] * (1 - blend)
        far[-SR:] *= np.linspace(1, 0, SR) ** 0.5
        crowd_out[:, side] = round_eq(far / max(1e-6, np.abs(far).max()), ('high', 240.0), ('low', 760.0), ('low', 1100.0)) * 0.22 * (0.5 - 0.5 * np.cos(2.0 * np.pi * whole(0.044) * t))

    # 4. Rare subterranean vault iron echoes far down the corridor
    iron_loop = Loop(bars)
    for at_step, rate, where in ((5 * 16 + 12, 0.40, -0.55), (14 * 16 + 8, 0.35, 0.55), (21 * 16 + 4, 0.46, -0.15)):
        iron_loop.put(at_step, eq(in_room(strike('iron', rate), 0.9), ('low', 880.0)), 0.32, where)

    combined = drone + pads.x * 1.15 + crowd_out + iron_loop.x
    return dark_hall(combined, wet=0.30, t60=2.6, low=85.0, high=1650.0, seed=43)


# ---------------------------------------------------------------------------
# Stem 2: PULSE (16 bars = 30.476s) — Always present (0.7 muffled in Menu, 1.0 in Battle)
# ---------------------------------------------------------------------------


def make_pulse(bars: int = 16) -> np.ndarray:
    """Brigador-signature relentless rolling 16th-note dark analog Moog bassline over the
    8-bar dystopian Phrygian/Minor progression + behind-the-wall sub heartbeat & faint clockwork.
    """
    r = dice(101)
    bass = Loop(bars)
    sub_layer = Loop(bars)
    clock_layer = Loop(bars)
    beat_hb = sub_heartbeat()

    # Driving 16th-note analog bass accent mask (classic darksynth/EBM propulsion)
    # Stronger off-beats & 16th push so it locks tightly with sidechain kick
    accents_a = (0.72, 0.58, 1.00, 0.74, 0.78, 0.56, 0.96, 0.72, 0.75, 0.58, 1.00, 0.76, 0.80, 0.60, 0.98, 0.82)
    accents_b = (0.75, 0.55, 1.00, 0.76, 0.72, 0.62, 0.98, 0.70, 0.78, 0.56, 1.00, 0.74, 0.85, 0.68, 1.00, 0.88)

    # Pre-synthesize cached dark bass notes by (semi, brightness_bucket) for speed & richness
    note_cache: dict[tuple[int, int], np.ndarray] = {}

    def get_bass_note(semi: int, level: float, open_amt: float, seed: int) -> np.ndarray:
        b_idx = int(round(open_amt * 6)) * 10 + int(round(level * 4))
        key = (semi, b_idx)
        if key not in note_cache:
            f0 = hz(semi)
            c_start = 340.0 + 780.0 * open_amt * (0.65 + 0.35 * level)
            c_end = 115.0 + 95.0 * open_amt
            note_cache[key] = analog_bass_voice(
                f0,
                sec=0.128,
                cutoff_start=c_start,
                cutoff_end=c_end,
                decay_s=0.048 + 0.022 * level,
                res=2.25,
                overdrive=2.7,
                sub_mix=0.68,
                pw=0.36,
                seed=seed,
            )
        return note_cache[key]

    for bar in range(bars):
        m8 = bar % 8
        # Second 8-bar cycle opens the analog low-pass slightly for ominous progression
        open_amt = 0.25 + 0.45 * (bar / max(1, bars - 1)) + 0.20 * (0.5 - 0.5 * np.cos(2.0 * np.pi * m8 / 8.0))
        open_amt = float(np.clip(open_amt, 0.20, 0.92))
        mask = accents_a if bar % 2 == 0 else accents_b

        for s, lvl in enumerate(mask):
            root = BAR_ROOT_SEMI[m8]
            # Subtle cold bassline inflections inside bars 3, 6, 7 for genuine Brigador tension
            if m8 == 3 and s in (10, 11, 14, 15):
                semi = 15 if s < 14 else 13  # F2 -> Eb2 dark pull
            elif m8 == 5 and s in (12, 13, 14, 15):
                semi = 10 if s < 14 else 8   # C2 -> Bb1 heavy fall
            elif m8 == 6 and s >= 8:
                semi = 7                     # G1 -> A1 tension climb
            elif m8 == 7 and s >= 10:
                semi = 12 if s >= 14 else 13  # Eb2 Phrygian crush into D2
            else:
                # Occasional octave drop on downbeat / upbeat for weighty grit
                semi = root if (s % 4 != 0 or m8 in (4, 5, 6)) else root

            sig = get_bass_note(semi, lvl, open_amt, seed=300 + s + m8 * 17)
            bass.put(bar * 16 + s, sig, gain=0.44 * lvl, where=0.0)

        # Wall-muffled low heartbeat on every quarter beat (sits solidly when menu filters at 820 Hz)
        for q in range(4):
            sub_layer.put(bar * 16 + q * 4, beat_hb, gain=0.72 if q % 2 == 0 else 0.58)

        # Subtle dark war-room mechanical clockwork / Solari relay pulse
        for e in range(8):
            clock_layer.put(
                bar * 16 + e * 2,
                mech_tick(e % 3, 1.18 if e % 2 == 0 else 0.92),
                gain=0.11 if e % 4 else 0.16,
                where=-0.28 if e % 2 else 0.28,
            )

        # Very quiet dark mechanical air whisper on 16ths
        for s in range(16):
            w_lvl = (0.45, 0.18, 0.34, 0.22)[s % 4] * r.uniform(0.85, 1.1)
            clock_layer.put(bar * 16 + s, dark_hat(s % 3, open_=False), gain=0.055 * w_lvl, where=0.18 * (-1) ** s)

    # Distant coded telegraph burst twice per 16-bar loop (EKON war-room signature)
    morse = (0, 2, 4, 8, 12, 16, 20, 24, 26)
    for start_s in (6 * 16 + 4, 14 * 16 + 2):
        for k, s in enumerate(morse):
            clock_layer.put(start_s + s, eq(mech_tick(3, 1.55), ('high', 750.0), ('low', 2800.0)), 0.10, -0.58)

    # Sidechain pump the rolling bass slightly against quarter-note beats so kick punches clean
    bass_pumped = bass.x * ducked(bars, range(0, bars * 16, 4), depth=0.58, back=0.13)
    # Give the analog bass subtle stereo width above 180 Hz while keeping sub mono!
    bass_lo = round_eq(bass_pumped.mean(1), ('low', 180.0))
    bass_hi = stereo_chorus(round_eq(bass_pumped.mean(1), ('high', 180.0), ('low', 2600.0)), depth_ms=2.4, rate_hz=0.26, seed=19)
    bass_stereo = np.stack([bass_lo, bass_lo], axis=1) + bass_hi * 0.88

    mix_pulse = bass_stereo + sub_layer.x + clock_layer.x
    return dark_hall(mix_pulse, wet=0.14, t60=1.25, low=220.0, high=2400.0, seed=45)


# ---------------------------------------------------------------------------
# Stem 3: DRUMS (32 bars = 60.952s) — Active at Table (0.45 Think / 0.85 Settle)
# ---------------------------------------------------------------------------


def make_drums(bars: int = 32) -> np.ndarray:
    """Heavy Brigador 80s dark gated-reverb industrial drum machine + EKON iron presses."""
    r = dice(202)
    kicks_buf = Loop(bars)
    snares_buf = Loop(bars)
    metal_buf = Loop(bars)
    tops_buf = Loop(bars)

    k0, k1 = dark_kick(0), dark_kick(1)
    sn0, sn1, sn2 = gated_dark_snare(0), gated_dark_snare(1), gated_dark_snare(2)
    tom_hi, tom_mid, tom_lo = dark_tom(116.0, 0), dark_tom(86.0, 1), dark_tom(62.0, 2)
    kick_steps: list[int] = []

    for bar in range(bars):
        first = bar * 16
        is_fill_8 = bar % 8 == 7
        is_fill_16 = bar % 16 == 15

        # Heavy armored 4-on-the-floor with dark syncopated double-kicks
        k_steps = [0, 4, 8, 12]
        if bar % 4 == 3:
            k_steps.append(14)
        if bar % 8 == 5:
            k_steps.append(6)
        if bar % 8 == 7 and not is_fill_16:
            k_steps.append(10)
        if is_fill_16:
            k_steps = [0, 4, 8]

        for s in k_steps:
            kicks_buf.put(first + s, k0 if s % 4 == 0 else k1, gain=1.0 if s % 4 == 0 else 0.74)
            kick_steps.append(first + s)

        # Massive 80s dark gated snare on 2 & 4 (steps 4 & 12)
        for s in (4, 12):
            if is_fill_16 and s == 12:
                continue
            snares_buf.put(first + s, (sn0, sn1, sn2)[bar % 3], gain=0.82)

        # Ghost industrial snare / iron shut on offbeats for Brigador Killers tension
        if bar % 4 == 2:
            metal_buf.put(first + 15, eq(strike('shut', 0.95), ('low', 2800.0)), gain=0.22, where=0.35)
        if bar % 2 == 0:
            metal_buf.put(first + 6, eq(strike('press', 0.96), ('low', 2600.0)), gain=0.20, where=-0.42)

        # Second half of each 16-bar block introduces mechanical vault-bolt counter-rhythm (3 against 4)
        if bar % 16 >= 8 and not is_fill_16:
            for s, pan_pos in ((3, -0.45), (6, 0.45), (11, -0.35), (14, 0.35)):
                bolt = eq(strike(('bolt', 'latch', 'catch', 'bolt')[s % 4], 0.78), ('high', 260.0), ('low', 3200.0))
                metal_buf.put(first + s, bolt, gain=0.22, where=pan_pos)

        # Dark 80s electronic tom fills on bar 7, 15, 23, 31
        if is_fill_16:
            snares_buf.put(first + 10, tom_hi, gain=0.72, where=-0.35)
            snares_buf.put(first + 12, tom_mid, gain=0.80, where=0.0)
            snares_buf.put(first + 14, tom_lo, gain=0.92, where=0.35)
            snares_buf.put(first + 15, tom_lo, gain=0.78, where=0.45)
        elif is_fill_8:
            snares_buf.put(first + 14, tom_mid, gain=0.65, where=-0.2)
            snares_buf.put(first + 15, tom_lo, gain=0.72, where=0.25)

        # Tight dark hats (kept dark & dry so card/UI clicks stay razor clear)
        for s in range(16):
            if s % 4 == 2 and not is_fill_16:
                tops_buf.put(first + s, dark_hat(s % 4, open_=True), gain=0.24, where=0.18)
            tops_buf.put(
                first + s,
                dark_hat((s + bar) % 5, open_=False),
                gain=0.14 * (0.95, 0.40, 0.68, 0.50)[s % 4] * r.uniform(0.85, 1.12),
                where=-0.22,
            )

    # Dark techno/industrial low-end rumble reverb under kick (classic Buckshot x Brigador weight)
    rumble = around(
        kicks_buf.x,
        lambda y: eq(convolve(y.mean(1), room_impulse(37, 1.05, 1.25))[:len(y)], ('low', 115.0), ('low', 165.0), ('high', 36.0)),
        1.25,
    )
    rumble = drive(rumble / max(1e-6, np.abs(rumble).max()), 2.1) * ducked(bars, kick_steps, depth=0.94, back=0.15)

    metal_wet = dark_hall(metal_buf.x, wet=0.28, t60=1.35, low=280.0, high=3200.0, seed=47)
    bus = kicks_buf.x * 0.96 + rumble * 0.28 + snares_buf.x * 0.88 + (metal_wet + tops_buf.x) * ducked(bars, kick_steps, depth=0.32, back=0.10)
    # Analog bus glue compression + gentle dark saturation
    return around(bus, lambda y: squash(drive(y, 1.22), threshold=0.40, ratio=3.2, attack=0.010, release=0.10), lead=1.5)


# ---------------------------------------------------------------------------
# Stem 4: LEAD (32 bars = 60.952s) — High Tension Crisis (Brigador Killers Edge)
# ---------------------------------------------------------------------------


def make_lead(bars: int = 32) -> np.ndarray:
    """Crisis & collapse layer: icy Brigador Killers FM synth stabs with dark ping-pong tape
    delay, brooding low analog dystopian brass swells, and dual detuned crisis sirens.
    Locked strictly to the 8-bar D Phrygian/Minor progression.
    """
    fm_buf = Loop(bars)
    brass_buf = Loop(bars)
    siren_buf = Loop(bars)

    # Cold sparse Brigador Killers FM motifs (3-4 razor hits per bar + dark tape delay breathing room)
    # Offsets in semitones above D4 (36 semitones above D1 = 293.66 Hz), strictly dark D Phrygian/Minor:
    # D (0), Eb (1), F (3), G (5), A (7), Bb (8) — zero bright pop bounce
    fm_pattern_even = ((0, 0), (6, 1), (10, 0), (14, -2))
    fm_pattern_odd = ((0, 0), (3, 1), (10, 3), (14, 1))
    fm_pattern_bb = ((0, -4), (6, -4), (10, -2), (14, -4))     # cold Bb anchor
    fm_pattern_crush = ((0, 1), (6, 1), (10, 0), (14, 1))      # Phrygian Eb crush

    for bar in range(bars):
        section = bar // 8  # 0: FM Stalk, 1: Dark Brass + FM, 2: Siren Breakdown, 3: Full Collapse Climax
        m8 = bar % 8

        # 1. Icy FM Stabs (Sections 0, 1, 3) — clear upper-mid spectral pocket above Moog bass
        if section in (0, 1, 3):
            if m8 in (4, 5):
                pat = fm_pattern_bb
            elif m8 in (6, 7):
                pat = fm_pattern_crush
            else:
                pat = fm_pattern_even if bar % 2 == 0 else fm_pattern_odd

            for s, rel in pat:
                f0 = hz(36 + rel)
                sec_note = 0.26 if s in (0, 10) else 0.19
                cut_b = 1750.0 + 320.0 * (1 if section == 3 else 0)
                stab = icy_fm_stab(
                    f0,
                    sec_note,
                    mod_ratio=2.0 if m8 < 6 else 2.5,
                    mod_index=2.6 + 0.55 * (section == 3),
                    bright_cut=cut_b,
                    seed=500 + bar * 16 + s,
                )
                if section == 3:
                    # Subtle dark octave-below harmonic grit during climax
                    sub_bite = analog_bass_voice(f0 * 0.25, sec_note, 980.0, 200.0, 0.06, 1.5, 2.4, sub_mix=0.25, seed=600 + s)
                    stab = stab * 0.78 + sub_bite * 0.34
                fm_buf.put(bar * 16 + s, stab, gain=0.40 if s % 8 else 0.48, where=0.28 * (-1) ** s)

        # 2. Brooding Dark Analog Brass Swells (Sections 1 & 3, plus bar 0 ominous herald)
        if section in (1, 3) and bar % 2 == 0:
            c_idx = m8 // 2
            freqs = [hz(s) for s in PAD_CHORDS_8BAR[c_idx]]
            # Add sub-D1 / root octave weight for colossal Brigador armor feel
            freqs = [hz(BAR_ROOT_SEMI[m8] - 12)] + freqs
            dur_s = 2.25 * BAR / SR
            brass = dark_analog_brass(
                freqs,
                dur_s,
                cut_lo=220.0,
                cut_hi=1080.0 if section == 1 else 1320.0,
                swell_s=0.42,
                res=1.45,
                overdrive=2.5,
                seed=700 + bar,
            )
            brass_buf.put(bar * 16, brass, gain=0.62 if section == 1 else 0.74)

        # Heavy dystopian iron horn downbeat at every 8-bar structural marker (Bars 0, 8, 16, 24)
        if m8 == 0:
            dur_h = 3.2
            f_horn = [hz(0), hz(12), hz(19), hz(24)]  # Massive dark D power chord
            horn_blow = dark_analog_brass(f_horn, dur_h, cut_lo=180.0, cut_hi=980.0, swell_s=0.12, res=1.2, overdrive=2.8, seed=800 + bar)
            iron_boom = mix(
                dur_h,
                (0, eq(strike('iron', 0.46), ('low', 1200.0)), 0.75),
                (0, thump(1.3, 108.0, 34.0, 0.055, 1.05, 2.3), 0.80),
            )
            brass_buf.put(bar * 16, horn_blow * 0.65 + np.stack([iron_boom, iron_boom], axis=1) * 0.35, gain=0.68)

    # 3. Section 2 (Bars 16-23): Dreadful Crisis Siren Breakdown (detuned dual Phrygian horns)
    for bar, pan_pos in ((16, -0.62), (18, 0.62), (20, -0.62), (22, 0.62)):
        sec_s = 2.10 * BAR / SR
        t = clock(sec_s)
        # Slow agonizing pitch bend between A3 and Bb3 (D minor b6 tension) + sub-octave body
        base_f = hz(31) * (1.004 if pan_pos > 0 else 1.0)
        f_curve = base_f * (1.0 + (SEMI - 1.0) * (0.5 - 0.5 * np.cos(2.0 * np.pi * t / (BAR / SR))))
        ph = 2.0 * np.pi * np.cumsum(f_curve) / SR
        horn = 0.55 * np.sin(0.5 * ph) + sum(np.sin(ph * k) / (k ** 0.95) for k in range(1, 11))
        horn_shaped = eq(drive(horn / 2.4, 2.0), ('low', 1350.0), ('low', 1900.0), ('high', 170.0), ('peak', 540.0, 1.0, 3.0))
        horn_env = bend(sec_s, (0.0, 0.0), (0.48, 1.0), (sec_s - 0.55, 0.94), (sec_s, 0.0))
        siren_buf.put(bar * 16, horn_shaped * horn_env, gain=0.52, where=pan_pos)

        # Beneath the sirens: sparse ice-cold FM pulse so the siren dominates the dark cavern
        for s in range(0, 32, 4):
            p_note = icy_fm_stab(hz(36 if s % 16 != 12 else 37), 0.13, mod_ratio=2.0, mod_index=2.1, bright_cut=1350.0, seed=900 + s)
            fm_buf.put(bar * 16 + s, p_note, gain=0.18, where=-pan_pos * 0.45)

    # 4. Dark filtered noise suction risers into climax (Bar 14 & Bar 30)
    for bar in (14, 30):
        sec_r = 2.0 * BAR / SR
        riser = sweep(noise(745 + bar, sec_r), np.geomspace(220.0, 1400.0, 16), np.geomspace(850.0, 4800.0, 16))
        riser *= bend(sec_r, (0.0, 0.0), (sec_r * 0.72, 0.34), (sec_r - 0.03, 1.0), (sec_r, 0.0))
        siren_buf.put(bar * 16, riser, gain=0.26, where=0.0)

    # Apply dark ping-pong tape delay to the icy FM stabs, then duck everything gently on kicks
    fm_delayed = dark_tape_delay(fm_buf.x, delay_steps=3.0, feedback=0.42, wet=0.36, cutoff=1450.0)
    beats = [b * 4 for b in range(bars * 4)]
    lead_ducked = (fm_delayed + brass_buf.x * 0.92) * ducked(bars, beats, depth=0.42, back=0.12) + siren_buf.x
    return dark_hall(lead_ducked, wet=0.30, t60=2.0, low=150.0, high=2600.0, seed=49)


# ---------------------------------------------------------------------------
# Spectral Balancing, Mastering & EKON Game-State Preview Rendering
# ---------------------------------------------------------------------------

# Energy balance across 5 bands: (30-120, 120-400, 400-1500, 1500-5000, 5000-14000 Hz)
# Deliberately darker/heavier than pop synthwave — leaves 1.8k-5k spacious for EKON desk SFX!
STEM_SPECS = {
    'air':   (make_air,   -23.2, (-3.5, -3.5, -8.5, -20.0, -34.0)),
    'pulse': (make_pulse, -19.0, (-3.5, -4.5, -8.0, -15.5, -23.0)),
    'drums': (make_drums, -15.5, (-3.5, -5.5, -8.0, -12.0, -17.5)),
    'lead':  (make_lead,  -17.8, (-5.0, -4.0, -6.5, -12.5, -24.0)),
}


def master_stem(x: np.ndarray, target_lufs: float, balance) -> np.ndarray:
    x = x - x.mean(axis=0)
    if balance is not None:
        x = around(x, lambda y: voice(y, balance, 7.5), lead=1.5)
    # Global dark ceiling rolloff to guarantee zero shrill/bright fatigue
    x = round_eq(x, ('high', 30.0), ('low', 9500.0, 0.707))
    x = x * db(target_lufs - loudness(x, len(x) / SR))
    peak = np.abs(x).max()
    if peak > 0.90:
        x = 0.94 * np.tanh(x / 0.94)
    return x


def tile_to_bars(stem: np.ndarray, target_bars: int) -> np.ndarray:
    n = target_bars * BAR
    reps = int(np.ceil(n / len(stem)))
    return np.tile(stem, (reps, 1))[:n]


def render_game_state_mix(
    stems: dict[str, np.ndarray],
    bars: int,
    gains: dict[str, float],
    lowpass_hz: float | None = None,
    master_lufs: float = -14.5,
) -> np.ndarray:
    """Render an exact simulation of EKON's BgmEngine.ts mix for a specific game state."""
    out = np.zeros((bars * BAR, 2), dtype=np.float64)
    for name, g in gains.items():
        if g > 0.0:
            out += tile_to_bars(stems[name], bars) * g
    if lowpass_hz is not None:
        # Matches BgmEngine.ts BiquadFilterNode(type='lowpass', Q=0.6)
        out = round_eq(out, ('low', lowpass_hz, 0.6))
    # Gentle preview normalization so user can audition every demo comfortably at consistent level
    out = out * db(master_lufs - loudness(out, len(out) / SR))
    peak = np.abs(out).max()
    if peak > 0.92:
        out = 0.94 * np.tanh(out / 0.94)
    return out


def render_showcase(stems: dict[str, np.ndarray]) -> np.ndarray:
    """Render a 40-bar (~76.2s) seamless dynamic progression showcasing all 4 EKON game phases:
      Bar  0- 7 (15.2s): Menu / Country Dossier (air + 0.7*pulse through 820 Hz concrete wall LP)
      Bar  8-15 (15.2s): Battle Tabletop Think  (filter opens, drums fade in at 0.45)
      Bar 16-23 (15.2s): Settle Lever Pull      (drums slam up to 0.85 on beat)
      Bar 24-39 (30.5s): High Tension Crisis    (lead enters with FM stabs, dark brass & sirens)
    """
    total_bars = 40
    n = total_bars * BAR
    t_bar = np.arange(n, dtype=np.float64) / BAR

    def ramp(x, a, b):
        return np.clip((x - a) / max(1e-6, b - a), 0.0, 1.0)

    g_air = np.ones(n)
    g_pulse = 0.70 + 0.30 * ramp(t_bar, 7.6, 8.2)
    g_drums = 0.45 * ramp(t_bar, 7.9, 8.4) + 0.40 * ramp(t_bar, 15.95, 16.05)
    g_lead = 1.00 * ramp(t_bar, 23.8, 24.3)

    # Align lead so bar 24-31 plays Section 1 (Dark Brass + Icy FM) and bar 32-39 plays Section 2 (Crisis Sirens)
    lead_shifted = np.roll(stems['lead'], -16 * BAR, axis=0)

    # Smooth crossfade between 820 Hz menu-muffled version and full open tabletop version at bar 8
    raw = (
        tile_to_bars(stems['air'], total_bars) * g_air[:, None]
        + tile_to_bars(stems['pulse'], total_bars) * g_pulse[:, None]
        + tile_to_bars(stems['drums'], total_bars) * g_drums[:, None]
        + tile_to_bars(lead_shifted, total_bars) * g_lead[:, None]
    )
    muffled = round_eq(raw, ('low', 820.0, 0.6))
    open_mix = ramp(t_bar, 7.5, 8.3)[:, None]
    out = muffled * (1.0 - open_mix) + raw * open_mix
    out = out * db(-14.0 - loudness(out, len(out) / SR))
    peak = np.abs(out).max()
    if peak > 0.92:
        out = 0.94 * np.tanh(out / 0.94)
    return edges(out, 0.05, 0.60)


def encode_mp3(x: np.ndarray, path: str, kbps: int = 128) -> None:
    ringed = np.concatenate([x[-PAD:], x, x[:PAD]], axis=0)
    subprocess.run(
        [FFMPEG, '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-',
         '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-map_metadata', '-1', path],
        input=np.clip(ringed, -1.0, 1.0).astype('<f4').tobytes(),
        check=True,
    )


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument(
        '--preview-dir',
        default=os.path.join(os.path.dirname(__file__), '..', 'bgm_brigador_preview'),
        help='Output directory for standalone WAV demos & stems',
    )
    ap.add_argument(
        '--install-mp3',
        action='store_true',
        help='Also encode and overwrite game/public/assets/audio/music/{air,pulse,drums,lead}.mp3',
    )
    args = ap.parse_args()

    stems_dir = os.path.join(args.preview_dir, 'stems')
    os.makedirs(stems_dir, exist_ok=True)

    stems: dict[str, np.ndarray] = {}
    for name, (make_fn, target_lufs, balance) in STEM_SPECS.items():
        print(f'Synthesizing stem: {name} ...', flush=True)
        raw = make_fn()
        mastered = master_stem(raw, target_lufs, balance)
        stems[name] = mastered
        stem_wav = os.path.join(stems_dir, f'{name}.wav')
        write_wav(stem_wav, mastered)
        print(
            f'  stem {name:6s}  {len(mastered) / SR:6.2f}s  '
            f'LUFS {loudness(mastered, len(mastered) / SR):5.1f}  '
            f'peak {20 * np.log10(max(1e-9, np.abs(mastered).max())):5.1f} dB  -> {stem_wav}',
            flush=True,
        )

    # Render standalone game-state WAV demos (exact match to BgmEngine.ts openness & filter rules)
    demos = [
        (
            '01_菜单与档案室_Menu_Muffled.wav',
            render_game_state_mix(stems, 16, {'air': 1.0, 'pulse': 0.70}, lowpass_hz=820.0, master_lufs=-16.5),
        ),
        (
            '02_战情桌常规思考_Table_Think.wav',
            render_game_state_mix(stems, 32, {'air': 1.0, 'pulse': 1.0, 'drums': 0.45}, lowpass_hz=None, master_lufs=-15.0),
        ),
        (
            '03_拉杆结算推进_Table_Settle.wav',
            render_game_state_mix(stems, 32, {'air': 1.0, 'pulse': 1.0, 'drums': 0.85}, lowpass_hz=None, master_lufs=-14.2),
        ),
        (
            '04_崩盘危机高压_Crisis_HighTension.wav',
            render_game_state_mix(stems, 32, {'air': 1.0, 'pulse': 1.0, 'drums': 0.85, 'lead': 1.0}, lowpass_hz=None, master_lufs=-13.8),
        ),
        (
            '00_全流程动态演进试听_EKON_Brigador_Showcase.wav',
            render_showcase(stems),
        ),
    ]

    for fname, audio in demos:
        out_path = os.path.join(args.preview_dir, fname)
        write_wav(out_path, audio)
        print(
            f'  demo {fname:48s}  {len(audio) / SR:6.2f}s  '
            f'LUFS {loudness(audio, len(audio) / SR):5.1f}  '
            f'peak {20 * np.log10(max(1e-9, np.abs(audio).max())):5.1f} dB',
            flush=True,
        )

    if args.install_mp3:
        music_dir = os.path.join(AUDIO, 'music')
        os.makedirs(music_dir, exist_ok=True)
        for name, audio in stems.items():
            mp3_path = os.path.join(music_dir, f'{name}.mp3')
            encode_mp3(audio, mp3_path, kbps=128)
            print(f'  installed MP3: {mp3_path} ({os.path.getsize(mp3_path) / 1024:.0f} KB)', flush=True)


if __name__ == '__main__':
    main()
