#!/usr/bin/env python
"""Synthesizes all Inbetween demo-video audio (music bed, loop, SFX, audition) from code.
Run: tools/.venv/bin/python tools/audio/make_audio.py [bed|loop|sfx|audition|check|all]
"""
import json, os, re, subprocess, sys, tempfile
import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, "..", "..", "public", "audio"))
FFMPEG = "/opt/homebrew/bin/ffmpeg"
TMP = tempfile.mkdtemp(prefix="inbetween_audio_")
os.makedirs(OUT, exist_ok=True)

BPM = 92.0
BEAT = 60.0 / BPM
BAR = 4 * BEAT
T_LIFT = 27.0
K_LIFT = 10                      # bar index of the lift
T0 = T_LIFT - K_LIFT * BAR       # grid origin (bar 0 start)
T_CAD = 232.0                    # resolving cadence start
T_END = 240.0
T_THIN = 200.0                   # groove thins after this
TARGET_LUFS = -18.0

def mtof(m): return 440.0 * 2 ** ((m - 69) / 12)

def sos_lp(fc, order=2): return signal.butter(order, fc, "low", fs=SR, output="sos")
def sos_hp(fc, order=2): return signal.butter(order, fc, "high", fs=SR, output="sos")
def sos_bp(lo, hi, order=2): return signal.butter(order, [lo, hi], "band", fs=SR, output="sos")

def peaking(f0, gain_db, q):
    A = 10 ** (gain_db / 40); w = 2 * np.pi * f0 / SR; al = np.sin(w) / (2 * q)
    b = [1 + al * A, -2 * np.cos(w), 1 - al * A]; a = [1 + al / A, -2 * np.cos(w), 1 - al / A]
    return signal.tf2sos(b, a)

def pan_gains(p):  # p in [-1,1]
    th = (p + 1) * np.pi / 4
    return np.cos(th), np.sin(th)

# ----------------------------------------------------------------- loudness
def measure(path):
    r = subprocess.run([FFMPEG, "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true",
                        "-f", "null", "-"], capture_output=True, text=True)
    s = r.stderr[r.stderr.rfind("Summary"):]
    i = float(re.search(r"I:\s+(-?[\d.]+) LUFS", s).group(1))
    tp = float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", s).group(1))
    return i, tp

def write_wav(path, x):
    """x float array (n,) or (n,2) -> 24-bit PCM wav at 48k via ffmpeg."""
    tmp = os.path.join(TMP, "w.wav")
    wavfile.write(tmp, SR, np.asarray(x, np.float32))
    subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", tmp, "-c:a", "pcm_s24le", path], check=True)

def master_to_lufs(x, path, target=TARGET_LUFS, tp_max=-1.0):
    g = 1.0
    for _ in range(3):
        write_wav(path, x * g)
        i, tp = measure(path)
        if abs(i - target) < 0.05 and tp <= tp_max: break
        g *= 10 ** ((target - i) / 20)
    if tp > tp_max:  # safety: back off (should not trigger)
        g *= 10 ** ((tp_max - tp) / 20); write_wav(path, x * g); i, tp = measure(path)
    return x * g, i, tp

# ----------------------------------------------------------------- instruments
_cache = {}

def mallet_note(midi, variant, dur=2.4, bright=1.0):
    """Felt-piano / soft mallet: inharmonic partials, fast HF decay, two slightly detuned strings."""
    key = ("m", midi, variant, round(bright, 2), dur)
    if key in _cache: return _cache[key]
    r = np.random.default_rng(midi * 31 + variant)
    n = int(dur * SR); t = np.arange(n) / SR
    y = np.zeros(n)
    for s_det in (-1, 1):
        f0 = mtof(midi) * 2 ** ((r.uniform(-3, 3) + s_det * 0.9) / 1200)
        for h in range(1, 10):
            fh = f0 * h * np.sqrt(1 + 0.0004 * h * h)
            if fh > 5500: break
            amp = h ** -1.5 * (0.62 * bright) ** (h - 1) * (1 if h < 3 else 1.0)
            rate = 1.9 + 1.5 * (h - 1)
            y += 0.5 * amp * np.sin(2 * np.pi * fh * t + r.uniform(0, 6.28)) * np.exp(-rate * t)
    att = 1 - np.exp(-t / 0.0045)
    y *= att
    # hammer thump (felt)
    th = int(0.012 * SR)
    thump = signal.sosfilt(sos_lp(700), r.standard_normal(th)) * np.exp(-np.arange(th) / (0.003 * SR))
    y[:th] += 0.35 * thump / (np.abs(thump).max() + 1e-9) * 0.08
    tl = int(0.15 * SR)
    y *= np.concatenate([np.ones(n - tl), np.cos(np.linspace(0, np.pi / 2, tl)) ** 2])
    y /= np.abs(y).max() + 1e-9
    _cache[key] = y.astype(np.float32)
    return _cache[key]

