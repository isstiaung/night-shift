/**
 * Hands on the globe: the instruments without the desk. You pull a line out of a station, stretch a
 * ring round a place, drag the edge of night (or the sun itself) across the Earth, carry the sextant or the
 * Pole Star to where the sky looked like that, tap a station to ask it something, and hold down on the mark
 * to send it.
 *
 * It draws nothing itself: it turns a gesture into a bearing, a distance or a minute and hands that to
 * main.ts, which draws it exactly as the desk would. The desk itself, where the numbers are typed in, is
 * still there for anyone who prefers it: ?old in the address.
 */
import * as maplibregl from 'maplibre-gl';
import { fmtPos } from './dom';
import { R_KM, bearing, destination, distanceKm, fmtKm, hhmm, sunAltitude, sunPosition, type LngLat } from './geo';
import type { StoryMap } from './map';
import type { Mark, Place } from './story';

export const HANDS = !new URLSearchParams(location.search).has('old');

/** Field notes and hints are written for the desk. The same advice, for hands. */
const WORDS: [RegExp, string][] = [
  [/Set the sun clock to (\d\d:\d\d) and turn on the day \/ night line\. The answer is under the bright dot/g, 'Pull the sun to $1. The answer is right under it'],
  [/Set the sun clock to (\d\d:\d\d) and turn on the day \/ night line/g, 'Pull sunset or sunrise across until it says $1'],
  [/, then plot a sextant reading of/g, ', then pull the sextant to'],
  // The sun has been pulled to its place by the step before this one.
  [/Turn on the day \/ night line to see the bright dot \(the sun clock is at \d\d:\d\d\)\. The answer/g, 'The answer'],
  [/Plot the Pole Star at/g, 'Pull the Pole Star to'],
  [/The sun clock marks it with a bright dot/g, 'Pull the sun, and that place moves with it'],
  [/enter the angle in the sextant/g, 'pull the sextant to that height'],
  [/The sun clock is set to/g, 'The sun here is the sun of'],
  [/the sun clock’s bright dot|the bright dot/g, 'the sun'],
  [/et the sun clock to/g, 'ull the sun to'],
  [/et the sun clock (before|for)/g, 'ull the sun to the right time $1'],
  [/\bSull/g, 'Pull'],
  [/\bsull/g, 'pull'],
];
export const inHands = (text: string) => (HANDS ? WORDS.reduce((t, [a, b]) => t.replace(a, b), text) : text);

/** A height of the sun, measured at a minute of the day. */
export interface Sight {
  minute: number;
  alt: number;
}

export interface HandsHost {
  view: StoryMap;
  on: () => boolean;
  places: () => Place[];
  day: () => Date;
  /** Which handles this chapter has a use for so far. */
  has: (tool: 'ring' | 'sun' | 'edge' | 'star') => boolean;
  /** How many heights of the sun have been spoken of, and those measured on the globe. */
  sightsTold: () => number;
  sights: () => Sight[];
  sight: (s: Sight, done: boolean) => void;
  dropSight: (minute: number) => void;
  star: () => number | null;
  setStar: (alt: number, done: boolean) => void;
  dropStar: () => void;
  /** Has the player set the time yet? A height of the sun means nothing without one. */
  timeSet: () => boolean;
  /** Numbers somebody has said aloud so far. */
  heard: () => Mark[];
  /**
   * Whether the hand catches on those numbers. Only for apprentices: for anyone else it would give the
   * answer to a player who swept about until something clicked, without listening.
   */
  catches: () => boolean;
  line: (from: Place, deg: number, spread: number, done: boolean) => void;
  ring: (from: Place, km: number, done: boolean) => void;
  /** What is drawn from a place now, for the arrow keys to carry on from. */
  drawn: (from: Place, kind: 'bearing' | 'ring') => number | null;
  /** Dragged back to where it came from: take it off the chart. */
  drop: (from: Place, kind: 'bearing' | 'ring') => void;
  minute: () => number;
  sun: (minute: number, done: boolean) => void;
  /** Everything told so far has been drawn: a tap is a mark now, even on top of a station. */
  ready: () => boolean;
  /** Tapped, not dragged. False if there was nothing to ask it. */
  tap: (from: Place) => boolean;
  /** A drag was cut short: keep what is drawn. */
  stay: () => void;
  send: () => void;
  click: () => void;
}

