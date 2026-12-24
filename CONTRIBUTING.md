# Contributing

Pull requests are welcome: fixes, better support for phones and browsers, and new
chapters or cases.

For anything bigger than a fix, open an issue first and say what you want to
change. It saves you building something that doesn't fit.

## Getting it running

[Run it](README.md#run-it) in the README covers it: `npm install`, then `npm run dev`.
No accounts, keys or environment variables are needed. The voices play from the
project's online copy (see below).

## What a pull request needs

- **The build passes.** `npm run build` type-checks and builds.
- **The checks pass.** `npx tsx tools/check/clues.ts` proves every chapter can be solved
  from what is said in it. GitHub runs this and the build on every pull request, and nothing
  reaches `main` until they pass. That goes for the maintainer too.
- **If you changed how the game plays, play it in a headless browser.** GitHub does not do this,
  because it is slow there. Run `npx playwright-core install chromium` once, then
  `node tools/check/hands.mjs` for the globe and `node tools/check/play.mjs` for the plotting desk
  at `?old`. Both take `--only` to run just some of it.
- **New or changed chapters follow [docs/WRITING-CASES.md](docs/WRITING-CASES.md).**
- **Say what you tried it on.** Which device and browser, and whether sound was on.
- **Comments say why, not what.**

## Ground rules

- **No backend.** The game is static files. Nothing the player does is sent anywhere:
  no analytics, no accounts, no network calls beyond the map tiles, fonts and voice files.
- **Never commit voice recordings.** The MP3s are made with Sarvam and ElevenLabs, whose
  terms don't allow handing the files out. They are served from the project's own bucket and
  are not covered by this repository's licence. A line whose text you change loses its
  recording and plays as radio chatter until the maintainer records it again; that's fine in a
  pull request. See [tools/voices/README.md](tools/voices/README.md).
- **No calls to voice services from the browser.** Voices are recorded ahead of time.
- **Characters have first names only, and the game stays out of politics.**
- **Borders follow India's official view.** See "Borders" in
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Bugs

Use the bug report form. The case and chapter, and the device and browser, matter most.

## Licence

By contributing, you agree your work is released under the
[MIT licence](LICENSE), like the rest of the project's code and text.
