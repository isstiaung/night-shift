import './style.css';
import { bearing, destination, distanceKm, fmtKm, hhmm, R_KM, sunPosition, type LngLat } from './geo';
import { PLOT_COLORS, StoryMap, type Plot, type TrailPoint } from './map';
import { freshMemory, startLive, type LiveMemory } from './live';
import * as sound from './sound';
import { packSave, unpackSave } from './savelink';
import { isLand } from './land.gen';
import { machine } from './state';
import { gloss, guideOpen, initGuide, startTour, toggleGuide, tourOpen } from './guide';
import {
  buildUniverse,
  type Line,
  type Mark,
  type Level,
  LEVELS,
  chapterSolvable,
  clueLines,
  decodeReply,
  decodeSignal,
  drill as buildDrill,
  encodeReply,
  encodeSignal,
  HOMES,
  MAX_SIGNAL_CHAPTERS,
  gradeFix,
  signalStory,
  STATIONS,
  WHYS,
  watchStory,
  watchTier,
  type Chapter,
  type Clue,
  type Grade,
  type Signal,
  type SignalChapter,
  type Story,
  type Tool,
} from './story';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtPos = ([lng, lat]: LngLat) =>
  `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lng).toFixed(1)}°${lng >= 0 ? 'E' : 'W'}`;
const GRADE_LABEL: Record<Grade, string> = { fix: 'Good fix', near: 'Near miss', lost: 'Wrong water' };
const COARSE = matchMedia('(pointer: coarse)').matches;
const MARK_HINT = `${COARSE ? 'Tap' : 'Click'} the map to mark the position`;
const TOOLS: Tool[] = ['bearing', 'ring', 'sun', 'sextant', 'star'];

type Phase = 'title' | 'board' | 'compose' | 'play' | 'result' | 'blocked' | 'ending' | 'live';
/** Any screen can be left for one of these: by a button, by Back, or by a link. */
const SCREENS: Phase[] = ['title', 'board', 'compose', 'live', 'play', 'blocked', 'ending'];
/** Which screen is up. A result only ever follows play; everything else is a screen you can walk to. */
const phaseM = machine<Phase>(
  'phase',
  'title',
  { title: SCREENS, board: SCREENS, compose: SCREENS, live: SCREENS, blocked: SCREENS, ending: SCREENS, play: [...SCREENS, 'result'], result: SCREENS },
  (p) => {
    // Panels that are slid off screen must not take keyboard focus.
    const story = p === 'play' || p === 'result' || p === 'blocked';
    document.querySelector('#log')?.toggleAttribute('inert', !story);
    document.querySelector('#desk')?.toggleAttribute('inert', !story);
    document.querySelector('#compose')?.toggleAttribute('inert', p !== 'compose');
    // Off the logbook, nothing is on the air and the map is back to marking.
    if (!story) {
      call.to('silent');
      mode.to('mark');
    }
  },
);
const phase = () => phaseM.is;
const setPhase = (p: Phase) => phaseM.to(p);
// The title is where it starts, and the panels behind it are out of reach.
for (const id of ['#log', '#desk', '#compose']) document.querySelector(id)?.toggleAttribute('inert', true);
/** The call on the air: nothing yet, being spoken a line at a time, or heard to the end. */
const call = machine<'silent' | 'speaking' | 'heard'>('call', 'silent', { silent: ['speaking'], speaking: ['heard', 'silent'], heard: ['speaking', 'silent'] }, (to) =>
  document.querySelector('#script')?.classList.toggle('revealing', to === 'speaking'),
);
/** The chapter clock. Paused while the player is being shown round or the page is out of sight. */
const clock = machine<'off' | 'running' | 'paused'>('clock', 'off', { off: ['running'], running: ['paused', 'off'], paused: ['running', 'off'] });
/** Playing a finished chapter again: not, under way, or transmitted and waiting to go back to the ending. */
const replay = machine<'no' | 'playing' | 'spent'>('replay', 'no', { no: ['playing'], playing: ['spent', 'no'], spent: ['playing', 'no'] });
/** What a click on the map does. */
const mode = machine<'mark' | 'measure'>('mode', 'mark', { mark: ['measure'], measure: ['mark'] });

// ------------------------------------------------------------------ save
interface Result {
  km: number;
  grade: Grade;
  /** The level it was played at. */
  level?: Level;
  /** Where they really were, and what the fix is called: a case played again or at another level moves its places. */
  at?: LngLat;
  name?: string;
}
interface Progress {
  /** Index of the next chapter to play; equals chapters.length when the case is closed. */
  chapter: number;
  results: Result[];
  /** How many times a chapter of this finished case has been played again. Each time moves its places on. */
  turn?: number;
}
interface Pin {
  key: string;
  src: string;
  label: string;
  text: string;
}
interface Save {
  v: 2;
  /** Which version of the built-in script this progress was made against. */
  rev?: number;
  /** Which of the three worlds this save is in: fixes the places the cases share. */
  route?: number;
  /** Chapters left unfinished: hints taken and seconds left on the clock, by chapter. */
  sits?: Record<string, { hints: number; secs?: number }>;
  stories: Record<string, Progress>;
  notes: string;
  pins: Pin[];
  profile: { callsign: string; level: Level; home: string; why: string; sound: boolean; volVoice: number; volFx: number; /** Has been shown round the screen. */ toured?: boolean; /** Whose voice says the player's lines: 'a', 'b' or 'off'. */ voice?: string };
  /** The endless mode: which night you are on and how it has gone. */
  watch: {
    level: number; attempt: number; streak: number; best: number; fixes: number; total: number;
    /** Tonight's questions: which were asked and how much battery is left, so leaving does not refill it. */
    ask?: { key: string; asked: number[]; secs: number };
  };
  /** Open water: best shift, and the ships that carry over between shifts. */
  live?: Partial<LiveMemory>;
  /** Encoded signals: ones you received and ones you made. */
  signals: string[];
  /** Ids of the signals this player composed. */
  mine: string[];
  /** Encoded replies: how other people did on your signals. */
  replies: string[];
  /** Earlier versions of signals you re-shared, by id, pointing at the current one: their replies still count. */
  was?: Record<string, string>;
}

/** How much each level stretches or shrinks the allowed error. */
const LENIENCY: Record<Level, number> = { apprentice: 1.75, operator: 1, veteran: 0.5 };

const KEY = 'night-shift:v2';
const OLD_KEY = 'dead-reckoning:v1';
/** The built-in cases, written for this player's persona. */
let base: Story[] = [];
/** The case a chapter of which is being played again, if any. */
let replayOf = '';
/** Built-in cases plus any shared signals. Rebuilt whenever the persona or signal list changes. */
let universe: Story[] = [];
const storyById = (id: string) => universe.find((s) => s.id === id)!;

/** Stable id for a shared signal, so progress survives reloads. */
function signalId(code: string): string {
  let h = 5381;
  for (let i = 0; i < code.length; i++) h = ((h * 33) ^ code.charCodeAt(i)) >>> 0;
  return `sig-${h.toString(36)}`;
}
function rebuildUniverse() {
  // A case being played again is one turn on from where it was left. The turn is only saved once the replay is transmitted.
  base = buildUniverse({ home: save.profile.home, why: save.profile.why }, { level: save.profile.level, route: save.route ?? 0, turn: (id) => (save.stories[id]?.turn ?? 0) + (replayOf === id ? 1 : 0) });
  const extra: Story[] = [];
  for (const code of save.signals) {
    const sig = decodeSignal(code);
    if (sig) extra.push(signalStory(signalId(code), sig));
  }
  universe = [...base, ...extra];
}

/** Goes up when built-in chapters change so much that half-finished progress no longer fits. */
const SCRIPT_REV = 2;
/**
 * Revision 2 rerouted Hornbill from chapter 3 on and moved the Coral Star. Finished
 * cases stay finished. A case left part-way goes back to the last chapter that is unchanged.
 */
function migrate(s: Save): Save {
  if ((s.rev ?? 1) >= SCRIPT_REV) return s;
  const cut = (id: string, total: number, keep: number) => {
    const p = s.stories[id];
    if (p && p.chapter < total && p.chapter > keep) s.stories[id] = { chapter: keep, results: p.results.slice(0, keep) };
  };
  cut('kestrel', 6, 2);
  cut('marguerite', 3, 0);
  s.rev = SCRIPT_REV;
  return s;
}
function freshSave(): Save {
  return {
    v: 2,
    rev: SCRIPT_REV,
    route: Math.floor(Math.random() * 3),
    stories: {},
    notes: '',
    pins: [],
    profile: { callsign: '', level: 'operator', home: '', why: '', sound: true, volVoice: 0.8, volFx: 0.8 },
    signals: [],
    mine: [],
    replies: [],
    watch: { level: 1, attempt: 0, streak: 0, best: 0, fixes: 0, total: 0 },
  };
}
function loadSave(): Save {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Save | null;
    if (s && s.v === 2 && s.stories) {
      const f = freshSave();
      // A save from before there were routes is on the first one, where its chapters still are.
      // Unfinished-chapter state from before it was kept per chapter.
      const was = (s as { sit?: { key: string; hints: number; secs?: number } }).sit;
      if (was?.key) (s.sits ??= {})[was.key] = { hints: was.hints, ...(was.secs !== undefined ? { secs: was.secs } : {}) };
      delete (s as { sit?: unknown }).sit;
      return migrate({ ...f, ...s, rev: s.rev, route: s.route ?? 0, profile: { ...f.profile, ...s.profile }, watch: { ...f.watch, ...s.watch } });
    }
    // Carry over progress from the single-story version.
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? 'null') as Progress | null;
    if (old && Array.isArray(old.results)) {
      return migrate({ ...freshSave(), rev: 1, route: 0, stories: { kestrel: { chapter: old.chapter, results: old.results } } });
    }
  } catch {
    /* no storage — play without saving */
  }
  return freshSave();
}
let save = loadSave();
rebuildUniverse();
/**
 * Lines another case will ask for go into the notebook by themselves. This also catches up a
 * player who heard them before that was so: every such line in a chapter they have finished.
 */
function keepNotes() {
  let added = false;
  for (const s of universe)
    s.chapters.forEach((c) => {
      if (!save.stories[s.id]?.results[c.n - 1]) return;
      // Veterans pin their own.
      if (save.profile.level === 'veteran') return;
      c.script.forEach((l, i) => {
        const key = `${s.id}:${c.n}:${i}`;
        if (!l.keep || save.pins.some((p) => p.key.startsWith(`${s.id}:${c.n}:`) && p.text === l.text)) return;
        save.pins.push({ key, src: `${s.title} · ch ${c.n}`, label: l.label ?? '', text: l.text });
        added = true;
      });
    });
  if (added) persist();
}
keepNotes();
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    /* ignore */
  }
}
// Another tab saved. Take all of it if this tab is idle; if a chapter is open here, keep
// this tab's own state and take only what the other one added, so neither erases the other.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return;
  const other = loadSave();
  if (phase() === 'title' || phase() === 'board') {
    save = other;
    rebuildUniverse();
    renderNotebook();
    if (phase() === 'board') showBoard();
    return;
  }
  const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  save.signals = union(save.signals, other.signals);
  save.mine = union(save.mine, other.mine);
  save.replies = union(save.replies, other.replies);
  save.was = { ...other.was, ...save.was };
  for (const [id, p] of Object.entries(other.stories)) if (!(id in save.stories)) save.stories[id] = p;
  rebuildUniverse();
});
const progress = (id: string): Progress => (save.stories[id] ??= { chapter: 0, results: [] });
const isDone = (s: Story) => progress(s.id).chapter >= s.chapters.length;
const isUnlocked = (s: Story) => s.unlockAfter.every((id) => isDone(storyById(id)));
const isSolved = (storyId: string, n: number) => !!progress(storyId).results[n - 1];
const hasProgress = () => Object.values(save.stories).some((p) => p.results.length > 0);
const theDrill = buildDrill();
/** The watch keeps its own tally, so its scratch progress entry is left out of career totals. */
const careerResults = () =>
  Object.entries(save.stories).flatMap(([id, p]) => (id === 'watch' || id === 'drill' ? [] : p.results.filter(Boolean)));

// ------------------------------------------------------------------ session state
/**
 * The globe needs WebGL. Without it nothing else can start, so say so on the title screen
 * instead of leaving a button that does nothing.
 */
function noGlobe(why: unknown): never {
  $('#no-gl').hidden = false;
  document.querySelector<HTMLElement>('.title-actions')!.style.display = 'none';
  throw new Error(`The globe could not start: ${why instanceof Error ? why.message : String(why)}`);
}
const canDraw = () => {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
};
if (!canDraw()) noGlobe('WebGL is not available');
let view: StoryMap;
try {
  view = new StoryMap($('#map'));
} catch (e) {
  noGlobe(e);
}
// For looking at the map from a test or the console while developing.
if (import.meta.env.DEV) (window as unknown as { __map: unknown }).__map = view.map;
let story: Story = universe[0];
let chapter: Chapter = story.chapters[0];
let plots: Plot[] = [];
let pin: LngLat | null = null;
let revealTimer = 0;
/** Shows any script lines not yet revealed. Set by playScript(). */
let finishScript: () => void = () => {};
/** Terms already underlined in this chapter: each is marked once. */
let termsSeen = new Set<string>();
/** Cut the current line short and bring in the next one. */
let nextLine: () => void = () => {};
let plotSeq = 0;
let stopDrift: (() => void) | null = null;

