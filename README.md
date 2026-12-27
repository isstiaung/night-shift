# The Night Shift

Linked radio dramas played on a globe.

You volunteer on the night radio. People call in lost: a pilot from Kochi flying
round the world alone, a survey boat that lost its mast off the Indian coast, two scientists
on drifting Arctic ice. They can only tell you what they see — a bearing, a
sunset, a speed and a time. You work out where they are with instruments drawn on
a real 3D map of the Earth, and transmit a position. How close you get changes
what happens to them.

There are eight built-in cases (27 chapters) that share characters, days and
clues; an endless mode that generates a new lost stranger every night; and a
composer for making your own multi-chapter case and sending it to someone as a link.

https://github.com/user-attachments/assets/6ca6ed90-f133-4a76-bfb1-f5425f56511c

*The first call: two bearings are pulled out across the globe by hand, and the mark is held down
to send it. 38 seconds, no sound.*

## Run it

Needs Node 22.12 or newer (20.19+ also works).

```bash
npm install
npm run dev        # http://localhost:5173
```

```bash
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build
```

Running the game needs no accounts, API keys or environment variables (re-recording the
voices does: see [tools/voices/README.md](tools/voices/README.md)). To put it online, see
[docs/DEPLOY.md](docs/DEPLOY.md).

## The cases

