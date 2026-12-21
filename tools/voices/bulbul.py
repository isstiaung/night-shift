"""
Records chosen roles with Sarvam's Bulbul v4 (hosted, Indian English) and checks each take by
transcribing it back, the same way generate.py does for the local model.

  python tools/voices/bulbul.py [LABEL ...]        # default: every role in CAST

Needs SARVAM_API_KEY in .env at the repo root. The text of each line is sent to Sarvam.
Reads  tools/voices/lines.json   (from: npx tsx tools/voices/lines.ts)
Writes tools/voices/out/<key>.mp3 (then run node tools/voices/upload.mjs), tools/voices/manifest.json, src/voices.gen.ts
"""
import base64, difflib, json, re, subprocess, sys, tempfile, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "tools" / "voices"
OUT = ROOT / "tools" / "voices" / "out"  # local copies; upload.mjs puts them online
OUT.mkdir(parents=True, exist_ok=True)
KEY = next(l.split("=", 1)[1].strip().strip("\"'") for l in (ROOT / ".env").read_text().splitlines() if l.startswith("SARVAM_API_KEY"))
MODEL = "bulbul:v4-flash"
GOOD = 0.93

# Bulbul has no emotion setting. Delivery comes from which voice and style is cast, plus pace and pitch.
# The Hindi "news" styles are the only ones with alarm in them, and they speak English well.
import os
LATHA = os.environ.get("LATHA", "sanchita_en_insurance")  # set LATHA=<voice> to audition another
CALM = dict(pace=1.0, pitch=0.0, temperature=0.6)
ALARM = dict(pace=1.15, pitch=0.1, temperature=1.0)
JOY = dict(pace=1.15, pitch=0.2, temperature=1.0)
CAST = {
    "NARRATOR": dict(speaker="shubh_en_narration_gentle", clean=True, pace=1.1, pitch=0.0, temperature=0.6),
    "SHANTA": dict(speaker="zarina_en_conversation", **CALM),
    "CORAL STAR": dict(speaker=LATHA, **CALM),
    "HIMADRI": dict(speaker="dev_en_conversational", **CALM),
    "MARIGOLD": dict(speaker="sarang_en_narration", pace=0.95, pitch=0.0, temperature=0.6),
    "ANDAMAN RADIO": dict(speaker="ishita_en_customer", **CALM),
    "KOCHI": dict(speaker="roopa_en_conversational", **CALM),
    "MUMBAI": dict(speaker="kalpit_en_edtech", **CALM),
    # The Magpie: a thief who is enjoying herself. Rohan: the coast guard officer chasing her.
    "MAGPIE": dict(speaker="ritu_en_reels", pace=1.05, pitch=0.05, temperature=0.9),
    "COAST GUARD": dict(speaker="ashwin_en_sports", **CALM),
    # Three Lights: Doctor Nila in the seaplane, Arun on the freighter. Ishaan on the yacht is recorded by eleven.py:
    # Bulbul has no frightened man.
    "DOCTOR": dict(speaker="shabana_en_edtech", **CALM),
    "BANYAN": dict(speaker="rohan_en_recovery", **CALM),
    # The foreign stations are recorded by eleven.py, in voices with the accent of the place.
    "~operator-a": dict(speaker="nachiket_en_ads", **CALM),
    "~operator-b": dict(speaker="neha_en_customer", **CALM),
    # The player, in the voice they chose on the board: a woman or a man.
    "YOU~a": dict(speaker="aparna_en_companion", **CALM),
    "YOU~b": dict(speaker="deven_en_conversation", **CALM),
}
# The callers in The Watch and Open water. One person each, in more than one style of the same voice.
RELIEF = ("I can hear the plane", "Flare away", "You are right over us")
# Meera has one voice in two styles: the news style when she is in danger, the conversational one otherwise.
# Latha is plain-spoken, and worn down once the boat is adrift: a little slower and lower for those lines.
# Not much: a slow pace with a low pitch is what made an earlier voice for her sound sultry.
LATHA_GRIM = ("No engine", "Then here is the other half", "One thing I can give you exactly")
MEERA_ALARM = ("Any station", "It is black to the south", "There is a boat down there", "Engine is gone", "One hour ten out of",
               # What she says while you work, and when your position reaches her.
               "Still here. Still flying", "Two stations?", "Hello? Are you still there", "That cannot be right", "I am watching the fuel", "Then Ireland is dead ahead", "Are you sure? All right",
               "The light is going fast", "One line and a sunset", "Hello? Night shift? It is getting dark", "The sun is gone",
               "Still nothing but haze", "I am flying circles", "Land? I wish!", "The fuel light has come on",
               "The lightning is getting closer", "Three stations and none", "Night shift! Are you still there", "Land? There is only black water",
               "The storm is closing in", "West. Out over", "West it is", "Into that?", "I see you! I see you", "Over here! Over here")
