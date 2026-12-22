/**
 * Radio sound. The atmosphere (hiss, clicks, beeps) is synthesised with the Web Audio API.
 *
 * Lines from the built-in cases are recordings in public/voice, made ahead of time by
 * tools/voices. Lines assembled at run time (The Watch, the clues in cases players
 * write) are joined from recorded phrases, digits and station names: see voiceparts.ts.
 * Anything else (free text a player wrote, your own lines) falls back to band-limited
 * "chatter" whose pitch and rhythm come from the speaker and the text.
 */
import { voiceKey } from './voicekey';
import { partKey, parts } from './voiceparts';
import { QUIET, VOICES } from './voices.gen';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
/** Two faders under the master: the people on the radio, and everything else. */
let voiceBus: GainNode | null = null;
let fxBus: GainNode | null = null;
const levels = { voice: 0.8, fx: 0.8 };
export type Channel = keyof typeof levels;
let bed: { gain: GainNode } | null = null;
let enabled = true;
/** Is sound switched on? */
export const isOn = () => enabled;
/** When the next radio line may start, so lines skipped quickly do not pile up. */
let busyUntil = 0;

function noiseBuffer(c: AudioContext, seconds: number): AudioBuffer {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** Browsers only allow sound after a click or tap, so this is called from one. */
export function unlock() {
  if (!enabled) return;
  if (ctx) {
    // 'interrupted' is Safari's state after a phone call or app switch.
    if (ctx.state !== 'running') void ctx.resume();
    return;
  }
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  voiceBus = ctx.createGain();
  voiceBus.gain.value = curve(levels.voice);
  voiceBus.connect(master);
  fxBus = ctx.createGain();
  fxBus.gain.value = curve(levels.fx);
  fxBus.connect(master);
}

/** Sliders are linear; ears are not. Squaring makes the middle of the slider feel like half. */
function curve(v: number): number {
  return v * v * 1.5;
}

/** Set one fader, 0 to 1. Safe to call before the audio has been unlocked. */
export function setVolume(ch: Channel, v: number) {
  levels[ch] = Math.min(1, Math.max(0, v));
  const bus = ch === 'voice' ? voiceBus : fxBus;
  if (ctx && bus) bus.gain.setTargetAtTime(curve(levels[ch]), ctx.currentTime, 0.03);
}

export function setEnabled(on: boolean) {
  enabled = on;
  if (!on) hush();
  if (ctx && master) master.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, 0.05);
  if (ctx && on && ctx.state !== 'running') void ctx.resume();
}

/** The hiss of an open receiver. On while a chapter is being played. */
export function setBed(on: boolean) {
  if (!ctx || !fxBus) return;
  if (!bed) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, 3);
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1700;
    band.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    // Slow fading, the way shortwave drifts in and out.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const depth = ctx.createGain();
    depth.gain.value = 500;
    lfo.connect(depth).connect(band.frequency);
    src.connect(band).connect(gain).connect(fxBus);
    src.start();
    lfo.start();
    bed = { gain };
  }
  bed.gain.gain.setTargetAtTime(on ? 0.05 : 0, ctx.currentTime, 0.4);
  if (!on) hush();
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function tone(freq: number, at: number, dur: number, gain: number, type: OscillatorType = 'sine', dest: GainNode | null = fxBus) {
  if (!ctx || !dest) return;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.01);
  g.gain.setValueAtTime(gain, at + dur - 0.02);
  g.gain.linearRampToValueAtTime(0, at + dur);
  o.connect(g).connect(dest);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function squelch(at: number, dur = 0.07, gain = 0.12) {
  if (!ctx || !voiceBus) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, dur);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1200;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  src.connect(hp).connect(g).connect(voiceBus);
  src.start(at);
}

/**
 * Where the recordings are served from. They are not in the repository: the voice
 * services' terms do not allow handing the files out on their own, so they live in a
 * Cloudflare R2 bucket (see tools/voices/README.md). Set VITE_VOICE_BASE to try local
 * recordings before uploading them.
 */
const VOICE_BASE: string = import.meta.env.VITE_VOICE_BASE || 'https://voice.nightshift.isstiaung.me/';