function idleGlobe(leftPad: number) {
  view.ready.then(() => {
    view.map.easeTo({
      center: [view.map.getCenter().lng, 22],
      zoom: innerWidth < 900 ? 0.8 : 1.7,
      duration: 1500,
      padding: { top: 0, bottom: 0, left: innerWidth < 900 ? 0 : leftPad, right: 0 },
    });
    stopDrift?.();
    stopDrift = view.drift();
  });
}

// ------------------------------------------------------------------ the address
/**
 * The address says where you are, so a refresh comes back to the same screen, back and forward
 * work, and a case can be linked to: #/board, #/case/hornbill, #/watch, #/open-water,
 * #/compose, #/radio-check. The title screen has no hash. Shared signals keep their own
 * #signal= and #reply= links.
 */
const slugOf = (s: Story) =>
  s.id.startsWith('sig-') ? s.id : s.title.toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Where the game is now, as a path. */
let route = '';
/** True while the address is driving the screen, so that screens do not write it back. */
let routing = false;
const hashFor = (path: string) => location.pathname + location.search + (path ? `#${path}` : '');
function setRoute(path: string) {
  route = path;
  if (routing || location.hash === (path ? `#${path}` : '')) return;
  history.pushState(null, '', hashFor(path));
}
/** Go to whatever the address says. Anything it cannot honour (a locked case, a typo) becomes the nearest real screen. */
function navigate() {
  if (/^#save=/.test(location.hash)) return void openSaveLink();
  if (openSharedLink()) return;
  const [, kind, arg] = location.hash.match(/^#\/([a-z-]+)(?:\/([\w-]+))?$/) ?? [];
  routing = true;
  try {
    // Leave a live shift properly first, so its clock, sound and map handlers stop.
    if (phase() === 'live' && kind !== 'open-water') $('#lv-back').click();
    const target = kind === 'case' ? universe.find((s) => slugOf(s) === arg) : undefined;
    if (kind === 'case' && target && isUnlocked(target)) openStory(target.id);
    else if (kind === 'radio-check') startDrill();
    else if (kind === 'watch' && isDone(storyById('kestrel'))) startWatch();
    else if (kind === 'open-water') phase() === 'live' || startOpenWater();
    else if (kind === 'compose') showCompose();
    else if (kind) showBoard();
    else showTitle();
  } finally {
    routing = false;
  }
  // The address now names the screen that is really showing.
  if (location.hash !== (route ? `#${route}` : '')) history.replaceState(null, '', hashFor(route));
}
window.addEventListener('popstate', navigate);

// ------------------------------------------------------------------ carrying a save in a link
/**
 * A save from a link is somebody else's text until proved otherwise: take only the fields a save
 * has, each of the type and size it should be, and drop the rest.
 */
function cleanSave(raw: unknown): Save | null {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || o.v !== 2 || !o.stories || typeof o.stories !== 'object') return null;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  const int = (v: unknown, max = 100000) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
  const unit = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : d);
  const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);
  const codes = (v: unknown) => list(v, 60).filter((x): x is string => typeof x === 'string' && x.length < 6000 && /^[\w-]+$/.test(x));
  const f = freshSave();
  const okPos = (v: unknown): v is LngLat => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 180);
  const stories: Save['stories'] = {};
  for (const [id, p] of Object.entries(o.stories as Record<string, { chapter?: unknown; results?: unknown }>).slice(0, 80)) {
    if (!/^[\w-]{1,48}$/.test(id) || !p || typeof p !== 'object') continue;
    const results = list(p.results, 24).map((r) => {
      const x = r as { km?: unknown; grade?: unknown } | null;
      return x && typeof x.km === 'number' && Number.isFinite(x.km) && x.km >= 0 && ['fix', 'near', 'lost'].includes(x.grade as string)
        ? ({ km: x.km, grade: x.grade, ...(LEVELS.includes((x as { level?: Level }).level as Level) ? { level: (x as { level?: Level }).level } : {}), ...(okPos((x as Result).at) ? { at: (x as Result).at, name: str((x as Result).name, 80) } : {}) } as Result)
        : (undefined as unknown as Result);
    });
    stories[id] = { chapter: int(p.chapter, 24), results, ...(int((p as { turn?: unknown }).turn, 999) ? { turn: int((p as { turn?: unknown }).turn, 999) } : {}) };
  }
  const pr = (o.profile ?? {}) as Record<string, unknown>;
  const w = (o.watch ?? {}) as Record<string, unknown>;
  const lv = o.live as Record<string, unknown> | undefined;
  const pos = (v: unknown): v is LngLat => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
  return {
    v: 2,
    rev: typeof o.rev === 'number' ? o.rev : undefined,
    route: int(o.route, 2),
    stories,
    notes: str(o.notes, 20000),
    pins: list(o.pins, 300)
      .map((p) => p as Record<string, unknown>)
      .filter((p) => p && typeof p === 'object')
      .map((p) => ({ key: str(p.key, 80), src: str(p.src, 80), label: str(p.label, 40), text: str(p.text, 600) })),
    profile: {
      callsign: str(pr.callsign, 24),
      level: (['apprentice', 'operator', 'veteran'] as const).find((l) => l === pr.level) ?? 'operator',
      home: str(pr.home, 24),
      why: str(pr.why, 24),
      sound: pr.sound !== false,
      volVoice: unit(pr.volVoice, f.profile.volVoice),
      volFx: unit(pr.volFx, f.profile.volFx),
      toured: pr.toured === true,
      voice: ['a', 'b', 'off'].find((x) => x === pr.voice),
    },
    watch: { level: Math.max(1, int(w.level)), attempt: int(w.attempt), streak: int(w.streak), best: int(w.best), fixes: int(w.fixes), total: int(w.total) },
    live: lv
      ? {
          best: int(lv.best),
          shifts: int(lv.shifts),
          fleet: Object.fromEntries(Object.entries((lv.fleet ?? {}) as Record<string, unknown>).slice(0, 60).filter(([k, n]) => /^\d{1,3}$/.test(k) && typeof n === 'string').map(([k, n]) => [Number(k), str(n, 40)])),
          friends: list(lv.friends, 120).filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 40)),
          lost: list(lv.lost, 120)
            .map((x) => x as { name?: unknown; at?: unknown })
            .filter((x) => x && typeof x === 'object' && pos(x.at))
            .map((x) => ({ name: str(x.name, 40), at: x.at as LngLat })),
        }
      : undefined,
    signals: codes(o.signals),
    mine: list(o.mine, 60).filter((x): x is string => typeof x === 'string' && /^[\w-]{1,48}$/.test(x)),
    replies: codes(o.replies),
  };
}

/** Open a #save= link: show what it carries, ask before replacing anything, then start from it. */
async function openSaveLink() {
  const code = location.hash.slice('#save='.length);
  history.replaceState(null, '', hashFor(''));
  const incoming = cleanSave(await unpackSave(code));
  if (!incoming) {
    alert('That save link is damaged or incomplete, so nothing was changed.');
    return navigate();
  }
  const got = Object.values(incoming.stories).flatMap((p) => p.results.filter(Boolean));
  const fixes = got.filter((r) => r.grade === 'fix').length + incoming.watch.fixes;
  const what = `${fixes} good ${fixes === 1 ? 'fix' : 'fixes'}${incoming.profile.callsign ? `, callsign ${incoming.profile.callsign}` : ''}`;
  if (hasProgress() && !confirm(`This link carries a saved game (${what}).\n\nReplace the progress in this browser with it? What is here now will be lost.`)) return navigate();
  try {
    localStorage.setItem(KEY, JSON.stringify(incoming));
  } catch {
    alert('This browser would not store the save, so nothing was changed.');
    return navigate();
  }
  // Start again from the new save, on the board, so every part of the game reads it fresh.
  history.replaceState(null, '', hashFor('/board'));
  location.reload();
}
$('#save-link-btn').addEventListener('click', async () => {
  // The night's unfinished questions and the tab bookkeeping are not worth carrying.
  const { ask: _ask, ...watch } = save.watch;
  const code = await packSave({ ...save, watch, sits: undefined });
  copyText(`${location.origin}${location.pathname}#save=${code}`, $('#save-link-btn'), 'Copy my save link', 'Copied. Open it on the other device');
});

// ------------------------------------------------------------------ title
function showTitle() {
  endReplay();
  setRoute('');
  setPhase('title');
  $('#ending').hidden = true;
  clearTimeout(revealTimer);
  view.clear();
  // Someone new is not shown a menu. A signal is coming in, and there is one thing to do about it.
  const fresh = !hasProgress();
  document.body.dataset.fresh = String(fresh);
  $('#title-kicker').textContent = fresh ? 'A signal is coming in' : 'Linked radio dramas on a globe';
  $('#title-lede').hidden = fresh;
  $('#start-btn').textContent = fresh ? 'Answer the call' : 'Back to the board';
  $('#erase-btn').hidden = fresh;
  $('#skip-btn').hidden = true;
  sound.setBed(false);
  idleGlobe(innerWidth * 0.4);
}
// First visit goes through the guided radio check; it can be skipped.
$('#start-btn').addEventListener('click', () => {
  sound.unlock();
  hasProgress() ? showBoard() : coldOpen();
});
$('#skip-btn').addEventListener('click', () => {
  sound.unlock();
  openStory('kestrel');
});
$('#erase-btn').addEventListener('click', () => {
  if (!confirm('Erase every case, pinned line and note? This cannot be undone.')) return;
  save = freshSave();
  sound.setYourVoice('a');
  persist();
  rebuildUniverse();
  renderNotebook();
  showTitle();
});

// ------------------------------------------------------------------ the board
function showBoard() {
  endReplay();
  coaching = false;
  ambientNow(true);
  call.to('silent');
  stopClock();
  setRoute('/board');
  sound.hush();
  sound.setScene(null);
  setPhase('board');
  $('#ending').hidden = true;
  clearTimeout(revealTimer);
  view.clear();
  renderProfile();
  const card = (s: Story) => {
      const p = progress(s.id);
      const open = isUnlocked(s);
      const done = isDone(s);
      const dots = s.chapters
        .map((c, i) => `<i class="dot ${p.results[i] ? `v-${p.results[i].grade}` : ''}" title="Chapter ${c.n}: ${esc(c.title)}"></i>`)
        .join('');
      const status = !open
        ? `Opens after ${s.unlockAfter.map((id) => esc(storyById(id).title)).join(' and ')}`
        : done
          ? 'Case closed'
          : p.results.length
            ? `Chapter ${p.chapter + 1} of ${s.chapters.length}`
            : 'New signal';
      return `<button class="case ${open ? '' : 'locked'} ${done ? 'done' : ''}" data-story="${s.id}" ${open ? '' : 'disabled'}>
        <span class="case-dates">${esc(s.dates)}</span>
        <span class="case-title">${open ? esc(s.title) : '· · ·'}</span>
        <span class="case-tag">${open ? esc(s.tagline) : 'No signal yet.'}</span>
        <span class="case-foot"><span class="dots">${dots}</span><span class="case-status">${status}</span></span>
      </button>`;
  };
  const w = save.watch;
  const watchOpen = isDone(storyById('kestrel'));
  sound.setBed(false);
  $('#coach').hidden = true;
  $('#cases').innerHTML =
    `<button class="case drill-card" id="drill-btn">
      <span class="case-dates">Practice</span>
      <span class="case-title">Radio check</span>
      <span class="case-tag">${esc(theDrill.story.tagline)}</span>
      <span class="case-foot"><span class="case-status"></span><span class="case-status">${save.stories.drill?.results.length ? 'Done · run it again' : '2 minutes'}</span></span>
    </button>` +
    base.map(card).join('') +
    `<button class="case watch-card ${watchOpen ? '' : 'locked'}" id="watch-btn" ${watchOpen ? '' : 'disabled'}>
      <span class="case-dates">Endless</span>
      <span class="case-title">The Watch</span>
      <span class="case-tag">${watchOpen ? `A new stranger every night, and the nights get harder. Tonight: ${esc(watchTier(w.level, save.profile.level).toLowerCase())}.` : 'No signal yet.'}</span>
      <span class="case-foot"><span class="case-status">${watchOpen ? `streak ${w.streak} · best ${w.best}` : ''}</span><span class="case-status">${watchOpen ? `Night ${w.level}` : `Opens after ${esc(storyById('kestrel').title)}`}</span></span>
    </button>` +
    `<button class="case live-card" id="live-btn">
      <span class="case-dates">Live · six minutes</span>
      <span class="case-title">Open water</span>
      <span class="case-tag">The whole ocean, in real time. Ships sail into storms and go quiet. Swing the antenna to find them and send the planes.</span>
      <span class="case-foot"><span class="case-status">${save.live?.best ? `best shift: ${save.live.best} found` : 'new'}</span><span class="case-status">▶</span></span>
    </button>`;
  $('#live-btn').addEventListener('click', startOpenWater);
  $('#watch-btn').addEventListener('click', startWatch);
  $('#drill-btn').addEventListener('click', startDrill);
  const replies = save.replies.map(decodeReply).filter((r) => !!r);
  $('#signals').innerHTML =
    universe
      .slice(base.length)
      .map((s) => {
        const mine = save.mine.includes(s.id);
        const answers = replies
          .filter((r) => r.id === s.id || save.was?.[r.id] === s.id)
          .map((r) => `${esc(r.by)}: ${r.r.map((x) => fmtKm(x.km)).join(', ')}`);
        const note = mine
          ? `<span class="case-note">Sent by you. ${answers.length ? `Answers — ${answers.join(' · ')}` : 'No answers yet.'}</span>`
          : '';
        return card(s).replace('<span class="case-foot">', `${note}<span class="case-foot">`);
      })
      .join('') +
    `<button class="case compose-card" id="compose-btn">
      <span class="case-dates">Your turn</span>
      <span class="case-title">Compose a signal</span>
      <span class="case-tag">Get lost somewhere on the globe, choose your clues, and send the link to someone who thinks they are good at this.</span>
      <span class="case-foot"><span class="case-status">+ new</span></span>
    </button>`;
  // A draft you went off to play is still there when you come back.
  $('#compose-btn').addEventListener('click', () => showCompose(testing));
  idleGlobe(innerWidth * 0.5);
}
$('#signals').addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-story]')?.dataset.story;
  if (id) openStory(id);
});

