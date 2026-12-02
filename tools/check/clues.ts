/**
 * Proves every chapter of every built-in case can be solved from what is said in it, at every
 * level, along every route. Run with: npx tsx tools/check/clues.ts
 *
 * For each chapter it reads the marks on the spoken lines (the same ones apprentices see lit up) and checks:
 *   - every true mark agrees with the true position, and every lie misses it by a long way;
 *   - the words to light up are really in the line;
 *   - the places that fit all the true marks are close enough to the truth to score a good fix
 *     at that level, and anywhere else that fits is ruled out by the chapter's `pick`.
 */
import { bearing, destination, distanceKm, sunAltitude, sunPosition, type LngLat } from '../../src/geo.ts';
import { buildUniverse, HOMES, LEVELS, type Chapter, type Level, type Mark } from '../../src/story.ts';

const R = 6371;
const LENIENCY: Record<Level, number> = { apprentice: 1.75, operator: 1, veteran: 0.5 };
const at = (day: Date, minute: number) => new Date(day.getTime() + minute * 60000);

function miss(ch: Chapter, m: Mark, wedge: boolean): (q: LngLat) => number {
  const place = (id: string) => {
    const p = ch.places.find((x) => x.id === id);
    if (!p) throw new Error(`${ch.fixName}: mark names a place that is not on the map: ${id}`);
    return p.at;
  };
  if (m.k === 'b') {
    const from = place(m.from);
    const slack = wedge ? (m.spread ?? (m.exact ? 0 : 0.5)) : 0;
    return (q) => {
      const off = Math.abs(((bearing(from, q) - m.deg + 540) % 360) - 180);
      if (off > 90) return 1e6;
      return Math.abs(Math.asin(Math.sin(distanceKm(from, q) / R) * Math.sin((Math.max(0, off - slack) * Math.PI) / 180))) * R;
    };
  }
  if (m.k === 'r') {
    const from = place(m.from);
    return (q) => Math.abs(distanceKm(from, q) - m.km);
  }
  if (m.k === 't') return (q) => Math.abs(sunAltitude(at(ch.day, m.minute), q)) * 111.2;
  if (m.k === 'x') return (q) => Math.abs(sunAltitude(at(ch.day, m.minute), q) - m.alt) * 111.2;
  if (m.k === 'z') {
    const s = sunPosition(at(ch.day, m.minute));
    return (q) => distanceKm([s.lng, s.lat], q);
  }
  if (m.k === 'n') {
    const s = sunPosition(at(ch.day, m.minute));
    return (q) => Math.abs(((q[0] - s.lng + 540) % 360) - 180) * 111.2 * Math.cos((q[1] * Math.PI) / 180);
  }
  return (q) => Math.abs(q[1] - m.alt) * 111.2;
}

let bad = 0;
let seen = 0;
const told = new Set<string>();
const fail = (what: string) => {
  if (told.has(what)) return;
  told.add(what);
  bad++;
  console.log(`FAIL ${what}`);
};
const notes = new Set<string>();

