/** The cases as this player has them: written for their persona, level and route, with any shared signals added. */
import { persist, save, type Progress } from './save';
import { buildUniverse, decodeSignal, signalStory, type Story } from './story';

/** The built-in cases, written for this player's persona. */
export let base: Story[] = [];
/** The case a chapter of which is being played again, if any. */
export let replayOf = '';
export function setReplayOf(id: string) {
  replayOf = id;
}
/** Built-in cases plus any shared signals. Rebuilt whenever the persona or signal list changes. */
export let universe: Story[] = [];
export const storyById = (id: string) => universe.find((s) => s.id === id)!;

/** Stable id for a shared signal, so progress survives reloads. */
export function signalId(code: string): string {
  let h = 5381;
  for (let i = 0; i < code.length; i++) h = ((h * 33) ^ code.charCodeAt(i)) >>> 0;
  return `sig-${h.toString(36)}`;
}
export function rebuildUniverse() {
  // A case being played again is one turn on from where it was left. The turn is only saved once the replay is transmitted.
  base = buildUniverse({ home: save.profile.home, why: save.profile.why }, { level: save.profile.level, route: save.route ?? 0, turn: (id) => (save.stories[id]?.turn ?? 0) + (replayOf === id ? 1 : 0) });
  const extra: Story[] = [];
  for (const code of save.signals) {
    const sig = decodeSignal(code);
    if (sig) extra.push(signalStory(signalId(code), sig));
  }
  universe = [...base, ...extra];
}

/**
 * Lines another case will ask for go into the notebook by themselves. This also catches up a
 * player who heard them before that was so: every such line in a chapter they have finished.
 */
export function keepNotes() {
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
export const progress = (id: string): Progress => (save.stories[id] ??= { chapter: 0, results: [] });
export const isDone = (s: Story) => progress(s.id).chapter >= s.chapters.length;
export const isUnlocked = (s: Story) => s.unlockAfter.every((id) => isDone(storyById(id)));
export const isSolved = (storyId: string, n: number) => !!progress(storyId).results[n - 1];
export const hasProgress = () => Object.values(save.stories).some((p) => p.results.length > 0);
/** The Watch and the daily signal keep their own tallies, so their scratch progress entries are left out of career totals. */
export const careerResults = () =>
  Object.entries(save.stories).flatMap(([id, p]) => (id === 'watch' || id === 'daily' || id === 'drill' ? [] : p.results.filter(Boolean)));
