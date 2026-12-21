# Architecture

The Night Shift is a static single-page app: Vite + TypeScript + MapLibre GL JS,
with no framework and no backend.

## Flow

`main.ts` moves `<body data-phase>` between phases, and CSS shows or hides panels
based on it:

```
title → board ⇄ compose
          ↓
        play → result → (next chapter) → ending → board
          ↘ blocked (chapter needs another case first)
```

- **board**: lists cases, lock state and per-chapter results; shows the profile.
- **play**: `playScript()` reveals the chapter's lines one at a time. The player
  adds plots and drops a pin.
- **result**: `gradeFix()` measures the distance from the pin to the true
  position, the map reveals it, and the matching outcome text is appended.
- **blocked**: the chapter has a `requires` that is not yet solved.
- **ending**: the case's own `ending(grades)` picks an epilogue.

## Data model (`story.ts`)

```
Story   { id, title, tagline, dates, unlockAfter[], chapters[], ending() }
Chapter { n, title, day, script[], tools[], places[], truth, grade, outcome, requires? }
```

- `unlockAfter` gates a whole case on other cases being finished.
- `requires` gates one chapter on one chapter of another case. This is what
  threads cases together.
- `places` are what the instruments can start from. A chapter can list a position
  the player fixed elsewhere (e.g. "Hornbill's storm fix") as a place.

## Why the clues are always solvable

No clue number is typed by hand. `buildUniverse()` declares the true positions
first, including the ones shared between cases, and computes every clue from them:

- station bearings: `bearing(station, truth)` (plus a deliberate error in the
  "static" chapters)
- sunrise/sunset times: `sunClue(day, truth, kind)`
- sextant readings: `sunAltitude(time, truth)`
- range clues: the true position is *built* with `destination(start, heading, speed × time)`

The instruments in `map.ts` draw with the same functions from `geo.ts`, so plotted
lines pass through the true position by construction. Cross-case clues work the
same way: Himadri Drift chapter 2's sextant reading is computed at the sunrise minute
spoken in Coral Star chapter 2.

## Persona

`buildUniverse(persona)` takes the player's chosen home and reason. The home sets
the true position of the last chapter of The Numbers; the reason swaps a few lines of
narration and dialogue. Changing either on the board rebuilds the cases. Internal
case ids (`kestrel`, `marguerite`, `vega`, `numbers`, `halcyon`) predate the
current titles and are kept so saved progress keeps working.

## Shared cases and replies

A composed case is a `Signal`: title, callsigns, and up to five chapters, each
with a true position, a date, two messages and clue specs. `encodeSignal()` turns
it into base64url JSON for a `#signal=…` link. Clue *numbers* are not stored;
`clueLines()` recomputes them from the positions, for both the composer preview
and the played case. A `d` clue gives course and distance from the previous
chapter's position, which then appears as a place on the desk.

`decodeSignal()` treats links as untrusted: it validates types and ranges, clamps
string lengths, drops unknown clue kinds and stations, and all text is escaped
before it reaches the page. Links from before chapters existed (one chapter at the
top level) still decode. `signalStory()` wraps a signal as a `Story` so the rest of
the app needs no special cases.

A `#reply=…` link carries `{ case id, player callsign, distances }`. The author's
board lists replies under the matching card. There is no server, so replies are
self-reported.

## The Watch

`watchStory(level, attempt)` builds a one-chapter case from a seeded random
number generator, so a given night is identical for everyone. It picks a position
in open ocean (from a hand-drawn list of ocean boxes) and a date, then chooses clues for the night's tier (clean bearings, bearing + sun,
distance + sun, noisy bearings, sextant shots), retrying until the geometry is
usable: stations in range, lines that cross at a decent angle, a sun that actually
rises. It reuses the shared-signal machinery, so there is one clue generator.

A candidate night is kept only if `pinsDown()` agrees that its intended clues, plotted
as the player hears them (rounded, and with rough bearings as a three-degree wedge),
meet in exactly one place within 45% of the fix radius; three rough bearings are judged
by `middleOf()`. Changing the generator changes every night's puzzle, which breaks
comparison with results copied earlier, so do it rarely and release it in one go.

