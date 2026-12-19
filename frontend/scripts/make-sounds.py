"""Generates Azam's original notification tones, UI sound effects and Pro ambient loops
(all synthesized here: no samples, no licences).

Run from the frontend folder:
    python scripts/make-sounds.py            # everything
    python scripts/make-sounds.py free       # original tones + UI effects (44.1 kHz WAV)
    python scripts/make-sounds.py premium    # Pro tones (22.05 kHz WAV) + Pro ambient loops (IMA ADPCM WAV)
    python scripts/make-sounds.py premium --out some/dir
Pro ambients are encoded to mono IMA ADPCM WAV (22.05 kHz) with ffmpeg: set FFMPEG=<path> if it is not on PATH.
Deterministic: fixed seeds (the original sounds keep their original seed and output).
"""
import argparse
import os
import shutil
import subprocess
import tempfile
import wave

import numpy as np

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'audio')
rng = np.random.default_rng(7)


def t(seconds):
    return np.arange(int(SR * seconds)) / SR


def bell(freq, seconds, decay=2.2, partials=((1, 1.0), (2.01, 0.32), (2.76, 0.18), (5.4, 0.06)), attack=0.004):
    """Soft struck bell: a few slightly inharmonic partials, each fading faster the higher it is."""
    x = t(seconds)
    out = np.zeros_like(x)
    for ratio, amp in partials:
        out += amp * np.sin(2 * np.pi * freq * ratio * x) * np.exp(-x * decay * (0.6 + ratio * 0.4))
    env = np.minimum(1, x / attack)
    return out * env


def place(track, sound, at):
    start = int(at * SR)
    end = min(len(track), start + len(sound))
    track[start:end] += sound[: end - start]


def finish(track, peak_db, fade=0.03):
    n = int(fade * SR)
    track[-n:] *= np.linspace(1, 0, n)
    track[:64] *= np.linspace(0, 1, 64)
    peak = np.max(np.abs(track)) or 1
    return track / peak * (10 ** (peak_db / 20))


def soft_lowpass(x, alpha=0.25):
    y = np.zeros_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc += alpha * (v - acc)
        y[i] = acc
    return y


def write_wav(path, data, rate):
    pcm = np.clip(data, -1, 1)
    with wave.open(path, 'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes((pcm * 32767).astype('<i2').tobytes())


def write(name, data, rate=SR):
    write_wav(os.path.join(OUT, name), data, rate)
    print(f'{name}: {len(data) / rate:.2f}s')


def note(name):
    names = {'C': -9, 'D': -7, 'E': -5, 'F': -4, 'G': -2, 'A': 0, 'B': 2}
    base = names[name[0]] + (1 if '#' in name else 0)
    octave = int(name[-1])
    return 440 * 2 ** ((base + (octave - 4) * 12) / 12)


# --- Notification tones (gentle, 1.6-2.6 s) ---------------------------------------
def tone_soft():  # "Lembut": two calm bell notes, a fifth apart
    track = np.zeros(int(SR * 2.2))
    place(track, bell(note('D5'), 2.0, decay=2.4) * 0.9, 0.0)
    place(track, bell(note('A5'), 1.8, decay=2.8) * 0.7, 0.34)
    return finish(track, -3)


def tone_chime():  # "Denting": three rising glassy notes
    track = np.zeros(int(SR * 2.4))
    for i, n in enumerate(['E5', 'G#5', 'B5']):
        place(track, bell(note(n), 1.9, decay=2.6, partials=((1, 1), (3.0, 0.12), (4.2, 0.05))) * (0.85 - i * 0.08), i * 0.18)
    return finish(track, -3)


def tone_dawn():  # "Fajar": a warm swell with one soft bell, made for Subuh
    x = t(2.6)
    swell = np.sin(np.pi * np.clip(x / 2.6, 0, 1)) ** 1.6
    pad = sum(a * np.sin(2 * np.pi * note(n) * x + p) for n, a, p in (('D4', 0.5, 0), ('A4', 0.35, 1.1), ('F#4', 0.25, 2.3)))
    pad = soft_lowpass(pad * swell, 0.18)
    track = pad * 0.6
    place(track, bell(note('D6'), 1.6, decay=3.2) * 0.35, 0.9)
    return finish(track, -4)


# --- UI sound effects (short, dry, quiet) -------------------------------------------
def sfx_tap():
    x = t(0.05)
    click = np.sin(2 * np.pi * 1850 * x) * np.exp(-x * 140)
    noise = soft_lowpass(rng.normal(0, 1, len(x)), 0.35) * np.exp(-x * 220) * 0.25
    return finish(click + noise, -10, fade=0.01)


def sfx_success():  # check-in saved: quick upward two-note chime
    track = np.zeros(int(SR * 0.6))
    place(track, bell(note('G5'), 0.5, decay=7, partials=((1, 1), (2.0, 0.2))), 0.0)
    place(track, bell(note('D6'), 0.5, decay=7, partials=((1, 1), (2.0, 0.2))) * 0.8, 0.09)
    return finish(track, -7)


def sfx_levelup():  # new level / streak milestone: sparkling arpeggio
    track = np.zeros(int(SR * 1.1))
    for i, n in enumerate(['C5', 'E5', 'G5', 'C6']):
        place(track, bell(note(n), 0.8, decay=4.5, partials=((1, 1), (2.0, 0.25), (3.0, 0.08))) * (0.7 + i * 0.08), i * 0.085)
    return finish(track, -6)


def sfx_soft_lock():  # blocker pause appears: low, calm thud + tone
    x = t(0.5)
    body = np.sin(2 * np.pi * note('A3') * x) * np.exp(-x * 9)
    return finish(body + bell(note('E5'), 0.5, decay=8) * 0.25, -8)


# =====================================================================================
# Pro sounds. Everything below is shaped in the frequency domain (numpy FFT), which keeps the
# long ambient loops fast to render and makes them periodic by construction.
# =====================================================================================
AMB_SR = 44100
TONE_SR = 22050  # Pro notification tones: small enough for res/raw (< 250 KB each).
LOOP_FRAME = 1024  # Loop lengths are whole 1024-sample frames (they were AAC frames); kept so the loops stay the same.
ADPCM_SR = 22050
ADPCM_BLOCK = 256  # bytes per mono IMA ADPCM block (ffmpeg wants a power of two)
ADPCM_FRAMES = (ADPCM_BLOCK - 4) * 2 + 1  # 505 samples per block


def spectrum_freqs(n, sr):
    return np.fft.rfftfreq(n, 1 / sr)


def lowpass(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order))