// ------------------------------------------------------------------ profile
const RANKS: [number, string][] = [
  [0, 'Volunteer'],
  [2, 'Operator'],
  [5, 'Plotter'],
  [9, 'Navigator'],
  [13, 'Night Shift'],
  [20, 'Lighthouse'],
];
const callsign = $<HTMLInputElement>('#callsign');
callsign.addEventListener('input', () => {
  save.profile.callsign = callsign.value.trim();
  persist();
});
function renderProfile() {
  if (document.activeElement !== callsign) callsign.value = save.profile.callsign;
  callsign.placeholder = 'choose one…';
  $<HTMLSelectElement>('#level').value = save.profile.level;
  $<HTMLSelectElement>('#home').value = save.profile.home;
  $<HTMLSelectElement>('#why').value = save.profile.why;
  $<HTMLSelectElement>('#your-voice').value = save.profile.voice ?? 'a';
  const results = careerResults();
  const fixes = results.filter((r) => r.grade === 'fix').length + save.watch.fixes;
  const sent = results.length + save.watch.total;
  const idx = RANKS.findLastIndex(([n]) => fixes >= n);
  const next = RANKS[idx + 1];
  const sorted = results.map((r) => r.km).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  $('#rank-name').textContent = RANKS[idx][1];
  $('#rank-stats').textContent = sent
    ? `${fixes} good ${fixes === 1 ? 'fix' : 'fixes'} from ${sent} ${sent === 1 ? 'transmission' : 'transmissions'}.` + (median !== null ? ` Typical error ${fmtKm(median)}.` : '')
    : 'No transmissions yet.';
  $('#rank-next').textContent = next ? `${next[0] - fixes} more good ${next[0] - fixes === 1 ? 'fix' : 'fixes'} to ${next[1]}` : 'The highest rank there is';
  const span = next ? (fixes - RANKS[idx][0]) / (next[0] - RANKS[idx][0]) : 1;
  $('#rank-fill').style.width = `${Math.round(span * 100)}%`;
}
$('#cases').addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-story]')?.dataset.story;
  if (id) openStory(id);
});
$('#back-btn').addEventListener('click', showBoard);

$('#level').addEventListener('change', (e) => {
  save.profile.level = (e.target as HTMLSelectElement).value as Level;
  persist();
  // Each level is written differently. A chapter already open keeps the level it was started at.
  rebuildUniverse();
  keepNotes();
  renderNotebook();
  if (phase() === 'board') showBoard();
});

sound.setYourVoice(save.profile.voice ?? 'a');
$('#your-voice').addEventListener('change', (e) => {
  save.profile.voice = (e.target as HTMLSelectElement).value;
  sound.setYourVoice(save.profile.voice);
  persist();
  // Let them hear who they have chosen.
  sound.unlock();
  if (save.profile.voice !== 'off') sound.line('you', 'YOU', 'Two bearings. Stand by.');
});

$('#home').innerHTML =
  '<option value="">choose a view…</option>' +
  HOMES.map((h) => `<option value="${h.id}">${esc(h.window)}</option>`).join('');
$('#why').innerHTML =
  '<option value="">choose a reason…</option>' +
  WHYS.map((w) => `<option value="${w.id}">${esc(w.label)}</option>`).join('');
// Persona choices are written into the story text, so the cases are rebuilt.
for (const key of ['home', 'why'] as const) {
  $(`#${key}`).addEventListener('change', (e) => {
    save.profile[key] = (e.target as HTMLSelectElement).value;
    persist();
    rebuildUniverse();
    renderNotebook();
  });
}

/**
 * A first visit starts in the middle of it: no menu, no practice round. Meera is already calling,
 * and the coach walks a newcomer through her two bearings while she waits.
 */
let coaching = false;
/** Set by the cold open, and used up by the very next chapter it opens: the coach is for that one call only. */
let coachNext = false;
function coldOpen() {
  endReplay();
  save.profile.toured = true;
  persist();
  story = storyById('kestrel');
  coachNext = true;
  setRoute(`/case/${slugOf(story)}`);
  startChapter(0);
}

/** The guided practice signal. Always starts clean. */
function startDrill() {
  endReplay();
  setRoute('/radio-check');
  story = theDrill.story;
  save.stories.drill = { chapter: 0, results: [] };
  startChapter(0);
}

/** The live shift. It runs itself; this only hands it the map and takes back the score. */
function startOpenWater() {
  endReplay();
  ambientNow(false);
  view.setAmbient(null);
  setRoute('/open-water');
  sound.unlock();
  stopDrift?.();
  setPhase('live');
  // Older saves only have the best score; fill in the rest.
  const memory: LiveMemory = { ...freshMemory(), ...save.live };
  save.live = memory;
  startLive({
    view,
    leniency: LENIENCY[save.profile.level],
    calls: { apprentice: 5, operator: 7, veteran: 9 }[save.profile.level],
    memory,
    // The first time, a walkthrough: one ship and a coach.
    training: !memory.trained && memory.shifts === 0,
    remember: persist,
    exit: showBoard,
  });
}

/** Tonight's generated signal. A failed night is reshuffled, not repeated. */
function startWatch() {
  endReplay();
  setRoute('/watch');
  story = watchStory(save.watch.level, save.watch.attempt, save.profile.level);
  watchKey = `watch-${save.watch.level}-${save.watch.attempt}${save.profile.level === 'operator' ? '' : `-${save.profile.level}`}`;
  save.stories.watch = { chapter: 0, results: [] };
  startChapter(0);
}

function openStory(id: string) {
  endReplay();
  story = storyById(id);
  setRoute(`/case/${slugOf(story)}`);
  if (isDone(story)) showEnding(false);
  else startChapter(progress(id).chapter);
}

