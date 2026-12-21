import {
  bearing,
  destination,
  distanceKm,
  hhmm,
  sunAltitude,
  sunEventMinute,
  type LngLat,
} from './geo';

export type Tool = 'bearing' | 'ring' | 'sun' | 'sextant' | 'star';
export type Grade = 'fix' | 'near' | 'lost';
/** What is heard behind a caller while they speak. */
export type Scene = 'cockpit' | 'cockpit-alarm' | 'storm' | 'glide' | 'sea' | 'ice' | 'balloon';
/** What the person you are looking for is in, or what the thing is. Drawn at the true position once you transmit. */
export type Craft = 'plane' | 'boat' | 'camp' | 'balloon' | 'buoy' | 'mast' | 'home';

export interface Place {
  id: string;
  name: string;
  kind: 'station' | 'place';
  at: LngLat;
}

/**
 * A number in a spoken line that belongs on the desk. Apprentices see these lit up and can tap them
 * into the right instrument; the checker (tools/check/clues.ts) uses them to prove a chapter can be solved.
 */
export type Mark = { /** The words in the line to light up. */ show: string; /** Not true: the caller is lying. */ lie?: boolean } & (
  | { k: 'b'; from: string; deg: number; spread?: number; /** Not rounded: the line is exactly this. */ exact?: boolean } // a bearing or heading line from a place
  | { k: 'r'; from: string; km: number } // a distance ring round a place
  | { k: 't'; minute: number } // sunrise or sunset: they are on the day / night line at this time
  | { k: 'x'; minute: number; alt: number } // the sun's height at a time
  | { k: 'z'; minute: number } // the sun straight overhead at this time
  | { k: 'n'; minute: number } // local noon: the sun due north or south at this time
  | { k: 'p'; alt: number } // the Pole Star's height
);

export interface Line {
  who: 'voice' | 'you' | 'station' | 'narrator' | 'ghost';
  label?: string;
  text: string;
  /** Something another case will need: it goes into the notebook by itself when it is heard. */
  keep?: boolean;
  marks?: Mark[];
  /** Which recorded voice says a line joined from pieces (see voiceparts.ts). */
  as?: string;
}

export interface Chapter {
  n: number;
  title: string;
  /** UTC midnight of the day this chapter's sun clock runs on. */
  day: Date;
  dateLabel: string;
  script: Line[];
  /** One-line how-to for whatever is new in this chapter. */
  lesson?: string;
  tools: Tool[];
  places: Place[];
  truth: LngLat;
  /** What can be heard behind the caller when they speak: an engine, an alarm, the wind. */
  scene?: Scene;
  /** High winds the chapter talks about, drawn as an arrowed line. */
  winds?: { from: LngLat; to: LngLat; name: string }[];
  /** How long there is to answer once the call has been heard, in seconds, at the standard level. */
  seconds?: number;
  /** Who goes out to your mark once you transmit, and from where. */
  rescue?: { from: LngLat; craft: Craft };
  /** Where they fly or sail on to afterwards, if they are still under way. */
  onward?: LngLat;
  /** Several craft that all set out for your mark once you transmit, each only as far as it can go. */
  converge?: { from: LngLat; craft: Craft; km: number }[];
  /** When the clues leave two places, the words that say which. */
  pick?: string;
  /** What is running out for them while you work: the clock is shown as this. "Fuel", "Daylight". */
  stake?: string;
  /**
   * What the caller says while you work, so the line never goes dead: after your first and second
   * plots, if you go quiet for a while, if you mark land when they are over water, and when time is short.
   */
  onTheLine?: { plotted?: string[]; idle?: string; land?: string; hurry?: string };
  /**
   * How far they could have got from where they were last known: a ring that starts at `km[0]` and
   * widens to `km[1]` as the clock runs out. Always well outside the answer, so it is drama, not a
   * clue. Leave it off wherever a ring from that place is itself one of the clues.
   */
  reach?: { from: LngLat; km: [number, number]; label: string };
  /** What the caller says the moment your position reaches them, before the narrator says what came of it. */
  heard?: Partial<Record<Grade, string>>;
  /** What happened, in a few words: the headline of the result. The distance is the small print. */
  headline?: Record<Grade, string>;
  /** A nudge, then the working. Each one used costs 30 km. */
  hints?: string[];
  /** Storms the chapter talks about, drawn on the map. */
  weather?: { at: LngLat; km: number; name: string }[];
  /** If this chapter is looking for something other than the case's usual craft. */
  craft?: Craft;
  /** Places they are known to have passed through since the last chapter, in order. Drawn as their path. */
  via?: Place[];
  /** Name under which this fix is logged in the notebook. */
  fixName: string;
  view: { center: LngLat; zoom: number };
  /** Error thresholds in km for a "fix" and a "near miss". */
  grade: [number, number];
  outcome: Record<Grade, string>;
  /** Opening line that depends on how the previous chapter in this case went. */
  recap?: Record<Grade, string>;
  /** This chapter is about the player's own desk, so they must have said what their window looks out on. */
  needsHome?: boolean;
  /** A chapter in another case that must be solved first, because this one uses what it taught you. */
  requires?: { story: string; chapter: number; hint: string };
  /**
   * Clues that are not given: the player has to ask for them, and can only ask for
   * `budget` of them before `seconds` run out. Used by The Watch.
   */
  asks?: { budget: number; seconds: number; options: Ask[]; /** What the caller says after the first answer. */ reply?: Line };
}

