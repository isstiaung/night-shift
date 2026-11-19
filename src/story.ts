import {
  bearing,
  destination,
  distanceKm,
  hhmm,
  sunAltitude,
  sunEventMinute,
  sunPosition,
  type LngLat,
} from './geo';

export type Tool = 'bearing' | 'ring' | 'sun' | 'sextant';
export type Grade = 'fix' | 'near' | 'lost';

export interface Place {
  id: string;
  name: string;
  kind: 'station' | 'place';
  at: LngLat;
}

export interface Line {
  who: 'voice' | 'you' | 'station' | 'narrator' | 'ghost';
  label?: string;
  text: string;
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
  /** Name under which this fix is logged in the notebook. */
  fixName: string;
  view: { center: LngLat; zoom: number };
  /** Error thresholds in km for a "fix" and a "near miss". */
  grade: [number, number];
  outcome: Record<Grade, string>;
  /** Opening line that depends on how the previous chapter in this case went. */
  recap?: Record<Grade, string>;
  /** A chapter in another case that must be solved first, because this one uses what it taught you. */
  requires?: { story: string; chapter: number; hint: string };
  /**
   * Clues that are not given: the player has to ask for them, and can only ask for
   * `budget` of them before `seconds` run out. Used by The Watch.
   */
  asks?: { budget: number; seconds: number; options: Ask[] };
}

/** One question the player can put on the air, and what comes back. */
export interface Ask {
  /** The button. */
  q: string;
  /** What the player says. */
  you: string;
  answer: Line;
}

export interface Story {
  id: string;
  title: string;
  tagline: string;
  dates: string;
  /** Case ids that must be finished before this one appears as open. */
  unlockAfter: string[];
  chapters: Chapter[];
  ending: (grades: Grade[]) => { title: string; text: string[] };
}

const KT = 1.852; // km/h per knot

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
    reveal: 'A French scrap of rock in the southern Indian Ocean, where the wind has a name and the trees do not exist.',
  },
  {
    id: 'pitcairn',
    window: 'Breadfruit, a longboat, a church bell, and forty-odd neighbours who are all cousins.',
    at: [-130.1, -25.07] as LngLat,
    reveal: 'A green rock in the South Pacific with one landing place and forty-odd people.',
  },
] as const;

/** Why the player takes the night shift. Colours the narration and what Kamala knows about you. */
export const WHYS = [
  {
    id: 'sleep',
    label: 'I stopped sleeping properly years ago',
    opening: 'Night shift. You volunteer on the amateur bands because you stopped sleeping properly years ago, and static is better company than a ceiling.',
    halima: 'I know you do not sleep. Neither do I. It is not a tragedy. It is a schedule.',
  },
  {
    id: 'sea',
    label: 'Thirty years at sea; houses keep too still',
    opening: 'Night shift. You volunteer on the amateur bands because you spent thirty years at sea and cannot get used to a house that keeps still.',
    halima: 'You were a sailor. I can hear it in the way you say "bearing". You say it like a promise.',
  },
  {
    id: 'lost',
    label: 'Someone once called and nobody was listening',
    opening: 'Night shift. You volunteer on the amateur bands because once, a long time ago, somebody you knew called for help on a night when nobody was listening.',
    halima: 'I know why you listen. I listen for the same reason. We will not discuss it.',
  },
] as const;

export interface Persona {
  home?: string;
  why?: string;
}
const utc = (mo: number, d: number) => new Date(Date.UTC(2026, mo - 1, d));
const at = (day: Date, minute: number) => new Date(day.getTime() + minute * 60000);
const st = (id: string, name: string, lng: number, lat: number): Place => ({ id, name, kind: 'station', at: [lng, lat] });
const pl = (id: string, name: string, p: LngLat): Place => ({ id, name, kind: 'place', at: p });
/** Bearing a station would report, optionally with receiver error, as a 3-digit string. */
const brg = (from: LngLat, to: LngLat, err = 0) =>
  String(Math.round((bearing(from, to) + err + 360) % 360) % 360).padStart(3, '0');
/** Sun altitude a sextant would read, to a tenth of a degree. */
const shot = (when: Date, p: LngLat) => sunAltitude(when, p).toFixed(1);

/** Sunrise/sunset minute for a clue; fails loudly if the sun never crosses the horizon that day. */
function sunClue(day: Date, p: LngLat, kind: 'rise' | 'set'): number {
  const m = sunEventMinute(day, p, kind);
  if (m < 0 || m >= 1440) throw new Error(`No sun${kind} at ${p} on ${day.toISOString()}`);
  return m;
}

// Stations that recur across cases. Same people, same antennas.
const LIS = st('lis', 'Lisbon', -9.14, 38.72);
const REY = st('rey', 'Reykjavík', -21.94, 64.15);
const PBL = st('pbl', 'Port Blair', 92.73, 11.67);
const SIN = st('sin', 'Singapore', 103.82, 1.35);
const PER = st('per', 'Perth', 115.86, -31.95);
const LYR = st('lyr', 'Longyearbyen', 15.63, 78.22);
const DIK = st('dik', 'Dikson', 80.55, 73.51);

/**
 * Every clue is computed from true positions, so the text and the instruments can
 * never disagree — including clues that are spoken in one case and used in another.
 */
