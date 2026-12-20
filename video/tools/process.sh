#!/usr/bin/env bash
# usage: process.sh <part> <input.mov|mp4|webm>   (webm from the recorder has a sibling <name>.meta.json)
set -euo pipefail
PART="${1:?part}"; IN="${2:?input}"
T="$(cd "$(dirname "$0")" && pwd)"; OUT="$T/../public/me"; PY="$T/.venv/bin/python"
FF=/opt/homebrew/bin/ffmpeg
mkdir -p "$OUT"; [ -f "$IN" ] || { echo "no such file: $IN"; exit 1; }
stage() { STAGE="$1"; STAGE_T=$(date +%s); echo "== $1"; }
done_() { echo "   $STAGE: $(( $(date +%s) - STAGE_T ))s" | tee -a "$TIMES"; }
TIMES="$(mktemp)"; trap 'rm -f "$TIMES"' EXIT

stage "1/4 sync"
# Preferred: offset (seconds into the file where script t=0 is) from the recorder's <input>.meta.json.
# Fallback / refinement: the 1 kHz beep (t=0 = beep end). A beep within 0.5 s of the offset wins, since it is measured in the audio itself.
META="${IN%.*}.meta.json"; OFFSET=""
[ -f "$META" ] && OFFSET="$("$PY" -c 'import json,sys;print(json.load(open(sys.argv[1]))["offset"])' "$META")"
B="$("$PY" "$T/detect_beep.py" "$IN" 2>/dev/null || true)"
BEEP="$(echo "$B" | "$PY" -c 'import json,sys
try: print(json.loads(sys.stdin.read())["end"])
except Exception: print("")')"
if [ -n "$OFFSET" ] && [ -n "$BEEP" ] && "$PY" -c "import sys;sys.exit(0 if abs($BEEP-$OFFSET)<0.5 else 1)"; then
  START="$BEEP"; echo "   offset $OFFSET s, beep end $BEEP s -> using the beep (delta $("$PY" -c "print(round($BEEP-$OFFSET,3))") s)"
elif [ -n "$OFFSET" ]; then START="$OFFSET"; echo "   no usable beep; using recorder offset $OFFSET s"
elif [ -n "$BEEP" ]; then START="$BEEP"; echo "   beep end $BEEP s"
else echo "   no offset and no beep found"; exit 2; fi
echo "   t=0 at ${START}s"; done_

stage "2/4 audio"
AF="highpass=f=80,afftdn=nr=8:nf=-45,acompressor=threshold=-21dB:ratio=2.5:attack=15:release=200:makeup=1"
STATS="$($FF -hide_banner -nostats -ss "$START" -i "$IN" -vn -ac 1 -af "$AF,loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')"
g() { echo "$STATS" | "$PY" -c "import json,sys;print(json.load(sys.stdin)['$1'])"; }
$FF -v error -y -ss "$START" -i "$IN" -vn -ac 1 -ar 48000 -af "$AF,loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true,aresample=48000" -c:a pcm_s16le "$OUT/$PART.wav"
done_

stage "3/4 matte (RVM) + VP9 alpha"
"$PY" "$T/matte.py" "$IN" "$OUT/$PART.webm" "$OUT/$PART.json" "$START"
done_

stage "4/4 transcribe"
"$PY" "$T/transcribe.py" "$OUT/$PART.wav" "$OUT/$PART.words.json"
done_

stage "retime"
${NODE:-node} "$T/retime.mjs" "$PART"; done_

echo; echo "Stage timings:"; cat "$TIMES"
echo "Wrote $OUT/$PART.{wav,webm,json,words.json}"

