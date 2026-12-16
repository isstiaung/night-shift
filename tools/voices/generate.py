"""
Records the radio lines with AI4Bharat's Indic Parler-TTS and checks each take by
transcribing it back. Takes that drop or mangle words are thrown away and retried.

  python tools/voices/generate.py [mps|cpu] [--force] [--retake=key,key]

--retake records the named lines again with fresh seeds and a stricter bar, and keeps
the new take only if it beats the old one.

Reads  tools/voices/lines.json   (from: npx tsx tools/voices/lines.ts)
Writes tools/voices/out/<key>.mp3 (then run node tools/voices/upload.mjs), tools/voices/manifest.json, src/voices.gen.ts
"""
import difflib, json, os, re, subprocess, sys, tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from faster_whisper import WhisperModel
from parler_tts import ParlerTTSForConditionalGeneration
from transformers import AutoTokenizer

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "tools" / "voices"
OUT = ROOT / "tools" / "voices" / "out"  # local copies; upload.mjs puts them online
DEVICE = next((a for a in sys.argv[1:] if not a.startswith("-")), "cpu")
FORCE = "--force" in sys.argv
RETAKE = set(next((a.split("=", 1)[1].split(",") for a in sys.argv if a.startswith("--retake=")), []))
TAKES = 10 if RETAKE else 4       # tries per line before settling for the best one
GOOD = 0.985 if RETAKE else 0.93  # transcription match that counts as a clean take
SEED0 = 5 if RETAKE else 1

CLEAR = " The recording is very clear and close, with no background noise."
# Each character: voices to audition (the first to read cleanly is cast), and how they speak.
CAST = {
    "HORNBILL": (["Mary"], "{n} speaks in a low, tense, slightly fast voice, a pilot under strain who stays in control."),
    "CORAL STAR": (["Swapna", "Gauri", "Nisha"], "{n} speaks slowly in a low, dry, weathered voice, an old sailor who is never in a hurry."),
    "SHANTA": (["Kavya", "Meera", "Priya"], "{n} speaks slowly and deliberately in a low, calm, slightly amused voice, an elderly woman."),
    "HIMADRI": (["Thoma", "Raghav", "Ravi"], "{n} speaks in a warm, precise, good-humoured voice at a moderate pace, a scientist."),
    "MARIGOLD": (["Kabir", "Vikas", "Tarun"], "{n} speaks slowly in a very calm, gentle, unhurried voice, almost serene."),
    "NARRATOR": (["Meera", "Gauri", "Thoiba"], "{n} speaks at a slightly fast, natural pace in a calm, low, warm voice, a storyteller reading aloud late at night."),
    "ANDAMAN RADIO": (["Sneha", "Riya", "Tisha"], "{n} speaks in a bright, brisk, friendly voice at a moderate pace, a radio operator."),
}
OPERATOR = "{n} speaks in a flat, calm, professional voice at a moderate pace, a radio operator reading out an instrument."
# Voices for lines joined at run time from recorded pieces (src/voiceparts.ts).
PART_CAST = {
    "~caller-a": ("Riya", "{n} speaks in a tense, slightly fast voice, a sailor in trouble who is keeping calm."),
    "~caller-b": ("Raghav", "{n} speaks in a low, tense, slightly fast voice, a sailor in trouble who is keeping calm."),
    "~operator-a": ("Aakash", OPERATOR),
    "~operator-b": ("Nisha", OPERATOR),
}
STATION_VOICES = {
    "LISBON": "Dinesh", "REYKJAVÍK": "Jatin", "SINGAPORE": "Aakash", "PERTH": "Vikas", "SAN FRANCISCO": "Tarun",
    "LONGYEARBYEN": "Jatin", "DIKSON": "Ravi", "CAPE TOWN": "Tisha", "HOBART": "Dinesh", "KOCHI": "Priya",
}

DIGITS = "zero one two three four five six seven eight nine".split()
TEENS = "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()