def sub_note(midi, dur):
    key = ("s", midi, round(dur, 3))
    if key in _cache: return _cache[key]
    n = int(dur * SR); t = np.arange(n) / SR; f = mtof(midi)
    y = np.sin(2 * np.pi * f * t) + 0.30 * np.sin(2 * np.pi * 2 * f * t + 0.4) + 0.08 * np.sin(2 * np.pi * 3 * f * t)
    env = (1 - np.exp(-t / 0.014)) * (0.35 + 0.65 * np.exp(-t / 0.55))
    rel = int(0.09 * SR); env[-rel:] *= np.linspace(1, 0, rel) ** 2
    _cache[key] = (y * env).astype(np.float32)
    return _cache[key]

def hat_hit(kind, variant):
    key = ("h", kind, variant)
    if key in _cache: return _cache[key]
    r = np.random.default_rng(100 + variant + 7 * kind)
    n = int(0.28 * SR); t = np.arange(n) / SR
    x = r.standard_normal(n)
    if kind == 0:   # closed brush tick
        x = signal.sosfilt(sos_lp(10500), signal.sosfilt(sos_hp(5200), x))
        env = (1 - np.exp(-t / 0.004)) * np.exp(-t / 0.034)
    else:           # brush swish: slower attack and tail
        x = signal.sosfilt(sos_lp(8500), signal.sosfilt(sos_hp(3800), x))
        env = (1 - np.exp(-t / 0.018)) * np.exp(-t / 0.075)
    y = x * env; y /= np.abs(y).max()
    _cache[key] = y.astype(np.float32)
    return _cache[key]

def pad_note(midi, dur, rseed):
    """Soft detuned additive pad, returns (L,R) arrays; attack 0.4 s, release 1.0 s."""
    r = np.random.default_rng(rseed)
    rel = 1.0; n = int((dur + rel) * SR); t = np.arange(n) / SR
    L = np.zeros(n); R = np.zeros(n)
    for det, pan in ((-7, -0.55), (0, 0.0), (7, 0.55)):
        f0 = mtof(midi) * 2 ** ((det + r.uniform(-1.5, 1.5)) / 1200)
        v = np.zeros(n)
        for h in range(1, 7):
            if f0 * h > 4000: break
            v += h ** -1.3 * np.sin(2 * np.pi * f0 * h * t + r.uniform(0, 6.28))
        gl, gr = pan_gains(pan); L += gl * v; R += gr * v
    env = np.minimum(1, (t / 0.4)) ** 2 * np.where(t < dur, 1, np.cos(np.clip((t - dur) / rel, 0, 1) * np.pi / 2) ** 2)
    return (L * env).astype(np.float32), (R * env).astype(np.float32)

def make_ir(rt_lo=3.4, rt_hi=1.3, length=4.0, seed=5):
    r = np.random.default_rng(seed); n = int(length * SR); t = np.arange(n) / SR
    irs = []
    for ch in range(2):
        x = r.standard_normal(n)
        lo = signal.sosfilt(sos_lp(1400), x) * np.exp(-6.91 * t / rt_lo)
        hi = signal.sosfilt(sos_hp(1400), x) * np.exp(-6.91 * t / rt_hi) * 0.7
        ir = (lo + hi) * (1 - np.exp(-t / 0.012))
        ir = signal.sosfilt(sos_lp(6500), ir)
        pre = int(0.022 * SR); ir = np.concatenate([np.zeros(pre), ir])[:n]
        irs.append(ir / np.sqrt((ir ** 2).sum()))
    return np.stack(irs, 1).astype(np.float32)

def convolve_stereo(L, R, ir):
    # mono-ish send convolved with decorrelated stereo IR
    send = 0.5 * (L + R)
    wl = signal.oaconvolve(send, ir[:, 0])[: len(L)]
    wr = signal.oaconvolve(send, ir[:, 1])[: len(L)]
    return wl.astype(np.float32), wr.astype(np.float32)

# ----------------------------------------------------------------- arrangement
CH = {  # chord: bass midi, stab voicing, pad voicing   (D major I-V-vi-IV with 9ths/add9)
    0: dict(bass=38, stab=[54, 57, 61, 64], pad=[50, 57, 61, 64]),   # Dmaj9
    1: dict(bass=33, stab=[52, 57, 59, 61], pad=[52, 57, 59, 64]),   # A(add9)
    2: dict(bass=35, stab=[54, 57, 61, 62], pad=[54, 59, 62, 66]),   # Bm9
    3: dict(bass=31, stab=[54, 57, 59, 62], pad=[50, 55, 59, 64]),   # Gmaj9(6)
}
STAB_PATS = [
    [(0, 1.0), (2.5, 0.7)],
    [(0, 1.0), (1.5, 0.6), (3, 0.65)],
    [(0, 1.0), (2, 0.6), (3.5, 0.5)],
    [(0, 1.0), (1.5, 0.6), (2.5, 0.7), (3.5, 0.4)],
]