for (const level of LEVELS)
  for (let route = 0; route < 3; route++)
    for (let turn = 0; turn < 3; turn++)
      for (const home of route === 0 && turn === 0 ? HOMES.map((h) => h.id) : [HOMES[0].id])
        for (const story of buildUniverse({ home }, { level, route, turn: () => turn }))
          for (const ch of story.chapters) {
            seen++;
            const id = `${story.id} ${ch.n} [${level}, route ${route}, turn ${turn}${home === HOMES[0].id ? '' : `, ${home}`}]`;
            const marks = ch.script.flatMap((l) => (l.marks ?? []).map((m) => ({ m, text: l.text, who: l.label })));
            for (const { m, text } of marks) if (m.show && !text.includes(m.show)) fail(`${id}: "${m.show}" is not in the line it marks`);
            if (!ch.hints || ch.hints.length !== 2) fail(`${id}: needs two hints`);
            // The caller's reach ring is drama, not a clue: a mark dropped on it must not pass for a good fix.
            if (ch.reach && ch.reach.km[0] - distanceKm(ch.reach.from, ch.truth) < ch.grade[0] * 2)
              fail(`${id}: the reach ring starts only ${(ch.reach.km[0] - distanceKm(ch.reach.from, ch.truth)).toFixed(0)} km beyond the truth`);
            const truths = marks.filter((x) => !x.m.lie).map((x) => x.m);
            const lies = marks.filter((x) => x.m.lie).map((x) => x.m);
            if (truths.length < 1) fail(`${id}: no marks`);
            for (const m of truths) {
              const d = miss(ch, m, true)(ch.truth);
              if (d > (m.k === 't' || m.k === 'z' ? 30 : 22)) fail(`${id}: a ${m.k} mark ("${m.show}") misses the truth by ${d.toFixed(0)} km`);
            }
            for (const m of lies) {
              const d = miss(ch, m, true)(ch.truth);
              if (d < ch.grade[1]) fail(`${id}: the lie ("${m.show}") is only ${d.toFixed(0)} km off, too close to tell`);
            }
            const fair = ch.grade[0] * LENIENCY[level];
            // How far off a line a careful plot can land: a minute of sun is far wider than a kilometre of ring.
            const tol = (m: Mark) => (m.k === 't' || m.k === 'z' ? 4 : m.k === 'x' || m.k === 'p' ? 1.2 : 1);
            const tests = truths.map((m) => { const f = miss(ch, m, true); const k = tol(m); return (q: LngLat) => f(q) / k; });
            const worst = (q: LngLat) => Math.max(...tests.map((t) => t(q)));
            const rough = truths.some((m) => m.k === 'b' && m.spread);
            if (rough) {
              // Rough bearings: a careful player marks the middle of where they come closest to meeting.
              const exact = truths.map((m) => miss(ch, m, false));
              let best = ch.truth;
              let least = Infinity;
              for (let n = -500; n <= 500; n += 10)
                for (let e = -500; e <= 500; e += 10) {
                  const q = destination(destination(ch.truth, 0, n), 90, e);
                  const sum = exact.reduce((a, t) => a + Math.min(t(q), 1e4) ** 2, 0);
                  if (sum < least) [least, best] = [sum, q];
                }
              const d = distanceKm(best, ch.truth);
              if (d > fair) fail(`${id}: the middle of the rough lines is ${d.toFixed(0)} km out; a good fix needs ${fair.toFixed(0)}`);
            } else {
              let far = 0;
              let fits = 0;
              for (let n = -400; n <= 400; n += 5)
                for (let e = -400; e <= 400; e += 5) {
                  const q = destination(destination(ch.truth, 0, n), 90, e);
                  if (worst(q) > 6) continue;
                  // Further off than a near miss is another place altogether: that is for `pick` to settle, below.
                  if (ch.pick && distanceKm(q, ch.truth) > ch.grade[1]) continue;
                  fits++;
                  far = Math.max(far, distanceKm(q, ch.truth));
                }
              if (!fits) fail(`${id}: nothing fits all the marks near the truth`);
              // A single mark that names the place outright (the sun overhead) is enough; otherwise two lines must cross.
              if (truths.length < 2 && truths[0]?.k !== 'z') fail(`${id}: only one line: nothing to cross it with`);
              if (far > fair) fail(`${id}: places up to ${far.toFixed(0)} km away fit every mark; a good fix needs ${fair.toFixed(0)}`);
            }
            // Anywhere else on the globe that fits as well.
            let other: LngLat | null = null;
            for (let lat = -86; lat <= 88 && !other; lat += 2)
              for (let lng = -180; lng < 180 && !other; lng += 2) {
                const c: LngLat = [lng, lat];
                if (distanceKm(c, ch.truth) < 450 || worst(c) > 200) continue;
                for (let n = -180; n <= 180 && !other; n += 15)
                  for (let e = -180; e <= 180 && !other; e += 15) {
                    const q = destination(destination(c, 0, n), 90, e);
                    if (distanceKm(q, ch.truth) > ch.grade[1] && worst(q) < 12) other = q;
                  }
              }
            // A liar's chapter: believing the lie and doubting one true thing instead must not also make a tidy answer.
            if (lies.length) {
              // Only the liar's own statements are in doubt: the stations are honest.
              const liar = marks.find((x) => x.m.lie)!.who;
              const all = [...truths, ...lies].map((m) => miss(ch, m, true));
              let fake: LngLat | null = null;
              for (let drop = 0; drop < truths.length && !fake; drop++) {
                if (marks.find((x) => x.m === truths[drop])!.who !== liar) continue;
                const rest = all.filter((_, i) => i !== drop);
                const w = (q: LngLat) => Math.max(...rest.map((t) => t(q)));
                for (let lat = -60; lat <= 70 && !fake; lat += 1.5)
                  for (let lng = -180; lng < 180 && !fake; lng += 1.5) {
                    const c: LngLat = [lng, lat];
                    if (w(c) > 220) continue;
                    for (let n = -120; n <= 120 && !fake; n += 15)
                      for (let e = -120; e <= 120 && !fake; e += 15) {
                        const q = destination(destination(c, 0, n), 90, e);
                        if (distanceKm(q, ch.truth) > ch.grade[0] && w(q) < 70) fake = q;
                      }
                  }
              }
              if (fake) fail(`${id}: the lie and all but one of the true clues also agree, near (${fake[0].toFixed(1)}, ${fake[1].toFixed(1)})`);
            }
            if (other && !ch.pick) fail(`${id}: a second place fits (${other[0].toFixed(1)}, ${other[1].toFixed(1)}) and nothing says which`);
            if (other && ch.pick) notes.add(`${story.id} ${ch.n} [${level}]: two places fit; the chapter says "${ch.pick}"`);
          }
for (const n of [...notes].sort()) console.log(`note ${n}`);
console.log(bad ? `\n${bad} problems in ${seen} chapters` : `\nall ${seen} chapters can be solved from what is said in them`);
process.exit(bad ? 1 : 0);