// ------------------------------------------------------------------ phone panels
/** On small screens only one of story / desk / map is shown at a time. */
function setPanel(m: 'story' | 'desk' | 'map') {
  document.body.dataset.m = m;
  document.querySelectorAll<HTMLElement>('#mtabs [data-m]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === m)));
}
$('#mtabs').addEventListener('click', (e) => {
  const m = (e.target as HTMLElement).closest<HTMLElement>('[data-m]')?.dataset.m;
  if (m) setPanel(m as 'story' | 'desk' | 'map');
  coach();
});
setPanel('story');
$('#ask-pill').addEventListener('click', () => setPanel('story'));

// ------------------------------------------------------------------ tutorial coach
/**
 * During the radio check, one line of guidance that follows what the player has
 * actually done: it reads the plots, the pin and the phase rather than counting clicks.
 */
function coach() {
  const el = $('#coach');
  // The radio check, or a newcomer's first real call: two stations, two bearings, read off the chapter's own marks.
  const firstCall = coaching && story.id === 'kestrel' && chapter.n === 1;
  const said = firstCall
    ? chapter.script.flatMap((l) => (l.marks ?? []).flatMap((m) => (m.k === 'b' && !m.spread ? [{ station: m.from, name: chapter.places.find((p) => p.id === m.from)?.name ?? '', deg: m.deg }] : [])))
    : theDrill.steps;
  if ((story.id !== 'drill' && !(firstCall && said.length >= 2)) || !['play', 'result'].includes(phase()) || tourOpen()) {
    el.hidden = true;
    return;
  }
  const them = firstCall ? 'She' : 'The buoy';
  const phone = innerWidth < 900;
  const tap = COARSE ? 'Tap' : 'Click';
  const [a, b] = said;
  const plotted = (s: { station: string; deg: number }) =>
    plots.find((p) => p.kind === 'bearing' && p.fromId === s.station) as Extract<Plot, { kind: 'bearing' }> | undefined;
  const right = (s: { station: string; deg: number }) => Math.abs((plotted(s)?.deg ?? -999) - s.deg) <= 1;
  const d3 = (n: number) => String(n).padStart(3, '0');
  let step = 1;
  let text: string;
  if (call.is === 'speaking') {
    text = firstCall
      ? `She is on the radio now. Her words arrive here a line at a time. ${tap} to hear the next line.`
      : `This is the logbook. Radio traffic arrives here a line at a time. ${tap} it to move on to the next line.`;
  } else if (!right(a) || !right(b)) {
    step = right(a) ? 3 : 2;
    const s = right(a) ? b : a;
    const wrong = plotted(s) && !right(s);
    const where = phone && document.body.dataset.m !== 'desk' ? 'Open the Desk tab. ' : '';
    text = wrong
      ? `That is not the number ${s.name} gave. It is in the logbook: ${d3(s.deg)}. Plot it again and the line will be replaced.`
      : step === 2
        ? `${where}${s.name} gave a bearing. On the plotting desk choose ${s.name}, type ${d3(s.deg)}, and press Plot. A line appears on the globe.`
        : `${where}One line is a direction, not a position. Now plot ${s.name}: ${d3(s.deg)}.`;
  } else if (phase() === 'play' && !pin) {
    step = 4;
    text = `${phone && document.body.dataset.m !== 'map' ? 'Open the Map tab. ' : ''}${them} is where the two lines cross. ${tap} that spot on the globe.`;
  } else if (phase() === 'play') {
    step = 5;
    text = 'Drag the cross if it is not quite on the crossing. Then press Transmit position.';
  } else {
    step = 6;
    text = firstCall
      ? 'That is the job. Every call is this, with stranger clues. The small print is how far out you were: under 150 km is a good fix.'
      : 'That distance is your error. Under 150 km is a good fix. Every case is this, with stranger clues. Press N any time for your notebook.';
  }
  $('#coach-step').textContent = `${step} / 6`;
  $('#coach-text').textContent = text;
  el.hidden = false;
}

// ------------------------------------------------------------------ clock, hints, ruler
/** Playing a finished chapter again: the better result is kept and the way out is back to the ending. */
/** Leaving a replay, finished or not: the case goes back to where its saved turn puts it. */
function endReplay() {
  replay.to('no');
  if (!replayOf) return;
  replayOf = '';
  rebuildUniverse();
}
let playLevel: Level = 'operator';
const HINT_KM = 30;
let hintsUsed = 0;
let clockTick = 0;
let clockLeft = 0;
/** Which chapter the running clock belongs to: by the time it is stopped, another may be open. */
let clockKey = '';
const clockHints = () => hintsUsed;
function stopClock() {
  // Whatever was left when the clock stopped is what is left when it starts again.
  if (clockTick && clockKey) {
    (save.sits ??= {})[clockKey] = { hints: clockHints(), secs: clockLeft };
    persist();
  }
  clearInterval(clockTick);
  clockTick = 0;
  clock.to('off');
  document.body.dataset.hurry = 'no';
  $('#clock').hidden = true;
}
const showClock = () => {
  const el = $('#clock');
  el.hidden = false;
  const left = `${Math.floor(clockLeft / 60)}:${String(clockLeft % 60).padStart(2, '0')}`;
  // The clock is theirs: fuel, daylight, a battery.
  el.textContent = chapter.stake ? `${chapter.stake} · ${left}` : `${left} left`;
  el.classList.toggle('low', clockLeft <= 30);
  // The last half minute is felt at the edge of the screen (see body[data-hurry]).
  document.body.dataset.hurry = clockLeft <= 30 ? 'yes' : 'no';
  showReach();
};
/** The whole of the clock this chapter started with, so the caller's reach knows how much has gone. */
let clockTotal = 0;
/** How far the caller could have got by now: it widens as the clock runs (see Chapter.reach). */
function showReach() {
  const r = chapter.reach;
  if (!r || phase() !== 'play') return view.setReach(null);
  const gone = clockTotal ? Math.min(1, Math.max(0, 1 - clockLeft / clockTotal)) : 0;
  view.setReach({ from: r.from, km: r.km[0] + (r.km[1] - r.km[0]) * gone, label: r.label });
}
/** What the caller has already said while you worked, so nothing is said twice. */
let onLine = new Set<string>();
let idleTimer = 0;
/** The caller speaks up while you work: the line never goes dead. */
function lineSays(kind: 'plotted' | 'idle' | 'land' | 'hurry') {
  const lines = chapter.onTheLine;
  if (!lines || phase() !== 'play' || call.is !== 'heard') return;
  const said = [...onLine].filter((k) => k.startsWith('plotted')).length;
  // The second line is for a second line on the chart: not the same station plotted again, or one taken off.
  if (kind === 'plotted' && plots.length <= said) return;
  const text = kind === 'plotted' ? lines.plotted?.[said] : lines[kind];
  const key = kind === 'plotted' ? `plotted${onLine.size}:${text}` : kind;
  if (!text || onLine.has(key) || [...onLine].some((k) => k.endsWith(`:${text}`))) return;
  onLine.add(key);
  const label = chapter.script.find((l) => l.who === 'voice')?.label ?? '';
  const box = $('#script');
  box.insertAdjacentHTML('beforeend', `<p class="line line-voice aside"><span class="who">${esc(label)}</span>${esc(text)}</p>`);
  box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  onAir({ who: 'voice', text }, sound.line('voice', label, text));
}
/**
 * Whoever is speaking shows on the map for as long as they speak. A station sends rings out. The
 * caller cannot be shown, since where they are is the puzzle, so their signal is seen arriving at
 * the stations that hear it; once the chart shows where they really were, it goes out from there.
 */
function onAir(l: Pick<Line, 'who' | 'label' | 'text'>, secs: number) {
  // Unvoiced, a line lasts about as long as it takes to read.
  const long = secs > 0 ? secs : Math.min(9, (900 + l.text.length * 22) / 1000);
  if (l.who === 'station') {
    const sp = chapter.places.find((p) => p.name.toUpperCase() === l.label || (l.label === 'SHANTA' && p.id === 'isl'));
    if (sp) view.onAir([sp.id], 'out', long);
  } else if (l.who === 'voice') {
    if (phase() === 'result') return view.airAt(chapter.truth, long);
    const hearing = new Set(chapter.script.flatMap((s) => s.marks ?? []).flatMap((m) => (m.k === 'b' ? [m.from] : [])));
    const ids = chapter.places.filter((p) => p.kind === 'station' && (!hearing.size || hearing.has(p.id))).map((p) => p.id);
    view.onAir(ids, 'in', long);
  }
}
/** If the desk goes quiet for a while, they ask whether anyone is there. */
function listenForSilence() {
  clearTimeout(idleTimer);
  const mine = chapter;
  // Forty seconds of the player actually looking at the call: not while the tab is hidden or the guide is open.
  let quiet = 0;
  const tick = () => {
    if (chapter !== mine || plots.length || pin) return;
    if (!document.hidden && !tourOpen() && !guideOpen()) quiet++;
    if (quiet >= 40) return lineSays('idle');
    idleTimer = window.setTimeout(tick, 1000);
  };
  idleTimer = window.setTimeout(tick, 1000);
}

/** Hints taken and time left in the chapter that is open, so that leaving and coming back refills neither. */
const sitKey = () => `${story.id}:${chapter.n}:${playLevel}:${(save.stories[story.id]?.turn ?? 0) + (replayOf === story.id ? 1 : 0)}`;
/** Not The Watch (it keeps its own battery) and not the radio check (it always starts clean). */
const sits = () => story.id !== 'watch' && story.id !== 'drill';
const sit = () => (sits() ? save.sits?.[sitKey()] : undefined);
function keepSit() {
  if (!sits()) return;
  const secs = clockTick ? clockLeft : sit()?.secs;
  (save.sits ??= {})[sitKey()] = { hints: hintsUsed, ...(secs !== undefined ? { secs } : {}) };
  persist();
}
function clearSit() {
  delete save.sits?.[sitKey()];
}
/**
 * Urgent calls have a clock. It starts once the call has been heard, so listening is never
 * what costs you. Apprentices have none; veterans get seven tenths of the time.
 */
function startClock() {
  stopClock();
  const level = playLevel;
  clockTotal = 0;
  if (!chapter.seconds || level === 'apprentice' || story.id === 'watch') return showReach();
  // Someone being coached through their first call gets half as much time again: the fuel is drama, not a trap.
  clockTotal = Math.round(chapter.seconds * (level === 'veteran' ? 0.7 : 1) * (coaching ? 1.5 : 1));
  // Never more than this chapter's own time, whatever was saved under another allowance.
  clockLeft = Math.min(sit()?.secs ?? clockTotal, clockTotal);
  const mine = chapter;
  clockKey = sitKey();
  clock.to('running');
  showClock();
  clockTick = window.setInterval(() => {
    if (chapter !== mine || phase() !== 'play') return stopClock();
    // Not while being shown round the screen, and not while the game is out of sight.
    if (tourOpen() || document.hidden) return clock.to('paused');
    clock.to('running');
    clockLeft--;
    showClock();
    if (clockLeft <= 10 && clockLeft > 0) sound.tick();
    if (clockLeft === 60) lineSays('hurry');
    if (clockLeft > 0) return;
    stopClock();
    // Out of time: whatever is marked goes. With nothing marked, the search starts where the chart was centred.
    const hadMark = !!pin;
    if (!pin) {
      const c = view.map.getCenter();
      pin = [c.lng, c.lat];
      view.setPin(pin);
    }
    renderFix();
    $('#script').insertAdjacentHTML('beforeend', `<p class="line line-narrator timeup">${hadMark ? 'Out of time. What you had marked is what they get.' : 'Out of time. You had marked nothing, so they start from the middle of your chart.'}</p>`);
    sendBtn.click();
  }, 1000);
}
/** A nudge, then the working. Offered once the call has been heard. */
function offerHint() {
  const hints = chapter.hints;
  // Veterans get none. Apprentices get them free.
  if (!hints?.length || phase() !== 'play' || playLevel === 'veteran') return;
  const cost = playLevel === 'apprentice' ? 0 : HINT_KM;
  // Hints taken before leaving the chapter are still taken, and still on the page.
  for (let n = 0; n < Math.min(hintsUsed, hints.length); n++)
    $('#script').insertAdjacentHTML('beforeend', `<div class="note hint"><span>Hint ${n + 1} of ${hints.length}</span>${esc(hints[n])}</div>`);
  if (hintsUsed >= hints.length) return;
  $('#log-foot').innerHTML = `<button class="btn ghost wide" id="hint-btn">${cost ? `Stuck? Take a hint (adds ${cost} km)` : 'Stuck? Take a hint'}</button>`;
  $('#hint-btn').addEventListener('click', () => {
    const box = $('#script');
    box.insertAdjacentHTML('beforeend', `<div class="note hint"><span>Hint ${hintsUsed + 1} of ${hints.length}</span>${esc(hints[hintsUsed])}</div>`);
    box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
    hintsUsed++;
    keepSit();
    const btn = $('#hint-btn');
    if (hintsUsed >= hints.length) btn.remove();
    else btn.textContent = cost ? `Still stuck? Show the working (adds another ${cost} km)` : 'Still stuck? Show the working';
  });
  if (hintsUsed) $('#hint-btn').textContent = cost ? `Still stuck? Show the working (adds another ${cost} km)` : 'Still stuck? Show the working';
}
/**
 * For apprentices: light up the numbers in a line that belong on the desk. Tapping one puts it
 * into the right instrument, ready to plot. It never plots for you.
 */
function lit(idx: number, html: string): string {
  if (playLevel !== 'apprentice') return html;
  (chapter.script[idx].marks ?? []).forEach((m, j) => {
    const show = esc(m.show.trim());
    if (!show) return;
    // Outside any tag, the first time it is said. A glossary word inside it is a button of its own: look through those.
    const quote = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tags = '(?:<[^>]+>)*';
    const found = new RegExp(`${show.split(/\s+/).filter(Boolean).map((w) => tags + quote(w) + tags).join('\\s+')}(?![^<]*>)`).exec(html);
    // A match that starts or ends part-way into a glossary button would leave half of it behind.
    if (!found || (found[0].match(/<button/g) ?? []).length !== (found[0].match(/<\/button>/g) ?? []).length) return;
    html = `${html.slice(0, found.index)}<button class="mark" data-mark="${idx}:${j}" title="Put this on the desk">${show}</button>${html.slice(found.index + found[0].length)}`;
  });
  return html;
}
function loadMark(m: Mark) {
  const flash = (sel: string, note: string) => {
    setPanel('desk');
    const tool = $(sel);
    tool.classList.remove('loaded');
    void tool.offsetWidth;
    tool.classList.add('loaded');
    tool.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    $('#mark-note').textContent = note;
    $('#mark-note').hidden = false;
  };
  const clock = (minute: number, line: boolean) => {
    sunSet = true;
    sTime.value = String(minute);
    sOn.checked = line || sOn.checked;
    updateSun();
  };
  if (m.k === 'b') {
    bFrom.value = m.from;
    bDeg.value = String(m.deg);
    bSpread.value = m.spread ? String(m.spread) : '';
    flash('#tool-bearing', `A direction from ${chapter.places.find((p) => p.id === m.from)?.name ?? 'there'}. Press Plot to draw the line.`);
  } else if (m.k === 'r') {
    rFrom.value = m.from;
    rKm.value = String(m.km);
    flash('#tool-ring', `A distance of ${fmtKm(m.km)} from ${chapter.places.find((p) => p.id === m.from)?.name ?? 'there'}. Press Plot to draw the ring.`);
  } else if (m.k === 't') {
    clock(m.minute, true);
    flash('#tool-sun', 'The sun clock is set. They are somewhere on the day / night line.');
  } else if (m.k === 'z') {
    clock(m.minute, true);
    flash('#tool-sun', 'The sun clock is set. The bright dot is where the sun is straight overhead.');
  } else if (m.k === 'n') {
    clock(m.minute, true);
    flash('#tool-sun', 'The sun clock is set to their noon. They are due north or south of the bright dot.');
  } else if (m.k === 'x') {
    clock(m.minute, false);
    xAlt.value = m.alt.toFixed(1);
    flash('#tool-sextant', 'The sun clock is set to the time of the sight. Press Plot to draw the circle.');
  } else {
    pAlt.value = m.alt.toFixed(1);
    flash('#tool-star', 'The Pole Star’s height is set. Press Plot to draw the line across the map.');
  }
}
/** The Pole Star: everyone who sees it at this height is the same distance from the North Pole. */
function addStar() {
  const alt = num(pAlt);
  if (!Number.isFinite(alt) || alt < 0 || alt > 90) return shake(pAlt);
  plots.push({ id: `p${++plotSeq}`, kind: 'ring', label: `Pole Star ${alt.toFixed(1)}°`, center: [0, 90], km: ((90 - alt) * Math.PI * R_KM) / 180 });
  pAlt.value = '';
  sound.plot();
  renderPlots();
  lineSays('plotted');
}
$('#p-add').addEventListener('click', addStar);
$<HTMLInputElement>('#p-alt').addEventListener('keydown', (e) => e.key === 'Enter' && addStar());

function setRuler(on: boolean) {
  view.setRuler(on);
  mode.to(on ? 'measure' : 'mark');
  $('#ruler-btn').setAttribute('aria-pressed', String(on));
  $('#ruler-btn').textContent = on ? 'Stop measuring' : 'Measure';
  const out = $('#ruler-out');
  out.hidden = !on;
  out.textContent = 'Click two points on the map.';
}
view.onRuler = (r) => {
  if (!view.rulerOn) return;
  $('#ruler-out').textContent = r ? `${fmtKm(r.km)}, bearing ${String(Math.round(r.deg) % 360).padStart(3, '0')} from the first point to the second` : 'Click two points on the map.';
};
$('#ruler-btn').addEventListener('click', () => {
  setRuler(!view.rulerOn);
  if (view.rulerOn) setPanel('map');
});
$<HTMLInputElement>('#grid-on').addEventListener('change', (e) => view.setGrid((e.target as HTMLInputElement).checked));

window.addEventListener('pagehide', stopClockForNow);
/** Closing the tab mid-chapter: note the time left without ending anything. */
function stopClockForNow() {
  if (clockTick && clockKey) {
    (save.sits ??= {})[clockKey] = { hints: hintsUsed, secs: clockLeft };
    persist();
  }
}

// ------------------------------------------------------------------ chapter flow
/**
 * The way they have come before chapter `i`: where they set out, each stop, and each
 * earlier position (the true one, which the player was shown when they transmitted).
 * Pass the chapter count for the whole journey.
 */
function trailTo(i: number): TrailPoint[] {
  if (!story.track) return [];
  const out: TrailPoint[] = [];
  const marked = new Set((story.chapters[i]?.places ?? []).map((p) => p.id));
  // A stop that is already a marker in this chapter has its name on the map once already.
  const stop = (p: { id: string; name: string; at: LngLat }) => out.push({ at: p.at, name: marked.has(p.id) ? undefined : p.name });
  if (story.track.from) stop(story.track.from);
  story.chapters.forEach((c, j) => {
    if (j > i) return;
    c.via?.forEach(stop);
    // This build's own positions, so the path agrees with the chapter on screen. The notebook keeps what was fixed.
    if (j < i) out.push({ at: c.truth, name: `chapter ${c.n}` });
  });
  return out;
}

function startChapter(i: number) {
  sound.hush();
  stopDrift?.();
  clearTimeout(revealTimer);
  clearInterval(askTimer);
  $('#ask-pill').hidden = true;
  // The level this chapter is played at. Changing level later does not change a chapter already open.
  playLevel = save.profile.level;
  document.body.dataset.level = playLevel;
  if (base.some((s) => s.id === story.id)) {
    rebuildUniverse();
    story = storyById(story.id);
  }
  chapter = story.chapters[i];
  // Coached only on the first call, the first time: not on the next chapter, a replay, or a reload.
  coaching = coachNext && story.id === 'kestrel' && i === 0;
  coachNext = false;
  plots = [];
  pin = null;
  $('#ending').hidden = true;
  $('#chap-no').textContent = `${story.title} · chapter ${chapter.n} of ${story.chapters.length}`;
  $('#chap-title').textContent = chapter.title;
  $('#chap-date').textContent = chapter.dateLabel;
  $('#chap-who').textContent = story.who ? `${story.who.name} · ${story.who.from}` : '';
  $('#log-foot').innerHTML = '';
  onLine = new Set();
  clearTimeout(idleTimer);

  if (chapter.needsHome && !save.profile.home) {
    // The chapter asks you to find your own desk. Nobody should be sent looking for a window they never chose.
    setPhase('blocked');
    call.to('silent');
    clearTimeout(revealTimer);
    finishScript = () => {};
    nextLine = () => {};
    view.clear();
    $('#script').innerHTML = `<div class="blocked">
      <span>One thing first</span>
      <p>This one is about your own desk. What does your window look out on?</p>
      <div class="home-pick">${HOMES.map((h) => `<button class="btn" data-home="${h.id}">${esc(h.window)}</button>`).join('')}</div>
    </div>`;
    $('#script')
      .querySelector('.home-pick')!
      .addEventListener('click', (e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-home]')?.dataset.home;
        if (!id) return;
        e.stopPropagation();
        save.profile.home = id;
        persist();
        // The cases are written around where the desk is: build them again, then carry on.
        rebuildUniverse();
        renderNotebook();
        story = storyById(story.id);
        startChapter(i);
      });
    return;
  }
  const req = chapter.requires;
  if (req && !isSolved(req.story, req.chapter)) {
    // This chapter leans on something learned in another case.
    setPhase('blocked');
    // Nothing here to skip ahead through, whatever the last chapter was doing when it was left.
    call.to('silent');
    clearTimeout(revealTimer);
    finishScript = () => {};
    nextLine = () => {};
    view.clear();
    const other = storyById(req.story);
    $('#script').innerHTML = `<div class="blocked">
      <span>Signal incomplete</span>
      <p>${esc(req.hint)}</p>
      <p class="blocked-sub">Cases overlap. This one picks up again once you have solved <b>${esc(other.title)}</b>, chapter ${req.chapter}.</p>
    </div>`;
    $('#log-foot').innerHTML = `<button class="btn primary wide" id="goto-btn">Open ${esc(other.title)}</button>`;
    $('#goto-btn').addEventListener('click', () => (isUnlocked(other) ? openStory(other.id) : showBoard()));
    return;
  }

  setPhase('play');
  setPanel('story');
  sound.setBed(true);
  sound.setScene(chapter.scene ?? story.scene ?? null);
  stopClock();
  hintsUsed = sit()?.hints ?? 0;
  ambientNow(false);
  void view.setChapter(chapter, trailTo(i)).then(() => {
    view.setIce(!!story.ice);
    view.setGrid($<HTMLInputElement>('#grid-on').checked);
  });
  setRuler(false);
  setupDesk();
  // The very first call waits while a newcomer is shown round the screen.
  if (!save.profile.toured && !hasProgress()) {
    save.profile.toured = true;
    persist();
    $('#script').innerHTML = '';
    const mine = chapter;
    startTour(() => chapter === mine && phase() === 'play' && playScript());
  } else playScript();
}

