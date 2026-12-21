/**
 * Lists every radio line that can be recorded: the built-in cases under every
 * profile choice, plus the radio check. Run with: npx tsx tools/voices/lines.ts
 * Add --check to report lines with no recording (and --strict to fail on them).
 */
import { writeFileSync } from 'node:fs';
import { allAsks, buildUniverse, drill, HOMES, LEVELS, WHYS } from '../../src/story.ts';
import { narratorLines } from '../../src/callers.ts';
import { howToSay } from './directions.ts';
import { voiceKey } from '../../src/voicekey.ts';
import { allParts, filedAs } from '../../src/voiceparts.ts';

const NARRATOR = 'NARRATOR'; // the same label src/sound.ts looks narration up under
const YOUR_VOICES = ['a', 'b']; // and the player's two voices: YOU~a, YOU~b

const out = new Map<string, { key: string; label: string; text: string; how?: string }>();
const add = (label: string, text: string, how?: string) => {
  const key = voiceKey(label, text);
  out.set(key, { key, label, text, ...(how ? { how } : {}) });
};
const stories = [drill().story];
// Every profile choice, at the standard level on the first route.
for (const home of [undefined, ...HOMES.map((h) => h.id)])
  for (const why of [undefined, ...WHYS.map((w) => w.id)]) stories.push(...buildUniverse({ home, why }));
// Every level, every route, and every time a case can be played again. Lines that come out the same are recorded once.
for (const level of LEVELS)
  for (let route = 0; route < 3; route++)
    for (let turn = 0; turn < 3; turn++)
      for (const home of HOMES.map((h) => h.id)) stories.push(...buildUniverse({ home }, { level, route, turn: () => turn }));
for (const s of stories)
  for (const c of s.chapters)
  {
    for (const l of c.script) {
      if (l.who === 'narrator') add(NARRATOR, l.text);
      // The player's own lines, once in each voice they can choose.
      if (l.who === 'you') for (const v of YOUR_VOICES) add(`YOU~${v}`, l.text);
      // Your own lines are yours; the numbers station is tones.
      if (l.who === 'narrator' || l.who === 'you' || l.label === 'UNKNOWN' || !l.label) continue;
      add(l.label, l.text);
    }
    // What the caller says while you work, and the moment your position reaches them.
    const caller = c.script.find((l) => l.who === 'voice')?.label;
    if (caller) for (const text of [...(c.onTheLine?.plotted ?? []), c.onTheLine?.idle, c.onTheLine?.land, c.onTheLine?.hurry, ...Object.values(c.heard ?? {})]) if (text) add(caller, text);
    // The narrator also opens a chapter with how the last one went, and closes it with what happened.
    for (const t of [...Object.values(c.recap ?? {}), ...Object.values(c.outcome)]) add(NARRATOR, t);
  }
// Every ending a case can reach, read by the narrator.
const GRADES = ['fix', 'near', 'lost'] as const;
for (const s of stories) {
  const n = s.chapters.length;
  for (let k = 0; k < 3 ** n; k++)
    for (const t of s.ending(Array.from({ length: n }, (_, i) => GRADES[Math.floor(k / 3 ** i) % 3])).text) add(NARRATOR, t);
}
// What the player can ask in The Watch.
for (const text of allAsks()) for (const v of YOUR_VOICES) add(`YOU~${v}`, text);
// The phrases, digits and station names that run-time lines are joined from, per voice.
for (const { voice, bit } of allParts()) add(filedAs(voice), bit, voice.startsWith('caller') ? howToSay(bit) : undefined);
// What the narrator says about the strangers of The Watch and the daily signal.
for (const text of narratorLines()) add(NARRATOR, text);

// `--check` compares the script with the recordings instead of writing the list.
if (process.argv.includes('--check')) {
  const { VOICES } = await import('../../src/voices.gen.ts');
  const missing = [...out.values()].filter((l) => !VOICES.has(l.key));
  if (missing.length) {
    console.warn(`\n  VOICES: ${missing.length} of ${out.size} radio lines have no recording and will play as chatter:`);
    for (const l of missing.slice(0, 8)) console.warn(`    ${l.label}: ${l.text.slice(0, 70)}`);
    if (missing.length > 8) console.warn(`    … and ${missing.length - 8} more`);
    console.warn('  Re-record them: see tools/voices/README.md\n');
    process.exit(process.argv.includes('--strict') ? 1 : 0);
  }
  console.log(`voices: all ${out.size} radio lines have a recording`);
  process.exit(0);
}
const file = new URL('./lines.json', import.meta.url);
writeFileSync(file, JSON.stringify([...out.values()], null, 1) + '\n');
console.log(`${out.size} lines`);