def say_int(n: int) -> str:
    if n < 10: return DIGITS[n]
    if n < 20: return TEENS[n - 10]
    return TENS[n // 10] + ("-" + DIGITS[n % 10] if n % 10 else "")


def spoken(text: str) -> str:
    """Numbers the way a radio operator reads them: bearings and times digit by digit."""
    each = lambda s: " ".join(DIGITS[int(c)] for c in s)
    text = re.sub(r"\b(\d\d):(\d\d)\b", lambda m: each(m[1] + m[2]), text)
    text = re.sub(r"\b(\d{1,2})\.(\d)\b", lambda m: f"{say_int(int(m[1]))} point {DIGITS[int(m[2])]}", text)
    text = re.sub(r"\b\d{3}\b", lambda m: each(m[0]), text)
    if re.fullmatch(r"\d", text): text = DIGITS[int(text)].capitalize() + "."
    # The model stumbles on the accented letter; the plain spelling is said the same way.
    text = text.replace("AIS", "A I S").replace("Reykjavík", "Reykjavik")
    # Names the model mispronounces, respelled for it. SAY_AS="Recife=Reh-see-fee" tries one out with --retake.
    for pair in filter(None, os.environ.get("SAY_AS", "").split(",")):
        ours, theirs = pair.split("=", 1)
        text = text.replace(ours, theirs)
    return text


WORD_NUM = {w: str(i) for i, w in enumerate(DIGITS)} | {w: str(i + 10) for i, w in enumerate(TEENS)} | {
    w: str(i * 10) for i, w in enumerate(TENS) if w != "_"} | {"oh": "0"}
# A digit said on its own is often written down as a word that sounds the same.
SOUNDS_LIKE = {"won": "1", "to": "2", "too": "2", "tree": "3", "for": "4", "fore": "4", "ate": "8", "nein": "9", "sex": "6", "hero": "0"}


def canon(text: str) -> str:
    """Flatten text so "two one eight", "218" and "Two-one-eight." all compare equal."""
    text = text.lower().replace("i'm", "i am")
    # Spellings the transcriber prefers; the sound is the same.
    for ours, theirs in (("kilometres", "kilometers"), ("programme", "program"), ("dikson", "dixon"), ("reykjavík", "reykjavik"), ("st. john", "saint john")):
        text = text.replace(ours, theirs)
    words = re.findall(r"[a-z]+|\d", text)
    out = []
    for w in words:
        if w == "point": continue  # "28 point 2" is heard back as "28.2"
        d = WORD_NUM.get(w, w)
        # "twenty" followed by "two" is 22, not 202.
        if out and len(d) == 1 and d.isdigit() and len(out[-1]) == 2 and out[-1].endswith("0") and out[-1].isdigit():
            out[-1] = out[-1][0] + d
        else:
            out.append(d)
    return "".join(out)


def score(target: str, heard: str) -> float:
    a, b = canon(target), canon(heard)
    if a.isdigit() and len(a) == 1:
        b = SOUNDS_LIKE.get(b, b)
    r = difflib.SequenceMatcher(None, a, b).ratio()
    # Every number must come back exactly: a wrong bearing is worse than a wrong word.
    if re.sub(r"\D", "", a) != re.sub(r"\D", "", b):
        r -= 0.1
    # A take that loses its ending, or rambles on past it, is no good however well the rest matches.
    if a[-12:] not in b[-24:] and difflib.SequenceMatcher(None, a[-12:], b[-12:]).ratio() < 0.7:
        r -= 0.2
    return r


print(f"loading models on {DEVICE}…", flush=True)
NAME = "ai4bharat/indic-parler-tts"
model = ParlerTTSForConditionalGeneration.from_pretrained(NAME).to(DEVICE)
tok = AutoTokenizer.from_pretrained(NAME)
dtok = AutoTokenizer.from_pretrained(model.config.text_encoder._name_or_path)
ears = WhisperModel("small.en", device="cpu", compute_type="int8")
SR = model.config.sampling_rate
tmp = Path(tempfile.mkdtemp())


LONG = 150  # characters; the model slurs and rambles on lines much longer than this


def breaths(text: str) -> list[str]:
    """Split a long line at sentence ends into roughly equal parts the model can manage."""
    if len(text) <= LONG: return [text]
    sentences = re.findall(r"[^.?!]+[.?!]+\s*", text) or [text]
    parts, n = [""], -(-len(text) // LONG)
    for sen in sentences:
        if parts[-1] and len(parts[-1]) + len(sen) / 2 > len(text) / n: parts.append("")
        parts[-1] += sen
    return [p.strip() for p in parts if p.strip()]


def say(voice: str, style: str, text: str, seed: int):
    desc = style.format(n=voice) + CLEAR
    d = dtok(desc, return_tensors="pt").to(DEVICE)
    p = tok(spoken(text), return_tensors="pt").to(DEVICE)
    torch.manual_seed(seed)
    with torch.no_grad():
        a = model.generate(input_ids=d.input_ids, attention_mask=d.attention_mask,
                           prompt_input_ids=p.input_ids, prompt_attention_mask=p.attention_mask)
    return a.to("cpu").float().numpy().squeeze()


def take(voice: str, style: str, text: str, seed: int):
    gap = np.zeros(int(SR * 0.3), dtype="float32")
    a = np.concatenate([x for part in breaths(text) for x in (say(voice, style, part, seed), gap)][:-1])
    wav = tmp / f"t{seed}.wav"
    sf.write(wav, a, SR)
    segs, _ = ears.transcribe(str(wav), beam_size=5)
    heard = " ".join(s.text.strip() for s in segs)
    return a, score(spoken(text), heard), heard


def best_take(voice, style, text, takes=TAKES):
    best = None
    for seed in range(SEED0, SEED0 + takes):
        a, s, heard = take(voice, style, text, seed)
        if best is None or s > best[1]: best = (a, s, heard)
        if s >= GOOD: break
    return best


SHAPE = ("highpass=f=340,lowpass=f=3100,acompressor=threshold=-24dB:ratio=5:attack=5:release=80:makeup=4,"
         "acrusher=bits=11:mix=0.18")
TRIM = ("silenceremove=start_periods=1:start_threshold=-45dB,areverse,"
        "silenceremove=start_periods=1:start_threshold=-45dB,areverse")
LEVEL = -18.0  # mean dB that loudnorm's -17 LUFS works out to for these voices; pieces are matched to it


def radio(a, dest: Path, piece=False, clean=False):
    """Band-limit, compress and level each take so every voice sits the same on the air. The narrator is not on the air: clean."""
    wav = tmp / "final.wav"
    sf.write(wav, a, SR)
    enc = ["-ar", "22050", "-ac", "1", "-b:a", "40k", str(dest)]
    ff = ["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-af"]
    if clean:
        subprocess.run(ff + [f"{TRIM},highpass=f=70,loudnorm=I=-19:TP=-1.5:LRA=9"] + enc, check=True)
    elif not piece:
        subprocess.run(ff + [f"{TRIM},{SHAPE},loudnorm=I=-17:TP=-1.5:LRA=7"] + enc, check=True)
    else:
        # loudnorm needs a few seconds to measure, and a piece can be one word: set the gain by hand.
        mid = tmp / "mid.wav"
        subprocess.run(ff + [f"{TRIM},{SHAPE}", str(mid)], check=True)
        out = subprocess.run(["ffmpeg", "-i", str(mid), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
        mean = float(re.search(r"mean_volume: (-?[\d.]+)", out)[1])
        peak = float(re.search(r"max_volume: (-?[\d.]+)", out)[1])
        gain = min(LEVEL - mean, -1.5 - peak)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(mid), "-af", f"volume={gain:.1f}dB,afade=t=in:d=0.01"] + enc, check=True)
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(dest)],
                                capture_output=True, text=True, check=True).stdout)