/** One question the player can put on the air, and what comes back. */
export interface Ask {
  /** The button. */
  q: string;
  /** What the player says. */
  you: string;
  answer: Line;
  /** One of the clues that together fix the position. The others help, or do not. */
  key?: boolean;
}

export interface Story {
  id: string;
  title: string;
  tagline: string;
  dates: string;
  /** Case ids that must be finished before this one appears as open. */
  unlockAfter: string[];
  chapters: Chapter[];
  craft?: Craft;
  /** Who is calling, and from what: shown under the chapter's name. */
  who?: { name: string; from: string };
  /** Heard behind the caller in every chapter, unless the chapter says otherwise. */
  scene?: Scene;
  /** Draw the Arctic sea ice. */
  ice?: boolean;
  /** Draw the way they have come: the start, each stop and each earlier position. */
  track?: { from?: Place };
  ending: (grades: Grade[]) => { title: string; text: string[] };
}


export const utc = (mo: number, d: number) => new Date(Date.UTC(2026, mo - 1, d));
export const at = (day: Date, minute: number) => new Date(day.getTime() + minute * 60000);
export const st = (id: string, name: string, lng: number, lat: number): Place => ({ id, name, kind: 'station', at: [lng, lat] });
export const pl = (id: string, name: string, p: LngLat): Place => ({ id, name, kind: 'place', at: p });
/** Bearing a station would report, optionally with receiver error, as a 3-digit string. */
export const brg = (from: LngLat, to: LngLat, err = 0) =>
  String(Math.round((bearing(from, to) + err + 360) % 360) % 360).padStart(3, '0');
/** Sun altitude a sextant would read, to a tenth of a degree. */
export const shot = (when: Date, p: LngLat) => sunAltitude(when, p).toFixed(1);

/** Sunrise/sunset minute for a clue; fails loudly if the sun never crosses the horizon that day. */
export function sunClue(day: Date, p: LngLat, kind: 'rise' | 'set'): number {
  const m = sunEventMinute(day, p, kind);
  if (m < 0 || m >= 1440) throw new Error(`No sun${kind} at ${p} on ${day.toISOString()}`);
  return m;
}

// Stations that recur across cases. Same people, same antennas.
export const LIS = st('lis', 'Lisbon', -9.14, 38.72);
export const STJ = st('stj', "St. John's", -52.71, 47.56);
export const COK = st('cok', 'Kochi', 76.27, 9.93);
export const BOM = st('bom', 'Mumbai', 72.88, 19.08);
export const REY = st('rey', 'Reykjavík', -21.94, 64.15);
export const PBL = st('pbl', 'Andaman Radio', 92.73, 11.67);
export const SIN = st('sin', 'Singapore', 103.82, 1.35);
export const PER = st('per', 'Perth', 115.86, -31.95);
export const LYR = st('lyr', 'Longyearbyen', 15.63, 78.22);
export const DIK = st('dik', 'Dikson', 80.55, 73.51);


import { LEVELS, type Level } from './cases';
import { dailyOpening, strangerAt, watchOpening, type Caller } from './callers';
export { buildUniverse, HOMES, WHYS, LEVELS, type Persona, type Level, type Variant } from './cases';

/** `leniency` scales the error thresholds: above 1 is more forgiving. */
export function gradeFix(ch: Chapter, guess: LngLat, leniency = 1, extraKm = 0): { km: number; grade: Grade } {
  const km = distanceKm(guess, ch.truth) + extraKm;
  return { km, grade: km <= ch.grade[0] * leniency ? 'fix' : km <= ch.grade[1] * leniency ? 'near' : 'lost' };
}

// =================================================================== player-made cases

/** Stations a composer can call on. Includes everyone from the built-in cases. */
export const STATIONS: Place[] = [
  REY, LIS, LYR, DIK, PBL, SIN, PER,
  COK,
  st('cmb', 'Colombo', 79.86, 6.93), // not used by the built-in cases any more; kept so older share links still open
  BOM,
  STJ,
  st('dkr', 'Dakar', -17.47, 14.72),
  st('cpt', 'Cape Town', 18.42, -33.92),
  st('nbo', 'Nairobi', 36.82, -1.29),
  st('ppt', 'Tahiti', -149.57, -17.54),
  st('hnl', 'Honolulu', -157.86, 21.31),
  st('anc', 'Anchorage', -149.9, 61.22),
  st('hal', 'Halifax', -63.57, 44.65),
  st('mia', 'Miami', -80.19, 25.76),
  st('lim', 'Lima', -77.04, -12.05),
  st('ush', 'Ushuaia', -68.3, -54.8),
  st('rec', 'Recife', -34.88, -8.05),
  st('tyo', 'Tokyo', 139.65, 35.68),
  st('akl', 'Auckland', 174.76, -36.85),
  st('hob', 'Hobart', 147.33, -42.88),
];

