# Writing cases

Cases live in `buildUniverse()` in `src/story.ts`. Each case is an array of
`Chapter` objects plus an entry in the returned list.

## A chapter

1. **Pick the true position.** Either a fixed `[lng, lat]`, or derive it so a clue
   comes out as round numbers, e.g. `destination(krt.at, 80, 4.5 * kmh)`.
   If another case will refer to it, declare it in the "shared truths" block at
   the top of `buildUniverse()`.
2. **Declare places.** `st(id, name, lng, lat)` for radio stations, `pl(id, name, at)`
   for anything else, including positions fixed in earlier chapters or other cases.
3. **Compute clues and write them into the script:**
   - `brg(from, truth)` → three-digit bearing. A third argument adds receiver error.
   - `sunClue(day, truth, 'set' | 'rise')` → minute of the GMT day; format with `hhmm()`.
   - `shot(at(day, minute), truth)` → sextant altitude to 0.1°.
4. **Write the script.** Each line has a `who`: `narrator` (serif prose), `voice`
   (the lost party), `station`, `ghost` or `you`.
5. **Set `tools`**, and a `lesson` if something is new.
6. **Set `grade`**: `[fixKm, nearKm]`. Loosen it when clues are noisy.
7. **Write three outcomes**: `fix`, `near`, `lost`.
8. **Set `fixName`**: how the position appears in the player's notebook.
   If the case follows someone across the map, give the story `track: { from: place }` (or `track: {}`)
   and list on each chapter the places they passed through since the last one as `via: [place, …]`.
   The game draws the path through the start, each stop and each earlier true position.
9. **Optionally add `recap`**: three one-line openings (`fix`, `near`, `lost`)
   chosen by how the previous chapter in the case went.
10. **Give the person on the other end a voice** in `src/talk.ts`, keyed `case:chapter`:
    - `stake`: what is running out for them. The clock is shown as this ("Fuel · 4:12").
    - `onTheLine`: what they say while you work, so the line never goes dead. Two lines after the
      first and second plots, one if the desk goes quiet for 40 seconds, one if the player marks land
      while they are over water, and one with a minute left.
    - `heard`: what they say the moment your position reaches them, before the narrator reads the outcome.
    - `headline`: the result in a few words. The distance becomes the small print.

    They are spoken by whoever speaks first in the chapter, and recorded like every other line. Leave
    lines out where silence is the story: a caller whose radio has just died says nothing more.
    Say nothing the clues have not said.
11. **Rarely, a `reach` ring**: how far they could have got from where they were last known, widening
    as the clock runs. It must be an outer edge well beyond the answer, and never where a ring from the
    same place is a clue. Cases listed in `REACH` in `src/cases.ts` get one from the last fix automatically.

## Three levels, three routes

Write the operator's version first. Then:

- **Apprentice:** the same clues, or one more clean line as a check (a second station, a total
  already added up). Never a clue that needs an instrument the chapter has not taught yet.
- **Veteran:** fewer or rougher. Take a station away and give a speed and a time instead; split a
  distance into two legs; put a clock on local time. A veteran has every instrument, so any of them
  can be needed. If the clues now leave two places, set `pick` to the words in the script that say
  which, and make sure those words are true on every route.
- **Routes:** give `own('story')(a, b, c)` three positions a few hundred kilometres apart. Anything
  said about the place (a compass direction, "south of Madagascar", a distance) must be true for all
  three, or be worked out from the position.
- Put a `mark` on every number the player needs. Then run `npx tsx tools/check/clues.ts`: it will
  tell you if a variant cannot be solved, is unfair at its level, or has a second answer.
- Every distinct line is recorded. Three positions and three levels of one line is up to nine
  recordings, so keep the varying part of a line short.

## A case

Add `{ id, title, tagline, dates, unlockAfter, chapters, ending }` to the list
returned by `buildUniverse()`. `unlockAfter` is a list of case ids that must be
finished first; use `[]` for a case that is open from the start.

## Linking cases

There are three ways, in increasing order of commitment:

- **Shared people and events.** Mention them. Costs nothing.
- **A carried position.** List another chapter's truth as a `pl(...)` place and
  add `requires: { story, chapter, hint }` so the chapter waits until the player
  has that fix.
- **A carried number.** Compute a clue from another chapter's time or position,
  but do not print it; make the player remember it or find it in their notebook.
  Also add `requires`. (Example: Himadri Drift chapter 2.)

Keep dependency chains acyclic: if A2 needs B2 and B3 needs A3, check there is an
order the player can actually follow.

## Rules of thumb

- Give two independent constraints. If they cross twice, add a sentence that
  rules one crossing out.
- Never type a clue number by hand. Compute it.
- Keep radio lines short. People on bad radios do not make speeches.
- `view` should frame the stations and the answer without pointing at the answer.

After editing, play the chapter through once: `npm run dev`.

## Everything named must be on the map

If a line mentions a sea, a desert, a river, a mountain or a town, the player must be able to find it.
Towns go in the chapter's `places` (or `via`). Seas, oceans and landmarks go in `src/geography.ts`;
the base map labels none of them. A storm goes in the chapter's `weather`.

## Plain words

Write for someone who has never been on a boat. Times are GMT, speeds are kilometres an hour, and
a radio signal is a signal. The only instrument words are bearing, fix, heading and sextant, and the
Guide explains each. If a line needs a new term, add it to `TERMS` in `src/guide.ts`.
People have a first name only.

## Names

This is meant to be a game nobody has a reason to argue with. Before adding a name, check it is not
a current politician's, a party's symbol or colour, a trademark, a river or region in an active
dispute, or a place that has been officially renamed (use a neutral name such as "Andaman Radio").
Birds, trees, spices and ordinary first names are safe ground.
