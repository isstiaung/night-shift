# Recording the radio voices

The spoken lines in the built-in cases are recordings in `public/voice/`, one MP3 per line.
They are made on a developer's machine with [AI4Bharat Indic Parler-TTS](https://huggingface.co/ai4bharat/indic-parler-tts)
(Apache 2.0, Indian-English voices) and committed. The browser never runs the model.

## What gets a voice

- **Recorded whole:** every radio line in the five built-in cases and the radio check, under every profile choice.
- **Recorded as pieces:** The Watch and the clue lines of player-made cases. Their text is built at run time
  from set phrases, digits and station names, so each piece is recorded once per voice and the game joins them.
  `src/voiceparts.ts` defines the pieces; labels beginning `~` in `lines.json` are pieces.
- **Ship chatter:** the twenty lines of ordinary traffic in Open water (`CHATTER` in `src/voiceparts.ts`),
  recorded once each in one of the four piece voices.
- **Not recorded:** narration, your own lines, the numbers station (tones) and free text a player writes.
  These keep the synthetic chatter in `src/sound.ts`.

A recording is found by a hash of the speaker label and the exact text (`src/voicekey.ts`).
**Changing a line's text, or a position that changes a bearing or time in it, orphans its recording**:
the line falls back to chatter until you re-run the steps below.

## Re-recording after a script change

One-time setup (Python 3.11, ffmpeg, and a Hugging Face login that has accepted the model's terms):

```sh
uv venv --python 3.11 .venv-voices && source .venv-voices/bin/activate
uv pip install "git+https://github.com/huggingface/parler-tts.git" soundfile faster-whisper "protobuf>=5"
```

Then:

```sh
npx tsx tools/voices/lines.ts            # list every recordable line -> lines.json
python tools/voices/generate.py mps      # record what is missing (use cpu off Apple Silicon)
```

Only lines without a recording are generated; `--force` re-records and re-casts everything.

## How takes are checked

Nobody has to listen to every take. Each one is transcribed back with Whisper and compared with the script;
a take that drops, adds or mangles words is discarded and retried with another seed, up to four times.
`manifest.json` records the voice, match score and transcription of every line, so weak takes can be found
by searching for low scores. This catches wrong words. It cannot judge accent or acting.

## Casting

`CAST` in `generate.py` lists candidate voices and a delivery description per character. Each lead auditions
on their longest line and the first voice to read it cleanly keeps the part; the result is saved under
`cast` in `manifest.json` so later runs keep the same voice.

## Names the model mispronounces

`SAY_AS="Recife=Resifay"` respells a word for the voice model only; the take is still
scored against the real text. Use it with `--retake=<key>` to try spellings:

```bash
SAY_AS="Recife=Resifay" python tools/voices/generate.py mps --retake=a0f86b3d
```
