/**
 * The built-in cases. Each is written three ways, one per level, and along three routes.
 * Every clue is computed from true positions, so the text and the instruments can never
 * disagree, including clues that are spoken in one case and used in another.
 */
import { bearing, destination, distanceKm, hhmm, sunPosition, type LngLat } from './geo';
import { TALK } from './talk';
import {
  at, brg, shot, st, pl, sunClue, utc,
  BOM, COK, DIK, LIS, LYR, PBL, PER, REY, STJ,
  type Chapter, type Grade, type Line, type Mark, type Place, type Story, type Tool,
} from './story';

export type Level = 'apprentice' | 'operator' | 'veteran';
export const LEVELS: Level[] = ['operator', 'veteran', 'apprentice'];
export interface Variant {
  level: Level;
  /** Which of the three worlds this save lives in. Fixes the places the cases share. */
  route: number;
  /** How many times a finished case has been played again: each time moves its own places on. */
  turn?: (story: string) => number;
}

// ---------------------------------------------------------------- persona
/** Where the player's desk is. Chosen by description, named only in the finale. */
export const HOMES = [
  {
    id: 'nicobar',
    window: 'A lighthouse, megapode birds in the forest, and the last jetty in India.',
    at: [93.93, 7.0] as LngLat,
    reveal: 'The last island of India, closer to Sumatra than to the mainland.',
  },
  {
    id: 'tristan',
    window: 'One volcano, one village, potato patches. The supply ship comes eight times a year.',
    at: [-12.28, -37.07] as LngLat,
    reveal: 'An island in the South Atlantic, as far from anywhere as a person can live.',
  },
  {
    id: 'kerguelen',
    window: 'Wind that never stops, a French flag, more seals than people, not one tree.',
    at: [70.22, -49.35] as LngLat,
    reveal: 'A windswept French island in the southern Indian Ocean, where the wind has a name and the trees do not exist.',
  },
  {
    id: 'pitcairn',
    window: 'Breadfruit, a longboat, a church bell, and forty-odd neighbours who all know your business.',
    at: [-130.1, -25.07] as LngLat,
    reveal: 'A green rock in the South Pacific with one landing place and forty-odd people.',
  },
] as const;

/** Why the player takes the night shift. Colours the narration and what Shanta knows about you. */
export const WHYS = [
  {
    id: 'sleep',
    label: 'I stopped sleeping properly years ago',
    opening: 'Night shift. You volunteer on the distress radio because you stopped sleeping properly years ago, and static is better company than a ceiling.',
    halima: 'I know you do not sleep. Neither do I. It is not a tragedy. It is a schedule.',
  },
  {
    id: 'sea',
    label: 'I spent thirty years at sea, and houses keep too still',
    opening: 'Night shift. You volunteer on the distress radio because you spent thirty years at sea and cannot get used to a house that keeps still.',
    halima: 'You were a sailor. I can hear it in the way you say "bearing". You say it like a promise.',
  },
  {
    id: 'lost',
    label: 'someone once called and nobody was listening',
    opening: 'Night shift. You volunteer on the distress radio because once, a long time ago, somebody you knew called for help on a night when nobody was listening.',
    halima: 'I know why you listen. I listen for the same reason. We will not discuss it.',
  },
] as const;

export interface Persona {
  home?: string;
  why?: string;
}

// ---------------------------------------------------------------- words and marks
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
/** 0 to 99 in words. */
const words = (n: number): string => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** A length of time the way a person says it: "three hours and four minutes". */
const spell = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  const hours = h ? `${words(h)} ${h === 1 ? 'hour' : 'hours'}` : '';
  const mins = m ? `${words(m)} ${m === 1 ? 'minute' : 'minutes'}` : '';
  return hours && mins ? `${hours} and ${mins}` : hours || mins;
};
/** A position to the nearest half degree, in words: "fifteen north, seventy-one and a half east". */
const half = (x: number) => Math.round(Math.abs(x) * 2) / 2;
const degWords = (x: number) => `${words(Math.floor(half(x)))}${half(x) % 1 ? ' and a half' : ''}`;
const posWords = (p: LngLat) => `${degWords(p[1])} ${p[1] >= 0 ? 'north' : 'south'}, ${degWords(p[0])} ${p[0] >= 0 ? 'east' : 'west'}`;
/** The same position as the numbers station reads it: "One five. Zero. Seven one. Five." */
const chant = (p: LngLat) =>
  [p[1], p[0]]
    .map((x) => {
      const h = half(x);
      const whole = String(Math.floor(h)).padStart(2, '0');
      return `${cap(ONES[+whole[0]])} ${ONES[+whole[1]]}. ${h % 1 ? 'Five' : 'Zero'}.`;
    })
    .join(' ');

const mb = (from: Place, to: LngLat, err = 0, spread?: number) => {
  const s = brg(from.at, to, err);
  return { s, m: { show: s, k: 'b', from: from.id, deg: +s, ...(spread ? { spread } : {}) } as Mark };
};
const mt = (minute: number, show = hhmm(minute)) => ({ s: show, m: { show, k: 't', minute } as Mark });
const mx = (day: Date, minute: number, p: LngLat) => {
  const s = shot(at(day, minute), p);
  return { s, m: { show: s, k: 'x', minute, alt: +s } as Mark };
};
const mr = (from: Place, km: number, show: string): Mark => ({ show, k: 'r', from: from.id, km: Math.round(km) });
/** The Pole Star's height, said without a trailing ".0". */
const mp = (lat: number) => {
  const s = String(+lat.toFixed(1));
  return { s, m: { show: s, k: 'p', alt: +lat.toFixed(1) } as Mark };
};
/** The minute the sun stands on a meridian: local noon. */
function noonAt(day: Date, lng: number): number {
  let noon = 0;
  let best = Infinity;
  for (let m = 0; m < 1440; m++) {
    const d = Math.abs(((sunPosition(at(day, m)).lng - lng + 540) % 360) - 180);
    if (d < best) [best, noon] = [d, m];
  }
  return noon;
}

/** The second hint: what to plot, read straight off the chapter's own marks, so it cannot disagree with them. */
const NOON = 'Turn on the day / night line to see the bright dot';
function working(ch: Chapter): string {
  const name = (id: string) => ch.places.find((p) => p.id === id)?.name ?? id;
  const said = new Set<string>();
  const parts: string[] = [];
  let lie = false;
  for (const l of ch.script)
    for (const m of l.marks ?? []) {
      if (m.lie) {
        lie = true;
        continue;
      }
      const where = (id: string) => name(id).replace(/^(The|Where) /, (w) => w.toLowerCase());
      const text =
        m.k === 'b' ? `Draw a bearing of ${String(m.deg).padStart(3, '0')}${m.spread ? ` ± ${m.spread}` : ''} from ${where(m.from)}`
        : m.k === 'r' ? `Draw a ring of ${m.km} km round ${where(m.from)}`
        : m.k === 't' ? `Set the sun clock to ${hhmm(m.minute)} and turn on the day / night line`
        : m.k === 'x' ? `Set the sun clock to ${hhmm(m.minute)}, then plot a sextant reading of ${m.alt.toFixed(1)}`
        : m.k === 'z' ? `Set the sun clock to ${hhmm(m.minute)} and turn on the day / night line. The answer is under the bright dot`
        : m.k === 'n' ? `${NOON} (the sun clock is at ${hhmm(m.minute)}). The answer is on the circle, ${ch.pick?.startsWith('due ') ? ch.pick : 'due north or south of the bright dot'}`
        : `Plot the Pole Star at ${m.alt}`;
      if (!said.has(text)) parts.push(text);
      said.add(text);
    }
  // A noon shot ends the list: the circle first, then which point on it.
  const list = [...parts.filter((p) => !p.startsWith(NOON)), ...parts.filter((p) => p.startsWith(NOON))].join('. ');
  return `${list}.${lie ? ' These all agree. Whatever she said that is not on this list is the lie.' : ''}${ch.pick && !ch.pick.startsWith('due ') ? ` Of the places that fit, take the one ${ch.pick}.` : ''}`;
}