/** Something in the sky whose height is being measured. A sight with no minute yet is a new one. */
type Sky = { what: 'star'; moved: boolean } | { what: 'sight'; minute: number | null; el: HTMLElement; moved: boolean };
type Held = { what: 'bearing' | 'ring'; from: Place; moved: boolean; /** Has it been clear of the station yet? */ out?: boolean } | { what: Edge | 'noon'; moved: boolean } | Sky;
/** The two edges of night: where the sun is going down, and where it is coming up. */
type Edge = 'dusk' | 'dawn';

const wrapMin = (m: number) => ((Math.round(m) % 1440) + 1440) % 1440;
const apart = (a: number, b: number) => Math.min(wrapMin(a - b), wrapMin(b - a));

const KM_PER_DEG = (Math.PI * R_KM) / 180;

export function initHands(h: HandsHost) {
  const map = h.view.map;
  const box = map.getCanvasContainer();
  const read = Object.assign(document.createElement('div'), { className: 'hand-read', hidden: true });
  document.body.append(read);
  let held: Held | null = null;
  let start = { x: 0, y: 0 };
  let caught = '';
  let frame = 0;
  let quietUntil = 0;
  /** The finger or button that is holding on. Any other is ignored until it lets go. */
  let holder = -1;
  /** Which handle last set the time: a height of the sun goes with the sun, not with a sunset. */
  let timedBy: 'sun' | 'edge' = 'edge';

  const local = (e: PointerEvent) => {
    const r = box.getBoundingClientRect();
    return new maplibregl.Point(e.clientX - r.left, e.clientY - r.top);
  };
  const under = (e: PointerEvent): LngLat => {
    const p = map.unproject(local(e));
    return [p.lng, p.lat];
  };
  /** Where a point is on the screen, or null if it is round the back of the globe. */
  const seen = (p: LngLat) => {
    const s = map.project(p);
    const back = map.unproject(s);
    return distanceKm([back.lng, back.lat], p) < 80 ? s : null;
  };
  const say = (e: PointerEvent, big: string, small: string, hit: boolean) => {
    read.hidden = false;
    read.classList.toggle('hit', hit);
    read.innerHTML = '<b></b><span></span>';
    read.firstElementChild!.textContent = big;
    read.lastElementChild!.textContent = small;
    read.style.transform = `translate(${Math.min(innerWidth - 190, e.clientX + 20)}px, ${Math.max(12, e.clientY - 62)}px)`;
  };
  /** A small click, once, each time the hand catches on something that was said. */
  const catchOn = (key: string) => {
    if (key && key !== caught) h.click();
    caught = key;
  };

  // ---- the two handles that are not stations: the edge of night, and the sun
  const handle = (cls: string, label: string) => {
    const el = document.createElement('div');
    el.className = `grip ${cls}`;
    el.innerHTML = `<i></i><span class="m-label">${label}</span>`;
    el.hidden = true;
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    box.append(el);
    return el;
  };
  const edges: Record<Edge, HTMLElement> = { dusk: handle('grip-night grip-dusk', 'sunset'), dawn: handle('grip-night grip-dawn', 'sunrise') };
  const noon = handle('grip-noon', 'the sun');
  const star = handle('grip-star', 'Pole Star');
  /** One for each height measured, and one more while there is another to measure. */
  const sextants: HTMLElement[] = [];
  const sunAt = (minute: number): LngLat => {
    const s = sunPosition(new Date(h.day().getTime() + minute * 60000));
    return [s.lng, s.lat];
  };
  const put = (el: HTMLElement, x: number, y: number, docked = false) => {
    el.hidden = false;
    el.classList.toggle('docked', docked);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  };
  /** Crossings on the screen. A handle sits clear of them: they are what the player is about to tap. */
  let crossed: { x: number; y: number }[] = [];
  const inTheWay = (s: { x: number; y: number }) => (crossed.some((c) => Math.hypot(c.x - s.x, c.y - s.y) < 60) ? 2000 : 0);
  const up = (m: number, p: LngLat) => sunAltitude(new Date(h.day().getTime() + wrapMin(m) * 60000), p) >= 0;
  /** On the edge of night, which edge: is the sun lower there a little later, or higher? */
  const sideOf = (p: LngLat): Edge => (up(Math.round(h.minute()) + 6, p) ? 'dawn' : 'dusk');
  /** The part of the globe that no panel covers. */
  const open = () => {
    const wide = innerWidth >= 900;
    return { l: wide ? 440 : 20, r: innerWidth - 30, t: 40, b: innerHeight - (wide ? 100 : 130) };
  };
  /**
   * The night handle rides the line at the visible point nearest the middle of the open map; the sun's sits
   * where it is overhead. Whichever is out of sight waits at the side, to be pulled in from there.
   */
  function place() {
    for (const el of box.querySelectorAll<HTMLElement>('[data-place]:not([tabindex])')) {
      const name = h.places().find((p) => p.id === el.dataset.place)?.name ?? '';
      const grip = el.querySelector<HTMLElement>('.grip-ring');
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', `${name}. Arrow keys draw a line from here, Enter asks.`);
      if (grip) {
        grip.tabIndex = 0;
        grip.setAttribute('role', 'button');
        grip.setAttribute('aria-label', `Distance from ${name}. Arrow keys draw a ring.`);
      }
    }
    crossed = h.view.crossPoints().flatMap((p) => seen(p) ?? []);
    const o = open();
    // Handles with nowhere to be on the open map wait in a column at the side, always in the same order.
    let slot = 0;
    const dock = (el: HTMLElement) => put(el, o.r - 40, innerHeight * (0.2 + 0.115 * slot++), true);
    const none = !h.on();
    if (held?.what !== 'star') {
      const alt = h.star();
      if (none || !h.has('star')) star.hidden = true;
      else ride(star, alt === null ? null : { center: [0, 90], km: (90 - alt) * KM_PER_DEG }, dock);
      star.lastElementChild!.textContent = alt === null ? 'Pole Star' : `Pole Star ${alt.toFixed(1)}°`;
    }
    if (none || !h.has('sun')) {
      for (const el of [edges.dusk, edges.dawn, noon, ...sextants]) el.hidden = true;
      return;
    }
    const inside = (s: { x: number; y: number } | null) => !!s && s.x > o.l && s.x < o.r && s.y > o.t && s.y < o.b;
    const mid = { x: (o.l + o.r) / 2, y: innerHeight * 0.42 };
    const line = h.view.nightEdge().flatMap((p) => {
      const s = Math.abs(p[1]) > 78 ? null : seen(p);
      return s && inside(s) ? [{ s, side: sideOf(p) }] : [];
    });
    for (const side of ['dusk', 'dawn'] as const) {
      if (held?.what === side) continue;
      if (!h.has('edge')) {
        edges[side].hidden = true;
        continue;
      }
      let best: { x: number; y: number } | null = null;
      let near = Infinity;
      for (const { s, side: is } of line) {
        const d = Math.hypot(s.x - mid.x, s.y - mid.y) + inTheWay(s);
        if (is === side && d < near) [near, best] = [d, s];
      }
      if (best) put(edges[side], best.x, best.y);
      else dock(edges[side]);
    }
    if (held?.what !== 'noon') {
      const s = seen(sunAt(h.minute()));
      if (s && inside(s)) put(noon, s.x, s.y);
      else dock(noon);
    }
    if (held?.what === 'sight') return;
    const taken: (Sight | null)[] = h.sights();
    if (taken.length < h.sightsTold()) taken.push(null);
    while (sextants.length < taken.length) sextants.push(handle('grip-sight', ''));
    sextants.forEach((el, i) => {
      const s = taken[i];
      if (s === undefined) return void (el.hidden = true);
      el.dataset.minute = s ? String(s.minute) : '';
      el.lastElementChild!.textContent = s ? `${s.alt.toFixed(1)}° at ${hhmm(s.minute)}` : 'sextant';
      ride(el, s && { center: sunAt(s.minute), km: (90 - s.alt) * KM_PER_DEG }, dock);
    });
  }
  /** Sit on a circle, at its visible point nearest the middle of the open map. Without one, wait at the side. */
  function ride(el: HTMLElement, c: { center: LngLat; km: number } | null, dock: (el: HTMLElement) => void) {
    const o = open();
    const mid = { x: (o.l + o.r) / 2, y: innerHeight * 0.42 };
    let best: { x: number; y: number } | null = null;
    let near = Infinity;
    for (let d = 0; c && d < 360; d += 1.5) {
      const s = seen(destination(c.center, d, c.km));
      if (!s || s.x < o.l || s.x > o.r || s.y < o.t || s.y > o.b) continue;
      const far = Math.hypot(s.x - mid.x, s.y - mid.y) + inTheWay(s);
      if (far < near) [near, best] = [far, s];
    }
    if (best) put(el, best.x, best.y);
    else dock(el);
  }
  map.on('move', place);

  /** The time nearest to now at which the sun goes down, or comes up, at a point. */
  const edgeAt = (p: LngLat, side: Edge): number | null => {
    const now = Math.round(h.minute());
    for (let d = 0; d <= 720; d++) for (const s of d ? [d, -d] : [0]) if (up(now + s, p) !== up(now + s + 1, p) && up(now + s, p) === (side === 'dusk')) return wrapMin(now + s);
    return null;
  };
  const noonAt = (p: LngLat): number => {
    let best = h.minute();
    let near = Infinity;
    for (let m = 0; m < 1440; m++) {
      const off = Math.abs(((sunPosition(new Date(h.day().getTime() + m * 60000)).lng - p[0] + 540) % 360) - 180);
      if (off < near) [near, best] = [off, m];
    }
    return best;
  };

  function follow(e: PointerEvent, done: boolean) {
    if (!held) return;
    const p = under(e);
    const spoken = h.catches() ? h.heard() : [];
    if (held.what === 'bearing' || held.what === 'ring') {
      const { from, what } = held;
      const home = seen(from.at);
      const at = local(e);
      const near = !!home && Math.hypot(home.x - at.x, home.y - at.y) < (what === 'ring' ? 12 : 20);
      // A wobble on the spot is not a pull, and must not undo one.
      if (near && !held.out) return;
      held.out = true;
      // Brought back to where it started: let go of it.
      if (near) {
        h.drop(from, what);
        catchOn('');
        say(e, 'let go', `to clear ${from.name}`, false);
        return;
      }
      if (what === 'bearing') {
        const raw = bearing(from.at, p);
        // Close in, a degree is less than a pixel: be as forgiving as the hand is.
        const reach = home ? Math.min(9, Math.max(2.5, (9 / Math.hypot(home.x - at.x, home.y - at.y)) * 57.3)) : 2.5;
        const said = spoken.find((m) => m.k === 'b' && m.from === from.id && Math.abs(((raw - m.deg + 540) % 360) - 180) < reach);
        // How unsure a station is belongs to the station, whichever way the line is pointing.
        const vague = h.heard().find((m) => m.k === 'b' && m.from === from.id && m.spread);
        const deg = said?.k === 'b' ? said.deg : Math.round(raw) % 360;
        catchOn(said ? `b${from.id}${deg}` : '');
        h.line(from, deg, vague?.k === 'b' ? (vague.spread ?? 0) : 0, done);
        say(e, `${String(deg).padStart(3, '0')}°`, `from ${from.name}`, !!said);
      } else {
        const raw = distanceKm(from.at, p);
        const kmPerPx = 40075 / (512 * 2 ** map.getZoom());
        const said = spoken.find((m) => m.k === 'r' && m.from === from.id && Math.abs(raw - m.km) < Math.max(12 * kmPerPx, m.km * 0.02));
        const km = said?.k === 'r' ? said.km : Math.max(10, Math.round(raw / 10) * 10);
        catchOn(said ? `r${from.id}${km}` : '');
        h.ring(from, km, done);
        say(e, fmtKm(km), `from ${from.name}`, !!said);
      }
      return;
    }
    if (held.what === 'star' || held.what === 'sight') return height(e, held, p, spoken, done);
    const raw = held.what === 'noon' ? noonAt(p) : edgeAt(p, held.what);
    if (raw === null) return;
    const said = spoken.find((m) => 'minute' in m && (m.k === 't') === (held!.what !== 'noon') && apart(m.minute, raw) <= 9);
    const minute = said && 'minute' in said ? said.minute : raw;
    catchOn(said ? `t${minute}` : '');
    timedBy = held.what === 'noon' ? 'sun' : 'edge';
    h.sun(minute, done);
    const at = local(e);
    if (held.what !== 'noon') put(edges[held.what], at.x, at.y);
    else {
      // Where it is overhead, or, if that is round the back, under the hand.
      const s = seen(sunAt(minute)) ?? at;
      put(noon, s.x, s.y);
    }
    say(e, hhmm(minute), held.what === 'dusk' ? 'GMT, sunset here' : held.what === 'dawn' ? 'GMT, sunrise here' : 'GMT, sun overhead', !!said);
  }

  /**
   * The minute a height belongs to. It keeps its own, unless the sun has since been moved to another time and
   * there is no height left to measure there: then the time was being put right, and it is measured again.
   */
  const timeOf = (minute: number | null): number => {
    const now = wrapMin(h.minute());
    const all = h.sights();
    if (minute === null) return now;
    if (timedBy !== 'sun' || now === minute || all.length < h.sightsTold() || all.some((s) => s.minute === now)) return minute;
    h.dropSight(minute);
    return now;
  };
  /** The sextant and the Pole Star: how high it stands in the sky, seen from the ground under the hand. */
  function height(e: PointerEvent, it: Sky, p: LngLat, spoken: Mark[], done: boolean) {
    const at = local(e);
    const el = it.what === 'star' ? star : it.el;
    put(el, at.x, at.y);
    if (it.what === 'sight' && it.minute === null && !h.timeSet()) return say(e, 'What time?', 'pull the sun to the time first', false);
    const minute = it.what === 'sight' ? (it.minute = timeOf(it.minute)) : 0;
    const ground = map.project(p);
    const off = Math.hypot(ground.x - at.x, ground.y - at.y) > 14;
    const raw = 90 - distanceKm(it.what === 'star' ? [0, 90] : sunAt(minute), p) / KM_PER_DEG;
    if (off || (it.what === 'star' && raw < 0)) {
      if (it.what === 'star') h.dropStar();
      else h.dropSight(minute);
      catchOn('');
      return say(e, '–', off ? 'pull it over the Earth' : 'it cannot be seen from here', false);
    }
    const reach = Math.max(0.4, (12 * (40075 / (512 * 2 ** map.getZoom()))) / KM_PER_DEG);
    const said = spoken.find((m) => (it.what === 'star' ? m.k === 'p' : m.k === 'x' && m.minute === minute) && 'alt' in m && Math.abs(m.alt - raw) < reach);
    const alt = said && 'alt' in said ? said.alt : Math.round(raw * 10) / 10;
    catchOn(said ? `${it.what}${alt}` : '');
    if (it.what === 'star') h.setStar(alt, done);
    else h.sight({ minute, alt }, done);
    say(e, `${alt.toFixed(1)}°`, it.what === 'star' ? 'the Pole Star, seen from here' : `the sun, seen from here at ${hhmm(minute)}`, !!said);
  }

  function take(e: PointerEvent, what: Held) {
    held = what;
    holder = e.pointerId;
    // An arrow key's last word must not land on top of this.
    clearTimeout(settling);
    start = { x: e.clientX, y: e.clientY };
    caught = '';
    map.dragPan.disable();
    document.body.classList.add('holding');
    e.preventDefault();
    e.stopPropagation();
  }
  /** The night line itself can be grabbed anywhere, not only by its handle. */
  const onEdge = (e: PointerEvent) => {
    if (!h.on() || !h.has('edge')) return null;
    const at = local(e);
    const p = h.view.nightEdge().find((p) => {
      const s = map.project(p);
      return Math.hypot(s.x - at.x, s.y - at.y) < 9 && !!seen(p);
    });
    return p ? sideOf(p) : null;
  };

  const nearest = (e: PointerEvent) => {
    const at = local(e);
    const far = (p: Place) => {
      const s = seen(p.at);
      return s ? Math.hypot(s.x - at.x, s.y - at.y) : Infinity;
    };
    return h.places().reduce<Place | undefined>((a, b) => (a && far(a) <= far(b) ? a : b), undefined);
  };

  box.addEventListener(
    'pointerdown',
    (e) => {
      if (!h.on() || e.button || e.ctrlKey || held) return;
      const el = e.target as HTMLElement;
      if (el.closest('.pin-send')) return;
      // The sun's handles ride about, and can come to rest on a station: a press right on the station is for the station.
      const beneath = el.closest('.grip') && nearest(e);
      const s = beneath && seen(beneath.at);
      if (beneath && s && Math.hypot(s.x - local(e).x, s.y - local(e).y) < 10) return take(e, { what: 'bearing', from: beneath, moved: false });
      const spot = el.closest<HTMLElement>('[data-place]');
      // Faded, round the far side: there is no pulling a line out of that.
      const own = spot && h.places().find((p) => p.id === spot.dataset.place);
      if (own && !seen(own.at)) return;
      const ring = !!el.closest('.grip-ring');
      // Stations can lie nearly on top of each other: take the one the finger is closest to.
      const from = spot && (ring ? h.places().find((p) => p.id === spot.dataset.place) : nearest(e));
      if (from) return take(e, { what: ring ? 'ring' : 'bearing', from, moved: false });
      if (el.closest('.grip-star')) return take(e, { what: 'star', moved: false });
      const sextant = el.closest<HTMLElement>('.grip-sight');
      if (sextant) return take(e, { what: 'sight', minute: sextant.dataset.minute ? Number(sextant.dataset.minute) : null, el: sextant, moved: false });
      if (el.closest('.grip-noon')) return take(e, { what: 'noon', moved: false });
      const edge = el.closest('.grip-dusk') ? 'dusk' : el.closest('.grip-dawn') ? 'dawn' : el.closest('.pin') ? null : onEdge(e);
      if (edge) return take(e, { what: edge, moved: false });
    },
    true,
  );
  // The globe must not turn under a hand that is holding something.
  for (const type of ['mousedown', 'touchstart'] as const)
    box.addEventListener(type, (e) => held && e.stopPropagation(), { capture: true, passive: true });
  addEventListener('pointermove', (e) => {
    if (!held) {
      if (h.on() && e.target === map.getCanvas()) map.getCanvas().style.cursor = onEdge(e) ? 'grab' : '';
      return;
    }
    if (e.pointerId !== holder) return;
    // Time ran out, or the chapter was left, with this still in hand.
    if (!h.on()) return release(new FocusEvent('blur'));
    if (!held.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 7) return;
    held.moved = true;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => follow(e, false));
  });
  const release = (e: PointerEvent | FocusEvent) => {
    if (!held || (e instanceof PointerEvent && e.pointerId !== holder)) return;
    cancelAnimationFrame(frame);
    const was = held;
    const up = e instanceof PointerEvent && e.type === 'pointerup' && h.on() ? e : null;
    if (was.moved && up) follow(up, true);
    // Taken away (a call came in, the window lost focus): the line stays where it had got to.
    else if (was.moved && h.on()) h.stay();
    held = null;
    read.hidden = true;
    // What was just let go of is what the arrow keys nudge.
    if (was.moved && h.on()) gripOf(was)?.focus({ preventScroll: true });
    map.dragPan.enable();
    document.body.classList.remove('holding');
    // The click that ends a drag is not a mark on the chart.
    quietUntil = performance.now() + 80;
    // Pressed and let go. On a station: a question for it. A mark only if that is plainly what was meant: on
    // a crossing, or with nothing left to draw. Otherwise the mark would cover the station, and be in the way.
    if (up && (was.what === 'bearing' ? !was.out : !was.moved)) {
      const at = local(up);
      const crossing = h.view.crossPoints().some((p) => {
        const s = seen(p);
        return !!s && Math.hypot(s.x - at.x, s.y - at.y) < 14;
      });
      const el = was.what === 'bearing' || was.what === 'ring' ? null : gripOf(was);
      if (was.what === 'bearing' || was.what === 'ring') !(was.what === 'bearing' && h.tap(was.from)) && (crossing || h.ready()) && h.view.markAt(under(up));
      else if (el && !el.classList.contains('docked')) h.view.markAt(under(up));
    }
    place();
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  addEventListener('blur', release);
  box.addEventListener('click', (e) => performance.now() < quietUntil && e.stopPropagation(), true);

  // ---- the same, by keyboard: Tab to anything that can be pulled, and the arrow keys move it
  const gripOf = (it: Held): HTMLElement | null => {
    if (it.what === 'sight') return it.minute === null ? (sextants.find((el) => el.dataset.minute === String(wrapMin(h.minute()))) ?? it.el) : it.el;
    if (it.what === 'star') return star;
    if (it.what === 'noon') return noon;
    if (it.what !== 'bearing' && it.what !== 'ring') return edges[it.what];
    return box.querySelector<HTMLElement>(`[data-place="${it.from.id}"]${it.what === 'ring' ? ' .grip-ring' : ''}`);
  };
  let settling = 0;
  let nth = -1;
  /** Move what has the focus by some steps. Drawn at once; the chart is told when the keys go quiet. */
  function nudge(el: HTMLElement, by: number) {
    let set: (done: boolean) => void;
    let big: string;
    const spot = el.closest<HTMLElement>('[data-place]');
    const from = h.places().find((p) => p.id === spot?.dataset.place);
    if (from && el.closest('.grip-ring')) {
      const km = Math.max(10, Math.min(20000, (h.drawn(from, 'ring') ?? 500) + by * 10));
      set = (done) => h.ring(from, km, done);
      big = fmtKm(km);
    } else if (from) {
      const was = h.drawn(from, 'bearing');
      const deg = was === null ? 0 : (((was + by) % 360) + 360) % 360;
      const vague = h.heard().find((m) => m.k === 'b' && m.from === from.id && m.spread);
      set = (done) => h.line(from, deg, vague?.k === 'b' ? (vague.spread ?? 0) : 0, done);
      big = `${String(deg).padStart(3, '0')}°`;
    } else if (el === star) {
      const alt = Math.max(0, Math.min(90, Math.round(((h.star() ?? 10) + by / 10) * 10) / 10));
      set = (done) => h.setStar(alt, done);
      big = `${alt.toFixed(1)}°`;
    } else if (el.classList.contains('grip-sight')) {
      if (!h.timeSet()) return;
      const had = h.sights().find((s) => s.minute === Number(el.dataset.minute || -1))?.alt;
      const minute = timeOf(el.dataset.minute ? Number(el.dataset.minute) : null);
      const alt = Math.max(-90, Math.min(90, Math.round(((had ?? 30) + by / 10) * 10) / 10));
      set = (done) => h.sight({ minute, alt }, done);
      big = `${alt.toFixed(1)}°`;
    } else {
      const minute = wrapMin(h.minute() + by);
      timedBy = el === noon ? 'sun' : 'edge';
      set = (done) => h.sun(minute, done);
      big = hhmm(minute);
    }
    set(false);
    place();
    const r = el.getBoundingClientRect();
    say(new PointerEvent('pointermove', { clientX: r.right, clientY: r.top }), big, 'arrow keys, Shift for bigger steps', false);
    clearTimeout(settling);
    const here = h.places();
    settling = window.setTimeout(() => {
      read.hidden = !held;
      if (h.on() && h.places() === here) set(true);
    }, 900);
  }
  read.setAttribute('aria-live', 'polite');
  box.addEventListener(
    'keydown',
    (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('.grip, .grip-ring, [data-place]');
      if (!h.on() || !el || held || e.metaKey || e.ctrlKey || e.altKey) return;
      const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      const from = h.places().find((p) => p.id === el.closest<HTMLElement>('[data-place]')?.dataset.place);
      if (way) nudge(el, way * (e.shiftKey ? 10 : 1));
      // Never the key that sends: that one is for the mark itself, or for when nothing has the focus.
      else if (e.key === 'Enter') from && el.matches('[data-place]') && !e.repeat && h.tap(from);
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        clearTimeout(settling);
        read.hidden = true;
        if (from) h.drop(from, el.matches('.grip-ring') ? 'ring' : 'bearing');
        else if (el === star) h.dropStar();
        else if (el.dataset.minute) h.dropSight(Number(el.dataset.minute));
        place();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  // X puts the mark on a crossing, and again on the next one. Enter then sends it (see main.ts).
  addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'x' || !h.on() || held || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).matches?.('input, select, textarea')) return;
    const all = h.view.crossPoints().filter((p) => seen(p));
    if (!all.length) return;
    h.view.markAt(all[(nth = (nth + 1) % all.length)]);
    // So that Enter sends it.
    btn.focus({ preventScroll: true });
  });

  // ---- hold to send
  const btn = Object.assign(document.createElement('button'), { className: 'pin-send', type: 'button' });
  btn.innerHTML = '<i></i><span>hold to send<b></b></span>';
  // The desk reads out the position above its button. With no desk, the mark says what it is about to send.
  h.view.pinMoved = (p) => (btn.querySelector('b')!.textContent = fmtPos(p));
  h.view.pinElement().append(btn);
  let holding = 0;
  const stop = () => {
    clearTimeout(holding);
    btn.classList.remove('on');
  };
  /** The press on the mark now: held still it sends, moved it takes the mark along, and a tap puts it there. */
  let press: { id: number; x: number; y: number; moved: boolean } | null = null;
  btn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.button || e.ctrlKey || press || !h.on()) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    btn.classList.add('on');
    holding = window.setTimeout(() => {
      stop();
      press = null;
      h.send();
    }, 900);
  });
  addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (!h.on()) return void (stop(), (press = null));
    // A thumb held down is never quite still.
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < (e.pointerType === 'mouse' ? 8 : 24)) return;
    press.moved = true;
    stop();
    h.view.setPin(under(e));
  });
  for (const t of ['pointerup', 'pointercancel'] as const)
    addEventListener(t, (e) => {
      if (!press || e.pointerId !== press.id) return;
      const { moved } = press;
      press = null;
      stop();
      // Taken away by the phone rather than let go: the mark stays where it had got to.
      if (h.on() && (t === 'pointerup' || moved)) h.view.markAt(t === 'pointerup' ? under(e) : h.view.pinAt());
    });
  // On a phone this is what holding down is, half a second in: no menu, and the hold goes on. (The right
  // button of a mouse never starts one.)
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  // Nor may holding still on a station, before pulling, open a menu over it.
  box.addEventListener('contextmenu', (e) => h.on() && (e as PointerEvent).pointerType !== 'mouse' && e.preventDefault());
  for (const t of ['mousedown', 'touchstart', 'click'] as const) btn.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
  btn.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) h.send();
  });

  return { place };
}