const clips = new Map<string, Promise<AudioBuffer | null>>();
/** Recordings fetched before there was any sound to play them with, or waiting to be. */
const files = new Map<string, Promise<ArrayBuffer>>();
function file(key: string, priority: 'high' | 'low' = 'high'): Promise<ArrayBuffer> {
  let f = files.get(key);
  if (!f) {
    f = fetch(`${VOICE_BASE}${key}.mp3`, { priority }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))));
    files.set(key, f);
    f.catch(() => files.delete(key));
  }
  return f;
}
/** Fetch the first words of a call before the player has touched anything: sound itself has to wait for that. */
export function ahead(lines: { who: string; label?: string; text: string; as?: string }[]) {
  if (enabled) for (const l of lines) for (const k of recording(l.who, l.label ?? '', l.text, l.as)?.keys ?? []) file(k).catch(() => {});
}
function clip(key: string, priority: 'high' | 'low' = 'high'): Promise<AudioBuffer | null> {
  let c = clips.get(key);
  if (!c) {
    c = file(key, priority)
      .then((b) => {
        // Decoding takes the bytes away, so they are not kept.
        files.delete(key);
        return ctx!.decodeAudioData(b);
      })
      .catch(() => {
        // Do not remember a failure: the next time the line comes up, try again.
        clips.delete(key);
        return null;
      });
    clips.set(key, c);
  }
  return c;
}

/** Which recorded voice speaks the player's own lines: 'a' (a woman), 'b' (a man), or '' for none. */
let yours = '';
export const YOUR_VOICES = ['a', 'b'];
export const yourLabel = (v: string) => `YOU~${v}`;
export function setYourVoice(v: string) {
  yours = YOUR_VOICES.includes(v) ? v : '';
}

/** The label narration is recorded under. */
export const NARRATOR = 'NARRATOR';

/** Pause between joined pieces: digits run together, phrases take a short breath. */
const gapAfter = (bit: string) => (/^\d$/.test(bit) ? 0.05 : 0.11);

/** The recordings that make up a line, in order, and how long they take; null if it has none. */
function recording(who: string, label: string, text: string, as?: string): { keys: string[]; gaps: number[]; seconds: number } | null {
  // Narration has no speaker label on the page; its recordings are filed under one name.
  // The player's lines are recorded once per voice they can choose, whatever their callsign is.
  const whole = voiceKey(who === 'narrator' ? NARRATOR : who === 'you' && yours ? yourLabel(yours) : label, text);
  let keys = [whole];
  let gaps = [0];
  if (!VOICES.has(whole)) {
    const p = parts(who, label, text, as);
    if (!p) return null;
    keys = p.bits.map((b) => partKey(p.voice, b));
    if (!keys.every((k) => VOICES.has(k))) return null;
    // Each piece has quiet margins. Overlap them, so the gap heard is the one chosen here:
    // the step to the next piece is this one's length less its tail and the next one's lead-in.
    gaps = p.bits.map((b, i) => gapAfter(b) - (QUIET.get(keys[i])?.[1] ?? 0) - (QUIET.get(keys[i + 1])?.[0] ?? 0));
  }
  const seconds = keys.reduce((t, k, i) => t + VOICES.get(k)! + gaps[i], 0);
  return { keys, gaps, seconds };
}

/** Fetch a chapter's recordings before they are needed, so the first word is not late. */
export function preload(lines: { who: string; label?: string; text: string; as?: string }[]) {
  if (!ctx || !enabled) return;
  const wanted = new Set(lines.flatMap((l) => recording(l.who, l.label ?? '', l.text, l.as)?.keys ?? []));
  // Decoded audio is large (a whole case is well over 100 MB), so keep only this chapter's
  // whole lines. The short pieces that run-time lines are joined from stay: they are reused.
  for (const k of clips.keys()) if (!wanted.has(k) && !QUIET.has(k)) clips.delete(k);
  // In the order they will be heard, a few at a time: asked for all at once, the opening words of a call had
  // to share the line with twenty others, and on a slow connection came too late to be said.
  const mine = ++fetching;
  const queue = [...wanted];
  const next = async (): Promise<void> => {
    for (let k = queue.shift(); k && mine === fetching; k = queue.shift()) await clip(k, k === first ? 'high' : 'low');
  };
  const first = queue[0];
  if (first) void clip(first).then(() => Promise.all([next(), next(), next()]));
}
/** Goes up with each chapter, so that the last one's queue stops. */
let fetching = 0;

/** The output of the chatter being played now, so it can be cut short. */
let chatter: GainNode | null = null;

/** What is heard behind a caller while they speak. Set per chapter; null for none. */
import type { Scene } from './story';
export type { Scene };
let scene: Scene | null = null;
export function setScene(s: Scene | null) {
  scene = s;
}
/** How loud the place is under the voice. Low: it is there to be felt, and the words come first. */
const BED = 0.085;

