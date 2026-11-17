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
  the player fixed elsewhere (e.g. "Garuda's storm fix") as a place.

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
same way: Dhruva Drift chapter 2's sextant reading is computed at the sunrise minute
spoken in Samudra Tara chapter 2.

## Persona

`buildUniverse(persona)` takes the player's chosen home and reason. The home sets
the true position of the finale's last chapter; the reason swaps a few lines of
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

## Levels and recaps

- `gradeFix(chapter, guess, leniency)` scales the error thresholds by the
  player's level.
- A chapter's optional `recap` holds three opening lines; `playScript()` shows
  the one matching the previous chapter's grade.

## Persistence

One `localStorage` key, `night-shift:v2`:

```
{ v, stories: { [id]: { chapter, results[] } }, notes, pins[], profile, signals[], mine[], replies[], watch }
```

Rank, the notebook's "positions you have fixed" and chapter gating are all derived
from `results`; nothing else is stored about progress. Saves from the earlier
single-story version (`dead-reckoning:v1`) are migrated on first load.

## Modules

| File | Responsibility |
| --- | --- |
| `geo.ts` | Pure maths, no DOM. Great-circle distance/bearing/destination, antimeridian splitting, sun position and altitude, the day/night polygon, sunrise/sunset search. |
| `story.ts` | Cases, the signal format, grading. Pure data and functions. |
| `map.ts` | `StoryMap` wraps MapLibre: globe projection, GeoJSON layers for plots / day-night line / subsolar point / error line, DOM markers. |
| `main.ts` | Wires the DOM to the above. Owns all mutable state. |

## Map notes

- Basemap: OpenFreeMap "dark" style, globe projection.
- A sextant shot is drawn as a range ring centred on the subsolar point, radius
  `(90° − altitude)` of arc.
- Lines that cross the ±180° meridian are cut with `splitAntimeridian()`.
- MapLibre v6 loads its web worker relative to its own module, which Vite's
  dependency pre-bundling breaks. `map.ts` imports the worker file with `?url`
  and calls `setWorkerUrl()`. Don't remove that.