CHATTER = set(re.findall(r"\['(?:caller|operator)-[ab]', '((?:[^'\\]|\\.)*)'\]", (ROOT / "src" / "voiceparts.ts").read_text()))
# The strangers of The Watch and the daily signal (src/callers.ts) say how they feel; lines.json carries it as `mood`.
# Only Simran (caller-a) has a frightened style. The others are cast for character: an unhurried older woman, a dry
# older man, a bright younger woman and a cheerful young man.
STRANGERS = {
    "~caller-c": "chandrika_en_stories",
    "~caller-d": "rustom_en_suspense",
    "~caller-e": "shalini_en_companion",
    "~caller-f": "sunny_en_social",
}
SHORT = lambda t: len(t) < 40 and not t.endswith(("!", "?"))  # the set phrases, digits and station names a clue is joined from


def role(label: str, text: str, mood: str | None = None):
    if label in STRANGERS:
        if not mood: return dict(speaker=STRANGERS[label], pace=0.95, pitch=0.0, temperature=0.4)  # the pieces of a clue
        return dict(speaker=STRANGERS[label], **(JOY | dict(pace=1.05, pitch=0.1) if mood == "joy" else CALM))
    if mood and label == "~caller-a":
        return dict(speaker="simran_hi_social_excited", **JOY) if mood == "joy" else dict(speaker="simran_hi_news_breaking", **ALARM)
    if mood and label == "~caller-b":
        return dict(speaker="varun_en_ads", pace=1.05, pitch=0.1, temperature=0.9) if mood == "joy" else dict(speaker="varun_en_suspense", **CALM)
    if label == "CORAL STAR" and text.startswith(LATHA_GRIM): return dict(speaker=LATHA, pace=0.9, pitch=-0.08, temperature=0.45)
    if label == "HORNBILL":
        if text.startswith(MEERA_ALARM): return dict(speaker="shreya_hi_news", **ALARM)
        return dict(speaker="shreya_hi_conversational", pace=1.0, pitch=0.0, temperature=0.7)
    if label == "~caller-a":  # a woman: alarmed when in trouble
        if text in CHATTER: return dict(speaker="simran_en_conversation", **CALM)
        if text.startswith(RELIEF): return dict(speaker="simran_hi_social_excited", **JOY)
        # A fragment that starts mid-sentence is swallowed at speed: say those plainly, in the same voice.
        if SHORT(text): return dict(speaker="simran_en_conversation", pace=0.95, pitch=0.0, temperature=0.4)
        return dict(speaker="simran_hi_news_breaking", **ALARM)
    if label == "~caller-b":  # a man: tense but controlled. Bulbul has no alarmed man.
        # Relief in the brighter style of the same voice: the suspense style is too throaty for it.
        if text.startswith(RELIEF): return dict(speaker="varun_en_ads", pace=1.1, pitch=0.15, temperature=0.9)
        if SHORT(text): return dict(speaker="varun_en_suspense", pace=0.95, pitch=0.0, temperature=0.4)
        return dict(speaker="varun_en_suspense", pace=1.1 if text not in CHATTER else 1.0, pitch=0.0, temperature=0.8)
    return CAST.get(label)