/**
 * The place a caller is calling from, for as long as they are speaking: an engine drone,
 * rushing air, a cockpit alarm. It comes over the same radio, so it is band-limited the same
 * way, and it follows the static fader rather than the voice one.
 */
function ambience(kind: Scene, from: number, to: number): GainNode | null {
  if (!ctx || !fxBus) return null;
  const c = ctx;
  // The very first line of a visit can start before the audio clock has run that long.
  from = Math.max(0, from);
  const out = c.createGain();
  out.gain.setValueAtTime(0, from);
  out.gain.linearRampToValueAtTime(BED, from + 0.3);
  out.gain.setValueAtTime(BED, to);
  out.gain.linearRampToValueAtTime(0, to + 0.6);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 300;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 3000;
  hp.connect(lp).connect(out).connect(fxBus);
  const end = to + 0.7;
  const run = (n: AudioScheduledSourceNode) => (n.start(from), n.stop(end));
  const part = (level: number) => {
    const g = c.createGain();
    g.gain.value = level;
    g.connect(hp);
    return g;
  };
  // [engine, air level, air pitch in Hz, gusts per second, alarm]
  const mix: Record<Scene, [boolean, number, number, number, boolean]> = {
    cockpit: [true, 0.3, 480, 0, false],
    'cockpit-alarm': [true, 0.3, 480, 0, true],
    storm: [true, 0.95, 620, 0.45, false],
    glide: [false, 0.75, 950, 0.2, true],
    sea: [false, 0.85, 330, 0.11, false],
    ice: [false, 0.7, 820, 0.3, false],
    balloon: [false, 0.22, 1500, 0.08, false],
  };
  const [engine, airAmount, airPitch, gusts, alarm] = mix[kind];
  if (engine) {
    // A single engine: a fundamental and its octave, a little apart so they beat.
    for (const [f, level] of [[92, 0.55], [185.5, 0.22], [277, 0.1]] as const) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(part(level));
      run(o);
    }
  }
  // Air or water: steady in a cockpit, gusting in a storm, a slow swell at sea, thin and far off under a balloon.
  const air = c.createBufferSource();
  air.buffer = noiseBuffer(c, 2);
  air.loop = true;
  const tone = c.createBiquadFilter();
  tone.type = 'bandpass';
  tone.frequency.value = airPitch;
  tone.Q.value = 0.6;
  const airLevel = part(airAmount);
  air.connect(tone).connect(airLevel);
  run(air);
  if (gusts) {
    const gust = c.createOscillator();
    gust.frequency.value = gusts;
    const depth = c.createGain();
    depth.gain.value = airAmount * (kind === 'sea' ? 0.6 : 0.45);
    gust.connect(depth).connect(airLevel.gain);
    run(gust);
  }
  if (alarm) {
    // A warning tone, on and off about twice a second.
    const beep = c.createOscillator();
    beep.frequency.value = 1250;
    const gate = part(0.07);
    const pulse = c.createOscillator();
    pulse.type = 'square';
    pulse.frequency.value = 2.2;
    const swing = c.createGain();
    swing.gain.value = 0.07;
    pulse.connect(swing).connect(gate.gain);
    beep.connect(gate);
    run(beep);
    run(pulse);
  }
  return out;
}

/** The recordings on air now, if any. `turn` goes up whenever they are cut off or replaced. */
let speaking: { srcs: AudioBufferSourceNode[]; gain: GainNode; bed?: GainNode | null } | null = null;
let turn = 0;
/** Until when (audio clock) a recording holds the floor, counting the time it takes to load. */
let floorUntil = 0;
const LOAD_PATIENCE = 12;

/** Is there a recording for this line? */
export const hasVoice = (who: string, label: string, text: string, as?: string) => !!recording(who, label, text, as);

/** One soft tick, for the last seconds of a countdown. */
export function tick() {
  if (!ctx || !enabled) return;
  tone(880, ctx.currentTime, 0.05, 0.05, 'square');
}

/** Is a recorded line still loading or being said? The script waits for it. */
export const talking = () => !!ctx && ctx.state === 'running' && ctx.currentTime < floorUntil;

