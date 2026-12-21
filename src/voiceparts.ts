/**
 * Voices for lines that are assembled at run time: The Watch and the clue lines of
 * cases players write. Their text is not known in advance, but it is built from a few
 * set phrases plus numbers and station names, so those pieces are recorded once per
 * voice and joined when the line is spoken.
 *
 * This file is the single description of how a line breaks into pieces. The game uses
 * it to play them; tools/voices/lines.ts uses it to list what must be recorded.
 */
import { callerLines } from './callers';
import { STATIONS, WATCH_TROUBLE } from './story';
import { voiceKey } from './voicekey';

/** People calling in, and the operators who take bearings on them. */
export const CALLERS = ['caller-a', 'caller-b'];
/** The strangers of The Watch and the daily signal are cast by name in callers.ts, from these. */
const ALL_CALLERS = [...CALLERS, 'caller-c', 'caller-d', 'caller-e', 'caller-f'];
export const OPERATORS = ['operator-a', 'operator-b'];

/** The same name always gets the same voice. */
const cast = (label: string, voices: string[]) => voices[parseInt(voiceKey(label, ''), 16) % voices.length];

/**
 * The name a voice's pieces are filed under. The callers were recast, and recordings are cached for a day:
 * a new name keeps anyone from hearing the old voice and the new one in the same sentence.
 */
export const filedAs = (voice: string) => (voice.startsWith('caller') ? `~${voice}-2` : `~${voice}`);
export const partKey = (voice: string, bit: string) => voiceKey(filedAs(voice), bit);

const digits = (s: string) => s.replace(/\D/g, '').split('');
/** A station name is recorded inside its phrase: a name on its own cannot be checked and sounds clipped. */
const FROM_STATION = STATIONS.map((s) => `kilometres from ${s.name}.`);

/** What a caller can say, as [pattern, pieces]. Captured numbers are read digit by digit. */
const CALLER: [RegExp, (m: RegExpMatchArray) => string[]][] = [
  [/^Sun(rise|set) here was at (\d\d:\d\d) GMT\.$/, (m) => [`Sun${m[1]} here was at`, ...digits(m[2]), 'GMT.']],
  [/^There is no sun(rise|set) here today\.$/, (m) => [m[0]]],
  [
    /^At (\d\d:\d\d) GMT the sun stood (\d+)\.(\d) degrees (above|below) the horizon\.$/,
    (m) => ['At', ...digits(m[1]), 'GMT the sun stood', ...digits(m[2]), 'point', m[3], `degrees ${m[4]} the horizon.`],
  ],
  [/^By my estimate I am (\d+) kilometres from (.+)$/, (m) => ['By my estimate I am', ...digits(m[1]), `kilometres from ${m[2]}`]],
  [
    /^Since my last position I have run (\d+) kilometres on a heading of (\d{3})\.$/,
    (m) => ['Since my last position I have run', ...digits(m[1]), 'kilometres on a heading of', ...digits(m[2])],
  ],
  [/^I have no last position to reckon from\.$/, (m) => [m[0]]],
];
const OPERATOR: [RegExp, (m: RegExpMatchArray) => string[]][] = [
  [/^We hear them\. Bearing (\d{3}) from us\.$/, (m) => ['We hear them. Bearing', ...digits(m[1]), 'from us.']],
  [
    /^Something in the static\. Bearing (\d{3}), give or take three degrees\.$/,
    (m) => ['Something in the static. Bearing', ...digits(m[1]), 'give or take three degrees.'],
  ],
];

/** The recorded pieces that make up this line, or null if it is not one we can assemble. */
export function parts(who: string, label: string, text: string, as?: string): { voice: string; bits: string[] } | null {
  if (who === 'station') {
    for (const [re, f] of OPERATOR) {
      const m = text.match(re);
      if (m) return { voice: cast(label, OPERATORS), bits: f(m) };
    }
    return null;
  }
  if (who !== 'voice') return null;
  // A case's author can say which voice their caller has; otherwise the name decides.
  const voice = as && ALL_CALLERS.includes(as) ? as : cast(label, CALLERS);
  if (WATCH_TROUBLE.includes(text) || Object.values(NEAR).includes(text)) return { voice, bits: [text] };
  // A stranger's own words are recorded once, in their voice only.
  if (OWN.get(text) === voice) return { voice, bits: [text] };
  for (const [re, f] of CALLER) {
    const m = text.match(re);
    if (!m) continue;
    const bits = f(m);
    // A distance is only sayable if it is from a station whose name was recorded.
    return bits.every((b) => FIXED.has(b)) ? { voice, bits } : null;
  }
  return null;
}