DIGITS = "zero one two three four five six seven eight nine".split()
TEENS = "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
say_int = lambda n: DIGITS[n] if n < 10 else TEENS[n - 10] if n < 20 else TENS[n // 10] + ("-" + DIGITS[n % 10] if n % 10 else "")


def say_big(n: int) -> str:
    """Up to 9999 in words."""
    if n < 100: return say_int(n)
    th, rest = divmod(n, 1000)
    h, low = divmod(rest, 100)
    parts = ([f"{DIGITS[th]} thousand"] if th else []) + ([f"{DIGITS[h]} hundred"] if h else [])
    return " ".join(parts) + (f" and {say_int(low)}" if low else "")


def say_year(m) -> str:
    century, rest = int(m[1]), int(m[2])
    if rest == 0: return "two thousand" if century == 20 else "nineteen hundred"
    return f"{say_int(century)} {'oh ' + DIGITS[rest] if rest < 10 else say_int(rest)}"


def spoken(text: str) -> str:
    """Numbers the way a radio operator reads them: bearings and times digit by digit."""
    each = lambda s: " ".join(DIGITS[int(c)] for c in s)
    text = re.sub(r"\b(\d\d):(\d\d)\b", lambda m: each(m[1] + m[2]), text)
    text = re.sub(r"\b(\d{1,2})\.(\d)\b", lambda m: f"{say_int(int(m[1]))} point {DIGITS[int(m[2])]}", text)
    # A year is said as two pairs: "nineteen eighty-seven".
    text = re.sub(r"\b(19|20)(\d\d)\b(?![-–]\d| (?:kilometres|km|metres|degrees|hours)\b)", say_year, text)
    # A distance or a speed is said as a number, not spelt out digit by digit: "four hundred and twenty kilometres".
    text = re.sub(r"\b(\d{2,4})(?= (?:kilometres|km)\b)", lambda m: say_big(int(m[1])), text)
    text = re.sub(r"\b\d{3}\b", lambda m: each(m[0]), text)
    if re.fullmatch(r"\d", text): text = DIGITS[int(text)].capitalize() + "."
    # A piece is read as a sentence of its own, so it starts with a capital.
    text = text[:1].upper() + text[1:]
    # Words the voice swallows next to a name: a comma gives them room.
    text = text.replace("balloon Marigold", "balloon, Marigold")
    return text.replace("GMT", "G M T").replace("Reykjavík", "Reykjavik")


WORD_NUM = {w: str(i) for i, w in enumerate(DIGITS)} | {w: str(i + 10) for i, w in enumerate(TEENS)} | {
    w: str(i * 10) for i, w in enumerate(TENS) if w != "_"} | {"oh": "0"}


UNIT = "|".join(DIGITS[1:] + TEENS)
SMALL = rf"(?:(?:{'|'.join(TENS[2:])})(?:[- ](?:{'|'.join(DIGITS[1:])}))?|{UNIT})"
BIG = re.compile(rf"\b(?=[a-z])(?:({UNIT}) thousand)?(?:,? ?(?:and )?({UNIT}) hundred)?(?:,? ?(?:and )?({SMALL}))?\b")


def small(w: str) -> int:
    a, _, b = w.replace("-", " ").partition(" ")
    return (TENS.index(a) * 10 if a in TENS else (DIGITS + TEENS).index(a)) + (DIGITS.index(b) if b else 0)


def whole(m) -> str:
    """'four hundred and twenty' -> '420'. Left alone unless it has a hundred or a thousand in it."""
    if not (m[1] or m[2]): return m[0]
    return str((small(m[1]) * 1000 if m[1] else 0) + (small(m[2]) * 100 if m[2] else 0) + (small(m[3]) if m[3] else 0))


def canon(text: str) -> str:
    text = text.lower().replace("i'm", "i am").replace("g m t", "gmt")
    text = re.sub(r"\bkms?\b", "kilometers", BIG.sub(whole, text))
    for ours, theirs in (("kilometres", "kilometers"), ("programme", "program"), ("reykjavík", "reykjavik"), ("st. john", "saint john")):
        text = text.replace(ours, theirs)
    out = []
    for w in re.findall(r"[a-z]+|\d", text):
        if w == "point": continue
        d = WORD_NUM.get(w, w)
        if out and len(d) == 1 and d.isdigit() and len(out[-1]) == 2 and out[-1].endswith("0") and out[-1].isdigit(): out[-1] = out[-1][0] + d
        else: out.append(d)
    return "".join(out)


SOUNDS_LIKE = {"won": "1", "to": "2", "too": "2", "tree": "3", "for": "4", "fore": "4", "ate": "8", "nein": "9", "sex": "6", "hero": "0"}


def score(target: str, heard: str) -> float:
    a, b = canon(target), canon(heard)
    if a.isdigit() and len(a) == 1: b = SOUNDS_LIKE.get(b, b)
    r = difflib.SequenceMatcher(None, a, b).ratio()
    if re.sub(r"\D", "", a) != re.sub(r"\D", "", b): r -= 0.1  # every number must come back exactly
    if a[-12:] not in b[-24:] and difflib.SequenceMatcher(None, a[-12:], b[-12:]).ratio() < 0.7: r -= 0.2  # lost its ending
    return r


def synth(text: str, speaker: str, pace: float, pitch: float, temperature: float) -> bytes:
    body = json.dumps({"text": spoken(text), "language_code": "en-IN", "model": MODEL, "speaker": speaker, "pace": pace, "pitch": pitch,
                       "temperature": temperature, "speech_sample_rate": 24000}).encode()
    req = urllib.request.Request("https://api.sarvam.ai/text-to-speech", data=body, headers={"api-subscription-key": KEY, "Content-Type": "application/json"})
    for wait in (0, 3, 10, 30):
        time.sleep(wait)
        try:
            return base64.b64decode(json.loads(urllib.request.urlopen(req, timeout=120).read())["audios"][0])
        except urllib.error.HTTPError as e:
            msg = e.read()[:200].decode("utf8", "replace")
            if e.code in (400, 401, 402, 403, 422): raise SystemExit(f"Sarvam refused ({e.code}): {msg}")
        except Exception as e:  # timeouts and dropped connections: try again
            msg = str(e)
    raise SystemExit(f"Sarvam did not answer: {msg}")


SHAPE = "highpass=f=340,lowpass=f=3100,acompressor=threshold=-24dB:ratio=5:attack=5:release=80:makeup=4,acrusher=bits=11:mix=0.18"
TRIM = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse"


LEVEL = -18.0  # mean dB that loudnorm's -17 LUFS works out to; pieces are matched to it by hand


def finish(wav: Path, dest: Path, clean: bool, piece: bool = False) -> float:
    enc = ["-ar", "22050", "-ac", "1", "-b:a", "40k", str(dest)]
    if piece:
        # loudnorm needs a few seconds to measure, and a piece can be one word: set the gain by hand.
        mid = wav.with_name("mid.wav")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-af", f"{TRIM},{SHAPE}", str(mid)], check=True)
        out = subprocess.run(["ffmpeg", "-i", str(mid), "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
        gain = min(LEVEL - float(re.search(r"mean_volume: (-?[\d.]+)", out)[1]), -1.5 - float(re.search(r"max_volume: (-?[\d.]+)", out)[1]))
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(mid), "-af", f"volume={gain:.1f}dB,afade=t=in:d=0.01"] + enc, check=True)
    else:
        fx = f"{TRIM},highpass=f=70,loudnorm=I=-19:TP=-1.5:LRA=9" if clean else f"{TRIM},{SHAPE},loudnorm=I=-17:TP=-1.5:LRA=7"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-af", fx] + enc, check=True)
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(dest)], capture_output=True, text=True, check=True).stdout)


