/** The save: what is in it, how old ones are brought up to date, and how one from a link is checked. */
import type { LngLat } from './geo';
import type { LiveMemory } from './live';
import { LEVELS, type Grade, type Level } from './story';

export interface Result {
  km: number;
  grade: Grade;
  /** The level it was played at. */
  level?: Level;
  /** Where they really were, and what the fix is called: a case played again or at another level moves its places. */
  at?: LngLat;
  name?: string;
}
export interface Progress {
  /** Index of the next chapter to play; equals chapters.length when the case is closed. */
  chapter: number;
  results: Result[];
  /** How many times a chapter of this finished case has been played again. Each time moves its places on. */
  turn?: number;
}
export interface Pin {
  key: string;
  src: string;
  label: string;
  text: string;
}
export interface Asked {
  key: string;
  asked: number[];
  secs: number;
}
export interface Daily {
  /** The last day a position was sent, and how it went. */
  day: string;
  km: number;
  grade: Grade;
  questions: number;
  streak: number;
  best: number;
  fixes: number;
  total: number;
  /** Today's questions, as in The Watch. */
  ask?: Asked;
}
export interface Save {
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
    ask?: Asked;
  };
  /** The daily signal: today's result once it is sent, and the run of days without losing anyone. */
  daily?: Daily;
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
export const LENIENCY: Record<Level, number> = { apprentice: 1.75, operator: 1, veteran: 0.5 };

export const KEY = 'night-shift:v2';
const OLD_KEY = 'dead-reckoning:v1';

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
export function freshSave(): Save {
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
export function loadSave(): Save {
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
/** This player's save. Everything reads it from here; only `replaceSave` swaps the whole of it. */
export let save = loadSave();
export function replaceSave(s: Save) {
  save = s;
}
export function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    /* ignore */
  }
}

/**
 * A save from a link is somebody else's text until proved otherwise: take only the fields a save
 * has, each of the type and size it should be, and drop the rest.
 */
export function cleanSave(raw: unknown): Save | null {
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
    daily: cleanDaily(o.daily),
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

function cleanDaily(raw: unknown): Daily | undefined {
  const d = raw as Daily | null;
  const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100000, Math.floor(v))) : 0);
  if (!d || typeof d !== 'object' || !/^\d{4}-\d\d-\d\d$/.test(String(d.day)) || !(['fix', 'near', 'lost'] as Grade[]).includes(d.grade)) return undefined;
  return { day: d.day, km: int(d.km), grade: d.grade, questions: int(d.questions), streak: int(d.streak), best: int(d.best), fixes: int(d.fixes), total: int(d.total) };
}
