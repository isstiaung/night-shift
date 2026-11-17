# Writing cases

Cases live in `buildUniverse()` in `src/story.ts`. Each case is an array of
`Chapter` objects plus an entry in the returned list.

## A chapter

1. **Pick the true position.** Either a fixed `[lng, lat]`, or derive it so a clue
   comes out as round numbers, e.g. `destination(nairobi.at, 80, 4.5 * 250 * KT)`.
   If another case will refer to it, declare it in the "shared truths" block at
   the top of `buildUniverse()`.
2. **Declare places.** `st(id, name, lng, lat)` for radio stations, `pl(id, name, at)`
   for anything else, including positions fixed in earlier chapters or other cases.
3. **Compute clues and write them into the script:**
   - `brg(from, truth)` → three-digit bearing. A third argument adds receiver error.
   - `sunClue(day, truth, 'set' | 'rise')` → minute of the UTC day; format with `hhmm()`.
   - `shot(at(day, minute), truth)` → sextant altitude to 0.1°.
4. **Write the script.** Each line has a `who`: `narrator` (serif prose), `voice`
   (the lost party), `station`, `ghost` or `you`.
5. **Set `tools`**, and a `lesson` if something is new.
6. **Set `grade`**: `[fixKm, nearKm]`. Loosen it when clues are noisy.
7. **Write three outcomes**: `fix`, `near`, `lost`.
8. **Set `fixName`**: how the position appears in the player's notebook.
9. **Optionally add `recap`**: three one-line openings (`fix`, `near`, `lost`)
   chosen by how the previous chapter in the case went.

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
  Also add `requires`. (Example: Dhruva Drift chapter 2.)

Keep dependency chains acyclic: if A2 needs B2 and B3 needs A3, check there is an
order the player can actually follow.

## Rules of thumb

- Give two independent constraints. If they cross twice, add a sentence that
  rules one crossing out.
- Never type a clue number by hand. Compute it.
- Keep radio lines short. People on bad radios do not make speeches.
- `view` should frame the stations and the answer without pointing at the answer.

After editing, play the chapter through once: `npm run dev`.