/** Your own lines are signed with your callsign once you have one. */
const youLabel = (l: { who: string; label?: string }) =>
  l.who === 'you' && save.profile.callsign ? save.profile.callsign.toUpperCase() : (l.label ?? '');

/** Identifies tonight's watch signal in pin keys; fixed when the night starts. */
let watchKey = 'watch';
const pinKey = (i: number) => `${story.id === 'watch' ? watchKey : story.id}:${chapter.n}:${i}`;
/** The pin for a line of this chapter, wherever in the script it sits: each level words a chapter differently. */
const pinOf = (text: string) => {
  const from = `${story.id === 'watch' ? watchKey : story.id}:${chapter.n}:`;
  return save.pins.find((p) => p.key.startsWith(from) && p.text === text);
};

/** Reveal the script one line at a time; click or Space shows the rest. */
function playScript() {
  const box = $('#script');
  box.innerHTML = '';
  termsSeen = new Set();
  // How the last chapter went colours how this one opens.
  const prev = chapter.n > 1 ? progress(story.id).results[chapter.n - 2] : undefined;
  if (chapter.recap && prev) {
    box.insertAdjacentHTML('beforeend', `<p class="line line-narrator recap">${gloss(esc(chapter.recap[prev.grade]), termsSeen)}</p>`);
  }
  const lines = chapter.script;
  const aside = (text: string): Line => ({ who: 'narrator', text });
  const recap = chapter.recap && prev ? chapter.recap[prev.grade] : '';
  // The narrator also reads how the last chapter went, and later what came of this one.
  // Everything that may be said in this chapter, fetched now so none of it arrives late: the call, how the last
  // chapter went, what the caller throws in while you work, what they say at the end, and what came of it.
  const theirs = chapter.script.find((l) => l.who === 'voice')?.label ?? '';
  const extra = [...(chapter.onTheLine?.plotted ?? []), chapter.onTheLine?.idle, chapter.onTheLine?.land, chapter.onTheLine?.hurry, ...Object.values(chapter.heard ?? {})]
    .filter((t): t is string => !!t)
    .map((text): Line => ({ who: 'voice', label: theirs, text }));
  sound.preload([...lines, ...extra, ...(recap ? [aside(recap)] : []), ...Object.values(chapter.outcome).map(aside)]);
  let i = 0;
  let skipping = false;
  const showNext = () => {
    if (i >= lines.length) {
      // The coach is already saying this, in the middle of the call: no need for a note as well.
      if (chapter.lesson && !(coaching && story.id === 'kestrel' && chapter.n === 1)) {
        box.insertAdjacentHTML('beforeend', `<div class="note"><span>Field note</span>${chapter.lesson}</div>`);
      }
      call.to('heard');
      $('#all-btn')?.remove();
      offerHint();
      startClock();
      listenForSilence();
      box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
      coach();
      if (chapter.asks) openAsks();
      return;
    }
    const idx = i++;
    const l = lines[idx];
    putLine(idx);
    // A recorded line holds the floor until it has been said; anything else is paced for reading.
    const spoken = skipping ? 0 : sound.line(l.who, l.label ?? '', l.text, l.as);
    if (!skipping) onAir(l, spoken);
    // The length is known in advance, but a recording that loads slowly starts late: wait it out.
    const wait = () => {
      if (!skipping && sound.talking()) revealTimer = window.setTimeout(wait, 120);
      else showNext();
    };
    revealTimer = window.setTimeout(wait, Math.max(900 + l.text.length * 22, spoken * 1000));
  };
  call.to('speaking');
  const opening = recap ? sound.line('narrator', '', recap) : 0;
  if (opening) {
    // Let the recap be heard before the first line arrives.
    const wait = () => {
      if (!skipping && sound.talking()) revealTimer = window.setTimeout(wait, 120);
      else showNext();
    };
    revealTimer = window.setTimeout(wait, opening * 1000);
  } else showNext();
  coach();
  // Not in the radio check, where the coach sits over the foot of the logbook on a phone.
  if (story.id !== 'drill') {
    $('#log-foot').innerHTML = '<button class="btn ghost wide" id="all-btn">Show the whole call</button>';
    $('#all-btn').addEventListener('click', () => finishScript());
  }
  nextLine = () => {
    if (call.is !== 'speaking') return;
    // Cut the speaker off and bring in the next line, which is then spoken as usual.
    sound.hush();
    view.offAir();
    clearTimeout(revealTimer);
    showNext();
  };
  finishScript = () => {
    if (call.is !== 'speaking') return;
    // Skipping ahead means reading, so the radio goes quiet.
    skipping = true;
    sound.hush();
    view.offAir();
    do {
      clearTimeout(revealTimer);
      showNext();
    } while (call.is === 'speaking');
    clearTimeout(revealTimer);
  };
}

/** Write line `idx` of the chapter's script into the logbook. */
function putLine(idx: number) {
  const box = $('#script');
  const l = chapter.script[idx];
  // The text must match too: a pin made before the script changed belongs to another line.
  // A line another case will need is noted down for the player as it is heard.
  if (l.keep && playLevel !== 'veteran' && story.id !== 'watch' && !pinOf(l.text)) {
    save.pins.push({ key: pinKey(idx), src: `${story.title} · ch ${chapter.n}`, label: l.label ?? '', text: l.text });
    persist();
    renderNotebook();
  }
  const pinned = !!pinOf(l.text);
  const pinBtn =
    l.who === 'narrator'
      ? ''
      : `<button class="pin-btn ${pinned ? 'on' : ''}" data-pin="${idx}" title="Pin to notebook" aria-pressed="${pinned}">${pinned ? 'pinned' : 'pin'}</button>`;
  // Anything that was spoken can be heard again.
  const sayBtn = sound.hasVoice(l.who, l.label ?? '', l.text, l.as) ? `<button class="say-btn" data-say="${idx}" title="Hear this again" aria-label="Hear this again">▸</button>` : '';
  box.insertAdjacentHTML(
    'beforeend',
    `<p class="line line-${l.who}">${l.label ? `<span class="who">${esc(youLabel(l))}${sayBtn}${pinBtn}</span>` : sayBtn}${lit(idx, gloss(esc(l.text), termsSeen))}</p>`,
  );
  box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
}

// ------------------------------------------------------------------ asking (The Watch)
let askTimer = 0;
/** When you walked away from a caller with battery left: it kept draining while you were gone. */
let askAway: { key: string; at: number } | null = null;
/** How many questions were put tonight, for the result. */
let askedCount = 0;

/**
 * The caller's battery is running down. The player picks which clues to ask for, a few
 * at most, and when the battery or the questions run out that is all there is to plot.
 */
function openAsks() {
  clearInterval(askTimer);
  const mine = chapter;
  const a = chapter.asks!;
  const foot = $('#log-foot');
  const total = Math.round(a.seconds * LENIENCY[save.profile.level]);
  // Coming back to the same night picks up where it was left: the battery does not refill.
  const kept = save.watch.ask?.key === watchKey ? save.watch.ask : undefined;
  const gone = kept && askAway?.key === watchKey ? Math.floor((Date.now() - askAway.at) / 1000) : 0;
  askAway = null;
  const state = { key: watchKey, asked: [] as number[], secs: Math.max(0, Math.min(total, kept?.secs ?? total) - gone) };
  save.watch.ask = state;
  const say = (l: Line) => putLine(chapter.script.push(l) - 1);
  const answer = (i: number) => {
    const o = a.options[i];
    state.asked.push(i);
    say({ who: 'you', label: 'YOU', text: o.you });
    say(o.answer);
    return o.answer;
  };
  for (const i of kept?.asked ?? []) if (a.options[i]) answer(i);
  askedCount = state.asked.length;
  const left = () => a.budget - state.asked.length;
  const pill = $('#ask-pill');
  const close = (text: string) => {
    clearInterval(askTimer);
    pill.hidden = true;
    state.secs = 0;
    persist();
    foot.innerHTML = '';
    say({ who: 'narrator', text });
  };
  if (!left() || state.secs <= 0) {
    foot.innerHTML = '';
    return;
  }
  foot.innerHTML = `<div class="asks">
      <div class="asks-head"><span>Their battery</span><span class="asks-bar"><i id="asks-bar"></i></span><span id="asks-left"></span></div>
      ${a.options.map((o, i) => `<button class="btn sm ask" data-ask="${i}" ${state.asked.includes(i) ? 'disabled' : ''}>${esc(o.q)}</button>`).join('')}
    </div>`;
  const show = () => {
    const bar = $('#asks-bar');
    bar.style.width = `${(100 * state.secs) / total}%`;
    bar.classList.toggle('low', state.secs / total < 0.25);
    $('#asks-left').textContent = `${left()} ${left() === 1 ? 'question' : 'questions'} left`;
    // The same reading for phones, where plotting means leaving the logbook.
    pill.hidden = false;
    const pbar = $('#ask-pill-bar');
    pbar.style.width = bar.style.width;
    pbar.classList.toggle('low', state.secs / total < 0.25);
    $('#ask-pill-left').textContent = `${left()} left · ask`;
  };
  show();
  foot.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (btn.disabled || !left()) return;
      btn.disabled = true;
      const l = answer(Number(btn.dataset.ask));
      askedCount = state.asked.length;
      onAir(l, sound.line(l.who, l.label ?? '', l.text, l.as));
      persist();
      if (left()) show();
      else close('That was the last of their battery. What you have is what you have.');
    }),
  );
  askTimer = window.setInterval(() => {
    // Gone to the board, or transmitted: the night is no longer waiting on questions.
    if (chapter !== mine || phase() !== 'play') {
      pill.hidden = true;
      // Off to the board to think: the battery does not wait. (Transmitting ends the night, so nothing to drain.)
      if (phase() !== 'result' && state.secs > 0) askAway = { key: state.key, at: Date.now() };
      return clearInterval(askTimer);
    }
    // Nobody is listening while the tab is hidden, so the battery waits, as it does on the board.
    if (document.hidden) return;
    state.secs--;
    if (state.secs % 5 === 0) persist();
    if (state.secs > 0) show();
    else close('The signal fades into the hiss. Whatever you asked in time is all you will get.');
  }, 1000);
}