export type Clue =
  | { k: 'b'; s: string; e?: number } // bearing from a station, with optional receiver error in degrees
  | { k: 'r'; s: string } // distance from a station
  | { k: 's'; w: 'rise' | 'set' } // sunrise / sunset time
  | { k: 'x'; m: number } // sextant shot at minute m
  | { k: 'd' }; // course and distance run since the previous chapter's position

/** One chapter of a player-made case. Short keys because the whole case travels in a URL. */
export interface SignalChapter {
  t: string; // chapter title
  i: string; // their message
  w: string; // what they say when found
  p: LngLat; // where they really are
  d: string; // UTC date, YYYY-MM-DD
  c: Clue[];
  g?: number; // km counted as a good fix (default 150)
}

export interface Signal {
  t: string; // case title
  f: string; // callsign of whoever is lost
  by: string; // callsign of the author
  v?: 'a' | 'b'; // the caller's recorded voice: a is a woman, b is a man
  ch: SignalChapter[];
}

export const MAX_SIGNAL_CHAPTERS = 5;
const station = (id: string) => STATIONS.find((s) => s.id === id);
const dayOf = (c: SignalChapter) => new Date(`${c.d}T00:00:00Z`);

/** The radio lines one chapter's clues turn into. Used by the composer preview and by the case itself. */
export function clueLines(sig: Signal, idx: number): Line[] {
  const ch = sig.ch[idx];
  const prev = sig.ch[idx - 1];
  const day = dayOf(ch);
  const who = (sig.f || 'Unknown').toUpperCase();
  const voice = (text: string, ...marks: Mark[]): Line => ({ who: 'voice', label: who, text, ...(sig.v ? { as: `caller-${sig.v}` } : {}), ...(marks.length ? { marks } : {}) });
  return ch.c.map((c): Line => {
    if (c.k === 'b' || c.k === 'r') {
      const s = station(c.s)!;
      const km = Math.round(distanceKm(s.at, ch.p));
      if (c.k === 'r') return voice(`By my estimate I am ${km} kilometres from ${s.name}.`, { k: 'r', from: s.id, km, show: `${km} kilometres` });
      const said = brg(s.at, ch.p, c.e);
      return {
        who: 'station',
        label: s.name.toUpperCase(),
        text: c.e
          ? `Something in the static. Bearing ${said}, give or take three degrees.`
          : `We hear them. Bearing ${said} from us.`,
        marks: [{ k: 'b', from: s.id, deg: Number(said), show: said, ...(c.e ? { spread: 3 } : {}) }],
      };
    }
    if (c.k === 's') {
      const m = sunEventMinute(day, ch.p, c.w);
      if (m < 0 || m >= 1440) return voice(`There is no sun${c.w} here today.`);
      return voice(`Sun${c.w} here was at ${hhmm(m)} GMT.`, { k: 't', minute: m, show: hhmm(m) });
    }
    if (c.k === 'x') {
      const alt = sunAltitude(at(day, c.m), ch.p);
      return voice(
        `At ${hhmm(c.m)} GMT the sun stood ${Math.abs(alt).toFixed(1)} degrees ${alt >= 0 ? 'above' : 'below'} the horizon.`,
        { k: 'x', minute: c.m, alt: +alt.toFixed(1), show: `${Math.abs(alt).toFixed(1)} degrees` },
      );
    }
    const run = prev ? Math.round(distanceKm(prev.p, ch.p)) : 0;
    const way = prev ? brg(prev.p, ch.p) : '';
    return prev
      ? voice(`Since my last position I have run ${run} kilometres on a heading of ${way}.`, { k: 'r', from: 'prev', km: run, show: `${run} kilometres` }, { k: 'b', from: 'prev', deg: Number(way), show: way })
      : voice('I have no last position to reckon from.');
  });
}

/** Is this chapter pinned down? Two lines that cross, or a course and distance from a known point. */
export const chapterSolvable = (ch: SignalChapter, idx: number) =>
  // The same clue twice is still one line on the map.
  Number.isFinite(ch.p[0]) && (new Set(ch.c.map((c) => JSON.stringify({ ...c, e: 0 }))).size >= 2 || (idx > 0 && ch.c.some((c) => c.k === 'd')));