| Case | Who | Chapters | Opens | What it adds |
| --- | --- | --- | --- | --- |
| **Hornbill** | Meera, a pilot flying solo round the world, Kochi to Kochi. The game joins her on day nine, over the Atlantic | 6 | at the start | Bearings, the sun clock, distance rings. The tutorial. |
| **The Coral Star** | Latha, mate of a survey boat out of Kochi | 3 | after Hornbill | Uses a position you fixed in Hornbill's story. |
| **Himadri Drift** | Dr. Anand (Meera's brother) and Tsering, on Arctic ice | 3 | after Hornbill | The sextant. |
| **The Numbers** | Shanta, on an atoll in the Lakshadweep Sea | 2 | after the two above | Gives you no numbers. They are in the other three cases. |
| **Marigold** | Kabir, balloonist | 3 | after The Numbers | Shanta is now one of your stations. The noon shot. |
| **The Pelican’s Bell** | Latha and Shanta | 3 | after The Numbers | A drift run backwards, and a logbook from 1987. No clock. |
| **The Magpie** | a thief with a stolen lighthouse lens, and Rohan of the coast guard | 3 | after Marigold | The Pole Star. A caller who lies. An intercept: where she will be, not where she is. |
| **Three Lights** | a yacht, a doctor’s seaplane and a freighter, on one night | 4 | after The Magpie | Three things to find, then the one place all three can reach. |
| **The Watch** | a stranger every night | endless | after Hornbill | Generated signals that get harder. |
| **Daily signal** | one stranger a day | one a day | nothing | The same caller for everyone, and one position to send. |

The Coral Star and Himadri Drift are threaded: Himadri chapter 2 needs a time
spoken in Coral Star chapter 2, and Coral Star chapter 3 needs a position from
Himadri chapter 3. A chapter that depends on something you have not heard yet says
so and points you to the right case.

Every chapter after the first opens differently depending on how the previous one
went.

### Levels and routes

Every case is written three ways, one per level, and along three routes.

| | Apprentice | Operator | Veteran |
| --- | --- | --- | --- |
| Clues | The cleanest set, often with a spare line as a check | The standard set | Fewer and rougher: one station where there were two, speeds and times to work out, clocks on local time |
| Numbers that matter | Lit up; a tap puts one into the right instrument | Plain | Plain |
| Instruments | Arrive one at a time | Arrive one at a time | All of them from the first night |
| Hints | Free | 30 km each | None |
| Clock | None | Full | Seven tenths |
| Notebook | Keeps lines a later case needs | Keeps them | You pin your own |
| Allowed error | 1.75× | Standard | Half |

Each level flies its own route, so a case played again at another level is a new puzzle with new
numbers. A finished chapter played again moves the case on to its next route. A few places are shared
between cases (the storm, the Coral Star adrift, the ice camp on its last day) and are fixed for the
whole save, so one case can always lean on another. A new game picks one of three sets of those at
random. A change of level takes effect from the next chapter.

The Watch follows the level too: an apprentice stays with clean bearings and the sun and has battery
for one spare question; a veteran starts on distances and static and has fewer spare questions to
choose from. In Open water a shift has five callers for an apprentice, seven as standard and nine for
a veteran.

## How to play

A first-time player starts with the **Radio check**: a two-minute guided signal
(one buoy, two bearings) with a coach that follows what you do. It can be skipped
from the title screen, replayed from the board, and does not count towards rank.

The people on the radio speak, and a narrator reads the story between their lines.
The **Sound** button has separate volume sliders for voices and for static and
beeps, plus a mute; the settings are remembered.
Clicking the logbook cuts the speaker short and moves on to the next line.

Read the logbook on the left, and play on the globe itself:

| Pull… | And you get… | When the story gives you… |
| --- | --- | --- |
| a line out of a **station** | a direction | "Bearing 219 from us" |
| the small **ring** beside a place | a distance (there is a speed × time calculator) | "Four and a half hours at 460 kilometres an hour" |
| **sunset**, **sunrise** or the **sun** | the time that was so, there | "The sun is on the horizon, 18:56 GMT" |
| the **sextant**, once the sun is at the right time | how high the sun stands, seen from there | "At midnight GMT the sun stood 22.8 degrees up" |
| the **Pole Star** | how far north that is | "The Pole Star is 6.4 degrees above the sea" |

Stop on the number you were told; for an Apprentice it catches there. Tap where the lines cross, then
hold down on the mark to send it. In the daily signal and The Watch, tap a station to ask what it hears.
Everything can be done from the keyboard: Tab to a station or a handle, arrow keys to move it (Shift for
bigger steps, Delete to clear it), X to mark a crossing, Enter to send.

### The plotting desk

The first version of the game had a desk where the numbers were typed in. It is still there: add `?old`
to the address, or use the link in the Guide. Its very first call opens with a five-step walkthrough.

| Instrument | Draws | When the story gives you… |
| --- | --- | --- |
| **Bearing / heading line** | A line from a place in a direction | "Bearing 219 from us", "heading 220" |
| **Distance ring** | Every point a set distance from a place | "Four and a half hours at 460 kilometres an hour" |
| **Sun clock** | The sunrise/sunset line at a time, and the spot where the sun is overhead | "The sun is on the horizon, 18:56 GMT" |
| **Sextant** | Every point where the sun is a given height at the sun-clock time | "At midnight GMT the sun stood 22.8 degrees up" |

Where the lines cross is where they are. Click the map to mark it (drag to adjust),
then **Transmit position**.

- All times are GMT. Speeds are in kilometres an hour.
- Click the logbook, or press Space, to move on to the next line. **Show the whole call** reveals the rest at once. Enter transmits.
- When you transmit, the true position is marked with what was there: a plane, a boat, an ice camp, a balloon.

### Guide

Press **G**. It has the four steps of a night, a converter (km/h, knots and mph;
nautical miles, km and miles; speed × time, with a button that puts the answer into
the distance-ring tool), and plain meanings for the words on the radio: GMT, bearing,
fix, heading, sextant and the rest. In the logbook those words have a dotted
underline: point at one for its meaning, or click it to open the Guide there.

### Good to know

- **Rough bearings.** When a station says "give or take three degrees" (at the desk, put the 3 in the ± box) the
  bearing is drawn with two dashed edges, and the caller is between them.
- **Crossing dots.** Where two of your lines cross, or a line crosses the day / night line, there is
  a white dot. A click near it puts your mark exactly on it.
- **Measure** (at the desk). Click two points for the distance and bearing between them.
- **Grid** (at the desk). Latitude and longitude every ten degrees.
- **Hear it again.** Every spoken line has a small ▸ beside it.
- **Hints.** Once the call has been heard, a hint is on offer: first a nudge, then the working.
  Each one adds 30 km to your error.
- **The clock.** Urgent calls give you between three and a half and eight minutes, starting once the
  call has been heard. When it runs out, whatever you have marked is sent; with nothing marked, the
  search starts where your map was centred. Apprentices have no clock and veterans have seven tenths
  of the time. The Numbers and The Watch are not timed this way.
- **Play it again.** A finished chapter can be replayed from the case's ending screen. The better
  result is kept.

Things move. A station's marker gives off a ring while it is speaking. A cyclone turns, and lightning
flickers inside the one Meera flies through. The sun clock sweeps to a new time, and once you have set
it the dark half of the world is shaded softly, as on an airline's live map (the board and the title
show the real night, now). The last thirty seconds of a clock pulse at the edge of the screen. All of
it keeps still if your device asks for less movement.

After you transmit, the lost craft is shown arriving at where it really was, along the last of its
path: a plane flying in, a boat drifting, an ice camp sliding with the floe. In The Magpie's last
chapter the coast guard ship heads for your mark while her seaplane flies its true line, and in the
last chapter of Three Lights all three craft set out for your mark and stop where their fuel runs out.

