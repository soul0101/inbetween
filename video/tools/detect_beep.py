"""Find the first ~1 kHz tone burst in a media file. Prints beep start and end (seconds) as JSON."""
import json, subprocess, sys
import numpy as np
from scipy.signal import stft

FFMPEG = "/opt/homebrew/bin/ffmpeg"
SR = 16000

def main(path):
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype=np.float32)
    n = 512  # 32 ms window, 16 ms hop -> hop of 8 ms below
    hop = 128
    f, t, Z = stft(x, fs=SR, nperseg=n, noverlap=n - hop, boundary=None, padded=False)
    P = np.abs(Z) ** 2
    band = (f >= 940) & (f <= 1060)
    wide = (f >= 100) & (f <= 6000)
    tone = P[band].sum(0)
    tot = P[wide].sum(0) + 1e-12
    ratio = tone / tot
    db = 10 * np.log10(tone + 1e-12)
    ok = (ratio > 0.55) & (db > db.max() - 35) & (10 * np.log10(tot) > -70)
    # first run of >= 100 ms (beep is 150 ms)
    need = int(0.10 / (hop / SR))
    i, N = 0, len(ok)
    while i < N:
        if ok[i]:
            j = i
            while j < N and ok[j]:
                j += 1
            if j - i >= need:
                start = t[i]
                end = t[j - 1]
                print(json.dumps({"start": round(float(start), 3), "end": round(float(end), 3),
                                  "dur": round(float(end - start), 3)}))
                return
            i = j
        else:
            i += 1
    print(json.dumps({"error": "no beep found"}))
    sys.exit(2)

main(sys.argv[1])
