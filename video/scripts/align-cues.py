"""Re-derive caption cues from the recorded takes.

Reads public/me/<part>.words.json (mlx-whisper word timestamps, take time) and the corrected cue texts below
(what was actually said, with ASR spelling fixed), aligns them character by character, and writes
src/data/subtitles.json: per cue part-relative at/end and per-word timings (part time = take time - TRIM[part]).
Run: python3 scripts/align-cues.py   (from video/)
"""
import json, re, difflib

# Seconds of each take skipped at the part start (leading silence). Must match TAKE_TRIM in src/timing.ts.
TRIM = {"pain": 1.0, "product": 0.55, "build": 0.6, "nexus": 0.5, "walkthrough": 0.0, "feature": 0.6}

CUES = {
    "pain": [
        "Animation is slow, expensive and skilled work.",
        "Rigging one character takes a day.",
        "And a one-minute explainer from a studio costs thousands.",
        "AI video looks like a shortcut,",
        "but every generation is a new roll of the dice.",
        "A different face, a different room, and you pay for every retry.",
        "Small teams who just want a simple animated film are stuck in between.",
        "So, I built Inbetween.",
    ],
    "product": [
        "You paste a script and a team of models make the parts of a film.",
        "The cast, the sets, the staging.",
        "Code rigs and animates them, so the film is consistent",
        "and every piece can be changed with a sentence.",
    ],
    "build": [
        "I built it in Claude Code, through Fireworks Nexus.",
        "Open plus closed: one orchestrator, 53 agents.",
        "Opus took the engine and the visuals.",
        "Sonnet tested. Haiku looked things up.",
        "Then Nexus Auto went further.",
        "It sent 88 routine turns to DeepSeek, an open model, without me asking.",
        "Here's the receipt from my Nexus dashboard.",
        "$54 saved in two days.",
        "$3 spent, against an estimated $57 on Claude Opus.",
    ],
    "nexus": [
        "That gave me the design.",
        "A film has many small jobs.",
        "Scripts, characters, scenes, edits.",
        "Each is a call to Nexus,",
        "and Nexus picks the best model.",
    ],
    "walkthrough": [
        (1, "Now let's make one."),
        (1, "Rosa's oven just died, and her street is raising money for a new one."),
        (1, "I paste in her story, five lines,"),
        (1, "and Nexus works out who's in it."),
        (2, "Then it draws everyone: Rosa, her neighbours, the bakery, even the bread."),
        (2, "This panel shows every job and the model Nexus picked for it."),
        (2, "I never chose one."),
        (3, "And Rosa arrives already rigged."),
        (3, "She can walk, wave, cheer,"),
        (3, "and she can look happy, worried or properly shocked."),
        (3, "Nobody placed a single bone."),
        (3, "If I want a pose, I just grab her hand and move it."),
        (3, "Same for the neighbours, all three of them."),
        (4, "I hit Animate, and under a minute after pasting, all five scenes are staged."),
        (5, "And it's not a slideshow."),
        (5, "The neighbours walk in, carry the new oven together, and everybody cheers."),
        (6, "Say I want Rosa in a red apron. I just ask."),
        (6, "It's a tiny job, so Nexus hands it to a small, fast model."),
        (6, "And under two seconds, with under a tenth of a cent."),
        (6, "And there's only one Rosa, so she's red in every scene."),
        (7, "Or I pick the bookcase and ask for bread shelves."),
        (7, "Only that piece changes. Nothing gets re-rolled."),
        (8, "Export, and it's a real video file, ready to post."),
        (9, "The whole film: 15 jobs, 9 cents."),
        (9, "On Claude Opus alone, about $1.30."),
    ],
    "feature": [
        "My favorite feature about Fireworks Nexus is Auto.",
        "I never have to pick a model,",
        "not in my coding agent and not in my app.",
        "While Opus was building the animation engine,",
        "Auto noticed 88 of my turns were routine",
        "and quietly sent them to DeepSeek.",
        "Inside Inbetween, it does the same thing, job by job.",
        "One scene went to DeepSeek, the next to GLM.",
        "I didn't write a single line of routing code.",
        "It just picks the right model, every single time.",
    ],
}