def highpass(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-6)) ** (2 * order))


def band(lo, hi, order=2):
    lp, hp = lowpass(hi, order), highpass(lo, order)
    return lambda f: lp(f) * hp(f)


def tilt(db_per_octave, ref=1000):
    """Spectral slope: -3 dB/octave is pink noise, -6 dB/octave is brown."""
    return lambda f: (np.maximum(f, 20) / ref) ** (db_per_octave / 6.0206)


def combine(*gains):
    return lambda f: np.prod([g(f) for g in gains], axis=0)


def rms(x):
    return float(np.sqrt(np.mean(x ** 2)))


def filt(x, gain, sr=AMB_SR):
    """Zero-phase filter by multiplying the spectrum. It is circular, which is exactly right for a loop
    (and harmless for a one-shot that starts and ends in silence)."""
    return np.fft.irfft(np.fft.rfft(x) * gain(spectrum_freqs(len(x), sr)), len(x))


def shaped_noise(n, gain, rng, sr=AMB_SR):
    """n samples of noise with the magnitude spectrum gain(f), unit RMS. Built in the frequency domain,
    so it repeats seamlessly: the last sample flows straight into the first."""
    f = spectrum_freqs(n, sr)
    spec = (rng.normal(size=f.size) + 1j * rng.normal(size=f.size)) * gain(f)
    spec[0] = 0
    x = np.fft.irfft(spec, n)
    return x / (rms(x) or 1)