export function signalStory(id: string, sig: Signal): Story {
  const who = (sig.f || 'Unknown').toUpperCase();
  const chapters = sig.ch.map((ch, idx): Chapter => {
    const prev = sig.ch[idx - 1];
    const places: Place[] = [...new Set(ch.c.flatMap((c) => (c.k === 'b' || c.k === 'r' ? [c.s] : [])))].map((s) => station(s)!);
    if (prev) places.push(pl('prev', 'Their last position', prev.p));
    // Frame what the player already knows, not the answer.
    const anchor = places[0]?.at;
    const center: LngLat = anchor ? [anchor[0], Math.max(-60, Math.min(60, anchor[1]))] : [ch.p[0] + 35, 15];
    const found = ch.w || 'Found. Thank you, whoever you are.';
    const fix = ch.g ?? 150;
    return {
      n: idx + 1,
      title: ch.t || (sig.ch.length > 1 ? `Part ${idx + 1}` : sig.t),
      day: dayOf(ch),
      dateLabel: dayOf(ch).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }),
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      places,
      truth: ch.p,
      fixName: `${sig.f || sig.t}${sig.ch.length > 1 ? `, part ${idx + 1}` : ''}`,
      view: { center, zoom: prev ? 2.4 : 1.9 },
      grade: [fix, fix * 3.2],
      script: [
        {
          who: 'narrator',
          text: idx
            ? 'They are still out there, and they have moved.'
            : `A signal passed along by ${sig.by || 'another operator'}. They say it is real. They would.`,
        },
        ...(ch.i ? [{ who: 'voice' as const, label: who, text: ch.i }] : []),
        ...clueLines(sig, idx),
      ],
      outcome: {
        fix: `"${found}"`,
        near: 'Not exact, but close enough that a search would find them.',
        lost: 'Wrong water. Whoever sent this is going to enjoy telling you so.',
      },
    };
  });
  const n = chapters.length;
  return {
    id,
    title: sig.t,
    tagline: `From ${sig.by || 'another operator'}. ${n === 1 ? `${sig.ch[0].c.length} clues` : `${n} chapters`}.`,
    dates: n === 1 ? chapters[0].dateLabel : `${chapters[0].dateLabel} – ${chapters[n - 1].dateLabel}`,
    unlockAfter: [],
    chapters,
    ending: (g) => {
      const fixes = g.filter((x) => x === 'fix').length;
      return {
        title: fixes === n ? 'Signal answered' : 'Signal logged',
        text: [
          fixes === n
            ? `Found every time. ${sig.by || 'Whoever sent this'} will have to try harder.`
            : `${fixes} good ${fixes === 1 ? 'fix' : 'fixes'} out of ${n}. The true positions are in your notebook. Send your result back and let them gloat.`,
        ],
      };
    },
  };
}

// ---- links. Everything decoded here came from a stranger, so it is checked and clamped.

function pack(v: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(v));
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unpack(code: string): any {
  const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
}
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export const encodeSignal = (sig: Signal) => pack(sig);

function readChapter(j: any, idx: number): SignalChapter | null {
  const [lng, lat] = Array.isArray(j?.p) ? j.p.map(Number) : [NaN, NaN];
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (typeof j.d !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(j.d)) return null;
  // A real day: some browsers quietly turn 31 February into 3 March, others refuse it.
  const when = new Date(`${j.d}T00:00:00Z`);
  if (Number.isNaN(when.getTime()) || when.toISOString().slice(0, 10) !== j.d) return null;
  const clues: Clue[] = [];
  for (const c of Array.isArray(j.c) ? j.c.slice(0, 8) : []) {
    if (c?.k === 'b' && station(c.s)) {
      const e = Number(c.e);
      clues.push(Number.isFinite(e) && e !== 0 && Math.abs(e) <= 3 ? { k: 'b', s: c.s, e } : { k: 'b', s: c.s });
    } else if (c?.k === 'r' && station(c.s)) clues.push({ k: 'r', s: c.s });
    else if (c?.k === 's' && (c.w === 'rise' || c.w === 'set')) clues.push({ k: 's', w: c.w });
    else if (c?.k === 'x' && Number.isInteger(c.m) && c.m >= 0 && c.m < 1440) clues.push({ k: 'x', m: c.m });
    else if (c?.k === 'd' && idx > 0) clues.push({ k: 'd' });
  }
  const g = Number(j.g);
  const chapter: SignalChapter = {
    t: str(j.t, 60),
    i: str(j.i, 400),
    w: str(j.w, 200),
    p: [lng, lat],
    d: j.d,
    c: clues,
    ...(Number.isFinite(g) ? { g: Math.max(50, Math.min(600, g)) } : {}),
  };
  // The composer will not share a chapter that cannot be solved; a hand-made link should not get one in either.
  return chapterSolvable(chapter, idx) ? chapter : null;
}

export function decodeSignal(code: string): Signal | null {
  try {
    const j = unpack(code);
    // Links made before cases could have chapters carry one chapter at the top level.
    const raw: unknown[] = Array.isArray(j.ch) ? j.ch.slice(0, MAX_SIGNAL_CHAPTERS) : [j];
    const ch: SignalChapter[] = [];
    for (const r of raw) {
      const c = readChapter(r, ch.length);
      if (!c) return null;
      ch.push(c);
    }
    if (!ch.length) return null;
    const v = j.v === 'a' || j.v === 'b' ? { v: j.v as 'a' | 'b' } : {};
    return { t: str(j.t, 60) || 'Untitled signal', f: str(j.f, 24), by: str(j.by, 24), ...v, ch };
  } catch {
    return null;
  }
}