/** Cut the current speaker off: the player skipped ahead or left the chapter. */
export function hush() {
  turn++;
  busyUntil = 0;
  floorUntil = 0;
  // Synthetic chatter is scheduled ahead of time: silence whatever is still to come.
  if (ctx && chatter) {
    chatter.gain.cancelScheduledValues(ctx.currentTime);
    chatter.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    chatter = null;
  }
  if (!ctx || !speaking) return;
  const { srcs, gain, bed } = speaking;
  speaking = null;
  gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  if (bed) {
    bed.gain.cancelScheduledValues(ctx.currentTime);
    bed.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  }
  for (const src of srcs) src.stop(ctx.currentTime + 0.2);
}

function speak(rec: { keys: string[]; gaps: number[]; seconds: number }, onAir = true, where: Scene | null = null) {
  if (!ctx || !voiceBus) return;
  hush();
  const mine = turn;
  // The narrator is not on the radio: no key-up click before, no key-down after.
  if (onAir) squelch(ctx.currentTime);
  busyUntil = ctx.currentTime + rec.seconds + 0.3;
  const giveUp = ctx.currentTime + LOAD_PATIENCE;
  floorUntil = giveUp;
  void Promise.all(rec.keys.map((k) => clip(k))).then((bufs) => {
    if (!ctx || !voiceBus || mine !== turn) return;
    // Missing, or so late that the script has moved on: stay silent rather than talk over it.
    if (!enabled || bufs.some((b) => !b) || ctx.currentTime > giveUp) {
      floorUntil = 0;
      return;
    }
    const gain = ctx.createGain();
    gain.gain.value = 0.9;
    gain.connect(voiceBus);
    let t = ctx.currentTime + 0.06;
    const from = t;
    const srcs = bufs.map((buf, i) => {
      const src = ctx!.createBufferSource();
      src.buffer = buf;
      src.connect(gain);
      src.start(t);
      // Use the recorded length, not the decoded one: decoders pad MP3s by differing amounts.
      t += VOICES.get(rec.keys[i])! + rec.gaps[i];
      return src;
    });
    floorUntil = t + 0.25;
    busyUntil = t + 0.3;
    srcs[srcs.length - 1].onended = () => {
      if (mine !== turn || !ctx) return;
      speaking = null;
      if (onAir) squelch(ctx.currentTime + 0.03, 0.11, 0.1);
    };
    speaking = { srcs, gain, bed: where ? ambience(where, from - 0.15, t) : null };
  });
}

/**
 * One radio transmission: the recording if there is one, otherwise a key-up click,
 * chatter shaped by the text, and a key-down click. Returns how many seconds of
 * speech the listener should be given before the next line, or 0 if nothing is spoken.
 */
export function line(who: string, label: string, text: string, as?: string): number {
  if (!ctx || !voiceBus || !enabled) return 0;
  const rec = levels.voice > 0 ? recording(who, label, text, as) : null;
  if (rec) {
    // The place they are calling from is heard under the caller, not under a station or the narrator.
    speak(rec, who !== 'narrator', who === 'voice' ? scene : null);
    return rec.seconds + 0.3;
  }
  // Narration without a recording is read, not heard.
  if (who === 'narrator') return 0;
  const now = Math.max(ctx.currentTime, busyUntil);
  if (now - ctx.currentTime > 1.2) return 0; // skipping ahead: do not queue a backlog

  if (label === 'UNKNOWN') {
    // The numbers station: flat, evenly spaced tones.
    const n = Math.min(12, text.split('.').length);
    for (let i = 0; i < n; i++) tone(440 + ((i * 3) % 5) * 55, now + i * 0.22, 0.14, 0.05, 'sine', voiceBus);
    busyUntil = now + n * 0.22;
    return 0;
  }

  const h = hash(label || who);
  const base = who === 'you' ? 150 : 120 + (h % 130); // each speaker has their own pitch
  const dur = Math.min(2.2, 0.35 + text.length * 0.012);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1400;
  band.Q.value = 1.4;
  const out = ctx.createGain();
  out.gain.value = who === 'you' ? 0.05 : 0.09;
  band.connect(out).connect(voiceBus);
  chatter = out;

  squelch(now);
  // Syllables: short pitched buzzes with small gaps, rhythm taken from the text itself.
  let t = now + 0.06;
  let i = 0;
  while (t < now + dur) {
    const ch = text.charCodeAt(i++ % text.length);
    const gap = ch === 32 || ch === 44 || ch === 46;
    const len = 0.05 + (ch % 5) * 0.012;
    if (!gap) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(base * (1 + ((ch % 9) - 4) * 0.035), t);
      o.frequency.linearRampToValueAtTime(base * (1 + ((ch % 7) - 3) * 0.03), t + len);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(1, t + 0.008);
      g.gain.linearRampToValueAtTime(0, t + len);
      o.connect(g).connect(band);
      o.start(t);
      o.stop(t + len + 0.01);
    }
    t += len + (gap ? 0.05 : 0.012);
  }
  squelch(now + dur + 0.03, 0.11, 0.1);
  busyUntil = now + dur + 0.15;
  return 0;
}