# Speech onsets the ASR missed (it puts the first word at 0.00): take time of the first word, from the waveform.
ONSET = {"product": 0.87, "build": 0.92}

norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())


def align(part):
    asr = json.load(open(f"public/me/{part}.words.json"))["words"]
    if part in ONSET:
        asr[0]["start"] = max(asr[0]["start"], ONSET[part])
    # ASR chars with times
    a_chars, a_t = [], []
    for w in asr:
        n = norm(w["word"])
        for i, ch in enumerate(n):
            a_chars.append(ch)
            a_t.append(w["start"] + (w["end"] - w["start"]) * (i + 0.5) / max(1, len(n)))
    a_word_of = []
    for k, w in enumerate(asr):
        a_word_of += [k] * len(norm(w["word"]))
    cues = [c if isinstance(c, tuple) else (None, c) for c in CUES[part]]
    words = []  # (cue index, token)
    for ci, (_, text) in enumerate(cues):
        for tok in text.split():
            words.append((ci, tok))
    c_chars, c_word_of = [], []
    for k, (_, tok) in enumerate(words):
        n = norm(tok)
        c_chars += list(n)
        c_word_of += [k] * len(n)
    sm = difflib.SequenceMatcher(None, "".join(c_chars), "".join(a_chars), autojunk=False)
    cmap = {}
    for blk in sm.get_matching_blocks():
        for j in range(blk.size):
            cmap[blk.a + j] = blk.b + j
    out = []
    for k, (ci, tok) in enumerate(words):
        idx = [i for i, w in enumerate(c_word_of) if w == k]
        hit = [cmap[i] for i in idx if i in cmap]
        if hit:
            aw = sorted(set(a_word_of[h] for h in hit))
            st, en = asr[aw[0]]["start"], asr[aw[-1]]["end"]
        else:
            st = en = None
        out.append([ci, tok, st, en, len(hit) / max(1, len(idx))])
    # fill unmatched by interpolation between neighbours
    for k, o in enumerate(out):
        if o[2] is None:
            prev = next((out[j][3] for j in range(k - 1, -1, -1) if out[j][3] is not None), 0)
            nxt = next((out[j][2] for j in range(k + 1, len(out)) if out[j][2] is not None), prev + 0.3)
            o[2], o[3] = prev, nxt
            print(f"  ! {part}: '{o[1]}' unmatched, placed {prev:.2f}-{nxt:.2f}")
        elif o[4] < 0.6:
            print(f"  ? {part}: '{o[1]}' weak match {o[4]:.2f}")
    # words that share an ASR word (e.g. "open model" <- "OpenModel"): split its span evenly
    k = 0
    while k < len(out):
        j = k
        while j + 1 < len(out) and out[j + 1][2] == out[k][2] and out[j + 1][3] == out[k][3]:
            j += 1
        if j > k:
            s0, e0 = out[k][2], out[k][3]
            n = j - k + 1
            for m in range(n):
                out[k + m][2] = s0 + (e0 - s0) * m / n
                out[k + m][3] = s0 + (e0 - s0) * (m + 1) / n
        k = j + 1
    tr = TRIM[part]
    res = []
    for ci, (step, text) in enumerate(cues):
        ws = [o for o in out if o[0] == ci]
        cue = {"part": part}
        if step is not None:
            cue["step"] = step
        cue["at"] = round(ws[0][2] - tr, 2)
        cue["end"] = round(ws[-1][3] - tr, 2)
        cue["text"] = text
        cue["words"] = [[o[1], round(o[2] - tr, 2), round(o[3] - tr, 2)] for o in ws]
        res.append(cue)
    return res


if __name__ == "__main__":
    all_cues = []
    for part in CUES:
        cs = align(part)
        all_cues += cs
        for c in cs:
            print(f"{part:12s} {c.get('step', ''):>2} {c['at']:6.2f}-{c['end']:6.2f}  {c['text']}")
    doc = {
        "_note": "Generated by scripts/align-cues.py from the recorded takes (public/me/*.words.json). Times are seconds "
        "relative to the part's start (take time - TAKE_TRIM). `words` = [token, at, end]. Edit the texts in the script, not here.",
        "cues": all_cues,
    }
    json.dump(doc, open("src/data/subtitles.json", "w"), indent=1)