export function buildUniverse(persona: Persona = {}): Story[] {
  const home = HOMES.find((h) => h.id === persona.home) ?? HOMES[0];
  const why = WHYS.find((w) => w.id === persona.why);
  // ---- shared truths: the facts that thread the cases together
  /** The voice reading numbers. Heard in three cases, found in the fourth. */
  const GHOST: LngLat = [72.3, 10.9];
  /** Where you have been sitting this whole time. */
  const HOME: LngLat = home.at;
  const KESTREL_STORM: LngLat = [91, -7];
  const MARG_1 = destination(KESTREL_STORM, 40, 14 * 11 * KT);
  const MARG_2: LngLat = [94.2, -3.1];
  const MARG_2_DAY = utc(6, 22);
  const MARG_2_SUNRISE = sunClue(MARG_2_DAY, MARG_2, 'rise');
  const VEGA_1: LngLat = [80, 86.5];
  const VEGA_2: LngLat = [84, 86];
  const VEGA_3: LngLat = [96, 85.2];
  const MARG_3: LngLat = [VEGA_3[0], 0.8];

  const ghostLine = (from: Place): Line => ({
    who: 'station',
    label: from.name.toUpperCase(),
    text: `One more thing, and it is not her. There is a second carrier underneath, a voice reading numbers. It bears ${brg(from.at, GHOST)} from us. Probably nothing.`,
  });

  // =================================================================== KESTREL
  const kestrel: Chapter[] = [];
  {
    const truth: LngLat = [-36.5, 52];
    kestrel.push({
      n: 1,
      title: 'Any station',
      day: utc(6, 17),
      dateLabel: '17 June · 23:40 Zulu',
      tools: ['bearing'],
      lesson:
        'A radio station can tell which <b>direction</b> a signal came from, but not how far. Plot two bearings and she is where the lines cross.',
      places: [REY, LIS, st('stj', "St. John's", -52.71, 47.56)],
      truth,
      fixName: 'Garuda, mid-Atlantic',
      view: { center: [-30, 50], zoom: 2.6 },
      grade: [150, 500],
      script: [
        { who: 'narrator', text: why ? `${why.opening} Mostly it is fishermen.` : 'Night shift. You volunteer on the amateur bands because nobody else will take the hours. Mostly it is static and fishermen.' },
        { who: 'narrator', text: 'Then, under the noise, a voice.' },
        { who: 'voice', label: 'GARUDA', text: 'Any station, any station. This is Garuda, single engine, solo, out of Kochi the long way round. My tracker is dead and so is the GPS. I am over water and I do not know which water. Is anyone there?' },
        { who: 'you', label: 'YOU', text: 'Garuda, I hear you. Keep transmitting. I will get you a position.' },
        { who: 'narrator', text: 'You phone the two stations who owe you favours and ask which way their antennas are pointing.' },
        { who: 'station', label: 'REYKJAVÍK', text: `We have her. Bearing ${brg(REY.at, truth)} degrees from us.` },
        { who: 'station', label: 'LISBON', text: `Weak but readable. Bearing ${brg(LIS.at, truth)}.` },
      ],
      outcome: {
        fix: 'You read her the coordinates. A long silence, then a laugh you can hear the relief in. "That puts the Azores on my nose. Whoever you are, stay on this frequency."',
        near: 'Your position is off, but it gets her pointed at the right ocean. She finds the Azores with twenty minutes of fuel to spare and does not mention it.',
        lost: 'She flies your heading for an hour before a fishing boat corrects her. She lands in the Azores on fumes. "Next time," she says, "check your working."',
      },
    });
  }
  {
    const truth: LngLat = [-2.5, 24];
    const day = utc(6, 18);
    const set = sunClue(day, truth, 'set');
    kestrel.push({
      n: 2,
      title: 'The edge of the day',
      recap: {
        fix: 'She made the Azores with fuel to spare, slept four hours, and took off again before anyone could stop her.',
        near: 'She made the Azores, just. She slept four hours and took off again before anyone could stop her.',
        lost: 'She reached the Azores on fumes and has not forgiven you. She took off again anyway.',
      },
      day,
      dateLabel: '18 June · evening',
      tools: ['bearing', 'sun'],
      lesson:
        'At any instant, sunset is happening along one <b>line</b> across the Earth. Set the sun clock to the time she gives and she is somewhere on that line.',
      places: [LIS, st('dkr', 'Dakar', -17.47, 14.72)],
      truth,
      fixName: 'Garuda, Sahara',
      view: { center: [-5, 28], zoom: 2.8 },
      grade: [150, 500],
      script: [
        { who: 'narrator', text: 'She should have waited in the Azores for a new tracker. She did not. She has a record to chase and a monsoon to beat home to Kerala, and now she has you.' },
        { who: 'voice', label: 'GARUDA', text: 'It is all sand down there. No roads, no lights. The compass is swinging and I do not trust it.' },
        { who: 'narrator', text: 'Dakar cannot hear her. Only one station can.' },
        { who: 'station', label: 'LISBON', text: `Bearing ${brg(LIS.at, truth)}. That is all we have got, one line.` },
        ghostLine(LIS),
        { who: 'you', label: 'YOU', text: 'Garuda, one bearing is not enough. Tell me what you see.' },
        { who: 'voice', label: 'GARUDA', text: `The sun. It is sitting right on the horizon, half gone. My watch says ${hhmm(set)} Zulu.` },
        { who: 'narrator', text: 'That is enough. Sunset is a line too.' },
      ],
      outcome: {
        fix: '"Turn south-west, two hours to the river." She finds the lights of Timbuktu exactly where you said they would be.',
        near: 'Close enough. She wanders a while in the dark, then picks up the Niger and follows it in.',
        lost: 'She lands on a dry lakebed and spends a night in the cockpit before a salt caravan points her to a road. The record attempt is a day behind.',
      },
    });
  }
  {
    const nbo = pl('nbo', 'Nairobi', [36.82, -1.29]);
    const knots = 250;
    const truth = destination(nbo.at, 80, 4.5 * knots * KT);
    const day = utc(6, 20);
    const rise = sunClue(day, truth, 'rise');
    kestrel.push({
      n: 3,
      title: 'Dead reckoning',
      recap: {
        fix: 'Since Timbuktu she calls you “navigator”. You have decided not to correct her.',
        near: 'Since the Niger she calls you “navigator”, with a small pause before it.',
        lost: 'Since the night on the lakebed she double-checks everything you say. Fair.',
      },
      day,
      dateLabel: '20 June · before dawn',
      tools: ['bearing', 'sun', 'ring'],
      lesson:
        'Speed × time = distance. Draw a <b>range ring</b> around where she started: she is somewhere on it. One knot is 1.852 km/h.',
      places: [nbo, pl('sez', 'Seychelles', [55.45, -4.62]), pl('mle', 'Malé', [73.51, 4.18])],
      truth,
      fixName: 'Garuda, Indian Ocean',
      view: { center: [50, 2], zoom: 3 },
      grade: [150, 500],
      script: [
        { who: 'narrator', text: 'No station on this side of the world can hear her. You only have her at all because the ionosphere is being kind tonight.' },
        { who: 'voice', label: 'GARUDA', text: `Wheels up from Nairobi four and a half hours ago. I have held ${knots} knots the whole way, more or less east.` },
        { who: 'you', label: 'YOU', text: '"More or less east" is a lot of ocean, Garuda.' },
        { who: 'voice', label: 'GARUDA', text: `Then try this. The sun just broke the horizon dead ahead. ${hhmm(rise)} Zulu. And I crossed the equator going north a little while back.` },
        { who: 'narrator', text: 'No bearings. Just a distance, a sunrise, and arithmetic.' },
      ],
      outcome: {
        fix: 'You give her a heading for the Maldives and she holds it like a rail. "You are better than the box was," she says.',
        near: 'Your fix is a little out. She corrects when she sees the first atolls and does not hold it against you.',
        lost: 'You put her on the wrong side of the ring. She burns an hour of reserve finding the island chain and lands in silence.',
      },
    });
  }
  {
    const truth = KESTREL_STORM;
    kestrel.push({
      n: 4,
      title: 'Static',
      recap: {
        fix: 'She reached the Maldives on your heading without touching the rudder trim. She has started to rely on you, which frightens you slightly.',
        near: 'She found the Maldives with a correction or two. She says the corrections keep her sharp.',
        lost: 'She found the Maldives the hard way, an hour into her reserve. She has not mentioned it. You both know.',
      },
      day: utc(6, 21),
      dateLabel: '21 June · the storm',
      tools: ['bearing', 'sun', 'ring'],
      places: [PBL, SIN, PER],
      truth,
      fixName: 'Garuda, in the storm',
      view: { center: [97, -8], zoom: 2.9 },
      grade: [260, 700],
      script: [
        { who: 'narrator', text: 'A cyclone is spinning up between her and Australia. Lightning turns every receiver into a liar.' },
        { who: 'voice', label: 'GARUDA', text: 'It is black to the south. I am getting thrown around. I need a way out and I need it soon.' },
        { who: 'station', label: 'PORT BLAIR', text: `Bearing ${brg(PBL.at, truth, 2.5)}, give or take three degrees. The static is terrible.` },
        { who: 'station', label: 'SINGAPORE', text: `We make it ${brg(SIN.at, truth, -2)}. Do not hold us to it.` },
        { who: 'station', label: 'PERTH', text: `${brg(PER.at, truth, 3)}, roughly. Very roughly.` },
        { who: 'voice', label: 'GARUDA', text: 'There is a ship down there. Two masts, running lights. I just went over her so low I could read the name. Samudra Tara. God help them in this.' },
        { who: 'narrator', text: 'Three lines that will not meet at a point. They will make a triangle. She is probably inside it.' },
      ],
      outcome: {
        fix: 'You thread her north of the cell. She breaks into clear air over Sumatra, shaking, and says nothing for a full minute. Then: "Thank you."',
        near: 'She clips the edge of the storm. Hail takes the paint off her leading edges, but the engine holds.',
        lost: 'Your heading takes her through the wall of it. She comes out the other side with a cracked windscreen and a compass that now reads thirty degrees wrong.',
      },
    });
  }
  {
    const day = utc(6, 22);
    const minute = 23 * 60 + 24;
    const sun = sunPosition(at(day, minute));
    const truth: LngLat = [sun.lng, sun.lat];
    kestrel.push({
      n: 5,
      title: 'No shadow',
      recap: {
        fix: 'She came out of the storm clean. Two days of rest in Sumatra, and then the long water.',
        near: 'The storm cost her some paint and a little nerve. Two days in Sumatra, and then the long water.',
        lost: 'The storm cost her a windscreen and a compass she can trust. She patched one and wrote off the other. Then the long water.',
      },
      day,
      dateLabel: '22 June · the Pacific',
      tools: ['bearing', 'sun', 'ring'],
      lesson:
        'There is exactly one place on Earth where the sun is <b>straight overhead</b>. The sun clock marks it with a bright dot.',
      places: [pl('hnl', 'Honolulu', [-157.86, 21.31]), pl('mdy', 'Midway', [-177.37, 28.2]), pl('wak', 'Wake Island', [166.65, 19.28])],
      truth,
      fixName: 'Garuda, under the sun',
      view: { center: [-172, 22], zoom: 3 },
      grade: [150, 500],
      script: [
        { who: 'narrator', text: 'The largest ocean. No stations in range, no departure time you trust: she has been dodging weather for six hours and lost count of her turns.' },
        { who: 'voice', label: 'GARUDA', text: 'I have got nothing for you. Water. Sky. A compass I do not believe.' },
        { who: 'you', label: 'YOU', text: 'Look at the sun, Garuda. Where is it?' },
        { who: 'voice', label: 'GARUDA', text: `That is the strange thing. It is straight up. The wing struts are not casting any shadow at all. ${hhmm(minute)} Zulu.` },
        { who: 'narrator', text: 'You stare at that for a second. Then you realise she has just told you exactly where she is.' },
      ],
      outcome: {
        fix: '"You are twelve hundred kilometres west of Kauai. Turn right." She does not ask how you know. She has stopped asking.',
        near: 'You are a little off, but Hawaii is a big target. She finds it.',
        lost: 'She follows your fix into empty ocean and has to climb for a radio beacon. She reaches Honolulu with the fuel light on.',
      },
    });
  }
  {
    const hnl = pl('hnl', 'Honolulu', [-157.86, 21.31]);
    const ppt = st('ppt', 'Tahiti', -149.57, -17.54);
    const knots = 230;
    const truth = destination(hnl.at, 160, (3 + 10 / 60) * knots * KT);
    const day = utc(6, 24);
    const set = sunClue(day, truth, 'set');
    kestrel.push({
      n: 6,
      title: 'Find her',
      recap: {
        fix: 'Hawaii was exactly where you said. She spent a day asleep and a day arguing with a mechanic about the oil pressure.',
        near: 'She found Hawaii. She spent a day asleep and a day arguing with a mechanic about the oil pressure.',
        lost: 'She reached Honolulu with the fuel light on, and spent a day arguing with a mechanic about the oil pressure. She lost the argument.',
      },
      day,
      dateLabel: '24 June · last light',
      tools: ['bearing', 'sun', 'ring'],
      places: [hnl, ppt, pl('cxi', 'Kiritimati', [-157.4, 1.87])],
      truth,
      fixName: 'Garuda, ditched',
      view: { center: [-154, 8], zoom: 3 },
      grade: [120, 400],
      script: [
        { who: 'narrator', text: 'The last leg home. You are making coffee when the frequency opens and you know from the first word that something is wrong.' },
        { who: 'voice', label: 'GARUDA', text: 'Engine is gone. Oil pressure went and then everything went. I am gliding. I am going to put her in the water.' },
        { who: 'you', label: 'YOU', text: 'Garuda, give me everything you have. Everything.' },
        { who: 'voice', label: 'GARUDA', text: `Three hours ten out of Honolulu. ${knots} knots. Heading south, south-east-ish. The sun is going down right now. ${hhmm(set)} Zulu.` },
        { who: 'station', label: 'TAHITI', text: `We have a carrier, barely. Bearing ${brg(ppt.at, truth, -4)}, could be five degrees either side.` },
        { who: 'voice', label: 'GARUDA', text: 'I can see the swells. Whoever you are. It was good to have someone out there.' },
        { who: 'narrator', text: 'Then nothing. A rescue aircraft is on the ramp in Kiritimati with fuel for one search box. They are waiting for you to tell them where to put it.' },
      ],
      outcome: {
        fix: 'The crew spots the orange of her life raft on the first pass, forty minutes before dark.',
        near: 'They search until the light is nearly gone. On the last leg of the pattern, someone sees a flare.',
        lost: 'The search box is empty. They fly it twice.',
      },
    });
  }

  // =================================================================== THE MARGUERITE
  const marguerite: Chapter[] = [];
  {
    const storm = pl('kstorm', 'Garuda’s storm fix', KESTREL_STORM);
    marguerite.push({
      n: 1,
      title: 'Running lights',
      day: utc(6, 22),
      dateLabel: '22 June · morning watch',
      tools: ['bearing', 'ring', 'sun'],
      lesson:
        'The desk remembers. A position you fixed in another case appears here as a place. A ship’s <b>course</b> plots like a bearing: a line from a known point.',
      places: [storm, PBL, SIN],
      truth: MARG_1,
      fixName: 'Samudra Tara, after the storm',
      view: { center: [93, -5], zoom: 3.6 },
      grade: [90, 260],
      requires: { story: 'kestrel', chapter: 4, hint: 'She is describing something you have not heard yet. It happens in Garuda’s story, chapter 4.' },
      script: [
        { who: 'narrator', text: 'Garuda is three days gone when the same frequency opens again. A different voice. Older, steadier, and very tired.' },
        { who: 'voice', label: 'SAMUDRA TARA', text: 'Survey ketch Samudra Tara out of Kochi, four souls, counting whales for the institute. The storm took our masthead and everything bolted to it. No GPS, no AIS. I am Lakshmi Pillai, mate. I am told someone on this channel is good with a pencil.' },
        { who: 'you', label: 'YOU', text: 'Who told you that?' },
        { who: 'voice', label: 'SAMUDRA TARA', text: 'A lunatic in a single-engine plane. She came over us at dusk last night, so low she nearly took the other mast. Garuda, she called herself. Said to ask for the night shift.' },
        { who: 'narrator', text: 'You know exactly where Garuda was at dusk last night. You put her there yourself.' },
        { who: 'voice', label: 'SAMUDRA TARA', text: 'Since she passed over: fourteen hours under engine, eleven knots, steering 040 the whole time. That much I am sure of.' },
      ],
      outcome: {
        fix: '"That agrees with my own reckoning to within a pencil width," Lakshmi says. From her, you gather, this is high praise.',
        near: 'Lakshmi compares your position with hers. "We disagree by half a day’s sailing. I will split the difference."',
        lost: '"No," Lakshmi says, kindly. "That would put us in a mountain range. Try again tomorrow, night shift."',
      },
    });
  }
  {
    marguerite.push({
      n: 2,
      title: 'Dragging',
      recap: {
        fix: 'Lakshmi Pillai has decided you are competent. She says so once, and moves on.',
        near: 'Lakshmi Pillai has decided you are “promising”. She makes it sound like a diagnosis.',
        lost: 'Lakshmi Pillai has decided to keep her own reckoning and use yours as a second opinion.',
      },
      day: MARG_2_DAY,
      dateLabel: '23 June · first light',
      tools: ['bearing', 'ring', 'sun'],
      places: [PBL, SIN, pl('m1', 'Samudra Tara, 22 June', MARG_1)],
      truth: MARG_2,
      fixName: 'Samudra Tara, adrift',
      view: { center: [92, -1], zoom: 3.2 },
      grade: [150, 450],
      script: [
        { who: 'narrator', text: 'The engine room flooded in the night. She is calling on a handheld now, and the handheld is dying.' },
        { who: 'voice', label: 'SAMUDRA TARA', text: 'No engine, no steerage. We are a cork. The current has us and I cannot tell you how fast.' },
        { who: 'station', label: 'PORT BLAIR', text: `We hear her, just. Bearing ${brg(PBL.at, MARG_2, 1)}. This is Anjali on the Andaman desk. Tell her the islands are with her.` },
        ghostLine(PBL),
        { who: 'voice', label: 'SAMUDRA TARA', text: `One thing I can give you exactly. Sunrise. The upper limb cleared the horizon at ${hhmm(MARG_2_SUNRISE)} Zulu. I have timed more sunrises than you have had breakfasts.` },
        { who: 'narrator', text: 'You write the time down twice. You are not sure why. It feels like the kind of number that gets used again.' },
      ],
      outcome: {
        fix: 'Port Blair relays your position to a freighter eighty miles off. It alters course before Lakshmi has finished her tea.',
        near: 'The freighter finds an empty patch of sea, widens its circle, and finds them on the second pass.',
        lost: 'The freighter searches all day in the wrong place. The Samudra Tara drifts on, and Lakshmi rations the batteries.',
      },
    });
  }
  {
    const set = sunClue(utc(6, 25), MARG_3, 'set');
    marguerite.push({
      n: 3,
      title: 'Due north',
      recap: {
        fix: 'The freighter gave them water, batteries and a tow line that parted in the first hour. They are adrift again, but not thirsty.',
        near: 'The freighter found them late, passed over water and batteries, and could not hold a tow. Adrift again.',
        lost: 'No freighter came. Two more days adrift. Lakshmi has stopped rationing the batteries, because there is one left.',
      },
      day: utc(6, 25),
      dateLabel: '25 June · dusk',
      tools: ['bearing', 'ring', 'sun'],
      places: [pl('ice', 'Dhruva ice camp, 24 June', VEGA_3), PBL, SIN],
      truth: MARG_3,
      fixName: 'Samudra Tara, off Sumatra',
      view: { center: [96, 20], zoom: 1.9 },
      grade: [150, 450],
      requires: { story: 'vega', chapter: 3, hint: 'Lakshmi is talking to someone on the ice whose position you have not fixed yet. That happens in Dhruva Drift, chapter 3.' },
      script: [
        { who: 'narrator', text: 'The handheld is nearly flat. Port Blair has lost her. What reaches you now is coming the long way round, bounced off the top of the world.' },
        { who: 'voice', label: 'SAMUDRA TARA', text: 'Night shift, I have made a friend. A glaciologist on an ice floe. We have been comparing sunrises to pass the time, like two old sailors.' },
        { who: 'voice', label: 'DHRUVA', text: 'Arjun here. We worked it out between us. Her noon and my noon fall at the same instant. Same meridian. From where I am standing, the Samudra Tara is due south. One-eight-zero, straight down the map.' },
        { who: 'you', label: 'YOU', text: 'I know where you are standing, Arjun.' },
        { who: 'voice', label: 'SAMUDRA TARA', text: `Then here is the other half. The sun went under at ${hhmm(set)} Zulu. That is my last transmission. Batteries.` },
        { who: 'narrator', text: 'A line from the Arctic and a line from the sun. Nine thousand kilometres apart, and they agree on one small boat.' },
      ],
      outcome: {
        fix: 'A coast guard cutter out of Port Blair has them under tow by morning. Lakshmi sends one word through the harbour office: "Adequate."',
        near: 'The cutter wastes half a night, then sees a hand flare on the horizon. All four aboard are well, if short-tempered.',
        lost: 'The cutter comes back alone. It is a fishing fleet out of Nias that finds the Samudra Tara two days later, by accident.',
      },
    });
  }

  // =================================================================== VEGA DRIFT
  const vega: Chapter[] = [];
  {
    const day = utc(6, 22);
    const alt = shot(at(day, 0), VEGA_1);
    vega.push({
      n: 1,
      title: 'Midnight sun',
      day,
      dateLabel: '22 June · 00:00 Zulu',
      tools: ['bearing', 'sun', 'ring', 'sextant'],
      lesson:
        'Measure how <b>high</b> the sun is and you know how far you are from the point beneath it. Set the sun clock to the time of the shot, enter the angle in the sextant, and you get a circle. They are on it.',
      places: [LYR, DIK],
      truth: VEGA_1,
      fixName: 'Dhruva camp, first shot',
      view: { center: [50, 82], zoom: 2.7 },
      grade: [150, 450],
      script: [
        { who: 'narrator', text: 'A new voice, with a familiar surname and a Malayali lilt you have been hearing for a week. The signal is thin and clean, the way they are from high latitudes.' },
        { who: 'voice', label: 'DHRUVA', text: 'This is drift camp Dhruva, two persons on sea ice. Doctor Arjun Nair speaking, Indian Arctic programme. Our beacon went through a crack in the floe yesterday. My sister says you find people.' },
        { who: 'you', label: 'YOU', text: 'Your sister is over the Pacific in a plane held together by optimism.' },
        { who: 'voice', label: 'DHRUVA', text: 'That sounds like Meera. Listen: there is no sunrise here to give you. It has not set in two months. But I have a sextant and I know how to use it.' },
        { who: 'voice', label: 'DHRUVA', text: `At exactly midnight Zulu, the sun stood ${alt} degrees above the horizon.` },
        { who: 'station', label: 'LONGYEARBYEN', text: `We hear him. Bearing ${brg(LYR.at, VEGA_1)}.` },
        ghostLine(LYR),
      ],
      outcome: {
        fix: '"Eighty-six and a half north," Arjun says. "Tsering owes me a jar of pickle. She said eighty-five."',
        near: 'Your position is a day’s ski from where his own rough sums put them. He decides to trust neither and shoot again tomorrow.',
        lost: '"That is open water," Arjun says. "I am fairly sure I would have noticed."',
      },
    });
  }
  {
    const alt = shot(at(MARG_2_DAY, MARG_2_SUNRISE), VEGA_2);
    vega.push({
      n: 2,
      title: 'Same sky',
      recap: {
        fix: 'Arjun trusts your first position enough to have planned a week of work around it.',
        near: 'Arjun has pencilled your first position onto his chart, with a question mark.',
        lost: 'Arjun has not written your first position down. He is being very kind about it.',
      },
      day: MARG_2_DAY,
      dateLabel: '22 June · late',
      tools: ['bearing', 'sun', 'ring', 'sextant'],
      places: [LYR, DIK, pl('v1', 'Dhruva camp, first shot', VEGA_1)],
      truth: VEGA_2,
      fixName: 'Dhruva camp, second shot',
      view: { center: [50, 82], zoom: 2.7 },
      grade: [150, 450],
      requires: { story: 'marguerite', chapter: 2, hint: 'Arjun timed his shot by something said on another frequency. You hear it in The Samudra Tara, chapter 2.' },
      script: [
        { who: 'narrator', text: 'The floe is moving. Yesterday’s position is already wrong.' },
        { who: 'voice', label: 'DHRUVA', text: 'Bad news. My watch has frozen solid. I shot the sun again but I cannot tell you when.' },
        { who: 'you', label: 'YOU', text: 'A sextant shot without a time is just a number, Arjun.' },
        { who: 'voice', label: 'DHRUVA', text: 'I know. But we have had the shortwave on for company. There is a ship in trouble in the Indian Ocean, an old sailor on the radio. I heard her call her sunrise, to the minute. I took my shot on that exact word.' },
        { who: 'voice', label: 'DHRUVA', text: `The sun was ${alt} degrees up. Whatever time she said, that is my time.` },
        { who: 'station', label: 'LONGYEARBYEN', text: `Bearing ${brg(LYR.at, VEGA_2)} today. He is drifting east.` },
        { who: 'narrator', text: 'The same sun, at the same instant, seen from a sinking ship and a melting floe. You only need to remember what she said.' },
      ],
      outcome: {
        fix: 'You give him the position and the drift: east, a little south, eleven kilometres a day. He plots it and goes quiet. The drift is toward open water.',
        near: 'Close. He takes your figure, averages it with a guess, and gets the direction of drift right anyway. It is not a good direction.',
        lost: 'Your position makes the floe drift backwards against the wind. "Ice does not do that," Arjun says. "Not even for you."',
      },
    });
  }
  {
    const day = utc(6, 24);
    const a1 = shot(at(day, 6 * 60), VEGA_3);
    const a2 = shot(at(day, 12 * 60), VEGA_3);
    vega.push({
      n: 3,
      title: 'The lead',
      recap: {
        fix: 'Your last position let Arjun predict the drift to the hour. He knew this was coming. Knowing did not help.',
        near: 'Your last position gave Arjun the drift, roughly. He knew something like this was coming.',
        lost: 'After your last position Arjun stopped trusting the drift figures. So nobody saw this coming.',
      },
      day,
      dateLabel: '24 June · the ice opens',
      tools: ['bearing', 'sun', 'ring', 'sextant'],
      lesson:
        'Two sextant shots at different times make two circles. They cross twice. Something else has to tell you which crossing is real.',
      places: [LYR, DIK, pl('v2', 'Dhruva camp, second shot', VEGA_2)],
      truth: VEGA_3,
      fixName: 'Dhruva ice camp, 24 June',
      view: { center: [60, 80], zoom: 2.4 },
      grade: [150, 450],
      script: [
        { who: 'narrator', text: 'A lead is a crack in sea ice wide enough to lose a tent in. One opened under Dhruva camp at four in the morning.' },
        { who: 'voice', label: 'DHRUVA', text: 'We are on the small half. Tsering saved the radio and the sextant. I saved the mango pickle. A helicopter can reach us from the icebreaker, once, if it knows where to go.' },
        { who: 'voice', label: 'DHRUVA', text: `Tsering has lent me her watch. Two shots. At 06:00 Zulu the sun was ${a1} degrees up. At 12:00 Zulu, ${a2}.` },
        { who: 'station', label: 'LONGYEARBYEN', text: 'Nothing from us. He has dropped below our horizon.' },
        { who: 'station', label: 'DIKSON', text: `We have something. It is faint. Bearing ${brg(DIK.at, VEGA_3, 5)}, but I would not bet on it to better than ten degrees.` },
        { who: 'narrator', text: 'Two circles and one vague line. It will have to do.' },
      ],
      outcome: {
        fix: 'The helicopter flies straight to them. Arjun is on the radio from the icebreaker within the hour, asking if anyone has heard from his sister.',
        near: 'The helicopter reaches your position, sees nothing, and is turning for home when Tsering gets a smoke flare lit.',
        lost: 'The helicopter comes back empty and cannot fly again until the fog lifts. Two days later the icebreaker itself finds them, cold and extremely polite about it.',
      },
    });
  }

  // =================================================================== THE NUMBERS
  const numbers: Chapter[] = [];
  {
    numbers.push({
      n: 1,
      title: 'Probably nothing',
      day: utc(6, 27),
      dateLabel: '27 June · a quiet night',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      lesson: 'Nobody is going to read you the numbers this time. They are in your <b>notebook</b>, or back in the cases where you first heard them.',
      places: [LIS, PBL, LYR],
      truth: GHOST,
      fixName: 'The voice',
      view: { center: [60, 30], zoom: 2.2 },
      grade: [200, 600],
      script: [
        { who: 'narrator', text: 'Everyone is home, or on a ship going there. For the first night in ten days nobody needs you. You should sleep.' },
        { who: 'narrator', text: 'Instead you sit with the receiver on, and underneath the static, there it is again.' },
        { who: 'ghost', label: 'UNKNOWN', text: 'Five two. Zero. Three six. Five. Two four. Zero. Zero two. Five.' },
        { who: 'narrator', text: 'A voice reading numbers. You have been told about it three times, by three different stations, on three different nights. Each of them gave you a bearing. Each of them said it was probably nothing.' },
        { who: 'narrator', text: 'Lisbon, when Garuda was over the desert. Port Blair, when the Samudra Tara was adrift. Longyearbyen, on Arjun Nair’s first night.' },
        { who: 'you', label: 'YOU', text: 'Three bearings is a position.' },
      ],
      outcome: {
        fix: 'A coral atoll in the Lakshadweep Sea. A wireless station that closed in 1994. You key the microphone and say, to nobody: "I know where you are." The numbers stop.',
        near: 'Somewhere off the Malabar coast. Close enough that when you say so on the air, the numbers stop mid-count.',
        lost: 'You say a position on the air. The numbers pause, as if someone were amused, and carry on. Then a new sequence starts: a correction.',
      },
    });
  }
  {
    const day = utc(6, 28);
    const rise = sunClue(day, HOME, 'rise');
    numbers.push({
      n: 2,
      title: 'Night shift',
      recap: {
        fix: 'You found her. You said so on the air, and for a whole day there was no answer at all.',
        near: 'You nearly found her. You said so on the air, and for a whole day there was no answer at all.',
        lost: 'You did not find her, quite. She let you stew for a day before she answered.',
      },
      day,
      dateLabel: '28 June · dawn',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      places: [pl('ghost', 'The voice', GHOST), LIS, PBL],
      truth: HOME,
      fixName: 'You',
      view: { center: destination(GHOST, bearing(GHOST, HOME), distanceKm(GHOST, HOME) / 2), zoom: 1.7 },
      grade: [150, 500],
      script: [
        { who: 'narrator', text: 'The voice, when it finally speaks in sentences, is a woman’s, dry and unhurried.' },
        { who: 'ghost', label: 'KAMALA', text: 'Fifty-two north, thirty-six and a half west. Twenty-four north, two and a half west. Those were my numbers. Do you recognise them?' },
        { who: 'narrator', text: 'You do. They are Garuda’s positions. The ones you worked out. She was reading your answers back to you, before you had finished finding them.' },
        { who: 'ghost', label: 'KAMALA', text: 'I kept this station for the wireless service for thirty years. When they closed it I stayed, and I kept listening. I plot everyone you plot. I wanted to see if you were any good. You are, mostly.' },
        ...(why ? [{ who: 'ghost' as const, label: 'KAMALA', text: why.halima }] : []),
        { who: 'you', label: 'YOU', text: 'Why not just help?' },
        { who: 'ghost', label: 'KAMALA', text: `I am old and my transmitter reaches one person. You. So: a last exercise. I have had a loop antenna on you for a year. You bear ${brg(GHOST, HOME)} from me. And the sun came up at your window this morning at ${hhmm(rise)} Zulu. I know, because you yawn on the air.` },
        { who: 'ghost', label: 'KAMALA', text: 'You have found everyone else. Tell me where you are.' },
      ],
      outcome: {
        fix: `${home.reveal} You put the pin on your own roof. "There you are," Kamala says. "Same time tomorrow, night shift."`,
        near: 'You miss your own island by a few hundred kilometres. Kamala laughs for some time. "You can find a raft in the Pacific but not your own chair. Same time tomorrow."',
        lost: '"That," Kamala says, "is not where you are. I worry about you. Look out of the window, then look at the map. Same time tomorrow."',
      },
    });
  }


  // =================================================================== HALCYON
  // After The Numbers, Kamala's island is part of your network.
  const ISLAND = st('isl', 'Kamala’s atoll', GHOST[0], GHOST[1]);
  const CPT = st('cpt', 'Cape Town', 18.42, -33.92);
  const HOB = st('hob', 'Hobart', 147.33, -42.88);
  const halcyon: Chapter[] = [];
  {
    const truth: LngLat = [40, -30];
    halcyon.push({
      n: 1,
      title: 'Ballast',
      day: utc(7, 3),
      dateLabel: '3 July · 31,000 metres',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      lesson: 'Kamala’s atoll is a <b>station</b> now. Every person you find makes the next one easier.',
      places: [ISLAND, CPT, PER],
      truth,
      fixName: 'Pushpak, first night',
      view: { center: [45, -15], zoom: 2.5 },
      grade: [150, 450],
      script: [
        { who: 'narrator', text: 'Kamala calls at the usual hour. She does not say hello. She has never said hello.' },
        { who: 'ghost', label: 'KAMALA', text: 'I have one for you. He is very high up and very calm, which worries me.' },
        { who: 'voice', label: 'PUSHPAK', text: 'Good evening. Kabir Sethi, balloon Pushpak, solo, launched from the Deccan and going round the world the slow way. A cosmic ray or something like it has killed my navigation computer. I can see the curve of the Earth. I cannot see where on it I am.' },
        { who: 'ghost', label: 'KAMALA', text: `He bears ${brg(GHOST, truth)} from my atoll.` },
        { who: 'station', label: 'CAPE TOWN', text: `Bearing ${brg(CPT.at, truth)}. Is that Kamala? We thought she was a rumour.` },
      ],
      outcome: {
        fix: '"South of Madagascar," Kabir says, pleased. "I had hoped so. The jet stream should carry me east from here. Should."',
        near: 'Near enough for a man who cannot steer. He thanks you gravely and returns to watching the stars.',
        lost: '"I do not think so," Kabir says. "I would be able to see Kilimanjaro, and I cannot." Kamala sighs audibly.',
      },
    });
  }
  {
    const truth: LngLat = [75, -38];
    const day = utc(7, 5);
    // Local noon: the minute the sun stands on his meridian.
    let noon = 0;
    let best = Infinity;
    for (let m = 0; m < 1440; m++) {
      const d = Math.abs(((sunPosition(at(day, m)).lng - truth[0] + 540) % 360) - 180);
      if (d < best) [best, noon] = [d, m];
    }
    halcyon.push({
      n: 2,
      title: 'Noon sight',
      day,
      dateLabel: '5 July · high noon',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      lesson:
        'At local noon the sun is <b>due north</b> (or due south) of you. So you are on the sextant circle, directly below the sun clock’s bright dot.',
      places: [ISLAND, CPT, PER],
      recap: {
        fix: 'Two days on the jet stream. Kabir has been reading you poetry at what he says is dawn.',
        near: 'Two days on the jet stream. Kabir has stopped asking whether you are sure.',
        lost: 'Two days on the jet stream. Kabir found Madagascar himself, by looking down, and has been tactful about it.',
      },
      truth,
      fixName: 'Pushpak, noon sight',
      view: { center: [75, -15], zoom: 2.4 },
      grade: [150, 450],
      script: [
        { who: 'narrator', text: 'He is too far east for Cape Town and too far south for anyone else. Even Kamala has only a whisper.' },
        { who: 'ghost', label: 'KAMALA', text: 'I cannot give you a bearing I would put my name to. You will have to do this the way sailors did it for three hundred years.' },
        { who: 'voice', label: 'PUSHPAK', text: 'I have been watching the sun climb all morning. It has just stopped climbing. That is noon, here, wherever here is.' },
        { who: 'voice', label: 'PUSHPAK', text: `At its highest it stood ${shot(at(day, noon), truth)} degrees above the horizon, due north of me. The time was ${hhmm(noon)} Zulu.` },
        { who: 'narrator', text: 'One shot. But a shot at noon is worth two: it tells you his distance from the sun, and that the sun is exactly north.' },
      ],
      outcome: {
        fix: 'You give him a latitude and a longitude from a single look at the sun. "Kamala says you have just reinvented the noon sight," Kabir reports. "She says it only took you a month."',
        near: 'Your longitude is good and your latitude is not, or the other way round. Kabir splits the difference with a guess of his own.',
        lost: '"That would put the sun to my south," Kabir says gently. "I assure you it is to my north."',
      },
    });
  }
  {
    const truth: LngLat = [128, -41];
    const day = utc(7, 8);
    const set = sunClue(day, truth, 'set');
    halcyon.push({
      n: 3,
      title: 'Descent',
      day,
      dateLabel: '8 July · coming down',
      tools: ['bearing', 'ring', 'sun', 'sextant'],
      places: [PER, HOB, ISLAND],
      recap: {
        fix: 'The envelope has a tear in it. Kabir mentions this the way other people mention rain.',
        near: 'The envelope has a tear in it. Kabir mentions this the way other people mention rain.',
        lost: 'The envelope has a tear in it. Kabir has been navigating by his own sums since noon on the fifth, and says they are holding up.',
      },
      truth,
      fixName: 'Pushpak, splashdown',
      view: { center: [128, -30], zoom: 2.7 },
      grade: [130, 420],
      script: [
        { who: 'voice', label: 'PUSHPAK', text: 'I am losing helium and therefore altitude. I will be in the sea within the hour. I should like someone to know which sea.' },
        { who: 'voice', label: 'PUSHPAK', text: `Earlier today, at 01:00 Zulu, I shot the sun at ${shot(at(day, 60), truth)} degrees. I have not been able to shoot it since. I am sinking through cloud.` },
        { who: 'station', label: 'HOBART', text: `We have him. Bearing ${brg(HOB.at, truth, 3)}, plus or minus four. It is a poor night for it.` },
        { who: 'voice', label: 'PUSHPAK', text: `Below the cloud now. The sun is setting. ${hhmm(set)} Zulu. It is really very beautiful.` },
        { who: 'ghost', label: 'KAMALA', text: 'A morning shot, a bad bearing and a sunset. I have found people with less. So have you.' },
      ],
      outcome: {
        fix: 'A cray boat out of Esperance has him aboard before the gondola finishes sinking. He asks them to save the sextant first.',
        near: 'The boats work a search line through the night and find him at first light, sitting on the gondola, reading.',
        lost: 'The boats search the wrong hundred miles of the Bight. A Navy patrol aircraft finds him the next afternoon. He waves.',
      },
    });
  }

  const count = (g: Grade[], k: Grade) => g.filter((x) => x === k).length;

  return [
    {
      id: 'kestrel',
      title: 'Garuda',
      tagline: 'A pilot loses her instruments over the Atlantic. You are the only one who hears her.',
      dates: '17 – 24 June',
      unlockAfter: [],
      chapters: kestrel,
      ending: (g) => {
        if (g[g.length - 1] === 'lost') {
          return {
            title: 'Open water',
            text: [
              'A container ship finds her two days later, sunburnt and furious and alive, eleven hundred kilometres from anywhere.',
              'A month on, a postcard reaches the radio club, addressed only to "the night shift". On the back, in block capitals: CHECK YOUR WORKING.',
            ],
          };
        }
        if (count(g, 'fix') >= 5) {
          return {
            title: 'The night shift',
            text: [
              'They pull her out of the water at last light. She is on the radio before she is out of the survival blanket.',
              '"Six times," she says. "Six times you found me with a pencil." A pause. "I have a brother on an ice floe and I gave a ship your frequency. I hope that is all right."',
            ],
          };
        }
        return {
          title: 'Last light',
          text: [
            'They pull her out of the water with minutes of daylight to spare.',
            'You were not always right. But you were always there. She sends a photograph of the raft. On the back: "I told some people about you. Expect calls."',
          ],
        };
      },
    },
    {
      id: 'marguerite',
      title: 'The Samudra Tara',
      tagline: 'A survey ketch, dismasted in the storm Garuda flew through. Her mate has heard about you.',
      dates: '22 – 25 June',
      unlockAfter: ['kestrel'],
      chapters: marguerite,
      ending: (g) =>
        g[g.length - 1] === 'lost'
          ? {
              title: 'Found by accident',
              text: [
                'All four of the Samudra Tara’s crew come home. None of the credit is yours, and Lakshmi Pillai makes sure you know it.',
                'She writes anyway. "You were wrong at the end. You were right when it was dark and I needed someone to be. I have recommended you to nobody."',
              ],
            }
          : {
              title: 'Adequate',
              text: [
                'The Samudra Tara is towed into Port Blair with her whale counts intact and her crew arguing about whose fault the masthead was.',
                'Lakshmi Pillai sends a chart of the Indian Ocean. Your three fixes are marked on it in red pencil, each with a small tick. Beside the last she has written: "Arjun says you found him too. Small world, for such a large one."',
              ],
            },
    },
    {
      id: 'vega',
      title: 'Dhruva Drift',
      tagline: 'Two people on Arctic sea ice, under a sun that never sets. One of them is Garuda’s brother.',
      dates: '22 – 24 June',
      unlockAfter: ['kestrel'],
      chapters: vega,
      ending: (g) =>
        g[g.length - 1] === 'lost'
          ? {
              title: 'Extremely polite',
              text: [
                'The icebreaker finds them in the end. Arjun Nair loses two toenails and none of his manners.',
                '"My sister says you are never wrong," he tells you. "I intend to correct her."',
              ],
            }
          : {
              title: 'The small half',
              text: [
                'The helicopter lifts them off a piece of ice the size of a tennis court. Tsering keeps the sextant. Arjun keeps the empty pickle jar.',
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
                'So now there are two of you: one on an atoll off Malabar, one on an island of your own, and between you the whole dark half of the world.',
                'The next night the frequency opens at the usual hour. Kamala reads you a bearing. Then a second voice comes up under the static, young and frightened, saying "any station, any station".',
                'You pick up the pencil.',
              ],
            }
          : {
              title: 'Check your working',
              text: [
                'Kamala does not give up on you. She has, she points out, nothing but time.',
                'The next night the frequency opens at the usual hour. She reads you a bearing, slowly, as if to a student. Then a second voice comes up under the static, saying "any station, any station".',
                'You pick up the pencil.',
              ],
            },
    },
    {
      id: 'halcyon',
      title: 'Pushpak',
      tagline: 'A balloonist at the edge of space who cannot steer. Kamala found him. She wants to see what you do.',
      dates: '3 – 8 July',
      unlockAfter: ['numbers'],
      chapters: halcyon,
      ending: (g) =>
        g[g.length - 1] === 'lost'
          ? {
              title: 'He waves',
              text: [
                'Kabir Sethi is fished out of the Southern Ocean a day late and entirely unbothered.',
                '"You will get better," Kamala tells you afterwards. "I did. It took eleven years." She gives you a bearing. It is someone new.',
              ],
            }
          : {
              title: 'The slow way round',
              text: [
                'Kabir Sethi comes ashore in Esperance with a sextant, a wet book and no balloon.',
                'He writes to you both, care of a radio club and an atoll that is not on most maps. "I am told there are two of you now. I should think the dark half of the world sleeps a little better for it."',
                'Kamala reads it aloud on the air. Then she gives you a bearing. It is someone new.',
              ],
            },
    },
  ];
}

