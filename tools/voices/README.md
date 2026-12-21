# Recording the voices

Every spoken line in the game is a recording, one MP3 per line or piece, named by its key
(`<key>.mp3`). They are made on a developer's machine, kept in `tools/voices/out/`, and served from
a Cloudflare R2 bucket at `https://voice.nightshift.isstiaung.me/<key>.mp3`. The browser never calls a
voice service.

**The recordings are not in this repository, and must not be committed.** The voice services' terms
do not allow handing out their audio as standalone files, or using it to train other models, so the MP3s
are not covered by the code's licence and are only served for the game to play. `tools/voices/out/` is
in `.gitignore`. A fresh clone plays its voices from the bucket; the bucket allows the live site and
`localhost` on the ports the project uses (5173, 4173, 5197).

## What gets a voice

- **Narration:** every narrator line in the built-in cases, plus each chapter's recap and outcome,
  under the label `NARRATOR`, with no radio effect.
- **Recorded whole:** every radio line in the five built-in cases and the radio check, under every profile choice.
- **Recorded as pieces:** the clue lines of The Watch, the daily signal and of player-made cases. Their text is built at run time
  from set phrases, digits and station names, so each piece is recorded once per voice and the game joins them.
  `src/voiceparts.ts` defines the pieces; labels beginning `~` in `lines.json` are pieces.
- **Your own lines:** the player's lines in the built-in cases and the questions they can ask in
  The Watch, once in each voice the player can choose (labels `YOU~a`, `YOU~b`).
- **Ship chatter:** the lines of ordinary traffic in Open water (`CHATTER` in `src/voiceparts.ts`).
- **Strangers:** the forty callers of The Watch and the daily signal (`src/callers.ts`), each in one of six voices,
  and what the narrator says before and after them. How each line is said is in `directions.ts`.
- **Endings:** every ending of the built-in cases, read by the narrator.
- **Not recorded:** the numbers station (tones) and free text a player writes.

A recording is found by a hash of the speaker label and the exact text (`src/voicekey.ts`).
**Changing a line's text, or a position that changes a bearing or time in it, orphans its recording**:
the line falls back to synthetic chatter (or silence, for the narrator) until it is recorded again.

## Who records what

| Tool | Service | Roles |
| --- | --- | --- |
| `bulbul.py` | Sarvam **Bulbul v4** (`bulbul:v4-flash`), Indian English | Narrator, every Indian character and station, and half the ship chatter |
| `eleven.py` | **ElevenLabs** (`eleven_v4`, voices from its Voice Library) | The foreign station operators, each with the accent of the place; Ishaan on the yacht; and every caller in The Watch, the daily signal and Open water |

Both send the text of each line to the service. Keys go in `.env` at the repo root, which git ignores:
`SARVAM_API_KEY` and `ELEVENLABS_API_KEY`. ElevenLabs needs a paid plan to design voices and for a commercial licence.

`generate.py` is the earlier recorder for a local model (AI4Bharat Indic Parler-TTS). Nothing in the game uses its output any more.

## Re-recording after a script change

One-time setup (Python 3.11 and ffmpeg):

```sh
uv venv --python 3.11 .venv-voices && source .venv-voices/bin/activate
uv pip install faster-whisper
```

Then:

```sh
npx tsx tools/voices/lines.ts          # list every recordable line -> lines.json
python tools/voices/bulbul.py          # record what is missing or cast differently
python tools/voices/eleven.py          # the foreign stations and the callers
npm run voices:check                   # confirm nothing is left without a recording
node tools/voices/upload.mjs           # put new and changed recordings online
```

The game hears new recordings only once they are uploaded. To hear them first, serve the folder
(`npx vite tools/voices/out --port 5199`) and start the game with
`VITE_VOICE_BASE=http://localhost:5199/ npm run dev`. `upload.mjs` needs `npx wrangler login` once; it
compares each file with the bucket's copy and uploads only what differs. Files are cached for a day, so a
re-recorded line reaches players within a day.

Useful flags for `bulbul.py`: `--limit=2` to hear a voice before recording all of it, name roles to limit the run (`bulbul.py NARRATOR SHANTA`), `--force` to
record the named roles again, `--weak` to retake anything that read back badly.

## Casting and delivery

Bulbul has no emotion setting, tags or prompt. Delivery comes from three things, all in `bulbul.py`:

- **Which voice and style.** `CAST` maps a role to a Bulbul voice. A voice's style suffix is its delivery.
  The Hindi `news` styles are the only ones with alarm in them, and they speak English well, so a character
  in danger uses one. `role()` picks per line: Meera is `shreya_hi_news` when in danger and
  `shreya_hi_conversational` otherwise.
- **Pace and pitch.** `CALM`, `ALARM` and `JOY` are the presets.
- **How the line is written.** Short broken sentences and `!` read as urgency. A slow pace with a lowered
  pitch reads as sultry, whatever the words; avoid it.

There is no alarmed man in Bulbul, and its Hindi styles bend English words over a longer part ("mast" came out
as "measte"). Its suspense styles sound bored in conversation. So the callers are ElevenLabs voices, which take
a direction in square brackets for every line: `directions.ts` says how each one is said. A new caller needs a
row there, or `lines.ts` stops. The short pieces of a clue have no direction, so that they match when joined.

Short pieces (digits, "kilometres from Lisbon.") are recorded in a plain style at an unhurried pace:
a fragment that starts mid-sentence is swallowed at speed.

## How takes are checked

Nobody has to listen to every take. Each one is transcribed back with Whisper and compared with the script;
a take that drops, adds or mangles words is retried. `manifest.json` records the voice, model, match score
and transcription of every line, so weak takes can be found by searching for low scores. This catches wrong
words. It cannot judge accent or acting, and it mishears numbers written as words and some place names.