def build_groove_bar(ev, t_bar, chord, block, thin, rng, with_bell=False):
    """Append events for one groove bar to ev dict."""
    c = CH[chord]
    j = lambda: rng.uniform(-0.008, 0.008)
    # pad (always); released into the next bar
    ev["pad"].append((t_bar - 0.05, BAR + 0.35, c["pad"]))
    # stabs
    pat = STAB_PATS[0 if thin else block % 4]
    for beat, v in pat:
        vel = v * rng.uniform(0.88, 1.12) * (0.8 if thin else 1.0)
        ev["stab"].append((t_bar + beat * BEAT + j(), c["stab"], vel, 1.0))
    # bass
    ev["bass"].append((t_bar + max(0, j()), c["bass"], 1.75 * BEAT, 1.0))
    if (block % 2 == 1) and not thin:
        ev["bass"].append((t_bar + 2.5 * BEAT + j() * 0.5, c["bass"] + (0 if chord != 1 else 0), 1.0 * BEAT, 0.55))
    # hats
    if not thin:
        hp = block % 3
        for i in range(8):
            off = i * 0.5
            if i % 2 == 1:
                ev["hat"].append((t_bar + off * BEAT + j(), 0, rng.uniform(0.7, 1.0) * 0.8))
            elif hp == 2 and i in (2, 6):
                ev["hat"].append((t_bar + off * BEAT + j(), 1, rng.uniform(0.6, 0.85) * 0.7))
            elif hp == 1 and i % 2 == 0 and i > 0:
                ev["hat"].append((t_bar + off * BEAT + j(), 0, rng.uniform(0.3, 0.45)))
        if hp == 1:
            for i in (3, 7, 11, 15):
                ev["hat"].append((t_bar + i * 0.5 * BEAT + 0.25 * BEAT + j(), 0, rng.uniform(0.25, 0.4)))
    if with_bell:   # one soft high chord-tone sparkle (kept very quiet)
        ev["stab"].append((t_bar + 3 * BEAT + j(), [c["stab"][-1] + 12], 0.30, 0.8))

def new_ev(): return dict(pad=[], stab=[], bass=[], hat=[], extra=[])

