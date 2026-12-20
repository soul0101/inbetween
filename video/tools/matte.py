"""RVM matte -> VP9 alpha webm. usage: matte.py in out.webm out.json start_seconds"""
import json, subprocess, sys, time, os
import numpy as np, torch
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "rvm"))
from model import MattingNetwork  # official RVM code, read and reviewed

FFMPEG = "/opt/homebrew/bin/ffmpeg"
FFPROBE = "/opt/homebrew/bin/ffprobe"
inp, out, meta, start = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
variant = os.environ.get("RVM_VARIANT", "resnet50")
H = 1080
FPS = 30

pr = json.loads(subprocess.run([FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries",
    "stream=width,height:stream_side_data=rotation:stream_tags=rotate", "-of", "json", inp],
    capture_output=True, text=True, check=True).stdout)
s = pr["streams"][0]
sw, sh = s["width"], s["height"]
rot = 0
for sd in s.get("side_data_list", []) or []:
    rot = int(sd.get("rotation", 0))
if abs(rot) in (90, 270):
    sw, sh = sh, sw
W = int(round(sw * H / sh / 2)) * 2
ds = float(os.environ.get("RVM_DS", 0.25 if sh <= 1440 else 0.125))
# ds applies to the working frame (height 1080). 4K sources are decoded straight to 1080p.
dev = "mps" if torch.backends.mps.is_available() else "cpu"
model = MattingNetwork(variant).eval()
model.load_state_dict(torch.load(os.path.join(HERE, "rvm", f"rvm_{variant}.pth"), map_location="cpu", weights_only=True))
model = model.to(dev)

dec = subprocess.Popen([FFMPEG, "-v", "error", "-ss", str(start), "-i", inp, "-an", "-vf", f"fps={FPS},scale={W}:{H}:flags=lanczos",
    "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
enc = subprocess.Popen([FFMPEG, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
    "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-b:v", "0", "-crf", "24", "-row-mt", "1",
    "-deadline", "good", "-cpu-used", "2", out], stdin=subprocess.PIPE)

fsz = W * H * 3
rec = [None] * 4
n = 0
bx0, by0, bx1, by1 = W, H, -1, -1
t_start = time.time()
with torch.no_grad():
    while True:
        buf = dec.stdout.read(fsz)
        if len(buf) < fsz:
            break
        fr = torch.from_numpy(np.frombuffer(buf, np.uint8).reshape(H, W, 3).copy()).to(dev)
        src = fr.permute(2, 0, 1).float().div(255).unsqueeze(0)
        fgr, pha, *rec = model(src, *rec, ds)
        rgba = torch.cat([fgr, pha], 1)[0].permute(1, 2, 0).mul(255).round().clamp(0, 255).to(torch.uint8).cpu().numpy()
        enc.stdin.write(rgba.tobytes())
        a = rgba[..., 3] > 20
        if a.any():
            ys = np.where(a.any(1))[0]; xs = np.where(a.any(0))[0]
            bx0, bx1 = min(bx0, xs[0]), max(bx1, xs[-1]); by0, by1 = min(by0, ys[0]), max(by1, ys[-1])
        n += 1
        if n % 60 == 0:
            print(f"  matte {n} frames  {n / (time.time() - t_start):.2f} fps", file=sys.stderr, flush=True)
enc.stdin.close(); enc.wait(); dec.wait()
el = time.time() - t_start
bbox = {"x": int(bx0), "y": int(by0), "w": int(bx1 - bx0 + 1), "h": int(by1 - by0 + 1)} if bx1 >= 0 else None
json.dump({"w": W, "h": H, "bbox": bbox, "duration": round(n / FPS, 3), "fps": FPS, "frames": n,
           "rvm": {"variant": variant, "downsample_ratio": ds, "device": dev, "fps": round(n / el, 2)}},
          open(meta, "w"), indent=1)
print(f"matte done: {n} frames in {el:.1f}s = {n / el:.2f} fps ({variant}, ds={ds}, {dev})", file=sys.stderr)