def drift(n, cycles, rng):
    """Smooth random curve in [-1, 1] made of at most `cycles` slow waves per loop (repeats exactly)."""
    spec = np.zeros(n // 2 + 1, complex)
    k = np.arange(1, cycles + 1)
    spec[1:cycles + 1] = (rng.normal(size=cycles) + 1j * rng.normal(size=cycles)) / k
    x = np.fft.irfft(spec, n)
    return x / (np.max(np.abs(x)) or 1)


def smoothstep(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def place_wrap(track, sound, at):
    """Adds `sound` at sample `at`; anything that runs past the end continues at the start (loop-safe)."""
    n = len(track)
    at = int(at) % n
    head = min(len(sound), n - at)
    track[at:at + head] += sound[:head]
    rest = sound[head:]
    while len(rest):
        take = min(len(rest), n)
        track[:take] += rest[:take]
        rest = rest[take:]


def space(x, seconds, wet, rng, damp=4000, predelay=0.02, sr=AMB_SR):
    """Soft open-air reverb: circular convolution with a decaying noise tail. In a loop the tail of the
    last seconds wraps into the head, just as it would if the recording had kept going."""
    n = len(x)
    length = min(int(seconds * sr), n - int(predelay * sr))
    tt = np.arange(length) / sr
    ir = np.zeros(n)
    start = int(predelay * sr)
    ir[start:start + length] = rng.normal(size=length) * np.exp(-tt * 6.9 / seconds)
    tail = np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(ir) * lowpass(damp)(spectrum_freqs(n, sr)), n)
    tail *= rms(x) / (rms(tail) or 1)
    return x * (1 - wet) + tail * wet


def _biquad(b, a, w):
    z = np.exp(-1j * w)
    return (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)


def k_weighting(f, sr):
    """Magnitude of the ITU-R BS.1770 K-weighting filter (head shelf + RLB high pass)."""
    w = 2 * np.pi * f / sr
    a_ = 10 ** (3.999843853973347 / 40)
    w0 = 2 * np.pi * 1681.974450955533 / sr
    c, r = np.cos(w0), 2 * np.sqrt(a_) * np.sin(w0) / (2 * 0.7071752369554193)
    shelf = _biquad((a_ * ((a_ + 1) + (a_ - 1) * c + r), -2 * a_ * ((a_ - 1) + (a_ + 1) * c), a_ * ((a_ + 1) + (a_ - 1) * c - r)),
                    ((a_ + 1) - (a_ - 1) * c + r, 2 * ((a_ - 1) - (a_ + 1) * c), (a_ + 1) - (a_ - 1) * c - r), w)
    w0 = 2 * np.pi * 38.13547087613982 / sr
    c, alpha = np.cos(w0), np.sin(w0) / (2 * 0.5003270373253953)
    high = _biquad(((1 + c) / 2, -(1 + c), (1 + c) / 2), (1 + alpha, -2 * c, 1 - alpha), w)
    return np.abs(shelf * high)


def smooth_len(n):
    """Smallest length >= n with no prime factor above 7 (FFT sizes like that are fast)."""
    while True:
        m = n
        for p in (2, 3, 5, 7):
            while m % p == 0:
                m //= p
        if m == 1:
            return n
        n += 1


def loudness(x, sr):
    """Integrated loudness in LUFS (BS.1770: K-weighting, 400 ms blocks, -70 LUFS and -10 LU gates)."""
    y = filt(np.pad(x, (0, smooth_len(len(x) + int(0.5 * sr)) - len(x))), lambda f: k_weighting(f, sr), sr)[:len(x)]
    block, step = int(0.4 * sr), int(0.1 * sr)
    if len(y) < block:
        y = np.pad(y, (0, block - len(y)))
    sq = np.concatenate(([0.0], np.cumsum(y * y)))
    starts = np.arange(0, len(y) - block + 1, step)
    power = (sq[starts + block] - sq[starts]) / block
    power = power[-0.691 + 10 * np.log10(np.maximum(power, 1e-15)) > -70]
    gate = -0.691 + 10 * np.log10(np.mean(power)) - 10
    power = power[-0.691 + 10 * np.log10(power) > gate]
    return -0.691 + 10 * np.log10(np.mean(power))


def soft_ceiling(x, ceiling_db):
    """Leaves everything below 60 % of the ceiling untouched and rounds the rare peaks above it."""
    ceiling = 10 ** (ceiling_db / 20)
    knee = ceiling * 0.6
    out = x.copy()
    over = np.abs(x) > knee
    out[over] = np.sign(x[over]) * (knee + (ceiling - knee) * np.tanh((np.abs(x[over]) - knee) / (ceiling - knee)))
    return out


def master(x, lufs, sr, ceiling_db=-3.0):
    x = x - np.mean(x)
    for _ in range(3):
        x = soft_ceiling(x * 10 ** ((lufs - loudness(x, sr)) / 20), ceiling_db)
    return x


# --- Pro ambient loops (seamless, ~20-30 s, calm enough to sit under recitation) -------------
# Every layer is periodic: noise is shaped in the frequency domain, slow movements complete whole
# cycles per loop, events that run past the end wrap to the start and the reverb is circular. So the
# loop needs no crossfade: sample N-1 continues into sample 0 exactly as sample k continues into k+1.
def loop_len(seconds):
    """About `seconds` long, a whole number of 1024-sample frames, and an FFT-friendly size."""
    return smooth_len(int(round(seconds * AMB_SR / LOOP_FRAME))) * LOOP_FRAME


def rain_bed(n, rng, density=420, near_drops=18):
    """Soft rain: a granular hiss of many tiny drops, plus a few closer drops on a puddle."""
    hits = np.zeros(n)
    count = int(density * n / AMB_SR)
    np.add.at(hits, rng.integers(0, n, count), rng.lognormal(0, 0.55, count))
    kernel = np.zeros(n)
    k_len = int(0.03 * AMB_SR)
    kernel[:k_len] = np.exp(-np.arange(k_len) / (0.0045 * AMB_SR))
    grain = np.fft.irfft(np.fft.rfft(hits) * np.fft.rfft(kernel), n)  # circular, so still periodic
    grain /= np.mean(grain) or 1
    hiss = shaped_noise(n, combine(band(380, 7000), tilt(-2.5)), rng)
    patter = hiss * (0.55 + 0.45 * grain)
    near = np.zeros(n)
    for _ in range(int(near_drops * n / AMB_SR)):
        tau = rng.uniform(0.003, 0.008)
        tt = np.arange(int(tau * 6 * AMB_SR)) / AMB_SR
        freq = rng.uniform(1700, 3600) * (1 + 0.3 * tt / tt[-1])  # a small upward "plink" (bubble)
        drop = np.sin(2 * np.pi * np.cumsum(freq) / AMB_SR) * np.exp(-tt / tau) * np.minimum(1, tt / 0.0006)
        place_wrap(near, drop * rng.lognormal(-0.4, 0.45), rng.integers(0, n))
    near /= rms(near) or 1
    bed = filt(patter + 0.22 * near, combine(band(300, 6000), lowpass(4500, 1)))
    return bed * (1 + 0.12 * drift(n, 3, rng))


def rumble(seconds, rng, rolls):
    """Distant thunder: a few overlapping low rolls that swell in and die away (no sharp crack)."""
    length = int(seconds * AMB_SR)
    tt = np.arange(length) / AMB_SR
    body = shaped_noise(length, combine(band(45, 180), tilt(-3)), rng)
    roll = shaped_noise(length, combine(band(110, 480), tilt(-3)), rng)
    grumble = np.exp(0.35 * shaped_noise(length, band(1.5, 9), rng))
    env = np.zeros(length)
    at = rng.uniform(0.05, 0.3)
    for i in range(rolls):
        rise, fall = rng.uniform(0.15, 0.4), rng.uniform(0.5, 1.2) * (1.9 if i == rolls - 1 else 1)
        u = np.clip(tt - at, 0, None)
        env += rng.uniform(0.6, 1.0) * 0.88 ** i * (1 - np.exp(-u / rise)) * np.exp(-u / fall)
        at += rng.uniform(0.35, 1.0)
    env *= np.clip((length - np.arange(length)) / (0.8 * AMB_SR), 0, 1)
    return env / env.max() * grumble * (body + 0.5 * roll)


def amb_thunder():  # "Petir": soft rain with low rumbles far away
    rng = np.random.default_rng(1101)
    n = loop_len(28)
    bed = space(rain_bed(n, rng), 0.8, 0.22, rng, damp=5000)
    sky = np.zeros(n)
    for at, seconds, amp, rolls in ((1.6, 7.0, 0.85, 5), (11.0, 6.0, 0.5, 4), (20.4, 9.0, 1.0, 6)):
        place_wrap(sky, rumble(seconds, rng, rolls) * amp, at * AMB_SR)
    return master(filt(bed + 1.25 * sky, highpass(50)), -20, AMB_SR)


def amb_waves():  # "Ombak": slow swells rolling onto a beach, with a soft foamy wash
    rng = np.random.default_rng(1202)
    n = loop_len(26)
    periods = np.array([9.0, 8.1, 8.9])
    periods *= n / AMB_SR / periods.sum()
    body_env, foam_env = np.zeros(n), np.zeros(n)
    start = 0.7
    for period in periods:
        amp = rng.uniform(0.75, 1.0)
        length = int(period * 1.7 * AMB_SR)
        u = np.arange(length) / AMB_SR / period  # position within this swell (1.0 = one swell)
        peak = rng.uniform(0.42, 0.5)
        after = np.clip(u - peak, 0, None)
        fade = np.clip((length - np.arange(length)) / (0.6 * AMB_SR), 0, 1)
        body = smoothstep(u / peak) ** 1.6 * np.exp(-after / 0.16)
        foam = smoothstep((u - peak + 0.05) / 0.08) * np.exp(-after / 0.3)
        place_wrap(body_env, amp * body * fade, start * AMB_SR)
        place_wrap(foam_env, amp * foam * fade, start * AMB_SR)
        start += period
    bed = shaped_noise(n, combine(band(40, 500), tilt(-3)), rng) * (1 + 0.2 * drift(n, 4, rng))
    roar = shaped_noise(n, combine(band(70, 1400), tilt(-2.5)), rng)
    crash = shaped_noise(n, combine(band(500, 4000), tilt(-3)), rng)
    fizz = np.exp(0.6 * shaped_noise(n, band(8, 60), rng))
    foam = shaped_noise(n, combine(band(1500, 7000), tilt(-3)), rng) * fizz / np.mean(fizz)
    mix = 0.7 * bed + body_env * (0.85 * roar + 0.25 * crash) + foam_env * (0.3 * crash + 0.28 * foam)
    mix = space(filt(mix, band(50, 6000)), 1.2, 0.2, rng, damp=3000)
    return master(mix, -20, AMB_SR)


def amb_fire():  # "Api unggun": a warm low flame with soft wood crackles and the odd pop
    rng = np.random.default_rng(1303)
    n = loop_len(22)
    seconds = n / AMB_SR
    flicker = np.exp(0.3 * shaped_noise(n, band(0.4, 5), rng))
    roar = shaped_noise(n, combine(band(60, 900), tilt(-3.5)), rng) * flicker * (1 + 0.15 * drift(n, 5, rng))
    hiss = shaped_noise(n, combine(band(1800, 6000), tilt(-2)), rng) * flicker ** 1.5

    def tick(freq, tau, noisy):
        tt = np.arange(int(tau * 7 * AMB_SR) + 8) / AMB_SR
        tone = np.sin(2 * np.pi * freq * tt + rng.uniform(0, 2 * np.pi)) + 0.5 * np.sin(2 * np.pi * freq * rng.uniform(1.4, 2.3) * tt)
        return ((1 - noisy) * tone + noisy * rng.normal(size=tt.size)) * np.exp(-tt / tau) * np.minimum(1, tt / 0.0002)

    crackle = np.zeros(n)
    at = 0.0
    while True:  # crackles come in small clusters
        at += rng.exponential(1 / 1.1)
        if at >= seconds:
            break
        when = at
        for _ in range(1 + rng.poisson(3.5)):
            when += rng.exponential(0.045)
            freq = np.exp(rng.uniform(np.log(900), np.log(4200)))
            place_wrap(crackle, tick(freq, rng.uniform(0.0006, 0.0025), rng.uniform(0.3, 0.8)) * min(1.0, rng.lognormal(-1.3, 0.7)), when * AMB_SR)
    for when in rng.uniform(0, seconds, int(5 * seconds)):  # and a sparse sprinkle in between
        freq = np.exp(rng.uniform(np.log(1200), np.log(4500)))
        place_wrap(crackle, tick(freq, rng.uniform(0.0005, 0.0015), 0.6) * min(0.5, rng.lognormal(-2.0, 0.6)), when * AMB_SR)
    for when in rng.uniform(0, seconds, int(0.35 * seconds)):  # a resin pop now and then
        place_wrap(crackle, tick(rng.uniform(280, 750), rng.uniform(0.006, 0.016), 0.35) * rng.uniform(0.3, 0.6), when * AMB_SR)
    crackle = filt(crackle, band(250, 5000))
    mix = roar + 0.1 * hiss + 0.8 * crackle / (rms(crackle) or 1)
    # Extra headroom: AAC at 64 kb/s overshoots sharp crackles by ~4 dB.
    return master(space(filt(mix, highpass(50)), 0.5, 0.12, rng, damp=3500), -20, AMB_SR, ceiling_db=-7.0)


def bird_note(seconds, f_start, f_end, curve=1.0, trill=0.0, trill_rate=40.0, harm=0.08):
    """One whistled note: a pitch glide with an optional fast trill and a smooth arch envelope."""
    u = np.arange(int(seconds * AMB_SR)) / int(seconds * AMB_SR)
    freq = f_start + (f_end - f_start) * u ** curve
    if trill:
        freq = freq * (1 + trill * np.sin(2 * np.pi * trill_rate * u * seconds))
    phase = 2 * np.pi * np.cumsum(freq) / AMB_SR
    return np.sin(np.pi * u) ** 1.5 * (np.sin(phase) + harm * np.sin(2 * phase))


def phrase(notes, rng, gap=(0.025, 0.07)):
    parts = []
    for note_ in notes:
        parts += [note_, np.zeros(int(rng.uniform(*gap) * AMB_SR))]
    return np.concatenate(parts)


def warbler(rng, pitch=1.0):
    """A small songbird: a recurring two-note signature, then a few varied notes."""
    def make(kind):
        if kind == 'up':
            return bird_note(rng.uniform(0.07, 0.11), 2400 * pitch, rng.uniform(3300, 3800) * pitch, curve=0.7)
        if kind == 'down':
            return bird_note(rng.uniform(0.08, 0.12), 3800 * pitch, rng.uniform(2600, 2900) * pitch, curve=1.6)
        if kind == 'trill':
            return bird_note(rng.uniform(0.14, 0.2), 3000 * pitch, 3150 * pitch, trill=0.05, trill_rate=rng.uniform(32, 42))
        return bird_note(rng.uniform(0.03, 0.05), 4100 * pitch, 3600 * pitch)  # 'tip'
    kinds = ['up', 'down'] + list(rng.choice(['tip', 'trill', 'up', 'down', 'tip'], rng.integers(2, 5)))
    return phrase([make(k) * rng.uniform(0.7, 1.0) for k in kinds], rng)


def whistler(rng):
    """A mellow, lower 'tiu-liu' whistle (bulbul-like), heard from a little further away."""
    notes = [bird_note(rng.uniform(0.14, 0.2), 1800, rng.uniform(2400, 2600), curve=0.6, harm=0.05),
             bird_note(rng.uniform(0.18, 0.26), 2450, rng.uniform(1850, 2000), curve=1.3, harm=0.05)]
    if rng.random() < 0.6:
        notes.append(bird_note(rng.uniform(0.12, 0.18), 2050, rng.uniform(2500, 2700), curve=0.8, harm=0.05))
    return phrase(notes, rng, gap=(0.05, 0.1))


def sparrows(rng):
    return phrase([bird_note(rng.uniform(0.03, 0.055), rng.uniform(4400, 5000), rng.uniform(3300, 3700), curve=0.5, harm=0.12)
                   * rng.uniform(0.6, 1.0) for _ in range(rng.integers(2, 6))], rng, gap=(0.06, 0.15))


def dove(rng):
    """A distant dove's soft 'kuk-kruu-kuk' coo."""
    def coo(seconds, f0, f1, burr=0.0):
        u = np.arange(int(seconds * AMB_SR)) / int(seconds * AMB_SR)
        freq = (f0 + (f1 - f0) * u) * (1 + burr * np.sin(2 * np.pi * 18 * u * seconds))
        phase = 2 * np.pi * np.cumsum(freq) / AMB_SR
        return np.sin(np.pi * u) ** 1.2 * (np.sin(phase) + 0.3 * np.sin(2 * phase) + 0.1 * np.sin(3 * phase))
    call = phrase([coo(0.18, 560, 520), coo(0.45, 600, 540, burr=0.015), coo(0.22, 520, 480)], rng, gap=(0.1, 0.14))
    return filt(np.pad(call, (0, 2048)), lowpass(1500))


def amb_birds():  # "Burung pagi": gentle dawn birdsong over a quiet breeze
    rng = np.random.default_rng(1404)
    n = loop_len(30)
    gust = (drift(n, 5, rng) + 1) / 2
    breeze = shaped_noise(n, combine(band(90, 1400), tilt(-3)), rng) * (0.45 + 0.55 * gust)
    leaves = shaped_noise(n, band(1800, 5500), rng) * np.exp(0.5 * shaped_noise(n, band(6, 40), rng)) * gust ** 2
    near, far = np.zeros(n), np.zeros(n)
    for at in (1.0, 7.3, 14.0, 20.4, 26.2):
        place_wrap(near, warbler(rng) * rng.uniform(0.55, 0.8), (at + rng.uniform(-0.4, 0.4)) * AMB_SR)
    for at in (4.6, 17.2, 23.4):  # a second, farther songbird answering
        place_wrap(far, warbler(rng, pitch=0.9) * 0.7, (at + rng.uniform(-0.3, 0.3)) * AMB_SR)
    for at in (2.8, 10.9, 22.0):
        place_wrap(far, whistler(rng) * 0.8, (at + rng.uniform(-0.3, 0.3)) * AMB_SR)
    for at in rng.uniform(0, n / AMB_SR, 8):
        place_wrap(far if rng.random() < 0.7 else near, sparrows(rng) * rng.uniform(0.25, 0.4), at * AMB_SR)
    for at in (9.0, 11.2):
        place_wrap(far, dove(rng) * 1.1, at * AMB_SR)
    birds = space(near, 0.9, 0.18, rng, damp=6000) + 0.65 * space(filt(far, lowpass(4500)), 1.6, 0.42, rng, damp=3500)
    mix = birds + 0.11 * breeze + 0.014 * leaves
    return master(filt(mix, lowpass(7500)), -21, AMB_SR)


def ffmpeg():
    return os.environ.get('FFMPEG') or shutil.which('ffmpeg') or 'ffmpeg'


def to_loop_rate(x, n):
    """One loop period resampled in the frequency domain to exactly n samples at 22.05 kHz. It stays periodic,
    so the seam is still seamless; the loops are low-passed well below 9 kHz, so the roll-off from 9 to
    10.5 kHz loses nothing, and stretching to n samples changes the timing by under 0.05%."""
    spectrum = np.fft.rfft(x)
    keep = n // 2 + 1
    gain = np.cos(np.clip((spectrum_freqs(len(x), AMB_SR)[:keep] - 9000) / 1500, 0, 1) * np.pi / 2) ** 2
    return np.fft.irfft(spectrum[:keep] * gain, n) * (n / len(x))


def write_loop(name, data):
    """Mono IMA ADPCM WAV at 22.05 kHz. The player unpacks ADPCM itself, so unlike AAC no MediaCodec decoder runs
    per sound and a mix of Pro sounds costs far less CPU, at about the size of 64 kb/s AAC. The loop is a whole
    number of ADPCM blocks, so the encoder never pads its last block with silence (which would be a gap at the seam)."""
    n = max(1, round(len(data) * ADPCM_SR / AMB_SR / ADPCM_FRAMES)) * ADPCM_FRAMES
    with tempfile.TemporaryDirectory() as tmp:
        source = os.path.join(tmp, 'loop.wav')
        write_wav(source, to_loop_rate(data, n), ADPCM_SR)
        subprocess.run([ffmpeg(), '-y', '-hide_banner', '-loglevel', 'error', '-i', source, '-c:a', 'adpcm_ima_wav',
                        '-block_size', str(ADPCM_BLOCK), '-trellis', '8', '-map_metadata', '-1',
                        '-fflags', '+bitexact', '-flags:a', '+bitexact', os.path.join(OUT, name)], check=True)
    print(f'{name}: {n / ADPCM_SR:.2f}s loop')


# --- Pro notification tones (3-6 s, warm and calm; 22.05 kHz WAV for res/raw) ---------------
def to_tone_rate(x):
    """44.1 kHz -> 22.05 kHz with a smooth anti-alias roll-off from 9 to 10.5 kHz."""
    padded = np.pad(x, (0, 4096))
    f = spectrum_freqs(len(padded), SR)
    gain = np.cos(np.clip((f - 9000) / 1500, 0, 1) * np.pi / 2) ** 2
    return np.fft.irfft(np.fft.rfft(padded) * gain, len(padded))[:len(x)][::2]


def finish_tone(track, lufs=-16.0, peak_db=-3.0):
    """Same loudness as the free tones (about -15 to -17 LUFS), never above -3 dBFS."""
    n = int(0.04 * SR)
    track[-n:] *= np.linspace(1, 0, n)
    track[:64] *= np.linspace(0, 1, 64)
    y = to_tone_rate(track)
    y *= 10 ** ((lufs - loudness(y, TONE_SR)) / 20)
    peak, limit = np.max(np.abs(y)), 10 ** (peak_db / 20)
    return y * (limit / peak if peak > limit else 1)


def with_room(track, seconds, wet, rng, damp=5000):
    """space() for a one-shot: padded so the reverb tail cannot wrap back onto the attack."""
    return space(np.pad(track, (0, int((seconds + 0.1) * SR))), seconds, wet, rng, damp=damp, sr=SR)[:len(track)]


def pluck(freq, seconds, decay=1.6, position=0.18, partials=14):
    """Plucked string (additive): higher harmonics fade faster, with a touch of string stiffness."""
    x = t(seconds)
    out = np.zeros_like(x)
    for k in range(1, partials + 1):
        fk = freq * k * np.sqrt(1 + 0.00015 * k * k)
        if fk > 9000:
            break
        out += np.sin(np.pi * k * position) / k ** 1.6 * np.sin(2 * np.pi * fk * x + k) * np.exp(-x * decay * (1 + 0.45 * (k - 1)))
    return out * np.minimum(1, x / 0.002)


def tone_embun():  # "Embun" (Pro): three soft bells over a warm pad that breathes in
    rng = np.random.default_rng(2101)
    seconds = 4.6
    x = t(seconds)
    pad = np.zeros_like(x)
    for name, amp in (('D4', 0.5), ('A4', 0.32), ('E5', 0.16)):
        for detune in (-0.0018, 0.0018):
            f = note(name) * (1 + detune)
            pad += amp * (np.sin(2 * np.pi * f * x + rng.uniform(0, 2 * np.pi)) + 0.12 * np.sin(4 * np.pi * f * x))
    pad = filt(pad * smoothstep(x / 0.9) * np.clip((seconds - x) / 2.8, 0, 1) ** 1.5, lowpass(2400), SR)
    track = pad * 0.2
    soft = ((1, 1.0), (2.0, 0.2), (3.01, 0.06))
    for name, at, amp, decay in (('A5', 0.06, 0.8, 2.0), ('D6', 0.6, 0.5, 2.3), ('F#5', 1.25, 0.5, 1.9)):
        place(track, bell(note(name), seconds - at, decay=decay, partials=soft, attack=0.006) * amp, at)
    return finish_tone(with_room(track, 1.0, 0.22, rng))


def tone_senandung():  # "Senandung" (Pro): a short, rising plucked-string motif that settles
    rng = np.random.default_rng(2202)
    seconds = 4.8
    track = np.zeros(int(SR * seconds))
    place(track, pluck(note('D3'), seconds, decay=1.3) * 0.35, 0.0)
    for name, at, amp, decay in (('D4', 0.0, 0.8, 1.9), ('F#4', 0.26, 0.7, 1.9), ('A4', 0.52, 0.72, 1.8),
                                 ('B4', 0.84, 0.62, 1.8), ('A4', 1.28, 0.75, 1.05)):
        place(track, pluck(note(name), seconds - at, decay=decay) * amp, at)
    place(track, pluck(note('A3'), seconds - 1.28, decay=1.2) * 0.25, 1.28)
    return finish_tone(with_room(filt(track, lowpass(4000), SR), 1.2, 0.22, rng))


def tone_teduh():  # "Teduh" (Pro): an open, airy chord that swells in and fades like a breath
    rng = np.random.default_rng(2303)
    seconds, top = 5.2, 1.7
    x = t(seconds)
    env = np.where(x < top, np.sin(0.5 * np.pi * x / top) ** 2,
                   np.cos(0.5 * np.pi * np.clip((x - top) / (seconds - top - 0.05), 0, 1)) ** 2)
    chord = np.zeros_like(x)
    for name, amp in (('D3', 0.25), ('D4', 0.4), ('A4', 0.4), ('E5', 0.26), ('F#5', 0.2), ('A5', 0.12)):
        for detune in (-0.003, 0.0, 0.003):
            f, ph = note(name) * (1 + detune), rng.uniform(0, 2 * np.pi)
            chord += amp / 3 * (np.sin(2 * np.pi * f * x + ph) + 0.25 * np.sin(4 * np.pi * f * x + ph) + 0.08 * np.sin(6 * np.pi * f * x))
    chord = filt(chord, lowpass(2600), SR)
    air = shaped_noise(len(x), combine(band(700, 5000), tilt(-3)), rng, SR) * np.roll(env, -int(0.25 * SR))
    shimmer = np.sin(2 * np.pi * note('E6') * x) * (0.5 + 0.5 * np.sin(2 * np.pi * 3.2 * x)) * env ** 2
    track = chord * env * 0.6 + air * 0.022 + shimmer * 0.02
    return finish_tone(with_room(track, 1.4, 0.2, rng))


def make_free():
    write('azam_soft.wav', tone_soft())
    write('azam_chime.wav', tone_chime())
    write('azam_dawn.wav', tone_dawn())
    write('sfx_tap.wav', sfx_tap())
    write('sfx_success.wav', sfx_success())
    write('sfx_levelup.wav', sfx_levelup())
    write('sfx_lock.wav', sfx_soft_lock())


def make_premium():
    write('azam_embun.wav', tone_embun(), TONE_SR)
    write('azam_senandung.wav', tone_senandung(), TONE_SR)
    write('azam_teduh.wav', tone_teduh(), TONE_SR)
    write_loop('amb_thunder.wav', amb_thunder())
    write_loop('amb_wave.wav', amb_waves())
    write_loop('amb_fire.wav', amb_fire())
    write_loop('amb_bird.wav', amb_birds())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('group', nargs='?', default='all', choices=['all', 'free', 'premium'])
    parser.add_argument('--out', default=OUT, help='output folder (default: assets/audio)')
    args = parser.parse_args()
    OUT = args.out
    os.makedirs(OUT, exist_ok=True)
    if args.group in ('all', 'free'):
        make_free()
    if args.group in ('all', 'premium'):
        make_premium()
