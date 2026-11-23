# Fixes from the phone, touch and slow-connection pass (23 November 2026)

Tested at 360, 390, 768, 1024 and 1440 pixels wide, with touch at the three narrow widths, and a first
visit on slow 3G (400 kbit/s, 400 ms delay) against the production build. Each fix has a before and an
after screenshot in `shots/`.

| # | What was wrong | What changed | Before | After |
| --- | --- | --- | --- | --- |
| 1 | On a phone the title sat on top of the globe, and the map's own labels ran through the words. | A veil between the globe and the text at narrow widths. | `shots/before-390-01-title.jpg` | `shots/after-390-01-title.jpg` |
| 2 | On a phone's board the floating Guide, Sound and Notebook buttons sat on top of whatever card was scrolled under them, and Guide overlapped "Sound off". | A shelf behind the buttons, and Guide moved clear. | `shots/before-390-02-board.jpg` | `shots/after-390-02-board.jpg` |
| 3 | Touch: the desk's tick boxes were 13 pixels square, the sun clock's slider 16 high. | 22-pixel boxes in a 40-pixel row, a 34-pixel slider. | `shots/before-390-04-play-desk.jpg`, `shots/before-768-04-play-desk.jpg` | `shots/after-390-04-play-desk.jpg`, `shots/after-768-04-play-desk.jpg` |
| 4 | Touch: the lit clues, the floating buttons during a chapter, and the "Credits" and "Copy my save link" links were 18 to 29 pixels high. | Taller hit areas (33 to 38 pixels) without moving the text. | `shots/before-390-03-play-story.jpg` | `shots/after-390-03-play-story.jpg` |
| 5 | Slow 3G: the title appears in one second, but the script takes twelve to arrive. For those eleven seconds "Take the night shift" looked ready and did nothing. | The buttons are dimmed and a line reads "Tuning the radio…" until the page can respond. | `shots/before-3g-03s.jpg` | `shots/after-3g-03s.jpg` (ready: `shots/after-3g-20s.jpg`) |
| 6 | The title still said "Five cases". | "Eight cases". | `shots/before-390-01-title.jpg` | `shots/after-390-01-title.jpg` |

Measured on slow 3G, production build: page styled at 1 s, script running at about 12.5 s, globe drawn
at about 20 s, first line of the first call 2 s after tapping Start. The script is 388 KB compressed,
nearly all of it the map library; loading that separately would bring the 12.5 s down and is the
obvious next step.

No sideways scrolling and no page errors at any width.