export function buildUniverse(persona: Persona = {}, v: Variant = { level: 'operator', route: 0 }): Story[] {
  const home = HOMES.find((h) => h.id === persona.home) ?? HOMES[0];
  const why = WHYS.find((w) => w.id === persona.why);
  const { level } = v;
  const A = level === 'apprentice';
  const V = level === 'veteran';
  /** One of three, by level. */
  const L = <T,>(a: T, o: T, vet: T): T => (A ? a : V ? vet : o);
  /** One of three, by which world this save is in: the places that cases share. */
  const world = <T,>(...xs: T[]): T => xs[((v.route % xs.length) + xs.length) % xs.length];
  /** One of three, moved on by level and by each time the case is played again: a case's own places. */
  const own = (story: string) => <T,>(...xs: T[]): T => xs[(((v.route + LEVELS.indexOf(level) + (v.turn?.(story) ?? 0)) % xs.length) + xs.length) % xs.length];
  const lines = (...xs: (Line | false | undefined)[]) => xs.filter(Boolean) as Line[];
  const narrator = (text: string): Line => ({ who: 'narrator', text });
  const you = (text: string): Line => ({ who: 'you', label: 'YOU', text });
  const say = (who: Line['who'], label: string, text: string, ...marks: Mark[]): Line => ({ who, label, text, ...(marks.length ? { marks } : {}) });
  const ALL: Tool[] = ['bearing', 'ring', 'sun', 'sextant'];

  // ---- shared truths: the facts that thread the cases together
  /** The voice reading numbers. Heard in three cases, found in the fourth. */
  const GHOST: LngLat = [72.3, 10.9];
  /** Where you have been sitting this whole time. */
  const HOME: LngLat = home.at;
  const KESTREL_STORM: LngLat = world([71.6, 15.0], [70.9, 14.2], [70.6, 15.8]);
  const MARG_1 = destination(KESTREL_STORM, 220, 14 * 20);
  const MARG_2: LngLat = world([71.4, 12.7], [70.7, 11.9], [70.3, 13.6]);
  const MARG_2_DAY = utc(6, 23);
  const MARG_2_SUNRISE = sunClue(MARG_2_DAY, MARG_2, 'rise');
  const VEGA_3: LngLat = world([73.2, 85.2], [72.6, 85.5], [72.1, 84.9]);
  const MARG_3: LngLat = [VEGA_3[0], world(12.4, 12.9, 12.6)];

  const ghostLine = (from: Place, them = 'her', heard = true): Line => {
    const b = mb(from, GHOST);
    return {
      who: 'station',
      label: from.name.toUpperCase(),
      keep: true,
      text: heard
        ? `One more thing, and it is not ${them}. There is a second signal underneath, a voice reading numbers. Its bearing is ${b.s} from us. Probably nothing.`
        : `One more thing, and it is not ${them}. There is another signal on that frequency, a voice reading numbers. Its bearing is ${b.s} from us. Probably nothing.`,
    };
  };

  // =================================================================== HORNBILL
  const kestrel: Chapter[] = [];
  const k = own('kestrel');
  {
    const truth: LngLat = k([-36.5, 52], [-32.5, 50.5], [-40, 53.5]);
    const bR = mb(REY, truth);
    const bL = mb(LIS, truth);
    // Veterans get one station and her own reckoning: how long she has been out of St. John's, and how fast.
    const out = Math.round((distanceKm(STJ.at, truth) / 420) * 60);
    kestrel.push({
      n: 1,
      title: 'Any station',
      day: utc(6, 17),
      dateLabel: '17 June · 23:40 GMT',
      tools: ['bearing'],
      lesson: L(
        'A radio station can tell which <b>direction</b> a signal came from, but not how far. Plot two bearings and she is where the lines cross.',
        'A radio station can tell which <b>direction</b> a signal came from, but not how far. Plot two bearings and she is where the lines cross.',
        'One station gives a <b>direction</b>. Speed × time gives a <b>distance</b> from where she set out. She is where the line meets the ring.',
      ),
      places: [REY, LIS, STJ],
      scene: 'cockpit-alarm',
      via: [pl('bkk', 'Bangkok', [100.5, 13.75]), pl('mnl', 'Manila', [121.0, 14.6]), pl('tyo', 'Tokyo', [139.65, 35.68]), pl('adk', 'Adak', [-176.6, 51.9]), pl('anc', 'Anchorage', [-149.9, 61.22]), pl('ywg', 'Winnipeg', [-97.14, 49.9]), STJ],
      truth,
      fixName: 'Hornbill, mid-Atlantic',
      seconds: 360,
      stake: 'Fuel',
      onTheLine: {
        plotted: ['Still here. Still flying. Tell me you have something!', 'Two stations? Then you can find me. Please say you can find me!'],
        idle: 'Hello? Are you still there? Do not go quiet on me!',
        land: 'That cannot be right. There is no land under me. Only water!',
        hurry: 'I am watching the fuel needle. Whatever you have, I will take it!',
      },
      heard: {
        fix: 'Then Ireland is dead ahead. Oh, thank you. Thank you!',
        near: 'That is not quite what my watch says. But it is a direction, and I will take it!',
        lost: 'Are you sure? All right. All right. Turning now!',
      },
      headline: { fix: 'She made Ireland', near: 'She made Ireland, just', lost: 'She found Ireland the hard way' },
      // Not for veterans, whose clue is a ring round Saint John's: this one would sit too close to it.
      reach: V ? undefined : { from: STJ.at, km: [Math.round(distanceKm(STJ.at, truth) * 1.35), Math.round(distanceKm(STJ.at, truth) * 1.35 + 600)], label: 'as far as she could have flown from Saint John’s' },
      onward: [-8.92, 52.7],
      hints: [L('Two stations each gave a direction. Plot both with the bearing tool.', 'Two stations each gave a direction. Plot both with the bearing tool.', 'One bearing, and a time and a speed out of Saint John’s. Multiply them for a distance, and draw it as a ring.')],
      pick: V ? 'east of Newfoundland, on the way to Ireland' : undefined,
      view: { center: [-30, 50], zoom: 2.6 },
      grade: [150, 500],
      // Her voice comes first: a new player meets a frightened pilot before they meet an explanation.
      script: lines(
        V
          ? say('voice', 'HORNBILL', `Any station. Any station! This is Hornbill. Single engine, solo, out of Kochi, flying round the world. My tracker is dead. So is the GPS. I left Saint John’s ${spell(out)} ago and I have held 420 kilometres an hour. I am over the Atlantic, and I do not know which part of it! Is anyone there? Please. Is anyone there?`, mr(STJ, (out / 60) * 420, '420 kilometres an hour'))
          : say('voice', 'HORNBILL', 'Any station. Any station! This is Hornbill. Single engine, solo, out of Kochi, flying round the world. Three hours out of Newfoundland, for Ireland. My tracker is dead. So is the GPS. I am over the Atlantic, and I do not know which part of it! Is anyone there? Please. Is anyone there?'),
        narrator(why ? `${why.opening} Mostly, they tell you, it is fishermen.` : 'Night shift. You volunteer on the distress radio because nobody else will take the hours. Mostly, they tell you, it is static and fishermen.'),
        narrator('Nine days ago a pilot called Meera took off from Kochi, heading east, to fly round the world alone. Her plane is small, with one engine, and the passenger seats taken out to make room for extra fuel tanks. She has crossed Asia, the Pacific and Canada. Tonight she left Newfoundland for Ireland.'),
        you('Hornbill, I hear you. Keep transmitting. I will get you a position.'),
        narrator('You phone two listening stations and ask which way their antennas are pointing.'),
        V ? say('station', 'REYKJAVÍK', 'Nothing here. There is a magnetic storm tonight and we are deaf.') : say('station', 'REYKJAVÍK', `We have her. Bearing ${bR.s} degrees from us.`, bR.m),
        say('station', 'LISBON', `Weak but readable. Bearing ${bL.s}.`, bL.m),
      ),
      outcome: {
        fix: 'A long breath on the radio, and then a laugh you can hear the relief in. "Whoever you are," she says, "stay on this frequency."',
        near: 'Your position is off, but it gets her pointed at the right coast. She finds Ireland with twenty minutes of fuel to spare and does not mention it.',
        lost: 'She flies your heading for an hour before a fishing boat corrects her. She lands in Ireland on fumes. "Next time," she says, "check your working."',
      },
    });
  }
  {
    const truth: LngLat = k([-2.5, 24], [-5.5, 26.5], [0.5, 22]);
    const day = utc(6, 18);
    const set = sunClue(day, truth, 'set');
    const bL = mb(LIS, truth);
    const tS = mt(set);
    const snn = pl('snn', 'Shannon', [-8.92, 52.7]);
    // Veterans have no station: when she left Shannon, how fast she flies, and the sunset.
    const dep = set - Math.round((distanceKm(snn.at, truth) / 430) * 60);
    kestrel.push({
      n: 2,
      title: 'The edge of the day',
      recap: {
        fix: 'She made Ireland with fuel to spare, slept four hours, and took off again before anyone could stop her.',
        near: 'She made Ireland, just. She slept four hours and took off again before anyone could stop her.',
        lost: 'She reached Ireland on fumes and has not forgiven you. She took off again anyway.',
      },
      day,
      dateLabel: '18 June · evening',
      tools: ['bearing', 'sun'],
      lesson: 'At any instant, sunset is happening along one <b>line</b> across the Earth. Set the sun clock to the time she gives and she is somewhere on that line.',
      places: [LIS, st('dkr', 'Dakar', -17.47, 14.72), pl('tom', 'Timbuktu', [-3.0, 16.77]), ...(V ? [snn] : [])],
      via: [snn],
      truth,
      fixName: 'Hornbill, Sahara',
      stake: 'Daylight',
      seconds: 360,
      scene: 'cockpit',
      onward: [-3.0, 16.77],
      hints: [L('One bearing gives a line. Her sunset gives a second: set the sun clock to the time on her watch.', 'One bearing gives a line. Her sunset gives a second: set the sun clock to the time on her watch.', 'From when she left Shannon to her sunset is a length of time. Multiply it by her speed and draw the distance as a ring round Shannon. The sunset is a line.')],
      pick: V ? 'south of Shannon, over the desert' : undefined,
      view: { center: [-5, 28], zoom: 2.8 },
      grade: [150, 500],
      script: lines(
        narrator('She should have waited in Ireland for a new tracker. She did not. She has a record to chase and a monsoon to beat home to Kerala, and now she has you. Tonight she is crossing the Sahara for Timbuktu.'),
        say('voice', 'HORNBILL', 'It is all sand down there. No roads, no lights. The compass is swinging and I do not trust it.'),
        narrator(V ? 'Dakar cannot hear her. Tonight, neither can Lisbon.' : 'Dakar cannot hear her. Only one station can.'),
        V ? say('station', 'LISBON', 'Nothing from her tonight. We are still listening.') : say('station', 'LISBON', `Bearing ${bL.s}. That is all we have got, one line.`, bL.m),
        ghostLine(LIS, 'her', !V),
        you(V ? 'Hornbill, nobody has a bearing on you. Tell me everything you know.' : 'Hornbill, one bearing is not enough. Tell me what you see.'),
        V
          ? say('voice', 'HORNBILL', `I left Shannon at ${hhmm(dep)} GMT and I have held 430 kilometres an hour, south as near as I can judge. And the sun: it is sitting right on the horizon, half gone. My watch says ${tS.s} GMT.`, mr(snn, ((set - dep) / 60) * 430, '430 kilometres an hour'), tS.m)
          : say('voice', 'HORNBILL', `The sun. It is sitting right on the horizon, half gone. My watch says ${tS.s} GMT.`, tS.m),
        narrator(V ? 'No bearing at all. A distance and a sunset.' : 'That is enough. Sunset is a line too.'),
      ),
      outcome: {
        fix: '"Hold south for the river." She finds the lights of Timbuktu exactly where you said they would be.',
        near: 'Close enough. She wanders a while in the dark, then picks up the Niger river and follows it in.',
        lost: 'She lands on a dry lakebed and spends a night in the cockpit before a salt caravan points her to a road. The record attempt is a day behind.',
      },
    });
  }
  {
    const krt = pl('krt', 'Khartoum', [32.56, 15.5]);
    const mct = pl('mct', 'Muscat', [58.41, 23.59]);
    const kmh = k(460, 440, 480);
    const truth = destination(krt.at, k(80, 84, 76), 4.5 * kmh);
    const day = utc(6, 20);
    const rise = sunClue(day, truth, 'rise');
    const tR = mt(rise);
    kestrel.push({
      n: 3,
      title: 'Speed and time',
      recap: {
        fix: 'Since Timbuktu she calls you “night shift”, as if it were your name. You have decided not to correct her.',
        near: 'Since the river she calls you “night shift”, as if it were your name, with a small pause before it.',
        lost: 'Since the night on the lakebed she double-checks everything you say. Fair.',
      },
      day,
      dateLabel: '20 June · before dawn',
      tools: ['bearing', 'sun', 'ring'],
      lesson: 'Speed × time = distance. Draw a <b>distance ring</b> around where she started: she is somewhere on it.',
      places: [krt, pl('adn', 'Aden', [45.03, 12.8]), mct],
      via: [pl('tom', 'Timbuktu', [-3.0, 16.77]), krt],
      truth,
      fixName: 'Hornbill, over Arabia',
      stake: 'Fuel',
      seconds: 420,
      scene: 'cockpit',
      onward: [58.41, 23.59],
      hints: [L('Speed × time is a distance. Draw it as a ring round Khartoum, then use her sunrise.', 'Speed × time is a distance. Draw it as a ring round Khartoum, then use her sunrise.', 'Two speeds, each for its own stretch of time. Add the two distances and draw the total as a ring round Khartoum. Then use her sunrise.')],
      pick: 'east of Khartoum, across the Red Sea',
      view: { center: [47, 19], zoom: 3 },
      // The ring and the sunrise line meet at a shallow angle here, so a minute's slip slides a long way: allow for it.
      grade: [280, 640],
      script: lines(
        narrator('From Timbuktu she crossed Africa to Khartoum. Tonight she is somewhere over Arabia, bound for Muscat. No station on this side of the world can hear her. You only have her at all because on some nights radio carries a very long way, and this is one of them.'),
        L(
          say('voice', 'HORNBILL', `I took off from Khartoum four and a half hours ago. I have held ${kmh} kilometres an hour the whole way, more or less east. I make that ${Math.round(4.5 * kmh)} kilometres.`, mr(krt, 4.5 * kmh, `${Math.round(4.5 * kmh)} kilometres`)),
          say('voice', 'HORNBILL', `I took off from Khartoum four and a half hours ago. I have held ${kmh} kilometres an hour the whole way, more or less east.`, mr(krt, 4.5 * kmh, `${kmh} kilometres an hour`)),
          say('voice', 'HORNBILL', `I took off from Khartoum four and a half hours ago. ${kmh - 25} kilometres an hour for the first two hours, then ${kmh + 20} kilometres an hour once the wind got behind me. More or less east the whole way.`, mr(krt, 4.5 * kmh, `${kmh - 25} kilometres an hour for the first two hours, then ${kmh + 20} kilometres an hour`)),
        ),
        you('"More or less east" is a lot of desert, Hornbill.'),
        say('voice', 'HORNBILL', `Then try this. The sun just broke the horizon, a little left of the nose. ${tR.s} GMT. And I crossed the Red Sea a long while back. It has been sand ever since.`, tR.m),
        narrator('No bearings. Just a distance, a sunrise, and arithmetic.'),
      ),
      outcome: {
        fix: 'You give her a heading for Muscat and she holds it like a rail. "You are better than the GPS was," she says.',
        near: 'Your fix is a little out. She corrects when she sees the mountains behind Muscat and does not hold it against you.',
        lost: 'You put her on the wrong side of the ring. She burns an hour of spare fuel finding the coast and lands in silence.',
      },
    });
  }
  {
    const day = utc(6, 21);
    const minute = k(7 * 60 + 40, 7 * 60 + 46, 7 * 60 + 52);
    const sun = sunPosition(at(day, minute));
    const truth: LngLat = [sun.lng, sun.lat];
    // Veterans get the time off a clock she never moved from Muscat time.
    const shown = V ? hhmm(minute + 240) : hhmm(minute);
    const z: Mark = { show: shown, k: 'z', minute };
    kestrel.push({
      n: 4,
      title: 'No shadow',
      recap: {
        fix: 'She reached Muscat on your heading without a single correction. She has started to rely on you, which frightens you slightly.',
        near: 'She found Muscat with a correction or two. She says the corrections keep her sharp.',
        lost: 'She found Muscat the hard way, an hour into her spare fuel. She has not mentioned it. You both know.',
      },
      day,
      dateLabel: '21 June · the Arabian Sea',
      tools: ['bearing', 'sun', 'ring'],
      lesson: 'There is exactly one place on Earth where the sun is <b>straight overhead</b>. The sun clock marks it with a bright dot.',
      places: [pl('mct', 'Muscat', [58.41, 23.59]), pl('khi', 'Karachi', [67.0, 24.86]), BOM],
      via: [pl('mct', 'Muscat', [58.41, 23.59])],
      truth,
      fixName: 'Hornbill, under the sun',
      stake: 'Fuel',
      seconds: 360,
      scene: 'cockpit',
      weather: [{ at: [66.5, 20.2], km: 640, name: 'Monsoon haze' }],
      onward: [72.88, 19.08],
      hints: [L('Where on Earth is the sun straight overhead at that moment?', 'Where on Earth is the sun straight overhead at that moment?', 'Her clock is on Muscat time. Take four hours off to get GMT. Then: where is the sun straight overhead at that moment?')],
      view: { center: [65, 20], zoom: 3.3 },
      grade: [150, 500],
      script: lines(
        narrator('The Arabian Sea, in the week the monsoon arrives. Haze from the water to the top of the sky, and no station that can hear her through it. She left Muscat two hours ago and has been turning round cloud ever since. It is nowhere near night. The night shift is whatever hours the lost keep.'),
        say('voice', 'HORNBILL', 'I have got nothing for you. Water. Haze. I have turned so many times I do not believe my own compass.'),
        you('Look at the sun, Hornbill. Where is it?'),
        V
          ? say('voice', 'HORNBILL', `That is the strange thing. It is straight up. The plane is sitting exactly on top of its own shadow. ${shown} by the clock on my panel. I never moved it off Muscat time, and Muscat keeps four hours ahead of GMT.`, z)
          : say('voice', 'HORNBILL', `That is the strange thing. It is straight up. The plane is sitting exactly on top of its own shadow. ${shown} GMT.`, z),
        narrator('You stare at that for a second. Then you realise she has just told you exactly where she is.'),
      ),
      outcome: {
        fix: '"You are over open water, east of Muscat. Steer south-east for Mumbai." She does not ask how you know. She has stopped asking.',
        near: 'You are a little off, but India is a big target. She finds the coast and follows it down to Mumbai.',
        lost: 'She follows your fix into empty sea and has to climb for a radio beacon. She reaches Mumbai with the fuel light on.',
      },
    });
  }
  {
    const truth = KESTREL_STORM;
    const bM = mb(BOM, truth, 2.5, 3);
    const bK = mb(COK, truth, -2, 3);
    const bP = mb(PBL, truth, 3, 4);
    kestrel.push({
      n: 5,
      title: 'Static',
      recap: {
        fix: 'The coast was exactly where you said. Fuel in Mumbai, and one leg left: down the coast, home.',
        near: 'She found the coast a little north of where you put it. Fuel in Mumbai, and one leg left: down the coast, home.',
        lost: 'She reached Mumbai with the fuel light on and has not let you forget it. One leg left: down the coast, home.',
      },
      day: utc(6, 21),
      dateLabel: '21 June · the storm',
      tools: ['bearing', 'sun', 'ring'],
      lesson: 'A rough bearing is a <b>wedge</b>, not a line. Put its margin in the ± box. She is where the wedges overlap.',
      places: [BOM, COK, PBL],
      via: [BOM],
      // Off the coast between her and Kochi. She is out to sea on the north-west side of it.
      weather: [{ at: [74.0, 12.3], km: 330, name: 'Cyclone' }],
      scene: 'storm',
      truth,
      fixName: 'Hornbill, in the storm',
      stake: 'Before the storm closes',
      seconds: 270,
      onward: [73.51, 4.18],
      hints: [L('Three rough bearings. Give each one its margin in the ± box and look for where the wedges overlap.', 'Three rough bearings. Only Mumbai gave a margin: allow the other two a few degrees as well, and look for where the wedges overlap.', 'Three rough bearings, and nobody has said how rough. Allow each a few degrees in the ± box and mark the middle of where they overlap.')],
      view: { center: [76, 14], zoom: 3.3 },
      grade: [260, 700],
      script: lines(
        narrator('The monsoon she has been racing reached Kerala first. A cyclone is spinning up off the coast, between her and home, and she has swung far out to sea to get round it. Lightning turns every receiver into a liar.'),
        say('voice', 'HORNBILL', 'It is black to the south! I am getting thrown around. I need a way out. I need it soon!'),
        V ? say('station', 'MUMBAI', `Bearing ${bM.s}. I would not swear to it. The static is terrible.`, bM.m) : say('station', 'MUMBAI', `Bearing ${bM.s}, give or take three degrees. The static is terrible.`, bM.m),
        A ? say('station', 'KOCHI', `We make it ${bK.s}, within three degrees either way.`, bK.m) : say('station', 'KOCHI', `We make it ${bK.s}. Do not hold us to it.`, bK.m),
        A ? say('station', 'ANDAMAN RADIO', `${bP.s}, give or take four degrees.`, bP.m) : say('station', 'ANDAMAN RADIO', `${bP.s}, roughly. Very roughly.`, bP.m),
        say('voice', 'HORNBILL', 'There is a boat down there! Two masts, one of them broken, lights on. I just went over her so low I could read the name. Coral Star. I hope someone is looking out for them!'),
        narrator('Three lines that will not meet at a point. They will make a triangle. She is probably inside it.'),
      ),
      outcome: {
        fix: 'You thread her west of the storm, out over open water. She breaks into clear air, shaking, and says nothing for a full minute. Then: "Thank you." Kochi is shut under the storm. She turns south for the Maldives.',
        near: 'She clips the edge of the storm. Hail takes the paint off her wings, but the engine holds. Kochi is shut under the storm, and she runs south for the Maldives.',
        lost: 'Your heading takes her through the wall of it. She comes out the other side with a cracked windscreen and a compass that now reads thirty degrees wrong, and limps south to the Maldives.',
      },
    });
  }
  {
    const mle = pl('mle', 'Malé', [73.51, 4.18]);
    const kmh = k(430, 420, 440);
    const mins = k(70, 75, 65);
    const truth = destination(mle.at, bearing(mle.at, COK.at), (mins / 60) * kmh);
    const day = utc(6, 24);
    const set = sunClue(day, truth, 'set');
    const tS = mt(set);
    const bP = mb(PBL, truth, -4, 5);
    const bK = mb(COK, truth);
    const outOf = k('One hour ten', 'One hour fifteen', 'One hour five');
    kestrel.push({
      n: 6,
      title: 'Find her',
      recap: {
        fix: 'She came out of the storm clean and reached the Maldives. A day asleep, and a day arguing with a mechanic about the oil pressure.',
        near: 'The storm cost her some paint and a little nerve. In the Maldives she slept for a day and argued with a mechanic about the oil pressure for another.',
        lost: 'The storm cost her a windscreen and a compass she can trust. In the Maldives she patched one, wrote off the other, and lost an argument with a mechanic about the oil pressure.',
      },
      day,
      dateLabel: '24 June · last light',
      tools: ['bearing', 'sun', 'ring'],
      places: [mle, COK, PBL],
      via: [mle],
      // The engine has stopped: wind over the airframe, and an alarm.
      scene: 'glide',
      truth,
      fixName: 'Hornbill, in the water',
      stake: 'Before she is in the water',
      seconds: 210,
      rescue: { from: COK.at, craft: 'plane' },
      hints: [L('Kochi has a clean bearing on her, and she gave the minute of sunset. Her speed and time out of Malé give a ring as well, if you want a check.', 'She gave a speed and a time out of Malé, and the minute of sunset. The station is only a rough check.', 'She gave a speed and a time out of Malé, and the minute of sunset. Nothing else is coming.')],
      pick: 'north-east of Malé, on the way to Kochi',
      view: { center: [76, 8], zoom: 3.6 },
      grade: [120, 400],
      script: lines(
        narrator('The last leg. Seven hundred kilometres of sea, and then Kochi, where she started. You are making coffee when the frequency opens and you know from the first word that something is wrong.'),
        say('voice', 'HORNBILL', 'Engine is gone! The oil pressure went, and then everything went. I am gliding. I am going to put her in the water!'),
        you('Hornbill, give me everything you have. Everything.'),
        say('voice', 'HORNBILL', `${outOf} out of Malé, at ${kmh} kilometres an hour. Heading a little east of north, for home! The sun is going down, right now. ${tS.s} GMT.`, mr(mle, (mins / 60) * kmh, `${kmh} kilometres an hour`), tS.m),
        V ? say('station', 'ANDAMAN RADIO', 'We have a signal, barely. Nothing we can put a number on. We are sorry.') : say('station', 'ANDAMAN RADIO', `We have a signal, barely. Bearing ${bP.s}, could be five degrees either side.`, bP.m),
        A && say('station', 'KOCHI', `Kochi has her. Bearing ${bK.s}, and it is a clean one. Hurry.`, bK.m),
        say('voice', 'HORNBILL', 'I can see the swells. Whoever you are. It was good to have someone out there.'),
        narrator('Then nothing. A coast guard aircraft is waiting at Kochi with fuel for one search. They are waiting for you to tell them where to look.'),
      ),
      outcome: {
        fix: 'The crew sees her flare on the first pass, in the last of the twilight. A boat has her before midnight.',
        near: 'They search in the dark until the fuel is nearly gone. On the last pass, someone sees a flare.',
        lost: 'There is nothing where you sent them. They fly it twice.',
      },
    });
  }

  // =================================================================== THE CORAL STAR
  const marguerite: Chapter[] = [];
  {
    const storm = pl('kstorm', 'Hornbill’s storm fix', KESTREL_STORM);
    const head: Mark = { show: '220', k: 'b', from: storm.id, deg: 220 };
    marguerite.push({
      n: 1,
      title: 'Fourteen hours',
      day: utc(6, 22),
      dateLabel: '22 June · morning',
      tools: ['bearing', 'ring', 'sun'],
      lesson: 'The desk remembers. A position you fixed in another case appears here as a place. A ship’s <b>heading</b> plots like a bearing: a line from a known point.',
      places: [storm, COK, BOM],
      truth: MARG_1,
      fixName: 'Coral Star, after the storm',
      seconds: 420,
      weather: [{ at: [75.3, 14.4], km: 250, name: 'Cyclone, moving inland' }],
      hints: [L('Hours × speed is a distance, and she held one heading from a place you have already fixed.', 'Hours × speed is a distance, and she held one heading from a place you have already fixed.', 'Two stretches at two speeds, on one heading. Add the two distances, and start from a place you have already fixed.')],
      view: { center: [73, 13], zoom: 3.8 },
      grade: [90, 260],
      requires: { story: 'kestrel', chapter: 5, hint: 'She is describing something you have not heard yet. It happens in Hornbill’s story, chapter 5.' },
      script: lines(
        narrator('Go back to the morning after the storm. Hornbill has been on the ground for hours and you have still not slept when the frequency opens again. A different voice. Older, steadier, and very tired.'),
        say('voice', 'CORAL STAR', 'Survey boat Coral Star out of Kochi, four people aboard, counting whales for the institute. The storm took the top of our mast and everything bolted to it. No GPS, no radar. I am Latha, the mate. I am told someone on this frequency is good with a pencil.'),
        you('Who told you that?'),
        say('voice', 'CORAL STAR', 'A daredevil in a single-engine plane. She came over us at dusk last night, so low she nearly took what was left of our mast. Hornbill, she called herself. Said to ask for the night shift.'),
        narrator('You know exactly where Hornbill was at dusk last night. You put her there yourself.'),
        L(
          say('voice', 'CORAL STAR', 'Since she passed over: fourteen hours under engine at twenty kilometres an hour, which makes two hundred and eighty kilometres. Heading 220, south-west, the whole time, to get clear of the storm. That much I am sure of.', head, mr(storm, 280, 'two hundred and eighty kilometres')),
          say('voice', 'CORAL STAR', 'Since she passed over: fourteen hours under engine at twenty kilometres an hour, heading 220, south-west, the whole time, to get clear of the storm. That much I am sure of.', head, mr(storm, 280, 'fourteen hours under engine at twenty kilometres an hour')),
          say('voice', 'CORAL STAR', 'Since she passed over: heading 220, south-west, the whole time, to get clear of the storm. Ten hours at twenty-two kilometres an hour, then four at fifteen once the fuel filter began to clog. That much I am sure of.', head, mr(storm, 280, 'Ten hours at twenty-two kilometres an hour, then four at fifteen')),
        ),
      ),
      outcome: {
        fix: '"That agrees with my own working to within a pencil width," Latha says. From her, you gather, this is high praise.',
        near: 'Latha compares your position with hers. "We disagree by half a day’s sailing. I will split the difference."',
        lost: '"No," Latha says, kindly. "That would put us in a mountain range. Try again tomorrow, night shift."',
      },
    });
  }
  {
    const bP = V ? mb(PBL, MARG_2, 1, 3) : mb(PBL, MARG_2);
    const bK = mb(COK, MARG_2);
    const tR = mt(MARG_2_SUNRISE);
    marguerite.push({
      n: 2,
      title: 'Dragging',
      recap: {
        fix: 'Latha has decided you are competent. She says so once, and moves on.',
        near: 'Latha has decided you are “promising”. She makes it sound like a diagnosis.',
        lost: 'Latha has decided to keep her own working and use yours as a second opinion.',
      },
      day: MARG_2_DAY,
      dateLabel: '23 June · first light',
      tools: ['bearing', 'ring', 'sun'],
      places: [PBL, COK, pl('m1', 'Coral Star, 22 June', MARG_1)],
      truth: MARG_2,
      fixName: 'Coral Star, adrift',
      seconds: 300,
      rescue: { from: destination(MARG_2, 250, 150), craft: 'boat' },
      hints: [L('Two bearings and a sunrise: three lines that should all meet.', 'One bearing and one sunrise: plot both, and mark where they cross.', 'One rough bearing and one exact sunrise. Trust the sunrise, and mark where the middle of the wedge crosses it.')],
      view: { center: [80, 12], zoom: 3 },
      grade: [150, 450],
      script: lines(
        narrator('They turned back for the coast and got eight hours out of the engine. Then the engine room flooded. She is calling on the emergency radio now, the little hand-held one, and its battery is dying.'),
        say('voice', 'CORAL STAR', 'No engine. No steering. We are a cork. The current has us, and I cannot tell you how fast.'),
        V
          ? say('station', 'ANDAMAN RADIO', `We hear her, just. Bearing ${bP.s}, and through this static allow three degrees either way. This is Anjali on the Andaman desk. Tell her the islands are with her.`, bP.m)
          : say('station', 'ANDAMAN RADIO', `We hear her, just. Bearing ${bP.s}. This is Anjali on the Andaman desk. Tell her the islands are with her.`, bP.m),
        A && say('station', 'KOCHI', `Kochi has her too. Bearing ${bK.s}.`, bK.m),
        ghostLine(PBL),
        { who: 'voice', label: 'CORAL STAR', keep: true, text: `One thing I can give you exactly. Sunrise. The top edge of the sun cleared the horizon at ${tR.s} GMT. I have timed more sunrises than you have had breakfasts.`, marks: [tR.m] },
        narrator('You write the time down twice. You are not sure why. It feels like the kind of number that gets used again.'),
      ),
      outcome: {
        fix: 'Andaman Radio relays your position to a freighter a hundred and fifty kilometres off. It turns towards them before Latha has finished her tea.',
        near: 'The freighter finds an empty patch of sea, widens its circle, and finds them on the second pass.',
        lost: 'The freighter searches all day in the wrong place. The Coral Star drifts on, and Latha rations the batteries.',
      },
    });
  }
  {
    const set = sunClue(utc(6, 24), MARG_3, 'set');
    const tS = mt(set);
    const ice = pl('ice', 'Himadri ice camp, 24 June', VEGA_3);
    const bK = mb(COK, MARG_3);
    const south = (show: string): Mark => ({ show, k: 'b', from: ice.id, deg: 180, exact: true });
    marguerite.push({
      n: 3,
      title: 'Due north',
      recap: {
        fix: 'The freighter gave them water, batteries and a tow line that parted in the first hour. They are adrift again, but not thirsty.',
        near: 'The freighter found them late, passed over water and batteries, and could not hold a tow. Adrift again.',
        lost: 'The freighter never found them. Another day adrift. Latha has stopped rationing the batteries, because there is one left.',
      },
      day: utc(6, 24),
      dateLabel: '24 June · dusk',
      tools: ['bearing', 'ring', 'sun'],
      places: [ice, PBL, COK],
      truth: MARG_3,
      fixName: 'Coral Star, off Mangaluru',
      seconds: 240,
      rescue: { from: [74.85, 12.87], craft: 'boat' },
      hints: [L('Anand is due north of her, and you know where Anand is. Kochi gives a second line. Then use her sunset.', 'Anand is due north of her, and you know where Anand is. Then use her sunset.', 'Two people whose noon falls at the same instant are on one north to south line. You know where Anand is. Then use her sunset.')],
      view: { center: [73, 28], zoom: 1.9 },
      // Her sunset line and Anand's north–south line meet at a shallow angle: a minute's slip slides a long way.
      grade: L([150, 450], [150, 450], [270, 600]),
      requires: { story: 'vega', chapter: 3, hint: 'Latha is talking to someone on the ice whose position you have not fixed yet. That happens in Himadri Drift, chapter 3.' },
      script: lines(
        narrator('Her radio battery is nearly flat. Andaman Radio has lost her. What reaches you now is coming the long way round, bounced off the top of the world.'),
        say('voice', 'CORAL STAR', 'Night shift, I have made a friend. A scientist on an ice floe. We have been comparing the sun to pass the time, like two old sailors.'),
        V
          ? say('voice', 'HIMADRI', 'Anand here. The ice split under us this morning and we are waiting on a helicopter, so there is nothing to do but look at the sun. We worked it out between us. Her noon and my noon fall at the same instant. You are the navigator. You tell me what that means.', south('the same instant'))
          : say('voice', 'HIMADRI', 'Anand here. The ice split under us this morning and we are waiting on a helicopter, so there is nothing to do but look at the sun. We worked it out between us. Her noon and my noon fall at the same instant. That puts us on the same north to south line. From where I am standing, the Coral Star is due south. One-eight-zero, straight down the map.', south('One-eight-zero')),
        you('I know where you are standing, Anand.'),
        A && say('station', 'KOCHI', `Kochi hears her now, very faintly. Bearing ${bK.s}.`, bK.m),
        say('voice', 'CORAL STAR', `Then here is the other half. The sun went under at ${tS.s} GMT. That is my last transmission. Batteries.`, tS.m),
        narrator('A line from the Arctic and a line from the sun. Eight thousand kilometres apart, and they agree on one small boat.'),
      ),
      outcome: {
        fix: 'A coast guard ship out of Mangaluru has them under tow by morning. Latha sends one word through the harbour office: "Adequate."',
        near: 'The coast guard ship wastes half a night, then sees a hand flare on the horizon. All four aboard are well, if short-tempered.',
        lost: 'The coast guard ship comes back alone. It is a fishing boat out of Malpe that finds the Coral Star two days later, by accident.',
      },
    });
  }

  // =================================================================== HIMADRI DRIFT
  const vega: Chapter[] = [];
  const g = own('vega');
  const VEGA_1: LngLat = g([80, 86.5], [70, 87.0], [88, 86.0]);
  const VEGA_2: LngLat = g([84, 86], [75, 86.6], [92, 85.5]);
  {
    const day = utc(6, 22);
    const x0 = mx(day, 0, VEGA_1);
    const x6 = mx(day, 360, VEGA_1);
    const bL = mb(LYR, VEGA_1);
    const bD = mb(DIK, VEGA_1);
    vega.push({
      n: 1,
      title: 'Midnight sun',
      day,
      dateLabel: V ? '22 June · early' : '22 June · 00:00 GMT',
      tools: ['bearing', 'sun', 'ring', 'sextant'],
      lesson: 'Measure how <b>high</b> the sun is and you know how far you are from the point beneath it. Set the sun clock to the time of the shot, enter the angle in the sextant, and you get a circle. They are on it.',
      places: [LYR, DIK],
      truth: VEGA_1,
      fixName: 'Himadri camp, first shot',
      seconds: 480,
      hints: [L('Set the sun clock to the time of his shot first. Then the sextant gives a circle, and each station a line.', 'Set the sun clock to the time of his shot first. Then the sextant gives a circle, and the station a line.', 'Two shots, six hours apart, make two circles. Set the sun clock before plotting each one.')],
      pick: L(undefined, 'nearer to Longyearbyen', 'a little east of north from Longyearbyen'),
      view: { center: [50, 82], zoom: 1.5 },
      grade: [150, 450],
      script: lines(
        narrator('Go back three nights, to the hours after the storm. A new voice, with a way of speaking you have been hearing all week. The signal is thin and clean, the way signals are from the far north.'),
        say('voice', 'HIMADRI', 'This is ice camp Himadri, two of us on sea ice: myself, Doctor Anand, and my colleague Tsering. Indian Arctic programme. Our beacon went through a crack in the floe yesterday. My sister Meera says you find people.'),
        you('Your sister is asleep in the Maldives, under the wing of a plane held together by optimism.'),
        say('voice', 'HIMADRI', 'That sounds like Meera. Listen: there is no sunrise here to give you. It has not set since March. But I have a sextant and I know how to use it.'),
        V
          ? say('voice', 'HIMADRI', `At exactly midnight GMT, the sun stood ${x0.s} degrees above the horizon. I waited, and shot it again at 06:00 GMT. It stood ${x6.s}.`, { ...x0.m, show: x0.s }, x6.m)
          : say('voice', 'HIMADRI', `At exactly midnight GMT, the sun stood ${x0.s} degrees above the horizon.`, x0.m),
        V ? say('station', 'LONGYEARBYEN', 'We hear him, but he is too faint for a bearing tonight. He is a little east of north from us, if that helps.') : say('station', 'LONGYEARBYEN', `We hear him. Bearing ${bL.s}.`, bL.m),
        A && say('station', 'DIKSON', `Dikson has him also. Bearing ${bD.s}.`, bD.m),
        ghostLine(LYR, 'him', !V),
      ),
      outcome: {
        fix: `"${cap(degWords(VEGA_1[1]))} north," Anand says. "Tsering owes me a jar of pickle. She said eighty-five."`,
        near: 'Your position is a week’s ski from where his own rough sums put them. He decides to trust neither and measure the sun again tomorrow.',
        lost: '"That is open water," Anand says. "I am fairly sure I would have noticed."',
      },
    });
  }
  {
    const x = mx(MARG_2_DAY, MARG_2_SUNRISE, VEGA_2);
    const bL = mb(LYR, VEGA_2);
    const bD = mb(DIK, VEGA_2);
    const v1 = pl('v1', 'Himadri camp, first shot', VEGA_1);
    const paced = Math.round(distanceKm(VEGA_1, VEGA_2));
    vega.push({
      n: 2,
      title: 'Same sky',
      recap: {
        fix: 'Anand trusts your first position enough to have planned a week of work around it.',
        near: 'Anand has pencilled your first position onto his chart, with a question mark.',
        lost: 'Anand has not written your first position down. He is being very kind about it.',
      },
      day: MARG_2_DAY,
      dateLabel: '23 June · early',
      tools: ['bearing', 'sun', 'ring', 'sextant'],
      places: [LYR, DIK, v1],
      truth: VEGA_2,
      fixName: 'Himadri camp, second shot',
      seconds: 420,
      hints: [L('He took the shot at the moment Latha called her sunrise. That time is in your notebook.', 'He took the shot at the moment Latha called her sunrise. That time is in your notebook.', 'He took the shot at the moment Latha called her sunrise: you heard that time in another case. The distance from his first camp is a ring.')],
      pick: L(undefined, 'nearer to the first camp', 'south-east of the first camp'),
      view: { center: [50, 82], zoom: 1.5 },
      // A small ring and a wide circle meet at a shallow angle.
      grade: L([150, 450], [150, 450], [240, 520]),
      requires: { story: 'marguerite', chapter: 2, hint: 'Anand timed his shot by something said on another frequency. You hear it in The Coral Star, chapter 2.' },
      script: lines(
        narrator('The floe is moving. The position you gave him a day ago is already wrong.'),
        say('voice', 'HIMADRI', 'Bad news. My watch has frozen solid. I shot the sun again but I cannot tell you when.'),
        you('A sextant shot without a time is just a number, Anand.'),
        say('voice', 'HIMADRI', 'I know. But we have had the radio on for company. There is a boat in trouble off the Indian coast, and an old sailor calling from it. I heard her call her sunrise, to the minute. I took my shot on that exact word.'),
        say('voice', 'HIMADRI', `The sun was ${x.s} degrees up. Whatever time she said, that is my time.`, x.m),
        V && say('voice', 'HIMADRI', `One thing more. Tsering has been reckoning the drift from the wind. She makes it ${paced} kilometres from where you put us the first night.`, mr(v1, paced, `${paced} kilometres`)),
        V ? say('station', 'LONGYEARBYEN', 'We hear him, but no bearing worth giving today. He is drifting south-east.') : say('station', 'LONGYEARBYEN', `Bearing ${bL.s} today. He is drifting east.`, bL.m),
        A && say('station', 'DIKSON', `Dikson, for what it is worth. Bearing ${bD.s}.`, bD.m),
        narrator('The same sun, at the same instant, seen from a drifting boat and a melting floe. You only need to remember what she said.'),
      ),
      outcome: {
        fix: 'You give him the position and the drift: south and east, some sixty kilometres in a day. Sea ice should not move that fast. He plots it and goes quiet. The drift is towards open water.',
        near: 'Close. He takes your figure, averages it with a guess, and gets the direction of drift right anyway. It is not a good direction.',
        lost: 'Your position makes the floe drift backwards against the wind. "Ice does not do that," Anand says. "Not even for you."',
      },
    });
  }
  {
    const day = utc(6, 24);
    const x1 = mx(day, 360, VEGA_3);
    const x2 = mx(day, 720, VEGA_3);
    const bD = mb(DIK, VEGA_3, 5, 10);
    const bL = mb(LYR, VEGA_3);
    // Which way the ice went overnight depends on the route: say what is true.
    const went = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(bearing(VEGA_2, VEGA_3) / 45) % 8];
    vega.push({
      n: 3,
      title: 'The lead',
      recap: {
        fix: 'Your last position let Anand plan around the drift. Then the wind swung round, and no plan covered that.',
        near: 'Your last position gave Anand the drift, roughly. Then the wind swung round.',
        lost: 'After your last position Anand stopped trusting the drift figures. Then the wind swung round, and nobody saw that coming.',
      },
      day,
      dateLabel: '24 June · the ice opens',
      tools: ['bearing', 'sun', 'ring', 'sextant'],
      lesson: 'Two sextant shots at different times make two circles. They cross twice. Something else has to tell you which crossing is real.',
      places: [LYR, DIK, pl('v2', 'Himadri camp, second shot', VEGA_2)],
      truth: VEGA_3,
      fixName: 'Himadri ice camp, 24 June',
      seconds: 270,
      rescue: { from: destination(VEGA_3, 200, 260), craft: 'plane' },
      hints: [L('Two shots make two circles. Set the sun clock before plotting each one. Longyearbyen’s bearing says which crossing.', 'Two shots make two circles. Set the sun clock before plotting each one.', 'Two shots make two circles. Set the sun clock before plotting each one. No station can help, but only one of the two crossings is anywhere near the ice.')],
      pick: L('on Longyearbyen’s line', 'that Dikson points at', 'in the Arctic'),
      view: { center: [60, 80], zoom: 1.5 },
      grade: [150, 450],
      script: lines(
        narrator(`A lead is a crack in sea ice wide enough to lose a tent in. One opened under Himadri camp early this morning. In the night the wind had swung round and taken the ice ${went}, faster than before.`),
        say('voice', 'HIMADRI', 'We are on the small half. Tsering saved the radio and the sextant. I saved the mango pickle. A helicopter can reach us from the icebreaker, once, if it knows where to go.'),
        say('voice', 'HIMADRI', `Tsering has lent me her watch. Two shots. At 06:00 GMT the sun was ${x1.s} degrees up. At 12:00 GMT, ${x2.s}.`, x1.m, x2.m),
        A ? say('station', 'LONGYEARBYEN', `We have him today, faintly. Bearing ${bL.s}.`, bL.m) : say('station', 'LONGYEARBYEN', 'Nothing from us today. We cannot hear him from here.'),
        V ? say('station', 'DIKSON', 'We have something. It is faint. Too faint for a bearing. I am sorry.') : say('station', 'DIKSON', `We have something. It is faint. Bearing ${bD.s}, but it could be ten degrees out either way.`, bD.m),
        narrator(L('Two circles, one clean line and one vague one. It will have to do.', 'Two circles and one vague line. It will have to do.', 'Two circles and nothing else. They cross in two places, and only one of them has any ice on it. It will have to do.')),
      ),
      outcome: {
        fix: 'The helicopter flies straight to them. Anand is on the radio from the icebreaker within the hour, asking if anyone has heard from his sister.',
        near: 'The helicopter reaches your position, sees nothing, and is turning for home when Tsering gets a smoke flare lit.',
        lost: 'The helicopter comes back empty and cannot fly again until the fog lifts. Two days later the icebreaker itself finds them, cold and extremely polite about it.',
      },
    });
  }

  // =================================================================== THE NUMBERS
  const numbers: Chapter[] = [];
  {
    const bs = [LIS, PBL, LYR].map((s) => mb(s, GHOST));
    numbers.push({
      n: 1,
      title: 'Probably nothing',
      day: utc(6, 27),
      dateLabel: '27 June · a quiet night',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      lesson: L(
        'Nobody is going to read you the bearings this time. They are in your <b>notebook</b> (press N), under pinned radio traffic. A finished case can also be read again from its ending screen.',
        'Nobody is going to read you the bearings this time. They are in your <b>notebook</b> (press N), under pinned radio traffic. A finished case can also be read again from its ending screen.',
        'Nobody is going to read you the bearings this time. If you pinned them, they are in your <b>notebook</b> (press N). If you did not, a finished case can be read again from its ending screen.',
      ),
      places: [LIS, PBL, LYR],
      truth: GHOST,
      craft: 'mast',
      fixName: 'The voice',
      hints: ['Three stations each gave you a bearing on the voice, in three different cases. They are in your notebook.'],
      view: { center: [60, 30], zoom: 2.2 },
      grade: [200, 600],
      script: lines(
        narrator('Everyone is home, or on a ship going there. For the first night in ten days nobody needs you. You should sleep.'),
        narrator('Instead you sit with the receiver on, and underneath the static, there it is again.'),
        say('ghost', 'UNKNOWN', `${chant(KESTREL_STORM)} ${chant(MARG_2)}`),
        narrator('A voice reading numbers. You have been told about it three times, by three different stations, on three different nights. Each of them gave you a bearing. Each of them said it was probably nothing.'),
        // The three bearings are not said here: the marks are for the hint and the checker only.
        { who: 'narrator', text: 'Lisbon, when Hornbill was over the desert. Andaman Radio, when the Coral Star was adrift. Longyearbyen, on Anand’s first night.', marks: bs.map((b) => ({ ...b.m, show: '' })) },
        you('Three bearings is a position.'),
      ),
      outcome: {
        fix: 'A coral atoll in the Lakshadweep Sea. A wireless station that closed in 1994. You key the microphone and say, to nobody: "I know where you are." The numbers stop.',
        near: 'Somewhere off the Kerala coast. Close enough that when you say so on the air, the numbers stop mid-count.',
        lost: 'You say a position on the air. The numbers pause, as if someone were amused, and carry on. Then a new sequence starts: a correction.',
      },
    });
  }
  {
    const day = utc(6, 28);
    const rise = sunClue(day, HOME, 'rise');
    const voice = pl('ghost', 'The voice', GHOST);
    const b = mb(voice, HOME);
    const tR = mt(rise);
    numbers.push({
      n: 2,
      title: 'Night shift',
      recap: {
        fix: 'You found the voice. You said so on the air, and for a whole day there was no answer at all.',
        near: 'You nearly found the voice. You said so on the air, and for a whole day there was no answer at all.',
        lost: 'You did not find the voice, quite. It let you stew for a day before it answered.',
      },
      day,
      dateLabel: '28 June · dawn',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      places: [voice, LIS, PBL],
      truth: HOME,
      needsHome: true,
      craft: 'home',
      fixName: 'You',
      hints: ['Her bearing is from “The voice”. Then your own sunrise.'],
      view: { center: destination(GHOST, bearing(GHOST, HOME), distanceKm(GHOST, HOME) / 2), zoom: 1.7 },
      // A bearing rounded to a whole degree is a wide thing by the time it has crossed an ocean.
      grade: [340, 750],
      script: lines(
        narrator('The voice, when it finally speaks in sentences, is a woman’s, dry and unhurried.'),
        say('ghost', 'SHANTA', `${cap(posWords(KESTREL_STORM))}. ${cap(posWords(MARG_2))}. Those were my numbers. Do you recognise them?`),
        narrator('You do. The first is where Hornbill met the storm. The second is where the Coral Star went adrift. She has been listening to the same stations you have, and doing the same sums.'),
        say('ghost', 'SHANTA', 'I kept this station for the wireless service for thirty years. When they closed it I stayed, and I kept listening. I plot everyone you plot. I wanted to see if you were any good. You are, mostly.'),
        why && say('ghost', 'SHANTA', why.halima),
        you('Why not just help?'),
        say('ghost', 'SHANTA', `I am old, and all I had left to send was numbers. You were the only one who wrote them down. So: a last exercise. I have had a direction-finder on you since your first night. Your bearing from me is ${b.s}. And the sun came up at your window this morning at ${tR.s} GMT. I know, because you yawn on the air.`, b.m, tR.m),
        say('ghost', 'SHANTA', 'You have found everyone else. I know exactly where you are. Now prove that you do. No looking out of the window: a bearing and a sunrise, like anyone else. Find yourself.'),
        narrator('She is not asking. She is setting an exam, and the answer is your own chair.'),
      ),
      outcome: {
        fix: `${home.reveal} You put the pin on your own roof. "There you are," Shanta says. "Same time tomorrow, night shift."`,
        near: 'You miss your own island by a few hundred kilometres. Shanta laughs for some time. "You can find a drifting boat in the Arabian Sea but not your own chair. Same time tomorrow."',
        lost: '"That," Shanta says, "is not where you are. I worry about you. Look out of the window, then look at the map. Same time tomorrow."',
      },
    });
  }

  // =================================================================== MARIGOLD
  // After The Numbers, Shanta's island is part of your network.
  const ISLAND = st('isl', 'Shanta’s atoll', GHOST[0], GHOST[1]);
  const CPT = st('cpt', 'Cape Town', 18.42, -33.92);
  const HOB = st('hob', 'Hobart', 147.33, -42.88);
  const halcyon: Chapter[] = [];
  const h = own('halcyon');
  const WINDS = [{ from: [28, -33] as LngLat, to: [112, -41] as LngLat, name: 'high westerly winds' }];
  {
    const truth: LngLat = h([40, -30], [44, -32], [42, -29.5]);
    const day = utc(7, 3);
    const bS = mb(ISLAND, truth);
    const bC = mb(CPT, truth);
    const x = mx(day, 420, truth);
    halcyon.push({
      n: 1,
      title: 'Thin air',
      day,
      dateLabel: '3 July · 31,000 metres',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      lesson: 'Shanta’s atoll is a <b>station</b> now. Every person you find makes the next one easier.',
      places: [ISLAND, CPT, PER],
      truth,
      fixName: 'Marigold, first night',
      seconds: 420,
      winds: WINDS,
      hints: [L('Two stations, two bearings.', 'Two stations, two bearings.', 'One bearing, and one sun shot from this morning. Set the sun clock to the time of the shot before you plot it.')],
      pick: V ? 'out over the sea, south of Madagascar' : undefined,
      view: { center: [45, -15], zoom: 2.5 },
      // Two bearings, each rounded to a degree, from five thousand kilometres away.
      grade: [230, 550],
      script: lines(
        narrator('Shanta calls at the usual hour. She does not say hello. She has never said hello.'),
        say('ghost', 'SHANTA', 'I have one for you. He is very high up and very calm, which worries me.'),
        say('voice', 'MARIGOLD', 'Good evening. This is Kabir, balloon Marigold, solo, a week out of Hyderabad and going round the world the slow way. The high winds have carried me south-west, out over the sea. Something has killed my navigation computer and I cannot find what. I can see the curve of the Earth. I cannot see where on it I am.'),
        say('ghost', 'SHANTA', `His bearing from my atoll is ${bS.s}.`, bS.m),
        V ? say('station', 'CAPE TOWN', 'Something there, but too faint to swing the antenna on. Is that Shanta? We thought she was a rumour.') : say('station', 'CAPE TOWN', `Bearing ${bC.s}. Is that Shanta? We thought she was a rumour.`, bC.m),
        V && say('voice', 'MARIGOLD', `I can offer one thing. I shot the sun this morning, while it was still climbing. At 07:00 GMT it stood ${x.s} degrees above the horizon. The winds dropped away after that, and I have hardly moved since.`, x.m),
      ),
      outcome: {
        fix: '"South of Madagascar, more or less," Kabir says, pleased. "I had hoped so. The high winds should carry me east from here. Should."',
        near: 'Near enough for a man who cannot steer. He thanks you gravely and returns to watching the stars.',
        lost: '"I do not think so," Kabir says. "I would be able to see Kilimanjaro, and I cannot." Shanta sighs audibly.',
      },
    });
  }
  {
    const truth: LngLat = h([75, -38], [70, -36], [80, -39.5]);
    const day = utc(7, 5);
    // Local noon: the minute the sun stands on his meridian.
    const noon = noonAt(day, truth[0]);
    const x = mx(day, noon, truth);
    const shown = V ? hhmm(noon + 330) : hhmm(noon);
    const n: Mark = { show: shown, k: 'n', minute: noon };
    halcyon.push({
      n: 2,
      title: 'High noon',
      day,
      dateLabel: '5 July · high noon',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      lesson: 'At local noon the sun is <b>due north</b> (or due south) of you. So you are on the sextant circle, directly below the sun clock’s bright dot.',
      places: [ISLAND, CPT, PER],
      recap: {
        fix: 'Two days on the high winds. Kabir has been reading you poetry at what he says is dawn.',
        near: 'Two days on the high winds. Kabir has stopped asking whether you are sure.',
        lost: 'Two days on the high winds. Kabir found Madagascar himself, by looking down, and has been tactful about it.',
      },
      truth,
      fixName: 'Marigold, at noon',
      seconds: 420,
      winds: WINDS,
      hints: [L('At noon the sun is due north of him: he is straight below the bright dot on the map, on the sextant circle.', 'At noon the sun is due north of him: he is straight below the bright dot on the map, on the sextant circle.', 'His watch is on Hyderabad time: take five and a half hours off for GMT. At noon the sun is due north of him, so he is straight below the bright dot, on the sextant circle.')],
      pick: 'due south of the bright dot',
      view: { center: [75, -15], zoom: 2.4 },
      grade: [150, 450],
      script: lines(
        narrator('He is too far east for Cape Town. Perth has thunderstorms and hears nothing. Even Shanta has only a whisper.'),
        say('ghost', 'SHANTA', 'I cannot give you a bearing I would put my name to. You will have to do this the way sailors did it for three hundred years.'),
        say('voice', 'MARIGOLD', 'I have been watching the sun climb all morning. It has just stopped climbing. That is noon, here, wherever here is.'),
        V
          ? say('voice', 'MARIGOLD', `At its highest it stood ${x.s} degrees above the horizon, due north of me. My watch read ${shown}. It is still on Hyderabad time, five and a half hours ahead of GMT.`, x.m, n)
          : say('voice', 'MARIGOLD', `At its highest it stood ${x.s} degrees above the horizon, due north of me. The time was ${shown} GMT.`, x.m, n),
        narrator('One shot. But a shot at noon is worth two: it tells you how far he is from the spot under the sun, and that the sun is exactly north.'),
      ),
      outcome: {
        fix: 'You give him a latitude and a longitude from a single look at the sun. "Shanta says you have just reinvented how sailors found themselves for three hundred years," Kabir reports. "She says it only took you three weeks."',
        near: 'Your longitude is good and your latitude is not, or the other way round. Kabir splits the difference with a guess of his own.',
        lost: '"That would put the sun to my south," Kabir says gently. "I assure you it is to my north."',
      },
    });
  }
  {
    const truth: LngLat = h([128, -41], [124, -40], [132, -42]);
    const day = utc(7, 8);
    const set = sunClue(day, truth, 'set');
    const x = mx(day, 60, truth);
    const tS = mt(set);
    const bH = A ? mb(HOB, truth) : mb(HOB, truth, 3, 4);
    halcyon.push({
      n: 3,
      title: 'Descent',
      day,
      dateLabel: '8 July · coming down',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      places: [PER, HOB, ISLAND],
      recap: {
        fix: 'The balloon has a tear in it. Kabir mentions this the way other people mention rain.',
        near: 'The balloon has a tear in it. Kabir mentions this the way other people mention rain.',
        lost: 'The balloon has a tear in it. Kabir has been navigating by his own sums since noon on the fifth, and says they are holding up.',
      },
      truth,
      fixName: 'Marigold, in the sea',
      seconds: 240,
      weather: [{ at: [125.5, -39.2], km: 560, name: 'Cloud' }],
      rescue: { from: destination(truth, 330, 190), craft: 'boat' },
      hints: [L('A morning shot, a sunset and a clean bearing. Set the sun clock for each of the first two in turn.', 'A morning shot and a sunset. Set the sun clock for each in turn. Hobart’s bearing is only a rough check.', 'A morning shot and a sunset, and no station. Set the sun clock for each in turn.')],
      pick: 'south of Australia',
      view: { center: [128, -30], zoom: 2.7 },
      grade: [130, 420],
      script: lines(
        say('voice', 'MARIGOLD', 'I am losing helium and therefore altitude. I will be in the sea within the hour. I should like someone to know which sea.'),
        say('voice', 'MARIGOLD', `Earlier today, at 01:00 GMT, I shot the sun at ${x.s} degrees. The wind dropped after that and I have hardly moved, but I have not been able to shoot the sun since. I am sinking through cloud.`, x.m),
        L(
          say('station', 'HOBART', `We have him, and for once it is a clean signal. Bearing ${bH.s}.`, bH.m),
          say('station', 'HOBART', `We have him. Bearing ${bH.s}, plus or minus four. It is a poor night for it.`, bH.m),
          say('station', 'HOBART', 'We cannot hear him at all. It is a poor night for it.'),
        ),
        say('voice', 'MARIGOLD', `Below the cloud now. The sun is setting. ${tS.s} GMT. It is really very beautiful.`, tS.m),
        say('ghost', 'SHANTA', L('A morning shot, a bearing and a sunset. I have found people with less. So have you.', 'A morning shot, a bad bearing and a sunset. I have found people with less. So have you.', 'A morning shot and a sunset. I have found people with less. So have you.')),
      ),
      outcome: {
        fix: 'A fishing boat working far south of the Great Australian Bight has him aboard before the capsule finishes sinking. He asks them to save the sextant first.',
        near: 'The boats work a search line through the night and find him at first light, sitting on the capsule, reading.',
        lost: 'The boats search the wrong stretch of ocean. A patrol aircraft finds him the next afternoon. He waves.',
      },
    });
  }

  // =================================================================== THE MAGPIE
  const lamp: Chapter[] = [];
  const m = own('lamp');
  const STAR: Tool[] = [...ALL, 'star'];
  const MBA = pl('mba', 'Mombasa', [39.67, -4.05]);
  const LAMP_1: LngLat = m([50.8, 6.4], [52.0, 8.0], [49.9, 5.0]);
  // Three lagoons she could have put down in: Socotra, Abd al Kuri, Masirah.
  const LAGOON: LngLat = m([54.0, 12.6], [52.2, 12.2], [58.8, 20.4]);
  {
    const day = utc(7, 14);
    const now = 19 * 60 + 30;
    const p = mp(LAMP_1[1]);
    const bC = mb(CPT, LAMP_1);
    const bM = mb(BOM, LAMP_1);
    const dep = now - Math.round((distanceKm(MBA.at, LAMP_1) / 250) * 60);
    lamp.push({
      n: 1,
      title: 'A borrowed lamp',
      day,
      dateLabel: '14 July · 19:30 GMT',
      tools: STAR,
      lesson: 'The <b>Pole Star</b> sits over the North Pole. Its height above the horizon is how far north you are: six degrees up means six degrees north. One reading gives a line straight across the map.',
      places: [CPT, BOM, ISLAND, MBA],
      scene: 'cockpit',
      truth: LAMP_1,
      fixName: 'The Magpie, first night',
      seconds: 360,
      hints: [L('The Pole Star gives a line across the map. Each station gives a line of its own.', 'The Pole Star gives a line across the map. Cape Town gives a second line.', 'The Pole Star gives a line across the map. From when she left Mombasa to now is a length of time. Multiply it by her speed and draw the distance as a ring round Mombasa.')],
      pick: V ? 'over the sea, north-east of Mombasa' : undefined,
      view: { center: [48, 2], zoom: 2.6 },
      grade: [200, 550],
      script: lines(
        narrator('Shanta calls early. She sounds, for the first time since you have known her, entertained.'),
        say('ghost', 'SHANTA', 'Somebody has taken the lens out of a lighthouse museum in Mombasa. Two metres of cut glass, in a crate. They are flying it north in a red seaplane, and they are talking about it on our frequency.'),
        say('voice', 'MAGPIE', 'Good evening, coast guard! This is the Magpie. Yes, I have your lamp. No, you may not have it back. It is a lovely night up here, and you will never find me.'),
        say('station', 'COAST GUARD', 'This is Rohan, coast guard ship Sandpiper. Night shift, they tell me you find people who want to be found. This one does not. Can you do it anyway?'),
        you('Keep her talking.'),
        say('voice', 'MAGPIE', `I do not even need your satellites. The Pole Star is sitting ${p.s} degrees above the sea, ahead of my left wing, and that is all the navigation a person needs.`, p.m),
        V && say('voice', 'MAGPIE', `I left Mombasa at ${hhmm(dep)} GMT, it is 19:30 now, and I have held 250 kilometres an hour ever since. Catch that in a boat.`, mr(MBA, ((now - dep) / 60) * 250, '250 kilometres an hour')),
        V ? say('station', 'CAPE TOWN', 'Cape Town. She is too far up the coast for us tonight. Sorry.') : say('station', 'CAPE TOWN', `Cape Town. We have your seaplane. Bearing ${bC.s}.`, bC.m),
        A && say('station', 'MUMBAI', `Mumbai has her too. Bearing ${bM.s}.`, bM.m),
        narrator('She has just told you how far north she is. She does not seem to know that she has.'),
      ),
      outcome: {
        fix: 'Rohan plots it and whistles. "Off the Horn of Africa and going north. I am a day behind her, but I am coming." On the radio, the Magpie is singing.',
        near: 'Close enough to know which sea she is over. Rohan turns the ship north and hopes.',
        lost: 'Rohan sends a patrol plane to your position. It finds a boat full of dried fish and some very confused sailors.',
      },
    });
  }
  {
    const day = utc(7, 15);
    const last = pl('m1', 'The Magpie, first night', LAMP_1);
    const set = sunClue(day, LAGOON, 'set');
    const km = Math.round(distanceKm(LAMP_1, LAGOON));
    // She tells exactly one lie in every call. Which one it is moves with the route.
    const lie = m('sun', 'ring', 'star');
    // How far out each lie is. Chosen so that believing it never makes a second tidy answer (tools/check/clues.ts proves it).
    const OFF = { sun: -48, ring: 1800, star: 13 };
    const tS = mt(lie === 'sun' ? set + OFF.sun : set);
    const ring = mr(last, lie === 'ring' ? km + OFF.ring : km, `${lie === 'ring' ? km + OFF.ring : km} kilometres`);
    const p = mp(lie === 'star' ? LAGOON[1] + OFF.star : LAGOON[1]);
    const x = mx(day, 720, LAGOON);
    const bC = mb(CPT, LAGOON);
    const bS = mb(ISLAND, LAGOON);
    const fib = (mark: Mark, is: boolean): Mark => (is ? { ...mark, lie: true } : mark);
    lamp.push({
      n: 2,
      title: 'One lie',
      recap: {
        fix: 'The Magpie flew on through the night with the coast guard a long way behind her, and did not sound worried.',
        near: 'The Magpie flew on through the night. Rohan thinks he is a day behind her. She thinks it is two.',
        lost: 'The Magpie flew on through the night, laughing. Rohan has stopped passing on what she says about your navigation.',
      },
      day,
      dateLabel: '15 July · after sunset',
      tools: STAR,
      lesson: 'Not every clue is true. Plot them all. The true ones will meet in one place, and the lie will be off on its own.',
      places: [last, CPT, ISLAND, BOM],
      scene: 'sea',
      truth: LAGOON,
      fixName: 'The Magpie’s lagoon',
      seconds: 360,
      hints: ['Plot every clue, hers and any station bearing. The lines that are true cross at one place. One line will miss it by a long way.'],
      view: { center: [56, 12], zoom: 2.9 },
      grade: [150, 450],
      script: lines(
        narrator('By morning the Magpie has landed somewhere to refuel. By evening she is bored, and back on the air.'),
        say('ghost', 'SHANTA', 'I have been listening to her all day. Whenever she says where she is, exactly one thing in it is a lie. Never none, never two. I think it is a rule she has made for herself.'),
        say('voice', 'MAGPIE', V ? 'Coast guard, I am sitting in a lagoon with my feet in the water and your lamp beside me. Shall I tell you where? I shall tell you four things.' : 'Coast guard, I am sitting in a lagoon with my feet in the water and your lamp beside me. Shall I tell you where? I shall tell you three things.'),
        say('voice', 'MAGPIE', `One. I have flown ${ring.show} from where I was when I first called you last night.`, fib(ring, lie === 'ring')),
        say('voice', 'MAGPIE', `Two. The sun went into the sea at ${tS.s} GMT. I watched it go.`, fib(tS.m, lie === 'sun')),
        say('voice', 'MAGPIE', `Three. The Pole Star is up already, ${p.s} degrees above the water.`, fib(p.m, lie === 'star')),
        V && say('voice', 'MAGPIE', `Four. At 12:00 GMT the sun stood ${x.s} degrees up. I had nothing better to do than measure it.`, x.m),
        V ? say('station', 'CAPE TOWN', 'Cape Town. Nothing tonight. You are on your own with her.') : say('station', 'CAPE TOWN', `Cape Town. Bearing ${bC.s}. We would not lie to you.`, bC.m),
        A && say('ghost', 'SHANTA', `Her bearing from my atoll is ${bS.s}. I do not lie either. I cannot be bothered.`, bS.m),
        narrator('Plot everything she said. The truth will agree with itself.'),
      ),
      outcome: {
        fix: 'A fisherman on the beach confirms it by radio: a red seaplane, a very large crate, and a pilot who paid for her fuel in chocolate. Rohan is closing.',
        near: 'Right stretch of coast, wrong beach. By the time the patrol plane finds the lagoon she has gone, but the fishermen saw her leave.',
        lost: 'You believed the lie. The patrol plane circles an empty sea while the Magpie reads the shipping forecast aloud in a silly voice.',
      },
    });
  }
  {
    const day = utc(7, 16);
    const lagoon = pl('lagoon', 'The Magpie’s lagoon', LAGOON);
    const dep = 14 * 60 + 10;
    const meet = 19 * 60;
    const km = Math.round(((meet - dep) / 60) * 250);
    const hdg = brg(LAGOON, GHOST);
    const truth = destination(LAGOON, +hdg, km);
    const cgs = destination(truth, 200, 140);
    const line = (show: string): Mark => ({ show, k: 'b', from: lagoon.id, deg: +hdg });
    const ring = mr(lagoon, km, '250 kilometres an hour');
    lamp.push({
      n: 3,
      title: 'Head her off',
      recap: {
        fix: 'The fishermen at the lagoon watched her take off. One of them looked at his watch, which is the most useful thing anyone has done all week.',
        near: 'The fishermen at the lagoon watched her take off. One of them looked at his watch, which is the most useful thing anyone has done all week.',
        lost: 'The patrol plane found the right lagoon in the end, a day late. The fishermen there watched her take off, and one of them looked at his watch.',
      },
      day,
      dateLabel: '16 July · night',
      tools: STAR,
      lesson: 'This time the answer is not where she is. It is where she <b>will be</b> when the ship gets there: speed × time from where she started, along the way she is heading.',
      places: [lagoon, ISLAND, pl('cg', 'Coast guard ship Sandpiper', cgs), BOM],
      scene: 'cockpit',
      truth,
      fixName: 'Where the ship met the Magpie',
      seconds: 240,
      rescue: { from: cgs, craft: 'boat' },
      // If the coast guard is in the wrong sea, she flies on to where she was always going.
      onward: GHOST,
      hints: [L('By then she will have been flying for four hours and fifty minutes. Multiply that by her speed and draw the distance as a ring round the lagoon. Her heading is a line from it.', 'From when she left to when the ship can be there is a length of time. Multiply it by her speed and draw the distance as a ring round the lagoon. Her heading is a line from it.', 'Nobody saw her heading, but Shanta has told you where she is going. Use Measure to read the bearing from the lagoon to that place. Then multiply time by speed and draw the distance as a ring.')],
      pick: 'between the lagoon and Shanta’s atoll',
      view: { center: [64, 14], zoom: 3 },
      grade: [120, 380],
      script: lines(
        narrator('Rohan gambled yesterday that she would turn east, and has been sailing that way ever since. For once the coast guard is ahead of her.'),
        A && say('station', 'COAST GUARD', `She left the lagoon at ${hhmm(dep)} GMT and turned onto a heading of ${hdg}. That seaplane makes 250 kilometres an hour and not one more.`, line(hdg), ring),
        A && say('station', 'COAST GUARD', `I can have my ship in place by ${hhmm(meet)} GMT. By then she will have been flying four hours and fifty minutes. Tell me where she will be, not where she is now.`),
        !A && L(undefined,
          say('station', 'COAST GUARD', `She left the lagoon at ${hhmm(dep)} GMT and turned onto a heading of ${hdg}. That seaplane makes 250 kilometres an hour and not one more. I can have my ship in place by ${hhmm(meet)} GMT. Tell me where she will be then, not where she is now.`, line(hdg), ring),
          say('station', 'COAST GUARD', `She left the lagoon at ${hhmm(dep)} GMT. The fishermen saw her go, but not which way she turned once she was up. That seaplane makes 250 kilometres an hour and not one more. I can have my ship in place by ${hhmm(meet)} GMT. Tell me where she will be then, not where she is now.`, ring),
        ),
        V
          ? say('ghost', 'SHANTA', 'I know which way she turned. That lens was cut for one lighthouse: the one on my atoll. They took it away when the station closed. She is flying it straight back to my atoll.', line('straight back to my atoll'))
          : say('ghost', 'SHANTA', 'That heading runs straight to my atoll. The lens was cut for the lighthouse here. They took it away when the station closed. I did not ask anyone to bring it back.'),
        say('voice', 'MAGPIE', 'You are very quiet tonight, coast guard. I do hope nobody is doing sums.'),
        narrator(V ? 'A start, a destination, a speed and a time. Mark where the line runs out.' : 'A start, a direction, a speed and a time. Mark where the line runs out.'),
      ),
      outcome: {
        fix: 'The ship is sitting across her path with every light on when she comes over the horizon. A pause on the radio. "Oh, well done," says the Magpie, and lands beside it.',
        near: 'The ship is forty kilometres off her line. She sees its lights, laughs, and then, to everyone’s surprise, turns towards it and lands.',
        lost: 'The ship waits in the wrong sea. She flies on to the atoll alone, and Shanta, who has never once asked you for anything, asks Rohan to come slowly.',
      },
    });
  }

  // =================================================================== THREE LIGHTS
  const meet: Chapter[] = [];
  const r = own('meet');
  // One night, one patch of sea. Everything is laid out from the place they will all meet.
  const MEET: LngLat = r([86.5, 11.0], [87.5, 12.5], [86.0, 9.5]);
  const TERN = destination(MEET, 120, 50);
  const BANYAN = destination(MEET, 330, 140);
  const DOCTOR = destination(MEET, 250, 230);
  const MAA = pl('maa', 'Chennai', [80.27, 13.08]);
  const TRR = pl('trr', 'Trincomalee', [81.23, 8.57]);
  const MEET_DAY = utc(7, 21);
  {
    const set = sunClue(MEET_DAY, TERN, 'set');
    const tS = mt(set);
    const bP = mb(PBL, TERN);
    const bK = mb(COK, TERN);
    const x = mx(MEET_DAY, 360, TERN);
    meet.push({
      n: 1,
      title: 'The Tern',
      day: MEET_DAY,
      dateLabel: '21 July · sunset',
      tools: STAR,
      places: [PBL, COK, MAA],
      scene: 'sea',
      truth: TERN,
      fixName: 'Yacht Tern',
      seconds: 360,
      hints: [L('Two bearings and a sunset: three lines that should all meet.', 'One bearing and one sunset: plot both, and mark where they cross.', 'No station can help. A midday sun shot is a circle, and the sunset is a line. Set the sun clock for each in turn.')],
      pick: V ? 'in the Bay of Bengal, west of the Andamans' : undefined,
      view: { center: [86, 11], zoom: 3.6 },
      grade: [120, 380],
      script: lines(
        narrator('A bad night starts quietly. A small voice, a long way out in the Bay of Bengal.'),
        say('voice', 'TERN', 'This is the yacht Tern, two aboard, out of the Andamans for Chennai. My name is Ishaan. My sister Diya has a pain low on her right side and a fever, and it is getting worse by the hour. We lost the top of the mast in a squall last week, and the GPS antenna went with it. We need a doctor, and I cannot tell one where to come.'),
        V ? say('station', 'ANDAMAN RADIO', 'Anjali, Andaman Radio. We can hear the Tern, but our direction-finder is down for repair. Of all the nights.') : say('station', 'ANDAMAN RADIO', `Anjali, Andaman Radio. We have the Tern. Bearing ${bP.s}.`, bP.m),
        A && say('station', 'KOCHI', `Kochi hears her, faintly. Bearing ${bK.s}.`, bK.m),
        V
          ? say('voice', 'TERN', `The sun has just gone under. ${tS.s} GMT. I took a sun shot at midday. I needed something to do with my hands. At 06:00 GMT it stood ${x.s} degrees up. We have not moved since: there is no wind at all. Is that any use to you?`, tS.m, x.m)
          : say('voice', 'TERN', `The sun has just gone under. ${tS.s} GMT. Is that any use to you?`, tS.m),
        you('It is all the use in the world, Tern.'),
        narrator('First, find the patient.'),
      ),
      outcome: {
        fix: 'You have the Tern to within a pencil point. Now Diya needs a doctor, and the doctor is somewhere over the same sea.',
        near: 'You have the Tern, roughly. Roughly will not do for long. Now Diya needs a doctor.',
        lost: 'That is not where the Tern is. An airliner high overhead hears her too, and its bearing gives Anjali a better position. There is no time to feel bad about it.',
      },
    });
  }
  {
    // To the nearest five minutes: nobody reads a watch closer than that in the back of a seaplane.
    const out = Math.round((distanceKm(MAA.at, DOCTOR) / 230) * 12) * 5;
    const ring = mr(MAA, (out / 60) * 230, '230 kilometres an hour');
    const bP = mb(PBL, DOCTOR);
    const bK = mb(COK, DOCTOR);
    const p = mp(+DOCTOR[1].toFixed(1));
    meet.push({
      n: 2,
      title: 'The doctor',
      day: MEET_DAY,
      dateLabel: '21 July · dark',
      tools: STAR,
      places: [MAA, PBL, COK, pl('tern', 'Yacht Tern', TERN)],
      scene: 'cockpit',
      craft: 'plane',
      truth: DOCTOR,
      fixName: 'The doctor’s seaplane',
      seconds: 360,
      hints: [L('Time × speed is a ring round Chennai. Each station gives a line.', 'Time × speed is a ring round Chennai. Andaman Radio gives a line.', 'Time × speed is a ring round Chennai. The Pole Star gives a line straight across the map.')],
      pick: 'east of Chennai, over the sea',
      view: { center: [85, 11.5], zoom: 3.6 },
      grade: [120, 340],
      script: lines(
        narrator('Anjali has found a doctor. Finding the doctor’s plane is another matter.'),
        say('voice', 'DOCTOR', `This is Doctor Nila, in the back of a seaplane out of Chennai with a surgical kit on my knees. The pilot says we have been flying for ${spell(out)} at 230 kilometres an hour, above solid cloud. He also says he does not believe his compass. Where are we?`, ring),
        V ? say('station', 'ANDAMAN RADIO', 'Still no direction-finder. I am sorry, Doctor.') : say('station', 'ANDAMAN RADIO', `We have the seaplane. Bearing ${bP.s}.`, bP.m),
        A && say('station', 'KOCHI', `Kochi has the seaplane too. Bearing ${bK.s}.`, bK.m),
        V && say('voice', 'DOCTOR', `One thing more. Up here above the cloud the pilot can see the Pole Star. He says it is ${p.s} degrees up. He seems pleased with himself.`, p.m),
      ),
      outcome: {
        fix: 'The pilot takes your position without a word and corrects his chart. "He has gone very quiet," the doctor says. "I think that means you were right."',
        near: 'Near enough that the pilot stops arguing with his compass and starts arguing with you.',
        lost: 'The doctor passes your position forward. There is a pause. "He says no," she reports. "He does not trust his compass, but he trusts that even less."',
      },
    });
  }
  {
    const out = Math.round((distanceKm(TRR.at, BANYAN) / 28) * 6) * 10;
    const ring = mr(TRR, (out / 60) * 28, '28 kilometres an hour');
    const p = mp(+BANYAN[1].toFixed(1));
    const bP = V ? mb(PBL, BANYAN, 1.5, 3) : mb(PBL, BANYAN);
    meet.push({
      n: 3,
      title: 'The Banyan',
      day: MEET_DAY,
      dateLabel: '21 July · late',
      tools: STAR,
      places: [TRR, PBL, pl('tern', 'Yacht Tern', TERN), pl('doc', 'The doctor’s seaplane', DOCTOR)],
      scene: 'sea',
      truth: BANYAN,
      fixName: 'Freighter Banyan',
      seconds: 360,
      hints: [L('Time × speed is a ring round Trincomalee. The Pole Star and Andaman Radio each give a line.', 'Time × speed is a ring round Trincomalee. The Pole Star gives a line straight across the map.', 'Time × speed is a ring round Trincomalee. There are no stars tonight: the rough bearing is the other line.')],
      pick: 'north-east of Trincomalee, out in the bay',
      view: { center: [85, 11.5], zoom: 3.6 },
      grade: [120, 380],
      script: lines(
        narrator('Even if the seaplane found the yacht, nobody can operate on a chart table. There has to be a ship. Anjali has found one of those too.'),
        say('voice', 'BANYAN', `Freighter Banyan, out of Trincomalee for Yangon. This is Arun, the mate. We have a sick bay, a steady deck and a cook who used to be a nurse. We also have a navigation set that died at supper. We are ${spell(out)} out of Trincomalee at 28 kilometres an hour, heading north-east.`, ring),
        V ? say('voice', 'BANYAN', 'I would give you a star, but the cloud has come down. There is not one to be had.') : say('voice', 'BANYAN', `And the Pole Star is ${p.s} degrees up, by the second mate’s sextant. He is very proud of that sextant.`, p.m),
        A && say('station', 'ANDAMAN RADIO', `Anjali again. We have the Banyan. Bearing ${bP.s}.`, bP.m),
        V && say('station', 'ANDAMAN RADIO', `Anjali again. The direction-finder is back, after a fashion. The Banyan is on ${bP.s}, give or take three degrees.`, bP.m),
      ),
      outcome: {
        fix: '"That is where I would have put us," Arun says. "I am glad one of us is sure."',
        near: 'Close enough for a ship that size. Arun says he will keep a lookout and a light on.',
        lost: 'Arun reads your position back slowly, the way you read back something you are not going to use.',
      },
    });
  }
  {
    const tern = pl('tern', 'Yacht Tern', TERN);
    const doc = pl('doc', 'The doctor’s seaplane', DOCTOR);
    const kav = pl('kav', 'Freighter Banyan', BANYAN);
    meet.push({
      n: 4,
      title: 'One patch of sea',
      day: MEET_DAY,
      dateLabel: '21 July · deep night',
      tools: STAR,
      lesson: 'Draw a <b>distance ring</b> for each of them: how far each can travel. Where all three rings meet is the only place they can all reach.',
      places: [tern, doc, kav, PBL],
      scene: 'sea',
      truth: MEET,
      fixName: 'Where the three met',
      seconds: 300,
      // Each sets out for the mark and stops when its fuel or its time runs out.
      converge: [{ from: TERN, craft: 'boat', km: 50 }, { from: DOCTOR, craft: 'plane', km: 230 }, { from: BANYAN, craft: 'boat', km: 140 }],
      hints: [L('Three distances, three rings: one round each of them.', 'Three rings, one round each of them. Time × speed for the two boats.', 'Three rings, one round each of them. Time × speed for all three.')],
      view: { center: [86, 11], zoom: 4.4 },
      grade: [60, 200],
      script: lines(
        narrator('Three positions on the chart: a yacht with her sails down, a seaplane sitting on the water to save fuel, and a freighter with her engines stopped. None of them can reach either of the others. But each of them can move a little.'),
        A ? say('voice', 'TERN', 'There is not a breath of wind, and we have diesel for 50 kilometres. After that we are a raft.', mr(tern, 50, '50 kilometres')) : say('voice', 'TERN', 'There is not a breath of wind, and we have diesel for five hours at 10 kilometres an hour. After that we are a raft.', mr(tern, 50, 'five hours at 10 kilometres an hour')),
        V ? say('voice', 'DOCTOR', 'The pilot says we have fuel for one more hour at 230 kilometres an hour, and not a minute over.', mr(doc, 230, 'one more hour at 230 kilometres an hour')) : say('voice', 'DOCTOR', 'The pilot says we have fuel for 230 kilometres. He was firm about it.', mr(doc, 230, '230 kilometres')),
        A ? say('voice', 'BANYAN', 'The doctor wants Diya on a table within five hours. That gives us 140 kilometres of sailing.', mr(kav, 140, '140 kilometres')) : say('voice', 'BANYAN', 'The doctor wants Diya on a table within five hours. That gives us five hours at 28 kilometres an hour.', mr(kav, 140, 'five hours at 28 kilometres an hour')),
        you('Then there is exactly one place you can all be.'),
        narrator('Three rings. Find where they meet.'),
      ),
      outcome: {
        fix: 'The seaplane is already down and waiting, lights on, when the Banyan stops her engines in a patch of sea with nothing to recommend it. Twenty minutes later a yacht motors out of the dark. Diya is on the table inside the doctor’s five hours, with minutes to spare.',
        near: 'The seaplane lands with its fuel warning lit and waits for the others to find it. They do. The doctor operates an hour later than she wanted to, and says so.',
        lost: 'The place you chose is out of reach for one of them. The Banyan steams through the night to fetch the Tern herself, and the seaplane is towed in at dawn. Diya keeps her appendix until breakfast, which is cutting it fine.',
      },
    });
  }

  // =================================================================== THE PELICAN'S BELL
  const bottle: Chapter[] = [];
  const w = own('bottle');
  // Three reefs with no land on them, west of the islands. She is on one of them.
  const WRECK: LngLat = w([71.87, 12.3], [71.83, 11.9], [72.05, 11.2]);
  const FOUND = destination(WRECK, 150, 41 * 12);
  const back = brg(FOUND, WRECK);
  const toward = String((+back + 180) % 360).padStart(3, '0');
  const MNG = pl('mng', 'Mangaluru', [74.85, 12.87]);
  // Her noon position is on the straight run from Mangaluru to the reef, nine hours short of it.
  const NOON = destination(WRECK, bearing(WRECK, MNG.at), 144);
  const found = pl('ring', 'Where the lifebuoy was found', FOUND);
  const drift = (show: string): Mark => ({ show, k: 'b', from: found.id, deg: +back });
  {
    bottle.push({
      n: 1,
      title: 'Backwards',
      day: utc(8, 2),
      dateLabel: '2 August · a quiet night',
      tools: STAR,
      lesson: 'Things that drift can be run <b>backwards</b>. If the current carried it one way, it came from the opposite direction: add or take away 180.',
      places: [found, ISLAND, COK, MNG],
      scene: 'sea',
      truth: WRECK,
      fixName: 'Where the lifebuoy came from',
      hints: [L('Shanta has turned the direction round for you. Draw that line from where the lifebuoy was found. Forty-one days is 984 hours. Hours × speed is how far back along the line.', 'The current carried it one way, so it came from the opposite way: add 180. Draw that line from where the lifebuoy was found. Forty-one days is 984 hours. Hours × speed is how far back along the line.', 'It came from the opposite way to the current: add 180. Two stretches of days at two speeds: work out each distance and add them.')],
      view: { center: [73.5, 10.5], zoom: 4.2 },
      grade: [150, 450],
      script: lines(
        narrator('August. The monsoon has settled into steady rain, and the frequency has been quiet for a week. Then Latha calls. Latha does not call to chat.'),
        say('voice', 'CORAL STAR', 'Night shift. The Coral Star is back at sea with a new mast, counting whales. This morning we pulled something else out of the water. A cork lifebuoy, very old. The paint has nearly gone, but you can still read the name. Pelican.'),
        say('ghost', 'SHANTA', 'Say that name again.'),
        say('voice', 'CORAL STAR', 'Pelican.'),
        say('ghost', 'SHANTA', 'The Pelican was the mail boat for the islands. She struck a reef on the fourth of June, 1987, and went down in the night. All eleven aboard got off. I know, because I took the call. The charts of those reefs were kilometres out in those days, and they searched the wrong one. Nobody ever found the wreck. Her bell is still on it.'),
        say('voice', 'CORAL STAR', 'I have marked where we found it. Now, currents are my trade.'),
        V
          ? say('voice', 'CORAL STAR', `That cyclone in June is what tore it loose, forty-one days ago. The storm stirred only the surface. Underneath, the current here has run towards ${toward} degrees, south-east, the whole time. For the first twenty-one days at six tenths of a kilometre an hour, and for the twenty since at four tenths.`, drift(toward), mr(found, 494, 'six tenths of a kilometre an hour'))
          : say('voice', 'CORAL STAR', `That cyclone in June is what tore it loose, forty-one days ago. The storm stirred only the surface. Underneath, the current here has run towards ${toward} degrees, south-east, at a steady half a kilometre an hour the whole time.`, ...(A ? [] : [drift(toward)]), mr(found, 492, 'half a kilometre an hour')),
        A && say('ghost', 'SHANTA', `Towards ${toward}. So it came from ${back}.`, drift(back)),
        you('So I run the current backwards.'),
        narrator('For once you are not looking for where something is. You are looking for where it started.'),
      ),
      outcome: {
        fix: 'Your mark lands on a line of reefs west of the islands, the kind with no land on them at all. "That is the right water," Shanta says. "It is also three hundred square kilometres of it."',
        near: 'Somewhere west of the islands. "Near enough to know which reefs," Shanta says. "Not near enough to dive on."',
        lost: '"The Pelican never went there in her life," Shanta says. "Run it again. Backwards means backwards."',
      },
    });
  }
  {
    const day = new Date(Date.UTC(1987, 5, 4));
    const noon = noonAt(day, NOON[0]);
    const x = mx(day, noon, NOON);
    const shown = V ? hhmm(noon + 330) : hhmm(noon);
    const n: Mark = { show: shown, k: 'n', minute: noon };
    const bS = mb(ISLAND, NOON);
    bottle.push({
      n: 2,
      title: 'Noon, 1987',
      recap: {
        fix: 'Shanta is gone from the frequency for an hour. When she comes back there is the sound of paper.',
        near: 'Shanta is gone from the frequency for an hour. When she comes back there is the sound of paper.',
        lost: 'Shanta is gone from the frequency for an hour. When she comes back there is the sound of paper, and she does not mention your first try.',
      },
      day,
      dateLabel: '4 June 1987 · from the log',
      tools: STAR,
      lesson: 'The sun clock is set to <b>4 June 1987</b> for this chapter. At local noon the sun is due north of the ship: she is straight below the bright dot, on the sextant circle.',
      places: [ISLAND, MNG, COK],
      scene: 'sea',
      truth: NOON,
      fixName: 'The Pelican at noon, 1987',
      hints: [L('A noon shot: she is on the sextant circle, straight below the bright dot. Shanta’s own bearing is a second line.', 'A noon shot: she is on the sextant circle, straight below the bright dot.', 'The ship’s clock is on Indian time: take five and a half hours off for GMT. Then it is a noon shot: on the sextant circle, straight below the bright dot.')],
      pick: 'due south of the bright dot',
      view: { center: [73.5, 12], zoom: 4.2 },
      grade: [120, 400],
      script: lines(
        say('ghost', 'SHANTA', 'I kept every log. Here. The fourth of June, 1987. The Pelican left Mangaluru late the night before for the islands, and at noon her mate sent me his sun shot, as he did every day. He was a careful man.'),
        V
          ? say('ghost', 'SHANTA', `He wrote: sun at its highest, ${x.s} degrees above the horizon, due north of the ship, at ${shown} by the ship’s clock. The Pelican kept Indian time, five and a half hours ahead of GMT.`, x.m, n)
          : say('ghost', 'SHANTA', `He wrote: at ${shown} GMT the sun was at its highest, ${x.s} degrees above the horizon, due north of the ship.`, x.m, n),
        A && say('ghost', 'SHANTA', `And my own direction-finder had her on ${bS.s} at that hour. I wrote that down too.`, bS.m),
        you('That is where she was at noon. Not where she sank.'),
        say('ghost', 'SHANTA', 'No. But it is a place to start from.'),
      ),
      outcome: {
        fix: 'A point on the open sea, a night’s sailing out of Mangaluru. Thirty-nine years late, the Pelican’s noon position goes onto a chart.',
        near: 'Near enough to see the course she was on. Shanta reads you the mate’s figures again, slowly, in case it helps.',
        lost: '"He was a careful man," Shanta says. "You are making him look careless."',
      },
    });
  }
  {
    const noon = pl('noon', 'The Pelican at noon, 1987', NOON);
    const hdg = brg(NOON, WRECK);
    const head: Mark = { show: hdg, k: 'b', from: noon.id, deg: +hdg };
    bottle.push({
      n: 3,
      title: 'The bell',
      recap: {
        fix: 'One entry left in the log. Shanta reads it without any expression at all, which is how you know it matters.',
        near: 'One entry left in the log. Shanta reads it without any expression at all, which is how you know it matters.',
        lost: 'Shanta gives you the noon position herself, from the mate’s own working. One entry left in the log. She reads it without any expression at all.',
      },
      day: utc(8, 2),
      dateLabel: '2 August · the last entry',
      tools: STAR,
      places: [noon, found, ISLAND, MNG],
      scene: 'sea',
      truth: WRECK,
      fixName: 'The Pelican',
      hints: [L('Nine hours at sixteen is a ring round her noon position. Her heading is a line from it. Latha’s current line should pass through the same place.', 'Hours × speed is a ring round her noon position. Her heading is a line from it.', 'Hours × speed is a ring round her noon position. She held one course all day: the line from Mangaluru through her noon position carries on to where she struck.')],
      pick: 'west of her noon position, towards the islands',
      view: { center: [73, 11.5], zoom: 4.4 },
      grade: [60, 220],
      script: lines(
        V
          ? say('ghost', 'SHANTA', 'Her last call, nine hours after that noon shot. Pelican to station. We have struck a reef. Nine hours since our noon position, at 16 kilometres an hour, on the one course we have held since Mangaluru. Taking to the boats. That was the last of her.', mr(noon, 144, 'Nine hours since our noon position, at 16 kilometres an hour'), { show: 'the one course we have held since Mangaluru', k: 'b', from: MNG.id, deg: +brg(MNG.at, WRECK) })
          : say('ghost', 'SHANTA', `Her last call, nine hours after that noon shot. Pelican to station. We have struck a reef. Nine hours since our noon position, on a heading of ${hdg} at 16 kilometres an hour the whole way. Taking to the boats. That was the last of her.`, head, mr(noon, 144, A ? 'Nine hours since our noon position' : '16 kilometres an hour')),
        A && say('ghost', 'SHANTA', 'Nine hours at sixteen. A hundred and forty-four kilometres.'),
        A && say('voice', 'CORAL STAR', `And you still have my current. It runs back from the lifebuoy on ${back}, as before. If the two agree, you have her.`, drift(back)),
        narrator('A start, a course and a distance. And a piece of cork that has been trying to tell someone for thirty-nine years.'),
      ),
      outcome: {
        fix: 'Divers from the Coral Star go down on your mark when the tide is still and find her in twenty metres, upright, with coral growing through the wheelhouse. The bell comes up on the second dive.',
        near: 'The divers search around your mark for a week before one of them sees an engine block through the coral. The bell takes two more days.',
        lost: 'The divers find nothing but reef. Latha runs her own figures, moves the search, and finds the Pelican without you. She is gracious about it, which is worse.',
      },
    });
  }

  const count = (g: Grade[], k: Grade) => g.filter((x) => x === k).length;

  const stories: Story[] = [
    {
      id: 'kestrel',
      title: 'Hornbill',
      tagline: 'A pilot loses her instruments over the Atlantic. You are the only one who answers.',
      dates: '17 – 24 June',
      unlockAfter: [],
      chapters: kestrel,
      craft: 'plane',
      who: { name: 'Meera', from: 'a single-engine plane, alone' },
      track: { from: COK },
      ending: (g) => {
        if (g[g.length - 1] === 'lost') {
          return {
            title: 'Open water',
            text: [
              'A fishing boat finds her two days later, sunburnt and furious and alive, some two hundred kilometres short of home.',
              'A month on, a postcard reaches the radio club, addressed only to "the night shift". On the back, in block capitals: CHECK YOUR WORKING.',
            ],
          };
        }
        if (count(g, 'fix') >= 5) {
          return {
            title: 'The night shift',
            text: [
              'They pull her out of the water that night, some two hundred kilometres short of the runway she left from. She is on the radio before she is out of the survival blanket.',
              '"All the way round," she says. "You found me all the way round, with a pencil." A pause. "My brother lost his beacon on an ice floe, and there is a boat that lost its mast in that storm. I gave them both your frequency days ago. I hope that was all right."',
            ],
          };
        }
        return {
          title: 'Cold and alive',
          text: [
            'They pull her out of the water that night, cold and alive.',
            'You were not always right. But you were always there. She sends a photograph of the raft. On the back: "I told some people about you. Expect calls."',
          ],
        };
      },
    },
    {
      id: 'marguerite',
      title: 'The Coral Star',
      tagline: 'A survey boat out of Kochi that lost its mast in the storm Hornbill flew through. Her mate has heard about you.',
      dates: '22 – 24 June',
      unlockAfter: ['kestrel'],
      chapters: marguerite,
      craft: 'boat',
      who: { name: 'Latha', from: 'the survey boat Coral Star, four aboard' },
      scene: 'sea',
      track: {},
      ending: (g) =>
        g[g.length - 1] === 'lost'
          ? {
              title: 'Found by accident',
              text: [
                'All four of the Coral Star’s crew come home. None of the credit is yours, and Latha makes sure you know it.',
                'She writes anyway. "You were wrong at the end. You were right when it was dark and I needed someone to be. I have recommended you to nobody."',
              ],
            }
          : {
              title: 'Adequate',
              text: [
                'The Coral Star is towed into Mangaluru with her whale counts intact and her crew arguing about whose fault the mast was.',
                'Latha sends a chart of the Arabian Sea. Your three positions are marked on it in red pencil. The good ones have a small tick. Beside the last she has written: "Anand sends his regards. Small world, for such a large one."',
              ],
            },
    },
    {
      id: 'vega',
      title: 'Himadri Drift',
      tagline: 'Two people on Arctic sea ice, under a sun that never sets. One of them is Hornbill’s brother.',
      dates: '22 – 24 June',
      unlockAfter: ['kestrel'],
      chapters: vega,
      craft: 'camp',
      who: { name: 'Anand and Tsering', from: 'a camp on Arctic sea ice' },
      scene: 'ice',
      ice: true,
      track: {},
      ending: (g) =>
        g[g.length - 1] === 'lost'
          ? {
              title: 'Extremely polite',
              text: [
                'The icebreaker finds them in the end. Anand loses two toenails and none of his manners.',
                '"My sister says you are never wrong," he tells you. "I intend to correct her."',
              ],
            }
          : {
              title: 'The small half',
              text: [
                'The helicopter lifts them off a piece of ice the size of a tennis court. Tsering keeps the sextant. Anand keeps the empty pickle jar.',
                'He calls once more, from the ship. "There was another voice on our frequency, you know. Reading numbers. Tsering thinks it was counting us." He laughs. You do not.',
              ],
            },
    },
    {
      id: 'numbers',
      title: 'The Numbers',
      tagline: 'Three stations told you about the voice. Nobody told you what it wanted.',
      dates: '27 – 28 June',
      unlockAfter: ['marguerite', 'vega'],
      chapters: numbers,
      ending: (g) =>
        count(g, 'fix') === 2
          ? {
              title: 'Same time tomorrow',
              text: [
                'So now there are two of you: one on an atoll off Kerala, one on an island of your own, and around you both, the whole dark half of the world.',
                'The next night the frequency opens at the usual hour. Shanta reads you a bearing. Then a second voice comes up under the static, young and frightened, saying "any station, any station".',
                'You pick up the pencil.',
              ],
            }
          : {
              title: 'Check your working',
              text: [
                'Shanta does not give up on you. She has, she points out, nothing but time.',
                'The next night the frequency opens at the usual hour. She reads you a bearing, slowly, as if to a student. Then a second voice comes up under the static, saying "any station, any station".',
                'You pick up the pencil.',
              ],
            },
    },
    {
      id: 'halcyon',
      title: 'Marigold',
      tagline: 'A balloonist at the edge of space who cannot steer. Shanta found him. She wants to see what you do.',
      dates: '3 – 8 July',
      unlockAfter: ['numbers'],
      chapters: halcyon,
      craft: 'balloon',
      who: { name: 'Kabir', from: 'a balloon at the edge of space' },
      scene: 'balloon',
      track: { from: pl('hyd', 'Hyderabad', [78.47, 17.38]) },
      ending: (g) =>
        g[g.length - 1] === 'lost'
          ? {
              title: 'He waves',
              text: [
                'Kabir is fished out of the Southern Ocean a day late and entirely unbothered.',
                '"You will get better," Shanta tells you afterwards. "I did. It took eleven years." She gives you a bearing. It is someone new.',
              ],
            }
          : {
              title: 'The slow way round',
              text: [
                'Kabir comes ashore in Esperance three days later with a sextant, a wet book and no balloon.',
                'He writes to you both, care of a radio club and an atoll that is not on most maps. "I am told there are two of you now. I should think the dark half of the world sleeps a little better for it."',
                'Shanta reads it aloud on the air. Then she gives you a bearing. It is someone new.',
              ],
            },
    },
    {
      id: 'lamp',
      title: 'The Magpie',
      tagline: 'Someone has stolen a lighthouse lens and is boasting about it on your frequency. Then she starts telling exactly one lie in every call.',
      dates: '14 – 16 July',
      unlockAfter: ['halcyon'],
      chapters: lamp,
      craft: 'plane',
      who: { name: 'The Magpie', from: 'a red seaplane, with something that is not hers' },
      track: { from: MBA },
      ending: (g) =>
        g[g.length - 1] === 'lost'
          ? {
              title: 'Slowly',
              text: [
                'Rohan reaches the atoll a day late and finds the lens already in its tower, lit, and the Magpie asleep underneath it.',
                'Her name is Ila. Her mother was the keeper of that light until 1994, when the station closed and the lens was sold. Rohan takes it back to Mombasa in the end. He lets it burn one more night first. "Do not tell anyone," he says on the air, to everyone.',
              ],
            }
          : {
              title: 'One night only',
              text: [
                'Her name is Ila. Her mother was the lighthouse keeper on Shanta’s atoll until 1994, when the station closed and the lens was sold. It ended up in a museum in Mombasa. Ila thought it belonged in its own tower, and went to fetch it.',
                'Rohan arrests her, politely, and then escorts the seaplane the rest of the way to the atoll himself. The lens is back in Mombasa by the end of the month. But for one night it stands in its own tower with a lamp behind it, and ships sixty kilometres off write it down in their logs.',
                'Shanta does not say thank you. She reads you a bearing instead. It is someone new.',
              ],
            },
    },
    {
      id: 'meet',
      title: 'Three Lights',
      tagline: 'A sick sailor, a doctor in a seaplane and a freighter, all lost in the same sea on the same night. Find all three, then bring them together.',
      dates: '21 July',
      unlockAfter: ['lamp'],
      chapters: meet,
      craft: 'boat',
      scene: 'sea',
      ending: (g) =>
        g[g.length - 1] === 'lost'
          ? {
              title: 'Breakfast',
              text: [
                'Diya is operated on after sunrise, in a freighter’s sick bay, by a doctor who has been awake for thirty hours and is not pleased about any of them.',
                'She is fine. Ishaan sends a photograph from Yangon: the Tern on a freighter’s deck, the seaplane lashed beside her. On the back he has written, "Next time, one place. Please."',
              ],
            }
          : {
              title: 'Where they touch',
              text: [
                'Diya wakes in the Banyan’s sick bay short of one appendix, with a cook holding her hand and a doctor asleep in a chair.',
                'Ishaan sends a photograph from Yangon: the Tern on a freighter’s deck, the seaplane lashed beside her. On the back someone has drawn three circles meeting at a point, and a small cross where they touch.',
              ],
            },
    },
    {
      id: 'bottle',
      title: 'The Pelican’s Bell',
      tagline: 'A whale-survey boat pulls an old lifebuoy out of the sea. Run the current backwards, open a logbook from 1987, and find a ship nobody has seen since.',
      dates: '2 August',
      unlockAfter: ['numbers'],
      chapters: bottle,
      craft: 'boat',
      scene: 'sea',
      ending: (g) =>
        g[g.length - 1] === 'lost'
          ? {
              title: 'Latha’s figures',
              text: [
                'The bell comes up in the end, on Latha’s mark and not on yours. She has it cleaned and sends it to the islands on the next supply boat.',
                'Shanta closes the log from 1987 and writes one line under the last entry, thirty-nine years late: "Found." She does not say by whom. Then she gives you a bearing. It is someone new.',
              ],
            }
          : {
              title: 'Found',
              text: [
                'The bell hangs in the porch of the school on the island the Pelican was bound for. The children ring it at noon, more or less.',
                'Shanta closes the log from 1987 and writes one line under the last entry, thirty-nine years late: "Found." Then she gives you a bearing. It is someone new.',
              ],
            },
    },
  ];
  for (const s of stories)
    for (const [i, c] of s.chapters.entries()) {
      // Who is on the other end, and what they say while you work (src/talk.ts). The chapter's own word wins.
      const talk = TALK[`${s.id}:${c.n}`];
      if (talk) Object.assign(c, { ...talk, ...Object.fromEntries(Object.entries(c).filter(([k, v]) => k in talk && v !== undefined)) });
      // How far they could have got since the last fix, where that is an outer edge and not a clue:
      // a clock is running, the last fix is near, and no ring is among the clues to be mistaken for it.
      const prev = s.chapters[i - 1];
      const reach = REACH[s.id];
      if (reach && prev && c.seconds && !V && !c.reach && !c.script.some((l) => l.marks?.some((m) => m.k === 'r'))) {
        const d = distanceKm(prev.truth, c.truth);
        // Well clear of the answer: a mark dropped on the ring must not pass for a good fix.
        const start = d + Math.max(d * 0.35, c.grade[0] * 2 + 25);
        if (d >= 80 && d <= 600) c.reach = { from: prev.truth, km: [Math.round(start), Math.round(start + d * 0.3)], label: reach };
      }
      // Veterans have every instrument from the first night.
      if (V) c.tools = [...new Set([...ALL, ...c.tools])];
      // The second hint is the working, read off the marks.
      if (c.hints) c.hints = [c.hints[0], working(c)];
    }
  return stories;
}
/** Cases whose callers move slowly enough that a ring from the last fix means something, and what it says. */
const REACH: Record<string, string> = { marguerite: 'as far as they could have got since your last fix' };