A Watch chapter carries `asks`: the clues are a menu, not part of the script. The
generator first builds a set that pins the position down (as before), adds the next
stations out and any spare sun event as alternatives, and shuffles. `openAsks()` in
`main.ts` shows the menu with a battery bar, which holds until the first question; each question appends the player's line and
the answer to the chapter's script, so pins and voices work as for any other line. What
was asked and the seconds left are saved in `save.watch.ask`, keyed by night and attempt.

Who is calling comes from `callers.ts`, by `strangerAt()`, after the puzzle is settled: adding or editing a caller never
moves a position. A caller can turn up on any ocean with any clues, so their lines must not say where they are, what
time it is or what the sky is doing.

**The daily signal** is the same generator (`stranger()` in `story.ts`) seeded by the date: `dailyStory(day)`.
22 December 2026 is signal 1, and `DAILY_TIERS` sets the kind of clue by weekday. It is always at the
operator level and uses that day's real sun. `daily.ts` keeps the tally in `save.daily`, with the questions
asked so far, so a reload does not refill the battery. `isStranger()` in `main.ts` is true for both.
Changing the generator changes today's signal for anyone who has not played it yet.

## Levels, routes and recaps

- `buildUniverse(persona, { level, route, turn })` in `src/cases.ts` writes every case for one level
  on one route. Inside it, `L(apprentice, operator, veteran)` picks a line by level; `world(a, b, c)`
  picks by `save.route` (places that cases share, so they hold for the whole save); `own(story)(a, b, c)`
  picks by route + level + how many times the case has been played again (a case's own places).
- A spoken line can carry `marks`: the numbers in it that belong on the desk, in machine-readable form.
  They do three jobs. Apprentices see them lit up and can tap them into an instrument (`lit`,
  `loadMark` in `main.ts`). The second hint is written from them (`working` in `cases.ts`), so it
  cannot disagree with the script. And `tools/check/clues.ts` uses them to prove that each chapter,
  at each level and on each route, can be solved from what is said: every true mark agrees with the
  true position, a lie misses by a long way and does not make a second tidy answer, and nothing
  else on the globe fits unless the chapter's `pick` says which to take.
- `startChapter` rebuilds the cases for the current level and remembers it as `playLevel`; a change of
  level takes effect from the next chapter. A result is saved with its level and with the true
  position as it was (`Result.at`), because a case played again, or at another level, moves.
- `gradeFix(chapter, guess, leniency)` scales the error thresholds by the
  player's level.
- A chapter's optional `recap` holds three opening lines; `playScript()` shows
  the one matching the previous chapter's grade.

## Persistence

One `localStorage` key, `night-shift:v2`:

```
{ v, stories: { [id]: { chapter, results[] } }, notes, pins[], profile, signals[], mine[], replies[], was, watch, live }
```

Rank, the notebook's "positions you have fixed" and chapter gating are all derived
from `results`, plus `watch.fixes` for rank. `was` maps the id of a signal you edited
and re-shared to its current id, so a reply to the earlier link still shows. A
`storage` listener keeps two tabs from erasing each other: an idle tab adopts the
other's save, a tab with a chapter open merges in what the other added. Saves from the earlier
single-story version (`dead-reckoning:v1`) are migrated on first load.

## Modules

| File | Responsibility |
| --- | --- |
| `geo.ts` | Pure maths, no DOM. Great-circle distance/bearing/destination, antimeridian splitting, sun position and altitude, the day/night polygon, sunrise/sunset search. |
| `story.ts` | Cases, the signal format, grading. Pure data and functions. |
| `map.ts` | `StoryMap` wraps MapLibre: globe projection, GeoJSON layers for plots / day-night line / subsolar point / error line / the path someone has travelled, DOM markers. Also who is on the air (`onAir`, `airAt`: rings out from a station, in to the stations hearing a caller) and the caller's widening reach ring (`setReach`). |
| `life.ts` | `NightLife`: aircraft and ship lights on real routes and cloud drifting with the winds, eight frames a second, under everything else. Paused on a phone while a panel covers the map. |
| `cases.ts` / `talk.ts` | The built-in cases. `talk.ts` is what each caller says while you work and when your position reaches them, plus the clock's stake and the result's headline, merged into the chapters by `buildUniverse`. |
| `guide.ts` | The Guide panel (steps, converter, word meanings), the first-run walkthrough, and `gloss()`, which underlines those words in the logbook. Talks to `main.ts` through four callbacks. |
| `save.ts` | The save. `save` is a live binding every module reads; only `replaceSave()` swaps the whole of it. Also cleans a save that came from a link. |
| `callers.ts` | The strangers of The Watch and the daily signal: words, voices and endings, and the narrator's openings. |
| `working.ts` | After a near miss or worse: reads the `marks` on the lines that were heard, compares them with the player's plots, and names what differed. `StoryMap.showWorking()` draws the true lines. |
| `world.ts` | `universe`: the built-in cases as written for this player, plus shared signals. Progress and unlocking. |
| `compose.ts` | The composer and shared links. Reaches the rest of the game through the four things passed to `initCompose()`. |
| `daily.ts` / `notebook.ts` / `soundpanel.ts` / `dom.ts` | The daily tally and card; the notebook; the sound button; page helpers. |
| `main.ts` | Wires the DOM to the above. Owns the state of the open chapter: story, pin, plots, clock. The modules above never import it. |
| `sound.ts` | Web Audio. A master gain (mute) feeds two faders: voices, and static/beeps. Plays recordings, falls back to synthetic chatter. Narration is a recording filed under the label `NARRATOR` and played without the radio clicks; a narrator line with no recording is silent. |
| `voicekey.ts` | Hash of speaker label + text: the file name of a recording. |
| `voiceparts.ts` | The templates that break a run-time line into recorded pieces. Shared by the game and the recording tool. |
| `voices.gen.ts` | Generated: every recording's key and length in seconds. |

## Borders

The game shows India's borders the way India recognises them: Jammu and Kashmir and Ladakh whole,
including Aksai Chin, and Arunachal Pradesh, all inside India's boundary. The base map (OpenStreetMap
data) draws lines of control instead, so `StoryMap.indiaView()` in `map.ts` replaces its borders.

