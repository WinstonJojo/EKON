"""What every sound of the game is made of: struck metal and wood, friction, thumps, cuts from recordings, and one room.

Only numpy is needed; ffmpeg (EKON_FFMPEG or from PATH) decodes recordings and encodes music. Used by build_sfx.py,
build_music.py and build_film_sound.py. All signals are float arrays at 44.1 kHz, mono (n) or stereo (n, 2).
"""

import os
import shutil
import subprocess
import wave
from functools import lru_cache

import numpy as np

SR = 44100
AUDIO = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'audio')
FFMPEG = os.environ.get('EKON_FFMPEG') or shutil.which('ffmpeg') or '/opt/homebrew/bin/ffmpeg'


def dice(seed):
    return np.random.default_rng(seed)


def samples(sec):
    return int(round(sec * SR))


def clock(sec):
    return np.arange(samples(sec)) / SR


def db(value):
    return 10 ** (value / 20)


# --- putting things together -----------------------------------------------------------------------------------------

def mix(sec, *parts):
    """Lays (start, signal[, gain]) on a track of `sec` seconds; stereo as soon as one part is."""
    stereo = any(part[1].ndim == 2 for part in parts)
    out = np.zeros((samples(sec), 2) if stereo else samples(sec))
    for part in parts:
        start, signal = part[0], part[1]
        gain = part[2] if len(part) > 2 else 1.0
        if stereo and signal.ndim == 1:
            signal = np.stack([signal, signal], 1)
        at = samples(start)
        if at < 0:
            signal, at = signal[-at:], 0
        n = min(len(signal), len(out) - at)
        if n > 0:
            out[at:at + n] += signal[:n] * gain
    return out


def edges(x, fade_in=0.0004, fade_out=0.012):
    y = x.copy()
    a, b = min(len(y), max(1, samples(fade_in))), min(len(y), max(1, samples(fade_out)))
    up, down = np.sin(np.linspace(0, np.pi / 2, a)) ** 2, np.cos(np.linspace(0, np.pi / 2, b)) ** 2
    if y.ndim == 2:
        up, down = up[:, None], down[:, None]
    y[:a] *= up
    y[len(y) - b:] *= down
    return y


def fall(n, t60, hold=0.0):
    """Exponential decay by 60 dB in `t60` seconds, after `hold`."""
    t = np.maximum(0, np.arange(n) / SR - hold)
    return np.exp(-6.908 * t / t60)


def bend(sec, *points):
    """Envelope through (time, value) points with rounded corners."""
    t = clock(sec)
    times, values = zip(*points)
    y = np.interp(t, times, values)
    k = max(3, samples(min(0.004, sec / 20)))
    return np.convolve(np.pad(y, k, mode='edge'), np.hanning(k) / np.hanning(k).sum(), 'same')[k:-k]


def pan(x, where):
    angle = (where + 1) * np.pi / 4
    return np.stack([x * np.cos(angle), x * np.sin(angle)], 1) * np.sqrt(2) * 0.85


# --- filters ---------------------------------------------------------------------------------------------------------

