"""usage: transcribe.py audio.wav out.words.json"""
import json, sys, mlx_whisper
r = mlx_whisper.transcribe(sys.argv[1], path_or_hf_repo="mlx-community/whisper-large-v3-turbo", word_timestamps=True, language="en")
words = [{"word": w["word"].strip(), "start": round(w["start"], 3), "end": round(w["end"], 3)}
         for s in r["segments"] for w in s.get("words", [])]
json.dump({"text": r["text"], "language": r.get("language"), "words": words}, open(sys.argv[2], "w"), indent=1)
print(f"{len(words)} words")
