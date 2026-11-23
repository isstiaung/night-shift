# States

The game used to keep its modes in scattered booleans, timers and CSS classes: a `revealing` class on
the logbook meant "the call is still being spoken", `clockTick !== 0` meant "the clock is running",
two flags together meant "a chapter is being played again". They are now named machines
(`src/state.ts`), each with a table of which state may follow which.

Every machine's state is also on `<body>` as a `data-` attribute. That one decision serves three readers:

- **Players**: the stylesheet styles by state, so what is on screen cannot drift from what the game thinks.
- **Developers**: the table is the documentation. A move that is not in it logs
  `[state] clock: off → paused is not in the table` while developing.
- **Tests and agents**: wait for `body[data-call="heard"]` instead of sleeping or guessing from text.
  `window.nightShift.state()` returns the same states plus detail (story, chapter, seconds left,
  what is plotted, where the mark is) in one read. It cannot change anything.

## The machines

| Attribute | States | Moves | What it means |
| --- | --- | --- | --- |
| `data-phase` | `title` `board` `compose` `live` `play` `blocked` `result` `ending` | Any screen can be left for any other (a button, Back or a link can do it). `result` only ever follows `play`. | Which screen is up. `blocked` is a chapter waiting on another case or on the player's window. |
| `data-call` | `silent` `speaking` `heard` | silent → speaking → heard → speaking (next chapter); either → silent on leaving | The call on the air. While `speaking`, a click or Space brings the next line; hints, the clock and "hear it again" wait for `heard`. |
| `data-clock` | `off` `running` `paused` | off → running ⇄ paused → off | The chapter clock. `paused` while the tour is open or the page is hidden. Seconds left are saved per chapter when it stops (`save.sits`). |
| `data-replay` | `no` `playing` `spent` | no → playing → spent → playing or no | A finished chapter being played again. `playing`: the case is built one turn on, nothing saved yet. `spent`: transmitted, the turn is saved, the way out is back to the ending. |
| `data-mode` | `mark` `measure` | mark ⇄ measure | What a click on the map does. |
| `data-level` | `apprentice` `operator` `veteran` | set when a chapter starts | The level this chapter is being played at. A change of level in the profile takes effect from the next chapter. |
| `data-m` | `story` `desk` `map` | any | Which panel a phone is showing. |

The page starts with `class="booting"` on `<body>`, removed by the first line of script that runs.
Until then the title's buttons are dimmed and a line says the radio is tuning: on a slow connection
the page is drawn many seconds before it can respond.

## States that are still implicit, and why

- **The Watch's battery** (`askTimer`, `askAway`, `save.watch.ask`): one timer with a saved remainder.
  It would be the next to move; it was left alone because it is well covered and unchanged in this pass.
- **Open water** (`src/live.ts`): ships (`ok` `quiet` `saved` `gone`) and planes (`idle` `out`
  `circling` `back`) already use named states on each object.
- **Overlays** (guide, tour, notebook, credits): each is open or shut and they can overlap, so they are
  not one machine. Each has `aria-expanded` on its button.
- **Sound** (on or off, unlocked by a first tap): a browser rule, not a game state.

## Adding one

```ts
const door = machine<'shut' | 'open'>('door', 'shut', { shut: ['open'], open: ['shut'] }, (to) => { /* side effects */ });
door.to('open');           // <body data-door="open">
if (door.is === 'open') …
```

Then add a row above, and a check in `tools/check/play.mjs`.