/** How someone did on a case you sent them. Self-reported: there is no server to check it. */
export interface Reply {
  id: string; // case id the reply is about
  by: string; // who played it
  r: { km: number; grade: Grade }[];
}
export const encodeReply = (r: Reply) => pack(r);
export function decodeReply(code: string): Reply | null {
  try {
    const j = unpack(code);
    if (typeof j.id !== 'string' || !/^sig-[a-z0-9]{1,12}$/.test(j.id) || !Array.isArray(j.r)) return null;
    const r = j.r.slice(0, MAX_SIGNAL_CHAPTERS).map((x: any) => ({
      km: Math.max(0, Math.min(21000, Number(x?.km) || 0)),
      grade: (['fix', 'near', 'lost'].includes(x?.grade) ? x.grade : 'lost') as Grade,
    }));
    return r.length ? { id: j.id, by: str(j.by, 24) || 'Someone', r } : null;
  } catch {
    return null;
  }
}


// =================================================================== the watch (endless)

/** Small seedable PRNG so a given night is the same signal for every player. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * What the player says when asking for a clue in The Watch. They carry no caller name or time,
 * so there are few enough of them to record in the player's own voice.
 */
export const ASK = {
  bearing: (name: string) => `${name}, night shift. Do you have a bearing on that signal?`,
  far: (name: string) => `How far do you make it to ${name}?`,
  sun: (w: 'rise' | 'set') => `What time did the sun ${w === 'rise' ? 'come up' : 'go down'}?`,
  sight: 'Read me that sun sight.',
};
/** Every question the player can put in The Watch. */
export const allAsks = () => [...STATIONS.flatMap((s) => [ASK.bearing(s.name), ASK.far(s.name)]), ASK.sun('rise'), ASK.sun('set'), ASK.sight];

/** What a ship in trouble says in Open water. The Watch and the daily signal have callers of their own (callers.ts). */
export const WATCH_TROUBLE = [
  'Lost the mast and the antenna with it. This handheld radio is all I have.',
  'The chart screen is a black rectangle. Paper charts went overboard an hour ago.',
  'Fuel for forty minutes and no idea which way the coast is.',
  'Lightning took every instrument on the panel. The compass is spinning.',
  'We hit something in the night. Taking water slowly. I need a position for the coastguard.',
  'I am not in trouble yet. I would like to keep it that way. Where am I?',
  'Engine quit. Drifting. The crew think I know where we are. I do not.',
  'Solo, three weeks out, and the last of the electronics died at dawn.',
];
/**
 * Boxes of open ocean [west, east, south, north]. People on the watch are lost at
 * sea, so positions are drawn from these rather than from the whole globe.
 */
const OPEN_WATER: [number, number, number, number][] = [
  [-50, -22, 22, 48], // North Atlantic
  [-28, 5, -45, -8], // South Atlantic
  [58, 92, -38, -5], // Indian Ocean
  [58, 68, 8, 18], // Arabian Sea
  [20, 110, -55, -42], // Southern Ocean, Indian sector
  [150, 179, 10, 45], // North-west Pacific
  [-178, -130, 10, 48], // North-east Pacific
  [-170, -85, -50, -8], // South Pacific
  [155, 165, -42, -30], // Tasman Sea
];
/**
 * How far (km) a point is from where a clue, plotted as the player hears it, says the
 * caller is. A rough bearing is a wedge three degrees either side of what was said.
 */
function clueMiss(c: Clue, truth: LngLat, day: Date, wedge = true): (q: LngLat) => number {
  const R = 6371;
  if (c.k === 'b') {
    const from = station(c.s)!.at;
    const said = Math.round(bearing(from, truth) + (c.e ?? 0));
    return (q) => {
      const off = Math.abs(((bearing(from, q) - said + 540) % 360) - 180);
      if (off > 90) return 1e6;
      const across = (deg: number) => Math.abs(Math.asin(Math.sin(distanceKm(from, q) / R) * Math.sin((deg * Math.PI) / 180))) * R;
      return c.e && wedge ? (off <= 3 ? 0 : across(off - 3)) : across(off);
    };
  }
  if (c.k === 'r') {
    const from = station(c.s)!.at;
    const said = Math.round(distanceKm(from, truth));
    return (q) => Math.abs(distanceKm(from, q) - said);
  }
  if (c.k === 's') {
    const when = at(day, sunEventMinute(day, truth, c.w));
    return (q) => Math.abs(sunAltitude(when, q)) * 111.2;
  }
  if (c.k === 'x') {
    const when = at(day, c.m);
    const said = +sunAltitude(when, truth).toFixed(1);
    return (q) => Math.abs(sunAltitude(when, q) - said) * 111.2;
  }
  return () => 0;
}
/**
 * Would a careful player, plotting exactly these clues, land within `within` km of the
 * truth and nowhere else? Catches second crossings, lines that meet at a shallow angle,
 * and rounding or static that moves the crossing too far.
 */