- **Zoomed out (below zoom 5).** The base map packs a tile's borders into one feature that cannot be
  hidden in part, so its country-border layers are switched off and the world's borders are drawn from
  `public/borders-world.json`. State lines are held back until zoom 5 for the same reason.
- **Zoomed in.** Base borders inside a box round South Asia are filtered out with `within`, and
  `src/borders.gen.ts` is drawn there instead. State lines and a handful of region names India does not
  recognise (Gilgit-Baltistan, Azad Kashmir, Aksai Chin) are hidden in the north-west.

Both data files come from Natural Earth's boundary lines (public domain), which record how each
country classifies each line. A line is drawn if India's class for it (`FCLASS_IN`) is an international
boundary; where India has no separate view, ordinary land borders are drawn and other countries' claim
lines are not. So no Line of Control, no Line of Actual Control, and no Chinese, Pakistani or Nepali
claim lines.

The map design is our own copy, `public/map-style.json`, taken from OpenFreeMap's dark style. It is
kept in the repo so that its layers cannot change underneath the override. The tiles, label font and icons
it points to are our own copy as well (`tools/map/README.md`). The override finds border layers by what they draw (line
layers on the `boundary` data), not by name, and logs an error if it finds none.

Both files are built by `python3 tools/borders/build.py`, which downloads Natural Earth and rewrites them.

To check a change here, list the base map's border features still drawn inside Jammu and Kashmir and
Arunachal Pradesh at several zoom levels (`map.queryRenderedFeatures` over the `boundary` layers): there
should be none. The first version of this passed by eye when zoomed in and failed that test zoomed out.

## Near the poles

The map's layers are built from flat-map tiles, which stop at about 85 degrees of latitude. A GeoJSON
line that goes nearer a pole is dragged down onto that circle and comes out as a false loop. Markers
and clicks are not affected: they work at any latitude.

So `map.ts` keeps anything past `CAP` (84.6 degrees) out of the map's layers and draws it itself, on
an SVG laid over the canvas (`drawPolar`, run on every frame the map paints). That covers plotted
bearing lines and rings, the path travelled, and the red line from a guess to the true position. A
point is drawn only if projecting it to the screen and back returns the same place, which is how the
far side of the globe is left out.