def quiet_ends(mp3: Path, seconds: float):
    """How long a piece is quiet at its start and end. The game overlaps these margins when it joins pieces."""
    out = subprocess.run(["ffmpeg", "-i", str(mp3), "-af", "silencedetect=noise=-32dB:d=0.04", "-f", "null", "-"], capture_output=True, text=True).stderr
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", out)]
    ends = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", out)]
    lead = ends[0] if starts and starts[0] <= 0.02 and ends else 0.0
    open_end = len(starts) > len(ends) or (ends and seconds - ends[-1] < 0.08)
    tail = seconds - starts[-1] if starts and open_end else 0.0
    lead, tail = max(0.0, lead - 0.03), max(0.0, tail - 0.05)
    over = (lead + tail) / (seconds * 0.5) if seconds else 0
    if over > 1: lead, tail = lead / over, tail / over
    return round(lead, 2), round(tail, 2)


def write_index(manifest):
    quiet = "".join(f"  ['{k}', [{v['quiet'][0]}, {v['quiet'][1]}]],\n" for k, v in sorted(manifest["lines"].items()) if "quiet" in v)
    rows = "".join(f"  ['{k}', {v['seconds']}],\n" for k, v in sorted(manifest["lines"].items()))
    (ROOT / "src" / "voices.gen.ts").write_text(
        "// Generated by tools/voices. Recorded lines: key -> seconds.\n"
        f"export const VOICES = new Map<string, number>([\n{rows}]);\n"
        "\n// Pieces only: seconds of quiet at the [start, end], overlapped when pieces are joined.\n"
        f"export const QUIET = new Map<string, [number, number]>([\n{quiet}]);\n")