function pinsDown(clues: Clue[], truth: LngLat, day: Date, within: number): boolean {
  const tests = clues.map((c) => clueMiss(c, truth, day));
  const miss = (q: LngLat) => Math.max(...tests.map((t) => t(q)));
  // Near the truth: everything that fits must be close to it, and something must fit.
  let fits = 0;
  for (let n = -400; n <= 400; n += 10)
    for (let e = -400; e <= 400; e += 10) {
      const q = destination(destination(truth, 0, n), 90, e);
      if (miss(q) > 8) continue;
      fits++;
      if (distanceKm(q, truth) > within) return false;
    }
  if (!fits) return false;
  // Anywhere else on the globe: no second place that fits.
  for (let lat = -84; lat <= 84; lat += 3)
    for (let lng = -180; lng < 180; lng += 3) {
      const c: LngLat = [lng, lat];
      if (distanceKm(c, truth) < 420 || miss(c) > 260) continue;
      for (let n = -260; n <= 260; n += 20)
        for (let e = -260; e <= 260; e += 20) {
          const q = destination(destination(c, 0, n), 90, e);
          if (distanceKm(q, truth) > within + 60 && miss(q) < 12) return false;
        }
    }
  return true;
}
/** Where three rough bearings, taken at their word, come closest to meeting. */
function middleOf(clues: Clue[], truth: LngLat, day: Date): LngLat {
  const tests = clues.map((c) => clueMiss(c, truth, day, false));
  let best = truth;
  let least = Infinity;
  for (let n = -500; n <= 500; n += 10)
    for (let e = -500; e <= 500; e += 10) {
      const q = destination(destination(truth, 0, n), 90, e);
      const sum = tests.reduce((a, t) => a + t(q) ** 2, 0);
      if (sum < least) [least, best] = [sum, q];
    }
  return best;
}

const WATCH_TIERS = ['Two clean bearings', 'A bearing and the sun', 'A distance and the sun', 'Three bearings through static', 'Sextant and a rough bearing'];

/**
 * Which kinds of clue each skill meets on the watch, two nights each, round and round.
 * An apprentice stays with clean lines and the sun; a veteran starts where an operator ends.
 */
const WATCH_ORDER: Record<Level, number[]> = { apprentice: [0, 1, 0, 1, 2], operator: [0, 1, 2, 3, 4], veteran: [2, 3, 4, 3, 4] };
const tierOf = (level: number, skill: Level) => WATCH_ORDER[skill][Math.floor((level - 1) / 2) % 5];
export const watchTier = (level: number, skill: Level = 'operator') => WATCH_TIERS[tierOf(level, skill)];

/**
 * Night `level` of the watch. Clue types cycle through five tiers, two nights each;
 * every full cycle the acceptable error shrinks. `attempt` reshuffles a failed night.
 */
export function watchStory(level: number, attempt: number, skill: Level = 'operator'): Story {
  return stranger({
    id: 'watch',
    title: 'The Watch',
    chapter: `Night ${level}`,
    seed: level * 7919 + attempt * 104729 + 17 + LEVELS.indexOf(skill) * 15485863,
    tier: tierOf(level, skill),
    cycle: Math.floor((level - 1) / (WATCH_TIERS.length * 2)),
    skill,
    opening: (n) => watchOpening(level, n),
    // Another signal for the same night is another person.
    caller: strangerAt(level + attempt * 7),
  });
}

/** The first day there was a daily signal: number 1. */
const DAY_ONE = Date.UTC(2026, 11, 22);
/** Sunday to Saturday. The week starts with two clean bearings on Monday and ends with a sextant. */
const DAILY_TIERS = [4, 0, 0, 1, 1, 2, 3];
const midnightOf = (day: string) => new Date(`${day}T00:00:00Z`);
export const dailyNumber = (day: string) => Math.round((midnightOf(day).getTime() - DAY_ONE) / 864e5) + 1;
export const dailyTier = (day: string) => WATCH_TIERS[DAILY_TIERS[midnightOf(day).getUTCDay()]];
/**
 * The day's signal: the same stranger, under that day's real sun, for everyone who plays on the
 * date `day` (YYYY-MM-DD, by the player's own calendar). One level for all, so results compare.
 */
export function dailyStory(day: string): Story {
  const n = dailyNumber(day);
  return stranger({
    id: 'daily',
    title: 'Daily signal',
    chapter: `Signal ${n}`,
    seed: n * 86028121 + 4057,
    tier: DAILY_TIERS[midnightOf(day).getUTCDay()],
    cycle: 0,
    skill: 'operator',
    day,
    opening: (q) => dailyOpening(n, q),
    caller: strangerAt(n - 1),
  });
}