def render_mix(ev, dur, open_env, sc_beats, ir, copies=1):
    n = int(dur * SR)
    z = lambda: np.zeros(n, np.float32)
    stL, stR, bs, hL, hR, pdL, pdR = z(), z(), z(), z(), z(), z(), z()
    pdLd, pdRd = z(), z()

    def put(buf, sig, t, g=1.0):
        i = int(round(t * SR))
        if i >= n or i + len(sig) <= 0: return
        a = max(0, -i); b = min(len(sig), n - i)
        buf[i + a:i + b] += g * sig[a:b]

    def per(lst, i): return i % (len(lst) // copies)   # identical randomness per loop copy
    for ei, (t, notes, vel, bright) in enumerate(ev["stab"]):
        rng = np.random.default_rng(1000 + per(ev["stab"], ei))
        for k, m in enumerate(notes):
            sig = mallet_note(m, int(rng.integers(0, 3)), bright=bright)
            tt = t + k * rng.uniform(0.004, 0.012)
            p = np.clip((m - 60) / 30 - 0.1 + rng.uniform(-0.1, 0.1), -0.5, 0.7)
            gl, gr = pan_gains(p); g = 0.30 * vel * rng.uniform(0.9, 1.1)
            put(stL, sig, tt, g * gl); put(stR, sig, tt, g * gr)
    for (t, m, dur, g) in ev["bass"]:
        put(bs, sub_note(m, dur), t, g)
    for hi, (t, kind, v) in enumerate(ev["hat"]):
        rng = np.random.default_rng(5000 + per(ev["hat"], hi))
        sig = hat_hit(kind, int(rng.integers(0, 4)))
        p = rng.uniform(-0.35, 0.35); gl, gr = pan_gains(p)
        put(hL, sig, t, 0.075 * v * gl); put(hR, sig, t, 0.075 * v * gr)
    for i, (t, d, notes) in enumerate(ev["pad"]):
        for m in notes:
            L, R = pad_note(m, d, int(m * 13 + per(ev["pad"], i)))
            put(pdL, L, t, 0.045); put(pdR, R, t, 0.045)
    # extra: preformed stereo (t, L, R, gain, send)
    exL, exR = z(), z()
    for (t, sig, g) in ev["extra"]:
        put(exL, sig[0], t, g); put(exR, sig[1], t, g)

    # pad: dark vs open crossfade (the "filter opening")
    dk = (signal.sosfilt(sos_lp(420), pdL), signal.sosfilt(sos_lp(420), pdR))
    op = (signal.sosfilt(sos_lp(1900), pdL), signal.sosfilt(sos_lp(1900), pdR))
    oe = open_env.astype(np.float32)
    padL = dk[0] * (1 - oe) * 1.15 + op[0] * oe
    padR = dk[1] * (1 - oe) * 1.15 + op[1] * oe

    # piano bus tone: soften top end
    pl = signal.sosfilt(sos_lp(2300), stL); pr = signal.sosfilt(sos_lp(2300), stR)

    # sidechain-ish pumping
    g = np.ones(n, np.float32)
    m = int(0.8 * SR); tt = np.arange(m) / SR
    for (t, depth) in sc_beats:
        i = int(round(t * SR))
        if i >= n: continue
        dip = depth * (1 - np.exp(-tt / 0.006)) * np.exp(-tt / 0.17)
        e = min(n, i + m)
        g[i:e] = np.minimum(g[i:e], 1 - dip[: e - i])

    sub = bs * 1.0
    # reverb send: piano + a touch of pad + hats
    sendL = pl * 1.0 + padL * 0.30 + hL * 0.12 + exL * 0.25
    sendR = pr * 1.0 + padR * 0.30 + hR * 0.12 + exR * 0.25
    wl, wr = convolve_stereo(sendL, sendR, ir)
    wl *= g; wr *= g

    L = pl + padL * g + sub * g + hL + exL + 0.75 * wl
    R = pr + padR * g + sub * g + hR + exR + 0.75 * wr
    return np.stack([L, R], 1)

def master_bus(x):
    # high-pass rumble, speech-pocket scoop, tape saturation, gentle low-end focus
    x = signal.sosfilt(sos_hp(30), x, axis=0)
    x = signal.sosfilt(peaking(1300, -3.5, 0.6), x, axis=0)
    x = signal.sosfilt(peaking(2600, -2.0, 0.8), x, axis=0)
    rms = np.sqrt(np.mean(x ** 2)); x = x / rms * 0.11
    x = np.tanh(1.7 * x) / 1.7                                  # tape-ish saturation
    x = x + 0.0 * x
    return x

def open_env_fn(n_total, lift=T_LIFT, ramp=3.5, floor=0.0):
    t = np.arange(n_total) / SR
    u = np.clip((t - lift) / ramp, 0, 1)
    return floor + (1 - floor) * (u * u * (3 - 2 * u))

# ----------------------------------------------------------------- bed
def build_bed():
    rng = np.random.default_rng(2024)
    ev = new_ev(); sc = []
    # ---- intro (bars 0..9): pulsing low piano + dark sus pad
    ev["pad"].append((T0 + 0.0, 5 * BAR + 0.2, [50, 55, 57, 64]))          # Dsus4(9)
    ev["pad"].append((T0 + 5 * BAR - 0.1, 5 * BAR + 0.2, [45, 52, 57, 62]))  # Asus4
    for k in range(K_LIFT):
        for b in range(4):
            t = T0 + k * BAR + b * BEAT
            if t < 0.5: continue
            ramp = 0.45 + 0.45 * (k / K_LIFT)
            vel = ramp * (1.0 if b == 0 else 0.62) * rng.uniform(0.9, 1.08)
            note = 50 if (k < 5) else (45 + 12 if False else 50)
            ev["stab"].append((t + rng.uniform(-0.006, 0.006), [50], vel * 0.9, 0.35))
            if b == 0 and k >= 1:
                ev["stab"].append((t, [38 if k < 5 else 33], vel * 0.8, 0.30))
            sc.append((t, 0.14 if b == 0 else 0.08))
    # soft sub in the last 4 bars of intro
    for k in range(6, K_LIFT):
        ev["bass"].append((T0 + k * BAR, 38 if k < 8 else 33, 3.5 * BEAT, 0.45 + 0.1 * (k - 6)))
    # swell noise leading to lift (24..27)
    r = np.random.default_rng(3); ns = int(3.0 * SR); tt = np.arange(ns) / SR
    sw = signal.sosfilt(sos_bp(500, 4500), r.standard_normal(ns)) * (tt / 3.0) ** 2.5
    sw = sw * 0.020 * np.hanning(2 * ns)[:ns] ** 0.3
    sw[-int(0.02 * SR):] *= np.linspace(1, 0, int(0.02 * SR))
    ev["extra"].append((T_LIFT - 3.0, [sw, np.roll(sw, 37)], 1.0))
    # lift downbeat: soft low hit (D2 piano + sub)
    ev["stab"].append((T_LIFT, [38, 50], 1.2, 0.5))
    # ---- groove
    k = K_LIFT
    while True:
        t_bar = T0 + k * BAR
        if t_bar >= T_CAD: break
        rel = k - K_LIFT
        chord = rel % 4; block = rel // 8
        thin = t_bar >= T_THIN + 0.0 and t_bar > T_THIN - BAR / 2
        bell = (block % 2 == 1) and (rel % 8 == 3) and not thin
        build_groove_bar(ev, t_bar, chord, block, thin, rng, bell)
        for b in range(4):
            sc.append((t_bar + b * BEAT, 0.28 if b == 0 else 0.15 if b == 2 else 0.10))
        k += 1
    # cut anything starting at/after cadence, and truncate the last bar's pad
    ev["stab"] = [e for e in ev["stab"] if e[0] < T_CAD]
    ev["hat"] = [e for e in ev["hat"] if e[0] < T_CAD]
    ev["bass"] = [e for e in ev["bass"] if e[0] < T_CAD]
    ev["pad"] = [(t, min(d, T_CAD - t + 0.1), nn) for (t, d, nn) in ev["pad"] if t < T_CAD]
    # ---- cadence IV -> V -> I (Gmaj9, A9sus->A, Dmaj9) and decay
    cad = [(T_CAD, 3, 1.3), (T_CAD + 1.3, 1, 1.3), (T_CAD + 2.6, 0, 5.4)]
    for (t, ch, d) in cad:
        c = CH[ch]
        ev["pad"].append((t - 0.05, d, c["pad"]))
        ev["stab"].append((t, c["stab"], 1.1, 1.0))
        ev["bass"].append((t, c["bass"], d, 0.9))
    ev["stab"].append((T_CAD + 2.6 + 0.35, [66, 69, 73], 0.30, 0.7))   # tiny high resolve sparkle
    for (t, depth) in ((T_CAD, 0.2), (T_CAD + 1.3, 0.15), (T_CAD + 2.6, 0.2)): sc.append((t, depth))
    n = int(T_END * SR)
    oe = open_env_fn(n)
    # keep the groove open after the lift, but pad closes gently into the cadence
    t_ = np.arange(n) / SR
    oe = oe * np.clip(1 - 0.25 * np.clip((t_ - T_CAD) / 4, 0, 1), 0, 1)
    x = render_mix(ev, T_END, oe, sc, make_ir())
    x = master_bus(x)
    fo = int(1.4 * SR); x[-fo:] *= (np.cos(np.linspace(0, np.pi / 2, fo)) ** 2)[:, None]
    x[:int(0.005 * SR)] *= np.linspace(0, 1, int(0.005 * SR))[:, None]
    return x.astype(np.float32)

def build_loop():
    rng = np.random.default_rng(77)
    ev1 = new_ev(); sc1 = []
    for k in range(16):
        build_groove_bar(ev1, k * BAR, k % 4, k // 8, False, rng, with_bell=(k == 11))
        for b in range(4): sc1.append((k * BAR + b * BEAT, 0.28 if b == 0 else 0.15 if b == 2 else 0.10))
    Ls = int(round(16 * BAR * SR)); Lt = Ls / SR
    ev = new_ev(); sc = []
    for c in range(3):
        sh = c * Lt
        for key in ("stab", "bass"):
            for e in ev1[key]: ev[key].append((e[0] + sh,) + tuple(e[1:]))
        for e in ev1["hat"]: ev["hat"].append((e[0] + sh,) + tuple(e[1:]))
        for e in ev1["pad"]: ev["pad"].append((e[0] + sh,) + tuple(e[1:]))
        for e in sc1: sc.append((e[0] + sh, e[1]))
    n = int(3 * Lt * SR) + 10
    x = render_mix(ev, n / SR, np.ones(n, np.float32), sc, make_ir(), copies=3)
    x = master_bus(x)
    return x[Ls:2 * Ls].astype(np.float32)

# ----------------------------------------------------------------- SFX
def finish_sfx(y, name, fade_in=0.005, fade_out=0.005, peak_db=-6.0):
    y = y - y.mean()
    y = y / (np.abs(y).max() + 1e-12) * 10 ** (peak_db / 20)
    fi, fo = int(fade_in * SR), int(fade_out * SR)
    if fi: y[:fi] *= np.linspace(0, 1, fi)
    if fo: y[-fo:] *= np.linspace(1, 0, fo)
    return y.astype(np.float32)

def grain(n, depth, rate, seed):
    r = np.random.default_rng(seed)
    s = signal.sosfilt(sos_lp(rate), r.standard_normal(n)); s /= s.std() + 1e-9
    return np.clip(1 + depth * s, 0.05, None)

def sweep_noise(dur, fc_fn, bw_oct=0.45, seed=0, nb=16, fmin=150, fmax=10000):
    n = int(dur * SR); t = np.arange(n) / SR
    noise = np.random.default_rng(seed).standard_normal(n)
    c = fc_fn(t); out = np.zeros(n); wsum = np.zeros(n)
    for fk in np.geomspace(fmin, fmax, nb):
        band = signal.sosfilt(sos_bp(fk * 2 ** -0.28, fk * 2 ** 0.28), noise)
        w = np.exp(-0.5 * (np.log2(fk / c) / bw_oct) ** 2)
        out += w * band; wsum += w ** 2
    return out / np.sqrt(wsum + 1e-6), t

def sfx_paper_slide():
    dur = 0.5
    y, t = sweep_noise(dur, lambda t: 1500 * (4000 / 1500) ** (t / dur), 0.5, seed=1)
    env = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 1.6 * (1 - 0.25 * t / dur)
    y = y * env * grain(len(t), 0.55, 55, 2)
    return finish_sfx(y, "slide")

def sfx_paper_lift():
    dur = 0.35
    y, t = sweep_noise(dur, lambda t: 2200 * (5200 / 2200) ** (t / dur), 0.5, seed=4)
    env = (1 - np.exp(-t / 0.02)) * np.exp(-t / 0.085)
    env += 0.5 * np.exp(-((t - 0.11) / 0.02) ** 2)       # a second small crinkle
    y = y * env * grain(len(t), 0.7, 90, 5)
    return finish_sfx(y, "lift")

def sfx_whoosh():
    dur = 0.7
    fc = lambda t: 320 * np.exp(np.log(2300 / 320) * np.sin(np.pi * np.clip(t / dur, 0, 1) * 0.75) ** 1.2)
    y, t = sweep_noise(dur, fc, 0.7, seed=6, fmin=120, fmax=5000)
    u = t / dur
    env = (np.sin(np.pi * u ** 0.75)) ** 2
    y = signal.sosfilt(sos_lp(3200), y * env)
    return finish_sfx(y, "whoosh", 0.005, 0.005)

def sfx_click():
    n = int(0.030 * SR); t = np.arange(n) / SR; r = np.random.default_rng(8)
    nz = signal.sosfilt(sos_bp(1800, 6500), r.standard_normal(n)) * np.exp(-t / 0.0025)
    th = np.sin(2 * np.pi * (260 - 6000 * t).clip(120) * t) * np.exp(-t / 0.007)
    y = 0.9 * nz / (np.abs(nz).max() + 1e-9) + 0.55 * th
    y *= 1 - np.exp(-t / 0.0004)
    return finish_sfx(y, "click", 0.001, 0.003)

def sfx_tick():
    n = int(0.025 * SR); t = np.arange(n) / SR; r = np.random.default_rng(9)
    y = np.sin(2 * np.pi * 4300 * t) * np.exp(-t / 0.004) + 0.5 * np.sin(2 * np.pi * 6900 * t) * np.exp(-t / 0.0025)
    y += 0.2 * signal.sosfilt(sos_hp(4000), r.standard_normal(n)) * np.exp(-t / 0.002)
    y *= 1 - np.exp(-t / 0.0004)
    return finish_sfx(y, "tick", 0.001, 0.004)

def sfx_pop():
    n = int(0.120 * SR); t = np.arange(n) / SR; r = np.random.default_rng(10)
    f = 190 + 150 * np.exp(-t / 0.012)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.035)
    wood = (0.45 * np.sin(2 * np.pi * 610 * t) * np.exp(-t / 0.022) + 0.22 * np.sin(2 * np.pi * 1430 * t) * np.exp(-t / 0.012))
    tap = signal.sosfilt(sos_bp(900, 3200), r.standard_normal(n)) * np.exp(-t / 0.003) * 0.35
    y = (body + wood + tap) * (1 - np.exp(-t / 0.0008))
    return finish_sfx(y, "pop", 0.002, 0.008)

def vibe(freq, dur, seed):
    """Warm mallet: vibraphone-ish partials (1, 4, 10) + soft 3rd/2nd-mode content."""
    n = int(dur * SR); t = np.arange(n) / SR; r = np.random.default_rng(seed)
    y = np.zeros(n)
    for ratio, a, rate in ((1.0, 1.0, 1.3), (2.0, 0.22, 2.4), (3.99, 0.30, 3.5), (9.9, 0.07, 7.5)):
        y += a * np.sin(2 * np.pi * freq * ratio * t + r.uniform(0, 6)) * np.exp(-rate * t)
    y *= 1 + 0.08 * np.sin(2 * np.pi * 4.6 * t)   # tiny motor tremolo
    return y * (1 - np.exp(-t / 0.003))

def sfx_chime():
    dur = 2.0; n = int(dur * SR)
    dry = np.zeros(n)
    for t0, f, g in ((0.0, 440.0, 0.8), (0.30, 587.33, 1.0)):   # A4 -> D5 (resolve to D major)
        v = vibe(f, dur, int(f)); i = int(t0 * SR); dry[i:] += g * v[: n - i]
        v2 = vibe(f * 1.5, dur, int(f) + 1); dry[i:] += 0.10 * g * v2[: n - i]   # quiet fifth above for warmth
    ir = make_ir(2.0, 1.1, 2.0, seed=12)
    wet = signal.oaconvolve(dry, ir[:, 0])[:n]
    y = dry * 0.6 + wet * 1.1
    tail = int(0.5 * SR); y[-tail:] *= np.cos(np.linspace(0, np.pi / 2, tail)) ** 2
    return finish_sfx(y, "chime")

def sfx_riser():
    dur = 1.5; n = int(dur * SR)
    y, t = sweep_noise(dur, lambda t: 500 * (7000 / 500) ** (t / dur), 0.9, seed=13, fmin=200, fmax=10000)
    u = t / dur
    env = u ** 2.2
    f = 293.66 * 2 ** (u ** 1.5)          # D4 -> D5 glide, soft sine
    tone = np.sin(2 * np.pi * np.cumsum(f) / SR) * u ** 2.8
    y = y * env + 0.35 * tone * y.std()
    y = signal.sosfilt(sos_lp(8500), y)
    return finish_sfx(y, "riser", 0.02, 0.005)

SFX = [("paper-slide", sfx_paper_slide), ("paper-lift", sfx_paper_lift), ("whoosh-soft", sfx_whoosh),
       ("click", sfx_click), ("tick", sfx_tick), ("pop", sfx_pop), ("chime", sfx_chime), ("riser", sfx_riser)]

# ----------------------------------------------------------------- analysis
def band_db(x, f0, f1, nper=1 << 15):
    f, p = signal.welch(x, SR, nperseg=nper)
    m = (f >= f0) & (f < f1)
    return 10 * np.log10(p[m].sum() + 1e-20)

def centroid(x, nper=4096):
    f, t, S = signal.stft(x, SR, nperseg=nper)
    P = np.abs(S) ** 2; w = P.sum(0); c = (f[:, None] * P).sum(0) / (w + 1e-20)
    keep = w > w.max() * 1e-4
    return float(np.average(c[keep], weights=w[keep]))

def check_bed(x, loop):
    rep = {}
    mono = x.mean(1)
    rep["max_abs"] = float(np.abs(x).max()); rep["dc"] = [float(x[:, 0].mean()), float(x[:, 1].mean())]
    rep["centroid_hz"] = centroid(mono)
    a, b = int(27 * SR), int(200 * SR)
    seg = mono[a:b]
    rep["band_30_300_db"] = band_db(seg, 30, 300); rep["band_300_3k_db"] = band_db(seg, 300, 3000)
    rep["lowmid_gap_db"] = rep["band_30_300_db"] - rep["band_300_3k_db"]
    rep["low_40_200_vs_300_3k_db"] = band_db(seg, 40, 200) - rep["band_300_3k_db"]
    gaps = []
    for s in range(27, 199, 10):
        w = mono[int(s * SR):int((s + 10) * SR)]
        gaps.append(band_db(w, 30, 300, 1 << 14) - band_db(w, 300, 3000, 1 << 14))
    rep["gap_min_over_10s_windows_db"] = float(min(gaps))
    # intro
    w = mono[int(2 * SR):int(26 * SR)]
    rep["intro_gap_db"] = band_db(w, 30, 300) - band_db(w, 300, 3000)
    rep["centroid_intro_hz"] = centroid(w); rep["centroid_groove_hz"] = centroid(seg)
    # discontinuities: max sample step vs. typical
    d = np.abs(np.diff(mono)); rep["max_step"] = float(d.max()); rep["p999_step"] = float(np.percentile(d, 99.9))
    for name, tm in (("lift_27", 27.0), ("groove_end_200", 200.0), ("cadence_232", 232.0)):
        i = int(tm * SR); rep["max_step_near_" + name] = float(d[i - 480:i + 480].max())
    rep["fade_end_last_sample"] = float(np.abs(x[-1]).max())
    lm = loop.mean(1); dl = np.abs(np.diff(lm))
    rep["loop_join_step"] = float(abs(lm[0] - lm[-1])); rep["loop_p999_step"] = float(np.percentile(dl, 99.9))
    rep["loop_max_abs"] = float(np.abs(loop).max())
    return rep

# ----------------------------------------------------------------- main
def main(what):
    do = lambda k: what in (k, "all")
    markers = dict(
        bpm=BPM, beat_s=BEAT, bar_s=BAR, key="D major", progression="Dmaj9 - A(add9) - Bm9 - Gmaj9(6), one bar each",
        sections=[
            dict(name="intro_sparse_tense", start=0.0, end=T_LIFT, note="pulsing low piano D + dark Dsus4/Asus4 pad, filtered"),
            dict(name="lift", start=T_LIFT, end=T_LIFT + 3.5, note="full chords enter, pad filter opens over ~3.5 s; downbeat at 27.0"),
            dict(name="groove", start=T_LIFT, end=T_THIN, note="steady groove; variation block changes every 8 bars (stab rhythm, hats, bass pickup)"),
            dict(name="groove_thin", start=T_THIN, end=T_CAD, note="stabs simplified, hats drop out"),
            dict(name="cadence_resolve", start=T_CAD, end=T_END, note="IV (232.0) - V (233.3) - I (234.6) then decay to silence"),
        ],
        variation_boundaries_s=[round(T_LIFT + 8 * i * BAR, 3) for i in range(1, 9) if T_LIFT + 8 * i * BAR < T_THIN],
        bar_downbeats_from_lift_s=[round(T_LIFT + i * BAR, 3) for i in range(0, 8)],
        loop=dict(file="music-loop.wav", bars=16, duration_s=round(16 * BAR, 4)),
    )
    bed = loop = None
    if do("bed"):
        print("rendering bed...", flush=True)
        x = build_bed()
        x, i, tp = master_to_lufs(x, os.path.join(OUT, "music-bed.wav"))
        print(f"music-bed: {len(x)/SR:.2f}s LUFS {i:.2f} TP {tp:.2f}")
        np.save(os.path.join(TMP, "bed.npy"), x)
        markers["music_bed"] = dict(file="music-bed.wav", duration_s=len(x) / SR, lufs=i, true_peak_dbtp=tp)
        with open(os.path.join(OUT, "music-bed.json"), "w") as f: json.dump(markers, f, indent=2)
    if do("loop"):
        print("rendering loop...", flush=True)
        y = build_loop()
        y, i, tp = master_to_lufs(y, os.path.join(OUT, "music-loop.wav"))
        print(f"music-loop: {len(y)/SR:.2f}s LUFS {i:.2f} TP {tp:.2f}")
        np.save(os.path.join(TMP, "loop.npy"), y)
    if do("sfx"):
        for name, fn in SFX:
            y = fn(); p = os.path.join(OUT, name + ".wav")
            write_wav(p, y); i, tp = measure(p)
            print(f"{name}: {len(y)/SR:.3f}s peak {20*np.log10(np.abs(y).max()):.2f} dBFS  LUFS(int) {i:.1f}  TP {tp:.2f}")
    if do("audition"):
        parts = []; gap = np.zeros((int(0.5 * SR), 2), np.float32)
        for name, fn in SFX:
            m = fn(); parts += [np.stack([m, m], 1), gap]
        bed = wavfile.read(os.path.join(OUT, "music-bed.wav"))[1] if False else None
        raw = subprocess.run([FFMPEG, "-v", "error", "-i", os.path.join(OUT, "music-bed.wav"), "-ss", "17", "-t", "20",
                              "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True).stdout
        seg = np.frombuffer(raw, np.float32).reshape(-1, 2).copy()
        k = int(0.01 * SR); seg[:k] *= np.linspace(0, 1, k)[:, None]; seg[-k:] *= np.linspace(1, 0, k)[:, None]
        parts.append(seg)
        y = np.concatenate(parts); p = os.path.join(OUT, "audition.wav"); write_wav(p, y)
        i, tp = measure(p); print(f"audition: {len(y)/SR:.2f}s LUFS {i:.1f} TP {tp:.2f}")
    if do("check"):
        def rd(name):
            raw = subprocess.run([FFMPEG, "-v", "error", "-i", os.path.join(OUT, name), "-f", "f32le", "-ac", "2",
                                  "-ar", str(SR), "-"], capture_output=True).stdout
            return np.frombuffer(raw, np.float32).reshape(-1, 2)
        rep = check_bed(rd("music-bed.wav"), rd("music-loop.wav"))
        print(json.dumps({k: float(v) if np.isscalar(v) else [float(q) for q in v] for k, v in rep.items()}, indent=2))

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "all")
