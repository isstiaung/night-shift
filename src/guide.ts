/**
 * The guide: what is on the screen, what the words on the radio mean, and a unit
 * converter. Also the first-run walkthrough that points at each part of the screen,
 * and the dotted underlines that explain a term where it is used in the logbook.
 */

const KN = 1.852; // km in a nautical mile, and km/h in a knot
const MI = 1.609344; // km in a statute mile

interface Term {
  id: string;
  name: string;
  /** What to underline in the logbook (a regular expression source), if anything. */
  match?: string;
  text: string;
}

/** Longer phrases first: the first alternative that matches wins. */
export const TERMS: Term[] = [
  {
    id: 'gmt',
    name: 'GMT',
    match: 'GMT',
    text: 'The time at Greenwich, in England. Everyone on the radio uses it, so nobody has to ask which time zone. The sun clock on the desk is in GMT.',
  },
  {
    id: 'bearing',
    name: 'Bearing',
    match: 'bearings?|bears',
    text: 'A direction in degrees, clockwise from north: 000 is north, 090 east, 180 south, 270 west. North-east is 045, south-east 135, south-west 225, north-west 315. A station’s bearing is the direction the signal came from, seen from that station. It says which way, not how far.',
  },
  {
    id: 'fix',
    name: 'Fix',
    match: 'fix(?:es)?',
    text: 'A position you have worked out. One line is not a fix; where two lines cross is.',
  },
  {
    id: 'ring',
    name: 'Distance ring',
    match: 'distance rings?',
    text: 'A circle on the map: every place that is one distance from a point. If you know how far someone has gone from a place but not which way, they are somewhere on the ring. Speed × time = distance.',
  },
  {
    id: 'heading',
    name: 'Heading',
    match: 'heading',
    text: 'The direction a ship or plane is travelling, in the same degrees as a bearing. “Heading 220” is south-west.',
  },
  {
    id: 'sunline',
    name: 'Sunrise and sunset line',
    text: 'At any instant the sun is rising along one line across the Earth and setting along another. If someone tells you the minute the sun touched their horizon, set the sun clock to that time: they are on the line.',
  },
  {
    id: 'sextant',
    name: 'Sextant',
    match: 'sextant',
    text: 'An instrument that measures how high the sun is above the horizon, in degrees. At a given time, everyone who sees the sun at one height is standing on one circle. The sextant tool draws it.',
  },
  {
    id: 'noon',
    name: 'Noon',
    match: 'noon',
    text: 'Local noon is the moment the sun is highest in the sky, not 12:00 on a clock. Two places with noon at the same instant are on the same north–south line.',
  },
  {
    id: 'curve',
    name: 'Why the lines curve',
    text: 'A bearing line is the shortest path across a globe. It looks straight on the globe and curved on a flat map.',
  },
  {
    id: 'equator',
    name: 'Equator and the tropics',
    match: 'equator|Tropic of Cancer|Tropic of Capricorn',
    text: 'Dashed lines round the globe. The Equator is halfway between the poles. The Tropic of Cancer (north) and the Tropic of Capricorn (south) mark how far from the Equator the sun is ever straight overhead. Around 21 June it is overhead on the Tropic of Cancer.',
  },
  { id: 'floe', name: 'Floe', match: 'floes?', text: 'A sheet of floating sea ice. It drifts with wind and current, so a camp on one moves.' },
  { id: 'knot', name: 'Knot', text: 'A speed used at sea and in the air: 1.852 km/h. The stories here give speeds in kilometres an hour, but the converter above knows knots too.' },
];

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const marked = TERMS.filter((t) => t.match);
const finder = new RegExp(`\\b(?:${marked.map((t) => `(${t.match})`).join('|')})\\b`, 'gi');

/**
 * Underline the first use of each term in a piece of logbook text, with its meaning as
 * a tooltip. Pass the same `seen` set for a whole chapter to mark each term once in it. `html` must already be escaped plain text: it has no tags to trip over.
 */