interface Stranger {
  id: string;
  title: string;
  chapter: string;
  seed: number;
  tier: number;
  cycle: number;
  skill: Level;
  /** The date they are lost on. Left out, it is drawn like everything else. */
  day?: string;
  opening: (questions: number) => string;
  caller: Caller;
}
/** Somebody lost at sea, with enough clues to find them and battery for only some of the questions. */
function stranger({ id, title, chapter, seed, tier, cycle, skill, day, opening, caller }: Stranger): Story {
  const rng = mulberry32(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rng() * xs.length)];

  for (let tries = 0; tries < 400; tries++) {
    const [w, e, lo, hi] = pick(OPEN_WATER);
    const p: LngLat = [+(w + rng() * (e - w)).toFixed(2), +(lo + rng() * (hi - lo)).toFixed(2)];
    const d = day ? midnightOf(day) : new Date(Date.UTC(2026, Math.floor(rng() * 12), 1 + Math.floor(rng() * 28)));
    const date = d.toISOString().slice(0, 10);
    // Stations that could plausibly hear them, and that see them from usefully different directions.
    const near = STATIONS.map((s) => ({ s, km: distanceKm(s.at, p) }))
      .filter((x) => x.km > 700 && x.km < 6500)
      .sort((a, b) => a.km - b.km);
    const spread = (a: Place, b: Place) => {
      const x = Math.abs(((bearing(p, a.at) - bearing(p, b.at) + 540) % 360) - 180);
      return Math.min(x, 180 - x);
    };
    const sun = (['rise', 'set'] as const).filter((k) => {
      const m = sunEventMinute(d, p, k);
      return m >= 0 && m < 1440;
    });
    const err = () => +((rng() < 0.5 ? -1 : 1) * (1 + rng() * 2)).toFixed(1);
    let clues: Clue[] | null = null;
    const g = Math.max(tier === 3 ? 120 : 70, Math.round((tier === 3 || tier === 4 ? 220 : 150) * 0.85 ** cycle));
    const ok = 0.45 * g;

    // Every night is checked the way a careful player would plot it: the clues must meet in
    // one place, close enough to count as a fix even at the strictest level.
    const fair = (cs: Clue[]) => pinsDown(cs, p, d, ok);
    if (tier === 0 || tier === 3) {
      // Through static, a small bearing error grows with range, so keep those stations closer.
      const pool = tier === 3 ? near.filter((x) => x.km < 4500) : near;
      const a = pool[0]?.s;
      const b = pool.find((x) => a && x.s !== a && spread(a, x.s) > 35)?.s;
      const c = pool.find((x) => a && b && x.s !== a && x.s !== b && spread(a, x.s) > 20 && spread(b, x.s) > 20)?.s;
      if (tier === 0 && a && b) {
        const two: Clue[] = [{ k: 'b', s: a.id }, { k: 'b', s: b.id }];
        if (fair(two)) clues = two;
      }
      // Static that leaves the middle of the three lines too far from the caller is no use to anyone.
      for (let n = 0; tier === 3 && a && b && c && !clues && n < 40; n++) {
        const three: Clue[] = [a, b, c].map((s) => ({ k: 'b' as const, s: s.id, e: +((rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 2.5)).toFixed(1) }));
        if (distanceKm(middleOf(three, p, d), p) < ok) clues = three;
      }
    } else if (tier === 1 || tier === 2) {
      // A ring meets a sun line twice, so a distance comes with a rough bearing to say which.
      for (const x of near.slice(0, 4))
        for (const w of sun) {
          const cs: Clue[] = tier === 1 ? [{ k: 'b', s: x.s.id }, { k: 's', w }] : [{ k: 'r', s: x.s.id }, { k: 's', w }, { k: 'b', s: x.s.id, e: err() }];
          if (!clues && fair(cs)) clues = cs;
        }
    } else if (tier === 4 && near.length) {
      // Two shots at least five hours apart, both with the sun comfortably up.
      const up = [...Array(48).keys()].map((i) => i * 30).filter((m) => sunAltitude(at(d, m), p) > 8);
      const m1 = up[0];
      const m2 = up.find((m) => m - m1 >= 300);
      const cs: Clue[] = m1 !== undefined && m2 !== undefined ? [{ k: 'x', m: m1 }, { k: 'x', m: m2 }, { k: 'b', s: near[0].s.id, e: err() }] : [];
      if (cs.length && fair(cs)) clues = cs;
    }
    if (!clues) continue;

    // The clues above pin the position down, but the player is not handed them: they are
    // on a menu with others, and there is only battery for as many questions as it takes.
    // What else could be asked: the next stations out, and whatever the sun offers.
    // An apprentice has battery for one question more than is needed; a veteran has fewer spare questions to choose from.
    const needed = clues.length;
    const keys = new Set(clues);
    const spare = skill === 'veteran' ? 1 : 2;
    const taken = new Set(clues.flatMap((c) => (c.k === 'b' || c.k === 'r' ? [c.s] : [])));
    const more: Clue[] = [];
    for (const x of near) {
      if (more.length === spare) break;
      if (!taken.has(x.s.id)) more.push(tier >= 3 ? { k: 'b', s: x.s.id, e: err() } : { k: 'b', s: x.s.id });
    }
    for (const w of sun) if (!clues.some((c) => c.k === 's' && c.w === w) && more.length < spare + 1) more.push({ k: 's', w });
    clues = [...clues, ...more].slice(0, 5);
    const budget = Math.min(clues.length, needed + (skill === 'apprentice' ? 1 : 0));
    for (let i = clues.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [clues[i], clues[j]] = [clues[j], clues[i]];
    }

    const story = signalStory(id, {
      t: title,
      f: caller.call,
      by: 'the watch',
      ch: [
        {
          t: chapter,
          i: caller.trouble,
          w: '',
          p,
          d: date,
          c: clues,
          g,
        },
      ],
    });
    const ch = story.chapters[0];
    // Everything they say is in their own voice, wherever it is written.
    const as = `caller-${caller.voice}`;
    for (const l of ch.script) if (l.who === 'voice') l.as = as;
    const answers = ch.script.slice(2);
    ch.script = [
      {
        who: 'narrator',
        text: opening(budget),
      },
      ch.script[1],
    ];
    ch.asks = {
      budget,
      seconds: 60 + 35 * budget,
      reply: { who: 'voice', label: caller.call.toUpperCase(), text: caller.reply, as },
      options: clues.map((c, i) => {
        const name = c.k === 'b' || c.k === 'r' ? station(c.s)!.name : '';
        const [q, you] =
          c.k === 'b'
            ? [`Ask ${name} for a bearing`, ASK.bearing(name)]
            : c.k === 'r'
              ? [`Ask how far they are from ${name}`, ASK.far(name)]
              : c.k === 's'
                ? [`Ask when the sun ${c.w === 'rise' ? 'rose' : 'set'}`, ASK.sun(c.w)]
                : c.k === 'x'
                  ? [`Ask for their ${hhmm(c.m)} sun sight`, ASK.sight]
                  : ['', ''];
        return { q, you, answer: answers[i], key: keys.has(c) };
      }),
    };
    ch.heard = caller.heard;
    ch.outcome = caller.outcome;
    // Everyone on the watch is in a small boat.
    story.craft = 'boat';
    return story;
  }
  throw new Error(`Could not generate a signal: ${title}, ${chapter}`);
}