$('#script').addEventListener('click', (e) => {
  // A word with a meaning opens the Guide; it is not a request for the next line.
  const mark = (e.target as HTMLElement).closest<HTMLElement>('[data-mark]');
  if (mark) {
    const [li, mi] = mark.dataset.mark!.split(':').map(Number);
    const m = chapter.script[li]?.marks?.[mi];
    if (m) loadMark(m);
    return;
  }
  if ((e.target as HTMLElement).closest('.term')) return;
  const again = (e.target as HTMLElement).closest<HTMLElement>('[data-say]');
  if (again) {
    const l = chapter.script[Number(again.dataset.say)];
    sound.unlock();
    // Only once the call has been heard through: before that, the line is still on its way.
    if (l && call.is !== 'speaking') onAir(l, sound.line(l.who, l.label ?? '', l.text, l.as));
    return;
  }
  const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-pin]');
  if (!btn) return nextLine();
  const idx = Number(btn.dataset.pin);
  const key = pinKey(idx);
  const mine = pinOf(chapter.script[idx].text);
  const had = !!mine;
  if (mine) save.pins = save.pins.filter((p) => p !== mine);
  else {
    const l = chapter.script[idx];
    save.pins.push({ key, src: `${story.title} · ch ${chapter.n}`, label: l.label ?? '', text: l.text });
  }
  btn.classList.toggle('on', !had);
  btn.textContent = had ? 'pin' : 'pinned';
  btn.setAttribute('aria-pressed', String(!had));
  persist();
  renderNotebook();
});

// ------------------------------------------------------------------ the plotting desk
const bFrom = $<HTMLSelectElement>('#b-from');
const bDeg = $<HTMLInputElement>('#b-deg');
const rFrom = $<HTMLSelectElement>('#r-from');
const rKm = $<HTMLInputElement>('#r-km');
const bSpread = $<HTMLInputElement>('#b-spread');
const pAlt = $<HTMLInputElement>('#p-alt');
const sTime = $<HTMLInputElement>('#s-time');
const sOn = $<HTMLInputElement>('#s-on');
const xAlt = $<HTMLInputElement>('#x-alt');
const sendBtn = $<HTMLButtonElement>('#send-btn');

/** Instruments the player has met before this chapter, in any case. */
function seenTools(): Set<Tool> {
  const seen = new Set<Tool>();
  for (const s of universe) {
    s.chapters.forEach((c, i) => {
      if (s === story ? i < chapter.n - 1 : !!progress(s.id).results[i]) c.tools.forEach((t) => seen.add(t));
    });
  }
  return seen;
}

function setupDesk() {
  const seen = seenTools();
  for (const t of TOOLS) {
    const el = $(`#tool-${t}`);
    const has = chapter.tools.includes(t);
    el.hidden = !has;
    el.classList.toggle('is-new', has && !seen.has(t));
  }
  // Stations first: they are what bearings usually come from.
  const ordered = [...chapter.places].sort((a, b) => Number(b.kind === 'station') - Number(a.kind === 'station'));
  const options = ordered.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  bFrom.innerHTML = options;
  rFrom.innerHTML = chapter.places.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  bDeg.value = bSpread.value = rKm.value = xAlt.value = pAlt.value = '';
  $('#mark-note').hidden = true;
  sOn.checked = false;
  sunSet = false;
  sunAt = 720;
  sTime.value = '720';
  updateSun();
  renderPlots();
  renderFix();
}

function renderPlots() {
  view.setPlots(plots);
  coach();
  $('#plots').innerHTML = plots
    .map(
      (p, i) => `<li style="--c:${PLOT_COLORS[i % PLOT_COLORS.length]}"><i></i><span>${esc(p.label)}</span>
        <button data-rm="${p.id}" aria-label="Remove ${esc(p.label)}">×</button></li>`,
    )
    .join('');
}
$('#plots').addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-rm]')?.dataset.rm;
  if (!id) return;
  plots = plots.filter((p) => p.id !== id);
  renderPlots();
});

function shake(el: HTMLElement) {
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
  el.focus();
}
const num = (el: HTMLInputElement) => (el.value.trim() === '' ? NaN : Number(el.value));

function addBearing() {
  const deg = num(bDeg);
  const from = chapter.places.find((p) => p.id === bFrom.value);
  if (!from || !Number.isFinite(deg) || deg < 0 || deg > 360) return shake(bDeg);
  const spread = Math.max(0, Math.min(20, Number(bSpread.value) || 0));
  // One line per origin: re-plotting replaces the old one.
  plots = plots.filter((p) => !(p.kind === 'bearing' && p.fromId === from.id));
  plots.push({
    id: `p${++plotSeq}`,
    kind: 'bearing',
    fromId: from.id,
    label: `${from.name} ${String(Math.round(deg)).padStart(3, '0')}°${spread ? ` ± ${spread}` : ''}`,
    from: from.at,
    deg,
    ...(spread ? { spread } : {}),
  });
  bDeg.value = bSpread.value = '';
  sound.plot();
  renderPlots();
  lineSays('plotted');
}
function addRing() {
  const km = num(rKm);
  const from = chapter.places.find((p) => p.id === rFrom.value);
  if (!from || !Number.isFinite(km) || km <= 0 || km > 20000) return shake(rKm);
  plots.push({ id: `p${++plotSeq}`, kind: 'ring', label: `${from.name} · ${fmtKm(km)}`, center: from.at, km });
  rKm.value = '';
  sound.plot();
  renderPlots();
  lineSays('plotted');
}
const sunTime = () => new Date(chapter.day.getTime() + Number(sTime.value) * 60000);
/** A sextant shot: everyone who sees the sun at this height stands on one circle around the point beneath it. */
function addSextant() {
  const alt = num(xAlt);
  if (!Number.isFinite(alt) || alt < -90 || alt > 90) return shake(xAlt);
  const sun = sunPosition(sunTime());
  plots.push({
    id: `p${++plotSeq}`,
    kind: 'ring',
    label: `Sun ${alt.toFixed(1)}° at ${hhmm(Number(sTime.value))} GMT`,
    center: [sun.lng, sun.lat],
    km: ((90 - alt) * Math.PI * R_KM) / 180,
  });
  xAlt.value = '';
  sound.plot();
  renderPlots();
  lineSays('plotted');
}
$('#b-add').addEventListener('click', addBearing);
$('#r-add').addEventListener('click', addRing);
$('#x-add').addEventListener('click', addSextant);
bDeg.addEventListener('keydown', (e) => e.key === 'Enter' && addBearing());
bSpread.addEventListener('keydown', (e) => e.key === 'Enter' && addBearing());
rKm.addEventListener('keydown', (e) => e.key === 'Enter' && addRing());
xAlt.addEventListener('keydown', (e) => e.key === 'Enter' && addSextant());

/** Where the sun on the map is now, in minutes of the day: it sweeps to a new time, it does not jump. */
let sunAt = 720;
/** Has the player set the sun clock in this chapter? */
let sunSet = false;
let sunFrame = 0;
const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;
function sweepSun(to: number) {
  cancelAnimationFrame(sunFrame);
  const from = sunAt;
  const t0 = performance.now();
  // A longer way takes a little longer, but never long.
  const ms = STILL ? 0 : Math.min(900, 180 + Math.abs(to - from) * 1.4);
  const draw = (now: number) => {
    const t = ms ? Math.max(0, Math.min(1, (now - t0) / ms)) : 1;
    sunAt = from + (to - from) * (1 - (1 - t) ** 3);
    const when = new Date(chapter.day.getTime() + sunAt * 60000);
    // Until the player sets the clock, the map does not pretend to know what time it is out there.
    view.setAmbient(sunSet ? when : null);
    view.setSun(sOn.checked ? when : null);
    if (t < 1) sunFrame = requestAnimationFrame(draw);
  };
  draw(t0);
}
/** Off the desk, the globe shows the real night, as it is now. */
let nowTick = 0;
function ambientNow(on: boolean) {
  clearInterval(nowTick);
  cancelAnimationFrame(sunFrame);
  if (!on) return;
  const show = () => view.setAmbient(new Date());
  void view.ready.then(show);
  nowTick = window.setInterval(show, 60000);
}

function updateSun() {
  const label = `${hhmm(Number(sTime.value))} GMT`;
  $('#s-out').textContent = sOn.checked ? label : 'off';
  $('#x-time').textContent = label;
  sweepSun(Number(sTime.value));
}
sTime.addEventListener('input', () => {
  sunSet = true;
  sOn.checked = true;
  updateSun();
});
sOn.addEventListener('change', updateSun);
const nudge = (d: number) => {
  sTime.value = String((Number(sTime.value) + d + 1440) % 1440);
  sunSet = true;
  sOn.checked = true;
  updateSun();
};
$('#s-minus').addEventListener('click', () => nudge(-1));
$('#s-plus').addEventListener('click', () => nudge(1));

function renderFix() {
  $('#fix-read').textContent = pin ? fmtPos(pin) : MARK_HINT;
  $('#fix-read').classList.toggle('has', !!pin);
  sendBtn.disabled = !pin;
}
view.onPin = (p) => {
  if (phase() === 'compose') {
    draftCh().p = [+p[0].toFixed(3), +p[1].toFixed(3)];
    renderCompose();
    return;
  }
  pin = p;
  renderFix();
  coach();
  // Marked on dry land, when they are looking at water: they will say so.
  if (phase() === 'play' && isLand(p[0], p[1]) && !isLand(chapter.truth[0], chapter.truth[1])) lineSays('land');
};

// ------------------------------------------------------------------ transmit
sendBtn.addEventListener('click', () => {
  if (!pin || phase() !== 'play') return;
  finishScript();
  stopClock();
  view.setReach(null);
  $('#hint-btn')?.remove();
  const penalty = playLevel === 'apprentice' ? 0 : hintsUsed * HINT_KM;
  const { km, grade } = gradeFix(chapter, pin, LENIENCY[playLevel], penalty);
  const p = progress(story.id);
  // Playing a chapter again keeps whichever result was better.
  const before = p.results[chapter.n - 1];
  // A better grade wins; within a grade, the smaller error.
  const rank = { fix: 0, near: 1, lost: 2 };
  const better = !before || rank[grade] < rank[before.grade] || (grade === before.grade && km < before.km);
  const replaying = replay.is !== 'no';
  if (!replaying || better) p.results[chapter.n - 1] = { km, grade, level: playLevel, at: chapter.truth, name: chapter.fixName };
  // The replay is spent: next time the case moves on again.
  // The clock is done with: stop it without noting the time, then forget the chapter's unfinished state.
  clockKey = '';
  clearSit();
  if (replaying) {
    p.turn = (p.turn ?? 0) + 1;
    replayOf = '';
    replay.to('spent');
    // The case has moved on: what was left unfinished on its old route can never be come back to.
    for (const k of Object.keys(save.sits ?? {})) if (k.startsWith(`${story.id}:`)) delete save.sits![k];
  }
  p.chapter = Math.max(p.chapter, chapter.n);
  persist();
  renderNotebook();
  const craft = chapter.craft ?? story.craft;
  // Where they were last known to be, if their path is being kept: they are shown arriving from there.
  const cameFrom = story.track ? trailTo(chapter.n - 1).at(-1)?.at : undefined;
  view.reveal(chapter.truth, pin, km - penalty, { craft, name: chapter.fixName.split(',')[0], from: cameFrom });
  // Someone goes out to the mark, and on to them if it was near enough. Or they fly on to wherever is next.
  const mark = pin;
  const sent = chapter;
  window.setTimeout(() => {
    if (chapter !== sent || phase() !== 'result') return;
    if (sent.converge) {
      // Everyone makes for the mark. Whoever cannot reach it stops where their fuel or their time runs out.
      for (const c of sent.converge) {
        const far = distanceKm(c.from, mark);
        view.send(c.craft, [c.from, far <= c.km + 8 ? mark : destination(c.from, bearing(c.from, mark), c.km)], 5200, true);
      }
    } else if (sent.rescue) {
      view.send(sent.rescue.craft, [sent.rescue.from, mark, ...(grade === 'lost' ? [] : [sent.truth])]);
      // A chase that misses: the one being chased carries on to where they were going.
      if (grade === 'lost' && sent.onward && craft) view.send(craft, [sent.truth, sent.onward], 9000, true);
    } else if (sent.onward && craft) view.send(craft, [sent.truth, sent.onward], 7000);
  }, sent.converge || (sent.rescue && sent.onward) ? 400 : 2000);
  setPhase('result');
  setPanel('story');
  sound.transmit(grade);
  sound.setBed(false);
  // Once the tones have finished, the narrator says what came of it.
  const told = chapter;
  window.setTimeout(() => {
    if (chapter !== told || phase() !== 'result') return;
    const theirs = told.heard?.[grade];
    // Their own voice first, if they have something to say; then the narrator.
    if (theirs) onAir({ who: 'voice', text: theirs }, sound.line('voice', told.script.find((l) => l.who === 'voice')?.label ?? '', theirs));
    // The narrator waits until they have actually finished, however long their line took to arrive.
    const narrate = () => {
      if (chapter !== told || phase() !== 'result') return;
      if (sound.talking()) return void window.setTimeout(narrate, 150);
      sound.line('narrator', '', told.outcome[grade]);
    };
    window.setTimeout(narrate, theirs ? 500 : 0);
  }, 1300);

  const last = chapter.n === story.chapters.length;
  const box = $('#script');
  box.insertAdjacentHTML(
    'beforeend',
    `${chapter.heard?.[grade] ? `<p class="line line-voice aside"><span class="who">${esc(chapter.script.find((l) => l.who === 'voice')?.label ?? '')}</span>${esc(chapter.heard[grade]!)}</p>` : ''}
    <div class="verdict v-${grade}${chapter.headline ? ' has-headline' : ''}">
      ${chapter.headline ? `<span class="v-headline">${esc(chapter.headline[grade])}</span>` : ''}
      <span class="v-badge">${GRADE_LABEL[grade]}</span>
      <span class="v-km">${fmtKm(km - penalty)} from the true position${penalty ? `, plus ${penalty} km for ${hintsUsed === 1 ? 'a hint' : `${hintsUsed} hints`}` : ''}</span>
    </div>
    <p class="line line-narrator outcome">${gloss(esc(chapter.outcome[grade]), termsSeen)}</p>
    <p class="logged">${!replaying || better ? `Logged in your notebook: ${esc(chapter.fixName)}, ${fmtPos(chapter.truth)}` : 'Your earlier fix was better, and stands.'}</p>`,
  );
  box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  let label = last ? 'Close the case' : `Chapter ${chapter.n + 1} →`;
  let go = () => (last ? showEnding(true) : startChapter(chapter.n));
  if (replaying) {
    label = 'Back to the ending';
    go = () => showEnding(false);
  }
  if (story.id === 'drill') {
    persist();
    label = isSolved('kestrel', 1) ? 'Back to the board' : `Take your first real call: ${storyById('kestrel').title} →`;
    go = () => (isSolved('kestrel', 1) ? showBoard() : openStory('kestrel'));
  }
  let brag = '';
  if (story.id === 'watch') {
    const w = save.watch;
    const night = `Night ${w.level}${w.attempt ? `, signal ${w.attempt + 1}` : ''}`;
    w.total++;
    if (grade === 'fix') w.fixes++;
    if (grade === 'lost') {
      w.streak = 0;
      w.attempt++;
      label = `Another signal · night ${w.level}`;
    } else {
      w.streak++;
      w.best = Math.max(w.best, w.streak);
      w.level++;
      w.attempt = 0;
      label = `Night ${w.level} →`;
    }
    persist();
    go = startWatch;
    // Everyone gets the same signal on the same night, so a result means something to a friend.
    brag = `The Night Shift · ${night}\n${GRADE_LABEL[grade]} · ${fmtKm(km)} off${chapter.asks ? ` · ${askedCount} ${askedCount === 1 ? 'question' : 'questions'}` : ''}${w.streak > 1 ? ` · streak ${w.streak}` : ''}\n${location.origin}${location.pathname}`;
  }
  $('#log-foot').innerHTML =
    `<button class="btn primary wide" id="next-btn">${label}</button>` +
    (brag ? '<button class="btn ghost wide" id="brag-btn">Copy my result</button>' : '');
  coach();
  $('#next-btn').addEventListener('click', go);
  $('#brag-btn')?.addEventListener('click', () => copyText(brag, $('#brag-btn'), 'Copy my result', 'Result copied'));
});

