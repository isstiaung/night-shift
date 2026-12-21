/**
 * After a miss: which lines the clues really gave, and what was different about the player's.
 * Pure functions. It reads the marks on the lines that were spoken (see Mark in story.ts) and the
 * player's plots, so it can only ever talk about what was said and what was drawn.
 */
import { distanceKm, fmtKm, hhmm, R_KM, sunPosition, type LngLat } from './geo';
import type { Plot } from './map';
import type { Chapter, Mark } from './story';

export interface Step {
  /** The line as it should have been drawn. */
  text: string;
  /** What the player did instead; empty if they had it right. */
  note: string;
  ok: boolean;
  /** They were never told this one: it is offered, not held against them. */
  unasked?: boolean;
  /** To draw on the map. A clue that is not one line (the sun overhead) has none. */
  plot?: Plot;
}
export interface Working {
  steps: Step[];
  /** One sentence on what went wrong. */
  sum: string;
}
/** Where the sun clock was left, or null if the day / night line was never put on the map. */
type SunClock = number | null;

const d3 = (deg: number) => String(Math.round(deg) % 360).padStart(3, '0');
const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const ringKm = (alt: number) => ((90 - alt) * Math.PI * R_KM) / 180;

/** Every true thing that was said, once each. */
export function truths(ch: Chapter): { mark: Mark; asked: boolean }[] {
  const seen = new Set<string>();
  const once = (m: Mark) => {
    const { show: _, ...rest } = m;
    const key = JSON.stringify(rest);
    return !m.lie && !seen.has(key) && !!seen.add(key);
  };
  const said = ch.script.flatMap((l) => l.marks ?? []).filter(once).map((mark) => ({ mark, asked: true }));
  // A caller with a battery: the questions that would have settled it, if they were not asked.
  const missed = (ch.asks?.options ?? []).filter((o) => o.key).flatMap((o) => o.answer.marks ?? []).filter(once).map((mark) => ({ mark, asked: false }));
  return [...said, ...missed];
}

export function workingOf(ch: Chapter, plots: Plot[], sun: SunClock): Working | null {
  const all = truths(ch);
  if (!all.length) return null;
  const place = (id: string) => ch.places.find((p) => p.id === id);
  const name = (id: string) => (place(id)?.name ?? 'there').replace(/^(The|Where|Their) /, (w) => w.toLowerCase());
  const bearings = plots.filter((p) => p.kind === 'bearing');
  const rings = plots.filter((p) => p.kind === 'ring');
  const ring = (id: string, label: string, center: LngLat, km: number): Plot => ({ id, kind: 'ring', label, center, km });
  const under = (minute: number): LngLat => {
    const s = sunPosition(new Date(ch.day.getTime() + minute * 60000));
    return [s.lng, s.lat];
  };
  const times = all.filter(({ mark: m }) => m.k === 't' || m.k === 'z' || m.k === 'n').length;

  const steps = all.map(({ mark: m, asked }, i): Step => {
    const id = `w${i}`;
    const done = (text: string, note: string, plot?: Plot): Step => {
      if (!asked) return { text, note: 'you did not ask for this one', ok: false, unasked: true, plot };
      return { text, note, ok: !note, plot };
    };
    if (m.k === 'b') {
      const from = place(m.from);
      const mine = bearings.find((p) => p.fromId === m.from);
      const elsewhere = bearings.find((p) => turn(p.deg, m.deg) <= 1);
      const note =
        mine && turn(mine.deg, m.deg) <= 1.5 ? ''
        : mine && turn(mine.deg, m.deg + 180) <= 1.5 ? 'yours ran the opposite way'
        : mine ? `you drew ${d3(mine.deg)}`
        : elsewhere ? `you drew it from ${name(elsewhere.fromId)}`
        : 'you did not draw it';
      return done(`Bearing ${d3(m.deg)}${m.spread ? ` ± ${m.spread}` : ''} from ${name(m.from)}`, note, from && { id, kind: 'bearing', label: '', fromId: m.from, from: from.at, deg: m.deg, ...(m.spread ? { spread: m.spread } : {}) });
    }
    if (m.k === 'r') {
      const from = place(m.from);
      const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(10, b * 0.02);
      const mine = from ? rings.filter((p) => distanceKm(p.center, from.at) < 5) : [];
      const note =
        mine.some((p) => near(p.km, m.km)) ? ''
        : mine.length ? `you drew ${fmtKm(mine[0].km)}`
        : rings.some((p) => near(p.km, m.km)) ? 'yours was round the wrong place'
        : 'you did not draw it';
      return done(`Ring of ${fmtKm(m.km)} round ${name(m.from)}`, note, from && ring(id, '', from.at, m.km));
    }
    if (m.k === 'x') {
      const center = under(m.minute);
      const km = ringKm(m.alt);
      const right = rings.some((p) => distanceKm(p.center, center) < 60 && Math.abs(p.km - km) < 25);
      const sameHeight = rings.some((p) => Math.abs(p.km - km) < 25);
      const sameTime = rings.find((p) => distanceKm(p.center, center) < 60);
      const note = right ? '' : sameHeight ? 'your sun clock was set to another time' : sameTime ? `you plotted ${(90 - (sameTime.km * 180) / (Math.PI * R_KM)).toFixed(1)}°` : 'you did not plot it';
      return done(`Sextant ${m.alt.toFixed(1)}° at ${hhmm(m.minute)} GMT`, note, ring(id, '', center, km));
    }
    if (m.k === 'p') {
      const km = ringKm(m.alt);
      const mine = rings.find((p) => p.center[1] > 89.9);
      return done(`Pole Star at ${m.alt.toFixed(1)}°`, mine && Math.abs(mine.km - km) < 25 ? '' : mine ? `you plotted ${(90 - (mine.km * 180) / (Math.PI * R_KM)).toFixed(1)}°` : 'you did not plot it', ring(id, '', [0, 90], km));
    }
    // The sun clock shows one time at once, so with several times to set, where it was left says nothing.
    const right = sun !== null && Math.abs(sun - m.minute) <= 3;
    const note = right || (times > 1 && sun !== null) ? '' : sun === null ? 'your day / night line was off' : `your sun clock said ${hhmm(sun)}`;
    if (m.k === 't') return done(`Day / night line at ${hhmm(m.minute)} GMT`, note, ring(id, '', under(m.minute), ringKm(0)));
    if (m.k === 'z') return done(`Under the sun at ${hhmm(m.minute)} GMT`, note);
    return done(`Due north or south of the sun at ${hhmm(m.minute)} GMT`, note);
  });

  const wrong = steps.filter((s) => !s.ok);
  const unasked = all.some((t) => !t.asked);
  const pick = ch.pick ? ` Where more than one place fits, take the one ${ch.pick}.` : '';
  const lie = ch.script.some((l) => l.marks?.some((m) => m.lie)) ? ' One thing you were told is not on this list: it was a lie.' : '';
  const sum = (ch.converge ? 'The mark had to be inside every one of these circles.'
    : all.every((t) => !t.asked) ? 'You did not ask anything. These questions would have settled it.'
    : wrong.length && steps.length === 1 ? 'This was the clue that placed them.'
    : !wrong.length
    ? `Your lines were right. The mark was not where they all meet.${pick}`
    : unasked && wrong.length === all.filter((t) => !t.asked).length
      ? 'You drew what you were told. These questions together would have settled it.'
      : wrong.length === 1
        ? `One line put you in the wrong place.${pick}`
        : `They are where these lines meet.${pick}`) + lie;
  return { steps, sum };
}