/** `leniency` scales the error thresholds: above 1 is more forgiving. */
export function gradeFix(ch: Chapter, guess: LngLat, leniency = 1): { km: number; grade: Grade } {
  const km = distanceKm(guess, ch.truth);
  return { km, grade: km <= ch.grade[0] * leniency ? 'fix' : km <= ch.grade[1] * leniency ? 'near' : 'lost' };
}

// =================================================================== player-made cases

/** Stations a composer can call on. Includes everyone from the built-in cases. */
export const STATIONS: Place[] = [
  REY, LIS, LYR, DIK, PBL, SIN, PER,
  st('cok', 'Kochi', 76.27, 9.93),
  st('cmb', 'Colombo', 79.86, 6.93), // not used by the built-in cases any more; kept so older share links still open
  st('bom', 'Mumbai', 72.88, 19.08),
  st('stj', "St. John's", -52.71, 47.56),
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
  const voice = (text: string): Line => ({ who: 'voice', label: who, text, ...(sig.v ? { as: `caller-${sig.v}` } : {}) });
  return ch.c.map((c): Line => {
    if (c.k === 'b' || c.k === 'r') {
      const s = station(c.s)!;
      if (c.k === 'r') return voice(`By my reckoning I am ${Math.round(distanceKm(s.at, ch.p))} kilometres from ${s.name}.`);
      return {
        who: 'station',
        label: s.name.toUpperCase(),
        text: c.e
          ? `Something in the static. Bearing ${brg(s.at, ch.p, c.e)}, give or take three degrees.`
          : `We hear them. Bearing ${brg(s.at, ch.p)} from us.`,
      };
    }
    if (c.k === 's') {
      const m = sunEventMinute(day, ch.p, c.w);
      return voice(m < 0 || m >= 1440 ? `There is no sun${c.w} here today.` : `Sun${c.w} here was at ${hhmm(m)} Zulu.`);
    }
    if (c.k === 'x') {
      const alt = sunAltitude(at(day, c.m), ch.p);
      return voice(
        `At ${hhmm(c.m)} Zulu the sun stood ${Math.abs(alt).toFixed(1)} degrees ${alt >= 0 ? 'above' : 'below'} the horizon.`,
      );
    }
    return prev
      ? voice(`Since my last position I have run ${Math.round(distanceKm(prev.p, ch.p))} kilometres on a course of ${brg(prev.p, ch.p)}.`)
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

const WATCH_CALLS = ['Bulbul', 'Koel', 'Hornbill', 'Sarus', 'Neelkanth', 'Chakor', 'Hudhud', 'Baaz', 'Papiha', 'Titar', 'Shikra', 'Mayura'];
export const WATCH_TROUBLE = [
  'Lost the mast and the antenna with it. This handheld is all I have.',
  'Chartplotter is a black rectangle. Paper charts went overboard an hour ago.',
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

export const watchTier = (level: number) => WATCH_TIERS[Math.floor((level - 1) / 2) % WATCH_TIERS.length];

/**
 * Night `level` of the watch. Clue types cycle through five tiers, two nights each;
 * every full cycle the acceptable error shrinks. `attempt` reshuffles a failed night.
 */
export function watchStory(level: number, attempt: number): Story {
  const rng = mulberry32(level * 7919 + attempt * 104729 + 17);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
  const tier = Math.floor((level - 1) / 2) % WATCH_TIERS.length;
  const cycle = Math.floor((level - 1) / (WATCH_TIERS.length * 2));

  for (let tries = 0; tries < 400; tries++) {
    const [w, e, lo, hi] = pick(OPEN_WATER);
    const p: LngLat = [+(w + rng() * (e - w)).toFixed(2), +(lo + rng() * (hi - lo)).toFixed(2)];
    const d = new Date(Date.UTC(2026, Math.floor(rng() * 12), 1 + Math.floor(rng() * 28)));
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
    const budget = clues.length;
    const taken = new Set(clues.flatMap((c) => (c.k === 'b' || c.k === 'r' ? [c.s] : [])));
    const more: Clue[] = [];
    for (const x of near) {
      if (more.length === 2) break;
      if (!taken.has(x.s.id)) more.push(tier >= 3 ? { k: 'b', s: x.s.id, e: err() } : { k: 'b', s: x.s.id });
    }
    for (const w of sun) if (!clues.some((c) => c.k === 's' && c.w === w) && more.length < 3) more.push({ k: 's', w });
    clues = [...clues, ...more].slice(0, 5);
    for (let i = clues.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [clues[i], clues[j]] = [clues[j], clues[i]];
    }

    const call = pick(WATCH_CALLS);
    const story = signalStory('watch', {
      t: 'The Watch',
      f: call,
      by: 'the watch',
      ch: [
        {
          t: `Night ${level}`,
          i: pick(WATCH_TROUBLE),
          w: `${call} to night shift: position received. We are on our way home.`,
          p,
          d: date,
          c: clues,
          g,
        },
      ],
    });
    const ch = story.chapters[0];
    const answers = ch.script.slice(2);
    ch.script = [
      {
        who: 'narrator',
        text: `Night ${level} on the watch. Somebody new, somewhere dark, on a battery that is nearly flat. There is time for ${budget === 2 ? 'two' : 'three'} questions. Ask for lines that will cross.`,
      },
      ch.script[1],
    ];
    ch.asks = {
      budget,
      seconds: 60 + 35 * budget,
      options: clues.map((c, i) => {
        const name = c.k === 'b' || c.k === 'r' ? station(c.s)!.name : '';
        const [q, you] =
          c.k === 'b'
            ? [`Ask ${name} for a bearing`, `${name}, night shift. Do you have a bearing on that carrier?`]
            : c.k === 'r'
              ? [`Ask how far they are from ${name}`, `${call}, how far do you make it to ${name}?`]
              : c.k === 's'
                ? [`Ask when the sun ${c.w === 'rise' ? 'rose' : 'set'}`, `${call}, what time did the sun ${c.w === 'rise' ? 'come up' : 'go down'}?`]
                : c.k === 'x'
                  ? [`Ask for their ${hhmm(c.m)} sun sight`, `${call}, read me your ${hhmm(c.m)} Zulu sun sight.`]
                  : ['', ''];
        return { q, you, answer: answers[i] };
      }),
    };
    // Nobody sent this one, so nobody is waiting to gloat.
    ch.outcome.lost = 'Wrong water. The search finds nothing, and the frequency stays empty for the rest of the night.';
    return story;
  }
  throw new Error(`Could not generate watch level ${level}`);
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
  const kochi = st('cok', 'Kochi', 76.27, 9.93);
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
      { who: 'station', label: 'PORT BLAIR', text: 'This is Anjali, Port Blair. Welcome to the night shift. There is a weather buoy adrift in the Bay of Bengal. It has a beacon. Find it for me.' },
      { who: 'station', label: 'PORT BLAIR', text: `From here the beacon bears ${String(steps[0].deg).padStart(3, '0')}.` },
      { who: 'station', label: 'KOCHI', text: `Kochi has it too. Bearing ${String(steps[1].deg).padStart(3, '0')} from us.` },
      { who: 'you', label: 'YOU', text: 'Two bearings. Stand by.' },
    ],
    outcome: {
      fix: '"That is our buoy," Anjali says. "Good. The real ones will be frightened and they will not give you tidy numbers. But it is always this: lines on a chart, and where they cross." A pause. "There is a pilot due over the Atlantic tomorrow night. Garuda. Listen for her."',
      near: '"Close," Anjali says. "A boat would find it from there. Put the cross exactly where the lines meet next time; people are smaller than buoys." A pause. "There is a pilot due over the Atlantic tomorrow night. Garuda. Listen for her."',
      lost: '"No," Anjali says, not unkindly. "Look at where your two lines cross and put the mark there. You can run this check again whenever you like." A pause. "There is a pilot due over the Atlantic tomorrow night. Garuda. Listen for her."',
    },
  };
  return {
    steps,
    story: {
      id: 'drill',
      title: 'Radio check',
      tagline: 'Two minutes, one buoy, nothing at stake. Learn the desk.',
      dates: '16 June',
      unlockAfter: [],
      chapters: [chapter],
      ending: () => ({ title: 'Radio check', text: [] }),
    },
  };
}