// ------------------------------------------------------------------ ending
function showEnding(justClosed: boolean) {
  sound.hush();
  $('#coach').hidden = true;
  sound.setBed(false);
  const p = progress(story.id);
  const end = story.ending(story.chapters.map((_, i) => p.results[i]?.grade ?? 'lost'));
  setPhase('ending');
  clearTimeout(revealTimer);
  view.clear();
  $('#end-kicker').textContent = `${story.title} · epilogue`;
  $('#end-title').textContent = end.title;
  $('#end-text').innerHTML = end.text.map((t) => `<p>${esc(t)}</p>`).join('');
  $('#end-log').innerHTML = story.chapters
    .map((c, i) => {
      const r = p.results[i];
      return `<li class="v-${r?.grade ?? 'lost'}"><span>${c.n}. ${esc(c.title)}</span><b>${r ? fmtKm(r.km) : '—'}</b><i>${r ? GRADE_LABEL[r.grade] : ''}</i><button class="linkish" data-again="${i}">play again</button></li>`;
    })
    .join('');
  // The whole case, to read again: later cases lean on things said in earlier ones.
  $<HTMLDetailsElement>('#end-file-wrap').open = false;
  $('#end-file').innerHTML = story.chapters
    .map((c, i) => {
      const r = p.results[i];
      const before = i > 0 ? p.results[i - 1] : undefined;
      const said = c.script.map((l) => `<p class="line line-${l.who}">${l.label ? `<span class="who">${esc(youLabel(l))}</span>` : ''}${esc(l.text)}</p>`).join('');
      return `<h3>${c.n}. ${esc(c.title)} <span>${esc(c.dateLabel)}</span></h3>${c.recap && before ? `<p class="line line-narrator recap">${esc(c.recap[before.grade])}</p>` : ''}${said}${r ? `<p class="line line-narrator outcome">${esc(c.outcome[r.grade])}</p>` : ''}`;
    })
    .join('');
  const opened = justClosed ? universe.filter((s) => s.unlockAfter.includes(story.id) && isUnlocked(s)) : [];
  $('#end-new').textContent = opened.length ? `New on the board: ${opened.map((s) => s.title).join(', ')}.` : '';
  // Someone else's signal: offer to send them the result.
  $('#reply-btn').hidden = !(story.id.startsWith('sig-') && !save.mine.includes(story.id));
  $('#forget-btn').hidden = !story.id.startsWith('sig-');
  $('#ending').hidden = false;
  idleGlobe(0);
  // A case that follows someone across the map ends by showing the whole way they came.
  const ended = story;
  // The narrator reads the ending, a paragraph at a time.
  const aloud = end.text.map((text): Line => ({ who: 'narrator', text }));
  sound.preload(aloud);
  let para = 0;
  const read = () => {
    if (phase() !== 'ending' || story !== ended) return;
    if (sound.talking()) return void (revealTimer = window.setTimeout(read, 150));
    if (para >= aloud.length) return;
    const secs = sound.line('narrator', '', aloud[para++].text);
    revealTimer = window.setTimeout(read, secs ? secs * 1000 + 350 : 0);
  };
  revealTimer = window.setTimeout(read, 900);
  if (story.track) void view.ready.then(() => phase() === 'ending' && story === ended && view.setTrail(trailTo(ended.chapters.length)));
}
$('#end-btn').addEventListener('click', showBoard);
$('#end-log').addEventListener('click', (e) => {
  const i = (e.target as HTMLElement).closest<HTMLElement>('[data-again]')?.dataset.again;
  if (i === undefined) return;
  replay.to('playing');
  // Played again, the case takes its next route: the same story with new places and new numbers.
  replayOf = story.id;
  startChapter(Number(i));
});
// Share a finished case: the phone's own share sheet where there is one, otherwise the text is copied.
$('#share-btn').addEventListener('click', async () => {
  const p = progress(story.id);
  const got = p.results.filter(Boolean);
  const fixes = got.filter((r) => r.grade === 'fix').length;
  const sorted = got.map((r) => r.km).sort((a, b) => a - b);
  const typical = sorted.length ? fmtKm(sorted[Math.floor(sorted.length / 2)]) : '';
  const url = location.origin + location.pathname;
  const text =
    `I closed “${story.title}” on The Night Shift: ${fixes} good ${fixes === 1 ? 'fix' : 'fixes'} out of ${story.chapters.length}` +
    (typical ? `, usually within ${typical}.` : '.') +
    ' People call in lost and you find them on a globe with a radio, a pencil and the sun.';
  const btn = $('#share-btn');
  if (navigator.share) {
    try {
      await navigator.share({ title: 'The Night Shift', text, url });
    } catch {
      /* closed the share sheet: nothing to do */
    }
    return;
  }
  copyText(`${text}\n${url}`, btn, 'Share', 'Copied. Paste it anywhere');
});
$('#reply-btn').addEventListener('click', () => {
  const code = encodeReply({ id: story.id, by: save.profile.callsign || 'Someone', r: progress(story.id).results.filter(Boolean) });
  copyLink(`#reply=${code}`, $('#reply-btn'), 'Copy reply link');
});

$('#forget-btn').addEventListener('click', () => {
  const code = save.signals.find((c) => signalId(c) === story.id);
  if (!code || !confirm(`Remove “${story.title}” from your board?`)) return;
  forgetSignal(code);
  renderNotebook();
  showBoard();
});

const copyLink = (hash: string, btn: HTMLElement, label: string) =>
  copyText(`${location.origin}${location.pathname}${hash}`, btn, label, 'Link copied');
async function copyText(text: string, btn: HTMLElement, label: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = done;
  } catch {
    prompt('Copy this:', text);
  }
  setTimeout(() => (btn.textContent = label), 1800);
}

// ------------------------------------------------------------------ notebook
const notebook = $('#notebook');
const nbToggle = $('#nb-toggle');
const nbNotes = $<HTMLTextAreaElement>('#nb-notes');

function renderNotebook() {
  if (document.activeElement !== nbNotes) nbNotes.value = save.notes;
  $('#nb-pin-count').textContent = save.pins.length ? `(${save.pins.length})` : '';
  $('#nb-pins').innerHTML = save.pins.length
    ? save.pins
        .map(
          (p, i) => `<li><span class="nb-src">${esc(p.src)}${p.label ? ` · ${esc(p.label)}` : ''}</span>${esc(p.text)}
            <button data-unpin="${i}" data-key="${esc(p.key)}" aria-label="Unpin">×</button></li>`,
        )
        .join('')
    : '<li class="nb-empty">Nothing pinned. Use the “pin” button on any radio message.</li>';
  // As it was when you fixed it: a case played again, or at another level, has moved since.
  const fixes = universe.flatMap((s) =>
    s.chapters.filter((c) => isSolved(s.id, c.n)).map((c) => ({ s, c, r: progress(s.id).results[c.n - 1] })),
  );
  $('#nb-fixes').innerHTML = fixes.length
    ? fixes
        .map(
          ({ s, c, r }) =>
            `<li><span class="nb-src">${esc(s.title)} · ch ${c.n} · ${esc(c.dateLabel)}</span><b>${esc(r?.name || c.fixName)}</b><code>${fmtPos(r?.at ?? c.truth)}</code></li>`,
        )
        .join('')
    : '<li class="nb-empty">True positions appear here after each transmission.</li>';
}
function toggleNotebook(open = notebook.hidden) {
  if (open) toggleGuide(false);
  notebook.hidden = !open;
  nbToggle.setAttribute('aria-expanded', String(open));
  if (open) renderNotebook();
}
nbToggle.addEventListener('click', () => toggleNotebook());
// Credits open from the title screen and from the Guide.
document.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('[data-credits]')) $<HTMLDialogElement>('#credits').showModal();
});
initGuide({
  // Not during a Watch call: the caller's battery keeps draining.
  canTour: () => ['play', 'result'].includes(phase()) && !chapter?.asks,
  canRing: () => phase() === 'play' && chapter.tools.includes('ring'),
  onTour: () => coach(),
  setPanel,
  closeOthers: () => {
    if (!notebook.hidden) toggleNotebook(false);
    if (!sndPanel.hidden) toggleSoundPanel(false);
  },
  useRing: (km) => {
    if (phase() !== 'play') return;
    setPanel('desk');
    rKm.value = String(km);
    rKm.focus();
  },
});
// From the range-ring tool: open the guide at the speed × time calculator.
$('#r-calc').addEventListener('click', () => {
  toggleGuide(true);
  $('#cv-speed').scrollIntoView({ block: 'center' });
  $('#cv-speed').focus();
});
$('#nb-close').addEventListener('click', () => toggleNotebook(false));
nbNotes.addEventListener('input', () => {
  save.notes = nbNotes.value;
  persist();
});
$('#nb-pins').addEventListener('click', (e) => {
  const x = (e.target as HTMLElement).closest<HTMLElement>('[data-unpin]');
  const at = x?.dataset.unpin;
  if (at === undefined) return;
  // Another tab may have changed the list since this one was drawn.
  if (save.pins[Number(at)]?.key !== x!.dataset.key) return renderNotebook();
  const [gone] = save.pins.splice(Number(at), 1);
  persist();
  renderNotebook();
  if (!gone) return;
  // Keep the pin button in the open transcript in step: find the line by what it says.
  const here = `${story.id === 'watch' ? watchKey : story.id}:${chapter.n}:`;
  const idx = gone.key.startsWith(here) ? chapter.script.findIndex((l) => l.text === gone.text) : -1;
  const btn = idx < 0 ? null : document.querySelector<HTMLElement>(`#script [data-pin="${idx}"]`);
  if (btn) {
    btn.classList.remove('on');
    btn.textContent = 'pin';
    btn.setAttribute('aria-pressed', 'false');
  }
});