After you transmit, the map shows what happens next: the rescue goes out to your mark, and on to
them if you were near enough, or the traveller flies on to the next stop.

### What the globe shows

Besides countries and towns, the globe names the oceans, seas and landmarks that people on the
radio mention (the Red Sea, the Arabian Sea, the Sahara), and draws the Equator, the two tropics
and the polar circles as dashed lines. Storms, haze, cloud and high winds that a chapter talks about are
drawn where they are, and the Arctic case shows the sea ice. Each case also has the sound of its place
under the caller: an engine, the sea, wind over ice. If a
caller names something that is not on the map, add it to `src/geography.ts`.

### Their path

In the cases that follow someone across the map, a dotted line shows the way they
have come: where they set out, each stop, and each earlier position. When you
transmit, the line is drawn on to where they really were. The ending screen shows
the whole journey.

### The address

The address follows where you are, so a refresh comes back to the same screen and the browser's
back and forward buttons work: `#/board`, `#/case/hornbill`, `#/watch`, `#/open-water`,
`#/compose`, `#/radio-check`. A link to a case opens it at the chapter you are on; a link to a case
you have not unlocked opens the board. Progress is not in the address: it stays in the browser.

A finished case has a **Share** button on its ending screen. On a phone it opens the share sheet;
elsewhere it copies a line of text with your result and a link to the game.

### Moving to another device

Under your profile on the board, **Copy my save link** packs your progress, notebook and profile
into a link. Open it in another browser or on your phone to carry on there. It is a snapshot from
the moment you copy it, not a sync, and anyone you send it to gets a copy of your notes. If the
other browser already has progress, it asks before replacing it.

### Notebook

Press **N**. It holds your own typed notes, any radio message you pinned (hover a
message, click "pin"), and the true position of every chapter you have
transmitted on.

### Your profile

At the top of the board:

- **Callsign.** Signs your lines in the story and the cases you send.
- **Your voice.** Your own lines on the radio are spoken in a woman's or a man's voice, or
  left as radio chatter.
- **Rank.** Volunteer to Lighthouse. Rises with every good fix, in cases, the
  Watch and shared signals alike.
- **Level.** Apprentice, operator or veteran: see *Levels and routes* above.
- **Your window** and **why the night shift.** Your window is where your desk is,
  chosen by description; the last chapter of The Numbers asks you to find it. Your reason changes the
  opening narration and what one character knows about you.

### The Watch

Each night is one generated signal, somewhere at sea, from someone whose battery is
dying. You are not handed the clues: you choose which to ask for (a bearing from a
station, a sunrise time, a sun sight) and there is only time for two or three
questions before the battery runs out. It starts to drain with your first question. Pick lines that will cross. Every night is
checked when it is generated: its intended clues meet in one place, close enough to
count as a fix at any level. Leaving and
coming back does not refill the battery, and it keeps draining while you are on the board. Clue types cycle through five tiers, two
nights each, and the allowed error shrinks every ten nights. A
good fix or a near miss moves you to the next night and extends your streak; a
miss resets the streak and gives you a different signal for the same night. Night
N is the same signal for every player, so the result screen has **Copy my result**:
a three-line summary (night, distance off, streak) to paste to a friend.

The callers are forty people with their own boats, troubles and endings (`src/callers.ts`). You meet all of them
before anyone calls twice.

### The daily signal