// =================================================================== the radio check (tutorial)

/** What the coach needs to know to check the player's work. */
export interface Drill {
  story: Story;
  steps: { station: string; name: string; deg: number }[];
}

/**
 * A two-minute guided first signal: one buoy, two bearings. Nothing is at stake,
 * and it does not count towards rank.
 */
export function drill(): Drill {
  // North of both stations, so the two bearings cross at close to a right angle.
  const buoy: LngLat = [86, 17];
  const kochi = COK;
  const steps = [PBL, kochi].map((s) => ({ station: s.id, name: s.name, deg: Number(brg(s.at, buoy)) }));
  const chapter: Chapter = {
    n: 1,
    title: 'Radio check',
    day: utc(6, 16),
    dateLabel: '16 June · your first night',
    tools: ['bearing'],
    places: [PBL, kochi],
    truth: buoy,
    fixName: 'Weather buoy BD-11',
    view: { center: [85, 13], zoom: 3.5 },
    grade: [150, 500],
    script: [
      { who: 'narrator', text: 'Your first night on the desk. Before anyone trusts you with a real call, the Andaman station wants to see you find something that is not in danger.' },
      { who: 'station', label: 'ANDAMAN RADIO', text: 'This is Anjali, Andaman Radio. Welcome to the night shift. There is a weather buoy adrift in the Bay of Bengal. It has a beacon. Find it for me.' },
      { who: 'station', label: 'ANDAMAN RADIO', text: `From here the beacon is on a bearing of ${String(steps[0].deg).padStart(3, '0')}.`, marks: [{ k: 'b', from: PBL.id, deg: steps[0].deg, show: String(steps[0].deg).padStart(3, '0') }] },
      { who: 'station', label: 'KOCHI', text: `Kochi has it too. Bearing ${String(steps[1].deg).padStart(3, '0')} from us.`, marks: [{ k: 'b', from: kochi.id, deg: steps[1].deg, show: String(steps[1].deg).padStart(3, '0') }] },
      { who: 'you', label: 'YOU', text: 'Two bearings. Stand by.' },
    ],
    outcome: {
      fix: '"That is our buoy," Anjali says. "Good. The real ones will be frightened and they will not give you tidy numbers. But it is always this: lines on a chart, and where they cross." A pause. "There is a pilot due over the Atlantic tomorrow night. Hornbill. Listen for her."',
      near: '"Close," Anjali says. "A boat would find it from there. Put the cross exactly where the lines meet next time; people are smaller than buoys." A pause. "There is a pilot due over the Atlantic tomorrow night. Hornbill. Listen for her."',
      lost: '"No," Anjali says, not unkindly. "Look at where your two lines cross and put the mark there. You can run this check again whenever you like." A pause. "There is a pilot due over the Atlantic tomorrow night. Hornbill. Listen for her."',
    },
  };
  return {
    steps,
    story: {
      id: 'drill',
      craft: 'buoy',
      title: 'Radio check',
      tagline: 'Two minutes, one buoy, nothing at stake. Learn the desk.',
      dates: '16 June',
      unlockAfter: [],
      chapters: [chapter],
      ending: () => ({ title: 'Radio check', text: [] }),
    },
  };
}