/** A pencil line going onto the chart. */
export function plot() {
  if (!ctx || !enabled) return;
  tone(880, ctx.currentTime, 0.05, 0.05, 'triangle');
  tone(1320, ctx.currentTime + 0.05, 0.07, 0.04, 'triangle');
}

/** Sending a position, then how it landed. */
export function transmit(grade: 'fix' | 'near' | 'lost') {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime;
  for (let i = 0; i < 3; i++) tone(700, t + i * 0.11, 0.07, 0.06, 'square');
  const after = t + 0.55;
  if (grade === 'fix') {
    tone(523, after, 0.16, 0.07);
    tone(784, after + 0.16, 0.3, 0.07);
  } else if (grade === 'near') {
    tone(523, after, 0.16, 0.06);
    tone(587, after + 0.16, 0.26, 0.06);
  } else {
    tone(196, after, 0.5, 0.08, 'triangle');
  }
}

// ------------------------------------------------------------------ steered sound (the antenna)

/** A sound that keeps playing while something else steers how loud it is. */
export interface Loop {
  set(level: number): void;
  stop(): void;
}

function steered(dest: GainNode, start: (into: GainNode) => Promise<AudioScheduledSourceNode | null>): Loop {
  const g = ctx!.createGain();
  g.gain.value = 0;
  g.connect(dest);
  let src: AudioScheduledSourceNode | null = null;
  let stopped = false;
  void start(g).then((s) => {
    if (stopped) s?.stop();
    else src = s;
  });
  return {
    set: (level) => ctx && g.gain.setTargetAtTime(Math.max(0, level), ctx.currentTime, 0.04),
    stop: () => {
      stopped = true;
      if (!ctx) return;
      g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      src?.stop(ctx.currentTime + 0.3);
    },
  };
}

/** Receiver hiss whose level follows the antenna. Null until sound has been unlocked. */
export function hissLoop(): Loop | null {
  if (!ctx || !fxBus) return null;
  return steered(fxBus, async (into) => {
    const src = ctx!.createBufferSource();
    src.buffer = noiseBuffer(ctx!, 2);
    src.loop = true;
    const band = ctx!.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 0.5;
    src.connect(band).connect(into);
    src.start();
    return src;
  });
}

/**
 * One recorded phrase, said over and over with `gap` seconds of silence between:
 * someone calling into the dark, or a ship's ordinary chatter. Starts part-way
 * through, so that many of them do not speak in step.
 */
export function voiceLoop(voice: string, bit: string, gap = 0.6): Loop | null {
  if (!ctx || !voiceBus) return null;
  return steered(voiceBus, async (into) => {
    const buf = await clip(partKey(voice, bit));
    if (!buf || !ctx) return null;
    const padded = ctx.createBuffer(1, buf.length + Math.floor(gap * buf.sampleRate), buf.sampleRate);
    padded.copyToChannel(buf.getChannelData(0), 0);
    const src = ctx.createBufferSource();
    src.buffer = padded;
    src.loop = true;
    src.connect(into);
    src.start(0, Math.random() * padded.duration);
    return src;
  });
}

/** Lightning on the receiver: irregular bursts of crackle. */
export function crackleLoop(): Loop | null {
  if (!ctx || !fxBus) return null;
  return steered(fxBus, async (into) => {
    const c = ctx!;
    const buf = c.createBuffer(1, c.sampleRate * 5, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let n = 0; n < 16; n++) {
      const at = Math.floor(Math.random() * (d.length - c.sampleRate * 0.3));
      const len = Math.floor(c.sampleRate * (0.03 + Math.random() * 0.18));
      const loud = 0.3 + Math.random() * 0.7;
      for (let i = 0; i < len; i++) d[at + i] += (Math.random() * 2 - 1) * loud * (1 - i / len) ** 2;
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 700;
    src.connect(hp).connect(into);
    src.start(0, Math.random() * 5);
    return src;
  });
}