def _fast(n):
    for size in (2 ** np.arange(8, 27)):
        for small in (size // 8 * 5, size // 4 * 3, size // 8 * 7, size):
            if small >= n and small % 2 == 0:
                return int(small)
    return n


def _response(kind, f, freq, q, gain):
    w0 = 2 * np.pi * min(freq, SR * 0.49) / SR
    c, alpha = np.cos(w0), np.sin(w0) / (2 * q)
    amp = 10 ** (gain / 40)
    if kind == 'low':
        b, a = ((1 - c) / 2, 1 - c, (1 - c) / 2), (1 + alpha, -2 * c, 1 - alpha)
    elif kind == 'high':
        b, a = ((1 + c) / 2, -(1 + c), (1 + c) / 2), (1 + alpha, -2 * c, 1 - alpha)
    elif kind == 'band':
        b, a = (alpha, 0, -alpha), (1 + alpha, -2 * c, 1 - alpha)
    elif kind == 'peak':
        b, a = (1 + alpha * amp, -2 * c, 1 - alpha * amp), (1 + alpha / amp, -2 * c, 1 - alpha / amp)
    elif kind in ('lowshelf', 'highshelf'):
        s = 1 if kind == 'lowshelf' else -1
        r = 2 * np.sqrt(amp) * alpha
        b = (amp * ((amp + 1) - s * (amp - 1) * c + r), s * 2 * amp * ((amp - 1) - s * (amp + 1) * c),
             amp * ((amp + 1) - s * (amp - 1) * c - r))
        a = ((amp + 1) + s * (amp - 1) * c + r, -s * 2 * ((amp - 1) + s * (amp + 1) * c),
             (amp + 1) + s * (amp - 1) * c - r)
    else:
        raise ValueError(kind)
    z = np.exp(-2j * np.pi * f / SR)
    return (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)


def eq(x, *stages):
    """Chain of (kind, frequency[, q[, gain dB]]) filters."""
    if x.ndim == 2:
        return np.stack([eq(x[:, 0], *stages), eq(x[:, 1], *stages)], 1)
    size = _fast(len(x) + samples(0.25))
    f = np.fft.rfftfreq(size, 1 / SR)
    h = np.ones(len(f), complex)
    for stage in stages:
        kind, freq = stage[0], stage[1]
        h *= _response(kind, f, freq, stage[2] if len(stage) > 2 else 0.707, stage[3] if len(stage) > 3 else 0)
    return np.fft.irfft(np.fft.rfft(x, size) * h, size)[:len(x)]


def sweep(x, low, high, order=2):
    """Band-pass whose edges move: `low` and `high` are arrays or numbers in Hz along the sound."""
    size, hop = 1024, 128
    window = np.sin(np.pi * (np.arange(size) + 0.5) / size)
    padded = np.pad(x, (size, size + hop))
    count = (len(padded) - size) // hop
    frames = np.lib.stride_tricks.sliding_window_view(padded, size)[::hop][:count] * window
    at = np.clip((np.arange(count) * hop - size // 2) / max(1, len(x)), 0, 1)
    pick = lambda v: np.interp(at, np.linspace(0, 1, len(v)), v) if np.ndim(v) else np.full(count, float(v))
    f = np.maximum(1.0, np.fft.rfftfreq(size, 1 / SR))[None, :]
    lo, hi = pick(low)[:, None], pick(high)[:, None]
    gain = 1 / np.sqrt(1 + (lo / f) ** (2 * order)) / np.sqrt(1 + (f / hi) ** (2 * order))
    back = np.fft.irfft(np.fft.rfft(frames, axis=1) * gain, size, axis=1) * window
    out = np.zeros(len(padded))
    for i in range(count):
        out[i * hop:i * hop + size] += back[i]
    return out[size:size + len(x)] * hop * 2 / size


def drive(x, amount, bias=0.0):
    """Soft saturation, four times oversampled so that it stays free of digital grit."""
    if x.ndim == 2:
        return np.stack([drive(x[:, 0], amount, bias), drive(x[:, 1], amount, bias)], 1)
    n = _fast(len(x))
    spectrum = np.fft.rfft(x, n)
    wide = np.zeros(n * 2 + 1, complex)
    wide[:len(spectrum)] = spectrum
    big = np.fft.irfft(wide, n * 4) * 4
    big = np.tanh(big * amount + bias) - np.tanh(bias)
    return np.fft.irfft(np.fft.rfft(big)[:n // 2 + 1] / 4, n)[:len(x)] / np.tanh(amount)


BANDS = ((30, 120), (120, 400), (400, 1500), (1500, 5000), (5000, 14000))
CENTRES = (60, 219, 775, 2739, 8367)


def voice(x, levels, reach=9.0):
    """Shifts the balance of five bands (lows, body, mids, presence, air) towards `levels` in dB, by `reach` dB at most.

    What makes an impact real is that all of it is there; the lows alone are a thud from next door, and small speakers lose them.
    """
    n = _fast(len(x) + samples(0.1))
    f = np.fft.rfftfreq(n, 1 / SR)
    power = np.abs(np.fft.rfft(x, n, axis=0)) ** 2
    power = power if x.ndim == 1 else power.sum(1)
    want = np.asarray(levels, float) - 10 * np.log10((10 ** (np.asarray(levels, float) / 10)).sum())
    where, gain = np.log(np.maximum(f, 20)), np.zeros(5)
    for _ in range(12):
        shaped = power * 10 ** (np.interp(where, np.log(CENTRES), gain) / 10)
        now = np.array([shaped[(f >= a) & (f < b)].sum() for a, b in BANDS])
        gain = np.clip(gain + 0.6 * (want - 10 * np.log10(now / now.sum() + 1e-9)), -reach * 1.6, reach)
    magnitude = np.interp(where, np.log(CENTRES), gain) / 20 * np.log(10)
    cepstrum = np.fft.irfft(magnitude, n)  # minimum phase: nothing sounds before the contact
    cepstrum[1:n // 2] *= 2
    cepstrum[n // 2 + 1:] = 0
    shape = np.exp(np.fft.rfft(cepstrum))
    return np.fft.irfft(np.fft.rfft(x, n, axis=0) * (shape if x.ndim == 1 else shape[:, None]), n, axis=0)[:len(x)]


def squash(x, threshold=0.3, ratio=4.0, attack=0.003, release=0.09):
    """Compressor; the level is followed in steps of 32 samples."""
    hop = 32
    level = np.abs(x) if x.ndim == 1 else np.abs(x).max(1)
    count = -(-len(level) // hop)
    peaks = np.pad(level, (0, count * hop - len(level))).reshape(count, hop).max(1)
    a, r = np.exp(-hop / (attack * SR)), np.exp(-hop / (release * SR))
    follow, state = np.empty(count), 0.0
    for i, peak in enumerate(peaks):
        k = a if peak > state else r
        state = k * state + (1 - k) * peak
        follow[i] = state
    gain = np.where(follow > threshold, (np.maximum(follow, 1e-9) / threshold) ** (1 / ratio - 1), 1.0)
    curve = np.interp(np.arange(len(level)), np.arange(count) * hop, gain)
    return x * (curve if x.ndim == 1 else curve[:, None])


# --- sources ---------------------------------------------------------------------------------------------------------

def noise(seed, sec, tilt=0.0):
    """White noise, or tilted by `tilt` dB per octave around 1 kHz."""
    x = dice(seed).standard_normal(samples(sec))
    if tilt:
        f = np.maximum(20.0, np.fft.rfftfreq(len(x), 1 / SR))
        x = np.fft.irfft(np.fft.rfft(x) * (f / 1000) ** (tilt / 6.02), len(x))
    return x / 3.2


def thump(sec, high, low, slide, t60, amount=1.5):
    """The low end of an impact: a tone that drops from `high` to `low` Hz with time constant `slide`."""
    t = clock(sec)
    freq = low + (high - low) * np.exp(-t / slide)
    x = np.sin(2 * np.pi * np.cumsum(freq) / SR) * fall(len(t), t60)
    return edges(drive(x, amount), 0.0008, min(0.03, sec / 4))


def ring(freqs, gains, t60s, sec, seed=0, contact=0.0004):
    """Resonances set off by one contact of `contact` seconds: the shorter, the harder and brighter."""
    t = clock(sec)
    freqs, gains, t60s = (np.atleast_1d(np.asarray(v, float)) for v in (freqs, gains, t60s))
    keep = freqs < SR * 0.45
    phase = dice(seed).uniform(-0.6, 0.6, len(freqs))
    y = np.zeros(len(t))
    for f, g, d, p in zip(freqs[keep], gains[keep], t60s[keep], phase[keep]):
        y += g * np.sin(2 * np.pi * f * t + p) * np.exp(-6.908 * t / d)
    k = max(2, samples(contact))
    push = np.sin(np.pi * (np.arange(k) + 0.5) / k)
    size = _fast(len(y) + k)
    return np.fft.irfft(np.fft.rfft(y, size) * np.fft.rfft(push / push.sum(), size), size)[:len(y)]


def plate(seed, size, sec, t60, bright=0.7, damping=3500.0, contact=0.0003, count=70, ratio=None):
    """A sheet or block of metal whose lowest mode is at `size` Hz."""
    r = dice(seed)
    ratio = ratio or r.uniform(1.25, 1.9)
    m, n = np.meshgrid(np.arange(1, 22), np.arange(1, 22))
    f = np.sort((m.ravel() ** 2 + (n.ravel() * ratio) ** 2) / (1 + ratio ** 2))[:count] * size
    f = f * r.uniform(0.985, 1.015, len(f))
    gains = r.uniform(0.25, 1.0, len(f)) * (f / size) ** (bright - 1.0)
    return ring(f, gains, t60 / (1 + (f / damping) ** 1.25), sec, seed + 1, contact)


def rod(seed, pitch, sec, t60, bright=0.8, damping=6000.0, contact=0.0002, bent=0.01):
    """A bar, bolt or key: few resonances, far apart."""
    r = dice(seed)
    f = pitch * np.array([1, 2.756, 5.404, 8.933, 13.34, 18.64, 24.8]) * r.uniform(1 - bent, 1 + bent, 7)
    side = f * r.uniform(1.01, 1.035, 7)
    f = np.concatenate([f, side])
    gains = np.concatenate([np.ones(7), r.uniform(0.3, 0.7, 7)]) * (f / pitch) ** (bright - 1)
    return ring(f, gains, t60 / (1 + (f / damping) ** 1.1), sec, seed + 1, contact)


def desk(seed, sec=0.3, hardness=0.5, t60=0.12):
    """The table itself: heavy, damped planks on iron. `hardness` 0…1 is what hits it."""
    r = dice(seed)
    f = np.array([74, 103, 141, 188, 246, 318, 405, 540, 720, 990, 1420, 2100]) * r.uniform(0.95, 1.06, 12)
    gains = np.array([1, 0.95, 0.85, 0.7, 0.62, 0.5, 0.42, 0.34, 0.26, 0.2, 0.15, 0.1]) * r.uniform(0.7, 1.2, 12)
    gains = gains * (f / 100) ** (hardness - 0.5)
    return ring(f, gains, t60 * (f / 100) ** -0.35, sec, seed + 1, 0.0036 - 0.0032 * hardness)


def click(seed, sec=0.006, low=1200.0, high=9000.0):
    x = noise(seed, sec) * fall(samples(sec), sec * 0.9)
    return eq(x, ('high', low), ('low', high))


def grains(seed, sec, rate, body, jitter=0.6, envelope=None):
    """Friction as what it is: many small contacts. `body` is one of them; `rate` per second, a number or an array."""
    r = dice(seed)
    out = np.zeros(samples(sec) + len(body))
    t = 0.0
    while t < sec:
        u = t / sec
        now = np.interp(u, np.linspace(0, 1, len(rate)), rate) if np.ndim(rate) else rate
        level = r.uniform(0.35, 1.0) * (np.interp(u, np.linspace(0, 1, len(envelope)), envelope) if envelope is not None else 1)
        at = samples(t)
        out[at:at + len(body)] += body * level * r.choice((-1, 1))
        t += r.uniform(1 - jitter, 1 + jitter) / now
    return out[:samples(sec)]


def bounces(seed, first, shrink, count):
    """Times and strengths of something that rattles to rest."""
    r, t, gap, level, out = dice(seed), 0.0, first, 1.0, []
    for _ in range(count):
        out.append((t, level))
        t += gap * r.uniform(0.8, 1.2)
        gap *= shrink
        level *= shrink * r.uniform(0.75, 1.0)
    return out


def rattle(seed, first, shrink, count, make, sec):
    return mix(sec, *((t, make(seed + i), level) for i, (t, level) in enumerate(bounces(seed, first, shrink, count))))


# --- recordings ------------------------------------------------------------------------------------------------------

@lru_cache(maxsize=None)
def tape(name):
    raw = subprocess.run([FFMPEG, '-v', 'error', '-i', os.path.join(AUDIO, name), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def cut(name, start, end, fade_in=0.0006, fade_out=0.02):
    """A piece of one of the project's recordings, at full level."""
    x = edges(tape(name)[samples(start):samples(end)], fade_in, fade_out)
    return x / max(1e-6, np.abs(x).max())


STRIKES = {
    # metal
    'latch': ('theme_vault_lock.wav', 0.012, 0.115), 'bolt': ('theme_vault_lock.wav', 0.600, 0.765),
    'catch': ('theme_atm_freeze.wav', 1.314, 1.486), 'shut': ('theme_atm_freeze.wav', 1.485, 1.724),
    'door': ('theme_vault_lock.wav', 1.384, 1.650), 'iron': ('theme_vault_lock.wav', 1.650, 2.75), 'iron2': ('theme_atm_freeze.wav', 1.720, 2.8),
    'press': ('theme_printing_press.wav', 1.604, 2.25), 'press2': ('theme_printing_press.wav', 1.035, 1.50),
    # keys and small switches
    'key1': ('theme_vault_lock.wav', 0.240, 0.335), 'key2': ('theme_vault_lock.wav', 0.344, 0.430), 'key3': ('theme_vault_lock.wav', 0.431, 0.545),
    'key4': ('theme_atm_freeze.wav', 0.028, 0.145), 'key5': ('theme_policy_decree.wav', 0.205, 0.286), 'key6': ('theme_policy_decree.wav', 0.449, 0.550),
    # wood and board
    'wood': ('sfx_stamp_slam.wav', 0.002, 0.34), 'book': ('theme_policy_decree.wav', 1.655, 2.0), 'board': ('sfx_card_deploy.wav', 0.170, 0.34),
    # cards
    'card1': ('sfx_cardPlace2.wav', 0.184, 0.262), 'card2': ('sfx_cardPlace3.wav', 0.441, 0.522), 'card3': ('sfx_cardSlide4.wav', 0.099, 0.175),
    'card4': ('sfx_cardSlide1.wav', 0.144, 0.222), 'card5': ('sfx_cardShove1.wav', 0.106, 0.185),
}


@lru_cache(maxsize=None)
def _strike(name, early):
    file, start, end = STRIKES[name]
    x = tape(file)[samples(start):samples(end)]
    k = samples(0.0012)
    level = np.sqrt(np.convolve(x ** 2, np.ones(k) / k, 'same'))
    top = int(np.argmax(level[:samples(0.06)]))
    x = edges(x[max(0, top - samples(early)):], 0.0004, min(0.12, (end - start) * 0.45))
    return x / np.abs(x).max()


def strike(name, rate=1.0, early=0.0035):
    """One recorded contact, trimmed so that it peaks `early` seconds after its start; `rate` makes it smaller or bigger"""
    return speed(_strike(name, early), rate) if rate != 1 else _strike(name, early).copy()


def speed(x, rate):
    """Plays it faster and higher (> 1) or slower and lower."""
    n = int(len(x) / rate)
    return np.interp(np.arange(n) * rate, np.arange(len(x)), x)


def stretch(x, factor, size=2048, seed=0):
    """Longer or shorter at the same pitch, for noise-like material."""
    r = dice(seed)
    hop = size // 4
    window = np.hanning(size)
    n = int(len(x) * factor)
    src = np.pad(x, (size, size))
    out = np.zeros(n + size)
    for i in range(0, n, hop):
        at = int(i / factor + r.uniform(-0.25, 0.25) * size) + size // 2
        at = min(max(0, at), len(src) - size)
        out[i:i + size] += src[at:at + size] * window
    return out[size // 2:size // 2 + n] / 1.5


# --- the room --------------------------------------------------------------------------------------------------------

@lru_cache(maxsize=None)
def room_impulse(seed=7, t60=0.62, sec=0.95):
    """A concrete cellar with a table, shelves and a low ceiling: short, dense, a little boxy. Stereo, without direct sound."""
    t = clock(sec)
    out = []
    for side in range(2):
        r = dice(seed + side)
        x = np.zeros(len(t))
        for i, delay in enumerate((5.3, 8.1, 11.9, 14.6, 19.3, 23.7, 28.2, 34.9, 41.3)):
            x[samples((delay + r.uniform(-1.1, 1.1)) / 1000)] += r.choice((-1, 1)) * 0.62 * 0.86 ** i
        x = eq(x, ('low', 5200), ('high', 140))
        tail = r.standard_normal(len(t)) * (1 - np.exp(-t / 0.018))
        bands = ((60, 180, 1.12, 0.85), (180, 700, 1.0, 1.0), (700, 2600, 0.8, 0.72), (2600, 8000, 0.5, 0.4))
        for low, high, length, level in bands:
            x += eq(tail, ('high', low), ('high', low), ('low', high), ('low', high)) * fall(len(t), t60 * length) * level * 0.125
        out.append(x)
    y = edges(np.stack(out, 1), 0.0001, 0.12)
    return y / np.sqrt((y ** 2).sum() / 2)


def convolve(x, impulse):
    n = _fast(len(x) + len(impulse))
    one = lambda a, b: np.fft.irfft(np.fft.rfft(a, n) * np.fft.rfft(b, n), n)[:len(x) + len(impulse) - 1]
    left, right = (x, x) if x.ndim == 1 else (x[:, 0], x[:, 1])
    return np.stack([one(left, impulse[:, 0]), one(right, impulse[:, 1])], 1)


def in_room(x, wet=0.25, tail=True):
    """Dry sound plus the room, stereo."""
    y = convolve(x, room_impulse()) * wet
    dry = x if x.ndim == 2 else np.stack([x, x], 1)
    y[:len(dry)] += dry
    return y if tail else y[:len(dry)]


# --- measuring and writing -------------------------------------------------------------------------------------------

def loudness(x, window=0.1):
    """Loudest `window` seconds in LUFS-like units: K weighting, less the lows that a laptop does not play."""
    y = eq(x, ('highshelf', 1682, 0.707, 4.0), ('high', 90, 0.6))
    power = (y ** 2) if y.ndim == 1 else (y ** 2).sum(1)
    n = min(len(power), samples(window))
    sums = np.concatenate([[0], np.cumsum(power)])
    return -0.691 + 10 * np.log10((sums[n:] - sums[:-n]).max() / samples(window) + 1e-12)


def finish(x, loud, peak=-1.0, cut_low=30.0):
    """Removes what is below hearing, sets the loudness, and rounds off peaks that stick out."""
    y = eq(x, ('high', cut_low))
    y = y * db(loud - loudness(y))
    top = db(peak)
    if np.abs(y).max() > top * 0.8:
        y = top * np.tanh(y / top)
    return edges(y, 0.0003, min(0.02, len(y) / SR / 6))


def write_wav(path, x):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = np.clip(x, -1, 1)
    data = (data * 32767 + dice(1).uniform(-0.5, 0.5, data.shape)).round().astype('<i2')
    with wave.open(path, 'wb') as f:
        f.setnchannels(1 if x.ndim == 1 else 2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(data.tobytes())


def write_flac(path, x):
    """The same samples as `write_wav`, in two thirds of the space"""
    bare = os.path.splitext(path)[0] + '.tmp.wav'
    write_wav(bare, x)
    subprocess.run([FFMPEG, '-v', 'error', '-y', '-i', bare, '-c:a', 'flac', '-compression_level', '12', path], check=True)
    os.remove(bare)