/** Open water: what a caller says as a search plane closes in. */
export const NEAR = {
  engine: 'I can hear the plane. I can hear the plane!',
  flare: 'Flare away. Look for our flare!',
  over: 'You are right over us. We can see you!',
};

const TEN = '0123456789'.split('');
/** What only the two voices of Open water say. */
const OPEN_WATER_BITS = [...WATCH_TROUBLE, ...Object.values(NEAR)];
/** The clue phrases, which every caller needs. */
const CALLER_BITS = [
  'Sunrise here was at', 'Sunset here was at', 'GMT.',
  'There is no sunrise here today.', 'There is no sunset here today.',
  'At', 'GMT the sun stood', 'point', 'degrees above the horizon.', 'degrees below the horizon.',
  'By my estimate I am',
  'Since my last position I have run', 'kilometres on a heading of',
  'I have no last position to reckon from.',
  ...FROM_STATION,
  ...TEN,
];
const OPERATOR_BITS = ['We hear them. Bearing', 'from us.', 'Something in the static. Bearing', 'give or take three degrees.', ...TEN];
const FIXED = new Set(CALLER_BITS);
/** A stranger's own words, and whose voice they are in. */
const OWN = new Map(callerLines().map((l) => [l.text, l.voice]));

/**
 * Ordinary radio traffic for Open water: what a ship says when nothing is wrong.
 * Each line belongs to one voice and is recorded once.
 */
export const CHATTER: [voice: string, text: string][] = [
  ['caller-a', 'All quiet here. The sea is flat and the tea is hot.'],
  ['caller-b', 'Cook says it is fish curry again. Third night running.'],
  ['operator-a', 'Passing a line of fishing boats to starboard. Lights everywhere.'],
  ['operator-b', 'The barometer is dropping. I do not like the look of that sky.'],
  ['caller-b', 'Engine room reports all normal. Steady as she goes.'],
  ['operator-a', 'Has anybody got the cricket score? We lost the signal at tea.'],
  ['caller-a', 'Routine check. All well on board, nothing to report.'],
  ['operator-b', 'The swell is building from the south west. We are securing the deck.'],
  ['caller-a', 'We have dolphins on the bow. The whole crew is out watching.'],
  ['operator-a', 'The moon is up. You could read a chart by it tonight.'],
  ['caller-b', 'Changing the watch now. Good night to anyone listening.'],
  ['operator-b', 'Rain is coming through in sheets. We cannot see a thing.'],
  ['operator-a', 'Radar shows weather ahead. We are altering course to go around it.'],
  ['caller-a', 'Somebody tell the chief his music is too loud again.'],
  ['caller-b', 'Cargo is secure. We are making good speed for home.'],
  ['operator-b', 'Is that lightning to the north? I am counting the seconds.'],
  ['caller-a', 'Night shift, this is a friendly ship. Just saying hello.'],
  ['operator-a', 'We are out of milk powder. Morale is suffering.'],
  ['operator-b', 'The stars are out. The second mate is practising with the sextant.'],
  ['caller-b', 'Nothing out here but us and the dark. All well.'],
];

/** Every piece that has to exist as a recording, for each voice. */
export function allParts(): { voice: string; bit: string }[] {
  return [
    ...CALLERS.flatMap((voice) => OPEN_WATER_BITS.map((bit) => ({ voice, bit }))),
    ...ALL_CALLERS.flatMap((voice) => CALLER_BITS.map((bit) => ({ voice, bit }))),
    ...callerLines().map((l) => ({ voice: l.voice, bit: l.text })),
    ...OPERATORS.flatMap((voice) => OPERATOR_BITS.map((bit) => ({ voice, bit }))),
    ...CHATTER.map(([voice, bit]) => ({ voice, bit })),
  ];
}