export function gloss(html: string, seen = new Set<string>()): string {
  return html.replace(finder, (word, ...groups: (string | undefined)[]) => {
    const t = marked[groups.findIndex((g, i) => i < marked.length && g !== undefined)];
    if (!t || seen.has(t.id)) return word;
    // "GMT" is an abbreviation; do not mark a lower-case word that happens to spell it.
    if (t.id === 'gmt' && word !== 'GMT') return word;
    seen.add(t.id);
    return `<button type="button" class="term" data-term="${t.id}" title="${attr(t.text)}">${word}</button>`;
  });
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const num = (n: number, digits = 0) => n.toLocaleString('en', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

interface Hooks {
  /** Is a chapter on screen, with nothing running that a walkthrough would interrupt? */
  canTour: () => boolean;
  /** Can a distance be dropped into the ring tool right now? */
  canRing: () => boolean;
  /** The walkthrough opened or closed. */
  onTour: () => void;
  /** Phones show one panel at a time. */
  setPanel: (m: 'story' | 'desk' | 'map') => void;
  /** Put a distance into the range-ring tool. */
  useRing: (km: number) => void;
  /** Something else that shares the guide's place on screen. */
  closeOthers: () => void;
}
let hooks: Hooks;
const phone = () => innerWidth < 900;

// ------------------------------------------------------------------ the panel
export const guideOpen = () => !$('#guide').hidden;
export function toggleGuide(open = $('#guide').hidden, term?: string) {
  const panel = $('#guide');
  if (open) hooks.closeOthers();
  panel.hidden = !open;
  $('#guide-toggle').setAttribute('aria-expanded', String(open));
  if (!open) return;
  $('#tour-btn').hidden = !hooks.canTour();
  $('#cv-use').hidden = !hooks.canRing();
  panel.querySelectorAll('.g-hit').forEach((e) => e.classList.remove('g-hit'));
  const hit = term && panel.querySelector<HTMLElement>(`[data-def="${term}"]`);
  if (hit) {
    hit.classList.add('g-hit');
    hit.scrollIntoView({ block: 'center' });
  } else {
    panel.querySelector('.nb-body')!.scrollTop = 0;
  }
}

// ------------------------------------------------------------------ converter
function convert() {
  const v = Number($<HTMLInputElement>('#cv-speed').value);
  const unit = $<HTMLSelectElement>('#cv-speed-u').value;
  const kmh = unit === 'kn' ? v * KN : unit === 'mph' ? v * MI : v;
  const ok = Number.isFinite(v) && v >= 0 && $<HTMLInputElement>('#cv-speed').value.trim() !== '';
  const others = [
    unit !== 'kn' && `${num(kmh / KN, 1)} knots`,
    unit !== 'kmh' && `${num(kmh, 1)} km/h`,
    unit !== 'mph' && `${num(kmh / MI, 1)} mph`,
  ].filter(Boolean);
  $('#cv-speed-out').textContent = ok ? `= ${others.join(' = ')}` : '';

  const h = Number($<HTMLInputElement>('#cv-h').value) || 0;
  const m = Number($<HTMLInputElement>('#cv-m').value) || 0;
  const km = kmh * (h + m / 60);
  const run = ok && km > 0;
  $('#cv-run-out').textContent = run ? `= ${num(km)} km (${num(km / KN)} nautical miles)` : 'speed × time = distance';
  const use = $<HTMLButtonElement>('#cv-use');
  use.disabled = !run;
  use.dataset.km = String(Math.round(km));

  const d = Number($<HTMLInputElement>('#cv-dist').value);
  const du = $<HTMLSelectElement>('#cv-dist-u').value;
  const dkm = du === 'nm' ? d * KN : du === 'mi' ? d * MI : d;
  const dok = Number.isFinite(d) && d >= 0 && $<HTMLInputElement>('#cv-dist').value.trim() !== '';
  const dothers = [du !== 'km' && `${num(dkm, 1)} km`, du !== 'nm' && `${num(dkm / KN, 1)} nautical miles`, du !== 'mi' && `${num(dkm / MI, 1)} miles`].filter(Boolean);
  $('#cv-dist-out').textContent = dok ? `= ${dothers.join(' = ')}` : '';
}

// ------------------------------------------------------------------ walkthrough
interface Step {
  /** What to point at: every element these selectors find, taken together. None means the open globe. */
  at?: string;
  m?: 'story' | 'desk' | 'map';
  text: string;
}
const steps = (): Step[] => {
  const tap = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
  if (phone())
    return [
      { at: '#mtabs [data-m="story"]', m: 'story', text: `Story is the logbook. Everything said on the radio arrives there, a line at a time. ${tap} it to move on to the next line.` },
      { at: '#mtabs [data-m="desk"]', m: 'desk', text: 'Desk is where you turn what you heard into lines on the globe: a direction from a station, a ring at a distance, the sunrise line at a time.' },
      { at: '#mtabs [data-m="map"]', m: 'map', text: `Map is the globe. Drag to turn it, pinch to zoom. ${tap} where your lines cross to mark your fix.` },
      { at: '#send-btn', m: 'desk', text: 'When the cross is where you think they are, transmit. You are scored on how many kilometres off you were.' },
      { at: '#guide-toggle, #nb-toggle, #snd-toggle', m: 'story', text: 'Guide explains the words (bearing, fix, GMT) and converts units. Notebook keeps your notes and every position you have fixed. Sound sets the volume.' },
    ];
  return [
    { at: '#log', text: `The logbook. Everything said on the radio arrives here, a line at a time. ${tap} it, or press Space, to move on to the next line. Words with a dotted underline are explained if you point at them.` },
    { at: '#desk', text: 'The plotting desk. Turn what you heard into lines on the globe: a direction from a station, a ring at a distance, the sunrise line at a time. Each case adds an instrument.' },
    { text: `The globe. Drag to turn it, scroll to zoom. ${tap} where your lines cross to mark your fix, and drag the cross to adjust it.` },
    { at: '#send-btn', text: 'When the cross is where you think they are, transmit (or press Enter). You are scored on how many kilometres off you were.' },
    { at: '#guide-toggle, #nb-toggle, #snd-toggle', text: 'Guide (G) explains the words (bearing, fix, GMT) and converts units. Notebook (N) keeps your notes and every position you have fixed. Sound sets the volume.' },
  ];
};

let tourAt = -1;
let tourSteps: Step[] = [];
let tourDone: (() => void) | null = null;
let tourPhone = false;
let tourFrom: HTMLElement | null = null;
/** While the walkthrough is up, nothing behind it can be clicked, tabbed to or read out. */
const behind = (off: boolean) => {
  for (const el of document.body.children) if (el.id !== 'tour' && el instanceof HTMLElement) el.inert = off;
};
export const tourOpen = () => tourAt >= 0;

function placeTour() {
  if (tourAt < 0) return;
  const s = tourSteps[tourAt];
  const hole = $('#tour-hole');
  const els = s.at ? [...document.querySelectorAll<HTMLElement>(s.at)].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed') : [];
  let r: { left: number; top: number; right: number; bottom: number };
  if (els.length) {
    const rs = els.map((e) => e.getBoundingClientRect());
    r = { left: Math.min(...rs.map((x) => x.left)), top: Math.min(...rs.map((x) => x.top)), right: Math.max(...rs.map((x) => x.right)), bottom: Math.max(...rs.map((x) => x.bottom)) };
  } else {
    // The open globe: what is left between the logbook and the desk.
    const log = $('#log').getBoundingClientRect();
    const desk = $('#desk').getBoundingClientRect();
    const left = phone() ? 16 : log.right + 24;
    const right = phone() ? innerWidth - 16 : desk.left - 24;
    r = { left, right, top: innerHeight * 0.2, bottom: innerHeight * 0.7 };
  }
  const pad = 6;
  hole.style.left = `${Math.max(4, r.left - pad)}px`;
  hole.style.top = `${Math.max(4, r.top - pad)}px`;
  hole.style.width = `${Math.min(innerWidth - 8, r.right - r.left + pad * 2)}px`;
  hole.style.height = `${Math.min(innerHeight - 8, r.bottom - r.top + pad * 2)}px`;
  // Put the words where the thing being pointed at is not.
  const card = $('#tour-card');
  const mid = (r.top + r.bottom) / 2;
  // On a phone the panel being described fills the top of the screen: keep the words low, above the tabs.
  card.dataset.side = !phone() && mid > innerHeight * 0.55 ? 'top' : 'bottom';
  if (!phone()) {
    // Beside a tall side panel, not on top of it.
    const cx = (r.left + r.right) / 2;
    const wide = r.right - r.left > innerWidth * 0.5;
    card.style.left = wide || !s.at ? '50%' : cx < innerWidth * 0.4 ? '62%' : cx > innerWidth * 0.6 ? '38%' : '50%';
  } else card.style.left = '';
}

function showStep(i: number) {
  tourAt = i;
  const s = tourSteps[i];
  if (s.m && phone()) hooks.setPanel(s.m);
  $('#tour-step').textContent = `${i + 1} / ${tourSteps.length}`;
  $('#tour-text').textContent = s.text;
  const back = $('#tour-back');
  if (i === 0 && document.activeElement === back) $('#tour-next').focus();
  back.hidden = i === 0;
  $('#tour-next').textContent = i === tourSteps.length - 1 ? 'Start' : 'Next';
  // A panel switch on a phone moves things: measure after it has happened.
  requestAnimationFrame(placeTour);
}

/** Point at each part of the screen in turn. `done` runs when it ends, however it ends. */
export function startTour(done?: () => void) {
  // Already running: keep it, and whatever was waiting for it to finish.
  if (tourOpen()) return;
  tourFrom = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  toggleGuide(false);
  hooks.closeOthers();
  tourPhone = phone();
  tourSteps = steps();
  tourDone = done ?? null;
  $('#tour').hidden = false;
  behind(true);
  showStep(0);
  $('#tour-next').focus();
  hooks.onTour();
}
function endTour() {
  if (tourAt < 0) return;
  tourAt = -1;
  $('#tour').hidden = true;
  behind(false);
  if (phone()) hooks.setPanel('story');
  if (tourFrom?.isConnected) tourFrom.focus();
  tourFrom = null;
  const done = tourDone;
  tourDone = null;
  done?.();
  hooks.onTour();
}

// ------------------------------------------------------------------ wiring
export function initGuide(h: Hooks) {
  hooks = h;
  $('#g-terms').innerHTML = TERMS.map((t) => `<div data-def="${t.id}"><dt>${attr(t.name)}</dt><dd>${attr(t.text)}</dd></div>`).join('');
  $('#guide-toggle').addEventListener('click', () => toggleGuide());
  $('#guide-close').addEventListener('click', () => toggleGuide(false));
  $('#tour-btn').addEventListener('click', () => startTour());
  for (const id of ['cv-speed', 'cv-speed-u', 'cv-h', 'cv-m', 'cv-dist', 'cv-dist-u']) $(`#${id}`).addEventListener('input', convert);
  $('#cv-use').addEventListener('click', () => {
    const km = Number($('#cv-use').dataset.km);
    if (!km) return;
    toggleGuide(false);
    hooks.useRing(km);
  });
  convert();

  $('#tour-next').addEventListener('click', () => (tourAt < tourSteps.length - 1 ? showStep(tourAt + 1) : endTour()));
  $('#tour-back').addEventListener('click', () => tourAt > 0 && showStep(tourAt - 1));
  $('#tour-skip').addEventListener('click', endTour);
  addEventListener('resize', () => {
    // Crossing between the phone and desktop layouts changes what there is to point at.
    if (tourOpen() && phone() !== tourPhone) {
      tourPhone = phone();
      tourSteps = steps();
      showStep(Math.min(tourAt, tourSteps.length - 1));
    } else placeTour();
  });
  // Before the game's own keys: while the walkthrough is up, they are its keys.
  addEventListener(
    'keydown',
    (e) => {
      if (!tourOpen()) return;
      if (e.key === 'Escape') endTour();
      else if (e.key === 'ArrowRight') $('#tour-next').click();
      else if (e.key === 'ArrowLeft') $('#tour-back').click();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  // A term in the logbook opens the guide at its meaning.
  document.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('.term');
    if (t?.dataset.term) toggleGuide(true, t.dataset.term);
  });
}