// ------------------------------------------------------------------ keys
window.addEventListener('keydown', (e) => {
  if (tourOpen()) return;
  if (e.key === 'Escape' && guideOpen()) return toggleGuide(false);
  if (e.key === 'Escape' && !notebook.hidden) return toggleNotebook(false);
  // Leave keys alone when a control has focus, so Enter on a button doesn't also transmit.
  if ((e.target as HTMLElement).matches?.('input, select, textarea, button, a')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if ((e.key === 'n' || e.key === 'N') && phase() !== 'title') return toggleNotebook();
  if ((e.key === 'g' || e.key === 'G') && phase() !== 'title') return toggleGuide();
  if (e.key === ' ' && phase() === 'play') {
    e.preventDefault();
    nextLine();
  }
  // A held key must not transmit and then dismiss the verdict in one press.
  if (e.key === 'Enter' && !e.repeat) {
    if (phase() === 'play' && pin) sendBtn.click();
    else if (phase() === 'result') $('#next-btn')?.click();
  }
});

// ------------------------------------------------------------------ compose & share
const today = () => new Date().toISOString().slice(0, 10);
const blankChapter = (d = today()): SignalChapter => ({ t: '', i: '', w: '', p: [NaN, NaN], d, c: [] });
let draft: Signal = { t: '', f: '', by: '', ch: [blankChapter()] };
/** Which chapter of the draft the form is showing. */
let draftIdx = 0;
/** Code of this draft as last shared or tested, so an edited re-share replaces it. */
let draftCode: string | null = null;
/** You are trying out your own unshared draft: the composer keeps it for your return. */
let testing = false;
const draftCh = () => draft.ch[draftIdx];
const cKind = $<HTMLSelectElement>('#c-kind');
const cStation = $<HTMLSelectElement>('#c-station');
const cTime = $<HTMLInputElement>('#c-time');
const field = (id: string) => $<HTMLInputElement>(`#${id}`);
cStation.innerHTML = STATIONS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');

function showCompose(keep = false) {
  setRoute('/compose');
  setPhase('compose');
  $('#coach').hidden = true;
  stopDrift?.();
  view.clear();
  view.pinEnabled = true;
  if (!keep) {
    draft = { t: '', f: '', by: save.profile.callsign, ch: [blankChapter()] };
    draftIdx = 0;
    draftCode = null;
    shared = false;
  }
  field('c-title').value = keep ? draft.t : '';
  field('c-from').value = keep ? draft.f : '';
  field('c-voice').value = (keep && draft.v) || 'a';
  view.ready.then(() =>
    view.map.easeTo({
      zoom: innerWidth < 900 ? 0.9 : 1.6,
      duration: 1200,
      padding: innerWidth < 900 ? { top: 0, bottom: innerHeight * 0.56, left: 0, right: 0 } : { top: 0, bottom: 0, left: 420, right: 0 },
    }),
  );
  fillChapterForm();
  renderCompose();
}
const draftReady = () => draft.ch.every(chapterSolvable);

/** Put the current chapter's saved values into the form (when switching chapters). */
function fillChapterForm() {
  const ch = draftCh();
  field('c-ctitle').value = ch.t;
  field('c-intro').value = ch.i;
  field('c-win').value = ch.w;
  field('c-date').value = ch.d;
  cKind.value = 'b';
  syncClueInputs();
}
/** Read the form back into the draft. */
function readDraft() {
  const ch = draftCh();
  draft.t = field('c-title').value.trim() || 'Untitled signal';
  draft.f = field('c-from').value.trim();
  draft.v = field('c-voice').value === 'b' ? 'b' : 'a';
  draft.by = save.profile.callsign;
  ch.t = field('c-ctitle').value.trim();
  ch.i = field('c-intro').value.trim();
  ch.w = field('c-win').value.trim();
  ch.d = /^\d{4}-\d\d-\d\d$/.test(field('c-date').value) ? field('c-date').value : today();
}
function syncClueInputs() {
  // "Course from last position" only makes sense after the first chapter.
  cKind.querySelector<HTMLOptionElement>('option[value="d"]')!.hidden = draftIdx === 0;
  if (draftIdx === 0 && cKind.value === 'd') cKind.value = 'b';
  cStation.hidden = !(cKind.value === 'b' || cKind.value === 'r');
  cTime.hidden = cKind.value !== 'x';
}
function renderCompose() {
  readDraft();
  const ch = draftCh();
  const prev = draft.ch[draftIdx - 1];
  const hasTruth = Number.isFinite(ch.p[0]);
  $('#c-tabs').innerHTML =
    draft.ch
      .map(
        (c, i) =>
          `<button class="tab ${i === draftIdx ? 'on' : ''} ${chapterSolvable(c, i) ? 'ok' : ''}" data-tab="${i}" aria-pressed="${i === draftIdx}">${i + 1}</button>`,
      )
      .join('') +
    (draft.ch.length < MAX_SIGNAL_CHAPTERS ? '<button class="tab add" data-tab="add" title="Add a chapter">+</button>' : '') +
    (draft.ch.length > 1 ? '<button class="tab del" data-tab="del">remove this chapter</button>' : '');
  $('#c-ch-label').textContent = draft.ch.length > 1 ? `Chapter ${draftIdx + 1} of ${draft.ch.length}` : 'One chapter. Add more with +';

  const used = ch.c.flatMap((c) => (c.k === 'b' || c.k === 'r' ? [c.s] : []));
  view.showPlaces([
    ...STATIONS.filter((s) => used.includes(s.id)),
    ...(prev && Number.isFinite(prev.p[0]) ? [{ id: 'prev', name: `Chapter ${draftIdx} position`, kind: 'place' as const, at: prev.p }] : []),
  ]);
  view.setPin(hasTruth ? ch.p : null);
  $('#c-truth').textContent = hasTruth ? `They are at ${fmtPos(ch.p)}. ${COARSE ? 'Tap' : 'Click'} or drag to move.` : `${COARSE ? 'Tap' : 'Click'} the globe to choose where they really are`;
  $('#c-truth').classList.toggle('has', hasTruth);
  const lines = hasTruth ? clueLines(draft, draftIdx) : [];
  $('#c-preview').innerHTML = ch.c.length
    ? ch.c
        .map((_, i) => {
          const l = lines[i];
          return `<p class="line line-${l?.who ?? 'you'}"><span class="who">${esc(l?.label ?? 'CLUE')}<button class="pin-btn on" data-rm-clue="${i}">remove</button></span>${esc(l?.text ?? 'Pick a position to see this clue.')}</p>`;
        })
        .join('')
    : `<p class="c-hint">${draftIdx ? 'Add a heading from the last position, or any two other clues.' : 'Add at least two clues. Two lines that cross make a position; one line never does.'}</p>`;
  $<HTMLButtonElement>('#c-share').disabled = $<HTMLButtonElement>('#c-test').disabled = !draftReady();
}
$('#c-tabs').addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')?.dataset.tab;
  if (t === undefined) return;
  readDraft();
  if (t === 'add') {
    draft.ch.push(blankChapter(draftCh().d));
    draftIdx = draft.ch.length - 1;
  } else if (t === 'del') {
    draft.ch.splice(draftIdx, 1);
    draftIdx = Math.min(draftIdx, draft.ch.length - 1);
    // The new first chapter has no "last position" to reckon from.
    draft.ch[0].c = draft.ch[0].c.filter((c) => c.k !== 'd');
  } else draftIdx = Number(t);
  fillChapterForm();
  renderCompose();
});
cKind.addEventListener('change', syncClueInputs);
$('#c-add-btn').addEventListener('click', () => {
  const ch = draftCh();
  if (ch.c.length >= 8) return;
  const k = cKind.value;
  let clue: Clue;
  if (k === 'b' || k === 'r') clue = { k, s: cStation.value };
  else if (k === 'd') clue = { k: 'd' };
  else if (k === 'x') {
    const [h, m] = (cTime.value || '12:00').split(':').map(Number);
    clue = { k: 'x', m: h * 60 + m };
  } else clue = { k: 's', w: k as 'rise' | 'set' };
  ch.c.push(clue);
  renderCompose();
});
$('#c-preview').addEventListener('click', (e) => {
  const i = (e.target as HTMLElement).closest<HTMLElement>('[data-rm-clue]')?.dataset.rmClue;
  if (i === undefined) return;
  draftCh().c.splice(Number(i), 1);
  renderCompose();
});
$('#compose').addEventListener('input', renderCompose);
$('#c-back').addEventListener('click', () => {
  readDraft();
  const started = draft.ch.some((ch) => ch.c.length || ch.i || ch.t) || field('c-title').value.trim() || draft.f;
  if (started && !shared && !confirm('Leave without copying the share link? This draft will be lost.')) return;
  testing = false;
  showBoard();
});
/** The draft as it stands has had its link copied. */
let shared = false;

/** Add a signal to this player's board; returns its case id. */
function keepSignal(code: string, mine = false): string | null {
  if (!decodeSignal(code)) return null;
  const id = signalId(code);
  if (mine) {
    if (draftCode && draftCode !== code) {
      // Someone may still answer the link you sent before the edit.
      const old = signalId(draftCode);
      const was = (save.was ??= {});
      for (const k of Object.keys(was)) if (was[k] === old) was[k] = id;
      was[old] = id;
      forgetSignal(draftCode);
    }
    draftCode = code;
  }
  if (!save.signals.includes(code)) save.signals.push(code);
  if (mine && !save.mine.includes(id)) save.mine.push(id);
  persist();
  rebuildUniverse();
  return id;
}
/** Take a signal off this player's board, with its progress. */
function forgetSignal(code: string) {
  const id = signalId(code);
  save.signals = save.signals.filter((c) => c !== code);
  save.mine = save.mine.filter((m) => m !== id);
  delete save.stories[id];
  persist();
  rebuildUniverse();
}

$('#c-share').addEventListener('click', () => {
  readDraft();
  const code = encodeSignal(draft);
  keepSignal(code, true);
  shared = true;
  testing = false;
  copyLink(`#signal=${code}`, $('#c-share'), 'Copy share link');
});
$('#c-test').addEventListener('click', () => {
  readDraft();
  const id = keepSignal(encodeSignal(draft), true);
  if (!id) return;
  testing = !shared;
  save.stories[id] = { chapter: 0, results: [] }; // testing your own signal always starts clean
  persist();
  openStory(id);
});

/** Handle a #signal=… (a case for you) or #reply=… (someone's result on yours) link. */
function openSharedLink(): boolean {
  const m = location.hash.match(/^#(signal|reply)=([\w-]+)$/);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  // A link pasted mid-shift: leave Open water properly first, so its clock, sound and map handlers stop.
  if (phase() === 'live') $('#lv-back').click();
  if (m[1] === 'signal') {
    const id = keepSignal(m[2]);
    if (!id) {
      alert('That link is damaged or incomplete, so there is no signal to open.');
      return false;
    }
    openStory(id);
    return true;
  }
  if (!decodeReply(m[2])) return false;
  if (!save.replies.includes(m[2])) save.replies.push(m[2]);
  persist();
  showBoard();
  $('#signals').scrollIntoView({ block: 'center' });
  return true;
}

// Development only: lets automated playthroughs find the true position on screen.
if (import.meta.env.DEV) {
  Object.assign(window, { __nightShift: { view, chapter: () => chapter, story: () => story } });
}

// ------------------------------------------------------------------ sound
const sndBtn = $('#snd-toggle');
const sndPanel = $('#snd-panel');
const sndMute = $<HTMLInputElement>('#snd-mute');
const sndFaders: [sound.Channel, 'volVoice' | 'volFx', HTMLInputElement][] = [
  ['voice', 'volVoice', $<HTMLInputElement>('#snd-voice')],
  ['fx', 'volFx', $<HTMLInputElement>('#snd-fx')],
];
/** Saved levels come from localStorage, so never trust them to be numbers in range. */
function level(v: unknown): number {
  return typeof v === 'number' && isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.8;
}
function renderSound() {
  const on = save.profile.sound;
  sndBtn.textContent = on ? 'Sound' : 'Sound off';
  sndMute.checked = !on;
  sound.setEnabled(on);
  for (const [ch, key, input] of sndFaders) {
    const v = level(save.profile[key]);
    input.value = String(Math.round(v * 100));
    input.disabled = !on;
    sound.setVolume(ch, v);
  }
}
function toggleSoundPanel(open = sndPanel.hidden) {
  sndPanel.hidden = !open;
  sndBtn.setAttribute('aria-expanded', String(open));
  if (open) sndMute.focus();
}
sndBtn.addEventListener('click', () => {
  sound.unlock();
  toggleSoundPanel();
});
sndMute.addEventListener('change', () => {
  save.profile.sound = !sndMute.checked;
  persist();
  renderSound();
  sound.unlock();
});
for (const [ch, key, input] of sndFaders) {
  input.addEventListener('input', () => {
    save.profile[key] = level(Number(input.value) / 100);
    sound.setVolume(ch, save.profile[key]);
    persist();
  });
  // A sample of what the fader controls, once the thumb is let go.
  input.addEventListener('change', () => {
    // A real recording, so the level heard is the level the story will have. Not over someone talking.
    if (ch === 'voice' && !sound.talking()) sound.line('station', 'RADIO CHECK', 'We hear them. Bearing 219 from us.');
    else sound.plot();
  });
}
// Click away or press Escape to close.
document.addEventListener('pointerdown', (e) => {
  const t = e.target as Node;
  if (!sndPanel.hidden && !sndPanel.contains(t) && !sndBtn.contains(t)) toggleSoundPanel(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sndPanel.hidden) {
    toggleSoundPanel(false);
    sndBtn.focus();
  }
});
renderSound();
// Browsers only start audio from a click or tap; the first one anywhere will do.
document.addEventListener('pointerdown', () => sound.unlock(), { once: true });

renderNotebook();
// A link straight into a screen waits for the map to be ready; until then the title shows.
if (/^#\//.test(location.hash)) void view.ready.then(navigate);
else navigate();

// Everything is wired up: the buttons on the title work from here on (see .booting in the stylesheet).
document.body.classList.remove('booting');

// ------------------------------------------------------------------ for tests and agents
/**
 * Everything about where the game is, in one read. The same states are on <body data-...>;
 * this adds the details that do not fit in an attribute. Nothing here can change the game.
 */
(window as unknown as { nightShift: object }).nightShift = {
  state: () => ({
    phase: phaseM.is,
    call: call.is,
    clock: clock.is,
    secondsLeft: clock.is === 'off' ? null : clockLeft,
    replay: replay.is,
    mode: mode.is,
    level: playLevel,
    story: phaseM.in('play', 'result', 'blocked', 'ending') ? story.id : null,
    chapter: phaseM.in('play', 'result', 'blocked') ? chapter.n : null,
    chapters: story.chapters.length,
    plots: plots.map((p) => p.label),
    marked: pin,
    hintsUsed,
    route,
  }),
};