One generated call a day, the same for every player, at [#/daily](https://nightshift.isstiaung.me/#/daily).
It works like a Watch night: choose two or three questions, then send one position. There is no second try.
Everyone plays it at the operator level, whatever their own level is, so results can be compared, and it needs
no other case finished first. Mondays are easier and Sundays hardest. The day changes at midnight on the
player's own clock. A run counts days in a row with nobody lost, and **Copy my result** gives a short summary
that does not give the position away.

### Open water

The first time you open it you get a **walkthrough**: one ship, no clock, and a card that tells you
the next step and waits until you have done it (pick a station, find the voice, lock it, a second
station, mark the crossing, send a plane, tap the flare). Nothing in it is counted. It can be skipped,
and run again later from the Walkthrough link at the top.

After that: a live shift of about six minutes, open from the start. The globe runs on its own
clock: ships work the lanes, storms bloom and drift, the night line sweeps round.
A ship that sails into a storm goes quiet and starts to drift.

1. Click a listening station near the ring where the ship was last seen. (Sound is
   at the top of the screen in this mode.)
2. Drag the antenna dial (or use the arrow keys). The voice comes out of the static
   and the signal bar rises as the beam crosses the ship. **Lock bearing** (Space).
3. Do the same from a second station, then click the map where the lines cross.
4. Launch a search plane. If the ship has drifted, mark again and turn the plane.

The band is busy. Every ship that is fine is talking about something ordinary, so
the antenna picks up routine traffic as it sweeps, and storms crackle from their own
direction. A distress call is louder and the readout names it as distress.

Storms get in your way too. A station with a storm overhead hears only lightning. A
plane inside a storm flies slower and cannot be turned until it comes out; the launch
buttons show the flying time with that counted in.

The ring marks where a ship dropped off the air. By the time you notice, the storm
has carried it 500 to 950 km from there in a direction nobody knows, so the ring is a
place to start listening and not a place to search: you need the bearings.

A plane finds a ship within about 220 km of your mark. If it arrives further off but
within about 450 km, the caller hears the engine and fires a flare. Tap the flare on
the map within seven seconds and the plane turns in; miss it and the plane goes home.

Each ship's battery lasts a couple of minutes, and several can be quiet at once.
Speeds are not realistic: a day passes in six minutes.

Nights differ. Your first four shifts are an ordinary night, a hurricane (one huge
storm over a busy basin), a convoy (four ships that go quiet together) and a solar
flare (stations north of 35° go deaf for a while); after that the night is random.

The ocean remembers. A ship you found is drawn in teal and says good evening on a
later shift. A ship nobody reached is marked where it was lost, and a new ship
takes its lane.

### Composing, sharing and replying

On the board, choose **Compose a signal**.

1. Give the case a title, say who is lost, and pick their voice on the radio.
2. For each chapter (up to five): click the globe to choose where they are, then
   add clues. Bearing or distance from a station, sunrise, sunset, a sextant shot,
   or — from chapter 2 on — the course and distance run since the last position.
   The game works out the numbers.
3. **Copy share link.** Whoever opens it gets the case on their board.

When someone finishes a case you sent, their ending screen has **Copy reply
link**. Open the link they send back and their distances appear on your card.

Things to know:

- A link only works for other people once the game is hosted somewhere they can
  reach.
- The whole case, including the answer, is encoded in the link. It is a puzzle,
  not a secret. Replies are self-reported and could be faked.

## Project layout

```
index.html        screens: title, board, composer, logbook, plotting desk, notebook, ending
src/main.ts       flow: screens, chapters, clock and hints, the plotting desk, transmitting, endings
src/save.ts       the save: what is in it, old versions, and checking one that came from a link
src/world.ts      the cases as this player has them, and what is done or unlocked
src/compose.ts    making a case, sharing it, opening other people's links
src/callers.ts    the forty strangers of The Watch and the daily signal, and what the narrator says of them
src/working.ts    after a miss: which lines the clues gave, and what was different about yours
src/daily.ts      the daily signal's tally, card and shareable result
src/notebook.ts   the notebook panel
src/soundpanel.ts the sound button and faders
src/dom.ts        small page helpers
src/story.ts      the cases, persona, the Watch generator, the shared-case format, grading
src/map.ts        the globe: instrument layers, markers, camera
src/geo.ts        spherical maths: bearings, great circles, sun position
src/geography.ts  names of seas, oceans and landmarks, and the lines of latitude
src/borders.gen.ts  borders around India as India recognises them (generated)
src/live.ts       Open water: the real-time shift (ships, storms, antenna, planes)
src/land.gen.ts   a one-degree land/sea table, so a drifting ship is never put ashore
src/cases.ts      the built-in cases, each written for three levels and three routes
tools/check/      play.mjs: a browser run-through of the whole game. clues.ts: proves every chapter can be
                  solved from what is said in it, at every level and on every route
src/guide.ts      the Guide: walkthrough, word meanings, unit converter
src/sound.ts      radio sound: recorded voices, plus hiss and beeps synthesised with Web Audio
src/voiceparts.ts how run-time lines (The Watch, player cases) break into recorded pieces
tools/map/        how our copy of the base map is made and put online (see its README)
tools/voices/     how the recordings are made, checked and uploaded (see its README)
src/style.css     all styling
docs/             design notes
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit, and
[docs/WRITING-CASES.md](docs/WRITING-CASES.md) to add chapters or whole cases.

## Outside services

There is no backend. At runtime the browser loads:

- **The map** (tiles, label font, icons) from `map.nightshift.isstiaung.me`, a second R2 bucket. It is
  our own copy of [OpenFreeMap](https://openfreemap.org)'s tiles (data © OpenStreetMap contributors via
  OpenMapTiles), so the game does not lean on a free public service. See [tools/map](tools/map/README.md).
- **Fonts** from Google Fonts.
- **Voice recordings** from `voice.nightshift.isstiaung.me`, the project's Cloudflare R2 bucket.
  They are not in this repository (see [Licence](#licence)).

The map's design is a copy kept in this repo (`public/map-style.json`), and country borders are
drawn from [Natural Earth](https://www.naturalearthdata.com) (public domain) following India's
official view: all of Jammu and Kashmir, Ladakh and Arunachal Pradesh are shown inside India, with
no lines of control. See "Borders" in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Everything the player does is stored in that browser's `localStorage`. Nothing is
sent anywhere. Clearing site data erases it; so does "Erase all progress" on the
title screen.

## Credits

The game shows these under **Credits**, on the title screen and in the Guide.

Made by [Sainath](https://isstiaung.me), while he was on a flight back to India.

- **Built with** [Claude](https://claude.com), by Anthropic: the code, the writing and the puzzles.
- **The narrator and the cast:** [Sarvam AI](https://www.sarvam.ai), Bulbul v4.
- **The callers, and the station operators abroad:** [ElevenLabs](https://elevenlabs.io), Eleven v4, with voices from its Voice Library.
- **The globe:** [MapLibre GL JS](https://maplibre.org). Tiles from [OpenFreeMap](https://openfreemap.org),
  © [OpenMapTiles](https://openmaptiles.org), data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- **Borders and shaded relief:** [Natural Earth](https://www.naturalearthdata.com).
- **Typefaces:** Fraunces, Instrument Sans, JetBrains Mono and Noto Sans, under the SIL Open Font License.
- **Checking the recordings:** Whisper, through faster-whisper.
- **Source and licences:** the code is MIT (see [Licence](#licence)). The build writes the licences of the
  bundled libraries to `licenses.txt`, linked from Credits.

Every voice is computer-generated. No actors were recorded.

## Known limits

- The Earth is treated as a perfect sphere and sunrise/sunset ignore atmospheric
  refraction. Clues are generated with the same maths the instruments use, so the
  puzzles are always consistent, but times can differ from an almanac by a few
  minutes.
- Composed cases use a fixed list of stations and are checked only for "each
  chapter has enough clues". Two nearly parallel lines make an unfair puzzle.
- No accounts: a profile lives in one browser and does not sync. A save link copies it across by hand. Two tabs in the same
  browser share one save and pick up each other's changes.
- Place names are the weakest recordings: the checker hears "Recife" and "Dikson" back as something else.
- Pinned lines keep the text they had when pinned. If a case's wording changes in
  a later version, old pins show the old wording.
- On phones the game shows one panel at a time (Story and Map tabs, and Desk with `?old`). This was
  tested in the Safari and Chrome engines with iPhone 14 and Pixel 7 profiles,
  not on physical devices.
- The voices, the narrator included, are machine-generated: Sarvam's Bulbul v4 for the Indian cast
  and the narrator, ElevenLabs v4 for the foreign stations and the callers of The Watch, the daily signal and Open water. Each take was checked by transcribing it back, which confirms the words but not
  the accent or the acting. The cast was chosen by ear from samples; nobody has listened to every line.
  The narrator does not read anything in Open water or player-made cases.
- The foreign station operators are ElevenLabs library voices cloned from speakers with the accent of
  the place. Reykjavík is a Nordic voice: the library has no Icelandic one.
- Lines in The Watch and in player-made cases are joined from recorded phrases and
  digits, so they sound more clipped than the built-in cases. Free text a player
  writes is not spoken: it plays as synthetic radio chatter.
- Editing a line's text orphans its recording. `npm run voices:check` lists any line
  without one; the build prints the same warning.

## Contributing

Pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), and report security problems
as [SECURITY.md](SECURITY.md) describes.

## Licence

The code and the game's text are under the [MIT licence](LICENSE).

The voice recordings are not. They are made with Sarvam AI and ElevenLabs, are not in this
repository, and are served from the project's own bucket only for the game to play. Don't
redistribute them or use them to train models. The map tiles, map data, borders and typefaces
are under their own licences, listed under [Credits](#credits).
`public/map-style.json` is adapted from OpenFreeMap's Dark style, a fork of OpenMapTiles' Dark
Matter, and keeps those projects' licences and credits: see
[openfreemap-styles](https://github.com/hyperknot/openfreemap-styles) and
[dark-matter-gl-style](https://github.com/openmaptiles/dark-matter-gl-style).
