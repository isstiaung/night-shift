"""
Records the foreign station operators and the callers with ElevenLabs. Each station is a voice from its
library cloned from a real speaker with the accent of the place; each caller is an Indian voice that can
act, told how to say every line by directions.ts. Checks every take by transcribing it back.

  python tools/voices/eleven.py [LABEL ...] [--force]      # default: every station in VOICES

Needs ELEVENLABS_API_KEY in the environment or in .env at the repo root, on a paid plan (library
voices and a commercial licence both need one). The text of each line is sent to ElevenLabs.

Describing an accent to ElevenLabs' voice designer does not work: every designed voice came out
British. Asking a built-in voice to put an accent on works a little for Norwegian and not at all
for Portuguese. The accent has to be in the voice.
"""
import base64, json, os, sys, tempfile, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from faster_whisper import WhisperModel
sys.path.insert(0, str(Path(__file__).parent))
from bulbul import GOOD, HERE, OUT, ROOT, finish, quiet_ends, score, spoken, write_index

API = "https://api.elevenlabs.io/v1"
MODEL = "eleven_v4"  # the latest speech model; no falling back to older ones
# Station -> (library voice id, who it is). Chosen by ear from two or three candidates each.
VOICES = {
    "LISBON": ("eZjq8IwJprZI4lkixVFA", "Pedro Costa, Portuguese"),
    "REYKJAVÍK": ("xVvh7KgfbHX1WS6JTNXX", "Nils, Nordic with Icelandic undertones; the library has no Icelandic voice"),
    "LONGYEARBYEN": ("6XVxc5pFxXre3breYJhP", "Per, Norwegian"),
    "DIKSON": ("XjdmlV0OFXfXE6Mg2Sb7", "Vlad, Russian"),
    "CAPE TOWN": ("FSjbVsYdGQ5KJ6l0Ul2r", "Declan, South African"),
    "HOBART": ("IKne3meq5aSn9XLyUdCD", "Charlie, Australian (a built-in voice)"),
    # Ishaan, on the yacht Tern: an Indian voice that can sound frightened, which Bulbul's men cannot.
    "TERN": ("bUTE2M5LdnqaUCd5tJB3", "Vihan, Indian"),
    # The callers of The Watch, the daily signal and Open water. Indian voices that can act; approved by ear.
    "~caller-a-2": ("TR2HFBrIppQT4AeYb9za", "Kriti, Indian, frightened"),
    "~caller-b-2": ("ZmeWjOc9G7GA2H2hVQnI", "Ranbir M, Indian"),
    "~caller-c-2": ("17cum4YqukEcj2pUa0hd", "Sahana, Indian, older"),
    "~caller-d-2": ("LrnwgcdTLxc99sutUxGU", "Shiv, Indian, elderly"),
    "~caller-e-2": ("m8ysB8KEJV5BeYQnOtWN", "Noor, Indian, dry"),
    "~caller-f-2": ("HobRzuqtLputbKAXOdTj", "Harsh, Indian, young"),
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


# How a role is to be played. Said to the model in square brackets; it is not spoken.
DIRECTION = {"TERN": "[frightened, breathless, urgent] "}
direction = lambda l: f"[{l['how']}] " if l.get("how") else DIRECTION.get(l["label"], "")


def synth(text: str, voice_id: str, direction: str = "") -> tuple[bytes, str]:
    try:
        return call(f"/text-to-speech/{voice_id}?output_format=mp3_44100_128", {"text": direction + spoken(text), "model_id": MODEL}, raw=True), MODEL
    except RuntimeError as e:
        raise SystemExit(f"ElevenLabs refused: {e}")


if __name__ == "__main__":
    want = [a for a in sys.argv[1:] if not a.startswith("-")] or list(VOICES)
    force = "--force" in sys.argv
    lines = json.loads((HERE / "lines.json").read_text())
    mpath = HERE / "manifest.json"
    manifest = json.loads(mpath.read_text())
    todo = [l for l in lines if l["label"] in want and l["label"] in VOICES
            and (force or not ((OUT / f"{l['key']}.mp3").exists() and str(manifest["lines"].get(l["key"], {}).get("model", "")).startswith("eleven")
                              and manifest["lines"][l["key"]].get("voice") == VOICES[l["label"]][0]))]
    print(f"{len(todo)} lines to record, {sum(len(l['text']) for l in todo)} characters", flush=True)
    ears = WhisperModel("small.en", device="cpu", compute_type="int8")
    tmp = Path(tempfile.mkdtemp())
    # First takes are fetched a few at a time, ahead of the checking.
    pool = ThreadPoolExecutor(3)
    first = [pool.submit(synth, l["text"], VOICES[l["label"]][0], direction(l)) for l in todo]
    for i, l in enumerate(todo, 1):
        piece = l["label"].startswith("~")
        vid, who = VOICES[l["label"]]
        best = None
        for n in range(3):  # each call is a fresh performance
            audio, model = synth(l["text"], vid, direction(l)) if n else first[i - 1].result()
            src = tmp / "t.mp3"
            src.write_bytes(audio)
            segs, _ = ears.transcribe(str(src), beam_size=5)
            heard = " ".join(x.text.strip() for x in segs)
            s = score(spoken(l["text"]), heard)
            if best is None or s > best[0]: best = (s, heard, audio, model)
            if s >= GOOD: break
        s, heard, audio, model = best
        src.write_bytes(audio)
        dur = finish(src, OUT / f"{l['key']}.mp3", clean=False, piece=piece)
        if not piece: manifest["cast"][l["label"]] = f"ElevenLabs: {who}"
        manifest["lines"][l["key"]] = {"label": l["label"], "voice": vid, "model": model, "score": round(s, 3), "seconds": round(dur, 2), "text": l["text"], "heard": heard}
        if piece: manifest["lines"][l["key"]]["quiet"] = quiet_ends(OUT / f"{l['key']}.mp3", dur)
        mpath.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
        print(f"[{i}/{len(todo)}] {l['label']} ({model}) {s:.2f} {dur:.1f}s{'' if s >= GOOD else '  <-- CHECK: «' + heard + '»'}", flush=True)
    write_index(manifest)
    print("done")