if __name__ == "__main__":
    want = [a for a in sys.argv[1:] if not a.startswith("-")]
    weak = "--weak" in sys.argv  # also retake anything that read back badly last time
    force = "--force" in sys.argv and bool(want)  # record the named roles again, whatever is there
    lines = json.loads((HERE / "lines.json").read_text())
    mpath = HERE / "manifest.json"
    manifest = json.loads(mpath.read_text())
    ears = WhisperModel("small.en", device="cpu", compute_type="int8")
    tmp = Path(tempfile.mkdtemp())
    todo = []
    limit = next((int(a[8:]) for a in sys.argv if a.startswith("--limit=")), 0)  # stop after this many: to hear a voice first
    for l in lines:
        r = role(l["label"], l["text"], l.get("mood"))
        if not r or (want and l["label"] not in want): continue
        old = manifest["lines"].get(l["key"], {})
        if (OUT / f"{l['key']}.mp3").exists() and old.get("voice") == r["speaker"] and old.get("model") == MODEL and not (weak and old.get("score", 1) < GOOD) and not force: continue
        todo.append((l, r))
    if limit: todo = todo[:limit]
    print(f"{len(todo)} lines to record, {sum(len(l['text']) for l, _ in todo)} characters", flush=True)
    # First takes are fetched a few at a time, ahead of the checking; only retakes are waited for one by one.
    pool = ThreadPoolExecutor(4)
    first = [pool.submit(synth, l["text"], r["speaker"], r["pace"], r["pitch"], r["temperature"]) for l, r in todo]
    for i, (l, r) in enumerate(todo, 1):
        piece = l["label"].startswith("~")
        best = None
        for n, temperature in enumerate((r["temperature"], 0.3, 0.6, 0.8, 0.2)):  # a different temperature is the only way to get a different take
            wav = tmp / "t.wav"
            wav.write_bytes(synth(l["text"], r["speaker"], r["pace"], r["pitch"], temperature) if n else first[i - 1].result())
            segs, _ = ears.transcribe(str(wav), beam_size=5)
            heard = " ".join(x.text.strip() for x in segs)
            s = score(spoken(l["text"]), heard)
            if best is None or s > best[0]: best = (s, heard, wav.read_bytes())
            if s >= GOOD: break
        old = manifest["lines"].get(l["key"], {})
        if weak and old.get("voice") == r["speaker"] and best[0] <= old.get("score", -1):
            print(f"[{i}/{len(todo)}] {l['label']} retake no better ({best[0]:.2f}), kept the old one  «{best[1]}»", flush=True)
            continue
        s, heard, audio = best
        wav.write_bytes(audio)
        dest = OUT / f"{l['key']}.mp3"
        dur = finish(wav, dest, r.get("clean", False), piece)
        if not piece: manifest["cast"][l["label"]] = r["speaker"]
        manifest["lines"][l["key"]] = {"label": l["label"], "voice": r["speaker"], "model": MODEL, "score": round(s, 3), "seconds": round(dur, 2), "text": l["text"], "heard": heard}
        if piece: manifest["lines"][l["key"]]["quiet"] = quiet_ends(dest, dur)
        mpath.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
        print(f"[{i}/{len(todo)}] {l['label']} ({r['speaker']}) {s:.2f} {dur:.1f}s{'' if s >= GOOD else '  <-- CHECK: «' + heard + '»'}", flush=True)
    # Only list recordings whose file is on disk and whose line still exists.
    keep = {l["key"] for l in lines}
    manifest["lines"] = {k: v for k, v in manifest["lines"].items() if k in keep and (OUT / f"{k}.mp3").exists()}
    for f in OUT.glob("*.mp3"):
        if f.stem not in keep: f.unlink()
    mpath.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    write_index(manifest)
    weak = [v for v in manifest["lines"].values() if v.get("model") == MODEL and v["score"] < GOOD]
    print(f"done: {len(manifest['lines'])} recordings in all, {len(weak)} Bulbul takes below {GOOD}")