The map also measures zoom at the centre's latitude, where a flat map is stretched by 1/cos(latitude).
At 82 degrees north the same zoom number shows a seventh of the ground. The Arctic chapters' views
are set with that in mind, and `reveal()` takes the stretch back out when it frames a result.

## Voices

Radio lines are MP3s recorded ahead of time by `tools/voices/` and served from an R2 bucket, not from this repository (see its README; `VOICE_BASE` in `sound.ts`). `sound.line()` resolves a line in three steps:

1. **Whole line.** `voiceKey(label, text)` is in `VOICES`: play that file. This covers the built-in cases and the radio check.
2. **Joined pieces.** `parts()` in `voiceparts.ts` matches the text against the clue templates and returns a voice plus a list of pieces (set phrases, single digits, station names), which are scheduled back to back. This covers The Watch and the clue lines of player-made cases. The voice is picked by hashing the speaker's label, so a caller keeps one voice.
3. **Chatter.** Anything else: free text, the player's own lines.

`line()` returns the seconds of speech, and `playScript` in `main.ts` waits that long before revealing the next line, so text and voice stay together. Skipping ahead calls `sound.hush()`.

Because step 1 keys on exact text, and clue text is computed from positions, changing wording or moving a truth orphans recordings. The templates in `voiceparts.ts` must also stay in step with `clueLines()` in `story.ts`. `npm run voices:check` catches the first; if a template drifts, those lines fall back to chatter.

## Map notes

- Basemap: OpenFreeMap "dark" style, globe projection.
- Tiles are two PMTiles files in an R2 bucket, zooms 0 to 6. The `pmtiles` library reads the part it needs
  with a range request. MapLibre enlarges zoom 6 beyond that, and the camera stops at zoom 8.
- A sextant shot is drawn as a range ring centred on the subsolar point, radius
  `(90° − altitude)` of arc.
- Lines that cross the ±180° meridian are cut with `splitAntimeridian()`.
- MapLibre v6 loads its web worker relative to its own module, which Vite's
  dependency pre-bundling breaks. `map.ts` imports the worker file with `?url`
  and calls `setWorkerUrl()`. Don't remove that.

## Open water (`src/live.ts`)

A self-contained real-time mode with its own screen (`#live`, phase `live`). `main.ts`
only hands it the map and takes back the score. One `requestAnimationFrame` loop steps a
small simulation (ships along great-circle lanes, storms, planes, drifting casualties) and
redraws GeoJSON layers prefixed `lv-`. Each call is scheduled: a storm blooms on a chosen
ship's course a few seconds before that ship goes quiet, and ships are chosen so that two
stations can take crossing bearings. The antenna is a gain curve: each quiet ship's looped
voice gets louder as the beam's bearing nears the ship's true bearing, and fainter with
range (`voiceLoop` and `hissLoop` in `sound.ts`). The signal bar shows the same number, so
the mode is playable muted. The shift itself is not saved mid-way; what carries over
(`LiveMemory`, below) is written whenever a ship is found or lost.

A plane that reaches its mark finds any quiet ship within `SEARCH_KM`. Failing that, a
ship within `EAR_KM` fires a flare: a DOM marker (not a layer, so it can take a tap
without placing a pin) that lives `FLARE_S` seconds while the plane waits in state
`circling`. `spot()` sends the plane to the ship; expiry sends it home. The caller's
three shouted lines are `NEAR` in `voiceparts.ts`.

Nothing drawn on the map says where a quiet ship is. Its dot vanishes where it went
quiet (the ring), and `adrift()` then moves it `ADRIFT_KM` away in a random direction,
always further than `EAR_KM`. The new position must be open sea (`isLand` in
`land.gen.ts`, a one-degree mask made from Natural Earth), within launch range of an
airfield, and where two stations can cross bearings. A convoy shares one drift.

The kind of night (`NIGHTS`) changes the setup and the schedule, not the rules: a
hurricane is one long-lived storm that dooms whoever is deepest inside it, a convoy is
four ships on one lane doomed by one storm, a flare makes `deaf()` true for northern
stations during a window. In development, `?night=flare` forces one. `LiveMemory`
(in the save file under `live`) holds what carries over: best score, shift count, found
ships, lost ships and the names of their replacements. City lights, aurora, lightning
and wakes are decoration computed from the same clock and drawn as `lv-` layers.
