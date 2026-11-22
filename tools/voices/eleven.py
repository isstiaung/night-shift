"""
Records the foreign station operators with ElevenLabs, each in a voice designed from a written
description so that it has the accent of the place. Checks every take by transcribing it back.

  python tools/voices/eleven.py [LABEL ...]        # default: every station in STATIONS

Needs ELEVENLABS_API_KEY in the environment or in .env at the repo root. The text of each line
is sent to ElevenLabs. The voices it designs are kept in the account and listed in eleven-voices.json.
"""
import base64, json, os, sys, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from faster_whisper import WhisperModel
sys.path.insert(0, str(Path(__file__).parent))
from bulbul import GOOD, HERE, OUT, ROOT, finish, score, spoken, write_index

API = "https://api.elevenlabs.io/v1"
MODEL = "eleven_v4"  # the latest speech model; no falling back to older ones
DESIGN = "eleven_ttv_v3"  # the latest voice-design model
RADIO = " A calm, professional radio operator reading out an instrument. Close microphone, no background noise."
STATIONS = {
    "LISBON": "A Portuguese man in his fifties from Lisbon, speaking English with a clear European Portuguese accent. Warm, slightly gravelly, unhurried.",
    "REYKJAVÍK": "An Icelandic woman in her forties from Reykjavík, speaking English with a distinct Icelandic accent. Clear, cool and precise.",
    "LONGYEARBYEN": "A Norwegian man in his forties, speaking English with a clear Norwegian accent. Deep, steady and matter-of-fact.",
    "DIKSON": "A Russian man in his sixties, speaking English with a strong Russian accent. Low, rough and tired, a man at a remote Arctic outpost.",
    "CAPE TOWN": "A South African woman in her thirties from Cape Town, speaking English with a clear South African accent. Friendly and brisk.",
    "HOBART": "An Australian man in his fifties from Tasmania, speaking English with a broad Australian accent. Dry and laconic.",
}


def key() -> str:
    k = os.environ.get("ELEVENLABS_API_KEY")
    if k: return k
    return next(l.split("=", 1)[1].strip().strip("\"'") for l in (ROOT / ".env").read_text().splitlines() if l.startswith("ELEVENLABS_API_KEY"))


def call(path: str, body: dict, raw=False):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode(), headers={"xi-api-key": key(), "Content-Type": "application/json"})
    for wait in (0, 3, 10):
        time.sleep(wait)
        try:
            data = urllib.request.urlopen(req, timeout=180).read()
            return data if raw else json.loads(data)
        except urllib.error.HTTPError as e:
            msg = e.read()[:400].decode("utf8", "replace")
            if e.code < 500 and e.code != 429: raise RuntimeError(f"{e.code}: {msg}")
        except Exception as e:
            msg = str(e)
    raise RuntimeError(msg)


def voice_for(label: str, voices: dict) -> str:
    """The designed voice for a station, made once and reused."""
    if label in voices: return voices[label]["voice_id"]
    desc = STATIONS[label] + RADIO
    previews = call("/text-to-voice/design", {"voice_description": desc, "model_id": DESIGN, "auto_generate_text": True})["previews"]
    made = call("/text-to-voice", {"voice_name": f"Night Shift · {label.title()}", "voice_description": desc, "generated_voice_id": previews[0]["generated_voice_id"]})
    voices[label] = {"voice_id": made["voice_id"], "description": desc}
    (HERE / "eleven-voices.json").write_text(json.dumps(voices, indent=1, ensure_ascii=False) + "\n")
    return made["voice_id"]


def synth(text: str, voice_id: str) -> tuple[bytes, str]:
    try:
        return call(f"/text-to-speech/{voice_id}?output_format=mp3_44100_128", {"text": spoken(text), "model_id": MODEL}, raw=True), MODEL
    except RuntimeError as e:
        raise SystemExit(f"ElevenLabs refused: {e}")


if __name__ == "__main__":
    want = [a for a in sys.argv[1:] if not a.startswith("-")] or list(STATIONS)
    force = "--force" in sys.argv
    lines = json.loads((HERE / "lines.json").read_text())
    mpath = HERE / "manifest.json"
    manifest = json.loads(mpath.read_text())
    vpath = HERE / "eleven-voices.json"
    voices = json.loads(vpath.read_text()) if vpath.exists() else {}
    todo = [l for l in lines if l["label"] in want and l["label"] in STATIONS
            and (force or not ((OUT / f"{l['key']}.mp3").exists() and str(manifest["lines"].get(l["key"], {}).get("model", "")).startswith("eleven")))]
    print(f"{len(todo)} lines to record, {sum(len(l['text']) for l in todo)} characters", flush=True)
    ears = WhisperModel("small.en", device="cpu", compute_type="int8")
    tmp = Path(tempfile.mkdtemp())
    for i, l in enumerate(todo, 1):
        vid = voice_for(l["label"], voices)
        best = None
        for _ in range(3):  # each call is a fresh performance
            audio, model = synth(l["text"], vid)
            src = tmp / "t.mp3"
            src.write_bytes(audio)
            segs, _ = ears.transcribe(str(src), beam_size=5)
            heard = " ".join(x.text.strip() for x in segs)
            s = score(spoken(l["text"]), heard)
            if best is None or s > best[0]: best = (s, heard, audio, model)
            if s >= GOOD: break
        s, heard, audio, model = best
        src.write_bytes(audio)
        dur = finish(src, OUT / f"{l['key']}.mp3", clean=False)
        manifest["cast"][l["label"]] = f"designed: {STATIONS[l['label']]}"
        manifest["lines"][l["key"]] = {"label": l["label"], "voice": vid, "model": model, "score": round(s, 3), "seconds": round(dur, 2), "text": l["text"], "heard": heard}
        mpath.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
        print(f"[{i}/{len(todo)}] {l['label']} ({model}) {s:.2f} {dur:.1f}s{'' if s >= GOOD else '  <-- CHECK: «' + heard + '»'}", flush=True)
    write_index(manifest)
    print("done")