def quiet_ends(mp3: Path, seconds: float):
    """
    How long a piece is quiet at its start and end. Half of a one-word clip can be the
    model's breathy tail. Cutting it off also cuts soft consonants, so the audio is left
    alone and the game overlaps these margins when it joins pieces.
    """
    out = subprocess.run(["ffmpeg", "-i", str(mp3), "-af", "silencedetect=noise=-32dB:d=0.04", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", out)]
    ends = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", out)]
    lead = ends[0] if starts and starts[0] <= 0.02 and ends else 0.0
    # A silence that runs to the end is either left open or closed within a frame of the end.
    open_end = len(starts) > len(ends) or (ends and seconds - ends[-1] < 0.08)
    tail = seconds - starts[-1] if starts and open_end else 0.0
    # Never claim more than half the clip, and leave a little of each margin in place.
    lead, tail = max(0.0, lead - 0.03), max(0.0, tail - 0.05)
    over = (lead + tail) / (seconds * 0.5) if seconds else 0
    if over > 1: lead, tail = lead / over, tail / over
    return round(lead, 2), round(tail, 2)


lines = json.loads((HERE / "lines.json").read_text())
mpath = HERE / "manifest.json"
manifest = json.loads(mpath.read_text()) if mpath.exists() and not FORCE else {"cast": {}, "lines": {}}
OUT.mkdir(parents=True, exist_ok=True)

# Auditions: each lead reads their longest line; the first voice to get it clean keeps the part.
for label, (voices, style) in CAST.items():
    if label in manifest["cast"]: continue
    mine = sorted((l for l in lines if l["label"] == label), key=lambda l: -len(l["text"]))
    if not mine: continue
    results = []
    for v in voices:
        _, s, heard = best_take(v, style, mine[0]["text"], takes=2)
        results.append((s, v))
        print(f"audition {label} / {v}: {s:.2f}  «{heard}»", flush=True)
        if s >= GOOD: break
    manifest["cast"][label] = max(results)[1]
    mpath.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")

for i, l in enumerate(lines, 1):
    key, label, text = l["key"], l["label"], l["text"]
    dest = OUT / f"{key}.mp3"
    old = manifest["lines"].get(key)
    if old and dest.exists() and key not in RETAKE: continue
    if label in PART_CAST: voice, style = PART_CAST[label]
    elif label in CAST: voice, style = manifest["cast"][label], CAST[label][1]
    else:
        if label not in STATION_VOICES: print(f"  WARNING: no voice set for {label}; using the default operator. Add it to CAST or STATION_VOICES.", flush=True)
        voice, style = STATION_VOICES.get(label, "Dinesh"), OPERATOR
    a, s, heard = best_take(voice, style, text)
    if old and dest.exists() and key in RETAKE and s <= old["score"]:
        print(f"[{i}/{len(lines)}] {label} retake no better ({s:.2f} vs {old['score']:.2f}), kept the old one  «{heard}»", flush=True)
        continue
    dur = radio(a, dest, piece=label in PART_CAST, clean=label == "NARRATOR")
    manifest["lines"][key] = {"label": label, "voice": voice, "score": round(s, 3), "seconds": round(dur, 2), "text": text, "heard": heard}
    if label in PART_CAST:
        manifest["lines"][key]["quiet"] = quiet_ends(dest, dur)
    mpath.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    print(f"[{i}/{len(lines)}] {label} ({voice}) {s:.2f} {dur:.1f}s{'' if s >= GOOD else '  <-- CHECK: «' + heard + '»'}", flush=True)

# Drop recordings of lines that no longer exist, then tell the game what it has.
keep = {l["key"] for l in lines}
for f in OUT.glob("*.mp3"):
    if f.stem not in keep: f.unlink()
manifest["lines"] = {k: v for k, v in manifest["lines"].items() if k in keep}
mpath.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
quiet = "".join(f"  ['{k}', [{v['quiet'][0]}, {v['quiet'][1]}]],\n" for k, v in sorted(manifest["lines"].items()) if "quiet" in v)
rows = "".join(f"  ['{k}', {v['seconds']}],\n" for k, v in sorted(manifest["lines"].items()))
(ROOT / "src" / "voices.gen.ts").write_text(
    "// Generated by tools/voices/generate.py. Recorded radio lines: key -> seconds.\n"
    f"export const VOICES = new Map<string, number>([\n{rows}]);\n"
    "\n// Pieces only: seconds of quiet at the [start, end], overlapped when pieces are joined.\n"
    f"export const QUIET = new Map<string, [number, number]>([\n{quiet}]);\n")
weak = [v for v in manifest["lines"].values() if v["score"] < GOOD]
print(f"done: {len(manifest['lines'])} lines, {len(weak)} below {GOOD}")
